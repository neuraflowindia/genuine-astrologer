"""The cancellation rule `refund_then_move` and what every cancel and move does under it, on a real database (RD-204;
088, 085), all invented.

1. `cancellation_verdict`, row by row: the customer has a full refund until `hours` before the start; a move the customer
   asks for in time costs nothing, a later one uses the one free late move and ends the refund for good (and the verdict
   says when that move was made); a move somebody
   else asked for never costs the customer anything. Every row of the rule is judged at its exact limit and one
   millisecond past it, for 12, 24 and 48 hours.
2. The staff's cancel and move under it, through the logins the plug uses: what is stored, what the master is told, and
   that a client's key is told nothing new (RD-49).
3. The website's own row `booking_cancelled`: on, off and absent; the provider's copy never changes.
4. Every other booking (an older rule, a 1.x one, a direct or an unpaid one) is answered exactly as before.
5. `booking_cancel_offer`: what a customer who may cancel is told, for each rule.
6. `booking_money_held`: what was given back counts once, whichever of Razorpay's two sources has said it.
"""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
from threading import Thread
from uuid import uuid4

from appointment_system.settings import BusinessSettings
from tools.checks.sql_target import literal
from .test_sql_booker_erasure import erased
from .test_sql_days_off import ROLES, document, local, minutes_from_now
from .test_sql_frozen_rules import ASKED, VERSION_1, VERSION_2, FrozenRulesFixture, converted

RULE = 'refund_then_move'
PAID = 60000
FIRST = datetime(2031, 5, 10, 6, 0, tzinfo=timezone.utc)
A_MOMENT = 0.001 / 3600  # one millisecond, in hours
LATE = -24 + A_MOMENT  # a move one millisecond too late for a full refund
# What a cancel answers a client's key, and answered everyone before this release.
CANCEL_ANSWER = {'code', 'revision', 'policy_guidance', 'did_not_take_place'}
OLDER = ({'rule': 'free_until', 'hours': 24}, {'rule': 'one_change', 'hours': 12}, {'rule': 'talk'})


def at(hours):
    """An instant `hours` after the first start, as text."""
    return (FIRST + timedelta(hours=hours)).isoformat()


def row(verdict, refund, full_until, free_move, ended=None):
    """The expected verdict; `ended`: when the move was made that ended the refund, which is said only then."""
    return {'verdict': verdict, 'refund_paise': refund, 'free_move': free_move,
            'full_until': None if full_until is None else FIRST + timedelta(hours=full_until)} | (
                {} if ended is None else {'ended_at': FIRST + timedelta(hours=ended)})


def read(answer):
    """A verdict with its instants as instants, to compare with `row`."""
    return answer and answer | {name: answer[name] and datetime.fromisoformat(answer[name]) for name in ('full_until', 'ended_at') if name in answer}


# (what happened, hours of the rule, the moves (who asked, when, the new start), the questions (who asks to cancel, when,
# the expected row)). Every time is in hours from the first start; the current start is the last move's.
WALKS = (
    ('nothing moved', 24, (), (
        ('visitor', -100, row('refund', PAID, -24, True)),
        ('visitor', -24, row('refund', PAID, -24, True)),
        ('visitor', -24 + A_MOMENT, row('move_or_nothing', 0, -24, True)),
        ('visitor', -A_MOMENT, row('move_or_nothing', 0, -24, True)),
        ('visitor', 0, row('no_refund', 0, -24, False)),
        ('visitor', 5, row('no_refund', 0, -24, False)),
        ('provider', -100, row('new_time_or_refund', PAID, -24, True)),
        ('client', -1, row('new_time_or_refund', PAID, -24, True)),
        ('support', -A_MOMENT, row('new_time_or_refund', PAID, -24, True)),
        ('provider', 0, row('refund', PAID, -24, False)),
        ('client', 1, row('refund', PAID, -24, False)),
        ('support', 700, row('refund', PAID, -24, False)),
        (None, -100, row('ask_who', None, -24, True)),
        (None, -A_MOMENT, row('ask_who', None, -24, True)),
        (None, 0, row('customer_or_astrologer_absent', None, -24, False)))),
    ('twelve hours', 12, (), (
        ('visitor', -12, row('refund', PAID, -12, True)),
        ('visitor', -12 + A_MOMENT, row('move_or_nothing', 0, -12, True)))),
    ('forty-eight hours', 48, (), (
        ('visitor', -48, row('refund', PAID, -48, True)),
        ('visitor', -48 + A_MOMENT, row('move_or_nothing', 0, -48, True)))),
    ('the customer moved in time: nothing is used up', 24, (('visitor', -24, 72),), (
        ('visitor', 48, row('refund', PAID, 48, True)),
        ('visitor', 48 + A_MOMENT, row('move_or_nothing', 0, 48, True)))),
    ('the customer moved in time twice', 24, (('visitor', -30, 72), ('visitor', 40, 200)), (
        ('visitor', 176, row('refund', PAID, 176, True)),)),
    ('the customer moved late: no refund for good, whatever the new time', 24, (('visitor', LATE, 120),), (
        ('visitor', -20, row('no_refund', 0, None, False, LATE)),
        ('visitor', 119, row('no_refund', 0, None, False, LATE)),
        ('visitor', 121, row('no_refund', 0, None, False, LATE)),
        ('provider', 100, row('new_time_or_refund', PAID, None, False, LATE)),
        ('provider', 121, row('refund', PAID, None, False, LATE)),
        (None, 100, row('ask_who', None, None, False, LATE)))),
    ('late twice: the first late move is the one that ended it', 24, (('visitor', -1, 120), ('visitor', 119, 300)), (
        ('visitor', 120, row('no_refund', 0, None, False, -1)),)),
    ('late once, then in time: still none', 24, (('visitor', -1, 120), ('visitor', 10, 300)), (
        ('visitor', 11, row('no_refund', 0, None, False, -1)),)),
    ('the provider moved it early: the ordinary limit of the new start', 24, (('provider', -100, 72),), (
        ('visitor', 48, row('refund', PAID, 48, True)),
        ('visitor', 48 + A_MOMENT, row('move_or_nothing', 0, 48, True)))),
    ('the provider moved it at the last moment: a day from then to take the money', 24, (('provider', -2, 30),), (
        ('visitor', 6, row('refund', PAID, 22, True)),
        ('visitor', 22, row('refund', PAID, 22, True)),
        ('visitor', 22 + A_MOMENT, row('move_or_nothing', 0, 22, True)))),
    ('the provider moved it to very soon: the refund lasts until it starts', 24, (('provider', -2, 4),), (
        ('visitor', 4 - A_MOMENT, row('refund', PAID, 4, True)),
        ('visitor', 4, row('no_refund', 0, 4, False)))),
    ('nobody said who asked: it counts as the provider\'s', 24, ((None, -2, 30),), (
        ('visitor', 22, row('refund', PAID, 22, True)),
        ('visitor', 22 + A_MOMENT, row('move_or_nothing', 0, 22, True)))),
    ('the website and its support count as the provider', 24, (('client', -2, 30), ('support', -1, 40)), (
        ('visitor', 23, row('refund', PAID, 23, True)),
        ('visitor', 23 + A_MOMENT, row('move_or_nothing', 0, 23, True)))),
    ('the customer moves on within the day the provider\'s move gave: nothing is used up', 24,
     (('provider', -2, 30), ('visitor', 22, 100)), (
        ('visitor', 76, row('refund', PAID, 76, True)),
        ('visitor', 76 + A_MOMENT, row('move_or_nothing', 0, 76, True)))),
    ('the customer moves on after it: the late move is used', 24, (('provider', -2, 30), ('visitor', 22 + A_MOMENT, 100)), (
        ('visitor', 30, row('no_refund', 0, None, False, 22 + A_MOMENT)),)),
    ('late, then the provider moves it: the money is open again for a day, the free move is not', 24,
     (('visitor', -3, 48), ('provider', 40, 100)), (
        ('visitor', 64, row('refund', PAID, 64, False, -3)),
        ('visitor', 64 + A_MOMENT, row('no_refund', 0, 64, False, -3)),
        ('visitor', 100, row('no_refund', 0, 64, False, -3)))),
    ('late, the provider\'s move, then the customer\'s in its day: the refund stays ended', 24,
     (('visitor', -3, 48), ('provider', 40, 100), ('visitor', 50, 200)), (
        ('visitor', 51, row('no_refund', 0, None, False, -3)),)),
    ('the provider twice: only the last day counts', 24, (('provider', -30, 100), ('provider', 90, 110)), (
        ('visitor', 110 - A_MOMENT, row('refund', PAID, 110, True)),)),
    ('the provider twice, the second time to an earlier one: never a day longer than until it starts', 24,
     (('provider', -10, 20), ('provider', -9, 5)), (
        ('visitor', 5 - A_MOMENT, row('refund', PAID, 5, True)),
        ('visitor', 5, row('no_refund', 0, 5, False)))),
)


