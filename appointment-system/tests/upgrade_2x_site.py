"""The website of `test_upgrade_from_2x`: the real application of whichever release's folder this runs in, over the
database the rows were made in, all invented.

`test_upgrade_from_2x` copies this file beside `upgrade_2x_rows.py` and runs it inside the earlier release's folder and
inside this one, before and after the upgrade: `python -m upgrade_2x_site <command> <facts file> <answers file>`.

- `visitors`: people who are half way when the upgrade comes (a page just opened, a booking being paid, one paid too
  late, one opened by its link), made over HTTP; what they hold in their browser goes into the facts file.
- `answers`: every stored answer there is, read twice (a member that differs between two reads one after the other is
  the time of the read, not an answer: it is named in `moving`).
- `carry_on`: those people finish, new ones come, and the team uses its screens; each step's status and code.
- `worker`: what the background worker finds (its plan, then the lanes that send) as this folder's website answers it.
- `half_way`: the message, email and calendar event the earlier release's worker had taken when the upgrade came, finished.
- `new_things`: what only this release can do, over the rows the earlier one left.
- `backup`, `read_backup`, `open_backup`: the encrypted daily copy made, checked and opened by this folder's own package.

Every login reaches the database as the website does (one connection a call, its own limits, `validate_caller` first);
only the transport is the test's own (the owned target's local socket). The payment provider, Google, the messaging
provider and the bot check are the test suite's own stand-ins.
"""
import base64
from copy import deepcopy
import hashlib
import hmac
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import psycopg
from psycopg.conninfo import conninfo_to_dict

from appointment_system import booking_link, configuration
from appointment_system.configuration import Profile
from appointment_system.settings import BusinessSettings, Installation
from appointment_system.storage import Store
from tools.checks.sql_target import SQLTarget, literal
from tests import plug_room as room
from tests.test_plug_end_to_end import GOOGLE_CLIENT, WEB, GooglePretend, Person, Session, hosting, keys

ORIGIN = room.WEBSITE_ORIGIN
CODE = 123456
SECRET = 'synthetic-secret'
SOCKETS = psycopg.connect


def over_the_socket(folder):
    """`psycopg.connect` as the application calls it, to the owned target's socket instead of the network."""
    def connect(conninfo='', **values):
        asked = conninfo_to_dict(conninfo) | values
        kept = {name: value for name, value in values.items() if name in ('cursor_factory', 'prepare_threshold', 'autocommit')}
        return SOCKETS(host=folder, dbname=asked['dbname'], user=asked['user'], **kept)
    return connect


class Reader:
    """The published booking switch, as the site's own reader answers it."""

    def __init__(self, epoch):
        self.epoch = epoch

    async def read(self):
        return {'enabled': True, 'activation_epoch': self.epoch}


class Passed:
    """The bot check, passed."""

    def verify(self, *arguments, **values):
        from appointment_system.turnstile import VERIFIED
        return VERIFIED


