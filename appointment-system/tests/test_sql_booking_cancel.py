"""The customer cancels her own booking, on a real database (088: `api_booking_cancel`, `my_booking_*`; RD-204), all
invented.

Each case that can runs with both proofs: the private link (its booking and `link_epoch`) and a one-time code's grant
with the booking's reference. A name and a number are not a proof; a wrong, foreign, old or ended one is refused with its
own answer, and nothing changes. What the page showed must still be true under the lock. The cancel is the staff's own
(`cancel_confirmed_booking`), row for row. Races run as real parallel sessions, forced in both orders by a transaction
that keeps its locks: always one outcome, one set of messages and one refund item. While booking is switched off "My
booking" stays open only where customers cancel by themselves, and a page context made then can never book.
"""
from datetime import datetime, timedelta
import json
from threading import Thread
from uuid import uuid4

from fastapi.testclient import TestClient

from appointment_system.application import create_application
from appointment_system.booking_link import PATH as LINK
from appointment_system.booking_lookup import LOOKUP_PATHS
from appointment_system.configuration import installation
from appointment_system.secret_configuration import booking_settings
from tools.checks.sql_target import literal
from .sql_settings_v3 import WEB
from .sql_store import IsolatedStore
from .test_application import environment
from .test_booking_link import changed, link_keys
from .test_owed_p4_message_delivery import code_keys
from .test_sql_booker_erasure import erased
from .test_sql_booking_lookup import CODE2, LookupFixture, WRONG, hexed
from .test_sql_cancellation_rule import CANCEL_ANSWER, OLDER, PAID, RULE, RuleFixture
from .test_sql_days_off import COMPANY, PROVIDER, ROLES, document, local, minutes_from_now
from .test_sql_owed_phone_code import PHONE

PROOFS = ('link', 'code')
NOBODY = '00000000-0000-0000-0000-000000000000'
ORIGIN = installation()['origin']
CANCEL = '/api/booking/cancel'
FULL = {'refund': 'full', 'amount_paise': PAID}
EMAIL = 'visitor@example.test'


class CustomerFixture(RuleFixture):
    """A website where customers cancel by themselves; `self.page` is the customer's page context."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.db.scalar("SELECT appointment_system.provision_login('appointment_system_web','web');")

    def setUp(self):
        super().setUp()
        self.site(self_cancel=True, lookup='code')
        self.addCleanup(self.switch, True)
        self.epoch = self.db.scalar('SELECT activation_epoch::text FROM appointment_system.control_product_state;')
        self.page = self.context()

    def switch(self, on):
        """Booking switched on or off, as the control room leaves it."""
        word = 'true' if on else 'false'
        self.db.sql('UPDATE appointment_system.control_product_state SET enabled=' + word + ',requested_enabled=' + word + ';')

    # ---------- the web login's calls ----------

    def web(self, name, *values):
        return self.db.value('SELECT to_jsonb(appointment_system.' + name + '(' + ','.join(values) + '));', role=WEB)

    def refused(self, name, *values):
        """The message of a call the database refuses outright."""
        result = self.db.sql('SELECT appointment_system.' + name + '(' + ','.join(values) + ');', role=WEB, check=False)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        return result.stderr

    def context(self):
        identifier = str(uuid4())
        self.web('api_create_context', literal(identifier) + '::uuid', literal(uuid4().hex * 2), "'v1'", "'k1'")
        self.addCleanup(self.db.sql, 'SET session_replication_role=replica;DELETE FROM appointment_system.checkout_contexts WHERE id=' +
                        literal(identifier) + ';')
        return identifier

    def granted(self, *, phone=PHONE, channel='sms', email=None, context=None, purpose='booking_lookup', ends='20 minutes'):
        """A one-time code's grant as the check leaves it (its rows only: the code itself has its own tests)."""
        digest, challenge, context = uuid4().hex * 2, str(uuid4()), context or self.page
        self.addCleanup(self.db.sql, 'DELETE FROM appointment_system.phone_code_grants WHERE digest=' + literal(digest) +
                        ';DELETE FROM appointment_system.phone_code_challenges WHERE id=' + literal(challenge) + ';')
        pinned = 'appointment_system.booking_lookup_pin(' + literal(email) + ')' if email else 'NULL'
        self.db.sql(
            'INSERT INTO appointment_system.phone_code_challenges(id,context_id,phone,phone_digest,purpose,language,code_digest,'
            'digest_key_id,expires_at,verified_at,grant_digest,turnstile_at,channel,destination_digest) VALUES(' + ','.join((
                literal(challenge), literal(context), literal(phone), 'appointment_system.phone_code_digest(' + literal(phone) + ')',
                literal(purpose), "'en'", literal('c' * 64), "'k1'", "clock_timestamp()+interval '9 minutes'", 'clock_timestamp()',
                literal(digest), 'clock_timestamp()', literal(channel), pinned)) + ');'
            'INSERT INTO appointment_system.phone_code_grants(digest,context_id,challenge_id,phone,purpose,expires_at) VALUES(' +
            ','.join((literal(digest), literal(context), literal(challenge), literal(phone), literal(purpose),
                      'clock_timestamp()+interval ' + literal(ends))) + ');')
        return digest

    def proof(self, kind, booking):
        """The five values that say who asks: the link's two, or the grant's and the booking's reference."""
        if kind == 'link':
            return {'booking': booking['booking'], 'link_epoch': 1}
        return {'grant': self.granted(), 'request': booking['request']}

    def cancelling(self, proof, shown=None, *, revision=1, operation=None, epoch=True):
        """`api_booking_cancel`'s call as the route makes it; `proof` from `proof()`."""
        shown = shown or FULL
        return 'appointment_system.api_booking_cancel(' + ','.join((
            literal(operation or str(uuid4())) + '::uuid', literal(proof.get('booking')) + '::uuid',
            literal(proof.get('link_epoch')) + '::integer', literal(proof.get('context', self.page)) + '::uuid',
            literal(proof.get('grant')) + '::text', literal(proof.get('request')) + '::uuid', literal(revision) + '::integer',
            literal(shown['refund']) + '::text', literal(shown['amount_paise']) + '::bigint',
            literal(self.epoch if epoch is True else epoch) + '::uuid')) + ')'

    def press(self, proof, shown=None, **options):
        return self.db.value('SELECT ' + self.cancelling(proof, shown, **options) + ';', role=WEB)

    # ---------- what may not have changed ----------

    def state(self, booking):
        """Everything a cancel writes: compared before and after a refusal."""
        return (self.row(booking), self.jobs(booking), self.messages(booking), self.refund_item(booking), self.actions(booking),
                self.db.value('SELECT to_jsonb(s) FROM appointment_system.slot_claims s WHERE id=' + literal(booking['claim']) + ';'))

    def nothing_changes(self, booking, proof, code, shown=None, **options):
        before = self.state(booking)
        answer = self.press(proof, shown, **options)
        self.assertEqual(answer.pop('code'), code)
        self.assertEqual(self.state(booking), before)
        return answer

    provider_copy = 'client'  # whose role the provider's own email job has: `resource` once the booking froze its facts

    def cancelled_once(self, booking, *, by='customer:online', revision=2):
        """One cancel in every table: the booking, its freed time, one action, one set of messages, one refund item."""
        row = self.row(booking)
        self.assertEqual((row['state'], row['revision']), ('cancelled', revision))
        self.assertEqual([(action['action'], action['actor']) for action in self.actions(booking) if action['action'] == 'cancel'],
                         [('cancel', by)])
        jobs = [job for job in self.jobs(booking) if job[0] == 'booking_cancelled']
        self.assertEqual(sorted(jobs), sorted({('booking_cancelled', role, number) for role, number in (
            ('calendar', revision - 1), (self.provider_copy, revision), ('customer', revision))}))
        self.assertEqual(sorted(message for message in self.messages(booking) if message[0].startswith('cancelled')),
                         [('cancelled', 'visitor', 'sms'), ('cancelled', 'visitor', 'whatsapp'),
                          ('cancelledTeacher', 'her', 'sms'), ('cancelledTeacher', 'her', 'whatsapp')])
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.booking_refund_items WHERE booking_id=' +
                                        literal(booking['booking']) + ';'), '1')