class RuleFixture(FrozenRulesFixture):  # its `mode` writes the hours of `WEEK`: 10:00, 10:30, 11:00 and 11:15, every day
    """Asha's and Meera's website; `site(**members)` saves the new settings, `ruled` books under a cancellation rule."""

    def site(self, *, grid=None, mode='staff_discretion', **members):
        """The website's current document with these members; `grid` its message rows."""
        value = deepcopy(document(mode)) | members
        value['messages']['grid'].update(grid or {})
        policy = self.policy(BusinessSettings.parse(value).document)
        self.db.sql('UPDATE appointment_system.intake_settings SET policy_version=' + literal(policy) + ' WHERE singleton;')

    def change(self, booking, **columns):
        """Columns of a booking written as they stand in the test, past the guards that keep a real one."""
        self.db.sql('SET session_replication_role=replica;UPDATE appointment_system.bookings SET ' + ','.join(
            name + '=' + value for name, value in columns.items()) + ' WHERE id=' + literal(booking['booking']) + ';')

    def promise(self, booking, cancellation):
        """The rule this booking was made under, as the checkout froze it."""
        self.change(booking, service_snapshot='service_snapshot||' + literal(
            {'promise': {'cancellation': cancellation}}) + '::jsonb')
        return booking

    def ruled(self, starts, cancellation=None, *, provider='asha', payment='online', paid=True, **options):
        booking = self.book(provider, starts, payment=payment, paid=paid, **options)
        return self.promise(booking, cancellation or {'rule': RULE, 'hours': 24})

    def refund_seen(self, booking, paise):
        """Razorpay has said this much of the payment was given back."""
        self.db.sql('INSERT INTO appointment_system.payment_observations(id,booking_id,merchant_id,mode,payment_id,provider_order_id,'
                    'evidence_hash,status,amount_paise,currency,refunded_paise,captured) SELECT gen_random_uuid(),booking_id,'
                    'merchant_id,mode,payment_id,provider_order_id,' + literal(uuid4().hex * 2) + ",CASE WHEN amount_paise=" +
                    str(paise) + " THEN 'refunded' ELSE status END,amount_paise,currency," + str(paise) + ',true FROM '
                    'appointment_system.payment_observations WHERE booking_id=' + literal(booking['booking']) +
                    " AND refunded_paise=0;")

    def refund_told(self, booking, paise, *, status='processed', verified=True, payment=None, kind='refund'):
        """Razorpay's own row of one refund (or a dispute), as `entry_observe_financial_resource` leaves it."""
        self.addCleanup(self.db.sql, 'DELETE FROM appointment_system.financial_resource_states WHERE booking_id=' + literal(booking['booking']) + ';')
        self.db.sql("SET session_replication_role=replica;INSERT INTO appointment_system.financial_resource_states(merchant_id,mode,"
                    'resource_id,booking_id,payment_id,order_id,kind,status,amount_paise,currency,fact,verified,latest_fact_id) SELECT '
                    'merchant_id,mode,' + literal('rfnd_' + uuid4().hex[:14]) + ',booking_id,' +
                    ('payment_id' if payment is None else literal(payment)) + ",'order_synthetic'," + ','.join(
                        literal(value) for value in (kind, status)) + ',' + str(paise) + ",'INR','{}'," + str(verified).lower() +
                    ',gen_random_uuid() FROM appointment_system.accepted_payments WHERE booking_id=' + literal(booking['booking']) + ';')

    def held(self, booking):
        return self.db.value('SELECT to_jsonb(appointment_system.booking_money_held(' + literal(booking['booking']) + '));')

    def book_online_1x(self, starts):
        """A paid booking a version 1 website made: its one person is `default` on the converted website."""
        policy = self.policy(converted('staff_discretion'))
        self.db.sql('UPDATE appointment_system.intake_settings SET policy_version=' + literal(policy) + ' WHERE singleton;')
        booking = self.book_1x('default', starts, VERSION_1)
        paid = self.book('asha', starts, payment='online', paid=True)
        # The same payment, on the older booking.
        self.db.sql('SET session_replication_role=replica;' + ''.join(
            'UPDATE appointment_system.' + table + ' SET booking_id=' + literal(booking['booking']) + ' WHERE booking_id=' +
            literal(paid['booking']) + ';' for table in ('accepted_payments', 'payment_observations')))
        self.forget(paid['booking'])
        return booking

    def judge(self, booking, asked_by, instant='clock_timestamp()'):
        return read(self.db.value('SELECT appointment_system.cancellation_verdict(b,' + literal(asked_by) + '::text,' + instant +
                                  ') FROM appointment_system.bookings b WHERE id=' + literal(booking['booking']) + ';'))

    def offer(self, booking, instant='clock_timestamp()'):
        return self.db.value('SELECT appointment_system.booking_cancel_offer(b,' + instant +
                             ') FROM appointment_system.bookings b WHERE id=' + literal(booking['booking']) + ';')

    def moved(self, role, booking, starts, asked_by=None, *, revision=1, operation=None):
        """The move with its ninth argument, as the plug sends who asked."""
        return self.call(role, 'studio_appointment_reschedule', operation or str(uuid4()), booking['claim'], revision,
                         'Moved from the room', starts, asked_by)

    def customer_messages(self, booking, kind='cancelled'):
        """Why each of the customer's messages about this event was not sent (nothing is connected here): `cell_off` when
        the row that decides it says no, `not_connected` when it says yes."""
        rows = self.db.value("SELECT coalesce(jsonb_object_agg(channel,not_sent_reason),'{}'::jsonb) FROM "
                             'appointment_system.message_jobs WHERE booking_id=' + literal(booking['booking']) + ' AND kind=' +
                             literal(kind) + ';')
        return rows

    def cancel_emails(self, booking):
        return sorted(role for kind, role, _ in self.jobs(booking) if kind == 'booking_cancelled' and role != 'calendar')