class Site:
    def __init__(self, facts):
        self.facts = facts
        self.db = SQLTarget(os.environ['BOOKING_SQL_TEST_TARGET'])
        self.db.check_owned()
        patch.object(psycopg, 'connect', over_the_socket(self.db.native_socket())).start()
        patch('secrets.randbelow', return_value=CODE).start()
        self.owner = SOCKETS(host=self.db.native_socket(), dbname='postgres', user='postgres', autocommit=True)
        self.declared = self.db.value('SELECT specification FROM appointment_system.installation;')
        # The website's own settings file, as it was when the website was made: a later save never changes it.
        self.document = facts.get('document') or self.db.value('SELECT p.specification FROM appointment_system.booking_policies p JOIN '
                                      'appointment_system.intake_settings i ON i.policy_version=p.version;')
        patch.object(configuration, '_profile', Profile(Installation.parse(self.declared),
                                                        BusinessSettings.parse(self.document))).start()
        packaged = json.loads(Path('release.json').read_text())
        self.release = packaged['release']
        # The website's own package digest, which its background worker must name too (an installed copy has its own).
        self.digest = os.environ.get('UPGRADE_DIGEST') or packaged['content_digest']
        self.application()

    def store(self, purpose, login):
        return Store('host=localhost port=5432 dbname=postgres user=' + login +
                     ' password=synthetic-test-only sslmode=verify-full', expected_host='localhost', purpose=purpose)

    def application(self):
        from appointment_system.application import create_application
        from appointment_system.google_oauth import GoogleOAuth, GrantCipher, OAuthSettings, resource_owners, resource_roles
        from appointment_system.google_resources import ResourceCipher, Resources
        from appointment_system.keys import KeyRing
        from appointment_system.payment_configuration import ModeRule
        from appointment_system.plug_routes import wiring_from_environment
        from appointment_system.razorpay import Credentials, order_receipt
        from appointment_system.recovery import Accounts
        from appointment_system.secret_configuration import booking_settings
        from appointment_system.service_control import ControlDatabase, settings_from_environment
        from appointment_system.studio import StudioServices
        from appointment_system.webhook import WebhookAccount, WebhookRegistry
        from tests.test_application import environment, protection
        from tests.test_contact_protection import keys as contact_keys
        from appointment_system.email_configuration import connection as mail_connection
        from appointment_system.recovery_contract import RecoveryRuntime
        from appointment_system.resend_email import ResendSender
        from appointment_system.worker_access import WorkerKey
        from tests.test_mail_contracts import document
        from tests.test_owed_p4_message_delivery import Connector, code_keys, practice

        def ring(purpose, byte):
            return KeyRing.parse(protection(purpose, byte), installation_id=self.declared['installation_id'],
                                 environment='test', purpose=purpose)
        google = GooglePretend()
        clients = [dict(client_id=GOOGLE_CLIENT, client_secret=SECRET, kind='web')]
        resources = {name: dict(owner_email=resource_owners()[resource_roles()[name]], active_client=GOOGLE_CLIENT,
                                retained_clients=[GOOGLE_CLIENT]) for name in sorted(resource_roles())}
        registry = Resources(dict(version=1, installation_id=self.declared['installation_id'], environment='test',
                                  purpose='google-resource-connections', clients=clients, resources=resources),
                             ResourceCipher(ring('google-resource-grant', 13)), transport=httpx.MockTransport(google))
        self.google_metadata = registry.metadata()
        studio = StudioServices(GoogleOAuth(OAuthSettings(GOOGLE_CLIENT, SECRET, ORIGIN)),
                                GrantCipher(GOOGLE_CLIENT, ring('google-grant', 6)), registry)
        values = hosting()
        company = settings_from_environment(environment=values)
        self.company = ControlDatabase(company)
        plug = wiring_from_environment(values, company_settings=company, company=self.company,
                                       portal_store=self.store('provider', 'abs_provider'), studio=studio, publisher=None,
                                       wake=Mock(publish=Mock(return_value=True)), release=self.release)
        self.settings = booking_settings(environment())
        adapter = Mock(credentials=Credentials('SyntheticMerchant', 'test', 'fixture', 'rzp_test_A1', SECRET), creation_allowed=True)

        def order(identifier, amount, **state):
            return dict(id='order_' + str(identifier)[:8], entity='order', amount=amount, currency='INR',
                        receipt=order_receipt(identifier, 'test'), partial_payment=False, status='created', amount_paid=0,
                        amount_due=amount)
        adapter.create_order.side_effect = order
        adapter.order.side_effect = lambda order_id: self.order(order_id, order)
        adapter.payment.side_effect = lambda payment: dict(
            entity='payment', id=payment, order_id=payment.replace('pay', 'order', 1), status='captured',
            amount=60000, currency='INR', amount_refunded=0, captured=True)
        adapter.order_payments.return_value = {'entity': 'collection', 'count': 0, 'items': []}
        self.link_keys = booking_link.LinkKeys(ring('booking-link', 21))
        self.contact = contact_keys()
        self.connector = Connector()
        self.emails = []
        # The sending account the fixtures stored (`configure_mail_connection`), with its one key.
        declared = mail_connection(json.dumps(document() | {
            'account_id': 'synthetic', 'active_key_id': 'key1', 'keys': [{'key_id': 'key1', 'secret': 're_' + 'a' * 24}],
            'legacy_identities': []}))
        self.sender = ResendSender(declared.pinned('key1'), transport=httpx.MockTransport(self.posted), declared=declared,
                                   mode=practice(), every_email=True)
        self.worker_key = WorkerKey(base64.urlsafe_b64encode(bytes([5]) * 32).decode())
        self.background = self.store('worker', 'abs_worker')
        epoch = self.db.scalar('SELECT activation_epoch::text FROM appointment_system.control_product_state;')
        self.app = create_application(
            self.store('web', WEB), self.settings, verified_client_address=lambda request: '127.0.0.1',
            payment_accounts=Accounts([adapter], current_versions={('SyntheticMerchant', 'test'): 'fixture'},
                                      providers={'SyntheticMerchant': 'asha'}),
            webhook_account=WebhookRegistry((WebhookAccount('SyntheticMerchant', 'test', ('synthetic-webhook-secret',)),)),
            payment_mode_rule=ModeRule('test', False, 'test'), projection_reader=Reader(epoch), studio_services=studio,
            company_settings=company, company_database=self.company, wake_publisher=Mock(), plug=plug,
            contact_secrets=self.contact, contact_delivery_ready=True, message_mode=practice(), phone_code_keys=code_keys(),
            turnstile=Passed(), booking_link_keys=self.link_keys, email_sender=self.sender,
            worker_store=self.background, recovery_worker_key=self.worker_key, email_worker_key=self.worker_key,
            worker_key=self.worker_key, recovery_release=RecoveryRuntime(self.digest), message_connector=self.connector,
            message_values_keys=code_keys())

    def posted(self, request):
        """The email provider: it takes every email."""
        self.emails.append(json.loads(request.content))
        return httpx.Response(200, json={'id': str(uuid4())}, headers={'content-type': 'application/json'})

    def order(self, order_id, order):
        row = self.db.value("SELECT to_jsonb(b) FROM appointment_system.bookings b JOIN appointment_system.payment_orders o ON "
                            'o.booking_id=b.id WHERE o.provider_order_id=' + literal(order_id) + ';')
        return order(row['id'], row['amount_paise']) | {'id': order_id}

    # ---- a visitor's browser ----

    def browser(self, held=None):
        """A browser: its cookies and the receipt secret it made, kept in the facts file between two releases."""
        client = TestClient(self.app, base_url=ORIGIN, raise_server_exceptions=False, follow_redirects=False)
        client.receipt = held['receipt'] if held else self.settings.receipt_key.issue()
        for name, value in (held or {}).get('cookies', {}).items():
            client.cookies.set(name, value, domain='practice.example.test', path='/')
        client.held = held or {}
        return client

    def saved(self, client, **facts):
        return client.held | {'receipt': client.receipt, 'cookies': dict(client.cookies)} | facts

    def post(self, client, path, body, **headers):
        return client.post(path, json=body, headers={'Origin': ORIGIN, 'x-booking-receipt': client.receipt} | headers)

    def times(self, client, provider, day, **options):
        return client.get('/api/availability', params={'service_id': provider + '-first', 'day': day, 'questions': 1} | options)

    def free(self, client, provider):
        """The free times of the first late day that still has any."""
        for days in range(15, 21):
            answer = self.times(client, provider, self.day(days))
            if answer.status_code != 200 or answer.json()['slots']:
                break
        return answer

    def body(self, offered, provider, *, payment, local=0, **changes):
        promise = self.db.scalar('SELECT appointment_system.settings_digest(appointment_system.booking_promise_route(' + ','.join(
            literal(value) for value in (provider, provider + '-first', payment)) + '));') if payment == 'direct' else offered['promise']
        return {'request_id': str(uuid4()), 'full_name': 'Synthetic Visitor', 'phone': '+9198' + str(uuid4().int)[:8],
                'email': 'visitor@example.com', 'service_id': provider + '-first', 'starts_at': offered['slots'][local]['starts_at'],
                'questions': 1, 'birth_date': '1990-04-12', 'birth_time': '06:30', 'birth_place': 'Synthetic town', 'notes': '',
                'normalization_version': 3, 'promise': promise, 'payment': payment,
                'booking_for': 'self', 'language': 'en', 'age_years': 40, 'turnstile_token': 'synthetic.token'} | changes

    def verify(self, client):
        """The payment window's own answer brought back by the page: the order, the payment and their signature."""
        order = client.held['order']
        payment = order.replace('order', 'pay', 1)
        signature = hmac.new(SECRET.encode(), (order + '|' + payment).encode(), hashlib.sha256).hexdigest()
        return self.post(client, '/api/checkout/verify-payment', {
            'request_id': client.held['request'], 'razorpay_order_id': order, 'razorpay_payment_id': payment,
            'razorpay_signature': signature})

    def day(self, days):
        return self.db.scalar("SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date+" + str(days) + ')::text;')

    # ---- the control room ----

    def sessions(self):
        return {'master': Session(Person('master')), 'owner': Session(Person('client_owner')),
                'staff': Session(Person('client_staff', 'asha'))}

    def ask(self, session, action, body=None):
        person = session.person
        headers, content = room.request(action, body or {}, role=person.role, sub=person.sub, provider=person.provider,
                                        grants=person.grants, sid=session.sid, start=session.sst, sxp=session.sxp)
        with TestClient(self.app, base_url=ORIGIN, raise_server_exceptions=False, follow_redirects=False) as client:
            return client.post(room.PREFIX + action, content=content, headers=headers)