class TheCancel(CustomerFixture):
    def test_it_is_the_staff_s_own_cancel_row_for_row_and_frees_the_time_at_once(self):
        starts = local(5, '10:00')
        mine = self.ruled(starts)
        self.assertEqual(self.cancel_asked('master', mine, 'visitor')['code'], 'cancelled')

        def written(booking):
            own = ('operation_id', 'claim_id', 'booking_id', 'actor', 'reason', 'created_at', 'notice_seconds')
            action = {name: value for name, value in self.last_action(booking).items() if name not in own}
            action['cancel_facts'].pop('shown', None)
            refund = {name: value for name, value in self.refund_item(booking).items()
                      if name not in ('booking_id', 'operation_id', 'opened_at')}
            return self.jobs(booking), self.messages(booking), self.customer_messages(booking), action, refund
        expected = written(mine)
        for proof in PROOFS:
            with self.subTest(proof=proof):
                booking = self.ruled(starts)
                answer = self.press(self.proof(proof, booking))
                self.assertEqual(answer, {'code': 'cancelled', 'revision': 2, 'email': True} | FULL)
                self.cancelled_once(booking)
                self.assertEqual(written(booking), expected)
                action = self.last_action(booking)
                self.assertEqual((action['actor'], action['reason'], action['asked_by'], action['cancel_facts']),
                                 ('customer:online', 'Cancelled online by the customer', 'visitor',
                                  {'verdict': 'refund', 'refund_paise': PAID, 'email': True, 'shown': FULL}))
                # The time is offered again, and the next turn of this loop books it.
                self.assertIn('10:00', self.free_starts('asha', 5))

    def test_what_every_other_booking_is_cancelled_as(self):
        """The rule the booking was made under decides, also for one made before this release; what the page promised is saved."""
        nothing, none, talk = ({'refund': word, 'amount_paise': 0} for word in ('nothing_paid', 'none', 'talk'))
        for place, (name, options, rule, shown, verdict, refund, item) in enumerate((
                ('direct', {'payment': 'direct', 'paid': False}, {'rule': 'talk'}, nothing, None, None, False),
                ('nothing arrived', {'paid': False}, None, nothing, None, None, False),
                ('older, in time', {}, OLDER[0], FULL, 'refund', PAID, True),
                ('one change', {}, OLDER[1], none, 'no_refund', 0, True),
                ('a talk', {}, OLDER[2], talk, None, None, True))):
            for proof in PROOFS:
                with self.subTest(booking=name, proof=proof):
                    booking = self.ruled(local(3 + place, '10:00'), rule, **options)
                    self.assertEqual(self.press(self.proof(proof, booking), shown),
                                     {'code': 'cancelled', 'revision': 2, 'email': True} | shown)
                    self.assertEqual(self.last_action(booking)['cancel_facts'],
                                     {'verdict': verdict, 'refund_paise': refund, 'email': True, 'shown': shown})
                    self.assertEqual(self.refund_item(booking) is not None, item)
                    self.forget(booking['booking'])
        # Too late for the money, under both rules that end it: "none" was shown, and "none" is saved.
        for rule in ({'rule': RULE, 'hours': 24}, OLDER[0]):
            booking = self.ruled(minutes_from_now(300), rule)
            self.assertEqual(self.press(self.proof('link', booking), none)['refund'], 'none')
            self.assertEqual(self.last_action(booking)['cancel_facts']['verdict'], 'no_refund')
            self.assertEqual(self.db.scalar('SELECT appointment_system.cancelled_refund(' + literal(booking['booking']) + ');'), 'f')
            self.forget(booking['booking'])

    def test_a_part_already_given_back(self):
        booking = self.ruled(local(5, '10:00'))
        self.refund_seen(booking, 25000)
        self.nothing_changes(booking, self.proof('link', booking), 'cancel_changed')
        self.assertEqual(self.press(self.proof('link', booking), {'refund': 'full', 'amount_paise': 35000})['code'], 'cancelled')
        self.assertEqual(self.last_action(booking)['cancel_facts']['refund_paise'], 35000)

    def test_everything_given_back_already_under_every_rule(self):
        """Nothing is left to lose or to give back: the page says that it was returned, whatever the rule and the hour, and the
        cancel owes nothing, opens nothing for the team and promises nothing."""
        returned = {'refund': 'full', 'amount_paise': 0}
        # What is saved for the team is the rule's own word where the booking has one: too late is `no_refund` there.
        for place, (name, starts, rule, verdict) in enumerate((
                ('in time', None, {'rule': RULE, 'hours': 24}, 'refund'),
                ('too late', minutes_from_now(300), {'rule': RULE, 'hours': 24}, 'no_refund'),
                ('older, too late', minutes_from_now(300), OLDER[0], 'refund'), ('one change', None, OLDER[1], 'refund'),
                ('a talk', None, OLDER[2], 'refund'))):
            with self.subTest(booking=name):
                booking = self.ruled(starts or local(3 + place, '10:00'), rule)
                self.refund_seen(booking, PAID)
                self.nothing_changes(booking, self.proof('link', booking), 'cancel_changed')
                self.assertEqual(self.press(self.proof('link', booking), returned), {'code': 'cancelled', 'revision': 2, 'email': True} | returned)
                self.assertEqual(self.last_action(booking)['cancel_facts'],
                                 {'verdict': verdict, 'refund_paise': 0, 'email': True, 'shown': returned})
                self.assertIsNone(self.refund_item(booking))
                self.assertEqual(self.db.scalar('SELECT appointment_system.cancelled_refund(' + literal(booking['booking']) + ');'), 'f')
                self.forget(booking['booking'])

    def test_the_website_s_own_row_decides_her_email_and_messages(self):
        on, off = {'whatsapp': True, 'sms': True, 'email': True}, {'whatsapp': False, 'sms': False, 'email': False}
        for name, grid, email, reason in (('absent', {}, True, 'not_connected'), ('on', {'booking_cancelled': on}, True, 'not_connected'),
                                          ('off', {'booking_cancelled': off}, False, 'cell_off')):
            with self.subTest(row=name):
                self.site(grid=grid, self_cancel=True, lookup='code')
                booking = self.ruled(local(5, '10:00'))
                self.assertIs(self.press(self.proof('link', booking))['email'], email)
                self.assertEqual(self.cancel_emails(booking), ['client', 'customer'] if email else ['client'])
                self.assertEqual(self.customer_messages(booking), {'whatsapp': reason, 'sms': reason})
                self.assertEqual(self.customer_messages(booking, 'cancelledTeacher'), {'whatsapp': 'not_connected', 'sms': 'not_connected'})
                self.forget(booking['booking'])
        # Without an address there is no email to promise.
        booking = self.ruled(local(5, '10:00'), email=None)
        self.assertIs(self.press(self.proof('link', booking))['email'], False)

    def test_the_master_learns_who_and_a_client_s_key_never_does(self):
        booking = self.ruled(local(5, '10:00'))
        self.assertEqual(self.press(self.proof('code', booking))['code'], 'cancelled')
        detail = self.detail('master', booking)
        self.assertIs(detail['cancelled_online'], True)
        self.assertEqual({name: detail['cancellation'][name] for name in ('verdict', 'refund_paise', 'asked_by')},
                         {'verdict': 'refund', 'refund_paise': PAID, 'asked_by': 'visitor'})
        for role in ROLES[1:]:
            told = json.dumps([self.detail(role, booking), self.by_number(role, booking['number'])])
            for word in ('online', 'cancellation', 'asked_by', 'visitor"', 'customer'):
                self.assertNotIn(word, told.replace('"payment_method": "online"', ''))
        # Under an older rule too, the master still sees that the customer did it.
        older = self.ruled(local(6, '10:00'), OLDER[0])
        self.assertEqual(self.press(self.proof('link', older))['code'], 'cancelled')
        detail = self.detail('master', older)
        self.assertEqual((detail['cancelled_online'], 'cancellation' in detail), (True, False))

    def test_the_same_operation_again_and_the_same_operation_for_something_else(self):
        for proof in PROOFS:
            with self.subTest(proof=proof):
                booking, other = self.ruled(local(5, '10:00')), self.ruled(local(6, '10:00'))
                operation, mine = str(uuid4()), self.proof(proof, booking)
                first = self.press(mine, operation=operation)
                self.assertEqual(first['code'], 'cancelled')
                after = self.state(booking)
                self.assertEqual(self.press(mine, operation=operation), first)
                # The other proof of the same booking says the same: it is one booking and one operation.
                self.assertEqual(self.press(self.proof({'link': 'code', 'code': 'link'}[proof], booking), operation=operation), first)
                for shown, revision in (({'refund': 'full', 'amount_paise': 1}, 1), ({'refund': 'none', 'amount_paise': PAID}, 1), (FULL, 2)):
                    self.assertEqual(self.press(mine, shown, operation=operation, revision=revision), {'code': 'request_conflict'})
                self.nothing_changes(other, self.proof(proof, other), 'request_conflict', operation=operation)
                # A repeat without the proof is told nothing.
                self.assertEqual(self.press({'booking': booking['booking'], 'link_epoch': 2}, operation=operation), {'code': 'link_unavailable'})
                self.assertEqual(self.press({'grant': 'a' * 64, 'request': booking['request']}, operation=operation), {'code': 'lookup_expired'})
                self.assertEqual(self.state(booking), after)
                # Another operation finds it already done.
                self.assertEqual(self.press(mine), {'code': 'cancel_closed'})
                self.forget(booking['booking'])
                self.forget(other['booking'])

    def test_an_operation_the_staff_used_is_not_the_customer_s_and_the_other_way_round(self):
        booking = self.ruled(local(5, '10:00'))
        operation = str(uuid4())
        self.assertEqual(self.cancel_asked('master', booking, 'visitor', operation=operation)['code'], 'cancelled')
        self.assertEqual(self.press(self.proof('link', booking), operation=operation), {'code': 'request_conflict'})
        booking, operation = self.ruled(local(6, '10:00')), str(uuid4())
        self.assertEqual(self.press(self.proof('link', booking), operation=operation)['code'], 'cancelled')
        self.assertEqual(self.cancel_asked('master', booking, 'visitor', operation=operation,
                                           reason='Cancelled online by the customer'), {'code': 'request_conflict'})