class TheVerdict(RuleFixture):
    def walked(self, booking, hours, moves, questions):
        """The verdicts of one walk, on a booking row and moves that exist only inside the read's own transaction."""
        start, statements = 0, []
        for number, (asked_by, when, new_start) in enumerate(moves, 1):
            statements.append(
                'INSERT INTO appointment_system.staff_appointment_actions(operation_id,claim_id,booking_id,action,actor,reason,'
                'previous_revision,revision,starts_at,notice_seconds,policy_guidance,created_at,new_starts_at,new_ends_at,'
                'late_exception,change_policy_mode,asked_by) VALUES(gen_random_uuid(),' + ','.join(literal(value) for value in (
                    booking['claim'], booking['booking'], 'reschedule', 'Synthetic', 'Synthetic move')) + ',' + str(number) + ',' +
                str(number + 1) + ',' + literal(at(start)) + ",0,'staff_decision'," + ','.join(literal(value) for value in (
                    at(when), at(new_start), at(new_start + 0.75))) + ",false,'staff_discretion'," + literal(asked_by) + ');')
            start = new_start
        changed = {'starts_at': at(start), 'ends_at': at(start + 0.75), 'original_starts_at': at(0),
                   'service_snapshot': {'promise': {'cancellation': {'rule': RULE, 'hours': hours}}}}
        asked = ','.join('(' + str(place) + ',' + literal(who) + '::text,' + literal(at(when)) + '::timestamptz)'
                         for place, (who, when, _) in enumerate(questions))
        result = self.db.sql(
            'BEGIN;' + ''.join(statements) + 'SELECT jsonb_agg(appointment_system.cancellation_verdict(jsonb_populate_record(b,' +
            literal(changed) + '::jsonb),q.who,q.instant) ORDER BY q.place) FROM appointment_system.bookings b,(VALUES ' + asked +
            ') q(place,who,instant) WHERE b.id=' + literal(booking['booking']) + ';ROLLBACK;')
        return [read(item) for item in json.loads(next(line for line in result.stdout.splitlines() if line.startswith('[')))]

    def test_every_row_of_the_rule_at_its_exact_limit(self):
        booking = self.book('asha', local(3, '10:00'), payment='online', paid=True)
        for name, hours, moves, questions in WALKS:
            for (who, when, expected), found in zip(questions, self.walked(booking, hours, moves, questions), strict=True):
                with self.subTest(name=name, who=who, when=when):
                    self.assertEqual(found, expected)

    def test_what_is_owed_is_what_the_website_still_holds(self):
        starts = local(9, '10:00')
        for paise, held in ((25000, 35000), (60000, 0)):
            with self.subTest(refunded=paise):
                booking = self.ruled(starts)
                self.refund_seen(booking, paise)
                for asked_by, verdict in (('visitor', 'refund'), ('provider', 'new_time_or_refund')):
                    self.assertEqual((self.judge(booking, asked_by)['verdict'], self.judge(booking, asked_by)['refund_paise']),
                                     (verdict, held))
                self.forget(booking['booking'])

    def test_what_was_given_back_counts_once_whichever_source_says_it(self):
        """A processed refund can be known from its own notice while the payment's summary still says nothing was refunded, or
        the other way round. Both name the same money, so the larger of the two counts, never their sum and never less."""
        rows = (
            ('its own row only, checked with Razorpay', (), ((25000, {}),), 35000),
            ('its own row only, from the signed notice alone', (), ((25000, {'verified': False}),), 35000),
            ('two refunds with a row each', (), ((25000, {}), (10000, {})), 25000),
            ('the summary only', (25000,), (), 35000),
            ('both, the same refund', (25000,), ((25000, {}),), 35000),
            ('both, the summary still behind', (25000,), ((25000, {}), (10000, {})), 25000),
            ('both, one row not told yet', (35000,), ((25000, {}),), 25000),
            ('only asked for', (), ((25000, {'status': 'pending'}),), PAID),
            ('failed', (), ((25000, {'status': 'failed'}),), PAID),
            ('failed, and the summary counted it', (25000,), ((25000, {'status': 'failed'}),), PAID),
            ('failed, given back again after it', (35000,), ((25000, {'status': 'failed'}), (10000, {})), 50000),
            ("another payment's", (), ((25000, {'payment': 'pay_another'}),), PAID),
            ('a dispute is no refund', (), ((25000, {'kind': 'dispute'}),), PAID),
            ('all of it', (), ((PAID, {}),), 0),
            ('never below nothing', (PAID,), ((PAID, {}), (100, {})), 0))
        for name, summary, own, left in rows:
            with self.subTest(name):
                booking = self.ruled(local(9, '10:00'))
                for paise in summary:
                    self.refund_seen(booking, paise)
                for paise, options in own:
                    self.refund_told(booking, paise, **options)
                self.assertEqual(self.held(booking), left)
                self.assertEqual(self.judge(booking, 'provider')['refund_paise'], left)
                self.db.sql('DELETE FROM appointment_system.financial_resource_states;')
                self.forget(booking['booking'])

    def test_no_other_booking_has_a_verdict(self):
        rule = {'rule': RULE, 'hours': 24}
        for name, booking in (
                ('direct', self.ruled(local(3, '10:00'), rule, payment='direct', paid=False)),
                ('unpaid', self.ruled(local(3, '11:00'), rule, paid=False)),
                ('held', self.ruled(local(4, '10:00'), rule, paid=False, state='held')),
                ('no rule', self.book('asha', local(4, '11:00'), payment='online', paid=True)),
                *((rule['rule'], self.ruled(local(5 + place, '10:00'), rule)) for place, rule in enumerate(OLDER)),
                ('1.x clinic', self.book_1x('asha', local(8, '11:00'), VERSION_2)),
                ('1.x', self.book_online_1x(local(8, '10:00')))):
            for asked_by in (None, *ASKED):
                with self.subTest(booking=name, asked_by=asked_by):
                    self.assertIsNone(self.judge(booking, asked_by))

    def test_nobody_reaches_the_rule_by_itself(self):
        reach = self.db.value(
            "SELECT jsonb_object_agg(p.proname,(SELECT coalesce(jsonb_agg(r.rolname ORDER BY r.rolname),'[]'::jsonb) FROM pg_roles r "
            "WHERE r.rolname<>'appointment_system_owner' AND NOT r.rolsuper AND has_function_privilege(r.oid,p.oid,'EXECUTE'))) "
            "FROM pg_proc p WHERE p.pronamespace='appointment_system'::regnamespace AND p.proname IN ('booking_money_held',"
            "'cancellation_verdict','booking_change_mode','cancelled_email_goes','cancel_confirmed_booking','staff_cancel_answer',"
            "'booking_cancel_offer','booking_cancelled_money','lock_my_booking_context','entry_studio_appointment_reschedule');")
        self.assertEqual(len(reach), 10)
        self.assertEqual({name: who for name, who in reach.items() if who}, {})


