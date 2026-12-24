"""Money given back is told once (091), on the joined website (`joined_site.Joined`): she gives it back in the pretend
company's own dashboard, and the website hears of it by three roads: the company's notice, the payment lane's look and the
customer's page asking again. One refund is one email at most, whichever road is first; the exact refund a cancellation asked
for closes the cancellation's item and sends none; every other refund is told. After every test the money is counted
(`Moment.counted`). All invented."""
from collections import Counter
from datetime import timedelta
from itertools import permutations
import time
from uuid import uuid4

from appointment_system.recovery import run_payment_event_once
from tools.checks.sql_target import literal
from .joined_site import FEE, OTHER_FEE, Customer
from .test_sql_joined_races import Moment

MASTER = 'asha@example.test'
FULL = {'refund': 'full', 'amount_paise': FEE}
RETURNED = {'refund': 'full', 'amount_paise': 0}
HELD = 'SELECT 1 FROM appointment_system.payment_orders WHERE booking_id={} FOR UPDATE;'


class Refunds(Moment):
    def paid(self, at='10:00', *, days=3, service='asha-first', **who):
        booking = Customer(self, **who).book(service, None if service == 'meera-first' else 'chat', self.local(days, at))
        self.meetings_made()
        self.payments_read()  # the page's own proof, which is read once more in the background
        self.posted()
        return booking

    def returned(self, booking, amount, status='processed'):
        """She gives this much back, now; the website has not heard of it."""
        refund = self.pretend.give_back(booking.payment, amount)
        refund.update(created_at=int(time.time()), status=status)
        return refund

    def hears(self, booking, refund, road):
        """The website learns of it by one of its roads."""
        if road == 'notice':
            booking.notice('refund.' + {'pending': 'created'}.get(refund['status'], refund['status']), refund=refund)
            self.payments_read()
        elif road == 'lane':
            self.recovered(booking)
        else:
            self.quiet()
            self.assertEqual(booking.tell().status_code, 200)

    def told(self, booking):
        """How many new emails speak of this payment, all of them to the one who looks after the money."""
        letters = [letter for letter in self.posted() if booking.payment['id'] in letter['text']]
        self.assertEqual({letter['to'][0] for letter in letters} - {MASTER, 'meera@example.test'}, set())
        return len(letters)

    def owed(self, booking):
        """The cancellation's own item on the list, or None once it is closed."""
        items = [item for item in self.to_do(booking) if 'cause' in item]
        return items[0] if items else None

    def item(self, booking):
        return self.db.value('SELECT to_jsonb(i) FROM appointment_system.booking_refund_items i WHERE booking_id=' + literal(booking.id) + ';')

    def says(self, booking):
        """What the customer reads of the money when the cancelled booking is opened again."""
        answer = booking.opened().json()
        self.assertEqual((answer['receipt']['appointment_state'], 'cancel' in answer), ('cancelled', False))
        return answer.get('cancelled')

    def cancelled(self, booking, refund='full', amount=FEE):
        offer = booking.opened().json()['cancel']
        self.assertEqual((offer['refund'], offer['amount_paise']), (refund, amount))
        self.assertEqual(booking.cancel(offer).status_code, 200)
        self.posted()
        return booking


