"""Committed synthetic payment/refund ordering on the two owned SQL targets."""
import hashlib
import json
from uuid import uuid4
from .sql_settings_v3 import BookingV3Fixture
from .test_sql_staff import StaffFixture, CLIENT, ORIGIN
from tools.checks.sql_target import literal


class PaymentCases(StaffFixture):
    """The payment company's words about one booking, for the cases they open."""
    def account_identity(self):
        # Chunk 03 (lane VR): the account that took the payment is hers on format 3, in `test` mode (049 A5); version 1's
        # was the installation's one `live` account.
        return [self.account[key] for key in ('merchant_id', 'mode', 'credential_version')]

    def resource(self, saved, *, status, updated, parent_refunded, provenance='provider_fetch', payment='pay_synthetic',
                 kind='refund', amount=210000, identity=None):
        self.db.scalar("SELECT appointment_system.provision_login('abs_worker','worker');")
        fact = dict(version=1, kind=kind, id=identity or {'refund': 'rfnd_synthetic', 'dispute': 'disp_synthetic'}[kind],
                    payment_id=payment, status=status, amount=amount, currency='INR', created_at=1700000000,
                    updated_at=updated, respond_by=None, speed_requested='normal' if kind == 'refund' else None,
                    speed_processed=None)
        parent = dict(entity='payment', id=payment, order_id='order_synthetic',
                      status='refunded' if parent_refunded == 210000 else 'captured', amount=210000,
                      currency='INR', amount_refunded=parent_refunded, captured=True)
        evidence = hashlib.sha256(json.dumps([fact, parent, provenance], sort_keys=True).encode()).hexdigest()
        values = [saved['booking'], *self.account_identity(), fact, provenance, evidence, parent]
        return self.db.value('SELECT appointment_system.observe_financial_resource(' + ','.join(map(literal, values)) + ');',
                             role='abs_worker')

    def observe(self, saved, *, payment='pay_synthetic', order='order_synthetic',
                status='captured', amount=210000, refunded=0, captured=True):
        values = [saved['context'], saved['booking'], *self.account_identity(),
                  payment, order, hashlib.sha256(json.dumps([payment, order, status, amount, refunded, captured]).encode()).hexdigest(),
                  status, amount, 'INR', refunded, captured]
        return self.db.scalar('SELECT appointment_system.observe_payment(' + ','.join(map(literal, values)) + ');',
                              role='appointment_system_web')

    def receipt(self, saved):
        return self.db.value('SELECT appointment_system.api_receipt_snapshot(' + literal(saved['request']) + ');',
                             role='appointment_system_web')['booking']