class TheStaffsCancel(RuleFixture):
    """The cancel from the room and from a client's own screens, for a booking under `refund_then_move`."""

    # who asked, when, what a cancel means for the master, what is saved (the choice is made by cancelling).
    MEANS = (('visitor', 'early', 'refund', PAID), ('visitor', 'late', 'no_refund', 0), ('visitor', 'over', 'no_refund', 0),
             ('provider', 'early', 'refund', PAID), ('client', 'late', 'refund', PAID), ('support', 'over', 'refund', PAID),
             (None, 'late', 'ask_who', None), (None, 'over', 'customer_or_astrologer_absent', None))
    WHEN = {'early': lambda: local(5, '10:00'), 'late': lambda: minutes_from_now(300), 'over': lambda: minutes_from_now(-90)}

    def test_the_master_s_cancel_saves_and_says_what_it_meant(self):
        for asked_by, when, verdict, refund in self.MEANS:
            with self.subTest(asked_by=asked_by, when=when):
                booking = self.ruled(self.WHEN[when]())
                operation = str(uuid4())
                answers = [self.cancel_asked('master', booking, asked_by, operation=operation) for _ in range(2)]
                expected = {'code': 'cancelled', 'revision': 2, 'policy_guidance': 'staff_decision',
                            'did_not_take_place': when == 'over', 'verdict': verdict, 'email': when != 'over'}
                self.assertEqual(answers, [expected | ({} if refund is None else {'refund_paise': refund})] * 2)
                action = self.last_action(booking)
                self.assertEqual((action['asked_by'], action['change_policy_mode'], action['cancel_facts']),
                                 (asked_by, 'staff_discretion', {'verdict': verdict, 'refund_paise': refund, 'email': when != 'over'}))
                # A person still decides: the refund item opens whatever the verdict (RD-59), with what the cancel meant.
                self.assertEqual((self.refund_item(booking)['amount_paise'], self.refund_item(booking)['cause']),
                                 (PAID, 'did_not_take_place' if when == 'over' else 'cancelled'))
                item = next(item for item in self.db.value('SELECT appointment_system.plug_money_to_do();')['refunds']
                            if item['reference'] == booking['request'])
                self.assertEqual((item['verdict'], item['refund_paise'], item['refund_seen_paise']), (verdict, refund, 0))
                detail = self.detail('master', booking)
                self.assertEqual({name: detail['cancellation'].get(name) for name in ('verdict', 'refund_paise', 'asked_by')},
                                 {'verdict': verdict, 'refund_paise': refund, 'asked_by': asked_by})
                self.assertNotIn('cancelled_online', detail)
                self.assertNotIn('if_customer', detail['cancellation'])
                self.forget(booking['booking'])

    def test_a_client_s_key_is_told_nothing_of_it(self):
        for role in ROLES[1:]:
            with self.subTest(role=role):
                booking = self.ruled(minutes_from_now(-90))
                operation = str(uuid4())
                for _ in range(2):
                    self.assertEqual(self.cancel(role, booking, operation=operation),
                                     {'code': 'cancelled', 'revision': 2, 'policy_guidance': 'staff_decision',
                                      'did_not_take_place': True})
                self.assertEqual(self.last_action(booking)['cancel_facts']['verdict'], 'customer_or_astrologer_absent')
                detail = self.detail(role, booking)
                self.assertFalse({'cancellation', 'cancelled_online'} & set(detail))
                # Only the master says who asked (RD-49).
                other = self.ruled(minutes_from_now(-30), provider='asha')
                self.assertEqual(self.cancel_asked(role, other, 'visitor'), {'code': 'not_allowed'})
                self.assertEqual(self.row(other)['state'], 'confirmed')
                self.forget(booking['booking'])
                self.forget(other['booking'])

    def test_a_part_already_given_back_is_not_owed_twice(self):
        # A message pack whose "cancelled", to the customer and to the provider, could say that a full refund is owed.
        pack = {'digest': 'a' * 64, 'kinds': [{'id': kind, 'states': ['refund'], 'channels': ['whatsapp']} for kind in ('cancelled', 'cancelledTeacher')]}
        self.addCleanup(self.db.sql, 'DELETE FROM appointment_system.message_packs WHERE revision=900;')
        self.db.sql('SET session_replication_role=replica;INSERT INTO appointment_system.message_packs(revision,digest,pack,loaded_at,'
                    'reason) VALUES(900,' + literal('a' * 64) + ',' + literal(pack) + "::jsonb,clock_timestamp(),'Synthetic pack');")
        booking = self.ruled(local(5, '10:00'))
        self.refund_seen(booking, 25000)
        answer = self.cancel_asked('master', booking, 'provider')
        self.assertEqual((answer['verdict'], answer['refund_paise']), ('refund', 35000))
        self.assertEqual((self.refund_item(booking)['amount_paise']), PAID)  # today's item: the whole payment, and what was seen
        # A part went back before, so what is still owed is not "a full refund": nobody is told that it is.
        self.assertEqual(self.promised_refund(booking), (False, {'visitor': '-', 'her': '-'}))
        whole = self.ruled(local(7, '10:00'))
        self.assertEqual(self.cancel_asked('master', whole, 'provider')['refund_paise'], PAID)
        self.assertEqual(self.promised_refund(whole), (True, {'visitor': 'fullrefund', 'her': 'fullrefund'}))
        done = self.ruled(local(6, '10:00'))
        self.refund_seen(done, PAID)
        answer = self.cancel_asked('master', done, 'provider')
        self.assertEqual((answer['verdict'], answer['refund_paise']), ('refund', 0))
        self.assertIsNone(self.refund_item(done))
        self.assertEqual(self.promised_refund(done), (False, {'visitor': '-', 'her': '-'}))

    def promised_refund(self, booking):
        """Whether a full refund is owed, and the state of the WhatsApp message to each: since 094 hers says it too, where
        the pack's words for her ask for it."""
        owed = self.db.value('SELECT to_jsonb(appointment_system.cancelled_refund(' + literal(booking['booking']) + '));')
        states = self.db.value("SELECT jsonb_object_agg(recipient,message_state) FROM appointment_system.message_jobs WHERE "
                               "channel='whatsapp' AND booking_id=" + literal(booking['booking']) + ';')
        return owed, states

    def test_the_older_twelve_hours_never_contradict_the_rule(self):
        # The website's own mode is `legacy_notice`; the booking's rule says a person decides.
        self.site(mode='legacy_notice')
        booking = self.ruled(minutes_from_now(300))
        self.late(booking)  # the one late move of the older rule is spent
        for role in ROLES:
            detail = self.detail(role, booking)
            self.assertEqual((detail['appointment_changes'], detail['policy_guidance']), ('staff_discretion', 'staff_decision'))
            self.assertEqual(self.free(role, booking)['code'], 'ok')
        self.assertEqual(self.moved('client_owner', booking, local(4, '10:00'), 'visitor')['code'], 'rescheduled')
        action = self.last_action(booking)
        self.assertEqual((action['change_policy_mode'], action['policy_guidance'], action['late_exception'],
                          self.row(booking)['reschedule_deadline_at']), ('staff_discretion', 'staff_decision', False, None))


