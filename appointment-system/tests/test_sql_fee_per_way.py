"""rc.3, a fee for each way (087 `service_for_way`, 090's promise and checkout; docs/format-3-payments.md, "A fee for each
way"): the customer pays exactly the fee of the way they chose, on a real database and through the real application over
HTTP with a pretend payment company. The amount shown, the order's, the frozen terms', the receipt's, the messages' and
the one every exact-amount check compares are the same number, for one question or several; a fee changed after the page
was shown answers `promise_changed` and charges nothing. All invented."""
import hashlib
import hmac
import json
from copy import deepcopy
from pathlib import Path
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from appointment_system import message_pack
from appointment_system.application import create_application
from appointment_system.payment_configuration import ModeRule
from appointment_system.razorpay import Credentials, Razorpay
from appointment_system.recovery import Accounts
from appointment_system.secret_configuration import booking_settings
from appointment_system.serialization import fingerprint
from appointment_system.webhook import WebhookAccount, WebhookRegistry
from tools.checks.sql_target import literal
from . import owed_message_pack
from .settings_v3_cases import base, service
from .sql_settings_v3 import WEB, SettingsV3Fixture
from .sql_store import IsolatedStore
from .test_application import Reader, environment
from .test_payment_move_to_live import Pretend
from .test_sql_owed_outbox_events import EventsFixture

KEY, SECRET = 'rzp_test_A1', 'invented.key'
CASES = json.loads((Path(__file__).parent / 'fixtures' / 'ways-to-talk' / 'way-fees.json').read_text(encoding='utf-8'))['cases']
# A video call costs the service's own fee, an audio call its own; the second service is asked for by the question.
FIRST = {'meetings': ['phone', 'google_meet'], 'fees': {'phone': 45000}}
ASK = {'pricing': {'kind': 'per_question', 'amount_paise': 20000, 'maximum_questions': 5},
       'meetings': ['google_meet', 'phone'], 'fees': {'google_meet': 35000}}


class ServiceForWay(SettingsV3Fixture):
    def priced(self, item, way, questions):
        return self.db.value('SELECT to_jsonb(x) FROM (SELECT s AS service,(appointment_system.booking_terms_v3(' + literal(base()) +
                             "::jsonb,s," + str(questions) + ",'{\"promise\":1}'::jsonb)->>'amount_paise')::bigint AS amount "
                             'FROM appointment_system.service_for_way(' + literal(item) + '::jsonb,' + literal(way) + ') s) x;')

    def test_every_shared_case(self):
        for case in CASES:
            with self.subTest(case=case['name']):
                item = service() | case['service']
                answer = self.priced(item, case['way'], case['questions'])
                self.assertEqual(answer['amount'], case['amount'])
                plain = {key: value for key, value in item.items() if key != 'fees'}
                # Nothing but the amount follows the way, and `fees` never reaches a booking's terms.
                self.assertEqual(answer['service'] | {'pricing': None}, plain | {'pricing': None})
                self.assertEqual(answer['service']['pricing'] | {'amount_paise': 0}, item['pricing'] | {'amount_paise': 0})

    def test_a_service_without_fees_is_itself(self):
        for way in ('chat', 'phone', 'google_meet', None):
            with self.subTest(way=way):
                self.assertEqual(self.db.scalar('SELECT appointment_system.service_for_way(' + literal(service()) + '::jsonb,' +
                                                literal(way) + ')=' + literal(service()) + '::jsonb;'), 't')


