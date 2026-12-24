"""The customer cancels her own booking (088), the Python side, with the database as a recording stand-in; all invented.

`POST /api/booking/cancel`: admitted as the lookup's routes are, one proof exactly, what the page showed passed on as it
is, and the database's answer member by member. "My booking" while booking is switched off (`visibility.py`,
`/api/checkout-context`): open only where customers cancel by themselves, closed whenever that cannot be read, and for
every other website the same bytes as before. What the plug answers a client's key (`plug_actions.py`, `plug_filters.py`).
The database side is in `test_sql_booking_cancel` and `test_sql_cancellation_rule`.
"""
import asyncio
import json
import unittest
from unittest import mock
from uuid import UUID, uuid4

from fastapi.testclient import TestClient

from appointment_system import booking_cancel, booking_lookup, plug_actions, plug_filters
from appointment_system.application import create_application
from appointment_system.booking_link import PATH as LINK
from appointment_system.connection import StorageUnavailable
from appointment_system.secret_configuration import booking_settings
from appointment_system.service_control import ControlError
from appointment_system.visibility import MY_BOOKING, NO_ACTIVATION, BookingVisibility, MyBooking
from .test_application import PublicStore, Reader, environment
from .test_booking_link import BOOKING, changed, link_keys
from .test_lookup_routes import EPOCH, NOW, ORIGIN, FakeStore, Harness, receipt_row
from .test_plug_actions import BODIES, CLAIM, OP, Handlers

OPERATION = '3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
REFERENCE = '7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d'
GRANT = '5' * 64
SHOWN = {'revision': 1, 'refund': 'full', 'amount_paise': 60000}
OFFER = {'refund': 'full', 'amount_paise': 60000, 'full_until': '2026-12-22T09:00:00+00:00', 'free_move': True}
DONE = {'code': 'cancelled', 'revision': 2, 'refund': 'full', 'amount_paise': 60000, 'email': True}


class Store(FakeStore):
    def booking_cancel(self, *arguments):
        return self._answer('booking_cancel', *arguments)


