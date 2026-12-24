"""The joined whole of 2.0.0-rc.3 (`joined_site.Joined`) at the same moment: two people, two presses, two rooms, a clock
and a settings save, each from its own session, through the package's own addresses. Let go together (`at_once`) and, where
the order decides, one behind the other on the very lock that decides it (`in_order`). After every test the money and the
times are counted (`counted`): no order, payment, claim or booking is left without its other half. All invented."""
from collections import Counter
from contextlib import nullcontext
from datetime import timedelta
import re
from threading import Thread
import time
from unittest.mock import patch
from uuid import uuid4

from appointment_system import request_budget
from tools.checks.sql_target import literal
from .joined_site import FEE, LONG_CHAT, LONG_FEE, Customer, Joined, at_once, until
from .test_plug_end_to_end import COMPANY

SLEEP = 'SELECT pg_sleep(97);'
CAPACITY = "SELECT pg_advisory_xact_lock(82178,(({starts}::timestamptz AT TIME ZONE 'UTC')::date-date '1970-01-01'));"
SETTINGS = 'SELECT 1 FROM appointment_system.intake_settings WHERE singleton FOR UPDATE;'
CONTEXT = 'SELECT 1 FROM appointment_system.checkout_contexts WHERE id=(SELECT context_id FROM appointment_system.bookings WHERE id={booking}) FOR UPDATE;'


class Patient(request_budget.BudgetCursor):
    """The room's own database call with a minute's patience instead of the engine's two seconds."""

    def execute(self, query, params=None, **options):
        return super().execute(re.sub(r"(?<=_timeout=')[^']+", '60s', query) if type(query) is str else query, params, **options)


