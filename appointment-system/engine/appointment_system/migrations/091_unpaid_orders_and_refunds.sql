-- 2.0.0-rc.3, an unpaid order is closed, and one refund is told once. Each re-made function comes from its running
-- definition (pg_get_functiondef on a database migrated 001-084; none of them was re-made in 085-090) with only the change
-- named above it, marked "091" inside. No table, column, timer or schedule; one small partial index.
--
-- Grants: `close_unpaid_order` and `abandon_unattempted` to the worker's login, which alone asks the payment company.
-- Everything else keeps what it had or is closed.
SET LOCAL ROLE appointment_system_owner;

-- Part 1. An order nobody paid.
--
-- A customer who opens the payment window and does not pay was held by that order until the browser's context ended, a day
-- later: nothing ever closed an order that had reached the payment company. Now the payment lane closes it, once the hold is
-- over and the company, asked after the hold ended, says that nothing was paid and nothing is under way.
--
-- Why a customer is never told to choose a new time while their money may be on its way:
--   - The payment window closes itself when the hold ends (browser/booking/razorpay.mjs, at the latest five seconds after it),
--     so no new payment begins in it afterwards; and only an answer to a question asked after those five seconds counts. A
--     window an older page left open can still take money: that is money after the hold, below.
--   - It is the company's own answer that closes the order, never the absence of a notice: its whole list of this order's
--     payments, every one failed, and the order itself, asked after the list, with no more attempts than the list shows.
--     A payment that was only made, is authorized or was captured, a word the engine does not know, a list that may not be
--     whole, an error or a refused key keeps the order open, and the lane asks again.
--   - The database judges once more under the booking's locks: a payment heard of meanwhile, or a saved notice still to be
--     read, keeps the order open. A payment that is saved a moment later waits for those locks and is then a late one.
--   - What is left is the bank that says "failed" and pays after all; the company allows it three days for that. Such money is
--     treated as money after the hold always was: never a second booking, always on the review list, and told once. A closed
--     order is therefore looked at for four days more (entry_finish_payment_recovery below).
CREATE INDEX closed_orders_due ON appointment_system.payment_orders(next_check_at,booking_id)
 WHERE recovery_followup AND resolution='provider_terminal';

-- 1. payment_under_way(booking): the company's last word about one of its payments is that it was made or authorized: money
-- that may still arrive.
CREATE FUNCTION appointment_system.payment_under_way(p_booking uuid) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT EXISTS(SELECT 1 FROM (SELECT DISTINCT ON (merchant_id,mode,payment_id) status
   FROM appointment_system.payment_observations WHERE booking_id=p_booking
   ORDER BY merchant_id,mode,payment_id,observed_at DESC,CASE status WHEN 'refunded' THEN 5 WHEN 'captured' THEN 4
    WHEN 'failed' THEN 3 WHEN 'authorized' THEN 2 ELSE 1 END DESC,id DESC) latest WHERE status IN ('created','authorized'))
$function$;
REVOKE ALL ON FUNCTION appointment_system.payment_under_way(uuid) FROM PUBLIC;

-- 2. entry_close_unpaid_order(context, booking, lease, order id, payments): closes the order the payment lane has just asked
-- about, in one transaction, under the locks and in the order of entry_abandon_unattempted. `payments` is the company's whole
-- list, each payment's evidence with its hash. True: the order is closed. False: something is not certain, and the order
-- stays open. The caller's lease proves when the company was asked: it began (90 seconds before it ends,
-- claim_payment_recovery_v1) before the first question, so the answer counts only when it began five seconds after the hold's end.
CREATE FUNCTION appointment_system.entry_close_unpaid_order(p_context uuid,p_booking uuid,p_lease uuid,p_order text,p_payments jsonb)
 RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE booking appointment_system.bookings%ROWTYPE; payment appointment_system.payment_orders%ROWTYPE; instant timestamptz;
 asked timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 IF jsonb_typeof(p_payments) IS DISTINCT FROM 'array' OR jsonb_array_length(p_payments)>100 OR EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_payments) entry WHERE NOT appointment_system.exact_keys(entry,ARRAY['entity','id','order_id',
    'status','amount','currency','amount_refunded','captured','hash'])
   OR coalesce(entry->>'id','') !~ '^pay_[A-Za-z0-9]{1,64}$' OR coalesce(entry->>'hash','') !~ '^[a-f0-9]{64}$') THEN
  RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid payment evidence'; END IF;
 PERFORM 1 FROM appointment_system.intake_settings WHERE singleton FOR SHARE;
 PERFORM 1 FROM appointment_system.checkout_contexts WHERE id=p_context FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='checkout ownership mismatch'; END IF;
 SELECT * INTO booking FROM appointment_system.bookings WHERE id=p_booking AND context_id=p_context FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='checkout ownership mismatch'; END IF;
 PERFORM 1 FROM appointment_system.slot_claims WHERE booking_id=p_booking ORDER BY id FOR UPDATE;
 SELECT * INTO payment FROM appointment_system.payment_orders WHERE booking_id=p_booking FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='order intent missing'; END IF;
 instant:=clock_timestamp();
 IF payment.lease_token IS DISTINCT FROM p_lease OR p_lease IS NULL OR payment.lease_expires_at<=instant THEN RETURN false; END IF;
 IF payment.resolution='provider_terminal' THEN RETURN true; END IF;
 asked:=payment.lease_expires_at-interval '90 seconds';
 IF payment.resolved_at IS NOT NULL OR payment.state<>'ready' OR payment.provider_order_id IS DISTINCT FROM p_order
  OR booking.state NOT IN ('held','expired') OR booking.hold_expires_at IS NULL OR booking.hold_expires_at+interval '5 seconds'>asked THEN RETURN false; END IF;
 -- A full page may hide another payment; one that is not plainly failed is money that may be on its way.
 IF jsonb_array_length(p_payments)>=100
  OR (SELECT count(DISTINCT entry->>'id') FROM jsonb_array_elements(p_payments) entry)<>jsonb_array_length(p_payments)
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payments) entry WHERE entry->>'entity' IS DISTINCT FROM 'payment'
   OR entry->>'order_id' IS DISTINCT FROM p_order OR entry->>'status' IS DISTINCT FROM 'failed'
   OR entry->'captured' IS DISTINCT FROM 'false'::jsonb OR entry->'amount_refunded' IS DISTINCT FROM '0'::jsonb
   OR entry->'amount' IS DISTINCT FROM to_jsonb(booking.amount_paise) OR entry->>'currency' IS DISTINCT FROM booking.currency) THEN
  RETURN false; END IF;
 -- What the website itself knows: money taken or in question, a payment the list does not show, or one heard of since the
 -- company was asked.
 IF EXISTS(SELECT 1 FROM appointment_system.accepted_payments WHERE booking_id=p_booking)
  OR EXISTS(SELECT 1 FROM appointment_system.payment_cases WHERE booking_id=p_booking)
  OR EXISTS(SELECT 1 FROM appointment_system.payment_observations o WHERE o.booking_id=p_booking
   AND (o.captured OR o.refunded_paise>0 OR o.status IN ('captured','refunded') OR (o.status<>'failed' AND o.observed_at>=asked)
    OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_payments) entry WHERE entry->>'id'=o.payment_id)))
  -- A saved notice still to be read: the browser's own proof of a payment (checkout.verified), or the company's word.
  OR EXISTS(SELECT 1 FROM appointment_system.provider_inbox n WHERE n.provider='razorpay' AND n.processed_at IS NULL
   AND n.account_id=payment.merchant_id AND n.environment=payment.mode AND n.payload->>'event' IS DISTINCT FROM 'payment.failed'
   AND (n.payload->>'order_id'=p_order OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payments) entry
    WHERE entry->>'id'=n.payload->>'payment_id'))) THEN RETURN false; END IF;
 INSERT INTO appointment_system.payment_observations(id,booking_id,merchant_id,mode,payment_id,provider_order_id,evidence_hash,status,
  amount_paise,currency,refunded_paise,captured)
 SELECT gen_random_uuid(),p_booking,payment.merchant_id,payment.mode,entry->>'id',p_order,entry->>'hash','failed',booking.amount_paise,
  booking.currency,0,false FROM jsonb_array_elements(p_payments) entry
 ON CONFLICT(merchant_id,mode,payment_id,evidence_hash) DO NOTHING;
 UPDATE appointment_system.bookings SET state='expired' WHERE id=p_booking AND state='held';
 UPDATE appointment_system.slot_claims SET released_at=instant WHERE booking_id=p_booking AND released_at IS NULL;
 -- The lease stays with the lane, which says when to look again; if it never comes back, the lease ends and another look begins.
 UPDATE appointment_system.payment_orders SET resolution='provider_terminal',resolved_at=instant,recovery_followup=true
 WHERE booking_id=p_booking;
 UPDATE appointment_system.checkout_contexts SET active_checkout_id=NULL WHERE id=p_context AND active_checkout_id=p_booking;
 RETURN true;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_close_unpaid_order(uuid,uuid,uuid,text,jsonb) FROM PUBLIC;

