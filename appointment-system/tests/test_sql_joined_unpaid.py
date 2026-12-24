"""An order nobody paid (091), on the joined website (`joined_site.Joined`): who may choose a new time, when, and what happens
to money that comes after all. The company's answers are `joined_site.paid_company`'s; the clock is moved in the booking's
own row. After every test the money and the times are counted (`Moment.counted`). All invented."""
from datetime import datetime
from uuid import uuid4

import httpx

from appointment_system.payment_evidence import PaymentEvidence
from appointment_system.recovery import run_payment_event_once, run_payment_recovery_once
from tools.checks.sql_target import literal
from .joined_site import FEE, Customer, at_once
from .test_plug_end_to_end import WEB
from .test_sql_joined_races import CONTEXT, Moment

ORDER = 'SELECT to_jsonb(p) FROM appointment_system.payment_orders p WHERE booking_id='


class Unpaid(Moment):
    def reserved(self, *, over=None, at='10:00', **who):
        """A customer in the payment window; `over`: the hold ended this many seconds ago."""
        booking = Customer(self, **who).reserve('asha-first', 'chat', self.local(3, at))
        if over is not None:
            self.over(booking, over)
        return booking

    def over(self, booking, seconds=20):
        """The booking as if it had been made earlier: its ten minutes ended this many seconds ago."""
        self.db.sql('SET session_replication_role=replica;UPDATE appointment_system.bookings SET hold_expires_at=clock_timestamp()-' +
                    literal(f'{seconds} seconds') + '::interval,created_at=clock_timestamp()-' + literal(f'{seconds + 600} seconds') +
                    '::interval WHERE id=' + literal(booking.id) + ';')

    def order(self, booking):
        return self.db.value(ORDER + literal(booking.id) + ';')

    def wait(self, booking):
        """Seconds until the lane looks again."""
        return float(self.db.scalar('SELECT extract(epoch FROM next_check_at-clock_timestamp()) FROM appointment_system.payment_orders WHERE booking_id=' +
                                    literal(booking.id) + ';'))

    def due(self):
        """The payment lane's own work, as the worker counts the time to its next run."""
        return self.db.value("SELECT coalesce(jsonb_agg(due),'[]') FROM appointment_system.recovery_due_work WHERE lane='payment' AND resource='order';")

    def status(self, booking):
        self.quiet()
        answer = booking.customer.post('/api/checkout/status', {'request_id': booking.request})
        self.assertEqual(answer.status_code, 200, answer.text)
        receipt = answer.json()
        return receipt['appointment_state'], receipt['payment_state'], receipt['customer_message_code'], receipt['next_actions']

    def again(self, customer, at='14:00'):
        """The same browser asks for another time."""
        self.quiet()
        return customer.checkout(customer.body('asha-first', 'phone', self.local(4, at), contact_channel='whatsapp'))

    def held_back(self, booking):
        answer = self.again(booking.customer)
        self.assertEqual((answer.status_code, answer.json()['code']), (409, 'checkout_in_progress'), answer.text)
        self.assertNotIn('choose_new_time', self.status(booking)[3])
        self.assertIsNone(self.order(booking)['resolution'])

    def free(self, booking, payment='unobserved'):
        self.assertEqual(self.status(booking), ('expired', payment, 'choose_new_time', ['choose_new_time']))
        order = self.order(booking)
        self.assertEqual((order['resolution'], order['recovery_followup'], order['lease_token']), ('provider_terminal', True, None))
        self.assertIsNotNone(order['resolved_at'])

    def free_again(self, booking):
        self.assertEqual(self.status(booking)[2:], ('choose_new_time', ['choose_new_time']))

    def money(self, booking, reason='late_payment'):
        """Late money as it always was: the customer is told, the master has it on the list and one email went out."""
        self.assertEqual(self.status(booking), ('payment_review', 'needs_attention', 'payment_needs_review', ['contact_support', 'check_status']))
        item, = self.to_do(booking)
        self.assertEqual((item['reason'], item['amount_paise']), (reason, FEE))
        letters = self.posted()
        self.assertIn(booking.payment['id'], self.letter(letters, 'asha@example.test')['text'])
        self.assertEqual([letter for letter in letters if letter['to'] == [booking.customer.email]], [])

    def close(self, booking, payments=(), *, claimed=None, **changed):
        """The database's own judgement of an answer the lane brings, whatever the company says by now."""
        if claimed is None:
            claimed = self.claimed(booking)
        return self.worker.close_unpaid_order(claimed | changed, changed.get('order', booking.order),
                                              [PaymentEvidence.model_validate(payment) for payment in payments])

    def recovered(self, booking):
        """The lane's look, also after a test took a look of its own and never came back."""
        self.db.sql('UPDATE appointment_system.payment_orders SET lease_token=NULL,lease_expires_at=NULL WHERE booking_id=' + literal(booking.id) + ';')
        return super().recovered(booking)

    def claimed(self, booking):
        self.db.sql('UPDATE appointment_system.payment_orders SET lease_token=NULL,lease_expires_at=NULL,next_check_at=clock_timestamp()'
                    "-interval '1 second' WHERE booking_id=" + literal(booking.id) + ';')
        job, = self.worker.claim_payment_recovery(1)
        self.assertEqual(job['booking_id'], booking.id)
        return job