class Moment(Joined):
    def setUp(self):
        super().setUp()
        self.addCleanup(self.counted)

    # ---------- one behind the other ----------

    def waiting(self):
        return int(self.db.scalar("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock' AND state='active';"))

    def in_order(self, lock, *calls, seconds=0, meanwhile=None, patient=True):
        """Somebody holds `lock`; the calls arrive one after the other and queue behind it; then (`seconds` later, or once
        `meanwhile` was done) it is let go. Their answers.

        The first call waits as long as this computer needs to bring the last one to the lock, about a second when it is
        idle. The room's own call gives up after two (`test_a_save_that_waits_too_long`), so on a busy computer it answered
        "unavailable" before the order that is tested here existed. That waiting is this helper's, not a customer's: here
        the room is patient (`patient=False`: as the engine has it), and every lock, statement and answer stays the engine's own."""
        if patient:
            with patch('tests.test_sql_company_http.BudgetCursor', Patient), patch.object(request_budget, 'budget', nullcontext):
                return self.in_order(lock, *calls, seconds=seconds, meanwhile=meanwhile, patient=False)
        holder = Thread(target=lambda: self.db.sql('BEGIN;' + lock + SLEEP + 'COMMIT;', check=False))
        holder.start()
        pid = 'SELECT pid FROM pg_stat_activity WHERE query=' + literal(SLEEP) + " AND state='active'"
        answers, threads = [None] * len(calls), []

        def run(place, call):
            try:
                answers[place] = call()
            except BaseException as problem:  # raised below, in the test's own thread
                answers[place] = problem
        try:
            self.assertTrue(until(lambda: self.db.scalar('SELECT count(*) FROM (' + pid + ') p;') == '1'), 'The lock was never taken.')
            for place, call in enumerate(calls):
                thread = Thread(target=run, args=(place, call))
                thread.start()
                threads.append(thread)
                self.assertTrue(until(lambda: self.waiting() == place + 1), ('Did not queue', place, answers))
            time.sleep(seconds)
            if meanwhile:
                meanwhile()
        finally:
            self.db.sql('SELECT pg_terminate_backend(pid) FROM (' + pid + ') p;')
            holder.join(30)
            for thread in threads:
                thread.join(60)
        for answer in answers:
            if isinstance(answer, BaseException):
                raise answer
        return answers

    # ---------- what each side does, without a word to the database beforehand ----------

    def ready(self, *customers):
        for customer in customers:
            customer.context()

    def asks(self, customer, *values, **changes):
        body = customer.body(*values, **changes)
        return lambda: customer.checkout(body, context=False)

    def cancels(self, booking, offer=None, *, operation=None, proof=None):
        offer = offer or booking.opened().json()['cancel']
        body = {'operation_id': operation or str(uuid4()), 'revision': booking.row()['revision'], 'refund': offer['refund'],
                'amount_paise': offer['amount_paise']} | (proof or {'token': booking.token()})
        return lambda: booking.customer.post('/api/booking/cancel', body)

    def master_cancels(self, booking, **body):
        body = {'operation_id': str(uuid4()), 'reason': 'Cancelled from the room', 'claim_id': booking.claim(),
                'expected_revision': booking.row()['revision'], 'asked_by': 'provider'} | body
        return lambda: self.send(self.master, 'bookings.cancel', body)

    def master_moves(self, booking, starts, **body):
        body = {'operation_id': str(uuid4()), 'reason': 'Moved from the room', 'claim_id': booking.claim(),
                'expected_revision': booking.row()['revision'], 'starts_at': starts, 'asked_by': 'visitor'} | body
        return lambda: self.send(self.master, 'bookings.move', body)

    def saves(self, change, action='website.save'):
        read = self.room('website.read')
        change(read['settings'])
        body = {'operation_id': str(uuid4()), 'reason': 'Changed from the room', 'revision': read['revision'], 'settings': read['settings']}
        return lambda: self.send(self.master, action, body)

    @staticmethod
    def answered(answers):
        return [(answer.status_code, answer.json().get('code')) for answer in answers]

    def kinds(self, booking):
        """How many emails of each kind this booking's customer was ever queued for."""
        return Counter(self.db.value("SELECT coalesce(jsonb_agg(kind),'[]') FROM appointment_system.delivery_jobs WHERE recipient_role='customer' AND "
                                     'booking_id=' + literal(booking.id) + ';'))

    # ---------- the count ----------

    def counted(self):
        rows = self.db.value(
            "SELECT coalesce(jsonb_agg(jsonb_build_object('id',b.id,'state',b.state,'amount',b.amount_paise,'order',p.provider_order_id,"
            "'accepted',a.payment_id,'claims',(SELECT count(*) FROM appointment_system.slot_claims c WHERE c.booking_id=b.id AND c.released_at IS NULL "
            "AND c.starts_at=b.starts_at AND c.ends_at=b.ends_at),'cases',(SELECT count(*) FROM appointment_system.payment_cases k WHERE k.booking_id=b.id "
            "AND k.resolved_at IS NULL),'items',(SELECT count(*) FROM appointment_system.booking_refund_items i WHERE i.booking_id=b.id),"
            "'cancels',(SELECT count(*) FROM appointment_system.staff_appointment_actions s WHERE s.booking_id=b.id AND s.action='cancel'))),'[]') "
            'FROM appointment_system.bookings b LEFT JOIN appointment_system.payment_orders p ON p.booking_id=b.id '
            'LEFT JOIN appointment_system.accepted_payments a ON a.booking_id=b.id;')
        paid = {}
        for payment in self.pretend.payments.values():
            if payment['captured']:  # a payment that failed is no money
                paid.setdefault(payment['order_id'], []).append(payment['id'])
        for row in rows:
            taken = paid.get(row['order'], [])
            with self.subTest(booking=row):
                if row['order'] is not None:
                    self.assertEqual(self.pretend.orders[row['order']][1]['amount'], row['amount'], 'the order asks for the booking\'s own fee')
                self.assertEqual(row['claims'], 1 if row['state'] in ('held', 'confirmed') else 0, 'the time is held exactly while it is hers')
                self.assertEqual(row['accepted'] is not None, row['state'] in ('confirmed', 'cancelled'))
                expected = [(1, 1) if row['state'] == 'cancelled' else (0, 0)]
                if row['state'] == 'cancelled' and self.pretend.payments[row['accepted']]['status'] == 'refunded':
                    expected.append((0, 1))  # everything had gone back before the cancel: nothing is left to decide
                self.assertIn((row['items'], row['cancels']), expected, 'one cancel, one refund to decide')
                if taken and row['state'] != 'held':
                    self.assertTrue(row['accepted'] in taken or row['cases'], 'money that arrived is either accepted or on the list')