CREATE FUNCTION appointment_system.close_unpaid_order(p_context uuid,p_booking uuid,p_lease uuid,p_order text,p_payments jsonb)
 RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
BEGIN PERFORM appointment_system.require_registered_caller(ARRAY['worker']);
 RETURN appointment_system.entry_close_unpaid_order(p_context,p_booking,p_lease,p_order,p_payments); END $function$;
REVOKE ALL ON FUNCTION appointment_system.close_unpaid_order(uuid,uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION appointment_system.close_unpaid_order(uuid,uuid,uuid,text,jsonb) TO appointment_system_worker_access;

-- 2b. abandon_unattempted, re-made from its running definition (001). Change, marked "091": the worker's login may call it. The
-- lane has always called it for an order the website never asked the company for (it stopped between the two): no order, so
-- no payment, can exist. Refused there, the lane failed on that order again and again, and the customer stayed held by it.
CREATE OR REPLACE FUNCTION appointment_system.abandon_unattempted(p_context uuid, p_booking uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN PERFORM appointment_system.require_registered_caller(ARRAY['web','worker']); -- 091
 RETURN appointment_system.entry_abandon_unattempted(p_context, p_booking); END $function$;
GRANT EXECUTE ON FUNCTION appointment_system.abandon_unattempted(uuid,uuid) TO appointment_system_worker_access;

-- 3. claim_payment_recovery_v1, re-made from its running definition (001). Changes, marked "091": a closed order is looked at
-- while its follow-up lasts, always after every order still open or confirmed; the lane is told the order's resolution.
CREATE OR REPLACE FUNCTION appointment_system.claim_payment_recovery_v1(p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE result jsonb;
BEGIN
    IF p_limit NOT BETWEEN 1 AND 20 OR p_limit IS NULL THEN
        RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid recovery batch';
    END IF;
    WITH due AS (
        SELECT p.booking_id FROM appointment_system.payment_orders p
        WHERE (p.resolved_at IS NULL OR (p.recovery_followup AND p.resolution='confirmed')
            OR (p.recovery_followup AND p.resolution='provider_terminal')) AND p.next_check_at<=clock_timestamp() -- 091
          AND (p.lease_expires_at IS NULL OR p.lease_expires_at<=clock_timestamp())
          AND (p.state<>'creating' OR p.attempted_at<=clock_timestamp()-interval '30 seconds')
        ORDER BY p.resolution IS NOT DISTINCT FROM 'provider_terminal',p.next_check_at,p.booking_id LIMIT -- 091
          p_limit FOR UPDATE SKIP LOCKED
    ), claimed AS (
        UPDATE appointment_system.payment_orders p
          SET recovery_followup=true,lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '90 seconds',attempts=p.attempts+1
          FROM due WHERE p.booking_id=due.booking_id RETURNING p.*
    ) SELECT coalesce(jsonb_agg(jsonb_build_object('booking_id',p.booking_id,'context_id',b.context_id,
        'lease_token',p.lease_token,'attempts',p.attempts,'merchant_id',p.merchant_id,'mode',p.mode,
        'credential_version',p.credential_version,'provider_order_id',p.provider_order_id,'state',p.state,
        'amount_paise',b.amount_paise,'currency',b.currency,'hold_expires_at',b.hold_expires_at,
        'server_now',clock_timestamp(),'recovery_cursor',p.recovery_cursor,'order_search_skip',p.order_search_skip,'resolution',p.resolution)), '[]'::jsonb)
        INTO result FROM claimed p JOIN appointment_system.bookings b ON b.id=p.booking_id;
    RETURN result;
END
$function$;

-- 4. entry_finish_payment_recovery, re-made from its running definition (001). Change, marked "091": a closed order stays in the
-- lane for four days after it was closed. An open review keeps it there as it keeps a confirmed one; a payment under way, more
-- payments to read or an error keep it for thirty days at most: by then no payment of it can still arrive, and an order whose
-- key is gone for good (a practice order after the real key took its place) must not be asked about for ever.
CREATE OR REPLACE FUNCTION appointment_system.entry_finish_payment_recovery(p_booking uuid, p_lease uuid, p_delay integer, p_cursor integer, p_skip integer, p_error text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE changed integer;
BEGIN
    IF p_delay NOT BETWEEN 15 AND 86400 OR p_delay IS NULL OR p_cursor IS NULL OR p_cursor<0 OR p_skip IS NULL OR p_skip<0 OR (p_error IS NOT NULL AND p_error !~ '^[a-z_]{1,80}$') THEN
        RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid recovery delay';
    END IF;
    UPDATE appointment_system.payment_orders SET lease_token=NULL,lease_expires_at=NULL,
      next_check_at=clock_timestamp()+make_interval(secs=>p_delay),recovery_cursor=p_cursor,order_search_skip=p_skip,recovery_followup=(EXISTS(SELECT 1 FROM appointment_system.payment_cases c WHERE c.booking_id=p_booking AND c.resolved_at IS NULL)
       OR ((p_cursor>0 OR p_error IS NOT NULL) AND (resolution IS DISTINCT FROM 'provider_terminal' OR resolved_at>clock_timestamp()-interval '30 days'))
       OR (resolution IS NOT DISTINCT FROM 'provider_terminal' AND (resolved_at>clock_timestamp()-interval '4 days'
        OR (resolved_at>clock_timestamp()-interval '30 days' AND appointment_system.payment_under_way(p_booking))))),last_recovery_error=p_error
      WHERE booking_id=p_booking AND lease_token=p_lease AND lease_expires_at>clock_timestamp();
    GET DIAGNOSTICS changed=ROW_COUNT;
    RETURN changed=1;
END
$function$;

-- 5. entry_api_wake_payment_recovery, re-made from its running definition (001). Change, marked "091": a notice about a closed
-- order brings the next look forward too, also when its four days are over.
CREATE OR REPLACE FUNCTION appointment_system.entry_api_wake_payment_recovery(p1 uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
WITH changed AS (UPDATE appointment_system.payment_orders
            SET next_check_at=least(next_check_at,clock_timestamp()),recovery_followup=recovery_followup OR resolved_at IS NOT NULL
            WHERE booking_id=p1 AND (resolved_at IS NULL OR resolution='provider_terminal') -- 091
            RETURNING booking_id) SELECT to_jsonb(count(*)) FROM changed
$function$;

-- 6. entry_studio_inbox_retry, re-made from its running definition (053). Change, marked "091": late money of a closed order
-- can be looked at again from the review list, as that of an open or confirmed one.
CREATE OR REPLACE FUNCTION appointment_system.entry_studio_inbox_retry(p_session text, p_client text, p_origin text, p_operation uuid, p_item text, p_revision integer, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE a jsonb;prior appointment_system.staff_reviews%ROWTYPE;current_revision integer;identity uuid;booking uuid;enquiry uuid;b appointment_system.bookings%ROWTYPE;
 j appointment_system.delivery_jobs%ROWTYPE;e appointment_system.enquiry_delivery_jobs%ROWTYPE;p appointment_system.payment_orders%ROWTYPE;instant timestamptz;
BEGIN
 a:=appointment_system.staff_actor(p_session,p_client,p_origin,CASE WHEN p_item LIKE 'enquiry:%' OR p_item LIKE 'enquiry-delivery:%' THEN 'enquiry' ELSE 'booking' END);
 IF a IS NULL THEN RETURN jsonb_build_object('code','access_unavailable');END IF;
 IF p_operation IS NULL OR p_item IS NULL OR p_item !~ '^(payment|delivery|enquiry-delivery):[a-f0-9-]{36}$'
 OR p_revision IS NULL OR p_revision<0 OR p_revision>=2147483647 OR coalesce(length(btrim(p_note)),0) NOT BETWEEN 2 AND 1000 OR p_note ~ '[[:cntrl:]]'
 THEN RETURN jsonb_build_object('code','invalid_request');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('appointment-staff-review:'||p_item,0));
 a:=appointment_system.staff_actor(p_session,p_client,p_origin,CASE WHEN p_item LIKE 'enquiry:%' OR p_item LIKE 'enquiry-delivery:%' THEN 'enquiry' ELSE 'booking' END);
 IF a IS NULL THEN RETURN jsonb_build_object('code','access_unavailable');END IF;
 SELECT * INTO prior FROM appointment_system.staff_reviews WHERE operation_id=p_operation;
 IF FOUND THEN
  IF prior.action<>'retry' OR prior.item_key<>p_item OR prior.actor<>a->>'actor' OR prior.note<>p_note OR prior.revision<>p_revision+1 THEN RETURN jsonb_build_object('code','request_conflict');END IF;
  RETURN jsonb_build_object('code','retry_queued','revision',prior.revision);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM appointment_system.staff_items(a->>'role') WHERE item_key=p_item) THEN RETURN jsonb_build_object('code','item_unavailable');END IF;
 SELECT coalesce(max(revision),0) INTO current_revision FROM appointment_system.staff_reviews WHERE item_key=p_item;
 IF current_revision<>p_revision THEN RETURN jsonb_build_object('code','revision_changed');END IF;
 IF EXISTS(SELECT 1 FROM appointment_system.staff_reviews WHERE item_key=p_item AND action='retry' AND created_at>clock_timestamp()-interval '1 minute') THEN RETURN jsonb_build_object('code','retry_wait');END IF;
 identity:=split_part(p_item,':',2)::uuid;instant:=clock_timestamp();
 IF p_item LIKE 'delivery:%' THEN
  SELECT booking_id INTO booking FROM appointment_system.delivery_jobs WHERE id=identity;
  SELECT * INTO b FROM appointment_system.bookings WHERE id=booking FOR SHARE;
  SELECT * INTO j FROM appointment_system.delivery_jobs WHERE id=identity FOR UPDATE;
  IF j.state NOT IN ('needs_review','retry_wait','delivery_unknown','pending','processing') OR j.lease_expires_at>instant THEN RETURN jsonb_build_object('code','retry_unavailable');END IF;
  IF appointment_system.is_email_job(j.kind,j.recipient_role) THEN
   IF j.provider_id IS NOT NULL OR (j.first_attempt_at IS NOT NULL AND instant>=j.first_attempt_at+interval '23 hours')
    OR (j.send_deadline_at IS NOT NULL AND j.send_deadline_at<=instant)
    OR (j.kind IN ('booking_ack','booking_details') AND b.starts_at<=instant)
    OR (j.kind<>'payment_review' AND (j.booking_revision<>b.revision OR (j.kind='booking_cancelled' AND b.state<>'cancelled') OR(j.kind<>'booking_cancelled' AND b.state<>'confirmed')))
    OR EXISTS(SELECT 1 FROM appointment_system.email_observations o JOIN appointment_system.delivery_jobs d ON d.id=o.job_id WHERE d.destination=j.destination AND o.event_type IN ('email.bounced','email.complained','email.suppressed'))
   THEN RETURN jsonb_build_object('code','retry_unavailable');END IF;
  ELSIF j.kind NOT IN ('booking_calendar','sheet_booking','booking_cancelled') THEN RETURN jsonb_build_object('code','retry_unavailable');END IF;
  UPDATE appointment_system.delivery_jobs SET state='pending',next_attempt_at=instant,lease_token=NULL,lease_expires_at=NULL WHERE id=identity;
 ELSIF p_item LIKE 'enquiry-delivery:%' THEN
  SELECT request_id INTO enquiry FROM appointment_system.enquiry_delivery_jobs WHERE id=identity;
  PERFORM 1 FROM appointment_system.enquiries WHERE request_id=enquiry FOR SHARE;
  SELECT * INTO e FROM appointment_system.enquiry_delivery_jobs WHERE id=identity FOR UPDATE;
  IF e.kind='verification' OR e.state NOT IN ('needs_review','retry_wait','delivery_unknown','pending','processing') OR e.lease_expires_at>instant OR e.deadline_at<=instant THEN RETURN jsonb_build_object('code','retry_unavailable');END IF;
  IF e.kind IN ('acknowledgement','practice_notice','teacher_notice') AND(e.provider_id IS NOT NULL OR(e.first_attempt_at IS NOT NULL AND instant>=e.first_attempt_at+interval '23 hours')
   OR EXISTS(SELECT 1 FROM appointment_system.enquiry_email_observations WHERE job_id=e.id AND event_type IN ('email.bounced','email.complained','email.suppressed')))
  THEN RETURN jsonb_build_object('code','retry_unavailable');END IF;
  UPDATE appointment_system.enquiry_delivery_jobs SET state='pending',next_attempt_at=instant,lease_token=NULL,lease_expires_at=NULL WHERE id=identity;
 ELSE
  IF a->>'role'<>'client' THEN RETURN jsonb_build_object('code','access_unavailable');END IF;
  SELECT booking_id INTO booking FROM appointment_system.payment_cases WHERE id=identity AND resolved_at IS NULL;
  SELECT * INTO p FROM appointment_system.payment_orders WHERE booking_id=booking FOR UPDATE;
  IF NOT FOUND OR p.lease_expires_at>instant OR (p.resolved_at IS NOT NULL AND p.resolution NOT IN ('confirmed','provider_terminal')) THEN -- 091
   RETURN jsonb_build_object('code','retry_unavailable');END IF;
  UPDATE appointment_system.payment_orders SET recovery_followup=true,next_check_at=instant WHERE booking_id=booking;
 END IF;
 INSERT INTO appointment_system.staff_reviews(operation_id,item_key,revision,actor,note,action) VALUES(p_operation,p_item,current_revision+1,a->>'actor',p_note,'retry');
 RETURN jsonb_build_object('code','retry_queued','revision',current_revision+1);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('code','request_conflict');
END $function$;

-- 7. recovery_due_work, re-made from its last text (065). Change, marked "091": a closed order's next look is due work.
CREATE OR REPLACE VIEW appointment_system.recovery_due_work AS
 SELECT
        CASE
            WHEN appointment_system.is_email_job(delivery_jobs.kind, delivery_jobs.recipient_role) THEN 'notification_email'::text
            ELSE 'booking_records'::text
        END AS lane,
        CASE
            WHEN appointment_system.is_email_job(delivery_jobs.kind, delivery_jobs.recipient_role) THEN 'booking'::text
            WHEN ((delivery_jobs.recipient_role = 'calendar'::text) OR (delivery_jobs.kind = 'booking_calendar'::text)) THEN 'calendar'::text
            WHEN (delivery_jobs.kind = 'sheet_booking'::text) THEN delivery_jobs.recipient_role
            ELSE 'calendar'::text
        END AS resource,
    GREATEST(delivery_jobs.next_attempt_at, COALESCE(delivery_jobs.lease_expires_at, delivery_jobs.next_attempt_at)) AS due
   FROM appointment_system.delivery_jobs
  WHERE ((delivery_jobs.state = ANY (ARRAY['pending'::text, 'processing'::text, 'retry_wait'::text, 'delivery_unknown'::text])) AND (appointment_system.is_email_job(delivery_jobs.kind, delivery_jobs.recipient_role) OR (delivery_jobs.kind = ANY (ARRAY['booking_calendar'::text, 'sheet_booking'::text])) OR ((delivery_jobs.kind = 'booking_cancelled'::text) AND (delivery_jobs.recipient_role = 'calendar'::text)))
    AND (delivery_jobs.next_attempt_at <> 'infinity'::timestamp with time zone))
UNION ALL
 SELECT
        CASE
            WHEN (enquiry_delivery_jobs.kind = 'verification'::text) THEN 'verification_email'::text
            WHEN (enquiry_delivery_jobs.kind = ANY (ARRAY['client_sheet'::text, 'agency_sheet'::text])) THEN 'enquiry_records'::text
            ELSE 'notification_email'::text
        END AS lane,
        CASE
            WHEN (enquiry_delivery_jobs.kind = 'verification'::text) THEN 'enquiry_code'::text
            WHEN (enquiry_delivery_jobs.kind = ANY (ARRAY['client_sheet'::text, 'agency_sheet'::text])) THEN enquiry_delivery_jobs.kind
            ELSE 'enquiry'::text
        END AS resource,
    GREATEST(enquiry_delivery_jobs.next_attempt_at, COALESCE(enquiry_delivery_jobs.lease_expires_at, enquiry_delivery_jobs.next_attempt_at)) AS due
   FROM appointment_system.enquiry_delivery_jobs
  WHERE (enquiry_delivery_jobs.state = ANY (ARRAY['pending'::text, 'processing'::text, 'retry_wait'::text, 'delivery_unknown'::text]))
UNION ALL
 SELECT 'verification_email'::text AS lane,
    'booking_code'::text AS resource,
    GREATEST(booking_verification_mail.next_attempt_at, COALESCE(booking_verification_mail.lease_expires_at, booking_verification_mail.next_attempt_at)) AS due
   FROM appointment_system.booking_verification_mail
  WHERE (booking_verification_mail.state = ANY (ARRAY['pending'::text, 'processing'::text, 'retry_wait'::text, 'delivery_unknown'::text]))
UNION ALL
 SELECT
        CASE
            WHEN (p.provider = 'resend'::text) THEN 'email_events'::text
            ELSE 'payment_events'::text
        END AS lane,
        CASE
            WHEN (p.provider <> 'resend'::text) THEN 'inbox'::text
            WHEN (EXISTS ( SELECT 1
               FROM appointment_system.enquiry_delivery_jobs c
              WHERE ((c.id)::text = (p.payload ->> 'job_id'::text)))) THEN 'enquiry'::text
            WHEN (EXISTS ( SELECT 1
               FROM appointment_system.booking_verification_mail c
              WHERE ((c.id)::text = (p.payload ->> 'job_id'::text)))) THEN 'verification'::text
            ELSE 'booking'::text
        END AS resource,
    GREATEST(p.next_attempt_at, COALESCE(p.lease_expires_at, p.next_attempt_at)) AS due
   FROM appointment_system.provider_inbox p
  WHERE (p.processed_at IS NULL)
UNION ALL
 SELECT 'payment_events'::text AS lane,
    'resource'::text AS resource,
    GREATEST(c.next_check_at, COALESCE(c.financial_lease_until, c.next_check_at)) AS due
   FROM (appointment_system.payment_cases c
     JOIN appointment_system.financial_resource_states f ON (((f.booking_id = c.booking_id) AND (f.resource_id = split_part(c.event_key, ':'::text, 2)))))
  WHERE ((c.resolved_at IS NULL) AND ((NOT f.verified) OR (f.attention_reason IS NOT NULL) OR (f.status = ANY (ARRAY['pending'::text, 'open'::text, 'under_review'::text]))))
UNION ALL
 SELECT 'payment'::text AS lane,
    'order'::text AS resource,
    GREATEST(payment_orders.next_check_at, COALESCE(payment_orders.lease_expires_at, payment_orders.next_check_at),
        CASE
            WHEN (payment_orders.state = 'creating'::text) THEN (payment_orders.attempted_at + '00:00:30'::interval)
            ELSE payment_orders.next_check_at
        END) AS due
   FROM appointment_system.payment_orders
  WHERE ((payment_orders.resolved_at IS NULL) OR (payment_orders.recovery_followup AND (payment_orders.resolution = 'confirmed'::text))
    OR (payment_orders.recovery_followup AND (payment_orders.resolution = 'provider_terminal'::text))) -- 091
UNION ALL
 SELECT 'control_publication'::text AS lane,
    'display'::text AS resource,
    (statement_timestamp() + make_interval(secs => (((publication.h ->> 'due'::text))::integer)::double precision)) AS due
   FROM ( SELECT appointment_system.control_publication_schedule() AS h) publication
  WHERE ((publication.h ->> 'due'::text) IS NOT NULL)
UNION ALL
 SELECT 'maintenance'::text AS lane,
    'temporary'::text AS resource,
    (min(google_attempts.expires_at) + '24:00:00'::interval) AS due
   FROM appointment_system.google_attempts
UNION ALL
 SELECT 'maintenance'::text AS lane,
    'temporary'::text AS resource,
    (min(s.expires_at) + '24:00:00'::interval) AS due
   FROM appointment_system.studio_sessions s
  WHERE (NOT (EXISTS ( SELECT 1
           FROM appointment_system.google_attempts a
          WHERE (a.session_digest = s.digest))))
UNION ALL
 SELECT 'maintenance'::text AS lane,
    'temporary'::text AS resource,
    (min(request_limits.expires_at) + '24:00:00'::interval) AS due
   FROM appointment_system.request_limits
UNION ALL
 SELECT 'maintenance'::text AS lane,
    'temporary'::text AS resource,
    min(enquiries.code_expires_at) AS due
   FROM appointment_system.enquiries
  WHERE (enquiries.code_ciphertext IS NOT NULL)
UNION ALL SELECT CASE WHEN record_kind='booking' THEN 'booking_records' ELSE 'enquiry_records' END,role||'_sheet',greatest(due_at,coalesce(lease_until,due_at)) FROM appointment_system.sheet_current_records WHERE NOT attention
UNION ALL SELECT 'maintenance','temporary',min(greatest(g.grant_expires_at,coalesce(g.refresh_lease_until,g.grant_expires_at))) FROM appointment_system.google_resources r
 JOIN appointment_system.google_resource_grants g ON g.id=r.grant_id
 WHERE appointment_system.calendar_provider(r.resource) IS NOT NULL AND g.revoked_at IS NULL
  AND g.last_error_code IS DISTINCT FROM 'google_reconnect_required'
UNION ALL SELECT 'payment','order',min(a.next_check_at) FROM appointment_system.provider_payment_accounts a
 WHERE a.state='active' AND a.problem IN ('credentials_refused','host_keys_missing')
  AND appointment_system.provider_payment_route_online(a.provider_id)
 HAVING count(*)>0
-- 053's rows (s2.md section 4): due message rows per lane (pending, or a lease that ran out) and the 30-minute
-- "Meet waiting" check. Held and not-sent rows, delivery reports and removals are never due here.
UNION ALL SELECT m.lane,CASE WHEN m.lane='verification_sms' THEN 'code' ELSE 'message' END,
  greatest(m.next_attempt_at,coalesce(m.lease_expires_at,m.next_attempt_at))
 FROM appointment_system.message_jobs m WHERE m.state IN ('pending','processing')
UNION ALL SELECT 'messages','message',min(w.due) FROM appointment_system.message_meet_waiting w HAVING count(*)>0
;

-- Part 2. One refund, told once.
--
-- The website hears of money given back on two roads, in either order: the refund itself (rfnd_..., a signed notice and then the
-- company's own answer) and the payment's running total (`amount_refunded`). Each road wrote its own item and its own email.
-- Now the refund itself is what is told, once, when the company says how it ended (`processed` or `failed`); the running total
-- is told only for money no refund the website knows explains, and then that money's own refund, heard of later, is not told
-- again. `pay_...:refund_observed:rfnd_...` and `pay_...:refund_observed:<total in paise>` name the two kinds of email.

-- 8. message_review, re-made from its running definition (053). Change, marked "091": a review's key may name, after the
-- reason, which refund or which total it is about; the payment and the reason are read as before.
CREATE OR REPLACE FUNCTION appointment_system.message_review(p_event_key text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE WHEN p_event_key ~ '^pay_[A-Za-z0-9]{1,64}:[a-z_]{1,40}(:[A-Za-z0-9_]{1,80})?$' THEN -- 091
  jsonb_build_object('payment_id',split_part(p_event_key,':',1),'reason',split_part(p_event_key,':',2)) END
$function$;

-- 9. refund_known(booking, payment): what the refunds the website knows of one payment add up to, in paise, however they
-- ended: one that failed was told by itself too, and Razorpay does not say whether the payment's total goes on counting it.
-- (Where it does not, a new refund as large as the failed one is told by its own notice, never by the total alone; and the
-- total never closes a cancellation's item with money that failed to go back.)
CREATE FUNCTION appointment_system.refund_known(p_booking uuid,p_merchant text,p_mode text,p_payment text) RETURNS bigint
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT coalesce(sum(amount_paise),0)::bigint FROM appointment_system.financial_resource_states WHERE booking_id=p_booking
  AND merchant_id=p_merchant AND mode=p_mode AND payment_id=p_payment AND kind='refund'
$function$;
REVOKE ALL ON FUNCTION appointment_system.refund_known(uuid,text,text,text) FROM PUBLIC;

-- 10. refund_total_told(booking, payment): the largest running total an email already told, in paise; 0 where none did. An
-- email of an older release names no total: then it is the total seen by the moment its item was opened.
CREATE FUNCTION appointment_system.refund_total_told(p_booking uuid,p_merchant text,p_mode text,p_payment text) RETURNS bigint
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT greatest(
  coalesce((SELECT max(split_part(event_key,':',3)::bigint) FROM appointment_system.delivery_jobs WHERE kind='payment_review'
   AND booking_id=p_booking AND split_part(event_key,':',1)=p_payment AND event_key ~ '^[^:]+:refund_observed:[0-9]{1,18}$'),0),
  coalesce((SELECT max(o.refunded_paise) FROM appointment_system.payment_observations o JOIN appointment_system.payment_cases c
    ON c.booking_id=o.booking_id AND c.event_key=p_payment||':refund_observed' AND o.observed_at<=c.financial_first_seen
   WHERE o.booking_id=p_booking AND o.merchant_id=p_merchant AND o.mode=p_mode AND o.payment_id=p_payment
    AND EXISTS(SELECT 1 FROM appointment_system.delivery_jobs WHERE kind='payment_review' AND booking_id=p_booking
     AND event_key=p_payment||':refund_observed')),0))
$function$;
REVOKE ALL ON FUNCTION appointment_system.refund_total_told(uuid,text,text,text) FROM PUBLIC;

-- 11. refund_told(booking, refund fact): this refund was told already: in its own email, whatever its status was then and
-- whatever the booking's revision, or as part of a running total. It is part of that total when it was made by the time the
-- total was first seen (a minute allows for two clocks) and the total covers it together with every other refund made by then.
-- One that failed is told by its own email alone: a total says that money went back, never that some of it did not.
CREATE FUNCTION appointment_system.refund_told(p_booking uuid,p_merchant text,p_mode text,p_fact jsonb) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT EXISTS(SELECT 1 FROM appointment_system.delivery_jobs WHERE kind='payment_review' AND booking_id=p_booking
   AND (event_key=(p_fact->>'payment_id')||':refund_observed:'||(p_fact->>'id')
    OR starts_with(event_key,'financial:'||(p_fact->>'id')||':')))
  OR p_fact->>'status' IS DISTINCT FROM 'failed' AND EXISTS(SELECT 1 FROM (SELECT told.paise,(SELECT min(o.observed_at) FROM appointment_system.payment_observations o
     WHERE o.booking_id=p_booking AND o.merchant_id=p_merchant AND o.mode=p_mode AND o.payment_id=p_fact->>'payment_id'
      AND o.refunded_paise>=told.paise)+interval '1 minute' AS seen
    FROM (SELECT appointment_system.refund_total_told(p_booking,p_merchant,p_mode,p_fact->>'payment_id') AS paise) told
    WHERE told.paise>0) total
   WHERE to_timestamp((p_fact->>'created_at')::bigint)<=total.seen AND total.paise>=(SELECT coalesce(sum(r.amount_paise),0)
    FROM appointment_system.financial_resource_states r WHERE r.booking_id=p_booking AND r.merchant_id=p_merchant AND r.mode=p_mode
     AND r.payment_id=p_fact->>'payment_id' AND r.kind='refund' AND r.status<>'failed'
     AND to_timestamp((r.fact->>'created_at')::bigint)<=total.seen))
$function$;
REVOKE ALL ON FUNCTION appointment_system.refund_told(uuid,text,text,jsonb) FROM PUBLIC;

-- 12. cancellation_refunded(booking, payment, amount, total): this amount, given back on the payment the booking was confirmed
-- by, is exactly what its cancellation owes: the engine itself judged `refund` with this very amount (cancel_facts, 088), the
-- item is still open or was closed as made, and with it the company says the whole payment is back. Then the item, if open, is
-- closed as made, `closed_by` naming the company's refund, and true: nobody has to check anything. A part of it, another
-- amount, a booking that stands, a cancellation for a person to judge, or an item closed as "no refund": false.
CREATE FUNCTION appointment_system.cancellation_refunded(p_booking uuid,p_merchant text,p_mode text,p_payment text,p_amount bigint,
 p_total bigint,p_by text) RETURNS boolean
 LANGUAGE plpgsql SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
BEGIN
 PERFORM 1 FROM appointment_system.booking_refund_items i JOIN appointment_system.bookings b ON b.id=i.booking_id
  JOIN appointment_system.staff_appointment_actions made ON made.operation_id=i.operation_id
  JOIN appointment_system.accepted_payments a ON a.booking_id=b.id
 WHERE i.booking_id=p_booking AND b.state='cancelled' AND i.outcome IS DISTINCT FROM 'no_refund'
  AND made.cancel_facts->>'verdict'='refund' AND made.cancel_facts->'refund_paise'=to_jsonb(p_amount)
  AND a.merchant_id=p_merchant AND a.mode=p_mode AND a.payment_id=p_payment AND p_amount>0 AND p_total=b.amount_paise
 FOR UPDATE OF i;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE appointment_system.booking_refund_items SET outcome='refund_made',closed_at=clock_timestamp(),closed_by='razorpay:'||p_by
 WHERE booking_id=p_booking AND outcome IS NULL;
 RETURN true;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.cancellation_refunded(uuid,text,text,text,bigint,bigint,text) FROM PUBLIC;

-- 13. entry_observe_payment, re-made from its running definition (036). Changes, marked "091":
--   - a payment heard to have failed after the hold's end brings the lane's next look forward: it may have been the last one;
--   - one heard to be under way on a closed order whose four days are over puts that order in the lane again: the money may
--     arrive without another notice;
--   - money given back is told only as far as no known refund and no earlier email explains it, and not at all when it is
--     exactly what the cancellation owes; one item for each payment, opened again when more comes back;
--   - one review sends one email, also when the booking was moved or cancelled between two looks (the revision is part of an
--     email's identity, so the next look sent it again).
CREATE OR REPLACE FUNCTION appointment_system.entry_observe_payment(p_context uuid, p_booking uuid, p_merchant text, p_mode text, p_version text, p_payment text, p_order text, p_hash text, p_status text, p_amount bigint, p_currency text, p_refunded bigint, p_captured boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE booking appointment_system.bookings%ROWTYPE;
        payment appointment_system.payment_orders%ROWTYPE;
        accepted appointment_system.accepted_payments%ROWTYPE;
        observation uuid; reason text; financial_event_key text; explained bigint; -- 091
BEGIN
    PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
    PERFORM 1 FROM appointment_system.intake_settings WHERE singleton FOR SHARE;
    PERFORM 1 FROM appointment_system.checkout_contexts WHERE id=p_context FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='checkout ownership mismatch'; END IF;
    SELECT * INTO booking FROM appointment_system.bookings WHERE id=p_booking AND context_id=p_context FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='checkout ownership mismatch'; END IF;
    PERFORM 1 FROM appointment_system.slot_claims WHERE booking_id=p_booking ORDER BY id FOR UPDATE;
    SELECT * INTO payment FROM appointment_system.payment_orders WHERE booking_id=p_booking FOR UPDATE;
    IF NOT FOUND OR payment.merchant_id IS DISTINCT FROM p_merchant
       OR payment.mode IS DISTINCT FROM p_mode OR payment.credential_version IS DISTINCT FROM p_version THEN
        RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='payment identity mismatch';
    END IF;
    IF p_payment IS NULL OR p_payment !~ '^pay_[A-Za-z0-9]{1,64}$'
       OR p_order IS NULL OR p_order !~ '^order_[A-Za-z0-9]{1,64}$'
       OR p_status IS NULL OR p_status NOT IN ('created','authorized','captured','refunded','failed')
       OR p_captured IS NULL THEN
        RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid payment evidence';
    END IF;
    INSERT INTO appointment_system.payment_observations(
        id,booking_id,merchant_id,mode,payment_id,provider_order_id,evidence_hash,status,
        amount_paise,currency,refunded_paise,captured
    ) VALUES(gen_random_uuid(),p_booking,p_merchant,p_mode,p_payment,p_order,p_hash,p_status,
             p_amount,p_currency,p_refunded,p_captured)
    ON CONFLICT(merchant_id,mode,payment_id,evidence_hash) DO NOTHING;
    SELECT id INTO observation FROM appointment_system.payment_observations
      WHERE booking_id=p_booking AND merchant_id=p_merchant AND mode=p_mode
        AND payment_id=p_payment AND evidence_hash=p_hash;
    IF observation IS NULL THEN
        RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='payment evidence belongs to another booking';
    END IF;
    -- Uncaptured attempts are recorded, but cannot resolve the entire order.
    IF p_status NOT IN ('captured','refunded') AND NOT p_captured AND p_refunded=0 THEN
        IF p_status='failed' AND payment.resolved_at IS NULL AND booking.hold_expires_at<=clock_timestamp() THEN -- 091
            UPDATE appointment_system.payment_orders SET next_check_at=least(next_check_at,clock_timestamp()) WHERE booking_id=p_booking;
        ELSIF p_status<>'failed' AND payment.resolution='provider_terminal' AND NOT payment.recovery_followup THEN -- 091
            UPDATE appointment_system.payment_orders SET next_check_at=clock_timestamp(),recovery_followup=true WHERE booking_id=p_booking;
        END IF;
        RETURN 'observed';
    END IF;
    SELECT * INTO accepted FROM appointment_system.accepted_payments WHERE booking_id=p_booking;
    IF p_order IS DISTINCT FROM payment.provider_order_id OR p_amount <> booking.amount_paise
       OR p_currency <> booking.currency THEN reason := 'payment_mismatch';
    ELSIF p_refunded > 0 OR p_status='refunded' THEN reason := 'refund_observed';
    ELSIF p_status <> 'captured' OR NOT p_captured THEN reason := 'capture_inconsistent';
    ELSIF accepted.payment_id=p_payment AND booking.state IN ('confirmed','cancelled') THEN
        RETURN CASE WHEN booking.state='confirmed' THEN 'confirmed' ELSE 'observed' END;
    ELSIF accepted.payment_id IS NOT NULL THEN reason := 'additional_payment';
    ELSIF EXISTS(SELECT 1 FROM appointment_system.accepted_payments
        WHERE merchant_id=p_merchant AND mode=p_mode AND payment_id=p_payment) THEN reason := 'payment_already_assigned';
    ELSIF NOT EXISTS(SELECT 1 FROM appointment_system.control_product_state WHERE singleton AND enabled
        AND activation_epoch=booking.activation_epoch) THEN reason := 'booking_disabled';
    ELSIF booking.state <> 'held' OR booking.hold_expires_at <= clock_timestamp()
       OR payment.resolved_at IS NOT NULL THEN reason := 'late_payment';
    ELSIF NOT EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE booking_id=p_booking
        AND released_at IS NULL AND starts_at<=booking.starts_at AND ends_at>=booking.ends_at) THEN reason := 'claim_missing';
    END IF;
    IF reason IS NOT NULL THEN
        financial_event_key := p_payment||':'||reason;
        IF reason='refund_observed' THEN -- 091
            explained := greatest(appointment_system.refund_known(p_booking,p_merchant,p_mode,p_payment),
              appointment_system.refund_total_told(p_booking,p_merchant,p_mode,p_payment));
            IF p_refunded>explained AND NOT appointment_system.cancellation_refunded(p_booking,p_merchant,p_mode,p_payment,
              p_refunded-explained,p_refunded,p_payment) THEN
                INSERT INTO appointment_system.payment_cases(id,booking_id,event_key,reason)
                  VALUES(gen_random_uuid(),p_booking,financial_event_key,reason) ON CONFLICT(booking_id,event_key) DO UPDATE
                  SET resolved_at=NULL,resolution_actor=NULL,resolution_note=NULL;
                financial_event_key := financial_event_key||':'||p_refunded;
            ELSE financial_event_key := NULL;
            END IF;
        ELSE
        INSERT INTO appointment_system.payment_cases(id,booking_id,event_key,reason)
          VALUES(gen_random_uuid(),p_booking,financial_event_key,reason)
          ON CONFLICT(booking_id,event_key) DO NOTHING;
        END IF;
        INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,event_key)
          SELECT gen_random_uuid(),p_booking,'payment_review','client',booking.revision,financial_event_key
          WHERE financial_event_key IS NOT NULL AND NOT EXISTS(SELECT 1 FROM appointment_system.delivery_jobs j WHERE j.kind='payment_review'
           AND j.booking_id=p_booking AND j.event_key=financial_event_key) -- 091
          ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
        IF booking.state IN ('held','expired') THEN
            UPDATE appointment_system.bookings SET state='payment_review' WHERE id=p_booking;
            UPDATE appointment_system.slot_claims SET released_at=clock_timestamp()
              WHERE booking_id=p_booking AND released_at IS NULL;
        END IF;
        RETURN 'payment_needs_review';
    END IF;
    INSERT INTO appointment_system.accepted_payments(booking_id,observation_id,merchant_id,mode,payment_id)
      VALUES(p_booking,observation,p_merchant,p_mode,p_payment);
    UPDATE appointment_system.bookings SET state='confirmed' WHERE id=p_booking;
    UPDATE appointment_system.payment_orders SET resolution='confirmed',resolved_at=clock_timestamp(),recovery_followup=true,next_check_at=clock_timestamp()
      WHERE booking_id=p_booking;
    UPDATE appointment_system.checkout_contexts SET active_checkout_id=NULL
      WHERE id=p_context AND active_checkout_id=p_booking;
    INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision)
      SELECT gen_random_uuid(),p_booking,kind,role,booking.revision
      FROM (VALUES ('booking_ack','customer'),('booking_ack','client'),('booking_calendar','calendar'),
                   ('sheet_booking','client_sheet'),('sheet_booking','agency_sheet')) jobs(kind,role)
      WHERE (kind<>'booking_calendar' OR booking.service_snapshot->>'meeting'='google_meet')
       AND (role<>'customer' OR booking.email IS NOT NULL)
      ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
    RETURN 'confirmed';
END
$function$;

-- 14. entry_observe_financial_resource, re-made from its running definition (001). Changes, marked "091", for refunds alone (a
-- dispute is told as before): one that is exactly what the cancellation owes closes the cancellation's item and its own, and
-- sends nothing; any other sends its one email once the company says how it ended, unless it was told already. Its item is on
-- the list from the first word about it. A refund that failed after all opens the cancellation's item again, where the
-- payment's total had closed it. And the booking is locked before its payment, as everywhere: a cancel in the same moment
-- is seen, and the same refund on the page's road no longer ends in a deadlock.
CREATE OR REPLACE FUNCTION appointment_system.entry_observe_financial_resource(p_booking uuid, p_merchant text, p_mode text, p_version text, p_fact jsonb, p_provenance text, p_hash text, p_parent jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE owned record;prior appointment_system.financial_resource_states%ROWTYPE;previous_fact jsonb;
 identity text;payment text;family text;state text;chosen text;outcome text;reason text;fact_id uuid;total bigint;
 instant timestamptz:=clock_timestamp();p_refunded bigint;parent_hash text;verified boolean;projection jsonb;projection_id uuid;projection_time timestamptz;changed boolean;inserted integer;
BEGIN
 IF p_booking IS NULL OR p_merchant IS NULL OR p_merchant !~ '^[A-Za-z0-9]{1,64}$' OR p_mode IS NULL OR p_mode NOT IN('test','live')
 OR p_version IS NULL OR length(p_version) NOT BETWEEN 1 AND 128 OR p_provenance IS NULL OR p_provenance NOT IN('signed_webhook','provider_fetch')
 OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR jsonb_typeof(p_fact) IS DISTINCT FROM 'object'
 OR octet_length(p_fact::text)>4096 OR (p_fact->>'version') IS DISTINCT FROM '1'
 OR (SELECT count(*) FROM jsonb_object_keys(p_fact))<>12 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_fact)k WHERE k NOT IN
 ('version','kind','id','payment_id','status','amount','currency','created_at','updated_at','respond_by','speed_requested','speed_processed'))
 OR coalesce(p_fact->>'amount','') !~ '^[1-9][0-9]{0,9}$' OR coalesce(p_fact->>'created_at','') !~ '^[1-9][0-9]{0,9}$'
 OR jsonb_typeof(p_fact->'amount') IS DISTINCT FROM 'number' OR jsonb_typeof(p_fact->'created_at') IS DISTINCT FROM 'number'
 OR (p_fact->>'amount')::bigint>2147483647 OR (p_fact->>'created_at')::bigint>4102444800
 OR p_fact->>'currency' IS DISTINCT FROM 'INR' THEN
  RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid financial resource';END IF;
 identity:=p_fact->>'id';payment:=p_fact->>'payment_id';family:=p_fact->>'kind';state:=p_fact->>'status';
 IF payment IS NULL OR payment !~ '^pay_[A-Za-z0-9]{1,64}$' OR family IS NULL OR identity IS NULL OR state IS NULL
 OR (family='refund' AND (identity !~ '^rfnd_[A-Za-z0-9]{1,64}$' OR state NOT IN('pending','processed','failed')))
 OR (family='dispute' AND (identity !~ '^disp_[A-Za-z0-9]{1,64}$' OR state NOT IN('open','under_review','won','lost','closed')))
 OR family NOT IN('refund','dispute') THEN RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid financial resource identity';END IF;
 FOR projection IN SELECT jsonb_build_object('field',k,'value',p_fact->k) FROM unnest(ARRAY['updated_at','respond_by'])k LOOP
  IF jsonb_typeof(projection->'value')<>'null' AND (jsonb_typeof(projection->'value')<>'number'
   OR projection->>'value' !~ '^[1-9][0-9]{0,9}$' OR (projection->>'value')::bigint NOT BETWEEN (p_fact->>'created_at')::bigint AND 4102444800) THEN
   RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid financial resource time';END IF;
 END LOOP;
 IF (family='refund' AND p_fact->>'respond_by' IS NOT NULL)
 OR (family='dispute' AND (p_fact->>'speed_requested' IS NOT NULL OR p_fact->>'speed_processed' IS NOT NULL))
 OR (p_fact->>'speed_requested' IS NOT NULL AND p_fact->>'speed_requested' NOT IN('normal','optimum','instant'))
 OR (p_fact->>'speed_processed' IS NOT NULL AND p_fact->>'speed_processed' NOT IN('normal','optimum','instant')) THEN
  RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='invalid financial resource metadata';END IF;
 -- Serialize resource projections per original booking. No remote request holds this lock.
 PERFORM pg_advisory_xact_lock_shared(83124,5); -- 091
 PERFORM pg_advisory_xact_lock_shared(83124,4); -- 091
 PERFORM 1 FROM appointment_system.bookings WHERE id=p_booking FOR UPDATE; -- 091
 SELECT o.merchant_id,o.mode,o.credential_version,o.provider_order_id AS order_id,b.amount_paise,b.currency INTO owned FROM appointment_system.payment_orders o JOIN appointment_system.bookings b ON b.id=o.booking_id
 WHERE b.id=p_booking FOR UPDATE OF o;
 IF NOT FOUND OR owned.merchant_id IS DISTINCT FROM p_merchant OR owned.mode IS DISTINCT FROM p_mode OR owned.credential_version IS DISTINCT FROM p_version
 OR owned.order_id IS NULL OR (p_fact->>'amount')::bigint>owned.amount_paise OR owned.currency<>'INR' THEN
  RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='financial resource ownership mismatch';END IF;
 IF jsonb_typeof(p_parent) IS DISTINCT FROM 'object' OR octet_length(p_parent::text)>2048
 OR (SELECT count(*) FROM jsonb_object_keys(p_parent))<>8
 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_parent)k WHERE k NOT IN('entity','id','order_id','status','amount','currency','amount_refunded','captured'))
 OR p_parent->>'entity' IS DISTINCT FROM 'payment' OR p_parent->>'id' IS DISTINCT FROM payment
 OR p_parent->>'order_id' IS DISTINCT FROM owned.order_id OR p_parent->>'currency' IS DISTINCT FROM owned.currency
 OR jsonb_typeof(p_parent->'amount') IS DISTINCT FROM 'number' OR coalesce(p_parent->>'amount','') !~ '^[1-9][0-9]{0,9}$'
 OR (p_parent->>'amount')::bigint IS DISTINCT FROM owned.amount_paise
 OR jsonb_typeof(p_parent->'amount_refunded') IS DISTINCT FROM 'number' OR coalesce(p_parent->>'amount_refunded','') !~ '^[0-9]{1,10}$'
 OR (p_parent->>'amount_refunded')::bigint NOT BETWEEN 0 AND owned.amount_paise
 OR jsonb_typeof(p_parent->'captured') IS DISTINCT FROM 'boolean'
 OR p_parent->>'status' IS NULL OR p_parent->>'status' NOT IN('created','authorized','captured','refunded','failed') THEN
  RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='financial parent evidence mismatch';END IF;
 p_refunded:=(p_parent->>'amount_refunded')::bigint;
 parent_hash:=encode(sha256(convert_to(p_parent::text,'UTF8')),'hex');
 INSERT INTO appointment_system.payment_observations(id,booking_id,merchant_id,mode,payment_id,provider_order_id,evidence_hash,status,
 amount_paise,currency,refunded_paise) VALUES(gen_random_uuid(),p_booking,p_merchant,p_mode,payment,owned.order_id,parent_hash,
 p_parent->>'status',owned.amount_paise,owned.currency,p_refunded)
 ON CONFLICT(merchant_id,mode,payment_id,evidence_hash) DO NOTHING;
 PERFORM pg_advisory_xact_lock(hashtextextended('project004-financial-resource:'||p_merchant||':'||p_mode||':'||identity,0));
 SELECT * INTO prior FROM appointment_system.financial_resource_states WHERE merchant_id=p_merchant AND mode=p_mode AND resource_id=identity FOR UPDATE;
 IF FOUND AND (prior.booking_id,prior.payment_id,prior.order_id,prior.kind,prior.amount_paise,prior.currency,prior.fact->>'created_at') IS DISTINCT FROM
 (p_booking,payment,owned.order_id,family,(p_fact->>'amount')::bigint,'INR',p_fact->>'created_at') THEN
  RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='financial resource association changed';END IF;
 INSERT INTO appointment_system.financial_resource_facts(booking_id,merchant_id,mode,credential_version,resource_id,provenance,evidence_hash,fact)
 VALUES(p_booking,p_merchant,p_mode,p_version,identity,p_provenance,p_hash,p_fact) ON CONFLICT DO NOTHING RETURNING id INTO fact_id;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF fact_id IS NULL THEN
  SELECT id,fact INTO fact_id,previous_fact FROM appointment_system.financial_resource_facts WHERE merchant_id=p_merchant AND mode=p_mode
   AND resource_id=identity AND provenance=p_provenance AND evidence_hash=p_hash;
  IF previous_fact IS DISTINCT FROM p_fact THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='financial evidence identity conflict';END IF;
 END IF;
 IF prior.verified AND p_provenance='provider_fetch'
 AND prior.fact->>'updated_at' IS NOT NULL AND p_fact->>'updated_at' IS NOT NULL
 AND (p_fact->>'updated_at')::bigint<(prior.fact->>'updated_at')::bigint THEN
  RETURN jsonb_build_object('code','recorded','status',prior.status,'outcome',prior.outcome,
   'verified',prior.verified,'attention_reason',prior.attention_reason);
 END IF;
 chosen:=state;projection:=p_fact;verified:=p_provenance='provider_fetch';outcome:=CASE WHEN family='dispute' AND state IN('won','lost') THEN state END;
 IF prior.verified AND p_provenance='signed_webhook' THEN
  chosen:=prior.status;projection:=prior.fact;verified:=true;outcome:=prior.outcome;reason:=prior.attention_reason;
 ELSIF prior.verified AND p_provenance='provider_fetch' THEN
  outcome:=coalesce(outcome,prior.outcome);
  IF (family='refund' AND prior.status='processed' AND state<>'processed')
   OR (family='refund' AND prior.status='failed' AND state='pending')
   OR (family='dispute' AND prior.status IN('won','lost','closed') AND state IN('open','under_review'))
   OR (family='dispute' AND prior.status='under_review' AND state='open')
   OR (family='dispute' AND prior.outcome IS NOT NULL AND state IN('won','lost') AND state<>prior.outcome) THEN
    chosen:=prior.status;projection:=prior.fact;outcome:=prior.outcome;reason:='financial_resource_conflict';
  END IF;
 END IF;
 IF NOT verified THEN reason:='signed_resource_unfetched';END IF;
 projection_id:=fact_id;projection_time:=instant;
 IF prior.resource_id IS NOT NULL AND projection=prior.fact AND verified=prior.verified THEN
  projection_id:=prior.latest_fact_id;projection_time:=prior.observed_at;END IF;
 INSERT INTO appointment_system.financial_resource_states(merchant_id,mode,resource_id,booking_id,payment_id,order_id,kind,status,outcome,amount_paise,currency,
  fact,verified,attention_reason,latest_fact_id,observed_at) VALUES(p_merchant,p_mode,identity,p_booking,payment,owned.order_id,family,chosen,outcome,
  (p_fact->>'amount')::bigint,'INR',projection,verified,reason,projection_id,projection_time)
 ON CONFLICT(merchant_id,mode,resource_id) DO UPDATE SET status=excluded.status,outcome=excluded.outcome,fact=excluded.fact,verified=excluded.verified,
  attention_reason=excluded.attention_reason,latest_fact_id=excluded.latest_fact_id,observed_at=excluded.observed_at;
 IF family='refund' AND p_provenance='provider_fetch' THEN
  SELECT coalesce(sum(rs.amount_paise),0) INTO total FROM appointment_system.financial_resource_states rs WHERE rs.merchant_id=p_merchant AND rs.mode=p_mode
   AND rs.payment_id=payment AND rs.kind='refund' AND rs.status='processed' AND rs.verified;
  IF total>owned.amount_paise OR total>p_refunded THEN
   reason:='refund_totals_conflict';UPDATE appointment_system.financial_resource_states SET attention_reason=reason
     WHERE merchant_id=p_merchant AND mode=p_mode AND resource_id=identity;
  END IF;
 END IF;
 changed:=prior.resource_id IS NULL OR (prior.status,prior.outcome,prior.verified,prior.attention_reason) IS DISTINCT FROM (chosen,outcome,verified,reason);
 reason:=coalesce(reason,'financial_'||family||'_'||chosen);
 IF changed THEN
  INSERT INTO appointment_system.payment_cases(id,booking_id,event_key,reason) VALUES(gen_random_uuid(),p_booking,payment||':'||identity,reason) ON CONFLICT(booking_id,event_key) DO UPDATE SET reason=excluded.reason,resolved_at=NULL,resolution_actor=NULL,resolution_note=NULL;
  -- 091
  IF family='refund' AND p_provenance='provider_fetch' THEN
   IF reason='financial_refund_processed' AND appointment_system.cancellation_refunded(p_booking,p_merchant,p_mode,payment,
     (p_fact->>'amount')::bigint,p_refunded,identity) THEN
    UPDATE appointment_system.payment_cases SET resolved_at=clock_timestamp(),resolution_actor='razorpay:'||identity,
     resolution_note='The refund the cancellation asked for.' WHERE booking_id=p_booking AND event_key=payment||':'||identity;
   ELSIF reason<>'financial_refund_pending' AND NOT appointment_system.refund_told(p_booking,p_merchant,p_mode,projection) THEN
    INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,event_key)
    SELECT gen_random_uuid(),p_booking,'payment_review','client',revision,payment||':refund_observed:'||identity
    FROM appointment_system.bookings WHERE id=p_booking ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
   END IF;
   IF chosen='failed' THEN
    UPDATE appointment_system.booking_refund_items SET outcome=NULL,closed_at=NULL,closed_by=NULL WHERE booking_id=p_booking
     AND closed_by IN ('razorpay:'||identity,'razorpay:'||payment);
   END IF;
  ELSIF p_provenance='provider_fetch' THEN
   INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,event_key)
   SELECT gen_random_uuid(),p_booking,'payment_review','client',revision,'financial:'||identity||':'||chosen||':'||reason
   FROM appointment_system.bookings WHERE id=p_booking ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
  END IF;
 END IF;
 RETURN jsonb_build_object('code','recorded','status',chosen,'outcome',outcome,'verified',verified,'attention_reason',CASE WHEN reason LIKE 'financial_refund_%' OR reason LIKE 'financial_dispute_%' THEN NULL ELSE reason END);
END $function$;