class LetGo(Unpaid):
    def test_a_window_closed_without_paying(self):
        """The customer closes the window, the hold ends, the company says nobody paid: a new time at once, in the same browser."""
        booking = self.reserved(over=20)
        customer = booking.customer
        self.held_back(booking)
        self.pretend.log.clear()
        self.assertEqual(self.recovered(booking), {'processed': 1, 'retry': False})
        # What the lane asked for, in this order: the payments, then the order.
        self.assertEqual([(method, path) for _, method, path, _ in self.pretend.log],
                         [('GET', '/v1/orders/' + booking.order + '/payments'), ('GET', '/v1/orders/' + booking.order)])
        self.free(booking)
        self.assertEqual(self.to_do(booking), [])
        self.assertEqual(self.posted(), [], 'nobody is written to about an order nobody paid')
        self.assertTrue(self.offered(self.local(3)))
        answer = self.again(customer)
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(answer.json()['receipt']['appointment_state'], 'held')

    def test_every_payment_failed(self):
        booking = self.reserved(over=20)
        failed = [self.pretend.tried(booking.order)['id'] for _ in range(3)]
        self.recovered(booking)
        self.free(booking, 'failed_observed')
        self.assertEqual(sorted(self.db.value("SELECT jsonb_agg(payment_id) FROM appointment_system.payment_observations WHERE status='failed' AND "
                                              'booking_id=' + literal(booking.id) + ';')), sorted(failed), 'each one seen is kept')
        self.assertEqual(self.again(booking.customer).status_code, 200)

    def test_what_may_still_be_paid_keeps_it_open(self):
        for turn, status in enumerate(('created', 'authorized', 'pending', None)):
            with self.subTest(status=status):
                booking = self.reserved(over=20, at=f'{10 + turn}:00', phone=f'+9198765006{turn}0', email=f'open{turn}@example.com')
                self.pretend.tried(booking.order)
                moving = self.pretend.tried(booking.order, status)
                self.recovered(booking)
                self.held_back(booking)
                self.assertTrue(20 < self.wait(booking) <= 31, 'asked again half a minute later')
                # It fails in the end, as Razorpay ends one that was never finished; the next look lets the customer go.
                moving['status'] = 'failed'
                self.recovered(booking)
                self.free(booking, 'failed_observed')

    def test_a_payment_not_listed_yet(self):
        """The first of the two dangers: money on its way that only the order's own count shows."""
        for listed in (0, 1):
            with self.subTest(listed=listed):
                booking = self.reserved(over=20, at=f'{10 + listed}:00', phone=f'+9198765007{listed}0', email=f'count{listed}@example.com')
                for _ in range(listed):
                    self.pretend.tried(booking.order)
                hidden = self.pretend.tried(booking.order, 'created', listed=False)
                self.recovered(booking)
                self.held_back(booking)
                # It was paid: a late payment, as it always was, and the customer was never sent to choose again.
                self.pretend.payments[hidden['id']] = hidden | {'status': 'captured', 'captured': True}
                booking.payment = self.pretend.payments[hidden['id']]
                self.recovered(booking)
                self.money(booking)

    def test_no_answer_and_no_order_keep_it_open(self):
        booking = self.reserved(over=20)
        for status, code in ((500, 'payment_provider_unavailable'), (401, 'payment_credentials_rejected')):
            with self.subTest(status=status):
                known, self.pretend.keys = self.pretend.keys, self.pretend.keys if status == 500 else {}
                far, type(self.pretend).__call__ = type(self.pretend).__call__, (
                    lambda pretend, request: httpx.Response(status, json={'error': {'code': 'SERVER_ERROR'}}))
                try:
                    self.assertTrue(self.recovered(booking)['retry'])
                finally:
                    type(self.pretend).__call__, self.pretend.keys = far, known
                    self.connected('asha')
                self.assertEqual(self.order(booking)['last_recovery_error'], code)
                self.held_back(booking)
        # An order the website never heard the number of: nothing can be asked about it.
        self.db.sql("UPDATE appointment_system.payment_orders SET provider_order_id=NULL,state='creation_unknown' WHERE booking_id=" + literal(booking.id) + ';')
        self.assertFalse(self.close(booking))
        for _ in range(4):
            if self.order(booking)['state'] == 'ready':
                break
            self.recovered(booking)
        self.assertEqual((self.order(booking)['state'], self.order(booking)['resolution']), ('ready', None), 'found again; judged in the next look')
        self.recovered(booking)
        self.free(booking)

    def test_an_order_never_asked_for_is_let_go_too(self):
        """The website stopped between saving the booking and asking Razorpay for its order: no order, so no payment, can exist."""
        booking = self.reserved(over=20)
        self.db.sql("SET session_replication_role=replica;UPDATE appointment_system.payment_orders SET state='not_attempted',attempted_at=NULL,"
                    'provider_order_id=NULL,order_search_from=NULL,order_search_until=NULL WHERE booking_id=' + literal(booking.id) + ';')
        self.held_back(booking)
        self.recovered(booking)
        self.assertEqual(self.order(booking)['resolution'], 'never_attempted_abandoned')
        self.free_again(booking)
        self.assertEqual(self.again(booking.customer).status_code, 200)
        self.assertNotIn(booking.id, [job['booking_id'] for job in self.worker.claim_payment_recovery(5)], 'nothing left to ask about')

    def test_a_second_browser_and_a_reload_are_told_the_same(self):
        booking = self.reserved(over=20)
        self.recovered(booking)
        for _ in range(2):
            self.free(booking)
        self.assertEqual(Customer(self).book('asha-first', 'chat', self.local(3)).row()['state'], 'confirmed')