class Cancelling(Harness):
    def setUp(self):
        self.links = link_keys()
        self.token = self.links.token(BOOKING, 3)
        self.store = Store(booking_cancel=dict(DONE), booking_link={
            'code': 'ok', 'link_epoch': 3, 'server_now': NOW.isoformat(), 'booking': receipt_row(REFERENCE)})

    def press(self, client=None, proof=None, headers=None, **changes):
        body = {'operation_id': OPERATION} | SHOWN | (proof or {'token': self.token}) | changes
        return (client or self.build(self.store, link_keys=self.links)).post(booking_cancel.PATH, json=body, headers=headers or self.headers)

    def test_each_proof_reaches_the_database_with_what_the_page_showed(self):
        answer = self.press()
        self.assertEqual((answer.status_code, answer.json()), (200, DONE))
        shown = (1, 'full', 60000, EPOCH)
        (_, operation, proof, context, *rest), = self.store.named('booking_cancel')
        self.assertEqual((operation, proof, context, tuple(rest)), (OPERATION, (BOOKING, 3, None, None), self.context, shown))
        self.wake.publish.assert_called_once_with()
        answer = self.press(proof={'grant': GRANT, 'request_id': REFERENCE})
        self.assertEqual((answer.status_code, answer.json()), (200, DONE))
        operation, proof, context, *rest = self.store.named('booking_cancel')[1][1:]
        # Only the grant's keyed digest, for this page's context, ever leaves Python.
        self.assertEqual((proof, tuple(rest)), ((None, None, self.keys.grant_digest(self.context, GRANT), REFERENCE), shown))
        self.assertNotIn(GRANT, repr(self.store.calls))
        self.assertEqual(len(self.store.named('booking_link')), 1)

    def test_a_token_that_is_not_genuine_never_reaches_the_cancel(self):
        client = self.build(self.store, link_keys=self.links)
        for token in (changed(self.token), self.links.token(BOOKING, 2), link_keys({'k9': 49}, 'k9').token(BOOKING, 3), 'l1.k1', 'x' * 200):
            with self.subTest(token=token[:14]):
                answer = self.press(client, {'token': token})
                self.assertEqual((answer.status_code, answer.json()['code']), (404, 'link_unavailable'))
        self.store.answers['booking_link'] = {'code': 'link_unavailable'}
        self.assertEqual(self.press(client).status_code, 404)
        self.assertEqual(self.press(self.build(self.store, link_keys=None)).status_code, 404)
        self.assertEqual(self.store.named('booking_cancel'), [])
        self.wake.publish.assert_not_called()

    def test_without_the_codes_keys_no_grant_is_good(self):
        answer = self.press(self.build(self.store, code_keys_=None), {'grant': GRANT, 'request_id': REFERENCE})
        self.assertEqual((answer.status_code, answer.json(), self.store.named('booking_cancel')), (410, {'code': 'lookup_expired'}, []))

    def test_the_database_s_answers_each_with_its_status(self):
        client = self.build(self.store, link_keys=self.links)
        for code, status in (('cancel_closed', 409), ('request_conflict', 409), ('booking_not_found', 404), ('lookup_expired', 410),
                             ('context_expired', 403), ('invalid_request', 422)):
            with self.subTest(code=code):
                self.store.answers['booking_cancel'] = {'code': code, 'actor': 'never passed on'}
                answer = self.press(client)
                self.assertEqual((answer.status_code, answer.json()), (status, {'code': code}))
        self.store.answers['booking_cancel'] = {'code': 'link_unavailable'}
        self.assertEqual((self.press(client).status_code, self.press(client).json()['code']), (404, 'link_unavailable'))
        self.store.answers['booking_cancel'] = {'code': 'cancel_changed', 'cancel': dict(OFFER), 'booking_revision': 2, 'actor': 'x'}
        answer = self.press(client)
        self.assertEqual((answer.status_code, answer.json()), (409, {'code': 'cancel_changed', 'cancel': OFFER, 'booking_revision': 2}))
        self.store.answers['booking_cancel'] = DONE | {'asked_by': 'visitor', 'actor': 'customer:online'}
        self.wake.publish.side_effect = RuntimeError('the wake is only a hint')
        self.assertEqual(self.press(client).json(), DONE)

    def test_an_answer_that_is_not_one_is_never_passed_on(self):
        for value in (None, [], {}, {'code': 'ok'}, DONE | {'revision': '2'}, DONE | {'refund': 'half'}, DONE | {'amount_paise': None},
                      DONE | {'email': 1}, {'code': 'cancel_changed', 'cancel': OFFER}, {'code': 'cancel_changed', 'booking_revision': 2},
                      *({'code': 'cancel_changed', 'booking_revision': 2, 'cancel': OFFER | bad} for bad in (
                          {'refund': 'half'}, {'amount_paise': -1}, {'amount_paise': True}, {'full_until': 'soon'}, {'free_move': None}, {'by': 'x'}))):
            with self.subTest(value=value), self.assertRaises(StorageUnavailable):
                booking_cancel.answer(value)
        self.assertEqual(booking_lookup.cancel_offer(OFFER | {'full_until': None})['full_until'], None)

    def test_what_a_cancelled_booking_says_of_its_money_is_checked_too(self):
        for refund, amount in (('full', 45000), ('full', 0), ('none', 0), ('talk', 0), ('nothing_paid', 0)):
            value = {'refund': refund, 'amount_paise': amount}
            self.assertEqual(booking_lookup.cancelled_money(value), value)
        for value in ([], {}, {'refund': 'full'}, {'refund': 'half', 'amount_paise': 0}, {'refund': 'full', 'amount_paise': -1},
                      {'refund': 'full', 'amount_paise': True}, {'refund': 'none', 'amount_paise': 5}, {'refund': None, 'amount_paise': 0},
                      {'refund': 'full', 'amount_paise': 1, 'by': 'x'}):
            with self.subTest(value=value), self.assertRaises(StorageUnavailable):
                booking_lookup.cancelled_money(value)

    def test_the_body_is_exactly_one_proof_and_what_was_shown(self):
        client = self.build(self.store, link_keys=self.links)
        code = {'grant': GRANT, 'request_id': REFERENCE}
        link = {'token': self.token}
        for name, proof, changes in (
                ('both', link | code, {}), ('a reference beside the link', link | {'request_id': REFERENCE}, {}), ('the grant alone', {'grant': GRANT}, {}),
                ('the reference alone', {'request_id': REFERENCE}, {}), ('a name and a number', {'full_name': 'Nila Varma', 'phone': '+919800000456'}, {}),
                ('a null link', {'token': None}, {}), ('a null beside the link', link | {'grant': None}, {}), ('a null grant', code | {'grant': None}, {}),
                ('no operation', link, {'operation_id': None}), ('operation', link, {'operation_id': NO_ACTIVATION}), ('operation', link, {'operation_id': 'x'}),
                ('reference', code | {'request_id': NO_ACTIVATION}, {}), ('grant', code | {'grant': GRANT.upper().replace('5', 'A')}, {}),
                ('revision', link, {'revision': 0}), ('revision', link, {'revision': 2147483647}), ('revision', link, {'revision': '1'}),
                ('revision', link, {'revision': True}), ('refund', link, {'refund': 'half'}), ('amount', link, {'amount_paise': -1}),
                ('amount', link, {'amount_paise': 1.0}), ('amount', link, {'amount_paise': 2147483648}), ('token', {'token': ''}, {}),
                ('token', {'token': 'x' * 201}, {}), ('who', link, {'asked_by': 'visitor'})):
            with self.subTest(case=name, changes=changes):
                self.assertEqual(self.press(client, proof, **changes).status_code, 422)
        for missing in ('operation_id', 'revision', 'refund', 'amount_paise'):
            body = {'operation_id': OPERATION} | SHOWN | link
            del body[missing]
            self.assertEqual(client.post(booking_cancel.PATH, json=body, headers=self.headers).status_code, 422)
        self.assertEqual(self.store.calls, [])

    def test_it_is_admitted_as_the_lookup_is(self):
        client = self.build(self.store, link_keys=self.links)
        for origin in (None, 'https://elsewhere.example', 'null'):
            headers = {'Cookie': self.headers['Cookie']} | ({'Origin': origin} if origin else {})
            answer = self.press(client, headers=headers)
            self.assertEqual((answer.status_code, answer.json()['code']), (403, 'access_unavailable'))
        self.assertEqual(self.store.calls, [])
        self.store.limits = {'allowed': False, 'retry_after': 17}
        answer = self.press(client)
        self.assertEqual((answer.status_code, answer.json()['code'], answer.headers['retry-after']), (429, 'please_wait', '17'))
        for failure, status, code in ((StorageUnavailable(), 503, 'temporarily_unavailable'),
                                      (ControlError('booking_activation_changed', status=409), 409, 'booking_activation_changed')):
            self.store.limits = failure
            answer = self.press(client)
            self.assertEqual((answer.status_code, answer.json()['code']), (status, code))
        self.store.limits = {'allowed': True}
        # No page, somebody else's page, or one that is over: the page gets a new context; nothing was asked of the proof.
        for cookie in ({}, {'Cookie': self.headers['Cookie'][:-1] + ('A' if self.headers['Cookie'][-1] != 'A' else 'B')}):
            answer = self.press(client, headers={'Origin': ORIGIN} | cookie)
            self.assertEqual((answer.status_code, answer.json()), (403, {'code': 'context_expired'}))
        self.store.contexts[self.context]['expires_at'] = '2020-01-01T00:00:00Z'
        self.assertEqual(self.press(client).json(), {'code': 'context_expired'})
        self.assertEqual((self.store.named('booking_link'), self.store.named('booking_cancel')), ([], []))

    def test_without_an_activation_only_the_guard_s_own_mark_lets_it_in(self):
        client = self.build(self.store, link_keys=self.links, epoch=None)
        answer = self.press(client)
        self.assertEqual((answer.status_code, answer.json()['code'], self.store.calls), (503, 'temporarily_unavailable', []))

    def test_the_two_reads_say_what_cancelling_would_mean(self):
        client = self.build(self.store, link_keys=self.links)
        plain = client.post(LINK, json={'token': self.token}, headers=self.headers).json()
        self.assertNotIn('cancel', plain)
        self.store.answers['booking_link'] = self.store.answers['booking_link'] | {'cancel': dict(OFFER)}
        offered = client.post(LINK, json={'token': self.token}, headers=self.headers).json()
        self.assertEqual(offered, plain | {'cancel': OFFER})
        listing = {'server_now': NOW.isoformat(), 'booking': receipt_row(REFERENCE)}
        for more in ({}, {'cancel': dict(OFFER)}):
            self.store.answers['booking_lookup_list'] = listing | more
            answer = client.post(booking_lookup.LOOKUP_PATHS['list'], json={'grant': GRANT, 'request_id': REFERENCE}, headers=self.headers)
            self.assertEqual((answer.status_code, answer.json().get('cancel')), (200, more.get('cancel')))