class TwoPeople(Moment):
    def test_two_people_paying_for_one_time(self):
        """Three ways and two lengths over the same hour: one gets it, nobody else is asked for money."""
        for turn, days in enumerate((3, 4, 5)):
            with self.subTest(turn=turn):
                people = [Customer(self, phone=f'+9198765001{turn}{place}', email=f'person{place}@example.com') for place in range(4)]
                self.quiet()
                self.ready(*people)
                orders = len(self.pretend.orders)
                answers = at_once(self.asks(people[0], 'asha-first', 'chat', self.local(days)),
                                  self.asks(people[1], 'asha-first', 'phone', self.local(days)),
                                  self.asks(people[2], 'asha-first', 'google_meet', self.local(days, '10:30')),
                                  self.asks(people[3], 'asha-long', 'chat', self.local(days, '09:30')))
                codes = self.answered(answers)
                self.assertEqual(codes.count((200, None)), 1, codes)
                self.assertEqual(codes.count((409, 'time_unavailable')), 3, codes)
                self.assertEqual(len(self.pretend.orders), orders + 1)

    def test_the_one_behind_gets_a_clear_answer_and_another_time(self):
        first, second = Customer(self, phone='+919876500021'), Customer(self, phone='+919876500022', email='second@example.com')
        starts = self.local(3)
        self.quiet()
        self.ready(first, second)
        one, two = self.in_order(CAPACITY.format(starts=literal(starts)), self.asks(first, 'asha-first', 'phone', starts),
                                 self.asks(second, 'asha-long', 'chat', self.local(3, '09:00')))
        self.assertEqual(self.answered((one, two)), [(200, None), (409, 'time_unavailable')])
        booking = second.book('asha-long', 'chat', self.local(3, '08:30'))
        self.assertEqual((booking.row()['state'], booking.row()['amount_paise']), ('confirmed', LONG_CHAT))

    def test_the_last_free_time_goes_to_one_of_a_checkout_and_a_move(self):
        moving, asking = Customer(self, phone='+919876500023'), Customer(self, phone='+919876500024', email='asking@example.com')
        booking, starts = moving.book('asha-first', 'chat', self.local(5)), self.local(6)
        for first in ('move', 'checkout'):
            with self.subTest(first=first):
                self.quiet()
                self.ready(asking)
                calls = {'move': self.master_moves(booking, starts), 'checkout': self.asks(asking, 'asha-first', 'phone', starts)}
                order = [first] + [name for name in calls if name != first]
                answers = dict(zip(order, self.in_order(CAPACITY.format(starts=literal(starts)), *(calls[name] for name in order))))
                good, bad = answers[first], answers[order[1]]
                self.assertEqual(good.status_code, 200, good.text)
                self.assertEqual(bad.status_code, 409, bad.text)
                self.assertIn(bad.json()['code'], ('time_unavailable', 'time_already_reserved'))
                starts = self.local(8)


class TwoPresses(Moment):
    def test_the_same_request_pressed_twice(self):
        customer, starts = Customer(self), self.local(3)
        self.quiet()
        self.ready(customer)
        press, before = self.asks(customer, 'asha-first', 'phone', starts), set(self.pretend.orders)
        answers = at_once(press, press, press)
        self.assertEqual([answer.status_code for answer in answers], [200] * 3, [answer.text for answer in answers])
        made = set(self.pretend.orders) - before
        self.assertEqual(len(made), 1)
        orders = {answer.json()['checkout']['order_id'] for answer in answers if answer.json()['checkout']}
        self.assertEqual(orders, made)
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.bookings;'), '1')

    def test_two_tabs_of_one_browser(self):
        """Two pages of one person, each its own request: one open order at a time, whichever way each asks for."""
        customer, starts = Customer(self), self.local(3)
        self.quiet()
        self.ready(customer)
        answers = at_once(self.asks(customer, 'asha-first', 'phone', starts), self.asks(customer, 'asha-first', 'chat', self.local(4)))
        good = [answer for answer in answers if answer.status_code == 200]
        self.assertGreaterEqual(len(good), 1, [answer.text for answer in answers])
        self.assertEqual(self.db.scalar("SELECT count(*) FROM appointment_system.bookings WHERE state='held';"), '1',
                         [answer.text for answer in answers])

    def test_the_payment_told_twice_and_by_the_company_itself(self):
        customer = Customer(self)
        for turn, way in enumerate(('chat', 'phone', 'google_meet')):
            with self.subTest(way):
                booking = customer.reserve('asha-first', way, self.local(3 + turn))
                booking.take()
                booking.notice()
                self.quiet()
                answers = at_once(booking.tell, booking.tell, self.payments_read)
                self.assertEqual([answer.json()['receipt']['appointment_state'] for answer in answers[:2]], ['confirmed'] * 2)
                self.assertEqual(self.kinds(booking), {'booking_ack': 1, 'booking_reminder': 1})
                self.assertEqual(booking.opened().json()['receipt']['captured_paise'], FEE)
        self.meetings_made()
        letters = self.posted()
        self.assertEqual(len([letter for letter in letters if letter['to'] == [customer.email]]), 3)
        numbers = self.db.value('SELECT jsonb_agg(receipt_number) FROM appointment_system.bookings;')
        self.assertEqual(len(set(numbers)), 3, numbers)

    def test_cancel_pressed_twice_and_on_two_pages(self):
        customer = Customer(self, language='hi')
        booking = customer.book('asha-first', 'google_meet', self.local(3))
        self.meetings_made()
        self.posted()
        offer, operation = booking.opened().json()['cancel'], str(uuid4())
        self.quiet()
        same = self.cancels(booking, offer, operation=operation)
        answers = at_once(same, same, self.cancels(booking, offer))
        codes = self.answered(answers)
        self.assertEqual(codes[0], codes[1], [answer.text for answer in answers])
        self.assertEqual(sorted({codes[0], codes[2]}), [(200, 'cancelled'), (409, 'cancel_closed')])
        self.assertEqual(self.kinds(booking)['booking_cancelled'], 1)
        letters = self.posted()
        self.assertEqual(len([letter for letter in letters if letter['to'] == [customer.email]]), 1)
        self.assertEqual(len(self.to_do(booking)), 1)
        self.meetings_made()
        self.assertTrue(self.offered(self.local(3)))