class TheDetail(RuleFixture):
    def test_what_each_role_reads_before_a_cancel(self):
        booking = self.ruled(minutes_from_now(300))
        until = datetime.fromisoformat(booking['starts']) - timedelta(hours=24)
        common = {'rule': RULE, 'hours': 24, 'free_move': True}
        for role in ROLES:
            with self.subTest(role=role):
                found = self.detail(role, booking)['cancellation']
                self.assertEqual(datetime.fromisoformat(found.pop('full_until')), until)
                self.assertEqual(found, common | ({'if_customer': {'verdict': 'move_or_nothing', 'refund_paise': 0},
                                                   'if_provider': {'verdict': 'new_time_or_refund', 'refund_paise': PAID}}
                                                  if role == 'master' else {}))

    def test_sunday_s_late_move_to_friday_then_a_cancel_on_tuesday(self):
        # The customer asks to move with five hours left, to a time days away, and then cancels days before it.
        booking = self.ruled(minutes_from_now(300))
        self.assertEqual(self.moved('client_owner', booking, local(6, '10:00'), 'visitor')['code'], 'rescheduled')
        for role in ROLES:
            found = self.detail(role, booking)['cancellation']
            self.assertEqual((found['full_until'], found['free_move']), (None, False))
            # Which move ended the refund is the master's alone (RD-49), so a move saved under the wrong name is noticed.
            self.assertEqual('ended_by' in found, role == 'master')
        ended = {'at': datetime.fromisoformat(self.last_action(booking)['created_at']), 'asked_by': 'visitor'}
        found = self.detail('master', booking)['cancellation']
        self.assertEqual(self.ended(found), ended)
        self.assertEqual(found['if_customer'], {'verdict': 'no_refund', 'refund_paise': 0})
        self.assertEqual(set(found['if_provider']), {'verdict', 'refund_paise'})
        answer = self.cancel_asked('master', booking, 'visitor', revision=2)
        self.assertEqual((answer['verdict'], answer['refund_paise']), ('no_refund', 0))
        found = self.detail('master', booking)['cancellation']
        self.assertEqual((self.ended(found), found['verdict'], found['asked_by']), (ended, 'no_refund', 'visitor'))
        for role in ROLES[1:]:
            self.assertNotIn('cancellation', self.detail(role, booking))

    def ended(self, cancellation):
        return cancellation['ended_by'] | {'at': datetime.fromisoformat(cancellation['ended_by']['at'])}

    def test_a_provider_s_later_move_opens_the_money_again_and_the_move_that_ended_it_is_still_named(self):
        booking = self.ruled(minutes_from_now(300))
        self.moved('client_owner', booking, local(6, '10:00'), 'visitor')
        ended = datetime.fromisoformat(self.last_action(booking)['created_at'])
        self.assertEqual(self.moved('client_owner', booking, local(7, '10:00'), 'provider', revision=2)['code'], 'rescheduled')
        found = self.detail('master', booking)['cancellation']
        self.assertEqual((self.ended(found), found['free_move'], found['if_customer']['verdict']), ({'at': ended, 'asked_by': 'visitor'}, False, 'refund'))
        self.assertIsNotNone(found['full_until'])

    def test_nothing_ended_nothing_is_named(self):
        booking = self.ruled(local(5, '10:00'))
        self.assertNotIn('ended_by', self.detail('master', booking)['cancellation'])
        self.moved('master', booking, local(6, '10:00'), 'visitor')  # in time
        self.assertNotIn('ended_by', self.detail('master', booking)['cancellation'])

    def test_the_provider_s_move_costs_the_customer_nothing(self):
        booking = self.ruled(minutes_from_now(300))
        self.assertEqual(self.moved('client_staff', booking, local(1, '11:15'), 'provider')['code'], 'rescheduled')
        found = self.judge(booking, 'visitor')
        self.assertEqual((found['verdict'], found['free_move']), ('refund', True))
        moved_at = datetime.fromisoformat(self.last_action(booking)['created_at'])
        self.assertEqual(found['full_until'], min(datetime.fromisoformat(local(1, '11:15')), moved_at + timedelta(hours=24)))

    def test_no_other_booking_s_answer_has_a_new_member(self):
        for place, (name, make) in enumerate((
                ('direct', lambda starts: self.book('asha', starts)),
                ('paid', lambda starts: self.book('asha', starts, payment='online', paid=True)),
                *((rule['rule'], lambda starts, rule=rule: self.ruled(starts, rule)) for rule in OLDER))):
            with self.subTest(booking=name):
                booking = make(local(3 + place, '10:00'))
                for role in ROLES:
                    self.assertFalse({'cancellation', 'cancelled_online'} & set(self.detail(role, booking)))
                self.assertEqual(set(self.cancel_asked('master', booking, 'visitor')), CANCEL_ANSWER)
                self.assertFalse({'cancellation', 'cancelled_online'} & set(self.detail('master', booking)))
                self.assertIsNone(self.last_action(booking)['cancel_facts']['verdict'])
                items = self.db.value('SELECT appointment_system.plug_money_to_do();')['refunds']
                self.assertFalse([item for item in items if 'verdict' in item or 'refund_paise' in item])
                self.assertFalse(self.db.value('SELECT to_jsonb(appointment_system.cancelled_refund(' +
                                               literal(booking['booking']) + '));'))