def said(response):
    """A step's outcome: its status, and its own code or state."""
    try:
        body = response.json()
    except ValueError:
        return [response.status_code, None]
    if not isinstance(body, dict):
        return [response.status_code, None]
    return [response.status_code, body.get('code') or (body.get('receipt') or body).get('appointment_state')
            or ('saved' if body.get('saved') else None)]


def visitors(site):
    """The people who are half way. Every step here must succeed: this is the earlier release on its own database."""
    site.db.scalar('SELECT appointment_system.configure_google_resources(' + literal(site.google_metadata) + '::jsonb);')
    site.db.value('SELECT appointment_system.plug_operator_limits(6000,600,100000);', role='abs_maintenance')
    people = {}

    def expect(response, status=200):
        if response.status_code != status:
            raise AssertionError([str(response.request.url), response.status_code, response.text])
        return response.json()

    def opened():
        client = site.browser()
        expect(site.post(client, '/api/checkout-context', {}))
        return client
    # Reads a day's free times and is still filling in the form.
    client, day = opened(), site.day(18)
    people['reading'] = site.saved(client, offered=expect(site.times(client, 'asha', day)), day=day)
    # In the payment window; and in it while the hold ends.
    for index, name in enumerate(('paying', 'paying_late')):
        client = opened()
        body = site.body(expect(site.times(client, 'asha', site.day(19))), 'asha', payment='online', local=index)
        answer = expect(site.post(client, '/api/checkout', body))
        people[name] = site.saved(client, request=body['request_id'], order=answer['checkout']['order_id'], body=body)
    # Has booked, paid directly.
    client = opened()
    body = site.body(expect(site.times(client, 'meera', site.day(19))), 'meera', payment='direct', meeting='phone')
    answer = expect(site.post(client, '/api/checkout', body))
    people['booked'] = site.saved(client, request=body['request_id'], body=body)
    # Opens a booking with a one-time code.
    client = opened()
    asked = expect(site.post(client, LOOKUP('start'), {'operation_id': str(uuid4()), 'phone': '+919876543212', 'language': 'en',
                                                       'turnstile_token': 'synthetic.token'}))
    found = expect(site.post(client, LOOKUP('check'), {'operation_id': str(uuid4()), 'challenge': asked['challenge'],
                                                       'code': str(CODE)}))
    people['looking'] = site.saved(client, grant=found['grant'])
    for name in ('paying', 'paying_late', 'booked'):
        row = site.db.value("SELECT jsonb_build_object('booking',b.id,'claim',c.id,'number',b.booking_number) FROM "
                            'appointment_system.bookings b JOIN appointment_system.slot_claims c ON c.booking_id=b.id WHERE '
                            'b.request_id=' + literal(people[name]['request']) + ';')
        people[name] |= row
    late = literal(people['paying_late']['booking'])
    site.db.sql("UPDATE appointment_system.bookings SET created_at=created_at-interval '40 minutes',hold_expires_at="
                "hold_expires_at-interval '40 minutes' WHERE id=" + late + ';')
    site.db.scalar('SELECT appointment_system.expire_holds();', role='abs_worker')
    site.facts['document'] = site.document
    # The team is signed in, with every screen read once.
    for session in site.sessions().values():
        expect(site.ask(session, 'plug.hello'))
        expect(site.ask(session, 'bookings.range', {'month': site.day(7)}))
    return people


