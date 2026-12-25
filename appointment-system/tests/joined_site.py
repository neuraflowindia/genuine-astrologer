"""One invented website that uses everything of 2.0.0-rc.3 at once, for the joined tests (`test_sql_joined_ways.py`,
`test_sql_joined_races.py`, `test_sql_joined_page.py`; `joined_walk.py` puts an older website in its place). Every person, fee, key and address is invented.

Asha's website: a chat, an audio call and a Google Meet for one fee, and a longer service whose chat costs its own; an
Indian number is reached by an ordinary call or on WhatsApp, any other on WhatsApp only; an email is compulsory; 90
minutes' notice, 24 hours between 22:00 and 06:00; open round the clock; paid online only, into her own account; a full
refund until 24 hours before, then one free move (`refund_then_move`); "My booking" by a one-time code, and customers
cancel by themselves; the customer's cancelled email and the day-before reminder; three languages. Meera, beside her, is
an ordinary adviser of the older settings on the same website, so nothing of Asha's leaks into hers.

The application is the real one in this process, all of it on one address: the public routes, the checkout with the
engine's own Razorpay adapter (its far end is the pretend company of `test_payment_move_to_live`), "My booking", the
plug (`tests/plug_room.py` signs the room's requests) and the emails, made by the real lane from the package's own
starting words (`tools/format3/default-words.json`) and handed to a pretend mail company that keeps them.
"""
from copy import deepcopy
from datetime import date, datetime, time as clock, timedelta
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
from threading import Barrier, Thread
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from appointment_system import configuration
from appointment_system.configuration import Profile
from appointment_system.settings import BusinessSettings, Installation
from tools.checks.sql_target import SQLTarget, literal
from tools.format3 import pack_builder
from . import plug_room as room
from .fixtures import installation
from .plug_fixtures import install, provider_login, standard, with_provider
from .settings_v3_cases import base
from .sql_public_read import READER, TARGET
from .test_plug_end_to_end import COMPANY, EMPTY, GOOGLE_CLIENT, WEB, ZONE, Person, Session, Website, hosting

PEOPLE = ('asha', 'meera')
NOTIFY = {name: name + '@example.test' for name in PEOPLE}
WAYS = ('chat', 'phone', 'google_meet')
LANGUAGES = ('en', 'hi', 'hi-Latn')
NIGHT = {'start': '22:00', 'end': '06:00', 'notice_minutes': 1440}
RULE = {'rule': 'refund_then_move', 'hours': 24}
FEE, LONG_FEE, LONG_CHAT, OTHER_FEE = 45000, 90000, 70000, 60000
ALL_DAY = [{'weekday': day, 'start': '00:00', 'end': '24:00', 'start_grace_minutes': 0, 'extra_starts': []} for day in range(7)]
MORNINGS = [{'weekday': day, 'start': '10:00', 'end': '12:00', 'start_grace_minutes': 10, 'extra_starts': ['11:15']} for day in range(7)]
MEET = 'https://meet.google.com/abc-defg-hij'
KEYS = {'rzp_test_A1': ('SyntheticMerchant', 'test', 'invented.key'), 'rzp_test_M1': ('SyntheticMeera', 'test', 'invented.other')}
MERCHANTS = {'asha': ('rzp_test_A1', 'SyntheticMerchant'), 'meera': ('rzp_test_M1', 'SyntheticMeera')}
WEBHOOKS = {'SyntheticMerchant': 'invented.webhook.asha', 'SyntheticMeera': 'invented.webhook.meera'}
WORDS = pack_builder.read_words((Path(__file__).resolve().parents[1] / 'tools/format3/default-words.json').read_bytes())
PRACTICE_PHONE, CUSTOMER_PHONE, ABROAD = '+919876543210', '+919876543212', '+12025550123'


def three(value):
    """Every pair of words (`hi`, `en`) with its Hinglish beside it."""
    if type(value) is list:
        return [three(item) for item in value]
    if type(value) is not dict:
        return value
    if set(value) == {'hi', 'en'}:
        return value | {'hi-Latn': value['en']}
    return {name: three(item) for name, item in value.items()}