class HowSoon(Unpaid):
    def test_the_lane_comes_at_the_hold_s_end_and_the_worker_is_told_when(self):
        booking = self.reserved()
        self.assertEqual(self.recovered(booking)['processed'], 1)
        order, row = self.order(booking), booking.row()
        after = (datetime.fromisoformat(order['next_check_at']) - datetime.fromisoformat(row['hold_expires_at'])).total_seconds()
        self.assertTrue(5 <= after < 9, after)
        self.assertEqual(self.due(), [order['next_check_at']])
        self.assertEqual(self.status(booking)[0], 'held')
        self.assertIsNone(order['resolution'])

    def test_a_failed_payment_heard_of_after_the_hold_brings_the_look_forward(self):
        for over, soon in ((None, False), (20, True)):
            with self.subTest(over=over):
                booking = self.reserved(over=over, at='10:00' if over else '12:00', phone='+91987650081' + ('1' if over else '2'),
                                        email='soon@example.com' if over else 'later@example.com')
                booking.payment = self.pretend.tried(booking.order)
                self.db.sql("UPDATE appointment_system.payment_orders SET next_check_at=clock_timestamp()+interval '10 minutes' WHERE booking_id=" +
                            literal(booking.id) + ';')
                booking.notice('payment.failed')
                self.payments_read()
                self.assertEqual(self.wait(booking) <= 0, soon)
                if soon:
                    run_payment_recovery_once(self.worker, self.accounts)
                    self.free(booking, 'failed_observed')

    def test_a_closed_order_is_looked_at_for_four_days_after_every_other(self):
        closed = self.reserved(over=20)
        self.recovered(closed)
        self.assertTrue(880 < self.wait(closed) <= 900)
        self.assertEqual(self.due(), [self.order(closed)['next_check_at']])
        waiting = self.reserved(at='12:00', phone='+919876500911', email='waiting@example.com')
        self.db.sql("UPDATE appointment_system.payment_orders SET next_check_at=clock_timestamp()-CASE WHEN booking_id=" + literal(closed.id) +
                    " THEN interval '1 hour' ELSE interval '1 second' END;")
        jobs = self.worker.claim_payment_recovery(1) + self.worker.claim_payment_recovery(1)
        self.assertEqual([job['booking_id'] for job in jobs], [waiting.id, closed.id], 'the closed one waited longer and still comes after')
        self.assertEqual([job['resolution'] for job in jobs], [None, 'provider_terminal'])
        for job in jobs:
            self.assertTrue(self.worker.finish_payment_recovery(job, 900, 0, 0))
        for days, still in ((3.9, True), (4.1, False)):
            with self.subTest(days=days):
                self.closed_since(closed, days)
                self.recovered(closed)
                self.assertEqual(self.order(closed)['recovery_followup'], still)
                self.assertTrue(86000 < self.wait(closed) <= 86400)
        self.assertNotIn(self.order(closed)['next_check_at'], self.due(), 'no work left')
        # A payment of it begins to move after all: a notice brings it back, and it stays until that payment is settled.
        closed.payment = self.pretend.tried(closed.order, 'authorized')
        closed.notice('payment.authorized')
        self.payments_read()
        self.assertTrue(self.order(closed)['recovery_followup'])
        self.assertLessEqual(self.wait(closed), 0)
        run_payment_recovery_once(self.worker, self.accounts)
        self.assertEqual((self.order(closed)['recovery_followup'], self.status(closed)[1:3]), (True, ('pending', 'checking_payment')))
        self.assertTrue(800 < self.wait(closed) < 80000, ('at the usual rhythm again', self.wait(closed)))
        closed.payment['status'] = 'failed'
        self.recovered(closed)
        self.assertFalse(self.order(closed)['recovery_followup'])
        self.free_again(closed)

    def test_a_closed_order_nobody_can_answer_for_ends_too(self):
        """An error or a payment under way keeps it for thirty days, an open review as long as it is open."""
        closed = self.reserved(over=20)
        self.recovered(closed)
        refused = {'error': 'payment_credentials_rejected'}
        for days, answer, still in ((5, refused, True), (29.9, refused, True), (30.1, refused, False), (5, {}, False)):
            with self.subTest(days=days, answer=answer):
                self.closed_since(closed, days)
                self.assertTrue(self.worker.finish_payment_recovery(self.claimed(closed), 900, 0, 0, **answer))
                self.assertEqual(self.order(closed)['recovery_followup'], still)
                self.db.sql('UPDATE appointment_system.payment_orders SET recovery_followup=true WHERE booking_id=' + literal(closed.id) + ';')
        closed.payment = self.pretend.tried(closed.order, 'authorized')
        for days, still in ((29.9, True), (30.1, False)):
            with self.subTest(days=days, answer='under way'):
                self.closed_since(closed, days)
                self.recovered(closed)
                self.assertEqual(self.order(closed)['recovery_followup'], still)
        closed.payment.update(status='captured', captured=True)
        self.worker.wake_payment_recovery(closed.id)
        self.recovered(closed)
        self.money(closed)
        self.assertTrue(self.order(closed)['recovery_followup'], 'the review is open')

    def closed_since(self, booking, days):
        self.db.sql('SET session_replication_role=replica;UPDATE appointment_system.payment_orders SET attempted_at=clock_timestamp()-' +
                    literal(f'{days} days') + '::interval,resolved_at=clock_timestamp()-' + literal(f'{days} days') + '::interval WHERE booking_id=' +
                    literal(booking.id) + ';')
        self.over(booking, int(days * 86400) + 20)