class ABookingThatStands(Refunds):
    def test_one_refund_is_one_email_whichever_road_is_first(self):
        for turn, roads in enumerate(permutations(('notice', 'lane', 'page'))):
            with self.subTest(roads=roads):
                booking = self.paid(f'{10 + turn}:00', phone=f'+9198765007{turn}0', email=f'person{turn}@example.com')
                refund = self.returned(booking, FEE)
                self.hears(booking, refund, roads[0])
                self.assertEqual(self.told(booking), 1)
                for road in roads[1:] + roads:
                    self.hears(booking, refund, road)
                self.assertEqual(self.told(booking), 0, 'the same refund, by another road')
                self.assertEqual(booking.row()['state'], 'confirmed')
                self.assertTrue(self.to_do(booking), 'it is on the list: the booking still stands')
                seen = booking.opened().json()
                self.assertEqual((seen['receipt']['refunded_paise'], 'cancelled' in seen), (FEE, False))

    def test_each_refund_is_told(self):
        """Parts of one payment, two of them alike and the last one the rest: each its own email."""
        for turn, road in enumerate(('notice', 'lane', 'page')):
            with self.subTest(road=road):
                booking = self.paid(f'{10 + turn}:00', phone=f'+9198765008{turn}0', email=f'parts{turn}@example.com')
                for amount in (10000, 10000, FEE - 20000):
                    refund = self.returned(booking, amount)
                    self.hears(booking, refund, road)
                    self.assertEqual(self.told(booking), 1, amount)
                    for other in ('lane', 'notice', 'page'):
                        self.hears(booking, refund, other)
                    self.assertEqual(self.told(booking), 0, amount)

    def test_roads_mixed_between_two_refunds(self):
        booking = self.paid()
        first = self.returned(booking, 10000)
        self.hears(booking, first, 'notice')
        second = self.returned(booking, 5000)
        self.hears(booking, second, 'lane')  # its total alone: 15000, of which 10000 is known
        self.assertEqual(self.told(booking), 2)
        self.hears(booking, second, 'notice')
        self.hears(booking, first, 'notice')
        self.assertEqual(self.told(booking), 0)

    def test_two_refunds_seen_in_one_look(self):
        """The notices were late: one look saw both, in one email with their total. Neither is told again."""
        booking = self.paid()
        both = [self.returned(booking, 10000), self.returned(booking, 5000)]
        self.hears(booking, both[0], 'lane')
        self.assertEqual(self.told(booking), 1)
        for refund in both:
            self.hears(booking, refund, 'notice')
        self.assertEqual(self.told(booking), 0)
        # A third one is a new one.
        self.hears(booking, self.returned(booking, 7000), 'notice')
        self.assertEqual(self.told(booking), 1)

    def test_one_that_failed_is_told_beside_a_total(self):
        """A total says that money went back; it never stands for a refund that did not."""
        booking = self.paid()
        first = self.returned(booking, 10000)
        self.hears(booking, first, 'lane')
        self.assertEqual(self.told(booking), 1)
        self.hears(booking, first, 'notice')
        self.assertEqual(self.told(booking), 0)
        second = self.returned(booking, 5000, 'failed')
        booking.payment['amount_refunded'] = 10000
        self.hears(booking, second, 'notice')
        self.assertEqual(self.told(booking), 1)
        for road in ('notice', 'lane', 'page'):
            self.hears(booking, second, road)
        self.assertEqual(self.told(booking), 0)

    def test_one_that_takes_its_time(self):
        """Razorpay first says `pending`: nothing to tell yet, though it is on the list. Then it says how it ended, once."""
        for turn, end in enumerate(('processed', 'failed')):
            with self.subTest(end=end):
                booking = self.paid(f'{10 + turn}:00', phone=f'+9198765009{turn}0', email=f'slow{turn}@example.com')
                refund = self.returned(booking, FEE, 'pending')
                self.hears(booking, refund, 'notice')
                self.assertEqual(self.told(booking), 0)
                self.assertIn('financial_refund_pending', [item.get('reason') for item in self.to_do(booking)])
                refund['status'] = end
                self.hears(booking, refund, 'notice')
                self.assertEqual(self.told(booking), 1)
                self.assertIn('financial_refund_' + end, [item.get('reason') for item in self.to_do(booking)])
                for road in ('lane', 'page', 'notice'):
                    self.hears(booking, refund, road)
                self.assertEqual(self.told(booking), 0)

    def test_the_booking_moves_between_two_looks(self):
        """An email's identity holds the booking's revision; a moved booking sent the same review again."""
        booking = self.paid()
        refund = self.returned(booking, 10000)
        self.hears(booking, refund, 'notice')
        self.assertEqual(self.told(booking), 1)
        self.assertEqual(self.master_moves(booking, self.local(5))().status_code, 200)
        self.assertEqual(booking.row()['revision'], 2)
        self.posted()
        for road in ('lane', 'page', 'notice'):
            self.hears(booking, refund, road)
        self.assertEqual(self.told(booking), 0)

    def test_told_by_an_older_release(self):
        """What an earlier release sent, in its own two keys: the first look after the update tells nothing again."""
        for turn, key in enumerate(('{payment}:refund_observed', 'financial:{refund}:processed:financial_refund_processed')):
            with self.subTest(key=key):
                booking = self.paid(f'{10 + turn}:00', phone=f'+9198765010{turn}0', email=f'old{turn}@example.com')
                refund = self.returned(booking, 10000)
                self.hears(booking, refund, 'lane' if turn == 0 else 'notice')
                self.assertEqual(self.told(booking), 1)
                self.db.sql('SET session_replication_role=replica;UPDATE appointment_system.delivery_jobs SET event_key=' +
                            literal(key.format(payment=booking.payment['id'], refund=refund['id'])) +
                            " WHERE kind='payment_review' AND booking_id=" + literal(booking.id) + ';')
                for road in ('notice', 'lane', 'page'):
                    self.hears(booking, refund, road)
                self.assertEqual(self.told(booking), 0)
                self.hears(booking, self.returned(booking, 5000), 'notice')
                self.assertEqual(self.told(booking), 1, 'the next refund is a new one')