class SwitchedOff(unittest.TestCase):
    """The website's own guard and the page's context while booking is off."""

    class Public(PublicStore):
        open_now = True

        def my_booking_open(self):
            self.calls.append(('open',))
            if isinstance(self.open_now, Exception):
                raise self.open_now
            return self.open_now

        def consume_booking_lookup_limits(self, digest, epoch):
            self.calls.append(('lookup limits', epoch))
            return {'allowed': True}

        def require_booking_admission(self):
            if not self.on:
                raise ControlError('booking_disabled', status=404)
            return EPOCH

        def booking_link(self, booking, epoch):
            self.calls.append(('link', epoch))
            return {'code': 'link_unavailable'}

        def create_context(self, identifier, digest, metadata):
            self.calls.append(('context', str(identifier)))
            self.contexts[str(identifier)] = {'credential_digest': digest, 'credential_format': metadata['format'], 'credential_key_id': metadata['key_id'],
                                              'activation_epoch': EPOCH if self.on else NO_ACTIVATION, 'expires_at': '2030-01-01T00:00:00Z'}

    def website(self, *, on, open_now=True):
        store = self.Public()
        store.on, store.open_now = on, open_now
        self.reader = Reader(on)
        app = create_application(store, booking_settings(environment()), verified_client_address=lambda request: '127.0.0.1',
                                 projection_reader=self.reader, booking_link_keys=link_keys())
        return store, TestClient(app, base_url=ORIGIN, headers={'Origin': ORIGIN}, raise_server_exceptions=False)

    def test_a_website_that_does_not_let_customers_cancel_answers_the_same_bytes_as_before(self):
        for open_now in (False, None, 'true', RuntimeError('unreadable'), StorageUnavailable()):
            store, client = self.website(on=False, open_now=open_now)
            _, before = self.website(on=False)
            del before.app.middleware_stack
            for path in sorted(MY_BOOKING):
                with self.subTest(path=path, open_now=open_now):
                    answer = client.post(path, json={})
                    # Another booking address, which knows nothing of this release, is the answer of before.
                    other = client.post('/api/checkout', json={})
                    self.assertEqual((answer.status_code, answer.content), (404, b'{"code":"page_unavailable"}'))
                    self.assertEqual((answer.status_code, answer.content, dict(answer.headers)), (other.status_code, other.content, dict(other.headers)))
            self.assertEqual(set(store.calls), {('open',)})

    def test_only_my_booking_opens(self):
        store, client = self.website(on=False)
        self.assertEqual(client.post(LINK, json={'token': link_keys().token(BOOKING, 1)}).status_code, 404)
        self.assertEqual(store.calls, [('open',), ('lookup limits', None), ('link', None)])
        for path in ('/api/checkout', '/api/checkout/status', '/api/booking-policy', '/api/booking/details', '/api/phone-code/start', '/booking',
                     '/api/booking/cancel/', '/api/booking/Cancel', '/api/booking/cancel/x', '/api/availability'):
            with self.subTest(path=path):
                self.assertEqual(client.post(path, json={}).json(), {'code': 'page_unavailable'})
        self.assertEqual(len(store.calls), 3)

    def test_the_page_s_context_belongs_to_no_activation_while_off_and_is_replaced_once_on(self):
        store, client = self.website(on=False)
        self.assertEqual(client.post('/api/checkout-context', json={}).json(), {'ready': True, 'renewed': True})
        self.assertEqual(client.post('/api/checkout-context', json={}).json(), {'ready': True, 'renewed': False})
        self.assertNotIn(('browsing',), store.calls)  # nobody browses times: what the website sells today does not matter
        store.on = self.reader.enabled = True
        self.assertEqual(client.post('/api/checkout-context', json={}).json(), {'ready': True, 'renewed': True})
        self.assertIn(('browsing',), store.calls)
        self.assertEqual(client.post('/api/checkout-context', json={}).json(), {'ready': True, 'renewed': False})
        store.on = self.reader.enabled = False
        self.assertEqual(client.post('/api/checkout-context', json={}).json(), {'ready': True, 'renewed': True})

    def test_the_cancel_s_answers_are_private(self):
        _, client = self.website(on=True)
        answer = client.post(booking_cancel.PATH, json={})
        self.assertEqual(answer.status_code, 422)
        self.assertEqual((answer.headers['cache-control'], answer.headers['x-robots-tag']), ('private, no-store', 'noindex, nofollow'))

    def answered(self, guard, path, state=None):
        """One request through the guard: its status and body."""
        sent = []

        async def send(message):
            sent.append(message)

        async def receive():
            return {'type': 'http.request', 'body': b'', 'more_body': False}
        asyncio.run(guard({'type': 'http', 'method': 'POST', 'path': path, 'headers': [], 'query_string': b''} | ({'state': state} if state is not None else {}), receive, send))
        return sent[0]['status'], b''.join(message.get('body', b'') for message in sent[1:])

    def test_the_mark_is_the_guard_s_own_and_the_switch_may_turn_while_a_request_runs(self):
        seen = []

        async def inner(scope, receive, send):
            seen.append(dict(scope['state']))
            self.reader.enabled = self.turned
            await send({'type': 'http.response.start', 'status': 200, 'headers': []})
            await send({'type': 'http.response.body', 'body': b'{}'})
        store = mock.Mock()
        hidden = (404, b'{"code":"page_unavailable"}')
        for on, turned, open_now, path, expected in (
                (True, False, True, LINK, (200, b'{}')), (True, False, False, LINK, hidden), (True, False, True, '/api/checkout', hidden),
                (False, True, True, LINK, (200, b'{}')), (True, True, False, LINK, (200, b'{}')), (False, False, True, LINK, (200, b'{}'))):
            with self.subTest(on=on, turned=turned, open_now=open_now, path=path):
                self.reader, self.turned = Reader(on), turned
                store.my_booking_open.return_value = open_now
                guard = BookingVisibility(inner, self.reader, MyBooking(store))
                self.assertEqual(self.answered(guard, path, {'my_booking_while_off': True, 'booking_activation_epoch': 'forged'}), expected)
                self.assertEqual(seen.pop(), {'booking_activation_epoch': EPOCH if on else None, 'my_booking_while_off': not on})
        self.reader = Reader(False)
        self.assertEqual(self.answered(BookingVisibility(inner, self.reader), LINK), hidden)  # no reader of the setting: as before

    def test_the_setting_is_read_once_in_a_while(self):
        now, store = [100.0], mock.Mock()
        store.my_booking_open.return_value = True
        reader = MyBooking(store, seconds=5, clock=lambda: now[0])
        asked = lambda: asyncio.run(reader.open())  # noqa: E731
        self.assertEqual([asked(), asked()], [True, True])
        self.assertEqual(store.my_booking_open.call_count, 1)
        store.my_booking_open.return_value = False
        now[0] = 104.9
        self.assertIs(asked(), True)
        now[0] = 105.0
        self.assertIs(asked(), False)
        store.my_booking_open.side_effect = StorageUnavailable()
        now[0] = 110.0
        self.assertIs(asked(), False)
        store.my_booking_open.side_effect = None
        store.my_booking_open.return_value = True
        self.assertIs(asked(), False)  # a failure is kept for its time as well
        now[0] = 115.0
        self.assertIs(asked(), True)