class FeeHTTP(EventsFixture):
    """The saved document's two services, the application over HTTP on its own real Razorpay adapter, whose far end is
    the pretend company; the messages' pack is loaded, so a confirmation queues what the customer would receive."""

    def setUp(self):
        super().setUp()
        self.calendar('asha')
        self.offer(FIRST, ASK)
        self.pretend = Pretend({KEY: ('SyntheticMerchant', 'test', SECRET)})
        adapter = Razorpay(Credentials('SyntheticMerchant', 'test', 'fixture', KEY, SECRET), transport=httpx.MockTransport(self.pretend))
        accounts = Accounts([adapter], current_versions={('SyntheticMerchant', 'test'): 'fixture'}, providers={'SyntheticMerchant': 'asha'})
        settings = booking_settings(environment())
        self.store = IsolatedStore(self.db, WEB)
        app = create_application(self.store, settings, payment_accounts=accounts, payment_mode_rule=ModeRule('test', False, 'test'),
                                 webhook_account=WebhookRegistry((WebhookAccount('SyntheticMerchant', 'test', ('invented.webhook.secret',)),)),
                                 projection_reader=Reader(True), verified_client_address=lambda request: '127.0.0.1')
        self.client = TestClient(app, base_url=settings.origin)
        self.addCleanup(self.client.close)
        # A notice left waiting is due work, and the next module on this database would see it.
        self.addCleanup(self.db.sql, 'TRUNCATE appointment_system.operational_incidents;TRUNCATE appointment_system.provider_inbox;')
        self.headers = {'Origin': settings.origin, 'x-booking-receipt': settings.receipt_key.issue()}

    def offer(self, first, ask=ASK):
        """The owner's own save, so the page's read and the checkout judge a saved document."""
        self.document['services'] = [service(**deepcopy(first)), service('asha-ask', **deepcopy(ask))]
        self.assertTrue(self.save(self.document)['saved'])

    def shown(self, service_id):
        """What a page has: the read's service, whose promise the free times repeat."""
        read = self.db.value('SELECT appointment_system.public_read_document();')
        entry = next(item for item in read['providers'][0]['services'] if item['id'] == service_id)
        self.assertEqual(entry['promise'], self.promise('asha', service_id))
        return entry

    def price(self, entry, way, questions=1):
        """The page's own sum (browser/booking/format-3-fees.mjs `wayFee`, held to the shared cases)."""
        return entry.get('fees', {}).get(way, entry['pricing']['amount_paise']) * questions

    def body(self, entry, way, *, start='10:00', days=2, questions=1, **changes):
        return {'request_id': str(uuid4()), 'full_name': 'Synthetic Visitor', 'phone': '+919876543212', 'service_id': entry['id'],
                'email': 'visitor@example.com', 'starts_at': self.at(start, self.local_day(days)), 'questions': questions,
                'birth_date': '1990-04-12', 'birth_time': '06:30', 'birth_place': 'Synthetic town', 'notes': 'An invented question',
                'normalization_version': 3, 'promise': entry['promise'], 'booking_for': 'self', 'language': 'en', 'meeting': way} | changes

    def post(self, path, body):
        return self.client.post(path, json=body, headers=self.headers)

    def checkout(self, body):
        # One visitor's address makes many requests here; how often it may is not what is tested.
        self.db.sql('TRUNCATE appointment_system.request_limits;')
        self.assertEqual(self.post('/api/checkout-context', {}).status_code, 200)
        return self.post('/api/checkout', body)

    def pay(self, body, answer, **changed):
        """The customer pays in Razorpay's window; the page hands its signed answer on."""
        order = answer['checkout']['order_id']
        payment = self.pretend.pay(order)
        payment.update(changed)
        signature = hmac.new(SECRET.encode(), (order + '|' + payment['id']).encode(), hashlib.sha256).hexdigest()
        return payment, self.post('/api/checkout/verify-payment', {'request_id': body['request_id'], 'razorpay_order_id': order,
                                                                   'razorpay_payment_id': payment['id'], 'razorpay_signature': signature})

    def row(self, body):
        return self.db.value('SELECT to_jsonb(b) FROM appointment_system.bookings b WHERE request_id=' + literal(body['request_id']) + ';')