class TheOneTheCancellationAskedFor(Refunds):
    def test_exactly_that_refund_closes_the_item_and_sends_nothing(self):
        for turn, roads in enumerate(permutations(('notice', 'lane', 'page'))):
            with self.subTest(roads=roads):
                booking = self.cancelled(self.paid(f'{10 + turn}:00', phone=f'+9198765011{turn}0', email=f'back{turn}@example.com'))
                self.assertEqual((self.owed(booking)['refund_paise'], self.says(booking)), (FEE, FULL))
                refund = self.returned(booking, FEE)
                for road in roads + roads:
                    self.hears(booking, refund, road)
                    self.assertEqual(self.to_do(booking), [], road)
                self.assertEqual(self.told(booking), 0)
                item = self.item(booking)
                self.assertEqual((item['outcome'], item['closed_by']),
                                 ('refund_made', 'razorpay:' + (refund['id'] if roads[0] == 'notice' else booking.payment['id'])))
                self.assertEqual(self.says(booking), RETURNED)

    def test_the_rest_after_a_part_given_back_before(self):
        """10000 went back while the booking stood (told); the cancellation then owes the rest, and gets exactly that."""
        booking = self.paid()
        self.hears(booking, self.returned(booking, 10000), 'notice')
        self.assertEqual(self.told(booking), 1)
        self.cancelled(booking, amount=FEE - 10000)
        self.assertEqual(self.says(booking), {'refund': 'full', 'amount_paise': FEE - 10000})
        self.hears(booking, self.returned(booking, FEE - 10000), 'notice')
        self.assertEqual((self.told(booking), self.owed(booking), self.says(booking)), (0, None, RETURNED))

    def test_a_part_of_it_is_told_and_the_item_stays(self):
        booking = self.cancelled(self.paid())
        for amount, rest in ((20000, FEE - 20000), (FEE - 20000, 0)):
            self.hears(booking, self.returned(booking, amount), 'notice')
            self.hears(booking, None, 'lane')
            self.assertEqual(self.told(booking), 1, amount)
            item = self.owed(booking)
            self.assertEqual((item['refund_paise'], item['refund_seen_paise']), (FEE, FEE - rest))
            self.assertEqual(self.says(booking), {'refund': 'full', 'amount_paise': rest})
        self.room('payments.done', {'operation_id': str(uuid4()), 'kind': 'refund_owed', 'reference': item['reference'], 'outcome': 'refund_made'})
        self.assertIsNone(self.owed(booking))

    def test_a_refund_nobody_was_owed(self):
        """The rule gives nothing back, or leaves it to a person: money given back all the same is told, and the item waits."""
        late = self.paid()
        self.slide(late, (self.now() + timedelta(hours=5)).isoformat())  # too near for the rule's full refund
        self.cancelled(late, 'none', 0)
        talk = self.paid(days=4, service='meera-first', phone='+919876501201', email='talk@example.com')
        self.cancelled(talk, 'talk', 0)
        for booking, fee, words in ((late, FEE, 'none'), (talk, OTHER_FEE, 'talk')):
            with self.subTest(words=words):
                self.assertEqual(self.says(booking), {'refund': words, 'amount_paise': 0})
                self.hears(booking, self.returned(booking, 10000), 'notice')
                self.assertEqual((self.told(booking), self.owed(booking)['refund_seen_paise'], self.says(booking)), (1, 10000, None))
                self.hears(booking, self.returned(booking, fee - 10000), 'lane')
                self.assertEqual((self.told(booking), self.owed(booking)['refund_seen_paise'], self.says(booking)), (1, fee, RETURNED))

    def test_the_master_closed_it_first(self):
        for turn, (outcome, emails, words) in enumerate((('refund_made', 0, FULL), ('no_refund', 1, {'refund': 'talk', 'amount_paise': 0}))):
            with self.subTest(outcome=outcome):
                booking = self.cancelled(self.paid(f'{10 + turn}:00', phone=f'+9198765013{turn}0', email=f'hand{turn}@example.com'))
                self.room('payments.done', {'operation_id': str(uuid4()), 'kind': 'refund_owed', 'reference': booking.request, 'outcome': outcome})
                self.assertEqual(self.says(booking), words)
                before = self.item(booking)
                refund = self.returned(booking, FEE)
                for road in ('notice', 'lane', 'page'):
                    self.hears(booking, refund, road)
                # What the master wrote stays; where it said "no refund" and the money went back after all, somebody looks.
                self.assertEqual((self.told(booking), self.item(booking), self.says(booking)), (emails, before, RETURNED))

    def test_it_takes_its_time_or_fails(self):
        for turn, (first, end) in enumerate((('notice', 'processed'), ('lane', 'processed'), ('notice', 'failed'), ('lane', 'failed'))):
            with self.subTest(first=first, end=end):
                booking = self.cancelled(self.paid(f'{10 + turn}:00', phone=f'+9198765014{turn}0', email=f'wait{turn}@example.com'))
                refund = self.returned(booking, FEE, 'pending')
                self.hears(booking, refund, first)
                self.hears(booking, refund, 'notice')
                self.assertEqual(self.told(booking), 0)
                refund['status'] = end
                self.hears(booking, refund, 'notice')
                if end == 'processed':
                    self.assertEqual((self.told(booking), self.to_do(booking)), (0, []))
                    continue
                # The money did not go back after all: it is owed again, and told, also while the payment's total counts it.
                for road in ('lane', 'page', 'notice'):
                    self.hears(booking, refund, road)
                self.assertEqual(self.told(booking), 1)
                self.assertEqual((self.owed(booking)['refund_paise'], self.says(booking)), (FEE, FULL))
                self.assertIn('financial_refund_failed', [item.get('reason') for item in self.to_do(booking)])
                # She does it again, and it arrives.
                booking.payment.update(amount_refunded=0, refund_status=None, status='captured')
                self.hears(booking, self.returned(booking, FEE), 'notice')
                self.assertEqual((self.told(booking), self.owed(booking), self.says(booking)), (0, None, RETURNED))

    def test_cancelled_after_a_refund_that_failed(self):
        """The payment's total counted it, and it never went back: the cancellation owes the whole payment."""
        booking = self.paid()
        refund = self.returned(booking, FEE, 'pending')
        self.hears(booking, refund, 'notice')
        refund['status'] = 'failed'
        self.hears(booking, refund, 'notice')
        self.assertEqual(self.told(booking), 1)
        self.cancelled(booking)
        self.assertEqual((self.owed(booking)['refund_paise'], self.says(booking)), (FEE, FULL))

    def test_cancelled_while_all_of_it_was_on_its_way_and_it_failed(self):
        """The cancellation owed nothing more. When the money does not arrive, the page never says that it did."""
        booking = self.paid()
        refund = self.returned(booking, FEE, 'pending')
        self.hears(booking, refund, 'notice')
        self.cancelled(booking, amount=0)
        self.assertEqual(self.says(booking), RETURNED)
        refund['status'] = 'failed'
        booking.payment.update(status='captured', amount_refunded=0)
        self.hears(booking, refund, 'notice')
        self.assertEqual(self.told(booking), 1)
        self.assertEqual(self.says(booking), {'refund': 'talk', 'amount_paise': 0})
        self.assertIn('financial_refund_failed', [item.get('reason') for item in self.to_do(booking)])
        # She does it again, and it arrives.
        self.hears(booking, self.returned(booking, FEE), 'notice')
        self.assertEqual((self.told(booking), self.says(booking)), (1, RETURNED))

    def test_cancelled_after_the_money_went_back(self):
        """Given back first (told: the booking stood), cancelled afterwards: nothing is owed and nothing more is told."""
        booking = self.paid()
        refund = self.returned(booking, FEE)
        self.hears(booking, refund, 'notice')
        self.assertEqual(self.told(booking), 1)
        self.cancelled(booking, amount=0)
        self.assertEqual((self.owed(booking), self.says(booking)), (None, RETURNED))
        for road in ('lane', 'page', 'notice'):
            self.hears(booking, refund, road)
        self.assertEqual(self.told(booking), 0)