class MoneyAfterAll(Unpaid):
    def test_it_is_found_on_every_road_and_told_once(self):
        roads = {'notice': lambda booking: (booking.notice(), self.payments_read()), 'page': lambda booking: booking.tell(),
                 'lane': lambda booking: self.recovered(booking)}
        for turn, (road, travel) in enumerate(roads.items()):
            with self.subTest(road=road):
                booking = self.reserved(over=20, at=f'{10 + turn}:00', phone=f'+9198765010{turn}0', email=f'late{turn}@example.com')
                self.pretend.tried(booking.order)
                self.recovered(booking)
                self.free(booking, 'failed_observed')
                booking.take()
                travel(booking)
                self.money(booking)
                # The other roads bring the same money: nothing new for anybody.
                for other in roads.values():
                    other(booking)
                self.assertEqual((len(self.to_do(booking)), self.posted()), (1, []))
                self.assertTrue(self.order(booking)['recovery_followup'], 'looked at while the money is on the list')
                self.master_reads_it(booking)

    def master_reads_it(self, booking):
        """From the room: read again, then given back at the company and closed."""
        item, = self.to_do(booking)
        again = self.change('site.retry', {'item': 'payment:' + item['case_id'], 'expected_revision': item['revision']})
        self.assertEqual(again.status_code, 200, again.text)
        self.assertTrue(self.wait(booking) <= 0)
        run_payment_recovery_once(self.worker, self.accounts)
        self.assertEqual([found['reason'] for found in self.to_do(booking)], ['late_payment'])
        booking.give_back(FEE)
        self.assertEqual(self.status(booking)[1:3], ('needs_attention', 'payment_needs_review'), 'never sent to choose again by itself')
        self.assertEqual(len(self.posted()), 1)

    def test_paid_in_the_old_window_while_booking_anew(self):
        """The old window took the money and the new booking is made and paid: one booking, and the old money on the list."""
        old = self.reserved(over=20)
        self.recovered(old)
        customer = old.customer
        self.quiet()
        body = customer.body('asha-first', 'phone', self.local(4), contact_channel='whatsapp')
        customer.context()
        old.take()
        told, answer = at_once(old.tell, lambda: customer.checkout(body, context=False))
        self.assertEqual((told.status_code, answer.status_code), (200, 200), (told.text, answer.text))
        from .joined_site import Booking
        new = Booking(customer, body, answer.json())
        self.assertEqual(new.pay().json()['receipt']['appointment_state'], 'confirmed')
        letters = self.posted()
        self.assertEqual([letter['subject'] for letter in letters if old.payment['id'] in letter['text']],
                         [letter['subject'] for letter in letters if letter['to'] == ['asha@example.test'] and old.payment['id'] in letter['text']])
        self.assertEqual((old.row()['state'], new.row()['state']), ('payment_review', 'confirmed'))
        self.assertEqual([item['reason'] for item in self.to_do(old)], ['late_payment'])
        self.assertEqual(self.to_do(new), [])