def document(**changes):
    value = base()
    asha = value['providers'][0]
    meera = deepcopy(asha) | {'id': 'meera', 'names': {'hi': 'मीरा जी', 'en': 'Meera ji'}}
    meera['seller'] = meera['seller'] | {'receipt_prefix': 'ME', 'email': NOTIFY['meera'],
                                         'legal_name': {'hi': 'मीरा शर्मा', 'en': 'Meera Sharma'}}
    asha['payment'] |= {'direct': False, 'online_only': True}
    asha['cancellation'] = dict(RULE)
    first = value['services'][0]
    value['providers'].append(meera)
    value['services'] = [
        deepcopy(first) | {'duration_minutes': 60, 'meetings': list(WAYS),
                           'pricing': {'kind': 'fixed', 'amount_paise': FEE, 'maximum_questions': 1}},
        deepcopy(first) | {'id': 'asha-long', 'names': {'hi': 'लंबी सलाह', 'en': 'Long consultation'}, 'duration_minutes': 90,
                           'meetings': list(WAYS), 'fees': {'chat': LONG_CHAT},
                           'pricing': {'kind': 'fixed', 'amount_paise': LONG_FEE, 'maximum_questions': 1}},
        deepcopy(first) | {'id': 'meera-first', 'provider_id': 'meera'}]
    value['languages'] = ['en', 'hi', 'hi-Latn']
    value['messages']['grid'] |= {'booking_cancelled': {'whatsapp': True, 'sms': True, 'email': True},
                                  'booking_reminder': {'whatsapp': True, 'sms': True, 'email': True}}
    value |= {'notice_minutes': 90, 'notice_bands': [dict(NIGHT)], 'buffer_after_minutes': 0, 'email_required': True,
              'contact_rule': {'phone': ['phone_in', 'whatsapp']}, 'lookup': 'code', 'self_cancel': True}
    return BusinessSettings.parse(three(value | changes)).document


def declared():
    value = installation() | {'resource_notifications': dict(NOTIFY), 'resource_calendars': dict(NOTIFY)}
    value['database_targets']['web']['role'] = WEB
    value['database_targets']['public_read'] = dict(TARGET)
    return with_provider(value)


class Passed:
    """The "are you a person" check, passed."""

    def verify(self, token, action, *, idempotency_key):
        from appointment_system.turnstile import VERIFIED
        return VERIFIED


class Switch:
    """The website's booking switch, read from the database as the published projection would say it."""

    def __init__(self, db):
        self.db = db

    async def read(self):
        return self.db.value("SELECT jsonb_build_object('enabled',enabled,'activation_epoch',activation_epoch) FROM "
                             'appointment_system.control_product_state WHERE singleton;')


class Mailbox:
    """The pretend mail company: every email it was handed, and one id for each."""

    def __init__(self):
        self.letters = []

    def __call__(self, request):
        self.letters.append(json.loads(request.content) | {'key': request.headers['idempotency-key']})
        return httpx.Response(200, json={'id': str(uuid4())})


def paid_company(keys):
    """The pretend Razorpay of `test_payment_move_to_live`, which here also gives money back and knows a payment that failed."""
    from .test_payment_move_to_live import Pretend

    class Company(Pretend):
        def __init__(self):
            super().__init__(keys)
            self.refunds = {}

        def __call__(self, request):
            path = request.url.path.removeprefix('/v1/').split('/')
            if request.method == 'GET' and path[0] == 'refunds' and len(path) == 2 and self.account(request) is not None:
                refund = self.refunds.get(path[1])
                if refund is None or self.orders[self.payments[refund['payment_id']]['order_id']][0] != self.account(request):
                    return httpx.Response(404, json={'error': {'code': 'BAD_REQUEST_ERROR'}})
                return httpx.Response(200, json=refund)
            return super().__call__(request)

        def tried(self, order_id, status='failed', *, listed=True):
            """The customer began a payment in the window and it stands so; `listed=False`: counted, but not in the order's
            list yet, as the real list leaves out one that was only just made."""
            order = self.orders[order_id][1]
            payment = {'id': 'pay_' + uuid4().hex[:14], 'entity': 'payment', 'amount': order['amount'], 'currency': 'INR', 'status': status,
                       'order_id': order_id, 'method': 'upi', 'captured': False, 'amount_refunded': 0, 'refund_status': None, 'created_at': 2}
            if listed:
                self.payments[payment['id']] = payment
            order.update(status='attempted', attempts=order['attempts'] + 1)
            return payment

        def give_back(self, payment, amount):
            """She gives this much back in Razorpay's own dashboard."""
            refund = {'id': 'rfnd_' + uuid4().hex[:14], 'entity': 'refund', 'payment_id': payment['id'], 'amount': amount, 'currency': 'INR',
                      'status': 'processed', 'created_at': 3}
            self.refunds[refund['id']] = refund
            payment['amount_refunded'] += amount
            whole = payment['amount_refunded'] == payment['amount']
            payment.update(refund_status='full' if whole else 'partial', status='refunded' if whole else payment['status'])
            return refund
    return Company()