class TheSameMoment(Refunds):
    def reads(self):
        """The worker reads one notice, asks the company and writes what it says."""
        return run_payment_event_once(self.worker, self.accounts, source='inbox')

    def test_two_roads_at_once(self):
        """The customer's page and the worker bring the same refund in the same moment, in both orders: one email while the
        booking stands, none and a closed item for what a cancellation asked for."""
        turn = 0
        for cancelled in (False, True):
            for first in ('page', 'worker'):
                with self.subTest(cancelled=cancelled, first=first):
                    booking = self.paid(f'{10 + turn}:00', phone=f'+9198765015{turn}0', email=f'both{turn}@example.com')
                    turn += 1
                    if cancelled:
                        self.cancelled(booking)
                    refund = self.returned(booking, FEE)
                    booking.notice('refund.processed', refund=refund)
                    self.quiet()
                    calls = {'page': booking.tell, 'worker': self.reads}
                    order = [first] + [name for name in calls if name != first]
                    self.in_order(HELD.format(literal(booking.id)), *(calls[name] for name in order))
                    self.payments_read()
                    self.assertEqual(self.told(booking), 0 if cancelled else 1)
                    self.assertEqual((self.to_do(booking) == []), cancelled)
                    self.hears(booking, refund, 'lane')
                    self.assertEqual(self.told(booking), 0)

    def test_the_cancel_and_the_refund(self):
        """She gives the money back in the moment the customer cancels. The refund first: nothing is owed any more, so the
        page's "full" is refused with what is true now. The cancel first: the refund is what it asked for."""
        for turn, first in enumerate(('refund', 'cancel')):
            with self.subTest(first=first):
                booking = self.paid(f'{10 + turn}:00', phone=f'+9198765016{turn}0', email=f'same{turn}@example.com')
                cancel = self.cancels(booking)
                refund = self.returned(booking, FEE)
                booking.notice('refund.processed', refund=refund)
                self.quiet()
                calls = {'cancel': cancel, 'refund': self.reads}
                order = [first] + [name for name in calls if name != first]
                answers = dict(zip(order, self.in_order('SELECT 1 FROM appointment_system.intake_settings FOR UPDATE;' + HELD.format(literal(booking.id)),
                                                        *(calls[name] for name in order))))
                answer = answers['cancel']
                self.payments_read()
                if answer.status_code == 409:
                    self.assertEqual((answer.json()['code'], answer.json()['cancel']['amount_paise']), ('cancel_changed', 0))
                    self.assertEqual((self.told(booking), booking.row()['state']), (1, 'confirmed'))
                    self.assertEqual(booking.cancel(answer.json()['cancel']).status_code, 200)
                else:
                    self.assertEqual((answer.status_code, answer.json()['amount_paise']), (200, FEE))
                    self.assertEqual(self.told(booking), 0)
                self.assertEqual((self.owed(booking), self.says(booking)), (None, RETURNED))