def LOOKUP(name):
    from appointment_system.booking_lookup import LOOKUP_PATHS
    return LOOKUP_PATHS[name]


def one_reading(site):
    """Every stored answer: by function for every booking there is, and by route for whoever holds what it needs."""
    found, facts = {}, site.facts
    rows = site.db.value("SELECT jsonb_agg(jsonb_build_object('id',b.id,'request',b.request_id,'number',b.booking_number,"
                         "'claims',(SELECT coalesce(jsonb_agg(c.id ORDER BY c.id),'[]'::jsonb) FROM appointment_system.slot_claims c WHERE "
                         'c.booking_id=b.id)) ORDER BY b.id) FROM appointment_system.bookings b;')
    web = site.store('web', WEB)
    epoch = facts['epoch']
    browser = site.browser()

    def read(name, call):
        try:
            answer = call()
        except Exception as error:  # an answer too: the same refusal must come before and after
            answer = [type(error).__name__, str(error)[:200]]
        found[name] = [answer.status_code, answer.json()] if hasattr(answer, 'status_code') else answer
    people = site.sessions()
    for row in rows:
        read('receipt ' + row['id'], lambda: web.receipt_snapshot(row['request']))
        link = site.link_keys.token(row['id'], 1)
        read('by link ' + row['id'], lambda: site.post(browser, booking_link.PATH, {'token': link}))
        site.owner.execute('TRUNCATE appointment_system.request_limits')
        for who, session in people.items():
            for claim in row['claims']:
                read(who + ' detail ' + claim, lambda: site.ask(session, 'bookings.detail', {'claim_id': claim}))
                read(who + ' free times ' + claim, lambda: site.ask(session, 'bookings.free_times', {'claim_id': claim}))
            read(who + ' reference ' + row['id'], lambda: site.ask(session, 'bookings.find', {'reference': row['request']}))
            read(who + ' number ' + row['id'], lambda: site.ask(session, 'bookings.find', {'number': row['number']}))
    for name, person in facts['people'].items():
        if person.get('request'):
            read('status ' + name, lambda: site.post(site.browser(person), '/api/checkout/status', {'request_id': person['request']}))
    person = facts['people']['looking']
    read('my bookings', lambda: site.post(site.browser(person), LOOKUP('list'), {'grant': person['grant']}))
    for row in rows:
        read('my booking ' + row['id'], lambda: site.post(site.browser(person), LOOKUP('list'),
                                                          {'grant': person['grant'], 'request_id': row['request']}))
        site.owner.execute('TRUNCATE appointment_system.request_limits')
    for who, session in people.items():
        for days in (0, 7, 14):
            read(who + ' day ' + str(days), lambda: site.ask(session, 'bookings.range', {'day': site.day(days)}))
        read(who + ' month', lambda: site.ask(session, 'bookings.range', {'month': site.day(7)}))
        read(who + ' weeks', lambda: site.ask(session, 'bookings.range', {'from': site.day(0), 'to': site.day(20)}))
        read(who + ' search', lambda: site.ask(session, 'bookings.find', {'name': 'Synthetic'}))
        for action in ('hours.read', 'fees.read', 'website.read', 'site.state', 'inquiries.list', 'payments.list', 'messages.state'):
            read(who + ' ' + action, lambda: site.ask(session, action))
        read(who + ' plug.hello', lambda: site.ask(session, 'plug.hello'))
    read('policy', lambda: browser.get('/api/booking-policy'))
    for provider in ('asha', 'meera'):
        for days in (5, 6, 13, 20):
            read(provider + ' times ' + str(days), lambda: site.times(browser, provider, site.day(days)))
        for route in ('online', 'direct'):
            read(provider + ' promise ' + route, lambda: site.db.value(
                "SELECT jsonb_build_object('promise',p,'digest',appointment_system.settings_digest(p)) FROM (SELECT "
                'appointment_system.booking_promise_route(' + literal(provider) + ',' + literal(provider + '-first') + ',' +
                literal(route) + ')) t(p);'))
    read('public read', lambda: site.db.value('SELECT appointment_system.public_read();', role='appointment_system_public_read'))
    read('plug state', lambda: site.db.value("SELECT to_jsonb(p)-'seen_kids_at' FROM appointment_system.plug_state p;"))
    read('checkout snapshot digests', lambda: site.db.value(
        "SELECT jsonb_object_agg(id,jsonb_build_array(service_snapshot->>'promise_digest',appointment_system.settings_digest("
        "service_snapshot->'promise'),policy_version)) FROM appointment_system.bookings;"))
    return found


def leaves(value, path=()):
    if isinstance(value, dict):
        for name, item in value.items():
            yield from leaves(item, path + (name,))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from leaves(item, path + (index,))
        yield path + ('#',), len(value)
    else:
        yield path, value


def answers(site):
    first, second = one_reading(site), one_reading(site)
    one, two = dict(leaves(first)), dict(leaves(second))
    return {'answers': [[list(path), value] for path, value in one.items()],
            'moving': [list(path) for path in one.keys() | two.keys() if one.get(path, ...) != two.get(path, ...)]}