class SameMoment(Unpaid):
    def test_a_payment_arrives_while_the_order_is_being_closed(self):
        """Whoever has the booking first; and the page's own proof is saved before it asks for the booking, so it stops a close too."""
        for turn, (road, first, closed) in enumerate((('page', 'payment', False), ('page', 'close', False), ('worker', 'payment', False),
                                                      ('worker', 'close', True))):
            with self.subTest(road=road, first=first):
                booking = self.reserved(over=20, at=f'{10 + turn}:00', phone=f'+9198765020{turn}0', email=f'race{turn}@example.com')
                claimed = self.claimed(booking)
                booking.take()
                calls = {'close': lambda: self.close(booking, claimed=claimed), 'payment': booking.tell if road == 'page' else lambda: (
                    self.worker.observe_payment(claimed['context_id'], booking.id, claimed, PaymentEvidence.model_validate(booking.payment)))}
                order = (first, 'close' if first == 'payment' else 'payment')
                answers = dict(zip(order, self.in_order(CONTEXT.format(booking=literal(booking.id)), *(calls[name] for name in order))))
                self.assertEqual(answers['close'], closed)
                self.assertEqual(answers['payment'] if road == 'worker' else answers['payment'].json()['receipt']['customer_message_code'],
                                 'payment_needs_review')
                self.money(booking)
                self.assertEqual(self.order(booking)['resolution'], 'provider_terminal' if closed else None)

    def test_two_workers(self):
        booking = self.reserved(over=20)
        self.db.sql("UPDATE appointment_system.payment_orders SET next_check_at=clock_timestamp()-interval '1 second';")
        answers = at_once(*[lambda: run_payment_recovery_once(self.worker, self.accounts)] * 3)
        self.assertEqual(sorted(answer['processed'] for answer in answers), [0, 0, 1])
        self.free(booking)
        # One that was slow finds its lease gone, and changes nothing.
        other = self.reserved(over=20, at='12:00', phone='+919876502110', email='slow@example.com')
        slow, quick = self.claimed(other), self.claimed(other)
        self.assertNotEqual(slow['lease_token'], quick['lease_token'])
        self.assertFalse(self.close(other, claimed=slow))
        self.assertTrue(self.close(other, claimed=quick))
        self.assertTrue(self.close(other, claimed=quick), 'the same look twice')
        self.assertFalse(self.close(other, claimed=slow))

    def test_the_status_is_asked_while_the_hold_ends_and_the_order_closes(self):
        booking = self.reserved(over=20)
        claimed = self.claimed(booking)
        self.quiet()
        asks = lambda: booking.customer.post('/api/checkout/status', {'request_id': booking.request}).json()['customer_message_code']
        answers = at_once(asks, lambda: self.close(booking, claimed=claimed), self.worker.expire_holds, asks)
        self.assertTrue(answers[1])
        self.assertLessEqual({answers[0], answers[3]}, {'checking_payment', 'choose_new_time'})
        self.worker.finish_payment_recovery(claimed, 900, 0, 0)
        self.free(booking)

    def test_a_new_checkout_waits_for_the_close(self):
        booking = self.reserved(over=20)
        claimed = self.claimed(booking)
        self.quiet()
        customer = booking.customer
        customer.context()
        closed, answer = self.in_order(CONTEXT.format(booking=literal(booking.id)), lambda: self.close(booking, claimed=claimed),
                                       self.asks(customer, 'asha-first', 'chat', self.local(5)))
        self.assertEqual((closed, answer.status_code), (True, 200), answer.text)