class TheHold(Moment):
    def ending(self, booking, seconds):
        self.db.sql("UPDATE appointment_system.bookings SET hold_expires_at=greatest(created_at+interval '1 millisecond',clock_timestamp()+" +
                    literal(f'{seconds} seconds') + '::interval) WHERE id=' + literal(booking.id) + ';')

    def late(self, booking, answer):
        """Money that came too late: nothing is confirmed, the customer is told so, and the master has it on the list."""
        self.assertEqual(answer.status_code, 200, answer.text)
        receipt = answer.json()['receipt']
        self.assertEqual((receipt['appointment_state'], receipt['payment_state'], receipt['customer_message_code']),
                         ('payment_review', 'needs_attention', 'payment_needs_review'))
        self.assertNotIn('cancel', booking.opened().json())
        case, = self.to_do(booking)
        self.assertEqual((case['reason'], case['amount_paise']), ('late_payment', booking.row()['amount_paise']))
        self.assertEqual([letter for letter in self.posted() if letter['to'] == [booking.customer.email]], [], 'no confirmation is ever sent')

    def test_it_ends_while_the_payment_arrives_and_the_time_is_still_free(self):
        customer, starts = Customer(self), self.local(3)
        booking = customer.reserve('asha-first', 'phone', starts, contact_channel='whatsapp')
        booking.take()
        self.ending(booking, 1)
        self.assertTrue(until(lambda: self.offered(starts)))
        self.quiet()
        told, _ = at_once(booking.tell, self.worker.expire_holds)
        self.late(booking, told)
        # The time is anybody's: this customer's again too, and another request of theirs is not held back by the old one.
        self.assertTrue(self.offered(starts))
        self.assertEqual(Customer(self).book('asha-first', 'chat', starts).row()['state'], 'confirmed')

    def test_it_ends_while_the_payment_arrives_and_somebody_took_the_time(self):
        starts = self.local(3)
        for turn, order in enumerate((('take', 'tell'), ('tell', 'take'))):
            with self.subTest(order=order):
                first, second = Customer(self), Customer(self, phone=f'+91987650003{turn}', email='second@example.com')
                booking = first.reserve('asha-first', 'chat', starts)
                booking.take()
                self.ending(booking, 0)
                self.quiet()
                self.ready(second)
                calls = {'tell': booking.tell, 'take': self.asks(second, 'asha-first', 'google_meet', starts)}
                # The checkout waits for the hour, the payment for the booking: both are let go together, each first once.
                lock = CAPACITY.format(starts=literal(starts)) if turn == 0 else CONTEXT.format(booking=literal(booking.id))
                answers = dict(zip(order, at_once(*(calls[name] for name in order)) if turn == 0 else self.in_order(lock, calls['tell']) + [calls['take']()]))
                self.assertEqual(answers['take'].status_code, 200, answers['take'].text)
                self.late(booking, answers['tell'])
                self.assertEqual(self.db.scalar("SELECT count(*) FROM appointment_system.slot_claims WHERE released_at IS NULL AND starts_at=" +
                                                literal(starts) + '::timestamptz;'), '1')
                starts = self.local(4)

    def test_it_ends_while_the_payment_waits_its_turn(self):
        """In time when it was sent, too late when it was judged: the clock is read under the lock, and the money is listed."""
        customer, starts = Customer(self), self.local(3)
        booking = customer.reserve('asha-first', 'chat', starts)
        booking.take()
        self.ending(booking, 3)

        told, = self.in_order(CONTEXT.format(booking=literal(booking.id)), booking.tell, seconds=4)
        self.late(booking, told)

    def test_a_payment_in_time_is_never_undone_by_the_worker(self):
        customer = Customer(self)
        booking = customer.reserve('asha-long', 'google_meet', self.local(3))
        booking.take()
        self.quiet()
        told, *_ = at_once(booking.tell, self.worker.expire_holds, self.worker.expire_holds)
        self.assertEqual(told.json()['receipt']['appointment_state'], 'confirmed')
        self.ending(booking, -5)
        self.worker.expire_holds()
        self.assertEqual(booking.row()['state'], 'confirmed')
        self.assertEqual(booking.opened().json()['cancel']['amount_paise'], LONG_FEE)

    def test_the_page_closed_after_paying(self):
        """Nobody tells the website; the notice or the recovery lane finds the money, before the hold ends and after."""
        for turn, (seconds, state) in enumerate(((600, 'confirmed'), (-1, 'payment_review'))):
            for how in ('notice', 'recovery'):
                with self.subTest(how=how, state=state):
                    booking = Customer(self, phone='+9198765004' + str(turn) + ('1' if how == 'notice' else '2')).reserve(
                        'asha-first', 'phone', self.local(3 + turn, '10:00' if how == 'notice' else '14:00'))
                    booking.take()
                    self.ending(booking, seconds)
                    if how == 'notice':
                        booking.notice()
                        self.payments_read()
                    else:
                        self.recovered(booking)
                    self.assertEqual(booking.row()['state'], state)