def carry_on(site):
    """The half-way people finish, new people come and the team works. Each step is named; a step never stops the rest."""
    steps, people = {}, site.facts['people']

    def step(name, call):
        try:
            answer = call()
        except Exception as error:
            steps[name] = ['raised', type(error).__name__ + ': ' + str(error)[:200]]
            return None
        steps[name] = said(answer)
        return answer
    step('policy', lambda: site.browser().get('/api/booking-policy'))
    # The person still filling in the form books what the page offered before.
    client = site.browser(people['reading'])
    body = site.body(people['reading']['offered'], 'asha', payment='online')
    answer = step('reading: checkout', lambda: site.post(client, '/api/checkout', body))
    if answer is not None and answer.status_code == 200:
        client.held |= {'request': body['request_id'], 'order': answer.json()['checkout']['order_id']}
        step('reading: pays', lambda: site.verify(client))
    for name in ('paying', 'paying_late'):
        client = site.browser(people[name])
        step(name + ': pays', lambda: site.verify(client))
        step(name + ': receipt', lambda: site.post(client, '/api/checkout/status', {'request_id': client.held['request']}))
    client = site.browser(people['booked'])
    step('booked: receipt', lambda: site.post(client, '/api/checkout/status', {'request_id': client.held['request']}))
    step('booked: private link', lambda: site.post(client, booking_link.PATH, {
        'token': site.link_keys.token(client.held['booking'], 1)}))
    client = site.browser(people['looking'])
    step('looking: list', lambda: site.post(client, LOOKUP('list'), {'grant': client.held['grant']}))
    # New people, one for each way and route.
    for name, provider, payment, changes in (
            ('new online', 'asha', 'online', {}), ('new direct', 'asha', 'direct', {}),
            ('new video', 'meera', 'direct', {'meeting': 'google_meet'}), ('new phone', 'meera', 'direct', {'meeting': 'phone'}),
            ('new in person', 'meera', 'direct', {'meeting': 'in_person'}),
            ('new for another', 'meera', 'direct', {'meeting': 'phone', 'booking_for': 'other', 'declaration': True,
                                                   'booker_name': 'Ravi Menon', 'relation': 'spouse'})):
        client = site.browser()
        step(name + ': context', lambda: site.post(client, '/api/checkout-context', {}))
        offered = step(name + ': times', lambda: site.free(client, provider))
        if offered is None or offered.status_code != 200 or not offered.json()['slots']:
            continue
        body = site.body(offered.json(), provider, payment=payment, **changes)
        answer = step(name + ': checkout', lambda: site.post(client, '/api/checkout', body))
        if payment == 'online' and answer is not None and answer.status_code == 200:
            client.held = {'request': body['request_id'], 'order': answer.json()['checkout']['order_id']}
            step(name + ': pays', lambda: site.verify(client))
    client = site.browser()
    step('lookup: context', lambda: site.post(client, '/api/checkout-context', {}))
    asked = step('lookup: start', lambda: site.post(client, LOOKUP('start'), {
        'operation_id': str(uuid4()), 'phone': people['booked']['body']['phone'], 'language': 'en', 'turnstile_token': 'synthetic.token'}))
    if asked is not None and asked.status_code == 200:
        found = step('lookup: check', lambda: site.post(client, LOOKUP('check'), {
            'operation_id': str(uuid4()), 'challenge': asked.json()['challenge'], 'code': str(CODE)}))
        if found.status_code == 200:
            step('lookup: list', lambda: site.post(client, LOOKUP('list'), {'grant': found.json()['grant']}))
    step('interest', lambda: site.post(client, '/api/interest/start', {
        'request_id': str(uuid4()), 'teacher_id': 'asha', 'offer_id': 'intro-course', 'name': 'Synthetic Visitor',
        'phone': '+919876511111', 'email': 'visitor@example.com', 'topics': [], 'note': '', 'consent': True, 'language': 'en',
        'turnstile_token': 'synthetic.token'}, **{'X-Enquiry-Receipt': site.contact.receipt_keys.issue()}))
    the_team(site, step)
    return steps


