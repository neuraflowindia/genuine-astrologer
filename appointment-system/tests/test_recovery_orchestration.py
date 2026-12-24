"""Saved money recovery is bounded, account-pinned and never creates a new order."""
from datetime import datetime,timezone,timedelta
from unittest import TestCase
from unittest.mock import Mock
from uuid import uuid4
from appointment_system import recovery
from appointment_system.razorpay import Credentials,Razorpay,RazorpayFailure,saved_order_receipt
from appointment_system.financial_resources import resource_fact


def collection(items):return {'entity':'collection','count':len(items),'items':items}


class RecoveryOrchestration(TestCase):
    def setUp(self):
        self.now=datetime(2030,1,1,tzinfo=timezone.utc)
        self.job=dict(booking_id=str(uuid4()),context_id=str(uuid4()),merchant_id='SyntheticMerchant',mode='live',
            credential_version='original',provider_receipt_format='provider-receipt-v1',provider_order_id='order_saved',
            state='ready',recovery_cursor=0,order_search_skip=0,attempts=1,amount_paise=100,currency='INR',
            hold_expires_at=self.now+timedelta(minutes=5),server_now=self.now,created_at=self.now,
            order_search_from=self.now-timedelta(minutes=2),order_search_until=self.now)
        self.adapter=Mock()
        self.adapter.credentials=Credentials('SyntheticMerchant','live','original','rzp_live_synthetic','synthetic secret')
        self.adapter.order_payments.return_value=collection([])
        self.accounts=recovery.Accounts([self.adapter],current_versions={('SyntheticMerchant','live'):'original'})
        self.store=Mock(spec=['claim_payment_recovery','finish_payment_recovery','abandon_unattempted',
            'advance_order_search','record_order_creation','order_intent','observe_payment','claim_financial_resources',
            'finish_financial_resource','observe_financial_resource','claim_payment_events','find_order',
            'wake_payment_recovery','finish_payment_event',
            # The account mix-up alarm and foreign notices (P3, `recovery.py:202-236`, review A findings 2, 7, 8)
            # made the event lane ask these too; the mock lists them so every path is the engine's own.
            'find_order_any_merchant','booking_exists','close_foreign_payment_event','note_payment_account_mismatch',
            # An order nobody paid is closed by the lane (091).
            'close_unpaid_order'])
        self.store.claim_payment_recovery.return_value=[self.job]
        self.store.finish_payment_recovery.return_value=True
        self.store.order_intent.return_value=self.job
        self.store.claim_financial_resources.return_value=[]
        self.store.claim_payment_events.return_value=[]
        self.store.finish_financial_resource.return_value=True
        self.store.finish_payment_event.return_value=True
        self.store.observe_financial_resource.return_value={}
        self.store.find_order.return_value=self.job
        self.store.find_order_any_merchant.return_value=None
        self.store.booking_exists.return_value=True
        self.store.close_foreign_payment_event.return_value=True
        self.adapter.payment.side_effect=lambda identifier:self.payment(identifier)
        self.event=dict(account_id='acc_SyntheticMerchant',environment='live',attempts=1,
            payload={'payment_id':'pay_saved','order_id':'order_saved'},body_hash='a'*64)

    def payment(self,identifier='pay_saved',**changes):
        return dict(entity='payment',id=identifier,order_id='order_saved',amount=100,currency='INR',
            status='captured',captured=True,amount_refunded=0)|changes

    def order(self,identifier='order_saved',**changes):
        return dict(entity='order',id=identifier,receipt=saved_order_receipt(self.job),amount=100,currency='INR',partial_payment=False)|changes

    def resource(self,kind='refund',**changes):
        return dict(entity=kind,id='rfnd_saved' if kind=='refund' else 'disp_saved',payment_id='pay_saved',
            amount=100,currency='INR',status='processed' if kind=='refund' else 'open',created_at=1700000000)|changes

    def run_recovery(self):return recovery.run_payment_recovery_once(self.store,self.accounts)
    def run_event(self,**options):return recovery.run_payment_event_once(self.store,self.accounts,**options)

    def test_idle_and_unattempted_work_never_call_the_payment_provider(self):
        self.store.claim_payment_recovery.return_value=[]
        self.assertEqual(self.run_recovery(),{'processed':0});self.store.finish_payment_recovery.assert_not_called()
        self.store.claim_payment_recovery.return_value=[self.job];self.job['state']='not_attempted'
        for expired in (False,True):
            self.job['hold_expires_at']=self.now+timedelta(minutes=-1 if expired else 1)
            self.assertEqual(self.run_recovery(),{'processed':1,'retry':False})
            self.assertEqual(self.store.abandon_unattempted.call_count,int(expired))
            self.assertEqual(self.store.finish_payment_recovery.call_args.args[1],15)
        self.assertEqual(self.adapter.method_calls,[])

    def test_missing_or_rotated_credentials_keep_the_original_account_job_pending(self):
        with self.assertRaises(ValueError):recovery.Accounts([self.adapter,self.adapter],current_versions={})
        for mode,version in [('test','original'),('live','new')]:
            with self.assertRaises(RazorpayFailure):self.accounts.pinned('SyntheticMerchant',mode,version)
        self.job['credential_version']='removed'
        self.assertEqual(self.run_recovery(),{'processed':1,'retry':True})
        self.assertEqual(self.store.finish_payment_recovery.call_args.kwargs['error'],'payment_configuration_missing')
        self.adapter.create_order.assert_not_called();self.adapter.order_payments.assert_not_called()

    def test_saved_order_recovery_deduplicates_and_rotates_a_bounded_payment_batch(self):
        self.adapter.order_payments.return_value=collection([self.payment('pay_c'),self.payment('pay_a'),self.payment('pay_b'),self.payment('pay_a')])
        self.assertEqual(self.run_recovery(),{'processed':1,'retry':False})
        self.assertEqual([c.args[0] for c in self.adapter.payment.call_args_list],['pay_a','pay_b'])
        self.assertEqual(self.store.finish_payment_recovery.call_args.args[2],2)
        self.job['recovery_cursor']=2;self.adapter.payment.reset_mock();self.run_recovery()
        self.assertEqual([c.args[0] for c in self.adapter.payment.call_args_list],['pay_c'])
        self.assertEqual(self.store.finish_payment_recovery.call_args.args[2],0)
        self.adapter.create_order.assert_not_called();self.adapter.orders_page.assert_not_called()

    def test_empty_or_malformed_payment_results_never_confirm_or_recreate_an_order(self):
        invalid=[None,{},collection([None]),{'entity':'collection','items':[],'count':True},
            collection([{}]),
            collection([self.payment(order_id='order_other')]),collection([self.payment(id='bad')]),
            collection([self.payment(entity='order')]),collection([self.payment()]*101)]
        self.run_recovery();self.store.observe_payment.assert_not_called()
        for response in invalid:
            with self.subTest(response=response):
                self.adapter.order_payments.return_value=response
                self.assertTrue(self.run_recovery()['retry'])
                self.assertEqual(self.store.finish_payment_recovery.call_args.kwargs['error'],'payment_response_invalid')
        self.store.observe_payment.assert_not_called();self.adapter.create_order.assert_not_called()

    def test_search_pages_overlap_and_persist_without_guessing_that_no_order_exists(self):
        self.job.update(provider_order_id=None,order_search_skip=90)
        self.adapter.orders_page.return_value=collection([self.order('order_'+str(i),receipt='unrelated') for i in range(100)])
        self.store.advance_order_search.return_value={'code':'continue'}
        self.run_recovery()
        self.store.advance_order_search.assert_called_with(self.job,[],False)
        self.assertEqual(self.store.finish_payment_recovery.call_args.args[3],180)
        self.adapter.orders_page.return_value=collection([]);self.run_recovery()
        self.store.advance_order_search.assert_called_with(self.job,[],True)
        self.assertEqual(self.store.finish_payment_recovery.call_args.args[3],0)
        self.adapter.create_order.assert_not_called();self.store.record_order_creation.assert_not_called()

    def test_one_matching_order_is_fetched_and_bound_before_any_payment_observation(self):
        self.job['provider_order_id']=None
        self.adapter.orders_page.return_value=collection([self.order()]);self.adapter.order.return_value=self.order()
        self.store.advance_order_search.return_value={'code':'match','order_id':'order_saved'}
        self.run_recovery()
        self.store.record_order_creation.assert_called_once_with(self.job['context_id'],self.job['booking_id'],self.job,'order_saved')
        self.adapter.order_payments.assert_called_once_with('order_saved');self.adapter.create_order.assert_not_called()
        self.adapter.order.return_value=self.order(amount=99);self.assertTrue(self.run_recovery()['retry'])
        self.assertEqual(self.store.record_order_creation.call_count,1)

    def test_ambiguous_or_conflicting_search_evidence_stays_a_review_not_a_fresh_order(self):
        self.job['provider_order_id']=None
        for items,outcome,error in [([self.order('order_a'),self.order('order_b')],{},'payment_order_mismatch'),
            ([self.order(amount=99)],{},'payment_order_mismatch'),([{'receipt':saved_order_receipt(self.job),'id':None}],{},'payment_order_mismatch'),
            ([],None,'payment_response_invalid'),([],{'code':'conflict'},'payment_order_mismatch')]:
            with self.subTest(items=items,outcome=outcome):
                self.adapter.orders_page.return_value=collection(items);self.store.advance_order_search.return_value=outcome
                self.assertTrue(self.run_recovery()['retry'])
                self.assertEqual(self.store.finish_payment_recovery.call_args.kwargs['error'],error)
        self.store.record_order_creation.assert_not_called();self.adapter.create_order.assert_not_called()

    def test_real_adapter_search_receives_the_saved_time_window_and_bounded_retry(self):
        self.job['provider_order_id']=None
        provider=Razorpay(self.adapter.credentials);provider.orders_page=Mock(return_value=collection([]))
        self.accounts=recovery.Accounts([provider],current_versions={});self.store.advance_order_search.return_value={'code':'continue'}
        self.run_recovery();kwargs=provider.orders_page.call_args.kwargs
        self.assertEqual(kwargs['from_time'],int(self.job['order_search_from'].timestamp()))
        self.assertEqual(kwargs['to_time'],int(self.now.timestamp()))
        self.assertEqual(kwargs['receipt_format'],'provider-receipt-v1')
        self.store.finish_payment_recovery.return_value=False
        self.assertEqual(self.run_recovery(),{'processed':0,'retry':True})
        self.job.pop('server_now');self.job['attempts']=3;self.run_recovery()
        self.assertEqual(self.store.finish_payment_recovery.call_args.args[1],60)
        self.assertEqual(recovery.delay_for(10000),3600)

    def test_empty_event_lanes_and_invalid_lane_do_not_take_other_work(self):
        self.assertEqual(self.run_event(),{'processed':0})
        self.store.claim_payment_events.reset_mock()
        self.assertEqual(self.run_event(source='resource'),{'processed':0});self.store.claim_payment_events.assert_not_called()
        self.store.claim_financial_resources.reset_mock();self.run_event(source='inbox');self.store.claim_financial_resources.assert_not_called()
        with self.assertRaises(ValueError):self.run_event(source='arbitrary')

    def test_order_only_event_wakes_saved_recovery_and_missing_order_remains_unresolved(self):
        self.event['payload']={'order_id':'order_saved'};self.store.claim_payment_events.return_value=[self.event]
        self.assertEqual(self.run_event(),{'processed':1,'retry':False})
        self.store.wake_payment_recovery.assert_called_once_with(self.job['booking_id']);self.store.observe_payment.assert_not_called()
        # An order this engine made (its own receipt, its booking here) that is not recorded yet stays not
        # linked and retried; it is found under no other merchant, and nothing is closed (P3, C15/C16).
        self.store.find_order.return_value=None;self.adapter.order.return_value=self.order()
        self.assertTrue(self.run_event()['retry']);self.assertFalse(self.store.finish_payment_event.call_args.kwargs['done'])
        self.assertEqual(self.store.finish_payment_event.call_args.kwargs['error'],'payment_order_not_linked')
        self.store.find_order_any_merchant.assert_called_with('order_saved');self.adapter.order.assert_called_with('order_saved')
        self.store.booking_exists.assert_called_with(self.job['booking_id'])
        self.store.close_foreign_payment_event.assert_not_called();self.store.wake_payment_recovery.assert_called_once()
        self.store.finish_payment_event.return_value=False
        self.assertEqual(self.run_event(),{'processed':0,'retry':True})

    def test_payment_only_event_fetches_parent_then_uses_the_original_pinned_account(self):
        self.event['payload']={'payment_id':'pay_saved'};self.store.claim_payment_events.return_value=[self.event]
        self.assertEqual(self.run_event(),{'processed':1,'retry':False})
        self.store.find_order.assert_called_once_with('acc_SyntheticMerchant','live','order_saved')
        self.store.observe_payment.assert_called_once()
        for payment in (None,self.payment(id='pay_other')):
            self.adapter.payment.side_effect=None;self.adapter.payment.return_value=payment
            self.assertTrue(self.run_event()['retry'])
            self.assertEqual(self.store.finish_payment_event.call_args.kwargs['error'],'payment_response_invalid')
        self.store.close_foreign_payment_event.assert_not_called()
        # A payment with no order at all is not a website payment (P3's C15, `recovery.py:194-196`): its notice
        # is closed as foreign (the body erased, never retried) instead of being retried as an invalid answer.
        self.adapter.payment.return_value=self.payment(order_id=None);self.store.finish_payment_event.reset_mock()
        self.assertEqual(self.run_event(),{'processed':1,'retry':False})
        self.store.close_foreign_payment_event.assert_called_once_with(self.event)
        self.store.finish_payment_event.assert_not_called()
        # When the database finds it is ours after all, it is never closed: released and retried as not linked.
        self.store.close_foreign_payment_event.return_value=False
        self.assertTrue(self.run_event()['retry'])
        self.assertEqual(self.store.finish_payment_event.call_args.kwargs['error'],'payment_order_not_linked')
        self.assertFalse(self.store.finish_payment_event.call_args.kwargs['done'])
        self.event['payload']={};self.assertTrue(self.run_event()['retry'])

    def test_signed_refund_is_not_finished_until_fetched_money_reflects_it(self):
        self.store.claim_payment_events.return_value=[self.event]
        self.event['payload'].update(resource_fact=resource_fact(self.resource(),'refund'))
        self.adapter.refund.return_value=self.resource()
        self.assertTrue(self.run_event()['retry'])
        self.assertEqual(self.store.finish_payment_event.call_args.kwargs['error'],'refund_not_reflected')
        self.adapter.payment.side_effect=lambda identifier:self.payment(identifier,amount_refunded=100,status='refunded')
        self.assertEqual(self.run_event(),{'processed':1,'retry':False})
        self.assertEqual([c.args[3] for c in self.store.observe_financial_resource.call_args_list],['signed_webhook','provider_fetch']*2)
        self.store.observe_payment.assert_called_once();self.adapter.create_order.assert_not_called()
        self.store.observe_financial_resource.return_value={'attention_reason':'refund_totals_conflict'}
        self.assertTrue(self.run_event()['retry']);self.assertEqual(self.store.observe_payment.call_count,1)

    def test_dispute_notifications_and_resource_polling_never_reconfirm_appointments(self):
        fact=resource_fact(self.resource('dispute'),'dispute');self.adapter.dispute.return_value=self.resource('dispute')
        self.event['payload']['resource_fact']=fact;self.store.claim_payment_events.return_value=[self.event]
        self.assertFalse(self.run_event()['retry']);self.store.observe_payment.assert_not_called()
        for kind in ('dispute','refund'):
            self.job.update(fact=resource_fact(self.resource(kind),kind),payment_id='pay_saved',order_id='order_saved')
            self.adapter.refund.return_value=self.resource();self.store.claim_financial_resources.return_value=[self.job]
            self.assertEqual(self.run_event(),{'processed':1,'retry':False})
        self.assertEqual(self.store.observe_payment.call_count,1)
        self.store.observe_financial_resource.return_value={'attention_reason':'financial_resource_conflict'}
        self.assertTrue(self.run_event()['retry']);self.assertEqual(self.store.observe_payment.call_count,1)
        self.store.finish_financial_resource.return_value=False
        self.assertEqual(self.run_event(),{'processed':0,'retry':True})

    def test_provider_failure_keeps_durable_work_retryable_without_private_response_details(self):
        self.adapter.order_payments.side_effect=RazorpayFailure('payment_provider_unavailable')
        self.assertTrue(self.run_recovery()['retry'])
        self.assertEqual(self.store.finish_payment_recovery.call_args.kwargs['error'],'payment_provider_unavailable')
        self.event['payload']['event']='refund.processed';self.store.claim_payment_events.return_value=[self.event]
        self.assertTrue(self.run_event()['retry'])
        self.assertEqual(self.store.finish_payment_event.call_args.kwargs['error'],'refund_not_reflected')
        self.adapter.payment.side_effect=lambda identifier:self.payment(identifier,amount_refunded=100)
        self.event.update(server_now=self.now,received_at=self.now-timedelta(days=10))
        self.assertFalse(self.run_event()['retry']);self.assertEqual(self.store.finish_payment_event.call_args.kwargs['delay'],86400)

    # ---------- an order nobody paid (091) ----------

    def ended(self,seconds=20,*payments,**order):
        """The hold ended this long ago; Razorpay lists these payments and answers so for the order."""
        self.job.update(hold_expires_at=self.now-timedelta(seconds=seconds),created_at=self.now-timedelta(seconds=seconds+600))
        self.adapter.order_payments.return_value=collection(list(payments))
        self.adapter.order.return_value=self.unpaid(len(payments))|order
        self.store.close_unpaid_order.return_value=True

    def unpaid(self,attempts=0,**changes):
        return self.order(status='attempted' if attempts else 'created',attempts=attempts,amount_paid=0,amount_due=100)|changes

    def failed(self,identifier='pay_a',**changes):return self.payment(identifier,status='failed',captured=False)|changes
    def look(self):
        """The lane's one look: what it closed, how long until the next, and where it goes on."""
        for asked in (self.store.close_unpaid_order,self.store.observe_payment,self.adapter.payment):asked.reset_mock()
        self.run_recovery();call=self.store.finish_payment_recovery.call_args
        return self.store.close_unpaid_order.call_count,call.args[1],call.args[2],call.kwargs['error']

    def test_an_order_without_a_payment_is_closed_after_the_hold_and_not_before(self):
        self.ended(20)
        self.assertEqual(self.look(),(1,900,0,None))
        self.store.close_unpaid_order.assert_called_once_with(self.job,'order_saved',[])
        names=[call[0] for call in self.adapter.method_calls]
        self.assertLess(names.index('order_payments'),names.index('order'),'the order is asked after the list')
        # While it runs, or in the seconds in which the payment window may still be closing, the order is not even asked.
        for seconds,delay in ((-300,305),(-1,15),(0,15),(4,15)):
            with self.subTest(seconds=seconds):
                self.ended(seconds);self.adapter.order.reset_mock()
                self.assertEqual(self.look(),(0,delay,0,None));self.adapter.order.assert_not_called()

    def test_every_payment_failed_closes_it_with_the_evidence_of_each(self):
        self.ended(30,*(self.failed('pay_'+name) for name in 'dacb'))
        self.assertEqual(self.look(),(1,900,0,None))
        evidence=self.store.close_unpaid_order.call_args.args[2]
        self.assertEqual([(found.id,found.status) for found in evidence],[('pay_'+name,'failed') for name in 'dacb'])
        self.adapter.payment.assert_not_called()
        self.ended(30,*(self.failed('pay_'+str(place)) for place in range(99)));self.assertEqual(self.look()[0],1)

    def test_money_that_may_be_on_its_way_keeps_it_open(self):
        fine=self.failed('pay_z')
        cases={'made':[fine,self.failed('pay_a',status='created')],'authorized':[self.failed('pay_a',status='authorized'),fine],
            'captured':[fine,self.payment('pay_a')],'returned':[self.payment('pay_a',status='refunded',amount_refunded=100)],
            'an unknown word':[self.failed('pay_a',status='pending')],'no word':[self.failed('pay_a',status=None)],
            'failed but captured':[self.failed('pay_a',captured=True)],'failed but returned':[self.failed('pay_a',amount_refunded=1)],
            'another amount':[self.failed('pay_a',amount=99)],'another currency':[self.failed('pay_a',currency='USD')],
            'one listed twice':[fine,self.failed('pay_z')],'a full page':[self.failed('pay_'+str(place)) for place in range(100)],
            'a missing figure':[{name:value for name,value in self.failed('pay_a').items() if name!='amount_refunded'}]}
        for name,payments in cases.items():
            with self.subTest(name):
                self.ended(20,*payments);closed,delay,_,error=self.look()
                self.assertEqual((closed,delay,error),(0,30,None))
        # The first two looked at are the ones that are not plainly failed, wherever the cursor stood.
        self.job['recovery_cursor']=2
        self.ended(20,*(self.failed('pay_'+name) for name in 'abcd'),self.payment('pay_z'));self.look()
        self.assertEqual([call.args[0] for call in self.adapter.payment.call_args_list],['pay_z'])

    def test_only_the_order_s_own_word_closes_it(self):
        cases={'one more attempt than listed':dict(attempts=2),'attempted, none listed':dict(status='attempted',attempts=0),
            'paid':dict(status='paid'),'an unknown word':dict(status='expired'),'something paid':dict(amount_paid=1),
            'less due':dict(amount_due=99),'no count':dict(attempts=None),'a word for a count':dict(attempts='0'),
            'true for a count':dict(attempts=False),'no word about money':dict(amount_paid=None),'nothing due':dict(amount_due=None)}
        for name,order in cases.items():
            for payments in ([],[self.failed()]):
                if name=='attempted, none listed' and payments:continue
                with self.subTest(name,payments=len(payments)):
                    self.ended(20,*payments,**order)
                    self.assertEqual(self.look()[:2],(0,30))
        for name,order in {'another order':dict(id='order_other'),'another receipt':dict(receipt='other'),'another amount':dict(amount=99)}.items():
            with self.subTest(name):
                self.ended(20,**order);self.assertEqual(self.look(),(0,30,0,'payment_order_mismatch'))
        self.ended(20);self.adapter.order.return_value=None
        self.assertEqual(self.look(),(0,30,0,'payment_order_mismatch'))

    def test_an_error_a_refused_key_or_an_order_not_known_yet_keeps_it_open(self):
        self.adapter.read_adapter=None  # one key both asks and reads
        for code in ('payment_provider_unavailable','payment_credentials_rejected'):
            for road in ('order_payments','order'):
                with self.subTest(code=code,road=road):
                    self.ended(20);getattr(self.adapter,road).side_effect=RazorpayFailure(code)
                    self.assertEqual(self.look(),(0,30,0,code));getattr(self.adapter,road).side_effect=None
        self.ended(20);self.job.update(provider_order_id=None,state='creation_unknown')
        self.adapter.orders_page.return_value=collection([self.unpaid()])
        self.store.advance_order_search.return_value={'code':'match','order_id':'order_saved'}
        self.assertEqual(self.look()[0],0,'found in this look: the next one, half a minute later, judges it')
        self.store.record_order_creation.assert_called_once()
        self.store.advance_order_search.return_value={'code':'continue'};self.assertEqual(self.look()[0],0)

    def test_the_database_has_the_last_word(self):
        self.ended(20,self.failed('pay_a'),self.failed('pay_b'),self.failed('pay_c'))
        for answer in (False,None):
            self.store.close_unpaid_order.return_value=answer
            self.assertEqual(self.look(),(1,30,2,None))
            self.assertEqual([call.args[0] for call in self.adapter.payment.call_args_list],['pay_a','pay_b'],'the look goes on as before')

    def test_how_soon_it_is_asked_again(self):
        for seconds,delay in ((-600,605),(-2000,900),(5,30),(29,30),(31,31),(300,300),(900,900),(5000,900),(90000,3600)):
            with self.subTest(open=seconds):
                self.ended(seconds,self.failed(status='created'));self.assertEqual(self.look()[:2],(0,delay))
        # Closed: ever more rarely, and as often as any other order while one of its payments is moving; never closed twice.
        self.job['resolution']='provider_terminal'
        for seconds,delay in ((60,900),(1800,1800),(40000,40000),(300000,86400)):
            with self.subTest(closed=seconds):
                self.ended(seconds);self.assertEqual(self.look()[:2],(0,delay))
        self.ended(40000,self.failed(status='authorized'));self.assertEqual(self.look()[:2],(0,900))
        self.job['resolution']='confirmed';self.ended(40000);self.assertEqual(self.look()[:2],(0,900))
        self.job['hold_expires_at']=None;self.assertEqual(self.look()[:2],(0,900))