class PaymentOutcomes(PaymentCases):
    def test_uncaptured_authorization_never_confirms_or_sends_booking_jobs(self):
        saved = self.booking(); self.start_order(saved); self.record_order(saved)
        self.assertEqual(self.observe(saved, status='authorized', captured=False), 'observed')
        self.assertEqual(self.receipt(saved)['state'], 'held')
        self.assertEqual(self.receipt(saved)['payment_state'], 'pending')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.accepted_payments;'), '0')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.delivery_jobs;'), '0')

    def test_wrong_amount_retains_evidence_without_accepting_or_occupying_slot(self):
        saved = self.booking(); self.start_order(saved); self.record_order(saved)
        self.assertEqual(self.observe(saved, amount=210001), 'payment_needs_review')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.payment_observations;'), '1')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.accepted_payments;'), '0')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.slot_claims WHERE released_at IS NULL;'), '0')
        self.assertEqual(self.db.scalar('SELECT reason FROM appointment_system.payment_cases;'), 'payment_mismatch')

    def test_wrong_order_cannot_confirm_the_booking(self):
        saved = self.booking(); self.start_order(saved); self.record_order(saved)
        self.assertEqual(self.observe(saved, order='order_foreign'), 'payment_needs_review')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.accepted_payments;'), '0')
        self.assertEqual(self.db.scalar('SELECT reason FROM appointment_system.payment_cases;'), 'payment_mismatch')

    def test_second_payment_is_reviewed_without_replacing_first_or_releasing_appointment(self):
        saved = self.confirmed()
        self.assertEqual(self.observe(saved, payment='pay_second'), 'payment_needs_review')
        self.assertEqual(self.observe(saved, payment='pay_second'), 'payment_needs_review')
        self.assertEqual(self.db.scalar('SELECT payment_id FROM appointment_system.accepted_payments;'), 'pay_synthetic')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.slot_claims WHERE released_at IS NULL;'), '1')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.payment_cases;'), '1')
        self.assertEqual(self.db.scalar("SELECT count(*) FROM appointment_system.delivery_jobs WHERE kind='payment_review';"), '1')
        self.assertEqual(self.receipt(saved)['state'], 'confirmed')

    def test_partial_full_duplicate_and_stale_refund_observations_never_reduce_saved_total(self):
        saved = self.confirmed()
        self.assertEqual(self.observe(saved, refunded=100000), 'payment_needs_review')
        self.assertEqual(self.receipt(saved)['refunded_paise'], 100000)
        self.assertEqual(self.observe(saved, refunded=210000, status='refunded'), 'payment_needs_review')
        self.assertEqual(self.observe(saved, refunded=210000, status='refunded'), 'payment_needs_review')
        self.assertEqual(self.observe(saved, refunded=50000), 'payment_needs_review')
        self.assertEqual(self.observe(saved), 'confirmed')
        receipt = self.receipt(saved)
        self.assertEqual((receipt['captured_paise'], receipt['refunded_paise']), (210000, 210000))
        self.assertEqual(receipt['payment_state'], 'needs_attention')
        self.assertEqual(receipt['state'], 'confirmed')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.payment_cases;'), '1')
        # 091: two refunds are two emails, each naming the total it was seen by; until then the second one was never told.
        self.assertEqual(self.db.value("SELECT jsonb_agg(event_key ORDER BY event_key) FROM appointment_system.delivery_jobs WHERE kind='payment_review';"),
                         ['pay_synthetic:refund_observed:100000', 'pay_synthetic:refund_observed:210000'])
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.slot_claims WHERE released_at IS NULL;'), '1')

    def test_refund_before_confirmation_does_not_create_a_confirmed_appointment(self):
        saved = self.booking(); self.start_order(saved); self.record_order(saved)
        self.assertEqual(self.observe(saved, status='refunded', refunded=210000), 'payment_needs_review')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.accepted_payments;'), '0')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.slot_claims WHERE released_at IS NULL;'), '0')
        self.assertEqual(self.receipt(saved)['state'], 'payment_review')

    def test_full_refund_review_requires_cancelled_appointment_and_retries_do_not_send_money(self):
        saved = self.confirmed()
        self.observe(saved, refunded=100000)
        item = 'payment:' + self.db.scalar('SELECT id::text FROM appointment_system.payment_cases;')
        operation = uuid4()
        def close():
            return self.staff.studio_inbox_refund_verified(self.session, CLIENT, ORIGIN, operation,
                                                         item, 0, 'Synthetic refund verification')
        self.assertEqual(close()['code'], 'refund_not_verified')
        self.observe(saved, status='refunded', refunded=210000)
        self.assertEqual(close()['code'], 'refund_not_verified')
        cancelled = self.staff.studio_appointment_cancel(self.session, CLIENT, ORIGIN, uuid4(),
                                                        saved['claim'], 1, 'Synthetic cancellation')
        self.assertEqual(cancelled['code'], 'cancelled')
        observations = self.db.scalar('SELECT count(*) FROM appointment_system.payment_observations;')
        first = close(); self.assertEqual(first['code'], 'refund_verified'); self.assertEqual(close(), first)
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.payment_observations;'), observations)
        self.assertEqual(self.db.scalar("SELECT count(*) FROM appointment_system.staff_reviews WHERE action='verified_refund';"), '1')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.payment_cases WHERE resolved_at IS NULL;'), '0')
        self.assertEqual(self.receipt(saved)['payment_state'], 'refunded')
        self.assertEqual(self.receipt(saved)['state'], 'cancelled')

    def test_older_verified_refund_fact_cannot_reopen_a_completed_refund_review(self):
        saved = self.confirmed()
        self.resource(saved, status='processed', updated=1700000020, parent_refunded=210000)
        item = 'payment:' + self.db.scalar('SELECT id::text FROM appointment_system.payment_cases;')
        self.assertEqual(self.staff.studio_appointment_cancel(self.session, CLIENT, ORIGIN, uuid4(),
                         saved['claim'], 1, 'Synthetic cancellation')['code'], 'cancelled')
        self.assertEqual(self.staff.studio_inbox_refund_verified(self.session, CLIENT, ORIGIN, uuid4(),
                         item, 0, 'Synthetic verified full refund')['code'], 'refund_verified')
        before = self.db.value('SELECT jsonb_build_object(\'resolved_at\',resolved_at,\'actor\',resolution_actor,\'note\',resolution_note) FROM appointment_system.payment_cases;')
        observed = self.resource(saved, status='pending', updated=1700000010, parent_refunded=0)
        self.assertEqual(observed['status'], 'processed')
        self.assertIsNone(observed['attention_reason'])
        after = self.db.value('SELECT jsonb_build_object(\'resolved_at\',resolved_at,\'actor\',resolution_actor,\'note\',resolution_note) FROM appointment_system.payment_cases;')
        self.assertEqual(after, before)
        self.assertEqual(self.receipt(saved)['payment_state'], 'refunded')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.financial_resource_facts;'), '2')

    def test_newer_regressive_refund_still_raises_attention(self):
        saved = self.confirmed()
        self.resource(saved, status='processed', updated=1700000020, parent_refunded=210000)
        observed = self.resource(saved, status='pending', updated=1700000030, parent_refunded=210000)
        self.assertEqual(observed['status'], 'processed')
        self.assertEqual(observed['attention_reason'], 'financial_resource_conflict')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.payment_cases WHERE resolved_at IS NULL;'), '1')

    def test_missing_timestamp_cannot_claim_that_conflicting_refund_is_old(self):
        saved = self.confirmed()
        self.resource(saved, status='processed', updated=1700000020, parent_refunded=210000)
        observed = self.resource(saved, status='pending', updated=None, parent_refunded=210000)
        self.assertEqual(observed['status'], 'processed')
        self.assertEqual(observed['attention_reason'], 'financial_resource_conflict')

    def test_unfetched_notification_does_not_override_an_authoritative_provider_read(self):
        saved = self.confirmed()
        self.resource(saved, status='pending', updated=1700000030, parent_refunded=0, provenance='signed_webhook')
        observed = self.resource(saved, status='processed', updated=1700000020, parent_refunded=210000)
        self.assertEqual(observed['status'], 'processed')
        self.assertTrue(observed['verified'])
        self.assertIsNone(observed['attention_reason'])