class TheProof(CustomerFixture):
    """A wrong, foreign, old or ended proof: its own answer, and nothing changed."""

    def test_the_link(self):
        booking = self.ruled(local(5, '10:00'))
        good = self.proof('link', booking)
        self.nothing_changes(booking, good | {'link_epoch': 2}, 'link_unavailable')
        self.nothing_changes(booking, good | {'booking': str(uuid4())}, 'link_unavailable')
        self.nothing_changes(booking, good | {'context': str(uuid4())}, 'context_expired')
        # The contact was corrected after the link was sent: the old link stops, the new one works.
        self.change(booking, link_epoch='2')
        self.nothing_changes(booking, good, 'link_unavailable')
        self.assertEqual(self.press(good | {'link_epoch': 2})['code'], 'cancelled')
        removed = self.ruled(local(6, '10:00'))
        erased(self.db, removed['booking'])
        self.nothing_changes(removed, self.proof('link', removed), 'link_unavailable')

    def test_the_grant(self):
        booking = self.ruled(local(5, '10:00'))
        grant = lambda **options: {'grant': self.granted(**options), 'request': booking['request']}  # noqa: E731
        elsewhere = self.context()
        ended = grant()
        self.db.sql('UPDATE appointment_system.phone_code_grants SET revoked_at=clock_timestamp() WHERE digest=' + literal(ended['grant']) + ';')
        for name, proof, code in (
                ('unknown', {'grant': 'a' * 64, 'request': booking['request']}, 'lookup_expired'),
                ('over', grant(ends='-1 second'), 'lookup_expired'),
                ('withdrawn', ended, 'lookup_expired'),
                ('another page', grant(context=elsewhere), 'lookup_expired'),
                ('the code of a booking being made', grant(purpose='direct_booking'), 'lookup_expired'),
                ('another number', grant(phone='+919876543299'), 'booking_not_found'),
                ('another address', grant(channel='email', email='somebody@example.test'), 'booking_not_found'),
                ('another booking', grant() | {'request': str(uuid4())}, 'booking_not_found'),
                ('no page', grant() | {'context': str(uuid4())}, 'context_expired')):
            with self.subTest(grant=name):
                self.assertEqual(self.nothing_changes(booking, proof, code), {})
        # An emailed code reaches the bookings with both the number and that address, and no booking without an address.
        self.change(booking, email='NULL')
        self.nothing_changes(booking, grant(channel='email', email=EMAIL), 'booking_not_found')
        self.change(booking, email=literal(EMAIL))
        self.assertEqual(self.press(grant(channel='email', email=EMAIL.upper()))['code'], 'cancelled')
        removed = self.ruled(local(6, '10:00'))
        good = {'grant': self.granted(), 'request': removed['request']}
        erased(self.db, removed['booking'])
        self.nothing_changes(removed, good, 'booking_not_found')

    def test_never_both_never_none_never_by_name_and_number(self):
        booking = self.ruled(local(5, '10:00'))
        link, code = self.proof('link', booking), self.proof('code', booking)
        for name, proof, options in (
                ('both', link | code, {}), ('none', {}, {}), ('the link without its number', {'booking': booking['booking']}, {}),
                ('the reference alone', {'request': booking['request']}, {}), ('the grant alone', {'grant': code['grant']}, {}),
                ('a grant that is none', code | {'grant': 'A' * 64}, {}), ('a link and a reference', link | {'request': booking['request']}, {}),
                ('a grant and a number', code | {'link_epoch': 1}, {}), ('no page', link | {'context': None}, {}),
                ('operation', link, {'operation': NOBODY}), ('revision', link, {'revision': 0}), ('revision', link, {'revision': 2147483647}),
                ('no revision', link, {'revision': None}), ('word', link, {'shown': {'refund': 'refund', 'amount_paise': PAID}}),
                ('no word', link, {'shown': {'refund': None, 'amount_paise': PAID}}), ('amount', link, {'shown': {'refund': 'full', 'amount_paise': -1}}),
                ('amount', link, {'shown': {'refund': 'full', 'amount_paise': 2147483648}}), ('no amount', link, {'shown': {'refund': 'full', 'amount_paise': None}})):
            with self.subTest(case=name):
                self.assertEqual(self.nothing_changes(booking, proof, 'invalid_request', **options), {})

    def test_only_the_website_s_login_reaches_it(self):
        reach = self.db.value(
            "SELECT jsonb_object_agg(p.proname,(SELECT coalesce(jsonb_agg(r.rolname ORDER BY r.rolname),'[]'::jsonb) FROM pg_roles r "
            "WHERE r.rolname LIKE 'appointment_system_%' AND r.rolname<>'appointment_system_owner' AND "
            "has_function_privilege(r.oid,p.oid,'EXECUTE'))) FROM pg_proc p WHERE p.pronamespace='appointment_system'::regnamespace AND "
            "p.proname IN ('api_booking_cancel','my_booking_open','my_booking_admission');")
        # The admission is the functions' own question: no login asks it by itself.
        self.assertEqual(reach, {name: ['appointment_system_web', 'appointment_system_web_access'] for name in
                                 ('api_booking_cancel', 'my_booking_open')} | {'my_booking_admission': []})
        booking = self.ruled(local(5, '10:00'))
        for role in (COMPANY, PROVIDER):
            result = self.db.sql('SELECT ' + self.cancelling(self.proof('link', booking)) + ';', role=role, check=False)
            self.assertIn('permission denied', result.stderr)


