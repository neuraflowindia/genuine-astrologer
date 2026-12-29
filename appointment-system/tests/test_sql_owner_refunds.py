"""`owner_refunds` on a real database (2.0.0-rc.7, 094; contract `docs/room-plug.md` §15.2, §15.3), all invented.

1. Off, left out, or with a key that lacks `payments.see`, or a team member's key: every read, cancel and closing answers
   as it did before 094.
2. On: a client owner's key reads the refunds to make, the payment cases and the whole meaning of a cancellation exactly
   as the master does, closes them, and cancels before the start, saying whether the customer or the person booked asked.
3. What stays the master's: the other answers to who asked, the bookings of more than 30 days ago, the payment accounts
   and connections, and the setting itself.
4. The setting is read at every request: switched off, the same key is refused at once.
5. The email and the messages about a cancellation tell the person booked, too, that everything is owed, where the words
   ask for it (`message_email_payload`, `queue_format3_booking`).
"""
from uuid import uuid4

from tools.checks.sql_target import literal
from .plug_fixtures import lease
from .test_sql_booking_cancel import CustomerFixture
from .test_sql_cancellation_rule import CANCEL_ANSWER, PAID, RULE, RuleFixture
from .test_sql_days_off import local, minutes_from_now
from .test_sql_plug_leases import ALL, PlugFixture


class RefundFixture(RuleFixture):
    CLEAN = 'DELETE FROM appointment_system.payment_cases;'

    def setUp(self):
        super().setUp()
        self.addCleanup(self.db.sql, self.CLEAN)

    def works(self, on=True):
        """The website with the setting on, off or (None) left out."""
        self.site(**({} if on is None else {'owner_refunds': on}))

    def key(self, *features, role='client_owner', name='other'):
        """A second key of these features, under `name`."""
        self.holders[name] = lease(self.db, role=role, features=features, provider='asha' if role == 'client_staff' else None)
        return name

    def case(self, booking, reason='additional_payment'):
        payment = self.db.scalar('SELECT payment_id FROM appointment_system.accepted_payments WHERE booking_id=' +
                                 literal(booking['booking']) + ';')
        case = str(uuid4())
        self.db.sql('INSERT INTO appointment_system.payment_cases(id,booking_id,event_key,reason) VALUES(' + literal(case) + ',' +
                    literal(booking['booking']) + ',' + literal(payment + ':' + reason) + ',' + literal(reason) + ');')
        return case

    def owed(self, days=5):
        """A booking whose cancellation owes its fee: a refund to make."""
        booking = self.ruled(local(days, '10:00'))
        self.assertEqual(self.cancel_asked('master', booking, 'provider')['code'], 'cancelled')
        return booking

    def items(self, role, *kinds):
        return [item for item in self.call(role, 'studio_site_state')['items'] if item['kind'] in kinds]

    def close(self, role, booking, outcome='refund_made'):
        return self.call(role, 'plug_refund_close', str(uuid4()), booking['request'], outcome)

    def kept(self, role, case, revision=0):
        return self.call(role, 'studio_inbox_payment_kept', str(uuid4()), 'payment:' + case, revision, 'Kept, as agreed')

    def unchanged(self, booking):
        row = self.row(booking)
        self.assertEqual((row['state'], row['revision']), ('confirmed', 1))