class WhoAskedForAMove(RuleFixture):
    """Every caller may say it on a move (`asked_by`), nobody is told it back."""

    MAY = {'master': ASKED, 'client_owner': ('visitor', 'provider'), 'client_staff': ('visitor', 'provider')}

    def test_who_may_say_what(self):
        booking = self.ruled(local(3, '10:00'))
        revision, times = 1, (local(4, '10:00'), local(5, '10:00'))  # there and back, so every move has another time
        for role in ROLES:
            for asked_by in (None, *ASKED, 'everyone', ''):
                with self.subTest(role=role, asked_by=asked_by):
                    answer = self.moved(role, booking, times[revision % 2], asked_by, revision=revision)
                    if asked_by is None or asked_by in self.MAY[role]:
                        self.assertEqual(set(answer), {'code', 'revision', 'starts_at', 'ends_at', 'old_time_closed'})
                        self.assertEqual(self.last_action(booking)['asked_by'], asked_by)
                        revision += 1
                        self.assertNotIn('asked_by', json.dumps(self.detail(role, booking)))
                    else:
                        self.assertEqual(answer, {'code': 'invalid_change' if role == 'master' else 'not_allowed'})
                        self.assertEqual(self.row(booking)['revision'], revision)

    def test_a_repeat_says_the_same_or_is_another_request(self):
        booking = self.ruled(local(3, '10:00'))
        operation, starts = str(uuid4()), local(4, '10:00')
        first = self.moved('master', booking, starts, 'visitor', operation=operation)
        self.assertEqual(first['code'], 'rescheduled')
        self.assertEqual(self.moved('master', booking, starts, 'visitor', operation=operation), first)
        for other in (None, 'provider'):
            self.assertEqual(self.moved('master', booking, starts, other, operation=operation), {'code': 'request_conflict'})
        # An older caller's eight arguments still fit, and match a move nobody was named for.
        operation = str(uuid4())
        plain = self.move('master', booking, local(5, '10:00'), operation=operation, revision=2)
        self.assertEqual(plain['code'], 'rescheduled')
        self.assertEqual(self.moved('master', booking, local(5, '10:00'), None, operation=operation, revision=2), plain)

    def test_two_late_moves_at_the_same_moment(self):
        booking = self.ruled(minutes_from_now(300))
        answers = []

        def press(role, starts):
            answers.append(self.moved(role, booking, starts, 'visitor'))
        together = [Thread(target=press, args=pair) for pair in (('master', local(4, '10:00')), ('client_owner', local(5, '10:00')))]
        for thread in together:
            thread.start()
        for thread in together:
            thread.join()
        self.assertEqual(sorted(answer['code'] for answer in answers), ['rescheduled', 'revision_changed'])
        self.assertEqual((len(self.actions(booking)), self.row(booking)['revision']), (1, 2))
        self.assertEqual(self.judge(booking, 'visitor')['free_move'], False)

    def test_who_reaches_the_move(self):
        reach = self.db.value("SELECT jsonb_object_agg(p.oid::regprocedure::text,(SELECT coalesce(jsonb_agg(r.rolname ORDER BY "
                              "r.rolname),'[]'::jsonb) FROM pg_roles r WHERE r.rolname LIKE 'appointment_system_%' AND "
                              "r.rolname<>'appointment_system_owner' AND has_function_privilege(r.oid,p.oid,'EXECUTE'))) FROM pg_proc p "
                              "WHERE p.pronamespace='appointment_system'::regnamespace AND p.proname LIKE '%studio_appointment_reschedule';")
        # One of each: with the eight-argument ones still there, an older caller's call would be ambiguous.
        self.assertEqual(reach, {
            'appointment_system.studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamp with time zone,text)':
                ['appointment_system_company_access', 'appointment_system_provider_access'],
            'appointment_system.entry_studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamp with time zone,text)': []})