class KeptPayments(PaymentCases):
    """093: `payments.done`'s kind `kept`. The money stays, as the business and the customer agreed; closing the case says so and
    does nothing else."""

    holding, committed = BookingV3Fixture.holding, BookingV3Fixture.committed

    def setUp(self):
        super().setUp()
        self.saved = self.confirmed()

    def cases(self):
        """The open cases as the room reads them, by event."""
        ids = self.db.value('SELECT coalesce(jsonb_object_agg(id,event_key),\'{}\'::jsonb) FROM appointment_system.payment_cases;')
        return {ids[item['case_id']]: item for item in self.db.value('SELECT appointment_system.plug_money_to_do();')['cases']}

    def keep(self, case, *, operation=None, revision=0, note='Kept, as agreed with the customer', store=None, session=None):
        return (store or self.staff).studio_inbox_payment_kept(session or self.session, CLIENT, ORIGIN, operation or uuid4(),
                                                               'payment:' + case['case_id'], revision, note)

    def facts(self, case):
        self.assertEqual(case['paid_at'] is None, case['payment_id'] is None)
        return case['payment_id'], case['paid_paise'], case['returned_paise']

    def counts(self):
        """Everything a closed case must leave as it was."""
        return self.db.value("SELECT jsonb_build_object('jobs',(SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM appointment_system.delivery_jobs j),"
                             "'booking',(SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM appointment_system.bookings b),"
                             "'claims',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM appointment_system.slot_claims c),"
                             "'accepted',(SELECT jsonb_agg(to_jsonb(a)) FROM appointment_system.accepted_payments a),"
                             "'seen',(SELECT count(*) FROM appointment_system.payment_observations));")

    def test_a_second_payment_is_kept_and_stays_closed_until_more_happens(self):
        self.assertEqual(self.observe(self.saved, payment='pay_second'), 'payment_needs_review')
        case = self.cases()['pay_second:additional_payment']
        self.assertEqual(self.facts(case), ('pay_second', 210000, 0))
        before, operation = self.counts(), uuid4()
        first = self.keep(case, operation=operation)
        self.assertEqual(first, {'code': 'payment_kept', 'revision': 1})
        self.assertEqual(self.keep(case, operation=operation), first)
        self.assertEqual(self.keep(case, operation=operation, note='Another reason')['code'], 'request_conflict')
        self.assertEqual(self.keep(case, revision=1)['code'], 'item_unavailable')
        self.assertEqual(self.counts(), before)
        self.assertEqual(self.cases(), {})
        review = self.db.value("SELECT to_jsonb(r)||jsonb_build_object('seen',o.payment_id) FROM appointment_system.staff_reviews r "
                               'JOIN appointment_system.payment_observations o ON o.id=r.evidence_id;')
        self.assertEqual((review['action'], review['seen'], review['revision'], review['note']),
                         ('payment_kept', 'pay_second', 1, 'Kept, as agreed with the customer'))
        closed = self.db.value('SELECT to_jsonb(c) FROM appointment_system.payment_cases c;')
        self.assertEqual((closed['resolution_actor'], closed['resolution_note']),
                         (review['actor'], 'Payment kept, observation %s. Kept, as agreed with the customer' % review['evidence_id']))
        # Heard again (Razorpay repeats itself): still closed, and no second email. A refund later opens its own case.
        self.assertEqual(self.observe(self.saved, payment='pay_second'), 'payment_needs_review')
        self.assertEqual(self.cases(), {})
        self.assertEqual(self.counts()['jobs'], before['jobs'])
        self.assertEqual(self.observe(self.saved, payment='pay_second', refunded=100000), 'payment_needs_review')
        self.assertEqual({name: self.facts(item) for name, item in self.cases().items()},
                         {'pay_second:refund_observed': ('pay_second', 210000, 100000)})

    def test_a_wrong_amount_a_late_payment_and_a_part_given_back_are_kept(self):
        # The booking's own payment, a part of it given back at the payment company.
        self.assertEqual(self.observe(self.saved, refunded=100000), 'payment_needs_review')
        case = self.cases()['pay_synthetic:refund_observed']
        self.assertEqual(self.facts(case), ('pay_synthetic', 210000, 100000))
        self.assertEqual(self.keep(case)['code'], 'payment_kept')
        # More goes back: the case opens again and can be closed again, at its next revision.
        self.assertEqual(self.observe(self.saved, refunded=150000), 'payment_needs_review')
        case = self.cases()['pay_synthetic:refund_observed']
        self.assertEqual((self.facts(case), case['revision']), (('pay_synthetic', 210000, 150000), 1))
        self.assertEqual(self.keep(case)['code'], 'revision_changed')
        self.assertEqual(self.keep(case, revision=1), {'code': 'payment_kept', 'revision': 2})
        # Another booking, paid with the wrong amount: the money is kept, the booking is not made by it.
        other = self.booking(start=self.starts[2]); self.start_order(other); self.record_order(other, order='order_other')
        self.assertEqual(self.observe(other, payment='pay_other', order='order_other', amount=210001), 'payment_needs_review')
        case = self.cases()['pay_other:payment_mismatch']
        self.assertEqual((self.facts(case), case['amount_paise']), (('pay_other', 210001, 0), 210000))
        self.assertEqual(self.keep(case)['code'], 'payment_kept')
        self.assertEqual(self.db.scalar('SELECT state FROM appointment_system.bookings WHERE id=' + literal(other['booking']) + ';'), 'payment_review')

    def test_only_what_is_true_can_be_said(self):
        """Refused while no money is there: never seen taken, all of it back, a refund under way or unclear, a dispute."""
        def refused(event, facts):
            case = self.cases()[event]
            self.assertEqual(self.facts(case), facts)
            self.assertEqual(self.keep(case), {'code': 'payment_not_kept'})
        self.db.sql("INSERT INTO appointment_system.payment_cases(id,booking_id,event_key,reason) VALUES(gen_random_uuid()," +
                    literal(self.saved['booking']) + ",'order_outcome:synthetic','order_outcome_unknown');")
        refused('order_outcome:synthetic', (None, None, None))
        self.assertEqual(self.observe(self.saved, payment='pay_second', status='refunded', refunded=210000), 'payment_needs_review')
        refused('pay_second:refund_observed', ('pay_second', 210000, 210000))
        self.resource(self.saved, status='pending', updated=1700000010, parent_refunded=0, amount=50000)
        refused('pay_synthetic:rfnd_synthetic', ('pay_synthetic', 210000, 0))
        self.resource(self.saved, status='failed', updated=1700000020, parent_refunded=0, amount=50000)
        case = self.cases()['pay_synthetic:rfnd_synthetic']
        self.assertEqual(self.facts(case), ('pay_synthetic', 210000, 0))
        # A dispute about the same payment: its own case is closed by its outcome, and nothing of that payment is "kept" before it.
        self.resource(self.saved, status='open', updated=1700000030, parent_refunded=0, kind='dispute')
        refused('pay_synthetic:disp_synthetic', ('pay_synthetic', 210000, 0))
        refused('pay_synthetic:rfnd_synthetic', ('pay_synthetic', 210000, 0))
        self.resource(self.saved, status='lost', updated=1700000040, parent_refunded=0, kind='dispute')
        refused('pay_synthetic:rfnd_synthetic', ('pay_synthetic', 210000, 0))
        # Lost and then closed by the payment company: the money went to the customer all the same.
        self.assertEqual(self.resource(self.saved, status='closed', updated=1700000050, parent_refunded=0, kind='dispute')['outcome'], 'lost')
        refused('pay_synthetic:rfnd_synthetic', ('pay_synthetic', 210000, 0))
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.staff_reviews;'), '0')

    def test_a_dispute_that_was_won_leaves_the_payment_to_be_kept(self):
        self.resource(self.saved, status='processed', updated=1700000010, parent_refunded=50000, amount=50000)
        self.resource(self.saved, status='won', updated=1700000020, parent_refunded=50000, kind='dispute')
        case = self.cases()['pay_synthetic:rfnd_synthetic']
        self.assertEqual(self.facts(case), ('pay_synthetic', 210000, 50000))
        self.assertEqual(self.keep(case)['code'], 'payment_kept')
        self.assertEqual(self.keep(self.cases()['pay_synthetic:disp_synthetic'])['code'], 'payment_not_kept')

    def test_a_refund_that_failed_is_not_money_returned(self):
        self.resource(self.saved, status='processed', updated=1700000010, parent_refunded=210000)
        self.assertEqual(self.facts(self.cases()['pay_synthetic:rfnd_synthetic']), ('pay_synthetic', 210000, 210000))
        # Razorpay's own total still counts it for a while; what failed is with the business again.
        other = self.booking(start=self.starts[2]); self.start_order(other); self.record_order(other, order='order_other')
        self.assertEqual(self.observe(other, payment='pay_other', order='order_other'), 'confirmed')
        self.observe(other, payment='pay_other', order='order_other', refunded=210000, status='refunded')
        self.db.sql("INSERT INTO appointment_system.financial_resource_facts(booking_id,merchant_id,mode,credential_version,resource_id,provenance,evidence_hash,fact) "
                    "SELECT " + literal(other['booking']) + ",merchant_id,mode,credential_version,'rfnd_other',provenance," + literal('f' * 64) +
                    ",fact||'{\"id\":\"rfnd_other\"}' FROM appointment_system.financial_resource_facts;"
                    "INSERT INTO appointment_system.financial_resource_states(merchant_id,mode,resource_id,booking_id,payment_id,order_id,kind,status,"
                    "amount_paise,currency,fact,verified,latest_fact_id) SELECT merchant_id,mode,resource_id,booking_id,'pay_other','order_other','refund',"
                    "'failed',210000,'INR',fact,true,id FROM appointment_system.financial_resource_facts WHERE resource_id='rfnd_other';")
        case = self.cases()['pay_other:refund_observed']
        self.assertEqual(self.facts(case), ('pay_other', 210000, 0))
        self.assertEqual(self.keep(case)['code'], 'payment_kept')

    def test_a_total_told_after_a_refund_had_failed_did_not_count_it(self):
        self.resource(self.saved, status='failed', updated=1700000010, parent_refunded=0, amount=50000)
        self.assertEqual(self.facts(self.cases()['pay_synthetic:rfnd_synthetic']), ('pay_synthetic', 210000, 0))
        # Then all of it goes back in another refund, known only from the payment itself.
        self.assertEqual(self.observe(self.saved, status='refunded', refunded=210000), 'payment_needs_review')
        for case in self.cases().values():
            with self.subTest(case=case['reason']):
                self.assertEqual(self.facts(case), ('pay_synthetic', 210000, 210000))
                self.assertEqual(self.keep(case)['code'], 'payment_not_kept')

    def test_a_refund_nobody_verified_or_that_does_not_add_up_must_be_cleared_first(self):
        self.resource(self.saved, status='processed', updated=1700000010, parent_refunded=50000, amount=50000, provenance='signed_webhook')
        case = self.cases()['pay_synthetic:rfnd_synthetic']
        self.assertEqual((case['reason'], self.keep(case)['code']), ('signed_resource_unfetched', 'payment_not_kept'))
        # Fetched, and more than the payment's own total: a contradiction.
        self.resource(self.saved, status='processed', updated=1700000020, parent_refunded=10000, amount=50000)
        case = self.cases()['pay_synthetic:rfnd_synthetic']
        self.assertEqual((case['reason'], self.keep(case)['code']), ('refund_totals_conflict', 'payment_not_kept'))
        self.resource(self.saved, status='processed', updated=1700000030, parent_refunded=50000, amount=50000)
        case = self.cases()['pay_synthetic:rfnd_synthetic']
        self.assertEqual((self.facts(case), self.keep(case)['code']), (('pay_synthetic', 210000, 50000), 'payment_kept'))

    def test_a_refund_of_a_wrong_amount_after_it_was_kept_leaves_it_closed(self):
        other = self.booking(start=self.starts[2]); self.start_order(other); self.record_order(other, order='order_other')
        self.assertEqual(self.observe(other, payment='pay_other', order='order_other', amount=210001), 'payment_needs_review')
        self.assertEqual(self.keep(self.cases()['pay_other:payment_mismatch'])['code'], 'payment_kept')
        self.assertEqual(self.observe(other, payment='pay_other', order='order_other', amount=210001, refunded=210001, status='refunded'),
                         'payment_needs_review')
        self.assertEqual(self.cases(), {})

    def test_a_refund_heard_in_the_same_moment_is_never_overlooked(self):
        """Either order: the refund first, its record not committed yet; or the word that the payment is kept first."""
        self.assertEqual(self.observe(self.saved, refunded=100000), 'payment_needs_review')
        case = self.cases()['pay_synthetic:refund_observed']
        seen = [self.saved['context'], self.saved['booking'], *self.account_identity(), 'pay_synthetic', 'order_synthetic', 'b' * 64,
                'refunded', 210000, 'INR', 210000, True]
        refund = 'SELECT appointment_system.observe_payment(' + ','.join(map(literal, seen)) + ');'
        thread, outcome = self.holding(refund, role='appointment_system_web')
        self.assertEqual(self.keep(case)['code'], 'payment_not_kept')
        self.committed(thread, outcome)
        self.assertEqual(self.facts(self.cases()['pay_synthetic:refund_observed']), ('pay_synthetic', 210000, 210000))

    def test_who_may_say_it_and_what_must_be_sent(self):
        self.observe(self.saved, payment='pay_second')
        case = next(iter(self.cases().values()))
        for changed in ({'note': 'x'}, {'note': ' ' * 40}, {'note': 'x' * 1001}, {'note': 'line\nbreak'}, {'revision': -1}):
            with self.subTest(changed=changed):
                self.assertEqual(self.keep(case, **changed)['code'], 'invalid_request')
        self.assertEqual(self.staff.studio_inbox_payment_kept(self.session, CLIENT, ORIGIN, uuid4(), 'delivery:' + str(uuid4()), 0,
                                                              'Another item')['code'], 'invalid_request')
        self.assertEqual(self.keep({'case_id': str(uuid4())})['code'], 'item_unavailable')
        self.assertEqual(self.keep(case, session='f' * 64)['code'], 'access_unavailable')
        for name in ('studio_inbox_payment_kept', 'entry_studio_inbox_payment_kept'):
            for role, may in (('abs_company', name.startswith('studio')), ('abs_staff', False), ('public', False),
                              ('appointment_system_web', False)):
                with self.subTest(name=name, role=role):
                    self.assertEqual(self.db.scalar("SELECT has_function_privilege('%s','appointment_system.%s(text,text,text,uuid,text,integer,text)',"
                                                    "'EXECUTE');" % (role, name)), 't' if may else 'f')
        self.assertEqual(self.db.scalar("SELECT has_function_privilege('abs_company','appointment_system.payment_money(uuid,text)','EXECUTE');"), 'f')