class TheTeamSMessage(Refunds):
    def test_a_message_names_the_payment_whatever_the_key_says_after_it(self):
        for key in ('pay_A1:refund_observed:rfnd_B2', 'pay_A1:refund_observed:15000', 'pay_A1:refund_observed'):
            with self.subTest(key=key):
                self.assertEqual(self.db.value('SELECT appointment_system.message_review(' + literal(key) + ');'),
                                 {'payment_id': 'pay_A1', 'reason': 'refund_observed'})
        for key in ('pay_A1:refund_observed:', 'pay_A1:refund_observed:a:b', 'pay_A1:refund_observed:a b'):
            with self.subTest(key=key):
                self.assertIsNone(self.db.value("SELECT coalesce(appointment_system.message_review(" + literal(key) + "),'null');"))

    def test_the_messages_queued_are_as_many_as_the_emails(self):
        booking = self.paid()
        refund = self.returned(booking, FEE)
        for road in ('notice', 'lane', 'page'):
            self.hears(booking, refund, road)
        self.assertEqual(self.told(booking), 1)
        rows = Counter(self.db.value("SELECT coalesce(jsonb_agg(channel),'[]') FROM appointment_system.message_jobs WHERE kind='paymentReview' AND "
                                     'booking_id=' + literal(booking.id) + ';'))
        self.assertLessEqual(set(rows.values()), {1}, 'one in each channel at most')