class TheRowForCancelled(RuleFixture):
    """`messages.grid.booking_cancelled`: with it, the row alone decides the customer's "cancelled"; without it, as before."""

    ON, OFF = {'whatsapp': True, 'sms': True, 'email': True}, {'whatsapp': False, 'sms': False, 'email': False}

    def cancelled(self, grid, **options):
        self.site(grid=grid)
        booking = self.book('asha', local(3, '10:00'), payment='online', paid=True, **options)
        answer = self.cancel_asked('master', booking, None)
        self.assertEqual(answer['code'], 'cancelled')
        return booking, answer

    def test_on_off_and_absent(self):
        said, unsaid = {'whatsapp': 'not_connected', 'sms': 'not_connected'}, {'whatsapp': 'cell_off', 'sms': 'cell_off'}
        for name, grid, emails, messages, told in (
                ('absent', {}, ['client', 'customer'], said, None),
                ('absent, moves off', {'booking_changed': self.OFF}, ['client', 'customer'], unsaid, None),
                ('on', {'booking_cancelled': self.ON}, ['client', 'customer'], said, True),
                ('on, moves off', {'booking_cancelled': self.ON, 'booking_changed': self.OFF}, ['client', 'customer'], said, True),
                ('off', {'booking_cancelled': self.OFF}, ['client'], unsaid, False),
                ('only the email', {'booking_cancelled': self.OFF | {'email': True}}, ['client', 'customer'], unsaid, True),
                ('all but the email', {'booking_cancelled': self.ON | {'email': False}}, ['client'], said, False)):
            with self.subTest(row=name):
                booking, answer = self.cancelled(grid)
                self.assertEqual((self.cancel_emails(booking), self.customer_messages(booking)), (emails, messages))
                # The provider's own copy never changes.
                self.assertEqual(self.customer_messages(booking, 'cancelledTeacher'), said)
                # The master is told whether the customer hears of it only where the website has the row.
                self.assertEqual(answer.get('email'), told)
                self.assertEqual(set(answer), CANCEL_ANSWER | ({'email'} if told is not None else set()))
                self.forget(booking['booking'])

    def test_a_move_is_still_the_other_row_s(self):
        self.site(grid={'booking_cancelled': self.ON, 'booking_changed': self.OFF})
        booking = self.book('asha', local(3, '10:00'))
        self.assertEqual(self.move('master', booking, local(4, '10:00'))['code'], 'rescheduled')
        self.assertEqual(self.customer_messages(booking, 'moved'), {'whatsapp': 'cell_off', 'sms': 'cell_off'})

    def test_no_email_without_an_address_or_after_the_start(self):
        self.site(grid={'booking_cancelled': self.ON})
        for options, starts, emails in (({'email': None}, local(3, '10:00'), ['client']), ({}, minutes_from_now(-90), [])):
            with self.subTest(options=options):
                booking = self.book('asha', starts, **options)
                answer = self.cancel_asked('master', booking, 'provider')
                self.assertEqual((answer['email'], self.cancel_emails(booking)), (False, emails))
                self.forget(booking['booking'])

    def test_a_client_s_key_is_not_told(self):
        self.site(grid={'booking_cancelled': self.ON})
        for role in ROLES[1:]:
            booking = self.book('asha', minutes_from_now(-90))
            self.assertEqual(set(self.cancel(role, booking)), CANCEL_ANSWER)
            self.forget(booking['booking'])

    def test_a_repeat_after_the_row_changed_says_what_was_done(self):
        booking, answer = self.cancelled({'booking_cancelled': self.OFF})
        self.site(grid={'booking_cancelled': self.ON})
        operation = self.last_action(booking)['operation_id']
        self.assertEqual(self.cancel_asked('master', booking, None, operation=operation), answer)
        self.assertEqual(self.cancel_emails(booking), ['client'])