class Charged(FeeHTTP):
    def test_the_fee_of_the_chosen_way_is_shown_ordered_paid_confirmed_received_and_written(self):
        for days, (service_id, way, questions, amount) in enumerate((
                ('asha-first', 'phone', 1, 45000), ('asha-first', 'google_meet', 1, 60000), ('asha-ask', 'google_meet', 3, 105000),
                ('asha-ask', 'google_meet', 1, 35000), ('asha-ask', 'phone', 2, 40000)), 2):
            with self.subTest(service=service_id, way=way, questions=questions):
                entry = self.shown(service_id)
                self.assertEqual(self.price(entry, way, questions), amount)
                body = self.body(entry, way, days=days, questions=questions)
                response = self.checkout(body)
                self.assertEqual(response.status_code, 200, response.text)
                answer = response.json()
                # The payment window, the company's order and the held booking's receipt.
                self.assertEqual((answer['receipt']['appointment_state'], answer['receipt']['amount_paise'],
                                  answer['checkout']['amount_paise']), ('held', amount, amount))
                self.assertEqual(self.pretend.orders[answer['checkout']['order_id']][1]['amount'], amount)
                # The booking's own row and its frozen terms: the way's fee, never the list of fees.
                row = self.row(body)
                terms = row['service_snapshot']
                self.assertEqual((row['amount_paise'], terms['amount_paise'], terms['questions'], terms['meeting']),
                                 (amount, amount, questions, way))
                self.assertEqual(terms['pricing'], entry['pricing'] | {'amount_paise': amount // questions})
                self.assertNotIn('fees', terms)
                self.assertEqual(terms['promise']['fees'], entry['fees'])
                self.assertEqual(terms['promise']['amount_paise'], entry['pricing']['amount_paise'])
                self.assertEqual(terms['promise_digest'], body['promise'])
                # Paid, checked at the company and confirmed; the receipt says what was taken.
                payment, response = self.pay(body, answer)
                self.assertEqual(response.status_code, 200, response.text)
                receipt = response.json()['receipt']
                self.assertEqual((receipt['appointment_state'], receipt['payment_state'], receipt['amount_paise'],
                                  receipt['captured_paise'], receipt['amount_due_paise']), ('confirmed', 'captured', amount, amount, 0))
                self.assertEqual(receipt['payment_reference'], payment['id'])
                self.assertTrue(receipt['receipt_number'])
                again = self.post('/api/checkout/status', {'request_id': body['request_id']})
                self.assertEqual(again.json()['amount_paise'], amount, again.text)
                self.written(row['id'], amount)

    def test_a_chat_with_its_own_fee_is_paid_and_confirmed_like_the_other_ways(self):
        # A chat is offered only once the website's words have its line (the settings save refuses it otherwise).
        words = owed_message_pack.build()
        for language, line in (('en', 'A chat'), ('hi', 'चैट')):
            words['formats'][language]['forms']['meetingChat'] = line
        self.load(owed_message_pack.redigest(words))
        self.offer({'meetings': ['chat', 'phone'], 'fees': {'chat': 30000}})
        entry = self.shown('asha-first')
        for days, (way, amount) in enumerate((('chat', 30000), ('phone', 60000)), 2):
            with self.subTest(way=way):
                body = self.body(entry, way, days=days)
                answer = self.checkout(body).json()
                self.assertEqual(answer['checkout']['amount_paise'], amount, answer)
                receipt = self.pay(body, answer)[1].json()['receipt']
                self.assertEqual((receipt['appointment_state'], receipt['amount_paise'], receipt['captured_paise']), ('confirmed', amount, amount))
                self.written(self.row(body)['id'], amount)

    def written(self, booking, amount):
        """Every message and email of the confirmation says this amount and no other one."""
        rupees = format(amount // 100, ',')
        pack = message_pack.from_store(self.db.value('SELECT appointment_system.message_pack_at((SELECT max(pack_revision) FROM '
                                                     'appointment_system.message_jobs));'))
        jobs = self.db.value('SELECT jsonb_agg(to_jsonb(j)) FROM appointment_system.message_jobs j WHERE booking_id=' + literal(booking) + ';')
        self.assertEqual(sorted((job['kind'], job['channel']) for job in jobs),
                         [(kind, channel) for kind in ('booking', 'bookingTeacher') for channel in ('sms', 'whatsapp')])
        for job in jobs:
            self.assertEqual(job['snapshot']['booking']['amount_paise'], amount)
            # As the message lane claims it: `state` is the message's own.
            claimed = {key: value for key, value in job.items() if key != 'values_ciphertext'} | {'values': None, 'state': job['message_state']}
            if (job['kind'], job['channel']) == ('booking', 'whatsapp'):
                continue  # The invented pack's button needs a Meet that is made; its amount is the snapshot's, above.
            self.assertRegex(json.dumps(message_pack.render(pack, claimed), ensure_ascii=False), '(?:Rs |₹)' + rupees + '(?![0-9])')
        payload = self.db.value("SELECT appointment_system.message_email_payload(" + literal(booking) + "::uuid,1,'booking_ack','customer','{}'::jsonb,'');")
        self.assertIn('"amount_paise": ' + str(amount), json.dumps(payload))

    def test_a_payment_of_another_way_s_fee_never_confirms(self):
        # The company took the service's own fee for a call that costs less: the exact-amount check holds it for a person.
        entry = self.shown('asha-first')
        body = self.body(entry, 'phone')
        answer = self.checkout(body).json()
        _, response = self.pay(body, answer, amount=60000)
        receipt = response.json()['receipt']
        self.assertEqual((receipt['appointment_state'], receipt['payment_state'], receipt['amount_paise']),
                         ('payment_review', 'needs_attention', 45000))
        self.assertEqual(self.db.scalar('SELECT reason FROM appointment_system.payment_cases WHERE booking_id=' +
                                        literal(self.row(body)['id']) + ';'), 'payment_mismatch')


class Changed(FeeHTTP):
    def test_a_fee_changed_after_the_page_was_shown_is_shown_never_charged(self):
        entry = self.shown('asha-first')
        for fees, way, amount in (({'phone': 50000}, 'phone', 50000), ({'google_meet': 90000, 'phone': 45000}, 'google_meet', 90000),
                                  (None, 'phone', 60000), ({'phone': 1}, 'google_meet', 60000)):
            with self.subTest(fees=fees, way=way):
                stale = self.body(entry, way)
                self.offer({'meetings': FIRST['meetings']} | ({'fees': fees} if fees else {}))
                orders, bookings = len(self.pretend.orders), self.bookings()
                response = self.checkout(stale)
                self.assertEqual(response.status_code, 409, response.text)
                answer = response.json()
                self.assertEqual((answer['code'], answer['promise'], answer['promise_digest']),
                                 ('promise_changed', self.promised(), fingerprint(self.promised())))
                self.assertEqual(answer['promise'].get('fees'), fees)
                self.assertEqual((len(self.pretend.orders), self.bookings()), (orders, bookings))
                # The page shows the new fee from the promise alone; the customer agrees, and pays exactly that.
                again = stale | {'request_id': str(uuid4()), 'promise': answer['promise_digest']}
                answer = self.checkout(again).json()
                self.assertEqual(answer['checkout']['amount_paise'], amount, answer)
                self.assertEqual(self.price({'fees': fees or {}, 'pricing': {'amount_paise': 60000}}, way), amount)
                self.db.sql('TRUNCATE appointment_system.checkout_contexts CASCADE;')
                self.offer(FIRST)
                self.assertEqual(self.shown('asha-first')['promise'], entry['promise'])

    def test_a_fee_changed_while_the_customer_is_paying_leaves_the_booking_as_it_was_agreed(self):
        body = self.body(self.shown('asha-first'), 'phone')
        answer = self.checkout(body).json()
        self.offer({'meetings': FIRST['meetings'], 'fees': {'phone': 99000}})
        _, response = self.pay(body, answer)
        receipt = response.json()['receipt']
        self.assertEqual((receipt['appointment_state'], receipt['amount_paise'], receipt['captured_paise']), ('confirmed', 45000, 45000))

    def test_the_fee_of_a_way_is_never_reached_by_naming_another_or_none(self):
        entry = self.shown('asha-first')
        for way, code in ((None, 'meeting_required'), ('in_person', 'invalid_request')):
            with self.subTest(way=way):
                body = self.body(entry, way)
                if way is None:
                    del body['meeting']
                response = self.checkout(body)
                self.assertEqual((response.status_code, response.json()['code']), (422, code), response.text)
        for questions in (0, 6):
            with self.subTest(questions=questions):
                self.assertEqual(self.checkout(self.body(self.shown('asha-ask'), 'phone', questions=questions)).status_code, 422)
        self.assertEqual((self.bookings(), self.pretend.orders), (0, {}))


class Unset(FeeHTTP):
    def test_without_fees_every_way_costs_what_it_did(self):
        self.offer({'meetings': FIRST['meetings']}, {key: value for key, value in ASK.items() if key != 'fees'})
        entry = self.shown('asha-first')
        self.assertNotIn('fees', entry)
        for days, (entry, way, questions, amount) in enumerate(((entry, 'phone', 1, 60000), (entry, 'google_meet', 1, 60000),
                                                                (self.shown('asha-ask'), 'google_meet', 3, 60000)), 2):
            with self.subTest(service=entry['id'], way=way):
                body = self.body(entry, way, days=days, questions=questions)
                answer = self.checkout(body).json()
                self.assertEqual(answer['checkout']['amount_paise'], amount, answer)
                self.assertEqual(self.pay(body, answer)[1].json()['receipt']['appointment_state'], 'confirmed')
                terms = self.row(body)['service_snapshot']
                self.assertEqual(terms['pricing'], entry['pricing'])
                self.assertNotIn('fees', terms['promise'])