def own_store(target, role):
    """The website's store, each call in a session of its own, which hears the booking switch's refusals as `Store._call` does."""
    from appointment_system.service_control import ControlError
    from .sql_store import IsolatedStore
    refusals = {'booking disabled': ('booking_disabled', 404), 'booking activation changed': ('booking_activation_changed', 409)}

    class OwnStore(IsolatedStore):
        def _call(self, statement, parameters=(), **options):
            try:
                return super()._call(statement, parameters, **options)
            except AssertionError as problem:
                for words, (code, status) in refusals.items():
                    if 'ERROR:  ' + words in str(problem):
                        raise ControlError(code, status) from None
                raise
    return OwnStore(target, role)


def parted(text):
    """A calendar file's lines, unfolded."""
    return text.replace('\r\n ', '').split('\r\n')


class Customer:
    """One customer's own browser: its cookie, its receipt, its address and what the page kept."""

    def __init__(self, site, *, phone=CUSTOMER_PHONE, email='visitor@example.com', language='en', name='Synthetic Visitor'):
        self.site, self.phone, self.email, self.language, self.name = site, phone, email, language, name
        self.http = TestClient(site.app, base_url=room.WEBSITE_ORIGIN, follow_redirects=False)
        self.headers = {'Origin': room.WEBSITE_ORIGIN, 'x-booking-receipt': site.settings.receipt_key.issue()}

    def post(self, path, body):
        return self.http.post(path, json=body, headers=self.headers)

    def page(self):
        """What the page opens with: its read, and a page context of its own."""
        self.context()
        return self.site.read()

    def context(self):
        self.site.quiet()
        answer = self.post('/api/checkout-context', {})
        self.site.assertEqual(answer.status_code, 200, answer.text)

    def free(self, service, day):
        answer = self.http.get('/api/availability', params={'service_id': service, 'day': str(day), 'questions': 1})
        self.site.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()

    def body(self, service, way, starts, *, promise=None, **changes):
        """The request the format 3 page sends."""
        body = {'request_id': str(uuid4()), 'full_name': self.name, 'phone': self.phone, 'service_id': service,
                'email': self.email, 'starts_at': starts, 'questions': 1, 'birth_date': '1990-04-12', 'birth_time': '06:30',
                'birth_place': 'Synthetic town', 'notes': 'An invented question', 'normalization_version': 3,
                'promise': promise or self.site.promise(service), 'booking_for': 'self', 'language': self.language, 'meeting': way}
        return {name: value for name, value in (body | changes).items() if value is not None}

    def checkout(self, body, *, context=True):
        if context:
            self.context()
        return self.post('/api/checkout', body)

    def reserve(self, service, way, starts, **changes):
        """Through the checkout to an open order: the request, the answer and the booking's row."""
        body = self.body(service, way, starts, **changes)
        answer = self.checkout(body)
        self.site.assertEqual(answer.status_code, 200, answer.text)
        return Booking(self, body, answer.json())

    def book(self, service, way, starts, **changes):
        """Reserved, paid and confirmed."""
        booking = self.reserve(service, way, starts, **changes)
        answer = booking.pay()
        self.site.assertEqual((answer.status_code, answer.json()['receipt']['appointment_state']), (200, 'confirmed'), answer.text)
        return booking