class TheOffer(RuleFixture):
    """What a customer who may cancel by themselves is told, and when nothing is offered."""

    def setUp(self):
        super().setUp()
        self.site(self_cancel=True, lookup='code')

    def test_each_rule(self):
        free = {'rule': 'free_until', 'hours': 24}
        early, late, untouched = local(5, '10:00'), minutes_from_now(300), {'full_until': None, 'free_move': False}
        for name, booking, expected, until in (
                ('direct', self.book('asha', early), {'refund': 'nothing_paid', 'amount_paise': 0} | untouched, None),
                ('nothing arrived', self.ruled(local(5, '11:00'), paid=False), {'refund': 'nothing_paid', 'amount_paise': 0} | untouched, None),
                ('in time', self.ruled(local(6, '10:00')), {'refund': 'full', 'amount_paise': PAID, 'free_move': True}, 24),
                ('too late', self.ruled(late), {'refund': 'none', 'amount_paise': 0, 'free_move': True}, 24),
                ('older, in time', self.ruled(local(6, '11:00'), free), {'refund': 'full', 'amount_paise': PAID, 'free_move': False}, 24),
                ('older, too late', self.ruled(late, free, provider='meera'), {'refund': 'none', 'amount_paise': 0, 'free_move': False}, 24),
                ('one change', self.ruled(local(7, '10:00'), {'rule': 'one_change', 'hours': 24}),
                 {'refund': 'none', 'amount_paise': 0, 'full_until': None, 'free_move': True}, None),
                ('a talk', self.ruled(local(7, '11:00'), {'rule': 'talk'}), {'refund': 'talk', 'amount_paise': 0} | untouched, None),
                ('no rule kept', self.book('asha', local(8, '10:00'), payment='online', paid=True), {'refund': 'talk', 'amount_paise': 0} | untouched, None),
                ('1.x', self.book_1x('asha', local(8, '11:00'), VERSION_2), {'refund': 'nothing_paid', 'amount_paise': 0} | untouched, None)):
            with self.subTest(booking=name):
                found = self.offer(booking)
                self.assertEqual(set(found), {'refund', 'amount_paise', 'full_until', 'free_move'})
                if until:
                    self.assertEqual(datetime.fromisoformat(found.pop('full_until')),
                                     datetime.fromisoformat(booking['starts']) - timedelta(hours=until))
                self.assertEqual(found, expected)

    def test_the_exact_limit_of_the_older_rule_and_what_was_given_back(self):
        booking = self.ruled(local(5, '10:00'), {'rule': 'free_until', 'hours': 24})
        limit = literal((datetime.fromisoformat(booking['starts']) - timedelta(hours=24)).isoformat()) + '::timestamptz'
        self.assertEqual(self.offer(booking, limit)['refund'], 'full')
        self.assertEqual(self.offer(booking, limit + "+interval '1 millisecond'")['refund'], 'none')
        self.refund_seen(booking, 25000)
        self.assertEqual(self.offer(booking)['amount_paise'], 35000)

    def test_the_one_change_of_the_older_rule_is_offered_until_it_is_made(self):
        booking = self.ruled(local(5, '10:00'), {'rule': 'one_change', 'hours': 24})
        self.assertEqual(self.offer(booking)['free_move'], True)
        # A move somebody else asked for, or nobody said who, is not the customer's one change.
        for revision, asked_by, starts, left in ((1, 'provider', local(6, '10:00'), True), (2, None, local(5, '10:00'), True),
                                                 (3, 'client', local(6, '10:00'), True), (4, 'visitor', local(5, '10:00'), False),
                                                 (5, 'provider', local(6, '10:00'), False)):
            with self.subTest(asked_by=asked_by, revision=revision):
                self.assertEqual(self.moved('master', booking, starts, asked_by, revision=revision)['code'], 'rescheduled')
                self.assertEqual(self.offer(booking), {'refund': 'none', 'amount_paise': 0, 'full_until': None, 'free_move': left})
        # Until it starts, like every offer.
        self.assertIsNone(self.offer(booking, literal(local(6, '10:00')) + '::timestamptz'))

    def test_a_payment_already_returned_is_never_called_lost(self):
        returned = {'refund': 'full', 'amount_paise': 0, 'full_until': None, 'free_move': False}
        rules = {'in time': (local(5, '10:00'), {'rule': RULE, 'hours': 24}), 'too late': (minutes_from_now(300), {'rule': RULE, 'hours': 24}),
                 'older, in time': (local(6, '10:00'), {'rule': 'free_until', 'hours': 24}),
                 'older, too late': (minutes_from_now(420), {'rule': 'free_until', 'hours': 24}),
                 'one change': (local(7, '10:00'), {'rule': 'one_change', 'hours': 24}), 'a talk': (local(8, '10:00'), {'rule': 'talk'})}
        for name, (starts, rule) in rules.items():
            with self.subTest(name):
                booking = self.ruled(starts, rule)
                self.refund_seen(booking, PAID)
                self.assertEqual(self.offer(booking), returned)
                self.forget(booking['booking'])

    def test_nothing_is_offered_when_it_cannot_be_cancelled(self):
        started = self.ruled(minutes_from_now(-10))
        held = self.ruled(local(5, '10:00'), paid=False, state='held')
        gone = self.ruled(local(6, '10:00'))
        self.assertEqual(self.cancel_asked('master', gone, 'visitor')['code'], 'cancelled')
        removed = self.ruled(local(7, '10:00'))
        erased(self.db, removed['booking'])
        for name, booking in (('started', started), ('held', held), ('cancelled', gone), ('erased', removed)):
            with self.subTest(booking=name):
                self.assertIsNone(self.offer(booking))
        booking = self.ruled(local(8, '10:00'))
        self.assertEqual(self.offer(booking)['refund'], 'full')
        starts = literal(booking['starts']) + '::timestamptz'
        self.assertIsNotNone(self.offer(booking, starts + "-interval '1 millisecond'"))
        self.assertIsNone(self.offer(booking, starts))
        self.site(self_cancel=False, lookup='code')
        self.assertIsNone(self.offer(booking))
        self.site()
        self.assertIsNone(self.offer(booking))