class WhatThePageShowed(CustomerFixture):
    def test_anything_else_than_what_is_true_now_changes_nothing_and_says_what_is(self):
        for proof in PROOFS:
            with self.subTest(proof=proof):
                booking = self.ruled(local(5, '10:00'))
                mine, offer = self.proof(proof, booking), self.offer(booking)
                for shown, revision in ((FULL, 2), ({'refund': 'full', 'amount_paise': PAID - 1}, 1), ({'refund': 'none', 'amount_paise': 0}, 1),
                                        ({'refund': 'none', 'amount_paise': PAID}, 1), ({'refund': 'talk', 'amount_paise': 0}, 1)):
                    self.assertEqual(self.nothing_changes(booking, mine, 'cancel_changed', shown, revision=revision),
                                     {'cancel': offer, 'booking_revision': 1})
                self.forget(booking['booking'])

    def test_the_deadline_passes_between_reading_and_pressing(self):
        # Read before it, pressed after it.
        booking = self.ruled(minutes_from_now(24 * 60 + 1))
        self.assertEqual(self.offer(booking)['refund'], 'full')
        self.change(booking, starts_at="starts_at-interval '2 minutes'", ends_at="ends_at-interval '2 minutes'")
        answer = self.nothing_changes(booking, self.proof('link', booking), 'cancel_changed')
        self.assertEqual((answer['cancel']['refund'], answer['cancel']['amount_paise'], answer['cancel']['free_move']), ('none', 0, True))
        # What it says now can be pressed.
        self.assertEqual(self.press(self.proof('link', booking), {'refund': 'none', 'amount_paise': 0})['code'], 'cancelled')

    def test_a_booking_that_cannot_be_cancelled(self):
        started = self.ruled(minutes_from_now(-1))
        held = self.ruled(local(5, '10:00'), paid=False, state='held')
        done = self.ruled(local(6, '10:00'))
        self.assertEqual(self.cancel_asked('master', done, 'provider')['code'], 'cancelled')
        for name, booking in (('started', started), ('held', held), ('cancelled', done)):
            for proof in PROOFS:
                with self.subTest(booking=name, proof=proof):
                    # And nothing of who did it, or that it was cancelled at all (RD-49).
                    self.assertEqual(self.nothing_changes(booking, self.proof(proof, booking), 'cancel_closed'), {})
        booking = self.ruled(local(7, '10:00'))
        for members in ({'lookup': 'code'}, {'self_cancel': False, 'lookup': 'code'}, {}):
            self.site(**members)
            for proof in PROOFS:
                with self.subTest(website=members, proof=proof):
                    self.assertEqual(self.nothing_changes(booking, self.proof(proof, booking), 'cancel_closed'), {})


class ReadsFixture(CustomerFixture):
    def link(self, booking, epoch=True):
        return self.web('api_booking_link', literal(booking['booking']) + '::uuid', literal(self.epoch if epoch is True else epoch) + '::uuid')

    def listed(self, grant, request=None, epoch=True):
        return self.web('api_booking_lookup_list', literal(self.page) + '::uuid', literal(grant), literal(self.epoch if epoch is True else epoch) +
                        '::uuid', literal(request) + '::uuid', 'NULL::timestamptz', 'NULL::integer', 'NULL::timestamptz', 'NULL::uuid')


class TheTwoReads(ReadsFixture):
    """The member `cancel` beside the booking's own facts: with a proof, only when it may be cancelled."""

    def test_both_say_what_cancelling_would_mean(self):
        booking = self.ruled(local(5, '10:00'))
        grant, offer = self.granted(), self.offer(booking)
        self.assertEqual((self.link(booking)['cancel'], self.listed(grant, booking['request'])['cancel']), (offer, offer))
        # Never in the list of bookings, nor for a booking this proof does not reach.
        self.assertNotIn('"cancel"', json.dumps(self.listed(grant)))
        self.assertEqual({name: value for name, value in self.listed(self.granted(phone='+919876543299'), booking['request']).items()
                          if name != 'server_now'}, {'booking': None})
        # Nor in the answer to a name and a number.
        named = self.web('api_booking_lookup_v3', literal(booking['number']), literal(PHONE), literal(self.epoch) + '::uuid') \
            if self.db.scalar("SELECT count(*) FROM pg_proc WHERE proname='api_booking_lookup_v3';") != '0' else {}
        self.assertNotIn('cancel', named)

    def test_not_offered_is_not_a_member_and_the_answer_is_as_before(self):
        booking = self.ruled(local(5, '10:00'))
        grant, with_offer = self.granted(), (self.link(booking), self.listed(self.granted(), booking['request']))
        self.site(lookup='code')
        for before, now in zip(with_offer, (self.link(booking), self.listed(grant, booking['request'])), strict=True):
            self.assertNotIn('cancel', now)
            same = lambda answer: {name: value for name, value in answer.items() if name not in ('cancel', 'server_now')}  # noqa: E731
            self.assertEqual(same(now), same(before))