def the_team(site, step):
    """The room's screens: every read, then every write, as the version of the website that is published serves them."""
    rows, people = site.facts['bookings'], site.sessions()

    def ask(who, action, **body):
        return step(who + ' ' + action, lambda: site.ask(people[who], action, body))

    def write(who, action, name='', **body):
        return step((who + ' ' + action + ' ' + name).strip(), lambda: site.ask(people[who], action, {
            'operation_id': room.operation(), 'reason': 'Changed from the room'} | body))
    for who in people:
        for action in ('plug.hello', 'hours.read', 'site.state'):
            ask(who, action)
        ask(who, 'bookings.range', month=site.day(7))
    for who in ('master', 'owner'):
        for action in ('fees.read', 'website.read', 'inquiries.list', 'payments.list'):
            ask(who, action)
    ask('master', 'messages.state')

    def start(name, days, local):
        booked = rows[name]
        times = site.ask(people['master'], 'bookings.free_times', {'claim_id': booked['claim']})
        free = times.json()['times'] if times.status_code == 200 else []
        chosen = [item['starts_at'] for item in free if site.db.scalar(
            "SELECT (" + literal(item['starts_at']) + "::timestamptz AT TIME ZONE 'Asia/Kolkata')::date::text;") == site.day(days)]
        return (chosen + [item['starts_at'] for item in free] + [''])[local]
    for who, name in (('master', 'paid_talk'), ('owner', 'paid_free_until'), ('staff', 'paid_one_change')):
        ask(who, 'bookings.free_times', claim_id=rows[name]['claim'])
        write(who, 'bookings.move', claim_id=rows[name]['claim'], expected_revision=1, starts_at=start(name, 21, 0))
    write('master', 'bookings.cancel', claim_id=rows['paid_soon_talk']['claim'], expected_revision=1, asked_by='visitor')
    write('master', 'bookings.cancel', 'paid directly', claim_id=rows['direct_phone']['claim'], expected_revision=1)
    write('owner', 'bookings.cancel', 'has taken place', claim_id=rows['past']['claim'], expected_revision=1)
    write('owner', 'bookings.correct_contact', reference=rows['direct_google_meet']['request'], expected_revision=1,
          verification_confirmed=True, phone='+919876543298')
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo
    opens = datetime.fromisoformat(site.day(18) + 'T11:15:00').replace(tzinfo=ZoneInfo('Asia/Kolkata'))
    closed = write('owner', 'bookings.close_time', resource_id='meera', starts_at=opens.isoformat(),
                   ends_at=(opens + timedelta(minutes=45)).isoformat())
    if closed is not None and closed.status_code == 200:
        write('owner', 'bookings.open_time', claim_id=closed.json()['claim_ids'][0])
    fees = site.ask(people['master'], 'fees.read')
    if fees.status_code == 200:
        changed = deepcopy(fees.json()['settings'])
        changed['services'][0]['pricing']['amount_paise'] = 70000
        write('master', 'fees.save', revision=fees.json()['revision'], settings=changed)
    website = site.ask(people['master'], 'website.read')
    if website.status_code == 200:
        write('master', 'website.save', revision=website.json()['revision'],
              settings=deepcopy(website.json()['settings']) | {'notice_minutes': 90})
    hours = site.ask(people['owner'], 'hours.read')
    if hours.status_code == 200:
        meera = [item for item in hours.json()['providers'] if item['id'] == 'meera'][0]
        contact = [item for item in site.ask(people['master'], 'website.read').json()['contacts'] if item['provider'] == 'meera'][0]
        write('owner', 'hours.save', provider='meera', revision=meera['revision'], profile={
            'hours': meera['hours'][:3], 'contact_hours': meera['contact_hours'], 'contact': contact['contact'],
            'answering_phone': contact['answering_phone']})
    for enabled in (False, True):
        switch = site.db.value("SELECT jsonb_build_object('generation',restore_generation,'revision',revision::text) FROM "
                               'appointment_system.control_product_state WHERE singleton;')
        write('master', 'site.booking', 'on' if enabled else 'off', enabled=enabled, **switch)
        site.db.sql('UPDATE appointment_system.control_product_state SET enabled=requested_enabled,winning_operation=NULL;'
                    'DELETE FROM appointment_system.control_command_progress;DELETE FROM appointment_system.control_publications;')
    write('master', 'connections.link', resource='agency_sheet')


def new_things(site):
    """What only this release can do, asked over the rows the earlier one left: its message pack loaded, its settings
    saved, a booking moved for whoever asked, one cancelled by the customer herself, a chat booked."""
    from tests.test_default_words import registered, words
    from tools.format3 import pack_builder
    steps, rows, people = {}, site.facts['bookings'], site.sessions()

    def step(name, call):
        try:
            answer = call()
        except Exception as error:
            steps[name] = ['raised', type(error).__name__ + ': ' + str(error)[:200]]
            return None
        steps[name] = said(answer) if hasattr(answer, 'status_code') else answer
        return answer

    def write(who, action, name, **body):
        return step(name, lambda: site.ask(people[who], action, {
            'operation_id': room.operation(), 'reason': 'Changed from the room'} | body))

    def save(action, name, change):
        read = site.ask(people['master'], action.replace('save', 'read')).json()
        settings = deepcopy(read['settings'])
        change(settings)
        return write('master', action, name, revision=read['revision'], settings=settings)

    def lookup(client, **body):
        return site.post(client, LOOKUP('list'), {'grant': client.held['grant']} | body)
    hello = site.ask(people['master'], 'plug.hello').json()
    steps['features'] = hello['features']
    # Before any setting: a move that says who asked for it.
    times = site.ask(people['master'], 'bookings.free_times', {'claim_id': rows['paid_free_until']['claim']}).json()['times']
    write('master', 'bookings.move', 'move with who asked', claim_id=rows['paid_free_until']['claim'], expected_revision=1,
          starts_at=times[-1]['starts_at'], asked_by='visitor')
    pack = registered(pack_builder.build(words(), ORIGIN).pack)
    step('message pack', lambda: site.db.value('SELECT appointment_system.configure_message_pack(' + literal(pack) +
                                               "::jsonb,'The new lines')->'digest';"))
    if steps['message pack'] == pack['digest']:
        steps['message pack'] = 'loaded'

    def visitors_rules(settings):
        settings.update(contact_rule={'phone': ['phone_in', 'whatsapp']}, email_required=True, self_cancel=True,
                        notice_bands=[{'start': '22:00', 'end': '06:00', 'notice_minutes': 720}])
        settings['messages']['grid']['booking_cancelled'] = {'whatsapp': False, 'sms': True, 'email': True}
        for item in settings['providers']:
            if item['id'] == 'asha':
                item['cancellation'] = {'rule': 'refund_then_move', 'hours': 24}
                item['payment'].update(online=True, direct=False, online_only=True)

    def ways_and_fees(settings):
        for item in settings['services']:
            if item['id'] == 'meera-first':
                item.update(meetings=['chat', *item['meetings']], fees={'chat': 30000})
    save('website.save', 'website settings', visitors_rules)
    save('fees.save', 'ways and fees', ways_and_fees)
    client = site.browser(site.facts['people']['looking'])
    # A booking made before all this, cancelled by the customer herself under the rule it was booked under.
    shown = step('my booking', lambda: lookup(client, request_id=rows['paid_one_change']['request']))
    offer = shown.json().get('cancel') if shown is not None and shown.status_code == 200 else None
    steps['my booking says'] = offer
    row = site.db.value('SELECT to_jsonb(b) FROM appointment_system.bookings b WHERE id=' + literal(rows['paid_one_change']['booking']) + ';')
    step('customer cancels', lambda: site.post(client, '/api/booking/cancel', {
        'operation_id': str(uuid4()), 'grant': client.held['grant'], 'request_id': rows['paid_one_change']['request'],
        'revision': row['revision'], 'refund': (offer or {}).get('refund', 'talk'), 'amount_paise': (offer or {}).get('amount_paise', 0)}))
    late = site.browser(site.facts['people']['paying_late'])
    step('pays late', lambda: site.verify(late))
    client = site.browser()
    step('chat: context', lambda: site.post(client, '/api/checkout-context', {}))
    offered = step('chat: times', lambda: site.free(client, 'meera'))
    if offered is not None and offered.status_code == 200 and offered.json()['slots']:
        step('chat: checkout', lambda: site.post(client, '/api/checkout', site.body(
            offered.json(), 'meera', payment='direct', meeting='chat')))
    steps['rows'] = {name: site.db.value('SELECT to_jsonb(b) FROM appointment_system.bookings b WHERE id=' + literal(rows[name]['booking']) + ';')
                     for name in ('paid_free_until', 'paid_one_change')}
    return steps