class AsBefore(RefundFixture):
    def test_nothing_changes_where_it_is_not_on_or_not_for_this_key(self):
        rows = [(on, 'client_owner') for on in (False, None)] + [(True, self.key('bookings.see', 'bookings.change')),
                                                                 (True, 'client_staff')]
        for on, role in rows:
            with self.subTest(on=on, role=role):
                self.works(on)
                owed = self.owed()
                paid = self.ruled(local(6, '10:00'))
                case = self.case(paid)
                self.assertEqual(self.items(role, 'refund_to_make', 'payment_case'), [])
                if role != 'client_staff':
                    self.assertIsNone(self.call(role, 'plug_payments', None)['to_do'])
                    self.assertEqual(self.close(role, owed), {'code': 'item_unavailable'})
                self.assertIsNone(self.refund_item(owed)['outcome'])
                ahead = self.ruled(local(7, '10:00'))
                detail = self.detail(role, ahead)
                self.assertEqual((detail['can_cancel'], set(detail['cancellation'])),
                                 (False, {'rule', 'hours', 'full_until', 'free_move'}))
                self.assertEqual(self.cancel(role, ahead), {'code': 'cancel_not_started'})
                self.assertEqual(self.cancel_asked(role, ahead, 'visitor'), {'code': 'not_allowed'})
                self.unchanged(ahead)
                begun = self.ruled(minutes_from_now(-90))
                self.assertEqual(set(self.cancel(role, begun)), CANCEL_ANSWER)
                self.assertNotIn('cancellation', self.detail(role, begun))
                self.db.sql('DELETE FROM appointment_system.payment_cases WHERE id=' + literal(case) + ';')
                for booking in (owed, paid, ahead, begun):
                    self.forget(booking['booking'])

    def test_a_team_member_s_key_never_works_them_whatever_it_holds(self):
        self.works()
        self.key('payments.see', 'bookings.see', 'bookings.change', role='client_staff', name='client_staff')
        self.owed()
        self.assertEqual(self.items('client_staff', 'refund_to_make'), [])
        self.assertFalse(self.detail('client_staff', self.ruled(local(6, '10:00')))['can_cancel'])