class TheMoneyAfterwards(ReadsFixture):
    """The member `cancelled` (`booking_cancelled_money`, 088): what a cancelled booking says of its money, opened again."""

    def says(self, booking, expected):
        """Both proofs say the same; `expected` None: the member is not there at all."""
        for answer in (self.link(booking), self.listed(self.granted(), booking['request'])):
            self.assertNotIn('cancel', answer)
            self.assertEqual(answer.get('cancelled', 'no member'), 'no member' if expected is None else expected)

    def decided(self, booking, outcome):
        """The master closes the refund on the team's list."""
        self.db.sql("UPDATE appointment_system.booking_refund_items SET outcome=" + literal(outcome) +
                    ",closed_at=clock_timestamp(),closed_by='Synthetic' WHERE booking_id=" + literal(booking['booking']) + ';')

    def test_what_is_owed_then_what_came_back(self):
        booking = self.ruled(local(5, '10:00'))
        for answer in (self.link(booking), self.listed(self.granted(), booking['request'])):
            self.assertNotIn('cancelled', answer, 'a booking that stands says what cancelling would mean, not this')
        done = self.press(self.proof('link', booking))
        self.assertEqual({name: done[name] for name in FULL}, FULL)
        self.says(booking, FULL)  # exactly what the cancel answered
        self.assertNotIn('"cancelled":', json.dumps(self.listed(self.granted())), 'the list of bookings is as it was')
        self.refund_seen(booking, 20000)
        self.says(booking, {'refund': 'full', 'amount_paise': PAID - 20000})  # the rest is still to come
        self.refund_seen(booking, PAID)
        self.says(booking, {'refund': 'full', 'amount_paise': 0})  # "Your payment was already returned."

    def test_who_cancelled_makes_no_difference(self):
        """The master cancelled for the customer, or by the provider: the same words for the same money (RD-49)."""
        for day, asked_by, expected in ((5, 'visitor', FULL), (6, 'provider', FULL),
                                        (7, None, {'refund': 'talk', 'amount_paise': 0})):
            with self.subTest(asked_by=asked_by):
                booking = self.ruled(local(day, '10:00'))
                self.assertEqual(self.cancel_asked('master', booking, asked_by)['code'], 'cancelled')
                self.says(booking, expected)

    def test_no_refund_and_nothing_paid(self):
        late = self.ruled(minutes_from_now(300))
        self.assertEqual(self.press(self.proof('code', late), {'refund': 'none', 'amount_paise': 0})['code'], 'cancelled')
        self.says(late, {'refund': 'none', 'amount_paise': 0})
        # She gives something back all the same: the receipt says how much, and "no money back" is no longer said.
        self.refund_seen(late, 10000)
        self.says(late, None)
        for day, options in ((5, {'payment': 'direct', 'paid': False}), (6, {'paid': False})):
            with self.subTest(options):
                booking = self.ruled(local(day, '11:00'), **options)
                self.assertEqual(self.press(self.proof('link', booking), {'refund': 'nothing_paid', 'amount_paise': 0})['code'], 'cancelled')
                self.says(booking, {'refund': 'nothing_paid', 'amount_paise': 0})

    def test_what_the_team_decided(self):
        talk, none = {'refund': 'talk', 'amount_paise': 0}, {'refund': 'none', 'amount_paise': 0}
        for day, asked_by, outcome, expected in (
                (5, 'visitor', 'refund_made', FULL),      # not "returned" before Razorpay has said so
                (6, 'visitor', 'no_refund', talk),        # promised and not given: a person explains it
                (7, None, 'no_refund', none),
                (8, None, 'refund_made', None)):          # some of it, or all? Nobody told the website
            with self.subTest(asked_by=asked_by, outcome=outcome):
                booking = self.ruled(local(day, '10:00'))
                self.assertEqual(self.cancel_asked('master', booking, asked_by)['code'], 'cancelled')
                self.decided(booking, outcome)
                self.says(booking, expected)

    def test_a_website_without_the_setting_and_a_booking_cancelled_before(self):
        booking = self.ruled(local(5, '10:00'))
        self.assertEqual(self.press(self.proof('link', booking))['code'], 'cancelled')
        with_member = self.link(booking)
        for members in ({'lookup': 'code'}, {'self_cancel': False, 'lookup': 'code'}):
            with self.subTest(website=members):
                self.site(**members)
                now = self.link(booking)
                same = lambda answer: {name: value for name, value in answer.items() if name != 'server_now'}  # noqa: E731
                self.assertEqual(same(now) | {'cancelled': FULL}, same(with_member), 'nothing else is different')
                self.says(booking, None)
        self.site(self_cancel=True, lookup='code')
        self.says(booking, FULL)
        # As every booking cancelled before 088: nobody wrote down what it meant.
        self.db.sql('SET session_replication_role=replica;UPDATE appointment_system.staff_appointment_actions SET cancel_facts=NULL WHERE '
                    'booking_id=' + literal(booking['booking']) + ';')
        self.says(booking, None)