SENDING = ('messages', 'verification_sms', 'notification_email', 'verification_email')


def worker(site):
    """The background worker's visits, as it makes them: a plan, a turn of each lane that sends, the end; until those
    lanes have nothing left. The reminder of a booking days away has come due."""
    client = TestClient(site.app, base_url=ORIGIN, raise_server_exceptions=False)
    headers = {'Authorization': 'Bearer ' + site.worker_key.value}
    reminded = site.facts['bookings']['direct_in_person']['booking']
    site.db.sql("UPDATE appointment_system.message_jobs SET next_attempt_at=clock_timestamp() WHERE kind='reminder' AND state='pending' "
                'AND booking_id=' + literal(reminded) + ';')
    said, processed, attention = [], 0, 0
    for _ in range(150):
        run = {'run_id': str(uuid4()), 'release_digest': site.digest}
        plan = client.post('/api/internal/worker/plan', json=run | {'scheduled_at': int(time.time() * 1000)}, headers=headers)
        if plan.status_code != 200:
            return {'plan': [plan.status_code, plan.json().get('code')], 'processed': processed}
        due = {name: item['remaining_due'] for name, item in plan.json()['lanes'].items()}
        turns = 0
        for lane in SENDING:
            if due.get(lane):
                turn = client.post('/api/internal/worker/' + lane, json=run | {'generation': plan.json()['generation']}, headers=headers)
                said.append([lane, turn.status_code] + ([turn.json()['code'], turn.json()['processed']] if turn.status_code == 200 else []))
                turns += turn.json().get('processed', 0) if turn.status_code == 200 else 0
        client.post('/api/internal/worker/end', json=run, headers=headers)
        processed += turns
        if not turns:
            break
    sent = site.db.value("SELECT coalesce(jsonb_object_agg(kind,states),'{}'::jsonb) FROM (SELECT kind,jsonb_object_agg(state,n) states FROM ("
                         'SELECT kind,state,count(*) n FROM appointment_system.message_jobs GROUP BY kind,state) s GROUP BY kind) t;')
    reminder = site.db.value("SELECT jsonb_agg(DISTINCT state) FROM appointment_system.message_jobs WHERE kind='reminder' AND "
                             'booking_id=' + literal(reminded) + ';')
    return {'plan': [200, None], 'processed': processed, 'turns': said, 'due': due, 'messages': sent, 'reminder': reminder,
            'emails': len(site.emails), 'texts': len(site.connector.calls)}