class WorksThem(RefundFixture):
    def test_she_sees_exactly_the_refunds_to_make_and_the_cases_the_master_sees(self):
        self.works()
        self.owed()
        self.case(self.ruled(local(6, '10:00')))
        self.db.sql('SET session_replication_role=replica;DELETE FROM appointment_system.provider_payment_accounts;'
                    "INSERT INTO appointment_system.provider_payment_accounts(provider_id,merchant_id,mode,state) "
                    "VALUES('meera','SyntheticMeera','test','waiting');")
        self.addCleanup(self.db.sql, 'SET session_replication_role=replica;DELETE FROM appointment_system.provider_payment_accounts;')
        for name in ('client_owner', self.key('payments.see')):
            with self.subTest(key=name):
                seen = self.items(name, 'refund_to_make', 'payment_case')
                self.assertEqual(seen, self.items('master', 'refund_to_make', 'payment_case'))
                self.assertEqual(sorted(item['kind'] for item in seen), ['payment_case', 'refund_to_make'])
                self.assertEqual(self.call(name, 'plug_payments', None)['to_do'], self.call('master', 'plug_payments', None)['to_do'])
                # The team's own: a payment account that is not ready, the money of the whole website.
                self.assertEqual(self.items(name, 'payment_account', 'google', 'direct_unguarded'), [])
                self.assertNotIn('figures', self.call(name, 'studio_site_state'))
        self.assertEqual([item['kind'] for item in self.items('master', 'payment_account')], ['payment_account'])

    def test_she_closes_a_refund_to_make_once(self):
        self.works()
        for day, outcome in ((5, 'refund_made'), (6, 'no_refund')):
            with self.subTest(outcome=outcome):
                booking = self.owed(day)
                closed = self.close('client_owner', booking, outcome)
                self.assertEqual((closed['code'], closed['outcome']), ('refund_closed', outcome))
                item = self.refund_item(booking)
                self.assertEqual((item['outcome'], item['closed_by'].split(':')[0]), (outcome, 'company'))
                self.assertEqual(self.close('client_owner', booking, outcome)['closed_at'], closed['closed_at'])
                self.assertEqual(self.close('client_owner', booking, 'no_refund' if outcome == 'refund_made' else 'refund_made'),
                                 {'code': 'request_conflict'})
        self.assertEqual(self.items('client_owner', 'refund_to_make'), [])

    def test_she_closes_a_payment_case_as_kept_once(self):
        self.works()
        case = self.case(self.ruled(local(5, '10:00')))
        self.assertEqual(len(self.items('client_owner', 'payment_case')), 1)
        self.assertEqual(self.kept('client_owner', case), {'code': 'payment_kept', 'revision': 1})
        self.assertEqual(self.items('client_owner', 'payment_case'), [])
        self.assertNotIn('revision', self.kept('client_owner', case), 'closed once')

    def test_she_reads_what_a_cancellation_means_as_the_master_does(self):
        self.works()
        for name, booking in (('early', self.ruled(local(5, '10:00'))), ('late', self.ruled(minutes_from_now(300))),
                              ('over', self.ruled(minutes_from_now(-90))), ('no rule', self.book('asha', local(8, '10:00')))):
            with self.subTest(name):
                hers, masters = (self.detail(role, booking) for role in ('client_owner', 'master'))
                self.assertEqual(hers.get('cancellation'), masters.get('cancellation'))
                self.assertEqual('if_customer' in hers.get('cancellation', {}), name != 'no rule')
                self.assertTrue(hers['can_cancel'])
        old = self.ruled(minutes_from_now(-(30 * 24 * 60 + 120)))
        self.assertEqual((self.detail('client_owner', old)['can_cancel'], self.detail('master', old)['can_cancel']), (False, True))
        gone = self.owed(9)
        self.assertEqual(self.detail('client_owner', gone)['cancellation'], self.detail('master', gone)['cancellation'])
        self.assertEqual(self.detail('client_owner', gone)['cancellation']['asked_by'], 'provider')

    def test_she_cancels_before_the_start_as_the_master_does(self):
        self.works()
        for number, (asked_by, starts) in enumerate((('visitor', lambda: local(5, '10:00')), ('provider', lambda: local(5, '10:00')),
                                                     ('visitor', lambda: minutes_from_now(300)), ('provider', lambda: minutes_from_now(300)),
                                                     (None, lambda: minutes_from_now(-90)), ('provider', lambda: minutes_from_now(-90)))):
            with self.subTest(asked_by=asked_by, number=number):
                answers, saved = [], []
                for role in ('master', 'client_owner'):
                    booking, operation = self.ruled(starts()), str(uuid4())
                    answers.append([self.cancel_asked(role, booking, asked_by, operation=operation) for _ in range(2)])
                    action = self.last_action(booking)
                    saved.append((action['asked_by'], action['cancel_facts'], self.refund_item(booking)['cause'],
                                  self.cancel_emails(booking), self.row(booking)['state']))
                    # The same operation, naming somebody else, is another request.
                    self.assertEqual(self.cancel_asked(role, booking, 'visitor' if asked_by != 'visitor' else 'provider', operation=operation),
                                     {'code': 'request_conflict'})
                    self.forget(booking['booking'])
                self.assertEqual(answers[1], answers[0])
                self.assertEqual(answers[1][0]['code'], 'cancelled')
                self.assertIn('verdict', answers[1][0])
                self.assertEqual(saved[1], saved[0])

    def test_before_the_start_she_says_who_asked_and_only_the_two(self):
        self.works()
        booking = self.ruled(local(5, '10:00'))
        self.assertEqual(self.cancel('client_owner', booking), {'code': 'invalid_change'})
        for word in ('client', 'support'):
            self.assertEqual(self.cancel_asked('client_owner', booking, word), {'code': 'not_allowed'})
        self.assertEqual(self.cancel_asked('client_owner', booking, 'someone'), {'code': 'invalid_change'})
        self.unchanged(booking)
        # The master still may leave it open.
        self.assertEqual(self.cancel('master', booking)['verdict'], 'ask_who')

    def test_an_old_booking_and_another_s_stay_as_they_were(self):
        self.works()
        old = self.ruled(minutes_from_now(-(30 * 24 * 60 + 120)))
        self.assertEqual(self.cancel_asked('client_owner', old, 'provider'), {'code': 'cancel_too_late'})
        self.unchanged(old)

    def test_a_booking_paid_in_person_is_cancelled_before_the_start_too(self):
        self.works()
        booking = self.book('asha', local(5, '10:00'))
        answer = self.cancel_asked('client_owner', booking, 'provider')
        self.assertEqual((answer['code'], answer.get('verdict')), ('cancelled', None))
        self.assertIsNone(self.refund_item(booking))

    def test_switched_off_the_same_key_is_refused_at_once(self):
        self.works()
        owed, ahead = self.owed(), self.ruled(local(6, '10:00'))
        self.assertEqual(len(self.items('client_owner', 'refund_to_make')), 1)
        self.works(False)
        self.assertEqual(self.items('client_owner', 'refund_to_make'), [])
        self.assertEqual(self.close('client_owner', owed), {'code': 'item_unavailable'})
        self.assertEqual(self.cancel_asked('client_owner', ahead, 'provider'), {'code': 'not_allowed'})
        self.unchanged(ahead)

    def test_an_ended_lease_works_nothing(self):
        self.works()
        booking, case = self.owed(), self.case(self.ruled(local(6, '10:00')))
        self.db.sql('UPDATE appointment_system.plug_leases SET ended_at=clock_timestamp(),ended_reason=\'expired\' WHERE role=' + literal('client_owner') + ';')
        scope = self.db.value('SELECT appointment_system.staff_scope(' + ','.join(
            literal(self.holders['client_owner'][place]) for place in (0, 2, 3)) + ');')
        self.assertIsNone(scope)
        for refused in (self.call('client_owner', 'studio_site_state'), self.close('client_owner', booking),
                        self.kept('client_owner', case)):
            self.assertEqual(refused, {'code': 'access_unavailable'})
        self.assertIsNone(self.refund_item(booking)['outcome'])