class TheDatabase(Unpaid):
    """What the lane brings is judged once more under the locks: each thing that is not certain keeps the order open."""

    def test_what_the_lane_may_not_close(self):
        booking = self.reserved(over=20)
        failed = self.pretend.tried(booking.order)
        cases = {'made': {'status': 'created'}, 'captured': {'status': 'captured', 'captured': True}, 'captured by flag': {'captured': True},
                 'returned': {'amount_refunded': 1}, 'another order': {'order_id': 'order_other'}, 'another amount': {'amount': 1},
                 'another currency': {'currency': 'USD'}}
        for name, changed in cases.items():
            with self.subTest(name):
                self.assertFalse(self.close(booking, [failed | changed]))
        self.assertFalse(self.close(booking, [failed, failed]), 'one named twice')
        self.assertFalse(self.close(booking, [failed | {'id': f'pay_{place}'} for place in range(100)]), 'a full page')
        self.assertFalse(self.close(booking, order='order_other'))
        self.assertFalse(self.close(booking, lease_token=str(uuid4())))
        for wrong in ([failed | {'id': 'pay_' + 'a' * 65}], [failed | {'id': 'x'}]):
            with self.assertRaises(ValueError):
                self.close(booking, wrong)
        self.assertIsNone(self.order(booking)['resolution'])
        self.assertTrue(self.close(booking, [failed]))

    def test_the_answer_must_be_younger_than_the_hold(self):
        booking = self.reserved()
        claimed = self.claimed(booking)
        self.assertFalse(self.close(booking, claimed=claimed), 'the hold still runs')
        self.over(booking, 2)
        self.assertFalse(self.close(booking, claimed=claimed), 'asked while it ran')
        self.assertFalse(self.close(booking), 'asked while the window may still be closing')
        claimed = self.claimed(booking)
        self.over(booking, 6)
        self.db.sql("UPDATE appointment_system.payment_orders SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE booking_id=" +
                    literal(booking.id) + ';')
        self.assertFalse(self.close(booking, claimed=claimed), 'the look took too long')
        self.assertTrue(self.close(booking))

    def test_what_the_website_knows_itself(self):
        for turn, heard in enumerate(('captured notice waiting', 'the page\'s own proof waiting', 'a payment the list leaves out', 'heard meanwhile')):
            with self.subTest(heard):
                booking = self.reserved(over=20, at=f'{10 + turn}:00', phone=f'+9198765030{turn}0', email=f'knows{turn}@example.com')
                claimed = self.claimed(booking)
                if heard == 'captured notice waiting':
                    booking.take()
                    booking.notice()
                elif heard == 'the page\'s own proof waiting':
                    booking.take()
                    self.db.sql('INSERT INTO appointment_system.provider_inbox(provider,account_id,environment,event_id,body_hash,payload) VALUES('
                                "'razorpay','SyntheticMerchant','test','evt_waiting'," + literal('a' * 64) + ',' + literal(
                                    {'event': 'checkout.verified', 'payment_id': booking.payment['id'], 'order_id': booking.order}) + '::jsonb);')
                else:
                    booking.payment = self.pretend.tried(booking.order, 'created')
                    self.worker.observe_payment(claimed['context_id'], booking.id, claimed, PaymentEvidence.model_validate(booking.payment))
                known = [booking.payment | {'status': 'failed', 'captured': False}] if heard == 'heard meanwhile' else []
                self.assertFalse(self.close(booking, known, claimed=claimed))
                self.assertIsNone(self.order(booking)['resolution'])
                if heard == 'heard meanwhile':
                    self.assertTrue(self.close(booking, known), 'the next look, which began after it, knows better')
                self.db.sql('TRUNCATE appointment_system.provider_inbox;')
                if booking.payment['status'] == 'captured':
                    self.recovered(booking)
        # A failed notice waiting says nothing against it.
        booking = self.reserved(over=20, at='18:00', phone='+919876503990', email='fine@example.com')
        booking.payment = self.pretend.tried(booking.order)
        booking.notice('payment.failed')
        self.assertTrue(self.close(booking, [booking.payment]))

    def test_a_booking_that_stands_or_ended_another_way(self):
        paid = self.reserved()
        paid.pay()
        self.over(paid, 20)
        self.assertFalse(self.close(paid))
        self.assertEqual((paid.row()['state'], self.order(paid)['resolution']), ('confirmed', 'confirmed'))
        review = self.reserved(over=20, at='12:00', phone='+919876504110', email='review@example.com')
        review.pay()
        self.assertFalse(self.close(review))
        self.assertEqual(review.row()['state'], 'payment_review')

    def test_only_the_worker_and_only_whole_evidence(self):
        call = "SELECT appointment_system.close_unpaid_order(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'order_a',{}::jsonb);"
        for login in (WEB, 'abs_company', 'abs_maintenance'):
            self.assertIn('permission denied', self.db.sql(call.format("'[]'"), role=login, check=False).stderr)
        for wrong in ("'{}'", 'NULL', "'[1]'", "'[{}]'", literal([{'id': 'pay_a'}])):
            self.assertIn('invalid payment evidence', self.db.sql(call.format(wrong), role='abs_worker', check=False).stderr)
        self.assertIn('checkout ownership mismatch', self.db.sql(call.format("'[]'"), role='abs_worker', check=False).stderr)
        for name in ('entry_close_unpaid_order(uuid,uuid,uuid,text,jsonb)', 'payment_under_way(uuid)'):
            self.assertEqual(self.db.scalar("SELECT bool_or(has_function_privilege(r,'appointment_system." + name + "','EXECUTE')) FROM "
                                            "unnest(ARRAY['abs_worker','abs_company','" + WEB + "']) r;"), 'f')