class TwoHands(Moment):
    """The room and the customer, and the room twice."""

    def paid(self, days=3, way='chat', **options):
        booking = Customer(self, **options).book('asha-first', way, self.local(days))
        self.meetings_made()
        self.posted()
        return booking

    def told_once(self, booking):
        letters = [letter for letter in self.posted() if letter['to'] == [booking.customer.email]]
        self.assertEqual(len(letters), 1, [letter['subject'] for letter in letters])
        return letters[0]

    def test_the_master_and_the_customer_cancel(self):
        for turn, first in enumerate(('master', 'customer', None, None)):
            with self.subTest(first=first):
                booking = self.paid(3 + turn, ('chat', 'google_meet', 'phone', 'google_meet')[turn])
                self.quiet()
                calls = {'master': self.master_cancels(booking), 'customer': self.cancels(booking)}
                self.quiet()
                if first:
                    order = [first] + [name for name in calls if name != first]
                    answers = dict(zip(order, self.in_order(CONTEXT.format(booking=literal(booking.id)), *(calls[name] for name in order))))
                else:
                    answers = dict(zip(calls, at_once(*calls.values())))
                codes = {name: self.answered([answer])[0] for name, answer in answers.items()}
                by_customer = codes['customer'] == (200, 'cancelled')
                self.assertEqual(codes, {'customer': (200, 'cancelled'), 'master': (409, 'revision_changed')} if by_customer else
                                 {'customer': (409, 'cancel_closed'), 'master': (200, 'cancelled')})
                if first:
                    self.assertEqual(by_customer, first == 'customer')
                self.told_once(booking)
                item, = self.to_do(booking)
                self.assertEqual((item['verdict'], item['refund_paise']), ('refund', FEE))
                detail = self.room('bookings.detail', {'claim_id': booking.claim()})
                self.assertEqual((detail['cancellation']['asked_by'], detail.get('cancelled_online', False)),
                                 ('visitor', True) if by_customer else ('provider', False))

    def test_the_time_freed_and_taken(self):
        """A customer cancels while somebody else asks for that very time: it is given on, or refused, never lost or given twice."""
        starts = self.local(3)
        for first in ('cancel', None, None, None):
            with self.subTest(first=first):
                self.db.sql('TRUNCATE appointment_system.bookings CASCADE;')
                self.quiet()
                booking = self.paid(3)
                other = Customer(self, phone='+919876500041', email='second@example.com')
                self.ready(other)
                calls = {'cancel': self.cancels(booking), 'checkout': self.asks(other, 'asha-first', 'phone', starts)}
                self.quiet()
                if first:
                    # The checkout began while the time was taken and waits for its day's turn; the cancel needs no turn.
                    answers = {}
                    answers['checkout'], = self.in_order(CAPACITY.format(starts=literal(starts)), calls['checkout'],
                                                         meanwhile=lambda: answers.update(cancel=calls['cancel']()))
                else:
                    answers = dict(zip(calls, at_once(*calls.values())))
                self.assertEqual((answers['cancel'].status_code, answers['cancel'].json()['code']), (200, 'cancelled'), answers['cancel'].text)
                given = answers['checkout'].status_code == 200
                if first:
                    self.assertTrue(given, answers['checkout'].text)
                if not given:
                    self.assertEqual((answers['checkout'].status_code, answers['checkout'].json()['code']), (409, 'time_unavailable'))
                self.assertEqual(self.offered(starts), not given)
                self.assertEqual(self.db.value("SELECT count(*) FROM appointment_system.slot_claims WHERE released_at IS NULL;"), int(given))

    def test_two_late_moves(self):
        booking = self.paid(3)
        self.slide(booking, (self.now() + timedelta(hours=5)).isoformat())
        self.assertEqual(booking.opened().json()['cancel'], {'refund': 'none', 'amount_paise': 0, 'full_until': booking.opened().json()['cancel']['full_until'], 'free_move': True})
        old = booking.row()['starts_at']
        targets = self.local(6), self.local(7)
        answers = at_once(*(self.master_moves(booking, starts) for starts in targets))
        self.assertEqual(sorted(self.answered(answers)), [(200, 'rescheduled'), (409, 'revision_changed')], [answer.text for answer in answers])
        won = targets[[answer.status_code for answer in answers].index(200)]
        self.same(booking.row()['starts_at'], won)
        self.assertTrue(self.offered(targets[1 - targets.index(won)]))
        self.told_once(booking)
        # One free late move, used: no refund for good, however far away the new time is, and a second move changes nothing in that.
        offer = booking.opened().json()['cancel']
        self.assertEqual(offer, {'refund': 'none', 'amount_paise': 0, 'full_until': None, 'free_move': False})
        again = self.master_moves(booking, self.local(9))()
        self.assertEqual(again.status_code, 200, again.text)
        self.assertEqual(booking.opened().json()['cancel'], offer)
        self.assertNotEqual(old, booking.row()['starts_at'])

    def test_a_move_and_a_cancel(self):
        for turn, (first, asked_by) in enumerate((('move', 'visitor'), ('cancel', 'visitor'), ('move', 'provider'), (None, 'provider'))):
            with self.subTest(first=first, asked_by=asked_by):
                booking = self.paid(3, 'google_meet')
                self.slide(booking, (self.now() + timedelta(hours=5 + 2 * turn)).isoformat())
                new = self.local(5 + turn)
                shown = booking.opened().json()['cancel']
                self.assertEqual((shown['refund'], shown['free_move']), ('none', True))
                calls = {'move': self.master_moves(booking, new, asked_by=asked_by), 'cancel': self.cancels(booking, shown)}
                self.quiet()
                if first:
                    order = [first] + [name for name in calls if name != first]
                    answers = dict(zip(order, self.in_order(CONTEXT.format(booking=literal(booking.id)), *(calls[name] for name in order))))
                else:
                    answers = dict(zip(calls, at_once(*calls.values())))
                self.meetings_made()
                if answers['move'].status_code == 200:
                    self.assertNotEqual(first, 'cancel')
                    now = answers['cancel'].json()
                    self.assertEqual((answers['cancel'].status_code, now['code'], now['booking_revision']), (409, 'cancel_changed', 2))
                    # What is true now is what the page shows next: after her own late move nothing, after the adviser's a full refund.
                    self.assertEqual((now['cancel']['refund'], now['cancel']['free_move']), ('none', False) if asked_by == 'visitor' else ('full', True))
                    self.same(booking.row()['starts_at'], new)
                    self.assertEqual(self.to_do(booking), [])
                    self.told_once(booking)
                    self.assertEqual(booking.cancel(now['cancel']).json()['code'], 'cancelled')
                    self.meetings_made()
                else:
                    self.assertNotEqual(first, 'move')
                    self.assertEqual(self.answered([answers['move'], answers['cancel']]), [(409, 'revision_changed'), (200, 'cancelled')])
                self.told_once(booking)
                self.assertTrue(self.offered(new), 'nothing keeps the time she would have had')
                item, = self.to_do(booking)
                self.assertEqual(item['refund_paise'], FEE if answers['move'].status_code == 200 and asked_by == 'provider' else 0)

    def test_the_letter_on_its_way_while_the_booking_ends(self):
        """Cancelled before the confirmation went out: the customer reads that it is cancelled, never afterwards that it is confirmed."""
        customer = Customer(self)
        booking = customer.book('asha-first', 'phone', self.local(3))
        cancelled, _ = at_once(self.cancels(booking), lambda: None)
        self.assertEqual(cancelled.status_code, 200, cancelled.text)
        letters = [letter['subject'] for letter in self.posted() if letter['to'] == [customer.email]]
        self.assertTrue(letters and 'cancel' in letters[-1].lower(), letters)
        self.assertEqual(len([subject for subject in letters if 'cancel' in subject.lower()]), 1)
        self.assertLessEqual(len(letters), 1, letters)