class WhoReaches(RefundFixture):
    def test_the_rule_row_by_row(self):
        for on in (True, False, None):
            self.works(on)
            for role, features, works in (('client_owner', ['payments.see'], True), ('client_owner', ['bookings.see', 'payments.see'], True),
                                          ('client_owner', ['bookings.see'], False), ('client_owner', [], False), ('client_owner', None, False),
                                          ('client_staff', ['payments.see'], False), ('master', None, False), ('master', ['payments.see'], False)):
                with self.subTest(on=on, role=role, features=features):
                    found = self.db.scalar('SELECT appointment_system.plug_refunds(' + literal(role) + ',' + (
                        'NULL' if features is None else literal('{' + ','.join(features) + '}')) + '::text[]);')
                    self.assertEqual(found, 't' if works and on is True else 'f')

    def test_no_login_reaches_the_three_new_functions(self):
        reach = self.db.value(
            "SELECT jsonb_object_agg(p.proname,(SELECT coalesce(jsonb_agg(r.rolname ORDER BY r.rolname),'[]'::jsonb) FROM pg_roles r "
            "WHERE r.rolname<>'appointment_system_owner' AND NOT r.rolsuper AND has_function_privilege(r.oid,p.oid,'EXECUTE'))) "
            "FROM pg_proc p WHERE p.pronamespace='appointment_system'::regnamespace AND p.proname IN ('plug_refunds','refund_scope',"
            "'enquiry_notice_address','staff_scope','message_email_payload','queue_format3_booking');")
        self.assertEqual(len(reach), 6)
        self.assertEqual({name: who for name, who in reach.items() if who}, {})

    def test_the_room_is_told_whether_it_is_on(self):
        for on in (True, False, None):
            with self.subTest(on=on):
                self.works(on)
                facts = self.db.value('SELECT appointment_system.plug_hello_facts();', role='abs_company')
                self.assertIs(facts['owner_refunds'], on is True)

    def test_a_client_s_screens_never_show_it_and_cannot_change_it(self):
        self.works()
        spec = self.db.value('SELECT appointment_system.current_business();')
        self.assertIs(spec['owner_refunds'], True)
        self.assertNotIn('owner_refunds', self.db.value('SELECT appointment_system.plug_settings_projection(' + literal(spec) + '::jsonb);'))
        merged = self.db.value('SELECT appointment_system.plug_settings_merge(' + literal(spec) + '::jsonb,' +
                               literal({'owner_refunds': False, 'notice_minutes': 60}) + '::jsonb,false);')
        self.assertEqual((merged['owner_refunds'], merged['notice_minutes']), (True, 60))