class ThePlug(Handlers):
    RULE = {'rule': 'refund_then_move', 'hours': 24, 'full_until': '2030-01-09T10:00:00+05:30', 'free_move': True}

    def setUp(self):
        super().setUp()
        self.moved = {'code': 'rescheduled', 'revision': 3, 'starts_at': '2030-01-10T10:00:00+05:30', 'ends_at': '2030-01-10T10:45:00+05:30',
                      'old_time_closed': False}
        self.cancelled = {'code': 'cancelled', 'revision': 3, 'policy_guidance': 'staff_decision', 'did_not_take_place': False}
        for store in (self.company, self.store):
            store.answers.update(studio_appointment_reschedule=self.moved,
                                 studio_appointment_cancel=self.cancelled | {'verdict': 'refund', 'refund_paise': 60000, 'email': True})

    def test_who_asked_for_a_move_reaches_the_engine_as_its_ninth_value(self):
        move = BODIES['bookings.move']
        for role, words in (('master', ('visitor', 'client', 'provider', 'support')), ('client_owner', ('visitor', 'provider')),
                            ('client_staff', ('visitor', 'provider'))):
            for word in words:
                with self.subTest(role=role, word=word):
                    self.assertEqual(self.run_action('bookings.move', move | {'asked_by': word}, role=role), (200, self.moved))
                    if role == 'client_staff':
                        values = self.store.calls[-1][1]
                    else:
                        statement, values, _ = self.company.calls[-1]
                        self.assertEqual(statement.count('%s'), 9)
                    self.assertEqual((len(values), values[3:6], values[-1]), (9, (UUID(OP), UUID(CLAIM), 2), word))
        for body in (move, move | {'asked_by': None}):
            self.assertEqual(self.run_action('bookings.move', body)[0], 200)
            self.assertEqual(self.company.calls[-1][0].count('%s'), 8)

    def test_whom_nobody_may_name(self):
        move = BODIES['bookings.move']
        for role in ('client_owner', 'client_staff'):
            for word in ('client', 'support', 'unknown', ''):
                with self.subTest(role=role, word=word):
                    self.refused('not_allowed', 403, 'bookings.move', move | {'asked_by': word}, role=role)
        for word in ('', 'Visitor', 'agent'):
            self.refused('invalid_request', 422, 'bookings.move', move | {'asked_by': word})
        for value in (1, ['visitor']):
            self.refused('plug_refused', 401, 'bookings.move', move | {'asked_by': value})
        self.assertEqual((self.company.calls, self.store.calls), ([], []))
        # The database refuses the same words by itself; its answer is a 403 here too.
        for store, role in ((self.company, 'client_owner'), (self.store, 'client_staff')):
            store.answers['studio_appointment_reschedule'] = {'code': 'not_allowed'}
            self.refused('not_allowed', 403, 'bookings.move', move | {'asked_by': 'visitor'}, role=role)

    def test_what_a_cancel_meant_is_the_master_s_alone(self):
        cancel = BODIES['bookings.cancel']
        self.assertEqual(self.run_action('bookings.cancel', cancel), (200, self.company.answers['studio_appointment_cancel']))
        for role in ('client_owner', 'client_staff'):
            self.assertEqual(self.run_action('bookings.cancel', cancel, role=role), (200, self.cancelled))

    def test_the_detail_for_each_key(self):
        meaning = {'if_customer': {'verdict': 'refund', 'refund_paise': 60000}, 'if_provider': {'verdict': 'new_time_or_refund', 'refund_paise': 60000}}
        waiting = {'code': 'ok', 'state': 'confirmed', 'cancellation': self.RULE | meaning}
        # The move that ended the refund, and that the customer asked for it: the master's alone (RD-49).
        ended = {'code': 'ok', 'state': 'confirmed', 'cancellation': self.RULE | meaning | {
            'ended_by': {'at': '2031-05-08T06:00:00+00:00', 'asked_by': 'visitor'}}}
        over = {'code': 'ok', 'state': 'cancelled', 'cancellation': self.RULE | {'verdict': 'refund', 'refund_paise': 60000, 'asked_by': 'visitor'},
                'cancelled_online': True}
        for answer, left in ((waiting, waiting | {'cancellation': self.RULE}), (ended, waiting | {'cancellation': self.RULE}), (over, {'code': 'ok', 'state': 'cancelled'}),
                             ({'code': 'ok', 'state': 'cancelled', 'cancelled_online': True}, {'code': 'ok', 'state': 'cancelled'}),
                             ({'code': 'ok', 'state': 'confirmed'}, {'code': 'ok', 'state': 'confirmed'})):
            self.company.answers['studio_appointment_detail'] = self.store.answers['studio_appointment_detail'] = answer
            before = json.dumps(answer)
            with self.subTest(answer=answer):
                self.assertEqual(self.run_action('bookings.detail')[1], answer)
                for role in ('client_owner', 'client_staff'):
                    self.assertEqual(self.run_action('bookings.detail', role=role)[1], left)
                self.assertEqual(json.dumps(answer), before)  # a filter never changes what it is given

    def test_the_filters_leave_every_other_answer_as_it_is(self):
        for answer in (None, 'x', [], {}, {'code': 'ok', 'state': 'confirmed'}):
            self.assertIs(plug_filters.without_meaning(answer), answer)
            self.assertIs(plug_filters.cancel_without_meaning(answer), answer)
        self.assertEqual(plug_filters.without_meaning({'state': 'confirmed', 'cancellation': None}), {'state': 'confirmed'})
        self.assertEqual(plug_filters.without_meaning({'state': 'confirmed', 'cancellation': {'rule': 'refund_then_move'}}),
                         {'state': 'confirmed', 'cancellation': {'rule': 'refund_then_move'}})
        self.assertEqual(plug_actions.CLIENT_ASKERS, {'visitor', 'provider'})


if __name__ == '__main__':
    unittest.main()