class Booking:
    """One booking as its customer holds it."""

    def __init__(self, customer, body, answer):
        self.customer, self.site, self.body, self.answer = customer, customer.site, body, answer
        self.request = body['request_id']
        self.order = answer['checkout']['order_id'] if answer.get('checkout') else None
        self.id = self.site.db.scalar('SELECT id FROM appointment_system.bookings WHERE request_id=' + literal(self.request) + ';')
        self.payment = None

    # ---------- paying ----------

    def signed(self, payment):
        secret = next(value[2] for value in KEYS.values() if value[0] == self.site.pretend.orders[self.order][0][0])
        return {'request_id': self.request, 'razorpay_order_id': self.order, 'razorpay_payment_id': payment['id'],
                'razorpay_signature': hmac.new(secret.encode(), (self.order + '|' + payment['id']).encode(), hashlib.sha256).hexdigest()}

    def take(self, **changed):
        """The money leaves the customer at the pretend company; the website does not know yet."""
        self.payment = self.site.pretend.pay(self.order)
        self.payment.update(changed)
        return self.payment

    def tell(self):
        return self.customer.post('/api/checkout/verify-payment', self.signed(self.payment))

    def pay(self, **changed):
        self.take(**changed)
        return self.tell()

    def notice(self, event='payment.captured', **entities):
        """Razorpay tells the website itself: a signed notice, which the payment lane then reads and checks."""
        merchant = self.site.pretend.orders[self.order][0][0]
        payload = {'payment': {'entity': self.payment}} | {name: {'entity': value} for name, value in entities.items()}
        body = json.dumps({'entity': 'event', 'account_id': 'acc_' + merchant, 'event': event, 'payload': payload}).encode()
        answer = self.customer.http.post('/api/webhooks/razorpay', content=body, headers={
            'x-razorpay-signature': hmac.new(WEBHOOKS[merchant].encode(), body, hashlib.sha256).hexdigest(),
            'x-razorpay-event-id': 'evt_' + uuid4().hex[:14], 'content-type': 'application/json'})
        self.site.assertEqual((answer.status_code, answer.json()), (200, {'received': True}), answer.text)

    def give_back(self, amount):
        """A refund she made at the company, and what the website learns of it."""
        refund = self.site.pretend.give_back(self.payment, amount)
        self.notice('refund.processed', refund=refund)
        self.site.payments_read()

    # ---------- reading ----------

    def row(self):
        return self.site.db.value('SELECT to_jsonb(b) FROM appointment_system.bookings b WHERE id=' + literal(self.id) + ';')

    def claim(self):
        return self.site.db.scalar('SELECT id FROM appointment_system.slot_claims WHERE booking_id=' + literal(self.id) +
                                   ' ORDER BY released_at DESC NULLS FIRST,starts_at LIMIT 1;')

    def token(self):
        return self.site.links.token(self.id, self.row()['link_epoch'])

    def opened(self, token=None):
        """"My booking" by the private link."""
        self.site.quiet()
        return self.customer.post('/api/booking/link', {'token': token or self.token()})

    def cancel(self, offer, *, proof=None, revision=None, operation=None):
        self.site.quiet()
        return self.customer.post('/api/booking/cancel', {
            'operation_id': operation or str(uuid4()), 'revision': revision or self.row()['revision'], 'refund': offer['refund'],
            'amount_paise': offer['amount_paise']} | (proof or {'token': self.token()}))