class AtTheSameMoment(CustomerFixture):
    """Real parallel sessions. `first` keeps its transaction, and its locks, open while `second` arrives."""

    def together(self, *calls):
        """Each (statement, role) from its own session, at once; the answers in their order."""
        answers = [None] * len(calls)

        def run(place, statement, role):
            answers[place] = self.db.value('SELECT ' + statement + ';', role=role)
        threads = [Thread(target=run, args=(place, *call)) for place, call in enumerate(calls)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        return answers

    def one_after_the_other(self, first, second, seconds=2):
        """`first` runs and holds everything for `seconds`; `second` starts meanwhile and has to wait for it."""
        kept, sleep = {}, 'SELECT pg_sleep(' + str(seconds) + ');'
        statement, role = first

        def run():
            kept['result'] = self.db.sql('BEGIN;SELECT ' + statement + ';' + sleep + 'COMMIT;', role=role)
        thread = Thread(target=run)
        thread.start()
        for _ in range(200):
            if self.db.scalar('SELECT count(*) FROM pg_stat_activity WHERE query=' + literal(sleep) + " AND state='active';") == '1':
                break
        else:
            self.fail('The first session never reached its wait.')
        started = datetime.now()
        answer = self.db.value('SELECT ' + second[0] + ';', role=second[1])
        waited = (datetime.now() - started).total_seconds()
        thread.join()
        first_answer = json.loads(next(line for line in kept['result'].stdout.splitlines() if line.startswith('{')))
        return first_answer, answer, waited

    def staff(self, name, *values, role='master'):
        session, _, client, place = self.holders[role]
        return ('appointment_system.' + name + '(' + ','.join(literal(value) for value in (session, client, place, *values)) + ')',
                PROVIDER if role == 'client_staff' else COMPANY)

    def masters_cancel(self, booking):
        return self.staff('studio_appointment_cancel', str(uuid4()), booking['claim'], 1, 'Cancelled from the room', 'provider')

    def masters_move(self, booking, starts, asked_by='visitor'):
        return self.staff('studio_appointment_reschedule', str(uuid4()), booking['claim'], 1, 'Moved from the room', starts, asked_by)

    def customers(self, booking, proof='link', **options):
        return self.cancelling(self.proof(proof, booking), **options), WEB

    def test_two_presses_of_one_button_and_two_open_pages(self):
        for turn in range(3):
            with self.subTest(turn=turn):
                booking, operation = self.ruled(local(5, '10:00')), str(uuid4())
                # The same button twice (one operation): one cancel, the same answer.
                answers = self.together(self.customers(booking, operation=operation), self.customers(booking, 'code', operation=operation))
                self.assertEqual(answers, [{'code': 'cancelled', 'revision': 2, 'email': True} | FULL] * 2)
                self.cancelled_once(booking)
                # Two pages, each with its own operation: one cancels, the other is told it is over.
                booking = self.ruled(local(6, '10:00'))
                answers = self.together(self.customers(booking), self.customers(booking, 'code'), self.customers(booking))
                self.assertEqual(sorted(answer['code'] for answer in answers), ['cancel_closed', 'cancel_closed', 'cancelled'])
                self.cancelled_once(booking)

    def test_the_master_and_the_customer(self):
        for turn in range(3):
            with self.subTest(turn=turn):
                booking = self.ruled(local(5, '10:00'))
                master, customer = self.together(self.masters_cancel(booking), self.customers(booking))
                by = {('cancelled', 'cancel_closed'): 'Synthetic', ('revision_changed', 'cancelled'): 'customer:online'}
                self.assertIn((master['code'], customer['code']), by)
                actor = self.last_action(booking)['actor']
                self.assertEqual(actor == 'customer:online', customer['code'] == 'cancelled')
                self.cancelled_once(booking, by=actor)
                self.forget(booking['booking'])
        # And forced, each first.
        booking = self.ruled(local(6, '10:00'))
        first, second, waited = self.one_after_the_other(self.masters_cancel(booking), self.customers(booking))
        self.assertEqual((first['code'], second), ('cancelled', {'code': 'cancel_closed'}))
        self.assertGreater(waited, 0.5)
        self.cancelled_once(booking, by=self.last_action(booking)['actor'])
        booking = self.ruled(local(7, '10:00'))
        first, second, waited = self.one_after_the_other(self.customers(booking), self.masters_cancel(booking))
        self.assertEqual((first['code'], second), ('cancelled', {'code': 'revision_changed'}))
        self.assertGreater(waited, 0.5)
        self.cancelled_once(booking)

    def test_a_move_and_a_cancel(self):
        # Moved first (a late move the customer asked for): the refund the page showed is gone, so nothing is cancelled.
        booking = self.ruled(minutes_from_now(300))
        shown = {'refund': 'none', 'amount_paise': 0}
        first, second, waited = self.one_after_the_other(self.masters_move(booking, local(5, '11:00')), self.customers(booking, shown=shown))
        self.assertEqual((first['code'], second['code'], second['booking_revision'], second['cancel']['free_move']),
                         ('rescheduled', 'cancel_changed', 2, False))
        self.assertGreater(waited, 0.5)
        self.assertEqual((self.row(booking)['state'], self.refund_item(booking)), ('confirmed', None))
        # Cancelled first: there is nothing left to move, and the old time is free.
        booking = self.ruled(local(6, '10:00'))
        first, second, _ = self.one_after_the_other(self.customers(booking), self.masters_move(booking, local(7, '10:00')))
        self.assertEqual((first['code'], second['code']), ('cancelled', 'revision_changed'))
        self.cancelled_once(booking)
        self.assertEqual(sorted(set(self.free_starts('asha', 6)) & {'10:00'}), ['10:00'])
        for turn in range(3):
            with self.subTest(turn=turn):
                booking = self.ruled(local(8, '10:00'))
                moved, cancelled = self.together(self.masters_move(booking, local(9, '10:00'), 'provider'), self.customers(booking))
                self.assertIn((moved['code'], cancelled['code']), {('rescheduled', 'cancel_changed'), ('revision_changed', 'cancelled')})
                self.assertEqual((self.row(booking)['state'], len(self.actions(booking))),
                                 ('cancelled' if cancelled['code'] == 'cancelled' else 'confirmed', 1))
                self.forget(booking['booking'])

    def test_the_deadline_passes_while_the_press_waits(self):
        booking = self.ruled(local(5, '10:00'))
        # The money ends in two seconds; somebody holds the booking for three.
        self.change(booking, starts_at="clock_timestamp()+interval '24 hours 2 seconds'",
                    ends_at="clock_timestamp()+interval '24 hours 45 minutes'")
        self.assertEqual(self.offer(booking)['refund'], 'full')
        holding = "(SELECT jsonb_build_object('held',b.revision) FROM appointment_system.bookings b WHERE id=" + literal(booking['booking']) + \
            ' FOR UPDATE)'
        _, answer, waited = self.one_after_the_other((holding, 'postgres'), self.customers(booking), seconds=4)
        self.assertGreater(waited, 1)
        self.assertEqual((answer['code'], answer['cancel']['refund'], answer['cancel']['amount_paise']), ('cancel_changed', 'none', 0))
        self.assertEqual((self.row(booking)['state'], self.actions(booking)), ('confirmed', []))

    def test_the_link_or_the_grant_ends_while_the_press_waits(self):
        for proof, ending, code in (
                ('link', 'UPDATE appointment_system.bookings SET link_epoch=link_epoch+1 WHERE id={booking}', 'link_unavailable'),
                ('code', "UPDATE appointment_system.bookings SET phone='+919876543299' WHERE id={booking}", 'booking_not_found')):
            with self.subTest(proof=proof):
                booking = self.ruled(local(5, '10:00'))
                ending = ending.format(booking=literal(booking['booking']))
                holding = "to_jsonb('{}'::text);WITH done AS (" + ending + " RETURNING 1) SELECT jsonb_build_object('changed',count(*)) FROM done"
                self.db.sql('ALTER TABLE appointment_system.bookings DISABLE TRIGGER USER;')
                try:
                    _, answer, waited = self.one_after_the_other((holding, 'postgres'), self.customers(booking, proof))
                finally:
                    self.db.sql('ALTER TABLE appointment_system.bookings ENABLE TRIGGER USER;')
                self.assertEqual(answer, {'code': code})
                self.assertGreater(waited, 0.5)
                self.assertEqual((self.row(booking)['state'], self.actions(booking)), ('confirmed', []))
                self.forget(booking['booking'])

    def test_the_freed_time_is_taken_by_somebody_else_at_the_same_moment(self):
        # The cancelled time is free the moment the cancel is saved, and only one of two takes it.
        booking = self.ruled(local(5, '10:00'))
        others = [self.book('asha', local(6 + place, '10:00')) for place in range(2)]
        self.assertEqual(self.press(self.proof('link', booking))['code'], 'cancelled')
        answers = self.together(*(self.masters_move(other, local(5, '10:00')) for other in others))
        self.assertEqual(sorted(answer['code'] for answer in answers), ['rescheduled', 'time_already_reserved'])


class WhileBookingIsOff(CustomerFixture):
    """Booking switched off for new customers: "My booking" stays open where customers cancel by themselves, alone."""

    def test_everything_of_my_booking_and_nothing_else(self):
        booking, other = self.ruled(local(5, '10:00')), self.ruled(local(6, '10:00'))
        self.switch(False)
        self.assertIs(self.web('my_booking_open'), True)
        self.page = self.context()
        self.assertEqual(self.db.scalar('SELECT activation_epoch FROM appointment_system.checkout_contexts WHERE id=' + literal(self.page) + ';'), NOBODY)
        limits = self.web('consume_booking_lookup_limits', literal(uuid4().hex * 2), 'NULL::uuid')
        self.assertIs(limits['allowed'], True)
        reads = TheTwoReads.link(self, booking, None), TheTwoReads.listed(self, self.granted(), booking['request'], None)
        self.assertEqual([read['cancel']['refund'] for read in reads], ['full', 'full'])
        for proof, each in zip(PROOFS, (booking, other)):
            with self.subTest(proof=proof):
                self.assertEqual(self.press(self.proof(proof, each), epoch=None)['code'], 'cancelled')
                self.cancelled_once(each)
        # The activation of the time before is refused, as it always was.
        self.assertIn('booking disabled', self.refused('consume_booking_lookup_limits', literal(uuid4().hex * 2), literal(self.epoch) + '::uuid'))

    def test_a_context_made_while_off_can_never_book(self):
        self.switch(False)
        made = self.context()
        lock = 'SELECT appointment_system.lock_phone_code_context(' + literal(made) + ');'  # the booking's own code, and checkout's
        for on in (False, True):
            self.switch(on)
            with self.subTest(booking_on=on):
                result = self.db.sql(lock, check=False)
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertRegex(result.stderr, 'booking (disabled|activation changed)')
                for admission in ('control_admission(' + literal(NOBODY) + '::uuid)',):
                    self.assertNotEqual(self.db.sql('SELECT appointment_system.' + admission + ';', check=False).returncode, 0)
                # An admission row of a checkout, which every booking needs, cannot be written under it either.
                refused = self.db.sql('INSERT INTO appointment_system.checkout_admissions(request_id,context_id,receipt_digest,request_fingerprint,'
                                      'outcome,activation_epoch) VALUES(gen_random_uuid(),' + literal(made) + ",'" + 'b' * 64 + "','" + 'c' * 64 +
                                      "','committed'," + literal(NOBODY) + ');', check=False)
                self.assertNotEqual(refused.returncode, 0)
        # "My booking" itself asks the page for a new one once booking is on again.
        self.assertEqual(self.db.value('SELECT appointment_system.lock_my_booking_context(' + literal(made) + ');'), {'code': 'context_expired'})
        self.assertEqual(self.db.value('SELECT appointment_system.lock_my_booking_context(' + literal(self.page) + ');')['code'], 'ok')
        self.switch(False)
        self.assertEqual(self.db.value('SELECT appointment_system.lock_my_booking_context(' + literal(made) + ');')['code'], 'ok')
        self.assertEqual(self.db.value('SELECT appointment_system.lock_my_booking_context(' + literal(self.page) + ');'), {'code': 'context_expired'})
        self.assertEqual(self.db.value('SELECT appointment_system.lock_my_booking_context(gen_random_uuid());'), {'code': 'context_expired'})

    def test_a_website_where_customers_do_not_cancel_stays_shut(self):
        booking = self.ruled(local(5, '10:00'))
        shut = [('consume_booking_lookup_limits', literal(uuid4().hex * 2), 'NULL::uuid'),
                ('api_booking_link', literal(booking['booking']) + '::uuid', 'NULL::uuid')]
        for members in ({'lookup': 'code'}, {'self_cancel': False, 'lookup': 'code'}, {}):
            self.site(**members)
            for on in (True, False):
                self.switch(on)
                with self.subTest(website=members, booking_on=on):
                    self.assertIs(self.web('my_booking_open'), False)
                    for call in shut:
                        self.assertIn('lookup admission unavailable', self.refused(*call))
                    refused = self.db.sql('SELECT ' + self.cancelling(self.proof('link', booking), epoch=None) + ';', role=WEB, check=False)
                    self.assertIn('lookup admission unavailable', refused.stderr)
            self.assertIn('booking disabled', self.refused('api_create_context', 'gen_random_uuid()', literal(uuid4().hex * 2), "'v1'", "'k1'"))
        self.assertEqual(self.row(booking)['state'], 'confirmed')

    def test_a_shut_down_setting_still_lets_nobody_in_without_an_activation_while_on(self):
        # Booking on, `self_cancel` on: a request that names no activation is admitted to "My booking" only.
        booking = self.ruled(local(5, '10:00'))
        for name, first in (('consume_booking_lookup_limits', literal(uuid4().hex * 2)), ('api_booking_link', literal(booking['booking']) + '::uuid')):
            with self.subTest(function=name):
                self.assertTrue(self.web(name, first, 'NULL::uuid'))
                self.assertTrue(self.web(name, first, literal(self.epoch) + '::uuid'))
                self.assertIn('booking activation changed', self.refused(name, first, 'gen_random_uuid()'))


class TheCodeWhileBookingIsOff(LookupFixture):
    """The one-time code itself, sent and checked while booking is switched off, on a page context made then."""

    def test_start_resend_check_list_and_cancel(self):
        self.change('lookup', value='code')
        self.change('self_cancel', value=True)
        before = self.context()
        self.addCleanup(self.db.sql, 'UPDATE appointment_system.control_product_state SET enabled=true,requested_enabled=true;')
        self.db.sql('UPDATE appointment_system.control_product_state SET enabled=false,requested_enabled=false;')
        page = str(uuid4())
        self.db.value('SELECT to_jsonb(appointment_system.api_create_context(' + literal(page) + '::uuid,' + literal(uuid4().hex * 2) +
                      ",'v1','k1'));", role=WEB)
        # A page of the time before asks for a new context; a booking's own code cannot be asked for from either.
        self.assertEqual(self.lookup_start(before), {'code': 'context_expired'})
        for context in (before, page):
            with self.assertRaisesRegex(AssertionError, 'booking (disabled|activation changed)'):
                self.start(context)
        sent = self.lookup_start(page)
        self.assertEqual((sent['code'], sent['channel']), ('code_sent', 'sms'))
        self.assertEqual(self.claim()['kind'], 'lookupCode')  # it is really sent: the lanes do not ask the booking switch
        self.back(sent['challenge'])
        self.assertEqual(self.lookup_resend(page, sent['challenge'])['code'], 'code_sent')
        self.assertTrue(self.lookup_key(page, sent['challenge']))
        self.assertEqual(self.lookup_check(page, sent['challenge'], WRONG)['code'], 'code_wrong')
        grant = hexed(str(uuid4()))
        self.assertEqual(self.lookup_check(page, sent['challenge'], CODE2, grant=grant)['code'], 'verified')
        reference = self.request_of(self.first)
        self.epoch = None  # booking is off: the request was let in under no activation
        read = self.lookup_list(page, grant, reference)
        self.assertEqual((read['booking']['state'], read['cancel']['refund']), ('confirmed', 'nothing_paid'))
        call = lambda operation: self.db.value(  # noqa: E731
            'SELECT appointment_system.api_booking_cancel(' + literal(operation) + '::uuid,NULL,NULL,' + literal(page) + '::uuid,' + literal(grant) +
            ',' + literal(reference) + '::uuid,1,' + "'nothing_paid',0,NULL);", role=WEB)
        operation = str(uuid4())
        done = call(operation)
        self.assertEqual((done['code'], done['refund'], done['amount_paise']), ('cancelled', 'nothing_paid', 0))
        self.assertEqual(call(operation), done)
        self.assertNotIn('cancel', self.lookup_list(page, grant, reference))


class Switch:
    """The website's booking switch as the application reads it (`projection_reader`)."""

    def __init__(self, epoch):
        self.enabled, self.epoch = True, epoch

    async def read(self):
        return {'enabled': self.enabled, 'activation_epoch': self.epoch}


class EndToEnd(CustomerFixture):
    """The whole application on the web login: the page, its context cookie, the two proofs and the cancel."""
    provider_copy = 'resource'

    def setUp(self):
        super().setUp()
        self.db.sql('TRUNCATE appointment_system.request_limits;')
        self.links, self.codes, self.reader = link_keys(), code_keys(), Switch(self.epoch)
        self.client = self.app()

    def app(self):
        app = create_application(IsolatedStore(self.db, WEB), booking_settings(environment()), verified_client_address=lambda request: '203.0.113.9',
                                 projection_reader=self.reader, phone_code_keys=self.codes, booking_link_keys=self.links)
        client = TestClient(app, base_url=ORIGIN, raise_server_exceptions=False)
        client.headers['Origin'] = ORIGIN
        return client

    def opened(self):
        """A page: its context cookie, and the context's id for the grant below."""
        before = set(self.db.value("SELECT coalesce(jsonb_agg(id),'[]'::jsonb) FROM appointment_system.checkout_contexts;"))
        answer = self.client.post('/api/checkout-context', json={})
        self.assertEqual(answer.status_code, 200, answer.text)
        made, = set(self.db.value("SELECT coalesce(jsonb_agg(id),'[]'::jsonb) FROM appointment_system.checkout_contexts;")) - before
        self.page = made
        return made

    def ruled(self, *arguments, **options):
        """A booking with what its receipt reads: her seller details, frozen at checkout, and its payment order."""
        booking = super().ruled(*arguments, **options)
        seller = next(provider['seller'] for provider in document('staff_discretion')['providers'] if provider['id'] == 'asha')
        self.change(booking, service_snapshot='service_snapshot||' + literal(
            {'facts_version': 2, 'seller': seller, 'resource_name': 'Asha', 'display_duration': True}) + '::jsonb')
        self.db.sql(
            'INSERT INTO appointment_system.payment_orders(booking_id,merchant_id,mode,credential_version,provider_order_id,state,'
            "attempted_at,resolution,resolved_at) SELECT id,'SyntheticMerchant','test','v1','order_'||left(replace(id::text,'-',''),14),"
            "'ready',created_at,'confirmed',created_at FROM appointment_system.bookings WHERE id=" + literal(booking['booking']) + ';')
        return booking

    def with_code(self, booking):
        """A grant as the page holds it: its value, whose keyed digest the database keeps."""
        grant = uuid4().hex * 2
        digest = self.granted()
        self.db.sql('UPDATE appointment_system.phone_code_grants SET digest=' + literal(self.codes.grant_digest(self.page, grant)) +
                    ' WHERE digest=' + literal(digest) + ';')
        self.addCleanup(self.db.sql, 'DELETE FROM appointment_system.phone_code_grants WHERE context_id=' + literal(self.page) + ';')
        return {'grant': grant, 'request_id': booking['request']}

    def send(self, proof, offer, **changes):
        body = {'operation_id': str(uuid4()), 'revision': 1, 'refund': offer['refund'], 'amount_paise': offer['amount_paise']} | proof | changes
        return self.client.post(CANCEL, json=body)

    def test_read_then_press_with_each_proof(self):
        self.opened()
        bookings = iter([self.ruled(local(day, '10:00')) for day in (5, 6, 7, 8)])  # all made while booking is on
        for on in (True, False):
            self.switch(on)
            self.reader.enabled = on
            if not on:
                self.opened()
            for kind in PROOFS:
                booking = next(bookings)
                self.db.sql('TRUNCATE appointment_system.request_limits;')  # each walk is one customer's; ten requests a minute
                with self.subTest(proof=kind, booking_on=on):
                    if kind == 'link':
                        proof = {'token': self.links.token(booking['booking'], 1)}
                        read = self.client.post(LINK, json=proof)
                    else:
                        proof = self.with_code(booking)
                        read = self.client.post(LOOKUP_PATHS['list'], json=proof)
                    self.assertEqual(read.status_code, 200, read.text)
                    offer = read.json()['cancel']
                    self.assertEqual((offer['refund'], offer['amount_paise'], read.json()['receipt']['booking_revision']), ('full', PAID, 1))
                    operation = str(uuid4())
                    for _ in range(2):
                        done = self.send(proof, offer, operation_id=operation)
                        self.assertEqual((done.status_code, done.json()), (200, {'code': 'cancelled', 'revision': 2, 'email': True} | FULL))
                        self.assertIn('no-store', done.headers['cache-control'])
                    again = self.client.post(LINK if kind == 'link' else LOOKUP_PATHS['list'], json=proof)
                    self.assertEqual((again.json()['receipt']['appointment_state'], 'cancel' in again.json()), ('cancelled', False))
                    # Opened again, it says what comes back, as the cancel did (nothing of it was said before).
                    self.assertEqual(again.json()['cancelled'], FULL)
                    self.assertEqual((self.send(proof, offer).status_code, self.send(proof, offer).json()), (409, {'code': 'cancel_closed'}))
                    self.cancelled_once(booking)

    def test_forged_links_and_other_people_s_codes(self):
        self.opened()
        mine, theirs = self.ruled(local(5, '10:00'), phone='+919876543299'), self.ruled(local(6, '10:00'))
        token = self.links.token(theirs['booking'], 1)
        unavailable = (404, {'code': 'link_unavailable', 'message': 'This link no longer opens a booking.'})
        for forged in (changed(token), token.replace('.k1.', '.k2.'), self.links.token(str(uuid4()), 1), self.links.token(theirs['booking'], 2),
                       # my signature on their booking
                       '.'.join((*token.split('.')[:3], self.links.token(mine['booking'], 1).split('.')[3])), 'l1.k1', 'x'):
            with self.subTest(token=forged[:12]):
                answer = self.send({'token': forged}, FULL)
                self.assertEqual((answer.status_code, answer.json()), unavailable)
        mine_only = self.with_code(theirs)  # a grant for PHONE, theirs is PHONE's; `mine` has another number
        answer = self.send(mine_only | {'request_id': mine['request']}, FULL)
        self.assertEqual((answer.status_code, answer.json()), (404, {'code': 'booking_not_found'}))
        # The same grant from another page.
        self.client.cookies.clear()
        self.opened()
        answer = self.send(mine_only, FULL)
        self.assertEqual((answer.status_code, answer.json()), (410, {'code': 'lookup_expired'}))
        for booking in (mine, theirs):
            self.assertEqual((self.row(booking)['state'], self.actions(booking)), ('confirmed', []))

    def test_what_changed_meanwhile_is_answered_with_the_new_facts(self):
        self.opened()
        booking = self.ruled(local(5, '10:00'))
        self.assertEqual(self.moved('master', booking, local(6, '10:00'), 'provider')['code'], 'rescheduled')
        answer = self.send({'token': self.links.token(booking['booking'], 1)}, FULL)
        self.assertEqual((answer.status_code, set(answer.json())), (409, {'code', 'cancel', 'booking_revision'}))
        now = answer.json()
        done = self.send({'token': self.links.token(booking['booking'], 1)}, now['cancel'], revision=now['booking_revision'])
        self.assertEqual((done.status_code, done.json()['revision']), (200, 3))

    def test_the_limits_count_every_press(self):
        self.opened()
        booking = self.ruled(local(5, '10:00'))
        counted = "SELECT coalesce(sum(attempts),0) FROM appointment_system.request_limits WHERE scope='booking_lookup_quarter_hour';"
        before = int(self.db.scalar(counted))
        for _ in range(3):  # a wrong link counts as a right one does
            self.assertEqual(self.send({'token': changed(self.links.token(booking['booking'], 1))}, FULL).status_code, 404)
        self.assertEqual(int(self.db.scalar(counted)), before + 3)
        self.db.sql("UPDATE appointment_system.request_limits SET attempts=60 WHERE scope='booking_lookup_quarter_hour';")
        answer = self.send({'token': self.links.token(booking['booking'], 1)}, FULL)
        self.assertEqual((answer.status_code, answer.json()['code']), (429, 'please_wait'))
        self.assertGreaterEqual(int(answer.headers['retry-after']), 1)
        self.assertEqual(self.row(booking)['state'], 'confirmed')

    def test_another_website_or_no_page_at_all(self):
        booking = self.ruled(local(5, '10:00'))
        proof = {'token': self.links.token(booking['booking'], 1)}
        answer = self.send(proof, FULL)
        self.assertEqual((answer.status_code, answer.json()), (403, {'code': 'context_expired'}))
        self.opened()
        for origin in ('https://elsewhere.example', 'null'):
            self.client.headers['Origin'] = origin
            answer = self.send(proof, FULL)
            self.assertEqual((answer.status_code, answer.json()['code']), (403, 'access_unavailable'))
        del self.client.headers['Origin']
        self.assertEqual(self.send(proof, FULL).status_code, 403)
        self.assertEqual(self.row(booking)['state'], 'confirmed')

    def test_a_website_without_the_setting_answers_as_before(self):
        booking = self.ruled(local(5, '10:00'))
        self.opened()
        self.site(lookup='code')
        proof = {'token': self.links.token(booking['booking'], 1)}
        read = self.client.post(LINK, json=proof)
        self.assertEqual((read.status_code, 'cancel' in read.json()), (200, False))
        self.assertEqual((self.send(proof, FULL).status_code, self.send(proof, FULL).json()), (409, {'code': 'cancel_closed'}))
        self.switch(False)
        self.reader.enabled = False
        client = self.client = self.app()
        for path in (LINK, CANCEL, *LOOKUP_PATHS.values(), '/api/checkout-context'):
            with self.subTest(path=path):
                answer = client.post(path, json=proof)
                self.assertEqual((answer.status_code, answer.content), (404, b'{"code":"page_unavailable"}'))
        self.assertEqual(self.row(booking)['state'], 'confirmed')