class TheSettings(Moment):
    """The website is changed in the room while somebody is on it."""

    @staticmethod
    def service(settings, identifier='asha-first'):
        return next(item for item in settings['services'] if item['id'] == identifier)

    def changes(self):
        return {
            'fee': ('fees.save', lambda settings: self.service(settings).update(fees={'chat': 40000}), 'promise_changed'),
            'contact_rule': ('website.save', lambda settings: settings['contact_rule'].update(phone=['whatsapp']), 'promise_changed'),
            'notice': ('website.save', lambda settings: settings.update(notice_minutes=10080), 'time_unavailable'),
            'way': ('fees.save', lambda settings: self.service(settings).update(meetings=['phone']), 'promise_changed'),
        }

    def test_a_save_and_a_checkout(self):
        """Whoever is first counts whole: a checkout that began under the old words keeps them, one that came after is asked again."""
        customer = Customer(self)
        for name, (action, change, refusal) in self.changes().items():
            for first in ('checkout', 'save'):
                with self.subTest(changed=name, first=first):
                    self.use(self.document)
                    self.quiet()
                    self.ready(customer)
                    self.db.sql('TRUNCATE appointment_system.bookings CASCADE;')
                    self.ready(customer)
                    starts = self.local(4)
                    calls = {'checkout': self.asks(customer, 'asha-first', 'chat', starts), 'save': self.saves(change, action)}
                    if first == 'checkout':
                        # The checkout holds the settings it read while it waits for the hour; the save waits for the checkout.
                        checkout, saved = self.in_order(CAPACITY.format(starts=literal(starts)), calls['checkout'], calls['save'])
                    else:
                        saved, checkout = self.in_order(SETTINGS, calls['save'], calls['checkout'])
                    self.assertEqual(saved.status_code, 200, saved.text)
                    if first == 'checkout':
                        self.assertEqual(checkout.status_code, 200, checkout.text)
                        order = self.pretend.orders[checkout.json()['checkout']['order_id']][1]
                        self.assertEqual((order['amount'], checkout.json()['receipt']['amount_paise']), (FEE, FEE))
                    else:
                        self.assertEqual((checkout.status_code, checkout.json()['code']), (409, refusal), checkout.text)
                        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.bookings;'), '0')

    def test_a_save_that_waits_too_long(self):
        """Two seconds behind somebody else, the room is told to try again, and nothing was saved; the checkout behind it goes on."""
        action, change, refusal = self.changes()['contact_rule']
        customer, before = Customer(self), self.room('website.read')['settings']
        self.ready(customer)
        save, asked = self.saves(change, action), self.asks(customer, 'asha-first', 'chat', self.local(4))
        saved, checkout = self.in_order(SETTINGS, save, asked, seconds=2.2, patient=False)
        self.assertEqual((saved.status_code, saved.json()), (503, {'code': 'plug_unavailable'}))
        self.assertEqual(checkout.status_code, 200, checkout.text)
        self.assertEqual(self.room('website.read')['settings'], before)
        # As long a wait with the helper's patience: the order that is tested, whatever the computer does meanwhile.
        saved, = self.in_order(SETTINGS, save, seconds=6)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(self.room('website.read')['settings']['contact_rule'], {'phone': ['whatsapp']})

    def test_a_save_between_the_reservation_and_the_order(self):
        """The fee changes while the payment company is making the order: it is made for what the customer agreed to."""
        customer = Customer(self)
        self.quiet()
        self.ready(customer)
        ask, save = self.asks(customer, 'asha-first', 'chat', self.local(3)), self.saves(*reversed(self.changes()['fee'][:2]))
        saved, real = [], type(self).pretend

        def slow(request):
            if request.method == 'POST' and not saved:
                saved.append(save())
            return real(request)
        type(self).pretend = slow
        try:
            answer = ask()
        finally:
            type(self).pretend = real
        self.assertEqual((saved[0].status_code, answer.status_code), (200, 200), (saved[0].text, answer.text))
        self.assertEqual((answer.json()['checkout']['amount_paise'], real.orders[answer.json()['checkout']['order_id']][1]['amount']), (FEE, FEE))
        # The next one pays the new fee.
        self.assertEqual(Customer(self, phone='+919876500051').reserve('asha-first', 'chat', self.local(4)).row()['amount_paise'], 40000)

    def test_a_save_while_the_customer_pays(self):
        """Everything changes between the order and the payment: the booking is confirmed as it was agreed, and cancelled so."""
        customer = Customer(self, language='hi-Latn')
        starts = (self.now() + timedelta(hours=31)).replace(minute=0, second=0, microsecond=0)  # between 24 and 48 hours ahead
        booking = customer.reserve('asha-first', 'phone', starts.isoformat())

        def everything(settings):
            settings['contact_rule'].update(phone=['whatsapp'])
            settings.update(notice_minutes=10080)
            next(item for item in settings['providers'] if item['id'] == 'asha')['cancellation'].update(hours=48)
        saved = self.saves(everything)
        booking.take()
        answers = at_once(booking.tell, saved)
        self.assertEqual([answer.status_code for answer in answers], [200, 200], [answer.text for answer in answers])
        self.assertEqual(answers[0].json()['receipt']['appointment_state'], 'confirmed')
        self.assertEqual((booking.row()['contact_channel'], booking.opened().json()['cancel']['refund']), ('phone', 'full'))
        self.assertIn('Kaise: Phone call', self.letter(self.posted(), customer.email)['text'])
        self.assertEqual(booking.cancel(booking.opened().json()['cancel']).json()['amount_paise'], FEE)

    def test_a_save_and_a_cancel(self):
        def off(settings):
            settings.pop('self_cancel')
        customer = Customer(self)
        for turn, first in enumerate(('cancel', 'save', None)):
            with self.subTest(first=first):
                self.use(self.document)
                booking = customer.book('asha-first', 'chat', self.local(3 + turn))
                self.posted()
                offer = booking.opened().json()['cancel']
                calls = {'cancel': self.cancels(booking, offer), 'save': self.saves(off)}
                self.quiet()
                if first == 'cancel':
                    # The cancel holds the settings while it waits for the booking.
                    answers = dict(zip(calls, self.in_order(CONTEXT.format(booking=literal(booking.id)), calls['cancel'], calls['save'])))
                elif first == 'save':
                    answers = dict(zip(('save', 'cancel'), self.in_order(SETTINGS, calls['save'], calls['cancel'])))
                else:
                    answers = dict(zip(calls, at_once(*calls.values())))
                self.assertEqual(answers['save'].status_code, 200, answers['save'].text)
                code = self.answered([answers['cancel']])[0]
                self.assertIn(code, ((200, 'cancelled'), (409, 'cancel_closed')))
                if first:
                    self.assertEqual(code[0], 200 if first == 'cancel' else 409)
                self.assertEqual(booking.row()['state'], 'cancelled' if code[0] == 200 else 'confirmed')
                if code[0] != 200:
                    self.assertNotIn('cancel', booking.opened().json())

    def switch(self, on):
        """Booking switched on or off in the room, and the website's copy of the switch written (what switches it on)."""
        now = self.db.value("SELECT jsonb_build_object('generation',restore_generation,'revision',revision::text) FROM "
                            'appointment_system.control_product_state WHERE singleton;')
        answer = self.change('site.booking', now | {'enabled': on})
        self.assertEqual(answer.status_code, 202, answer.text)
        while (job := self.db.value('SELECT appointment_system.control_claim_publication();', role=COMPANY)) is not None:
            self.db.scalar('SELECT appointment_system.control_finish_publication(' + ','.join((
                literal(job['operation_id']), literal(job['lease_token']), literal(job['snapshot']) + '::jsonb', 'NULL')) + ');', role=COMPANY)
        self.assertEqual(self.room('plug.hello')['booking'], {'enabled': on})

    def test_booking_switched_off_in_the_room(self):
        """Two have booked, one is paying and one is about to ask: the booking pages are gone and the money still on its way goes
        to the master's list, while "My booking" opens and cancels as before, by the link and by a code."""
        booked = Customer(self).book('asha-first', 'chat', self.local(3))
        second = Customer(self, phone='+919876500061', email='second@example.com', language='hi-Latn')
        theirs = second.book('asha-long', 'chat', self.local(4))
        paying = Customer(self, phone='+919876500063', email='second@example.com').reserve('asha-first', 'chat', self.local(6))
        fourth = Customer(self, phone='+919876500062', email='corrected@example.com')
        self.ready(fourth)
        ask = self.asks(fourth, 'asha-first', 'phone', self.local(5))
        late = self.asks(second, 'asha-long', 'chat', self.local(4))  # written while booking is on
        self.posted()
        paying.take()
        self.addCleanup(self.switch, True)
        self.switch(False)
        gone = [(404, 'page_unavailable')]
        self.assertEqual(self.answered([ask(), paying.tell()]), gone * 2)
        paying.notice()
        self.payments_read()
        case, = self.to_do(paying)
        self.assertEqual((paying.row()['state'], case['reason'], paying.claim() is not None), ('payment_review', 'booking_disabled', True))
        self.assertEqual({letter['to'][0] for letter in self.posted()} & {second.email}, set(), 'nothing is promised to the one who paid')
        offer = booked.opened().json()['cancel']
        self.assertEqual(self.answered([booked.cancel(offer)]), [(200, 'cancelled')])
        grant, _ = self.grant(second)
        proof = {'grant': grant, 'request_id': theirs.request}
        listed = second.post('/api/booking/lookup/list', proof)
        self.assertEqual((listed.status_code, listed.json()['cancel']['amount_paise']), (200, LONG_CHAT), listed.text)
        self.assertEqual(self.answered([theirs.cancel(listed.json()['cancel'], proof=proof)]), [(200, 'cancelled')])
        self.assertEqual(sorted(letter['to'][0] for letter in self.posted()),
                         ['asha@example.test', 'asha@example.test', 'second@example.com', 'visitor@example.com'])
        # A page context made for "My booking" while booking was off never books, not even once booking is on again; a fresh one
        # does, in the times just given up.
        self.assertEqual(self.answered([late()]), gone)
        self.switch(True)
        self.quiet()
        self.assertEqual(self.answered([late()]), [(409, 'booking_activation_changed')])
        for service, days in (('asha-long', 4), ('asha-first', 6)):
            self.assertEqual(Customer(self).book(service, 'chat', self.local(days)).row()['state'], 'confirmed')

    def test_two_saves_of_one_page(self):
        """Two rooms open on the same settings: the second is told that they changed, and nothing of the first is lost."""
        fee, rule = self.saves(*reversed(self.changes()['fee'][:2])), self.saves(self.changes()['contact_rule'][1])
        answers = at_once(fee, rule)
        self.assertEqual(sorted(self.answered(answers))[1], (409, 'company_state_changed'), [answer.text for answer in answers])
        settings = self.room('website.read')['settings']
        changed = [self.service(settings).get('fees') == {'chat': 40000}, settings['contact_rule']['phone'] == ['whatsapp']]
        self.assertEqual(sorted(changed), [False, True])