class TheDoor(PlugFixture):
    """`plug_open`: `payments.done` from a client's key, and what the answer says of it."""
    def setUp(self):
        super().setUp()
        before = self.db.scalar('SELECT policy_version FROM appointment_system.intake_settings;')
        self.addCleanup(self.db.sql, 'UPDATE appointment_system.intake_settings SET policy_version=' + literal(before) + ' WHERE singleton;')

    def document_with(self, on):
        """This website's saved settings, with the setting on, off or (None) left out."""
        spec = literal(self.document | ({} if on is None else {'owner_refunds': on})) + '::jsonb'
        self.db.sql('INSERT INTO appointment_system.booking_policies(version,specification) VALUES(appointment_system.settings_digest(' +
                    spec + '),' + spec + ') ON CONFLICT DO NOTHING;UPDATE appointment_system.intake_settings SET policy_version='
                    'appointment_system.settings_digest(' + spec + ') WHERE singleton;')

    def ask(self, **given):
        return self.open(action='payments.done', operation=str(uuid4()), sid=self.fresh(), digest=self.fresh(), **given)

    @staticmethod
    def fresh():
        return uuid4().hex + uuid4().hex

    def test_the_row_of_the_catalogue_opens_only_while_the_setting_is_on(self):
        self.db.sql('UPDATE appointment_system.plug_state SET writes_per_minute=600;')
        for on in (True, False, None):
            self.document_with(on)
            for name, given, code in (('owner', {'grants': ALL}, 'ok'), ('owner, payments only', {'grants': ['payments.see']}, 'ok'),
                                      ('owner without payments', {'grants': ['bookings.see']}, 'not_allowed'),
                                      ('team member', {'role': 'client_staff', 'provider': 'asha', 'grants': ALL}, 'not_allowed')):
                with self.subTest(on=on, key=name):
                    answer = self.ask(**given)
                    self.assertEqual(answer['code'], code if on is True else 'not_allowed')
                    self.assertEqual(answer.get('refunds'), True if answer['code'] == 'ok' else None)
            self.assertEqual(self.master(action='payments.done', operation=str(uuid4()))['code'], 'ok')

    def test_every_other_action_says_it_too_and_only_then(self):
        for on in (True, False, None):
            self.document_with(on)
            for name, given, expected in (('owner', {'grants': ALL}, on is True), ('owner without payments', {'grants': ['bookings.see']}, False),
                                          ('team member', {'role': 'client_staff', 'provider': 'asha', 'grants': ALL}, False)):
                with self.subTest(on=on, key=name):
                    answer = self.open(sid=self.fresh(), digest=self.fresh(), **given)
                    self.assertEqual((answer['code'], answer.get('refunds', False)), ('ok', expected))
            self.assertNotIn('refunds', self.master())


class WhatIsWritten(CustomerFixture):
    """The cancellation as the person booked is told it."""
    WORDS = ('cancelled', 'cancelledTeacher')

    def pack(self, *with_refund):
        words = {'digest': 'b' * 64, 'kinds': [{'id': kind, 'states': ['refund'] if kind in with_refund else [], 'channels': ['whatsapp', 'email']}
                                               for kind in self.WORDS]}
        self.db.sql('SET session_replication_role=replica;DELETE FROM appointment_system.message_packs WHERE revision=901;INSERT INTO '
                    'appointment_system.message_packs(revision,digest,pack,loaded_at,reason) VALUES(901,' + literal('b' * 64) + ',' +
                    literal(words) + "::jsonb,clock_timestamp(),'Synthetic pack');")
        self.addCleanup(self.db.sql, 'DELETE FROM appointment_system.message_packs WHERE revision=901;')

    def states(self, booking):
        """The state of each cancellation message and email: (to the customer, to the person booked)."""
        messages = self.db.value("SELECT jsonb_object_agg(recipient,message_state) FROM appointment_system.message_jobs WHERE "
                                 "channel='whatsapp' AND kind IN ('cancelled','cancelledTeacher') AND booking_id=" + literal(booking['booking']) + ';')
        emails = [self.db.value('SELECT appointment_system.message_email_payload(' + literal(booking['booking']) + ",2,'booking_cancelled'," +
                                literal(role) + ",'{}'::jsonb,'');")['state'] for role in ('customer', 'practice')]
        return (messages['visitor'], messages['her']), tuple(emails)

    def test_both_are_told_that_everything_is_owed_where_the_words_ask(self):
        for with_refund, expected in ((self.WORDS, ('fullrefund', 'fullrefund')), (('cancelled',), ('fullrefund', '-')), ((), ('-', '-'))):
            with self.subTest(words=with_refund):
                self.pack(*with_refund)
                booking = self.ruled(local(5, '10:00'))
                self.assertEqual(self.cancel_asked('master', booking, 'provider')['refund_paise'], PAID)
                self.assertEqual(self.states(booking), (expected, expected))
                self.forget(booking['booking'])

    def test_neither_is_told_it_when_it_is_not(self):
        self.pack(*self.WORDS)
        for name, starts, asked_by in (('too late', lambda: minutes_from_now(300), 'visitor'), ('nobody said who asked', lambda: local(6, '10:00'), None)):
            with self.subTest(name):
                booking = self.ruled(starts(), {'rule': RULE, 'hours': 24})
                self.assertEqual(self.cancel_asked('master', booking, asked_by)['code'], 'cancelled')
                self.assertEqual(self.states(booking), (('-', '-'), ('-', '-')))
                self.forget(booking['booking'])