def half_way(site):
    """The three jobs the earlier release's worker had taken: it comes back with its answer after the upgrade. (Each is
    still its own: the test takes longer than a job may, so its time is given again first.)"""
    from appointment_system.connection import StorageUnavailable
    from appointment_system.email_messages import message_hash, render_format3_message
    from appointment_system.message_pack import from_store, pack_row
    facts, store, saved = site.facts, site.background, {}
    message, email, calendar = facts['message_job'], facts['email_job'], facts['calendar_job']
    # The stages are played minutes after the rows were made, and one after the other. What runs out by itself (a code, a
    # page's own key, the hold of who is paying) gets those minutes back, so each stage finds it at the same moment.
    site.db.sql("""SET session_replication_role=replica;DO $$ DECLARE made timestamptz:=(SELECT max(created_at) FROM
      appointment_system.message_jobs);passed interval:=clock_timestamp()-made; BEGIN
      UPDATE appointment_system.phone_code_challenges SET expires_at=expires_at+passed WHERE expires_at>made;
      UPDATE appointment_system.phone_code_grants SET expires_at=expires_at+passed WHERE expires_at>made;
      UPDATE appointment_system.checkout_contexts SET expires_at=expires_at+passed WHERE expires_at>made;
      UPDATE appointment_system.bookings SET hold_expires_at=hold_expires_at+passed WHERE hold_expires_at>made
       AND hold_expires_at+passed<=starts_at; END $$;""")
    for table, job in (('message_jobs', message), ('delivery_jobs', email), ('delivery_jobs', calendar)):
        site.db.sql('UPDATE appointment_system.' + table + " SET lease_expires_at=clock_timestamp()+interval '2 minutes' WHERE id=" +
                    literal(job['id']) + ' AND lease_token=' + literal(job['lease_token']) + ';')

    def attempt(name, call):
        try:
            saved[name] = call()
        except StorageUnavailable:  # the database refused it: the job is no longer this worker's
            saved[name] = 'refused'

    def email_sent():
        written = render_format3_message(email, from_store(pack_row(store, email['payload'])), site.link_keys)
        begun = store.begin_email_send(email, written, message_hash(written), binding=site.sender.binding(email, written))
        return begun is not None and store.finish_email_delivery(
            email | {'message_hash': begun['message_hash']}, str(uuid4()), None, False, 30)
    attempt('message', lambda: store.finish_message_job(message, 'sent', 'synthetic-request', None, False))
    attempt('email', email_sent)
    attempt('calendar', lambda: store.finish_google_delivery(calendar, 'failed', None, None, 'google_request_failed', 30))
    saved['states'] = [site.db.scalar('SELECT state FROM appointment_system.' + table + ' WHERE id=' + literal(job['id']) + ';')
                       for table, job in (('message_jobs', message), ('delivery_jobs', email), ('delivery_jobs', calendar))]
    return saved


def archive_facts(site):
    """What the backup's own functions need, from this folder's package, and the pinned age tool with the test's own key."""
    from appointment_system.backup.database import migration_hashes
    from appointment_system.backup.protocol import Identity
    declared = site.declared
    identity = Identity(declared['installation_id'], declared['project_id'], declared['environment'], declared['owners']['client_email'],
                        site.digest)
    return (identity, migration_hashes(Path('engine/appointment_system/migrations')), os.environ['BOOKING_AGE_BINARY'],
            json.loads(Path(os.environ['UPGRADE_AGE']).read_text()), Path(os.environ['UPGRADE_ARCHIVE']))


def refused(call):
    from appointment_system.backup.protocol import BackupError
    try:
        return call()
    except BackupError as error:
        return {'refused': str(error)}


def backup(site):
    """The daily copy as this folder's package makes it (its own snapshot, dump and encryption), with its manifest."""
    from datetime import datetime, timezone
    from appointment_system.backup.age_stream import hashed
    from appointment_system.backup.database import export_connection
    identity, ledger, binary, key, archive = archive_facts(site)
    tables = json.loads(Path('database/relations.json').read_text())

    def dump(snapshot):
        return subprocess.Popen(['docker', 'exec', '--user', 'postgres', site.db.name, 'pg_dump', '-U', 'abs_backup', '-d', 'postgres',
                                 '--format=custom', '--schema=appointment_system', '--no-owner', '--no-privileges',
                                 '--snapshot=' + snapshot['snapshot']], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)

    def export():
        with SOCKETS(host=site.db.native_socket(), dbname='postgres', user='abs_backup') as connection, connection.transaction():
            return export_connection(connection, identity, ledger, tables, archive, key['recipient'], binary, dump_factory=dump)
    facts = refused(export)
    if 'refused' in facts:
        return facts
    digest, size = hashed(archive)
    manifest = dict(version=1, purpose='database-export', **identity.fields(), source_commit='b' * 40, source_run='12345', source_attempt='1',
                    archive_name='appointment-' + identity.installation_id + '-12345-1.dump.age', archive_sha256=digest,
                    archive_bytes=size, created_at=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
                    schemas=['appointment_system'], database_contract=2,
                    **{name: value for name, value in facts.items() if name != 'snapshot'})
    archive.with_suffix('.json').write_text(json.dumps(manifest))
    return {'tables': len(facts['table_counts']), 'bookings': facts['table_counts']['appointment_system.bookings']}


def read_backup(site):
    """A copy read back by this folder's package: its own restore into a database of its own, and its own checks there."""
    from appointment_system.backup.database import validate_archive
    identity, ledger, binary, key, archive = archive_facts(site)
    manifest = json.loads(archive.with_suffix('.json').read_text())
    return refused(lambda: validate_archive(archive, identity, manifest, key['identity'], binary, ledger))


def open_backup(site):
    """The copy's own dump, decrypted, for a restore outside the package."""
    from appointment_system.backup.age_stream import authenticated_archive, hashed, restore_stream
    _, _, binary, key, archive = archive_facts(site)
    with authenticated_archive(archive, key['identity'], binary, *hashed(archive)) as opened, archive.with_suffix('.dump').open(
            'wb') as plain:
        restore_stream(opened, plain)
    return {'opened': True}


COMMANDS = {'visitors': visitors, 'answers': answers, 'carry_on': carry_on, 'new_things': new_things,
            'worker': worker, 'half_way': half_way, 'backup': backup, 'read_backup': read_backup, 'open_backup': open_backup}


def main(command, facts, answer):
    site = Site(json.loads(Path(facts).read_text()))
    result = COMMANDS[command](site)
    if command == 'visitors':
        Path(facts).write_text(json.dumps(site.facts | {'people': result}))
    Path(answer).write_text(json.dumps(result))


if __name__ == '__main__':
    main(*sys.argv[1:])