@unittest.skipUnless(os.environ.get('BOOKING_SQL_TEST_TARGET'), 'Owned isolated SQL target required.')
class Joined(Website):
    """The website above on an owned target started with `--native-socket`; every test starts with it as described."""
    website, words, times = staticmethod(document), WORDS, {'asha': ALL_DAY, 'meera': MORNINGS}

    @classmethod
    def setUpClass(cls):
        cls.db = SQLTarget(os.environ['BOOKING_SQL_TEST_TARGET'])
        cls.db.check_owned()
        cls.db.native_socket()
        cls.declared, cls.document = declared(), cls.website()
        cls._profile = patch.object(configuration, '_profile', Profile(Installation.parse(cls.declared),
                                                                     BusinessSettings.parse(cls.document)))
        cls._profile.start()
        try:
            cls.install()
            cls.application()
        except BaseException:
            cls._profile.stop()
            raise

    @classmethod
    def install(cls):
        db = cls.db
        install(db, cls.declared, cls.document)
        cls.addClassCleanup(standard, db)
        cls.addClassCleanup(db.sql, 'DELETE FROM appointment_system.caller_logins WHERE login_role=' + literal(READER) + ';')
        for login, purpose in ((WEB, 'web'), (COMPANY, 'company'), ('abs_maintenance', 'maintenance'), ('abs_worker', 'worker'),
                               (READER, 'public_read')):
            db.scalar('SELECT appointment_system.provision_login(' + literal(login) + ',' + literal(purpose) + ');')
        provider_login(db)
        db.scalar('SELECT appointment_system.plug_provision_identities();')
        db.scalar("SELECT appointment_system.configure_worker_release('" + 'a' * 64 + "');")

    @classmethod
    def application(cls):
        from appointment_system.application import create_application
        from appointment_system.email_configuration import connection
        from appointment_system.google_oauth import GoogleOAuth, GrantCipher, OAuthSettings, resource_owners, resource_roles
        from appointment_system.google_resources import ResourceCipher, Resources
        from appointment_system.keys import KeyRing
        from appointment_system.message_delivery import MessageLanes
        from appointment_system.message_mode import MODE_VALUE, PRACTICE_VALUE, message_mode
        from appointment_system.payment_configuration import ModeRule
        from appointment_system.plug_routes import wiring_from_environment
        from appointment_system.razorpay import Credentials, Razorpay
        from appointment_system.recovery import Accounts
        from appointment_system.resend_email import ResendSender
        from appointment_system.secret_configuration import booking_settings
        from appointment_system.service_control import settings_from_environment
        from appointment_system.studio import StudioServices
        from appointment_system.webhook import WebhookAccount, WebhookRegistry
        from .sql_store import IsolatedStore
        from .test_application import environment, protection
        from .test_booking_link import link_keys
        from .test_mail_contracts import document as mail_document
        from .test_owed_p4_message_delivery import code_keys
        from .test_plug_end_to_end import GooglePretend
        from .test_sql_company_http import Bridge

        facts = installation()

        def ring(purpose, byte):
            return KeyRing.parse(protection(purpose, byte), installation_id=facts['installation_id'], environment='test', purpose=purpose)
        cls.google = GooglePretend()
        spec = dict(version=1, installation_id=facts['installation_id'], environment='test', purpose='google-resource-connections',
                    clients=[dict(client_id=GOOGLE_CLIENT, client_secret='synthetic-secret', kind='web')],
                    resources={name: dict(owner_email=resource_owners()[resource_roles()[name]], active_client=GOOGLE_CLIENT,
                                          retained_clients=[GOOGLE_CLIENT]) for name in sorted(resource_roles())})
        cls.registry = Resources(spec, ResourceCipher(ring('google-resource-grant', 13)), transport=httpx.MockTransport(cls.google))
        cls.metadata = cls.registry.metadata()
        studio = StudioServices(GoogleOAuth(OAuthSettings(GOOGLE_CLIENT, 'synthetic-secret', facts['origin'])),
                                GrantCipher(GOOGLE_CLIENT, ring('google-grant', 6)), cls.registry)
        cls.hosting, cls.wakes = hosting(), []
        company = settings_from_environment(environment=cls.hosting)
        cls.company_database = Bridge(cls.db)

        class Wake:
            def publish(self):
                cls.wakes.append('wake')
                return True
        # Payments: the engine's adapters, one account each, at the pretend company.
        cls.pretend = paid_company(KEYS)
        cls.accounts = Accounts([Razorpay(Credentials(merchant, 'test', 'fixture', key, KEYS[key][2]),
                                          transport=httpx.MockTransport(lambda request: cls.pretend(request)))
                                 for key, merchant in MERCHANTS.values()],
                                current_versions={(merchant, 'test'): 'fixture' for _, merchant in MERCHANTS.values()},
                                providers={merchant: name for name, (_, merchant) in MERCHANTS.items()})
        cls.registry_of_notices = WebhookRegistry(tuple(WebhookAccount(merchant, 'test', (secret,)) for merchant, secret in WEBHOOKS.items()))
        # Messages: practice mode with everyone the tests write to on its list, and the pretend mail company.
        cls.mode = message_mode({MODE_VALUE: 'practice', PRACTICE_VALUE: json.dumps({
            'phones': [PRACTICE_PHONE, CUSTOMER_PHONE], 'emails': ['asha@example.test', 'meera@example.test', 'visitor@example.com',
                                                                    'second@example.com', 'corrected@example.com']})}, development=True)
        cls.links, cls.codes, cls.settings = link_keys(), code_keys(), booking_settings(environment())
        cls.mail_connection = connection(json.dumps(mail_document()))
        cls.mail_metadata = {'account_id': cls.mail_connection.account_id, 'active_key_id': cls.mail_connection.active_key_id,
                             'retained_keys': list(cls.mail_connection.keys), 'legacy_identities': mail_document()['legacy_identities']}
        cls.mailbox = Mailbox()
        cls.sender = ResendSender(cls.mail_connection.pinned('k2'), httpx.MockTransport(lambda request: cls.mailbox(request)),
                                  cls.mail_connection, mode=cls.mode)
        cls.lanes = MessageLanes(cls.mode, sender=cls.sender, code_keys=cls.codes, link_keys=cls.links)
        cls.web, cls.worker = own_store(cls.db, WEB), IsolatedStore(cls.db, 'abs_worker')

        def build(values):
            plug = wiring_from_environment(values, company_settings=company, company=cls.company_database,
                                           portal_store=IsolatedStore(cls.db, 'abs_provider'), studio=studio, publisher=None,
                                           wake=Wake(), release='2.0.0-rc.3')
            app = create_application(
                cls.web, cls.settings, verified_client_address=lambda request: '127.0.0.1', studio_services=studio,
                company_settings=company, company_database=cls.company_database, projection_reader=Switch(cls.db),
                wake_publisher=Wake(), plug=plug, payment_accounts=cls.accounts, payment_mode_rule=ModeRule('test', False, 'test'),
                webhook_account=cls.registry_of_notices, booking_link_keys=cls.links, phone_code_keys=cls.codes,
                message_mode=cls.mode, turnstile=Passed())
            return plug, app
        cls.build = staticmethod(build)
        cls.plug, cls.app = build(cls.hosting)
        cls.http = TestClient(cls.app, base_url=facts['origin'], follow_redirects=False)
        cls.browser = TestClient(cls.app, base_url=facts['origin'], follow_redirects=False)

    def setUp(self):
        self.db.sql('TRUNCATE appointment_system.message_jobs,appointment_system.message_delivery_events,'
                    'appointment_system.phone_code_grants,appointment_system.phone_code_challenges,appointment_system.phone_code_actions,'
                    'appointment_system.booking_refund_items,appointment_system.email_reservations,'
                    'appointment_system.email_allowance_baselines,appointment_system.provider_inbox CASCADE;'
                    'DELETE FROM appointment_system.message_connections;')
        super().setUp()
        self.use(self.document)
        for name, times in self.times.items():
            self.hours(name, times)
        self.db.scalar('SELECT appointment_system.configure_mail_connection(' + literal(self.mail_metadata) + '::jsonb,100,3000);')
        for name in PEOPLE:
            self.connected(name)
        self.pack = pack_builder.build(self.words, room.WEBSITE_ORIGIN).pack
        self.loaded = self.db.value('SELECT appointment_system.configure_message_pack(' + literal(self.pack) + "::jsonb,'Synthetic pack');")
        self.mailbox.letters.clear()
        self.pretend.log.clear()
        self.master = Session(Person('master'))
        self.addCleanup(self.db.sql, EMPTY)
        self.addCleanup(self.db.sql, 'DELETE FROM appointment_system.message_packs;TRUNCATE appointment_system.operational_incidents;'
                        'DELETE FROM appointment_system.mail_connection;TRUNCATE appointment_system.booking_refund_items;'
                        # A notice left waiting is due work, and the next module on this database would see it.
                        'TRUNCATE appointment_system.provider_inbox;')

    # ---------- arranging the website ----------

    def use(self, value):
        """The saved document (the save itself is made through the plug where a test is about it)."""
        from appointment_system.serialization import fingerprint
        version = fingerprint(value)
        self.db.sql('INSERT INTO appointment_system.booking_policies(version,specification) VALUES(' + literal(version) + ',' +
                    literal(value) + '::jsonb) ON CONFLICT DO NOTHING;UPDATE appointment_system.intake_settings SET policy_version=' +
                    literal(version) + ' WHERE singleton;INSERT INTO appointment_system.provider_profiles(provider_id,updated_by) SELECT '
                    "item->>'id','test' FROM jsonb_array_elements(" + literal(value['providers']) + '::jsonb) item ON CONFLICT DO NOTHING;'
                    'SELECT appointment_system.refresh_public_read();')

    def hours(self, provider, hours):
        from .sql_settings_v3 import full_profile
        profile = full_profile() | {'hours': hours}
        self.db.sql('UPDATE appointment_system.provider_profiles SET hours=' + literal(profile['hours']) + '::jsonb,contact_hours=' +
                    literal(profile['contact_hours']) + '::jsonb,contact=' + literal(profile['contact']) +
                    '::jsonb,answering_phone=true WHERE provider_id=' + literal(provider) + ';SELECT appointment_system.refresh_public_read();')

    def connected(self, provider):
        """Her payment account and her Google calendar, as their own steps leave them."""
        from appointment_system.google_oauth import RESOURCE_SCOPES
        answer = self.db.value('SELECT appointment_system.configure_provider_payment_account(' + literal(provider) + ',' +
                               literal(MERCHANTS[provider][1]) + ",'test','fixture');")
        self.assertIn(answer['code'], ('active', 'rechecked'), answer)
        grant, resource = str(uuid4()), 'calendar_' + provider
        self.db.sql('INSERT INTO appointment_system.google_resource_grants(id,owner_role,owner_email,subject,client_id,resources,scopes,'
                    'encrypted_grant,grant_format) VALUES(' + ','.join((
                        literal(grant), literal('doctor-' + provider), literal(NOTIFY[provider]), literal('synthetic-' + provider),
                        literal(GOOGLE_CLIENT), 'ARRAY[' + literal(resource) + ']', literal(sorted(RESOURCE_SCOPES['calendar'])) + '::jsonb',
                        literal('synthetic-encrypted' * 20))) + ",'v2');INSERT INTO appointment_system.google_resources(resource,owner_email,"
                    'active_client,retained_clients,grant_id) VALUES(' + ','.join((
                        literal(resource), literal(NOTIFY[provider]), literal(GOOGLE_CLIENT), 'ARRAY[' + literal(GOOGLE_CLIENT) + ']',
                        literal(grant))) + ') ON CONFLICT(resource) DO UPDATE SET grant_id=excluded.grant_id;'
                    'SELECT appointment_system.refresh_public_read();')

    def read(self):
        """The public read, through its own login: its body alone."""
        return self.db.value('SELECT appointment_system.public_read();', role=READER)['body']

    def quiet(self):
        """How often one address may ask is tested elsewhere; the walks here come from one address."""
        self.db.sql('TRUNCATE appointment_system.request_limits;')

    # ---------- times ----------

    def now(self):
        return datetime.fromisoformat(self.db.value('SELECT to_jsonb(clock_timestamp());')).astimezone(ZONE)

    def local(self, days, at='10:00'):
        """A local time `days` after today, as the page sends it."""
        return datetime.combine(self.now().date() + timedelta(days=days), clock.fromisoformat(at), ZONE).isoformat()

    def same(self, left, right):
        self.assertEqual(datetime.fromisoformat(left), datetime.fromisoformat(right))

    def starts(self, answer):
        return {datetime.fromisoformat(slot['starts_at']) for slot in answer['slots']}

    def offered(self, starts, service='asha-first'):
        """Whether the free times name this start."""
        moment = datetime.fromisoformat(starts)
        return moment in self.starts(Customer(self).free(service, moment.astimezone(ZONE).date()))

    def slide(self, booking, starts):
        """The booking's own time set directly (the clock itself cannot be moved): its row and its claim, as if it had been
        booked for then, two days earlier than its start."""
        self.db.sql('SET session_replication_role=replica;UPDATE appointment_system.slot_claims SET ends_at=' + literal(starts) +
                    '::timestamptz+(ends_at-starts_at),starts_at=' + literal(starts) + '::timestamptz WHERE booking_id=' + literal(booking.id) +
                    ' AND released_at IS NULL;UPDATE appointment_system.bookings SET ends_at=' + literal(starts) +
                    '::timestamptz+(ends_at-starts_at),starts_at=' + literal(starts) + '::timestamptz WHERE id=' + literal(booking.id) + ';')

    # ---------- the lanes ----------

    def promise(self, service='asha-first'):
        return self.db.scalar('SELECT appointment_system.settings_digest(appointment_system.booking_promise(' +
                              literal(service.split('-')[0]) + ',' + literal(service) + '));')

    def meetings_made(self):
        """Google makes every waiting entry, a Meet or the private copy of a chat, a call or a visit (the calendar lane's own claim and finish)."""
        made = 0
        while (job := self.worker.claim_google_delivery('calendar')) is not None:
            made_now = job['kind'] == 'booking_calendar'
            event, way = self.db.value('SELECT jsonb_build_array(appointment_system.calendar_event_identity(id,' + str(job['booking_revision']) +
                                       ",calendar_protocol),service_snapshot->>'meeting') FROM appointment_system.bookings WHERE id=" +
                                       literal(job['booking_id']) + ';')
            self.assertTrue(self.worker.finish_google_delivery(job, 'done', event if made_now else None,
                                                               MEET if made_now and way == 'google_meet' else None, None, 15))
            made += 1
        return made

    def payments_read(self):
        """The payment lanes: every notice saved so far read, checked at the company and recorded."""
        from appointment_system.recovery import run_payment_event_once
        for _ in range(20):
            answers = [run_payment_event_once(self.worker, self.accounts, source=source) for source in ('resource', 'inbox')]
            self.assertFalse(any(answer.get('retry') for answer in answers), (answers, self.db.value(
                "SELECT coalesce(jsonb_agg(last_error_code),'[]') FROM appointment_system.provider_inbox WHERE last_error_code IS NOT NULL;")))
            if not any(answer['processed'] for answer in answers):
                break

    def recovered(self, booking):
        """The recovery lane's look at one booking's order, whatever its turn."""
        from appointment_system.recovery import run_payment_recovery_once
        self.db.sql("UPDATE appointment_system.payment_orders SET next_check_at=clock_timestamp()-interval '1 second' WHERE booking_id=" + literal(booking.id) +
                    ";UPDATE appointment_system.payment_orders SET next_check_at=clock_timestamp()+interval '1 day' WHERE booking_id<>" + literal(booking.id) + ';')
        return run_payment_recovery_once(self.worker, self.accounts)

    def posted(self):
        """Every email that is due now, made and handed over by the real lane; the new letters."""
        from appointment_system.email_delivery import run_email_delivery_once
        before = len(self.mailbox.letters)
        for _ in range(50):
            answer = run_email_delivery_once(self.worker, self.sender, self.links)
            if not answer['processed']:
                break
            self.assertFalse(answer.get('attention') or answer.get('retry'), answer)
        self.assertEqual(self.db.value("SELECT coalesce(jsonb_agg(jsonb_build_array(kind,recipient_role,last_error_code)),'[]'::jsonb) FROM "
                                       "appointment_system.delivery_jobs WHERE recipient_role<>'calendar' AND state IN ('needs_attention',"
                                       "'failed','retry_wait');"), [])
        return self.mailbox.letters[before:]

    def letter(self, letters, to):
        """The one new letter to this address."""
        found = [letter for letter in letters if letter['to'] == [to]]
        self.assertEqual(len(found), 1, [(letter['to'], letter['subject']) for letter in letters])
        return found[0]

    @staticmethod
    def calendar_file(letter):
        """The calendar file of a letter, its lines unfolded."""
        content, = [item['content'] for item in letter.get('attachments', ()) if item['filename'].endswith('.ics')]
        return parted(base64.b64decode(content).decode('utf-8'))

    @staticmethod
    def link_in(letter):
        """The private link's token in a letter's plain words."""
        return re.search(r'#k=([A-Za-z0-9._-]+)', letter['text']).group(1)

    def code_by_email(self):
        """The one-time code of the newest message, sent by the real lane."""
        from appointment_system.message_delivery import run_message_job_once
        before = len(self.mailbox.letters)
        while run_message_job_once(self.worker, 'verification_sms', self.lanes)['processed']:
            pass
        letter, = self.mailbox.letters[before:]
        return re.search(r'(?<![0-9])[0-9]{6}(?![0-9])', letter['text']).group(0), letter

    def grant(self, customer):
        """A one-time code asked for, received by email and typed in: the grant "My booking" keeps."""
        customer.context()
        started = customer.post('/api/booking/lookup/start', {'operation_id': str(uuid4()), 'phone': customer.phone,
                                                              'language': customer.language, 'turnstile_token': 'passed'})
        self.assertEqual(started.status_code, 200, started.text)
        code, letter = self.code_by_email()
        checked = customer.post('/api/booking/lookup/check', {'operation_id': str(uuid4()), 'challenge': started.json()['challenge'], 'code': code})
        self.assertEqual(checked.status_code, 200, checked.text)
        return checked.json()['grant'], letter

    # ---------- the room ----------

    def room(self, action, body=None, *, session=None, status=200):
        return self.ok(session or self.master, action, body, status=status)

    def change(self, action, body, **options):
        return self.send(options.pop('session', self.master), action, {'operation_id': str(uuid4()), 'reason': 'Changed from the room'} | body)

    def saved(self, action='website.save', *, change):
        """The website's settings changed through the room: `change(settings)` edits a copy of what it read."""
        read = self.room('website.read')
        settings = deepcopy(read['settings'])
        change(settings)
        return self.change(action, {'revision': read['revision'], 'settings': settings})

    def to_do(self, booking, **options):
        """Every item of the master's payments "To do" for this booking."""
        listed = self.room('payments.list', {}, **options)
        return [item for item in listed['to_do']['refunds'] + listed['to_do']['cases'] if item['reference'] == booking.request]


def at_once(*calls):
    """Every call from its own thread, let go together; their answers in order."""
    answers, gate = [None] * len(calls), Barrier(len(calls))

    def run(place, call):
        gate.wait()
        try:
            answers[place] = call()
        except BaseException as problem:  # shown by the test, never lost in a thread
            answers[place] = problem
    threads = [Thread(target=run, args=(place, call)) for place, call in enumerate(calls)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(120)
    for answer in answers:
        if isinstance(answer, BaseException):
            raise answer
    return answers


def until(ready, seconds=20):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if ready():
            return True
        time.sleep(.05)
    return False


__all__ = ('ABROAD', 'ALL_DAY', 'Booking', 'CUSTOMER_PHONE', 'Customer', 'FEE', 'Joined', 'LANGUAGES', 'LONG_CHAT', 'LONG_FEE', 'MEET',
           'NIGHT', 'OTHER_FEE', 'RULE', 'WAYS', 'ZONE', 'at_once', 'date', 'document', 'until')
