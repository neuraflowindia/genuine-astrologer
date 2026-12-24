-- 2.0.0-rc.3, cancelling: the rule `refund_then_move`, what a cancellation or a move means under it, one shared cancel for
-- the staff's and the customer's own, `POST /api/booking/cancel`, what a cancelled booking says about its money when it is
-- opened again (`cancelled`), and the `booking_cancelled` grid row. Each re-made
-- function comes from its running definition (pg_get_functiondef on a database migrated 001-084) with only the change
-- named above it, marked "088" inside. No table and no column (085 section 1 holds this release's schema). A website that
-- sets none of the new settings, and a booking made under an older rule, are answered exactly as before.
--
-- Grants: `my_booking_open` and `api_booking_cancel` to the web login; the move's function the logins call, which gains an
-- argument, gets back the grants it had. Everything else keeps what it had or is closed.
SET LOCAL ROLE appointment_system_owner;

-- Part 1. The rule.

-- 1. booking_money_held(booking): what the website still holds of the payment accepted for this booking, in paise: the
-- accepted amount less what Razorpay has said was given back. Razorpay says it twice, and either may arrive first: the
-- payment's own summary (`refunded_paise`, a running total) and each refund by itself (financial_resource_states). They
-- speak of the same money, so the larger of the two counts, never both; a refund counts once it is `processed` (one still
-- pending may yet fail). One that failed gave nothing back, also where the running total has counted it. NULL: no payment
-- was accepted.
CREATE FUNCTION appointment_system.booking_money_held(p_booking uuid) RETURNS bigint
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT greatest(accepted.amount_paise-(SELECT greatest(coalesce(max(seen.refunded_paise),0)
    -coalesce(sum(refund.amount_paise) FILTER(WHERE refund.status='failed'),0),
   coalesce(sum(refund.amount_paise) FILTER(WHERE refund.status='processed'),0))
  FROM appointment_system.financial_resource_states refund WHERE refund.booking_id=p_booking AND refund.merchant_id=a.merchant_id
   AND refund.mode=a.mode AND refund.payment_id=a.payment_id AND refund.kind='refund'),0)::bigint
 FROM appointment_system.accepted_payments a
 JOIN appointment_system.payment_observations accepted ON accepted.id=a.observation_id
 LEFT JOIN appointment_system.payment_observations seen ON seen.booking_id=a.booking_id AND seen.merchant_id=a.merchant_id
  AND seen.mode=a.mode AND seen.payment_id=a.payment_id
 WHERE a.booking_id=p_booking GROUP BY accepted.amount_paise,a.merchant_id,a.mode,a.payment_id
$function$;
REVOKE ALL ON FUNCTION appointment_system.booking_money_held(uuid) FROM PUBLIC;

-- 2. cancellation_verdict(booking, who asked, instant): what cancelling this booking at this instant means under its own
-- frozen rule; to act on it, call it with the booking's row locked. NULL: the booking was not made under
-- `refund_then_move`, or nothing was paid online. Otherwise {"verdict", "refund_paise", "full_until", "free_move"} and, once
-- a move ended the refund, "ended_at": when that move was made.
--
-- `hours` before the start the refund ends. A move the customer asked for in time costs nothing; one asked for later uses
-- the one free late move and ends the refund for good. A move somebody else asked for (or nobody said) never costs the
-- customer anything, and gives the customer `hours` from that moment, at most until the new start, to take the money back
-- instead. The moves are read in their order, each judged against the start it moved away from.
CREATE FUNCTION appointment_system.cancellation_verdict(b appointment_system.bookings,p_asked_by text,p_instant timestamptz)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE rule jsonb:=b.service_snapshot#>'{promise,cancellation}'; held bigint:=appointment_system.booking_money_held(b.id);
 notice interval; moved record; grace timestamptz; ended timestamptz; until timestamptz; started boolean; verdict text;
BEGIN
 IF rule->>'rule' IS DISTINCT FROM 'refund_then_move' OR held IS NULL OR p_instant IS NULL THEN RETURN NULL; END IF;
 notice:=make_interval(hours=>(rule->>'hours')::integer);
 FOR moved IN SELECT a.starts_at,a.new_starts_at,a.asked_by,a.created_at FROM appointment_system.staff_appointment_actions a
  WHERE a.booking_id=b.id AND a.action='reschedule' ORDER BY a.revision LOOP
  IF moved.asked_by='visitor' THEN
   IF ended IS NULL AND moved.created_at>greatest(moved.starts_at-notice,grace) THEN ended:=moved.created_at; END IF;
   grace:=NULL;
  ELSE
   grace:=least(moved.new_starts_at,moved.created_at+notice);
  END IF;
 END LOOP;
 until:=greatest(CASE WHEN ended IS NULL THEN b.starts_at-notice END,grace);
 started:=b.starts_at<=p_instant;
 verdict:=CASE
  WHEN p_asked_by='visitor' THEN CASE WHEN started THEN 'no_refund' WHEN p_instant<=until THEN 'refund'
   WHEN ended IS NULL THEN 'move_or_nothing' ELSE 'no_refund' END
  WHEN p_asked_by IN ('client','provider','support') THEN CASE WHEN started THEN 'refund' ELSE 'new_time_or_refund' END
  WHEN started THEN 'customer_or_astrologer_absent' ELSE 'ask_who' END;
 RETURN jsonb_build_object('verdict',verdict,'refund_paise',CASE WHEN verdict IN ('refund','new_time_or_refund') THEN held
  WHEN verdict IN ('move_or_nothing','no_refund') THEN 0 END,'full_until',until,'free_move',ended IS NULL AND NOT started)
  ||CASE WHEN ended IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('ended_at',ended) END;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.cancellation_verdict(appointment_system.bookings,text,timestamptz) FROM PUBLIC;

-- 3. booking_change_mode(booking): how the staff may change it. A person decides under `refund_then_move`, so the older
-- 12-hour guidance never contradicts it; every other booking keeps the mode of its own saved policy document.
CREATE FUNCTION appointment_system.booking_change_mode(b appointment_system.bookings) RETURNS text
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT CASE WHEN b.service_snapshot#>>'{promise,cancellation,rule}'='refund_then_move' THEN 'staff_discretion'
  ELSE appointment_system.appointment_change_mode((SELECT p.specification FROM appointment_system.booking_policies p
   WHERE p.version=b.policy_version)) END
$function$;
REVOKE ALL ON FUNCTION appointment_system.booking_change_mode(appointment_system.bookings) FROM PUBLIC;

-- 4. cancelled_email_goes(booking, instant): whether the customer gets the cancellation email. The booking has an email
-- and has not started, and the website's row `booking_cancelled`, where it has one, says so; without the row, as before.
CREATE FUNCTION appointment_system.cancelled_email_goes(b appointment_system.bookings,p_instant timestamptz) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT b.email IS NOT NULL AND b.starts_at>p_instant AND coalesce((SELECT cancelled->'email'='true'::jsonb
  FROM (SELECT appointment_system.current_business()#>'{messages,grid,booking_cancelled}') site(cancelled)
  WHERE jsonb_typeof(cancelled)='object'),true)
$function$;
REVOKE ALL ON FUNCTION appointment_system.cancelled_email_goes(appointment_system.bookings,timestamptz) FROM PUBLIC;

-- 5. cancel_confirmed_booking(booking, operation, claim, actor, reason, who asked, what the customer was shown, instant):
-- the one cancel, called by the staff's (section 7) and the customer's own (section 26), with the booking's context and
-- its row locked. Everything from the guidance to the refund item was entry_studio_appointment_cancel's (071), moved here
-- as it was, with three changes: who decides is booking_change_mode; the customer's email job follows
-- cancelled_email_goes; and the action row, written before the booking's state changes because the messages read it,
-- carries `cancel_facts` {"verdict", "refund_paise", "email"} and, for the customer's own, "shown". The choice is made by
-- cancelling, so `new_time_or_refund` is saved as `refund` and `move_or_nothing` as `no_refund`; a customer's own cancel
-- under an older rule is saved as what the page promised, the staff's as NULL. `after_state` notes the website's own
-- `booking_cancelled` row, where it decided the email. The refund item opens whatever the verdict: a person decides. What
-- the facts say is owed always has its item, also where the payment's total still counts a refund that failed.
-- Answers the facts it saved.
CREATE FUNCTION appointment_system.cancel_confirmed_booking(b appointment_system.bookings,p_operation uuid,p_claim uuid,
 p_actor text,p_reason text,p_asked_by text,p_shown jsonb,p_instant timestamptz) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE policy_mode text:=appointment_system.booking_change_mode(b); started boolean:=b.starts_at<=p_instant;
 email boolean:=appointment_system.cancelled_email_goes(b,p_instant); meant jsonb:=appointment_system.cancellation_verdict(b,p_asked_by,p_instant);
 guidance text;prior_state jsonb;snapshot jsonb;old_snapshot jsonb;facts jsonb;verdict text;
BEGIN
 verdict:=CASE WHEN meant IS NOT NULL THEN CASE meant->>'verdict' WHEN 'new_time_or_refund' THEN 'refund'
   WHEN 'move_or_nothing' THEN 'no_refund' ELSE meant->>'verdict' END
  WHEN p_shown->>'refund'='full' THEN 'refund' WHEN p_shown->>'refund'='none' THEN 'no_refund' END;
 facts:=jsonb_build_object('verdict',verdict,'refund_paise',CASE WHEN meant IS NOT NULL THEN meant->'refund_paise'
   WHEN verdict IS NOT NULL THEN p_shown->'amount_paise' END,'email',email)
  ||CASE WHEN p_shown IS NOT NULL THEN jsonb_build_object('shown',p_shown) ELSE '{}'::jsonb END;
 guidance:=CASE WHEN appointment_system.paid_outside(b.payment_method) THEN 'no_payment_received' WHEN policy_mode='staff_discretion' THEN 'staff_decision' WHEN EXISTS(SELECT 1 FROM appointment_system.staff_appointment_actions WHERE booking_id=b.id AND action='reschedule') THEN 'staff_review' WHEN b.starts_at>=p_instant+interval '24 hours' THEN 'full_refund_review' WHEN b.starts_at>=p_instant+interval '12 hours' THEN 'staff_review' ELSE 'late_reschedule_review' END;
 prior_state:=jsonb_build_object('state',b.state,'starts_at',b.starts_at,'ends_at',b.ends_at,'revision',b.revision);
 old_snapshot:=appointment_system.booking_snapshot(b.id);
 snapshot:=old_snapshot||jsonb_build_object('revision',b.revision+1,'state','cancelled','cancelled_at',p_instant)||CASE WHEN b.service_snapshot->'facts_version'='2'::jsonb THEN jsonb_build_object('amount_due_paise',0) ELSE '{}'::jsonb END;
 INSERT INTO appointment_system.staff_appointment_actions(operation_id,claim_id,booking_id,action,actor,reason,previous_revision,revision,starts_at,notice_seconds,policy_guidance,change_policy_mode,change_policy_version,before_state,after_state,asked_by,cancel_facts)
 VALUES(p_operation,p_claim,b.id,'cancel',p_actor,p_reason,b.revision,b.revision+1,b.starts_at,floor(extract(epoch FROM b.starts_at-p_instant))::bigint,guidance,policy_mode,b.policy_version,prior_state,jsonb_build_object('state','cancelled','starts_at',b.starts_at,'ends_at',b.ends_at,'revision',b.revision+1)
  ||CASE WHEN jsonb_typeof(appointment_system.current_business()#>'{messages,grid,booking_cancelled}')='object'
   THEN '{"email_row":true}'::jsonb ELSE '{}'::jsonb END,p_asked_by,facts);
 UPDATE appointment_system.bookings SET state='cancelled',cancelled_at=p_instant,revision=revision+1 WHERE id=b.id;
 UPDATE appointment_system.slot_claims SET released_at=p_instant WHERE id=p_claim;
 -- Never erase accepted evidence or revoke an in-flight completion lease.
 UPDATE appointment_system.delivery_jobs SET state='suppressed',last_error_code='appointment_cancelled'
 WHERE booking_id=b.id AND booking_revision=b.revision AND kind IN ('booking_ack','booking_details','booking_calendar')
 AND state IN ('pending','retry_wait') AND first_attempt_at IS NULL AND payload IS NULL AND provider_id IS NULL AND lease_token IS NULL;
 INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
 SELECT gen_random_uuid(),b.id,'booking_cancelled','calendar',b.revision,old_snapshot
 WHERE b.service_snapshot->>'meeting'='google_meet' AND NOT started
 ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
 INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
 SELECT gen_random_uuid(),b.id,'sheet_booking',role,b.revision+1,snapshot FROM (VALUES('client_sheet'),('agency_sheet')) roles(role);
 INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision)
 SELECT gen_random_uuid(),b.id,'booking_cancelled',role,b.revision+1 FROM (VALUES('customer'),('client')) roles(role) WHERE (role<>'customer' OR email) AND NOT started;
 IF b.payment_method='online' AND b.amount_paise>0
  AND EXISTS(SELECT 1 FROM appointment_system.accepted_payments WHERE booking_id=b.id)
  AND (coalesce((facts->>'refund_paise')::bigint,0)>0
   OR NOT EXISTS(SELECT 1 FROM appointment_system.payment_observations o JOIN appointment_system.accepted_payments a
   ON a.booking_id=o.booking_id AND a.payment_id=o.payment_id AND a.merchant_id=o.merchant_id AND a.mode=o.mode
   WHERE o.booking_id=b.id AND o.status='refunded' AND o.amount_paise>0 AND o.refunded_paise=o.amount_paise)) THEN
  INSERT INTO appointment_system.booking_refund_items(booking_id,operation_id,cause,amount_paise,currency)
  VALUES(b.id,p_operation,CASE WHEN started THEN 'did_not_take_place' ELSE 'cancelled' END,b.amount_paise,b.currency)
  ON CONFLICT(booking_id) DO NOTHING;
 END IF;
 RETURN facts;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.cancel_confirmed_booking(appointment_system.bookings,uuid,uuid,text,text,text,jsonb,timestamptz) FROM PUBLIC;

-- 6. staff_cancel_answer(operation, master): what the staff's cancel answers, read from the cancel's own record, so the
-- same operation sent again is answered the same. For the master, and only where there is something to say, also what the
-- cancel meant (`verdict`, `refund_paise`; not where nobody can say yet) and, beside it or where the website has its own
-- row `booking_cancelled`, whether the customer gets an email. A client's key gets the answer it always got (RD-49).
CREATE FUNCTION appointment_system.staff_cancel_answer(p_operation uuid,p_master boolean) RETURNS jsonb
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT jsonb_build_object('code','cancelled','revision',a.revision,'policy_guidance',a.policy_guidance,
   'did_not_take_place',coalesce((SELECT cancelled_at>=a.starts_at FROM appointment_system.bookings WHERE id=a.booking_id),false))
  ||CASE WHEN p_master AND (a.cancel_facts->>'verdict' IS NOT NULL OR a.after_state->'email_row'='true'::jsonb)
   THEN jsonb_strip_nulls(a.cancel_facts-'shown') ELSE '{}'::jsonb END
 FROM appointment_system.staff_appointment_actions a WHERE a.operation_id=p_operation
$function$;
REVOKE ALL ON FUNCTION appointment_system.staff_cancel_answer(uuid,boolean) FROM PUBLIC;

-- 7. entry_studio_appointment_cancel, re-made from its running definition (071). Changes: the work itself is
-- cancel_confirmed_booking's (section 5), and both answers are staff_cancel_answer's (section 6).
CREATE OR REPLACE FUNCTION appointment_system.entry_studio_appointment_cancel(p_session text, p_client text, p_origin text, p_operation uuid, p_claim uuid, p_revision integer, p_reason text, p_asked_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE actor text;old appointment_system.staff_appointment_actions%ROWTYPE;b appointment_system.bookings%ROWTYPE;
 booking uuid;context uuid;instant timestamptz;scope jsonb;
BEGIN
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 IF scope IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 actor:=scope->>'actor';
 IF p_operation IS NULL OR p_claim IS NULL OR p_revision IS NULL OR p_revision<1 OR p_revision>=2147483647
 OR coalesce(length(btrim(p_reason)),0) NOT BETWEEN 2 AND 500 OR p_reason ~ '[[:cntrl:]]'
 OR (p_asked_by IS NOT NULL AND p_asked_by NOT IN ('visitor','client','provider','support')) THEN RETURN jsonb_build_object('code','invalid_change'); END IF;
 -- 071: only the master says who asked (RD-49; build map 10 section 7.3).
 IF p_asked_by IS NOT NULL AND NOT appointment_system.plug_master_scope(scope) THEN RETURN jsonb_build_object('code','not_allowed'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('staff-appointment-operation:'||p_operation::text,0));
 -- 071 (P6): the booking's own saved policy document must be there (its policy_version never changes).
 SELECT s.booking_id,bk.context_id INTO booking,context FROM appointment_system.slot_claims s JOIN appointment_system.bookings bk ON bk.id=s.booking_id
  JOIN appointment_system.booking_policies p ON p.version=bk.policy_version WHERE s.id=p_claim
  AND appointment_system.staff_sees(scope,bk.resource_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('code','appointment_unavailable'); END IF;
 PERFORM 1 FROM appointment_system.checkout_contexts WHERE id=context FOR UPDATE;
 IF appointment_system.staff_scope(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 SELECT * INTO old FROM appointment_system.staff_appointment_actions WHERE operation_id=p_operation;
 IF FOUND THEN
  IF old.action<>'cancel' OR old.actor IS DISTINCT FROM actor OR old.claim_id IS DISTINCT FROM p_claim OR old.previous_revision IS DISTINCT FROM p_revision OR old.reason IS DISTINCT FROM p_reason
  OR old.asked_by IS DISTINCT FROM p_asked_by THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
  RETURN appointment_system.staff_cancel_answer(p_operation,appointment_system.plug_master_scope(scope));
 END IF;
 SELECT * INTO b FROM appointment_system.bookings WHERE id=booking FOR UPDATE;
 IF appointment_system.staff_scope(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 instant:=clock_timestamp();
 IF b.revision<>p_revision THEN RETURN jsonb_build_object('code','revision_changed'); END IF;
 IF b.state<>'confirmed' OR NOT EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE id=p_claim AND released_at IS NULL) THEN RETURN jsonb_build_object('code','appointment_unavailable'); END IF;
 IF b.starts_at>instant AND NOT appointment_system.plug_master_scope(scope) THEN
  RETURN jsonb_build_object('code','cancel_not_started'); END IF;
 IF b.starts_at+interval '30 days'<instant AND NOT appointment_system.plug_master_scope(scope) THEN
  RETURN jsonb_build_object('code','cancel_too_late'); END IF;
 PERFORM appointment_system.cancel_confirmed_booking(b,p_operation,p_claim,actor,p_reason,p_asked_by,NULL,instant);
 PERFORM appointment_system.record_staff_access(scope,'cancelled',b.id,NULL,NULL,NULL);
 RETURN appointment_system.staff_cancel_answer(p_operation,appointment_system.plug_master_scope(scope));
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_studio_appointment_cancel(text,text,text,uuid,uuid,integer,text,text) FROM PUBLIC;

-- Part 2. Who asked, on a move. The two functions gain `p_asked_by`, last and optional, so an older caller's eight
-- arguments still fit; the eight-argument ones go, so no call is ever ambiguous.
DROP FUNCTION appointment_system.studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamptz);
DROP FUNCTION appointment_system.entry_studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamptz);

-- 8. entry_studio_appointment_reschedule, re-made from its running definition (071). Changes, marked "088": the ninth
-- argument, judged, matched by a repeat and stored, never answered; and booking_change_mode in place of the policy's own.
CREATE FUNCTION appointment_system.entry_studio_appointment_reschedule(p_session text, p_client text, p_origin text, p_operation uuid, p_claim uuid, p_revision integer, p_reason text, p_start timestamp with time zone, p_asked_by text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE policy_mode text; policy_version text; prior_state jsonb; result_state jsonb; actor text;old appointment_system.staff_appointment_actions%ROWTYPE;b appointment_system.bookings%ROWTYPE;
 booking uuid;context uuid;provider text;instant timestamptz;spec jsonb;local_start timestamp;offer record;new_end timestamptz;deadline timestamptz;late boolean;old_snapshot jsonb;snapshot jsonb;
 timing jsonb;scope jsonb;unlimited boolean;old_claim tstzrange;closed boolean:=false;
BEGIN
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 IF scope IS NULL THEN RETURN jsonb_build_object('code','access_unavailable');END IF;
 actor:=scope->>'actor';
 IF p_operation IS NULL OR p_claim IS NULL OR p_revision IS NULL OR p_revision<1 OR p_revision>=2147483647
 OR p_start IS NULL OR NOT isfinite(p_start) OR coalesce(length(btrim(p_reason)),0) NOT BETWEEN 2 AND 500 OR p_reason ~ '[[:cntrl:]]'
 THEN RETURN jsonb_build_object('code','invalid_change');END IF;
 -- 088: the master may name anyone; a client's key only the customer or the provider.
 IF p_asked_by IS NOT NULL AND NOT appointment_system.plug_master_scope(scope) AND p_asked_by NOT IN ('visitor','provider')
 THEN RETURN jsonb_build_object('code','not_allowed');END IF;
 IF p_asked_by IS NOT NULL AND p_asked_by NOT IN ('visitor','client','provider','support') THEN RETURN jsonb_build_object('code','invalid_change');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('staff-appointment-operation:'||p_operation::text,0));
 -- Her id (resource_id) cannot change (043's protect_booking_resource), so it is known before the booking row is read.
 -- 071 (P6): so is the booking's own saved policy document (its policy_version never changes). 088: and its own rule.
 SELECT s.booking_id,bk.context_id,bk.resource_id,bk.policy_version,appointment_system.booking_change_mode(bk) INTO booking,context,provider,policy_version,policy_mode FROM appointment_system.slot_claims s JOIN appointment_system.bookings bk ON bk.id=s.booking_id
  JOIN appointment_system.booking_policies p ON p.version=bk.policy_version WHERE s.id=p_claim
  AND appointment_system.staff_sees(scope,bk.resource_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('code','appointment_unavailable');END IF;
 SELECT p.specification INTO spec FROM appointment_system.intake_settings s JOIN appointment_system.booking_policies p ON p.version=s.policy_version WHERE s.singleton FOR SHARE OF s;
 IF NOT FOUND THEN RETURN jsonb_build_object('code','time_unavailable'); END IF;
 unlimited:=appointment_system.plug_master_scope(scope);
 PERFORM 1 FROM appointment_system.checkout_contexts WHERE id=context FOR UPDATE;
 -- Format 3 (D5): her row before her hours are read, after the context and before the capacity window, as checkout (S16).
 PERFORM 1 FROM appointment_system.provider_profiles WHERE provider_id=provider FOR SHARE;
 IF appointment_system.staff_scope(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable');END IF;
 SELECT * INTO old FROM appointment_system.staff_appointment_actions WHERE operation_id=p_operation;
 IF FOUND THEN
  IF old.action<>'reschedule' OR old.actor IS DISTINCT FROM actor OR old.claim_id IS DISTINCT FROM p_claim OR old.previous_revision IS DISTINCT FROM p_revision
  OR old.reason IS DISTINCT FROM p_reason OR old.new_starts_at IS DISTINCT FROM p_start
  OR old.asked_by IS DISTINCT FROM p_asked_by THEN RETURN jsonb_build_object('code','request_conflict');END IF;
  RETURN jsonb_build_object('code','rescheduled','revision',old.revision,'starts_at',old.new_starts_at,'ends_at',old.new_ends_at,
   'old_time_closed',coalesce(old.after_state->'old_time_closed','false'::jsonb));
 END IF;

 SELECT * INTO b FROM appointment_system.bookings WHERE id=booking;
 -- Format 3 (session 3.1, D-100/D-103): her own gap after, the same effective value her starts below
 -- are found with (resource_schedule_starts).
 timing:=appointment_system.provider_timing(spec,provider);
 PERFORM appointment_system.lock_capacity_window(
  p_start-make_interval(mins=>(timing->>'buffer_before_minutes')::integer),
  p_start+(b.ends_at-b.starts_at)+make_interval(mins=>(timing->>'buffer_after_minutes')::integer),
  (SELECT starts_at FROM appointment_system.slot_claims WHERE id=p_claim),
  (SELECT ends_at FROM appointment_system.slot_claims WHERE id=p_claim));

 PERFORM appointment_system.lock_move_capacity(booking,
  p_start-make_interval(mins=>(timing->>'buffer_before_minutes')::integer),
  p_start+(b.ends_at-b.starts_at)+make_interval(mins=>(timing->>'buffer_after_minutes')::integer));
 SELECT * INTO b FROM appointment_system.bookings WHERE id=booking FOR UPDATE;
 IF appointment_system.staff_scope(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 instant:=clock_timestamp();
 IF b.revision<>p_revision THEN RETURN jsonb_build_object('code','revision_changed');END IF;
 IF b.state<>'confirmed' OR b.starts_at<=instant OR NOT EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE id=p_claim AND released_at IS NULL)
 THEN RETURN jsonb_build_object('code','appointment_unavailable');END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(spec->'providers') r WHERE r->>'id'=b.resource_id AND r->>'status'<>'archived') THEN RETURN jsonb_build_object('code','resource_unavailable'); END IF;
 IF p_start=b.starts_at THEN RETURN jsonb_build_object('code','invalid_change');END IF;
 late:=policy_mode='legacy_notice' AND b.starts_at<instant+interval '12 hours' AND NOT unlimited;
 IF late AND (b.preparation->'_legacy_late_reschedule_used'='true'::jsonb OR EXISTS(SELECT 1 FROM appointment_system.staff_appointment_actions WHERE booking_id=b.id AND late_exception))
 THEN RETURN jsonb_build_object('code','late_reschedule_used');END IF;
 IF late AND b.original_starts_at IS NULL AND b.reschedule_deadline_at IS NULL
 THEN RETURN jsonb_build_object('code','original_time_review_required');END IF;
 deadline:=CASE WHEN policy_mode='legacy_notice' AND NOT unlimited THEN coalesce(b.reschedule_deadline_at,CASE WHEN late THEN b.original_starts_at+interval '14 days' END) END;
 SELECT * INTO offer FROM appointment_system.resource_schedule_starts(spec,b.resource_id,
  (extract(epoch FROM b.ends_at-b.starts_at)/60)::integer,
  (p_start AT TIME ZONE (spec->>'timezone'))::date,instant,deadline) s WHERE s.starts_at=p_start;
 IF NOT FOUND THEN RETURN jsonb_build_object('code','time_unavailable'); END IF;
 new_end:=offer.ends_at;
 IF EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE id<>p_claim AND released_at IS NULL AND resource_id=b.resource_id
  AND tstzrange(starts_at,ends_at,'[)')&&tstzrange(offer.occupied_start,offer.occupied_end,'[)'))
 THEN RETURN jsonb_build_object('code','time_already_reserved'); END IF;
 prior_state:=jsonb_build_object('state',b.state,'starts_at',b.starts_at,'ends_at',b.ends_at,'revision',b.revision);
 old_snapshot:=appointment_system.booking_snapshot(b.id);
 snapshot:=old_snapshot||jsonb_build_object('revision',b.revision+1,'starts_at',p_start,'ends_at',new_end);
 SELECT tstzrange(starts_at,ends_at,'[)') INTO old_claim FROM appointment_system.slot_claims WHERE id=p_claim;
 BEGIN
  UPDATE appointment_system.slot_claims SET starts_at=offer.occupied_start,ends_at=offer.occupied_end WHERE id=p_claim;
  -- The trigger zz_close_vacated_booking_time has closed whatever of the old time a live closure covers: no closure
  -- claim could overlap the old time while the booking held it, so any that does now was made just now.
  closed:=EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE booking_id IS NULL AND released_at IS NULL
   AND resource_id=b.resource_id AND tstzrange(starts_at,ends_at,'[)')&&old_claim);
  UPDATE appointment_system.bookings SET starts_at=p_start,ends_at=new_end,revision=revision+1,
  hold_expires_at=CASE WHEN payment_method='online' THEN least(hold_expires_at,p_start) END,receipt_expires_at=greatest(receipt_expires_at,new_end+interval '24 hours'),reschedule_deadline_at=CASE WHEN policy_mode='staff_discretion' OR unlimited THEN b.reschedule_deadline_at ELSE deadline END WHERE id=b.id;
  INSERT INTO appointment_system.staff_appointment_actions(operation_id,claim_id,booking_id,action,actor,reason,previous_revision,revision,starts_at,notice_seconds,policy_guidance,new_starts_at,new_ends_at,late_exception,change_policy_mode,change_policy_version,before_state,after_state,asked_by)
  VALUES(p_operation,p_claim,b.id,'reschedule',actor,p_reason,b.revision,b.revision+1,b.starts_at,floor(extract(epoch FROM b.starts_at-instant))::bigint,
  CASE WHEN policy_mode='staff_discretion' THEN CASE WHEN appointment_system.paid_outside(b.payment_method) THEN 'no_payment_received' ELSE 'staff_decision' END WHEN late THEN 'late_reschedule_review' ELSE 'free_reschedule' END,p_start,new_end,late,policy_mode,policy_version,prior_state,jsonb_build_object('state','confirmed','starts_at',p_start,'ends_at',new_end,'revision',b.revision+1)
   ||CASE WHEN closed THEN jsonb_build_object('old_time_closed',true) ELSE '{}'::jsonb END,p_asked_by);
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
  SELECT gen_random_uuid(),b.id,'booking_cancelled','calendar',b.revision,old_snapshot
 WHERE b.service_snapshot->>'meeting'='google_meet' ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
  SELECT gen_random_uuid(),b.id,kind,role,b.revision+1,snapshot FROM(VALUES('sheet_booking','client_sheet'),('sheet_booking','agency_sheet'),('booking_calendar','calendar')) jobs(kind,role) WHERE kind<>'booking_calendar' OR b.service_snapshot->>'meeting'='google_meet';
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
  SELECT gen_random_uuid(),b.id,'booking_ack',role,b.revision+1,jsonb_build_object('booking_id',b.id,'reference',b.request_id,
  'service',b.service_snapshot->>'name','starts_at',p_start,'ends_at',new_end,'amount_paise',b.amount_paise,'currency',b.currency,'change_kind','rescheduled') FROM(VALUES('customer'),('client')) roles(role) WHERE role<>'customer' OR b.email IS NOT NULL;
 EXCEPTION WHEN exclusion_violation THEN RETURN jsonb_build_object('code','time_already_reserved');END;
 PERFORM appointment_system.record_staff_access(scope,'moved',b.id,NULL,NULL,NULL);
 RETURN jsonb_build_object('code','rescheduled','revision',b.revision+1,'starts_at',p_start,'ends_at',new_end,'old_time_closed',closed);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamptz,text) FROM PUBLIC;

-- 9. studio_appointment_reschedule, re-made from its running definition (060). Change: the ninth argument.
CREATE FUNCTION appointment_system.studio_appointment_reschedule(p_session text, p_client text, p_origin text, p_operation uuid, p_claim uuid, p_revision integer, p_reason text, p_start timestamp with time zone, p_asked_by text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['staff','company','provider']);
 PERFORM appointment_system.locked_settings_version();
 RETURN appointment_system.entry_studio_appointment_reschedule(p_session, p_client, p_origin, p_operation, p_claim, p_revision, p_reason, p_start, p_asked_by);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION appointment_system.studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamptz,text)
 TO appointment_system_company_access,appointment_system_provider_access;

-- 10. studio_move_times, re-made from its running definition (071). Change: booking_change_mode, so the times offered are
-- the times the move accepts.
CREATE OR REPLACE FUNCTION appointment_system.studio_move_times(p_session text, p_client text, p_origin text, p_claim uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE scope jsonb;spec jsonb;b appointment_system.bookings%ROWTYPE;instant timestamptz;policy_mode text;unlimited boolean;
 late boolean;deadline timestamptz;today date;duration integer;times jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['company','provider']);
 PERFORM appointment_system.locked_settings_version();
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 IF scope IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 IF p_claim IS NULL THEN RETURN jsonb_build_object('code','invalid_change'); END IF;
 -- 071 (P6): the booking's own saved policy document must be there to read its change rule.
 SELECT bk.* INTO b FROM appointment_system.slot_claims s JOIN appointment_system.bookings bk ON bk.id=s.booking_id
 WHERE s.id=p_claim AND appointment_system.staff_sees(scope,bk.resource_id)
  AND EXISTS(SELECT 1 FROM appointment_system.booking_policies p WHERE p.version=bk.policy_version);
 IF NOT FOUND THEN RETURN jsonb_build_object('code','appointment_unavailable'); END IF;
 SELECT p.specification INTO spec FROM appointment_system.intake_settings s JOIN appointment_system.booking_policies p
  ON p.version=s.policy_version WHERE s.singleton;
 policy_mode:=appointment_system.booking_change_mode(b);
 unlimited:=appointment_system.plug_master_scope(scope);
 instant:=clock_timestamp();
 IF b.state<>'confirmed' OR b.starts_at<=instant
  OR NOT EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE id=p_claim AND released_at IS NULL) THEN
  RETURN jsonb_build_object('code','appointment_unavailable'); END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(spec->'providers') r WHERE r->>'id'=b.resource_id AND r->>'status'<>'archived') THEN
  RETURN jsonb_build_object('code','resource_unavailable'); END IF;
 late:=policy_mode='legacy_notice' AND b.starts_at<instant+interval '12 hours' AND NOT unlimited;
 IF late AND (b.preparation->'_legacy_late_reschedule_used'='true'::jsonb OR EXISTS(SELECT 1
  FROM appointment_system.staff_appointment_actions WHERE booking_id=b.id AND late_exception)) THEN
  RETURN jsonb_build_object('code','late_reschedule_used'); END IF;
 IF late AND b.original_starts_at IS NULL AND b.reschedule_deadline_at IS NULL THEN
  RETURN jsonb_build_object('code','original_time_review_required'); END IF;
 deadline:=CASE WHEN policy_mode='legacy_notice' AND NOT unlimited THEN coalesce(b.reschedule_deadline_at,
  CASE WHEN late THEN b.original_starts_at+interval '14 days' END) END;
 today:=(instant AT TIME ZONE (spec->>'timezone'))::date;
 duration:=(extract(epoch FROM b.ends_at-b.starts_at)/60)::integer;
 SELECT coalesce(jsonb_agg(jsonb_build_object('starts_at',o.starts_at,'ends_at',o.ends_at) ORDER BY o.starts_at),'[]'::jsonb) INTO times
 FROM generate_series(0,13) n CROSS JOIN LATERAL appointment_system.resource_schedule_starts(spec,b.resource_id,duration,
  today+n,instant,deadline) o
 WHERE o.starts_at<>b.starts_at AND NOT EXISTS(SELECT 1 FROM appointment_system.slot_claims c
  LEFT JOIN appointment_system.bookings h ON h.id=c.booking_id
  WHERE c.id<>p_claim AND c.released_at IS NULL AND c.resource_id=b.resource_id
   AND tstzrange(c.starts_at,c.ends_at,'[)')&&tstzrange(o.occupied_start,o.occupied_end,'[)')
   AND NOT (h.state IS NOT DISTINCT FROM 'held' AND h.hold_expires_at<=instant));
 RETURN jsonb_build_object('code','ok','claim_id',p_claim,'provider_id',b.resource_id,'revision',b.revision,
  'starts_at',b.starts_at,'times',times);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.studio_move_times(text,text,text,uuid) FROM PUBLIC;

-- Part 3. What the screens show and the messages say.

-- 11. staff_appointment_answer, re-made from its running definition (071). Changes, marked "088": booking_change_mode; and
-- for a booking under `refund_then_move` the member `cancellation` {"rule", "hours", "full_until", "free_move"}, to which
-- the master's adds, before a cancel, what cancelling would mean if the customer or the provider asked, and after it what
-- it meant and who asked; `ended_by` {"at", "asked_by"}, the late move saved as the customer's that ended the refund, so a
-- move saved with the wrong name is noticed; and the master's `cancelled_online`. A client's key never learns who asked
-- (RD-49): it gets no `ended_by`, and after a cancel nothing of this.
CREATE OR REPLACE FUNCTION appointment_system.staff_appointment_answer(p_scope jsonb, p_claim uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE b appointment_system.bookings%ROWTYPE; spec jsonb; mode text; live boolean;
 master boolean:=appointment_system.plug_master_scope(p_scope); judged timestamptz; meant jsonb; made jsonb; more jsonb:='{}'::jsonb;
BEGIN
 SELECT booking.* INTO b FROM appointment_system.bookings booking JOIN appointment_system.slot_claims s ON s.booking_id=booking.id
 WHERE s.id=p_claim AND appointment_system.staff_sees(p_scope,s.resource_id)
  AND EXISTS(SELECT 1 FROM appointment_system.booking_policies p WHERE p.version=booking.policy_version);
 IF NOT FOUND THEN RETURN jsonb_build_object('code','appointment_unavailable'); END IF;
 spec:=appointment_system.current_business();
 mode:=appointment_system.booking_change_mode(b);
 live:=b.state='confirmed' AND EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE id=p_claim AND released_at IS NULL);
 -- 088: a confirmed booking is judged now; a cancelled one as it stood when it was cancelled, for the master only.
 IF b.state='confirmed' OR (master AND b.state='cancelled') THEN
  judged:=CASE WHEN b.state='cancelled' THEN b.cancelled_at ELSE clock_timestamp() END;
  SELECT jsonb_build_object('verdict',a.cancel_facts->'verdict','refund_paise',a.cancel_facts->'refund_paise','asked_by',a.asked_by,
   'online',a.actor='customer:online') INTO made FROM appointment_system.staff_appointment_actions a WHERE a.booking_id=b.id AND a.action='cancel';
  meant:=appointment_system.cancellation_verdict(b,'visitor',judged);
  IF meant IS NOT NULL THEN
   more:=jsonb_build_object('cancellation',(b.service_snapshot#>'{promise,cancellation}')
    ||jsonb_build_object('full_until',meant->'full_until','free_move',meant->'free_move')
    ||CASE WHEN NOT master THEN '{}'::jsonb WHEN b.state='confirmed' THEN jsonb_build_object(
     'if_customer',meant-'full_until'-'free_move'-'ended_at',
     'if_provider',appointment_system.cancellation_verdict(b,'provider',judged)-'full_until'-'free_move'-'ended_at')
     ELSE coalesce(made-'online','{}'::jsonb) END
    ||CASE WHEN master AND meant ? 'ended_at' THEN jsonb_build_object('ended_by',
     jsonb_build_object('at',meant->'ended_at','asked_by','visitor')) ELSE '{}'::jsonb END);
  END IF;
  IF made->'online'='true'::jsonb THEN more:=more||'{"cancelled_online":true}'::jsonb; END IF;
 END IF;
 RETURN jsonb_build_object('appointment_changes',mode,'code','ok','claim_id',p_claim,'revision',b.revision,'state',b.state,'name',b.full_name,
 'service',b.service_snapshot->>'name','reference',b.request_id,'starts_at',b.starts_at,'ends_at',b.ends_at,
 'can_cancel',live AND (appointment_system.plug_master_scope(p_scope) OR (b.starts_at<=clock_timestamp()
   AND b.starts_at+interval '30 days'>=clock_timestamp())),
 'can_reschedule',live AND b.starts_at>clock_timestamp() AND EXISTS(SELECT 1 FROM jsonb_array_elements(spec->'providers') r WHERE r->>'id'=b.resource_id AND r->>'status'<>'archived'),
 'policy_guidance',CASE WHEN appointment_system.paid_outside(b.payment_method) THEN 'no_payment_received' WHEN mode='staff_discretion' THEN 'staff_decision' WHEN EXISTS(SELECT 1 FROM appointment_system.staff_appointment_actions WHERE booking_id=b.id AND action='reschedule') THEN 'staff_review' WHEN b.starts_at>=clock_timestamp()+interval '24 hours' THEN 'full_refund_review'
 WHEN b.starts_at>=clock_timestamp()+interval '12 hours' THEN 'staff_review' ELSE 'late_reschedule_review' END)||CASE WHEN b.service_snapshot->'facts_version'='2'::jsonb THEN jsonb_build_object('resource_id',b.resource_id,'resource_name',b.service_snapshot->>'resource_name','payment_method',b.payment_method) ELSE jsonb_build_object('resource_id',b.resource_id) END
 ||CASE WHEN b.booking_number IS NOT NULL AND NOT coalesce(b.service_snapshot->'settings_version'='3'::jsonb,false) THEN jsonb_build_object('booking_number',b.booking_number) ELSE '{}'::jsonb END
 ||CASE WHEN b.service_snapshot->'settings_version'='3'::jsonb THEN jsonb_build_object('booking_for',b.booking_for)
   ||appointment_system.staff_booking_facts(b,p_scope,clock_timestamp()) ELSE '{}'::jsonb END||more;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.staff_appointment_answer(jsonb,uuid) FROM PUBLIC;

-- 12. queue_format3_booking, re-made from its running definition (080). Changes, marked "088": the customer's "cancelled"
-- follows the grid row `booking_cancelled` where the website has one, and says when a full refund is owed.
CREATE OR REPLACE FUNCTION appointment_system.queue_format3_booking(p_booking uuid, p_event text, p_previous jsonb, p_event_key text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE b appointment_system.bookings%ROWTYPE; spec jsonb:=appointment_system.current_business(); provider jsonb; contact jsonb;
 facts jsonb; hold boolean; written integer:=0; item record; visitor_language text; her_language text; change text;
 due timestamptz; own_row boolean:=jsonb_typeof(spec#>'{messages,grid,booking_cancelled}')='object';
BEGIN
 SELECT * INTO b FROM appointment_system.bookings WHERE id=p_booking;
 IF NOT FOUND OR b.service_snapshot->'settings_version' IS DISTINCT FROM '3'::jsonb THEN RETURN 0; END IF;
 IF p_event NOT IN ('confirmed','moved','cancelled','contact_corrected','payment_review','reminder') THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid message event'; END IF;
 SELECT entry INTO provider FROM jsonb_array_elements(CASE WHEN jsonb_typeof(spec->'providers')='array' THEN spec->'providers'
  ELSE '[]'::jsonb END) entry WHERE entry->>'id'=b.resource_id;
 contact:=appointment_system.message_her_contact(b.resource_id);
 facts:=appointment_system.message_booking_facts(b,contact);
 change:=CASE p_event WHEN 'moved' THEN 'rescheduled' WHEN 'contact_corrected' THEN 'contact_corrected' END;
 visitor_language:=coalesce(to_jsonb(b)->>'language',spec->'languages'->>0,'en');
 her_language:=coalesce(provider->>'message_language',b.service_snapshot->>'message_language',spec->'languages'->>0,'en');
 hold:=p_event IN ('confirmed','moved','contact_corrected','reminder') AND b.service_snapshot->>'meeting'='google_meet'
  AND NOT EXISTS(SELECT 1 FROM appointment_system.meeting_events WHERE booking_id=b.id AND booking_revision=b.revision AND state='ready');
 -- 088: the website's own row for the customer's "cancelled", where it has one; else `booking_changed`, as before.
 FOR item IN SELECT * FROM (VALUES
   ('confirmed','booking','visitor','booking_confirmation'),('confirmed','bookingTeacher','her','booking_new'),
   ('contact_corrected','booking','visitor','booking_confirmation'),('contact_corrected','bookingTeacher','her','booking_new'),
   ('moved','moved','visitor','booking_changed'),('moved','movedTeacher','her','booking_new'),
   ('cancelled','cancelled','visitor',CASE WHEN own_row THEN 'booking_cancelled' ELSE 'booking_changed' END),('cancelled','cancelledTeacher','her','booking_new'),
   ('payment_review','paymentReview','her','booking_new')) m(event,kind,recipient,grid),
  (VALUES ('whatsapp',1),('sms',2)) c(channel,n)
  WHERE m.event=p_event ORDER BY m.recipient DESC,c.n LOOP
  written:=written+appointment_system.queue_message_row('booking',b.id,NULL,NULL,b.revision,coalesce(p_event_key,''),item.kind,
   item.recipient,item.channel,item.grid,CASE WHEN item.recipient='visitor' THEN visitor_language ELSE her_language END,
   -- 088: "you will get a full refund", only when one is owed; the provider's copy never says it.
   facts||CASE WHEN p_event='cancelled' AND item.recipient='visitor' AND appointment_system.cancelled_refund(b.id) THEN '{"refund":true}'::jsonb ELSE '{}'::jsonb END,
   appointment_system.message_booking_snapshot(b.id,contact,p_previous,change,item.recipient='visitor')
    ||CASE WHEN p_event='payment_review' THEN jsonb_build_object('review',
     appointment_system.message_review(substring(coalesce(p_event_key,'') FROM '^payment_review:(.*)$'))) ELSE '{}'::jsonb END,
   CASE WHEN item.recipient='visitor' THEN CASE WHEN b.phone ~ '^\+[1-9][0-9]{6,14}$' THEN b.phone END
    ELSE appointment_system.message_her_phone(contact) END,
   spec,hold AND item.channel='whatsapp',NULL);
 END LOOP;
 -- 080 (B5): the day-before reminder of this revision, per channel, due `reminder_hours_before` hours before the start
 -- and only when that is at least an hour away; the grid row decides it (absent: none).
 IF p_event IN ('confirmed','moved','contact_corrected','reminder') AND b.state='confirmed'
  AND jsonb_typeof(spec#>'{messages,grid,booking_reminder}')='object' THEN
  due:=b.starts_at-make_interval(hours=>CASE WHEN appointment_system.bounded_integer(spec#>'{messages,reminder_hours_before}',2,72)
   THEN (spec#>>'{messages,reminder_hours_before}')::integer ELSE 24 END);
  IF due>=clock_timestamp()+interval '1 hour' THEN
   FOR item IN SELECT * FROM (VALUES ('whatsapp',1),('sms',2)) c(channel,n) ORDER BY c.n LOOP
    written:=written+appointment_system.queue_message_row_at('booking',b.id,NULL,NULL,b.revision,'','reminder','visitor',
     item.channel,'booking_reminder',visitor_language,facts,appointment_system.message_booking_snapshot(b.id,contact,NULL,NULL,true),
     CASE WHEN b.phone ~ '^\+[1-9][0-9]{6,14}$' THEN b.phone END,spec,hold AND item.channel='whatsapp',NULL,due);
   END LOOP;
   -- The email: only while its switch and cell are on, the booking has an email and the current pack words it.
   IF spec#>'{messages,channels,email}'='true'::jsonb AND spec#>'{messages,grid,booking_reminder,email}'='true'::jsonb
    AND coalesce(b.email,'')<>'' AND EXISTS(SELECT 1 FROM appointment_system.message_pack_now() p,
     jsonb_array_elements(p.pack->'kinds') k WHERE k->>'id'='reminder' AND k->'channels' ? 'email') THEN
    INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,next_attempt_at,send_deadline_at,payload)
    VALUES(gen_random_uuid(),b.id,'booking_reminder','customer',b.revision,CASE WHEN hold THEN 'infinity'::timestamptz ELSE due END,
     b.starts_at,CASE WHEN hold THEN jsonb_build_object('reminder_due_at',due) END)
    ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
   END IF;
  END IF;
 END IF;
 RETURN written;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.queue_format3_booking(uuid,text,jsonb,text) FROM PUBLIC;

-- 13. plug_money_to_do, re-made from its running definition (068). Change, marked "088": a refund to make says what the
-- cancel meant (`verdict`, `refund_paise`; NULL while nobody has said who asked).
CREATE OR REPLACE FUNCTION appointment_system.plug_money_to_do()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT jsonb_build_object(
  'refunds',coalesce((SELECT jsonb_agg(jsonb_build_object('reference',b.request_id,'claim_id',
     (SELECT c.id FROM appointment_system.slot_claims c WHERE c.booking_id=b.id),'name',b.full_name,
     'service',b.service_snapshot->>'name','starts_at',b.starts_at,'amount_paise',i.amount_paise,'currency',i.currency,
     'cause',i.cause,'opened_at',i.opened_at,'refund_seen_paise',coalesce((SELECT max(o.refunded_paise)
      FROM appointment_system.accepted_payments a JOIN appointment_system.payment_observations o ON o.merchant_id=a.merchant_id
      AND o.mode=a.mode AND o.payment_id=a.payment_id WHERE a.booking_id=b.id),0))
     -- 088: what the cancel meant, where it was judged.
     ||CASE WHEN made.cancel_facts->>'verdict' IS NOT NULL THEN jsonb_build_object('verdict',made.cancel_facts->'verdict',
      'refund_paise',made.cancel_facts->'refund_paise') ELSE '{}'::jsonb END ORDER BY i.opened_at,i.booking_id)
    FROM (SELECT * FROM appointment_system.booking_refund_items WHERE outcome IS NULL ORDER BY opened_at,booking_id LIMIT 50) i
    JOIN appointment_system.bookings b ON b.id=i.booking_id
    LEFT JOIN appointment_system.staff_appointment_actions made ON made.operation_id=i.operation_id),'[]'::jsonb),
  'cases',coalesce((SELECT jsonb_agg(jsonb_build_object('case_id',c.id,'reference',b.request_id,'claim_id',
     (SELECT s.id FROM appointment_system.slot_claims s WHERE s.booking_id=b.id),'name',b.full_name,
     'amount_paise',b.amount_paise,'currency',b.currency,'reason',c.reason,'resource_kind',f.kind,
     'resource_status',f.status,'revision',coalesce((SELECT max(r.revision) FROM appointment_system.staff_reviews r
      WHERE r.item_key='payment:'||c.id),0)) ORDER BY c.next_check_at,c.id)
    FROM (SELECT * FROM appointment_system.payment_cases WHERE resolved_at IS NULL ORDER BY next_check_at,id LIMIT 50) c
    JOIN appointment_system.bookings b ON b.id=c.booking_id
    LEFT JOIN appointment_system.financial_resource_states f ON f.booking_id=b.id AND f.resource_id=split_part(c.event_key,':',2)),
   '[]'::jsonb))
$function$;
REVOKE ALL ON FUNCTION appointment_system.plug_money_to_do() FROM PUBLIC;

-- Part 4. "My booking": what the customer may do, and while booking is switched off.

-- 14. booking_cancel_offer(booking, instant): what the customer is told before cancelling: exactly {"refund",
-- "amount_paise", "full_until", "free_move"}, `refund` one of `full`, `none`, `talk` (the rule leaves it to the provider)
-- and `nothing_paid`. Once the whole payment was given back it is `full` with 0 whatever the rule and the hour, because
-- nothing of it can be lost any more. `free_move`: the customer may still move the booking once instead; under the older
-- `one_change` while no move was made for the customer. NULL: the website does not let customers cancel (`self_cancel`), or
-- this booking cannot be cancelled (not confirmed, started, erased). Read for the page, and judged again under the lock
-- (section 26).
CREATE FUNCTION appointment_system.booking_cancel_offer(b appointment_system.bookings,p_instant timestamptz) RETURNS jsonb
 LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE rule jsonb:=b.service_snapshot#>'{promise,cancellation}'; held bigint; meant jsonb; until timestamptz;
 refund text; amount bigint:=0; free boolean:=false;
BEGIN
 IF appointment_system.current_business()->'self_cancel' IS DISTINCT FROM 'true'::jsonb OR b.state IS DISTINCT FROM 'confirmed'
  OR b.starts_at<=p_instant OR b.personal_erased_at IS NOT NULL THEN RETURN NULL; END IF;
 held:=appointment_system.booking_money_held(b.id);
 meant:=appointment_system.cancellation_verdict(b,'visitor',p_instant);
 IF held IS NULL OR appointment_system.paid_outside(b.payment_method) THEN refund:='nothing_paid';
 ELSIF held=0 THEN refund:='full';
 ELSIF meant IS NOT NULL THEN
  refund:=CASE WHEN meant->>'verdict'='refund' THEN 'full' ELSE 'none' END;
  amount:=(meant->>'refund_paise')::bigint; until:=(meant->>'full_until')::timestamptz; free:=(meant->>'free_move')::boolean;
 ELSIF rule->>'rule'='free_until' THEN
  until:=b.starts_at-make_interval(hours=>(rule->>'hours')::integer);
  refund:=CASE WHEN p_instant<=until THEN 'full' ELSE 'none' END;
  amount:=CASE WHEN refund='full' THEN held ELSE 0 END;
 ELSIF rule->>'rule'='one_change' THEN
  refund:='none';
  free:=NOT EXISTS(SELECT 1 FROM appointment_system.staff_appointment_actions WHERE booking_id=b.id AND action='reschedule'
   AND asked_by='visitor');
 ELSE refund:='talk'; END IF;
 RETURN jsonb_build_object('refund',refund,'amount_paise',amount,'full_until',until,'free_move',free);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.booking_cancel_offer(appointment_system.bookings,timestamptz) FROM PUBLIC;

-- 14b. booking_cancelled_money(booking): what a cancelled booking says of its money when the customer opens it again:
-- {"refund", "amount_paise"} in the words of the cancel's own answer. `full` with what is still to come back (never more
-- than the website still holds), and with 0 once the company has said that everything was given back; `none`; `talk`: a
-- person decides, the team closed the promised refund as "no refund", or everything was on its way back before the cancel,
-- which so owed nothing more, and then failed to arrive; `nothing_paid`. NULL, so nothing is said: the
-- website does not let customers cancel (`self_cancel`); the booking is not cancelled, or was before 088 kept what a
-- cancellation meant; or something was given back although nothing was owed for certain: the receipt says that sum itself,
-- or, where the team alone says so (`refund_made`), nobody can name one.
CREATE FUNCTION appointment_system.booking_cancelled_money(b appointment_system.bookings) RETURNS jsonb
 LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE facts jsonb; held bigint; decided text; refund text;
BEGIN
 IF appointment_system.current_business()->'self_cancel' IS DISTINCT FROM 'true'::jsonb OR b.state IS DISTINCT FROM 'cancelled'
  OR b.personal_erased_at IS NOT NULL THEN RETURN NULL; END IF;
 SELECT cancel_facts INTO facts FROM appointment_system.staff_appointment_actions WHERE booking_id=b.id AND action='cancel'
  ORDER BY revision DESC LIMIT 1;
 IF facts IS NULL THEN RETURN NULL; END IF;
 held:=appointment_system.booking_money_held(b.id);
 IF held IS NULL OR appointment_system.paid_outside(b.payment_method) THEN RETURN '{"refund":"nothing_paid","amount_paise":0}'::jsonb; END IF;
 IF held=0 THEN RETURN '{"refund":"full","amount_paise":0}'::jsonb; END IF;
 SELECT outcome INTO decided FROM appointment_system.booking_refund_items WHERE booking_id=b.id;
 refund:=CASE WHEN facts->>'verdict'='refund' THEN CASE WHEN decided='no_refund' OR facts->'refund_paise'='0'::jsonb
   THEN 'talk' ELSE 'full' END
  WHEN decided='refund_made' THEN NULL WHEN facts->>'verdict'='no_refund' OR decided='no_refund' THEN 'none' ELSE 'talk' END;
 IF refund='full' THEN RETURN jsonb_build_object('refund',refund,'amount_paise',least((facts->>'refund_paise')::bigint,held)); END IF;
 RETURN CASE WHEN refund IS NOT NULL AND held=b.amount_paise THEN jsonb_build_object('refund',refund,'amount_paise',0) END;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.booking_cancelled_money(appointment_system.bookings) FROM PUBLIC;

-- 15. my_booking_open(): whether "My booking" stays open while booking is switched off: only where customers cancel by
-- themselves (`self_cancel`), because a customer must be able to cancel in time whatever the website sells today.
CREATE FUNCTION appointment_system.my_booking_open() RETURNS boolean
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
BEGIN
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 RETURN coalesce(appointment_system.current_business()->'self_cancel'='true'::jsonb,false);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.my_booking_open() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION appointment_system.my_booking_open() TO appointment_system_web_access;

-- 16. my_booking_admission(activation): admits a request of "My booking". With the activation the request was let in
-- under, as every booking request (control_admission); without one (booking is off) only while my_booking_open(). It
-- opens "My booking" alone: no function that makes a booking calls it.
CREATE FUNCTION appointment_system.my_booking_admission(p_epoch uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
BEGIN
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 IF p_epoch IS NOT NULL THEN RETURN appointment_system.control_admission(p_epoch); END IF;
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 IF NOT appointment_system.my_booking_open() THEN
  RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='lookup admission unavailable'; END IF;
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.my_booking_admission(uuid) FROM PUBLIC;

-- 17. lock_my_booking_context(context): the lookup's own context lock, as lock_phone_code_context (which the booking's own
-- code keeps) while booking is on. A context made while booking was off (sections 18 and 19) will do only while it is off,
-- and only such a context will do then: any other is `context_expired`, and the page gets a new one.
CREATE FUNCTION appointment_system.lock_my_booking_context(p_context uuid) RETURNS jsonb
 LANGUAGE plpgsql SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE ctx appointment_system.checkout_contexts%ROWTYPE; settings appointment_system.intake_settings%ROWTYPE; spec jsonb; off boolean;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 SELECT * INTO settings FROM appointment_system.intake_settings WHERE singleton FOR SHARE;
 SELECT * INTO ctx FROM appointment_system.checkout_contexts WHERE id=p_context FOR UPDATE;
 IF NOT FOUND OR ctx.expires_at<=clock_timestamp() THEN RETURN jsonb_build_object('code','context_expired'); END IF;
 off:=appointment_system.my_booking_open() AND EXISTS(SELECT 1 FROM appointment_system.control_product_state WHERE singleton AND NOT enabled);
 IF off<>(ctx.activation_epoch='00000000-0000-0000-0000-000000000000') THEN RETURN jsonb_build_object('code','context_expired'); END IF;
 IF NOT off THEN PERFORM appointment_system.control_admission(ctx.activation_epoch); END IF;
 SELECT specification INTO spec FROM appointment_system.booking_policies WHERE version=settings.policy_version;
 RETURN jsonb_build_object('code','ok','spec',spec,'expires_at',ctx.expires_at);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.lock_my_booking_context(uuid) FROM PUBLIC;

-- 18. api_create_context(four arguments), re-made from its running definition (001). Change, marked "088": while booking is
-- off and "My booking" is open, the context is made under no activation. That is the all-zero id, which no activation ever
-- has (control_restore_barrier refuses it): control_admission, which every booking path asks, therefore always refuses it,
-- on this activation and on every later one, so this context can never book. (The column takes no NULL, and
-- control_admission(NULL) lets a request in, so a NULL would have done neither.)
CREATE OR REPLACE FUNCTION appointment_system.api_create_context(p1 uuid, p2 text, p_format text, p_key_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE epoch uuid;expiry timestamptz;
BEGIN
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 IF p_format IS DISTINCT FROM 'v1' OR coalesce(p_key_id,'') !~ '^[a-z0-9][a-z0-9_-]{0,31}$'
 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='invalid context metadata'; END IF;
  -- 088: the locks control_admission takes, then the switch is read once.
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 IF EXISTS(SELECT 1 FROM appointment_system.control_product_state WHERE singleton AND NOT enabled) AND appointment_system.my_booking_open()
 THEN epoch:='00000000-0000-0000-0000-000000000000';
 ELSE epoch:=appointment_system.control_admission(NULL); END IF;
 INSERT INTO appointment_system.checkout_contexts(id,credential_digest,expires_at,activation_epoch,credential_format,credential_key_id)
 VALUES(p1,p2,clock_timestamp()+interval '24 hours',epoch,p_format,p_key_id) RETURNING expires_at INTO expiry;
 RETURN to_jsonb(expiry);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.api_create_context(uuid,text,text,text) FROM PUBLIC;

-- 19. control_guard_context, re-made from its running definition (007). Change, marked "088": it lets exactly the context
-- of section 18 in, while booking is off and "My booking" is open; every other is judged as before.
CREATE OR REPLACE FUNCTION appointment_system.control_guard_context()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN
 IF appointment_system.historical_import_allowed() THEN RETURN NEW; END IF;
 -- 088: a context for "My booking" alone, made while booking is off.
 IF NEW.activation_epoch='00000000-0000-0000-0000-000000000000' AND EXISTS(SELECT 1 FROM appointment_system.control_product_state WHERE singleton AND NOT enabled)
  AND appointment_system.my_booking_open() THEN RETURN NEW; END IF;
 NEW.activation_epoch:=appointment_system.control_admission(NEW.activation_epoch);RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.control_guard_context() FROM PUBLIC;

-- 20. consume_booking_lookup_limits, re-made from its running definition (037). Change, marked "088": admitted by
-- my_booking_admission, which refuses a request without an activation as before unless "My booking" is open.
CREATE OR REPLACE FUNCTION appointment_system.consume_booking_lookup_limits(p_key text, p_epoch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE instant timestamptz:=clock_timestamp();slot timestamptz;rule record;used integer;wait_seconds integer:=0;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 IF p_key IS NULL OR p_key !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION USING ERRCODE='P0503',MESSAGE='lookup admission unavailable'; END IF;
 PERFORM appointment_system.my_booking_admission(p_epoch); -- 088
 -- Fixed order, one committed transaction; both counters are charged even
 -- when the first is already over its limit. No identity pair is stored here.
 FOR rule IN SELECT * FROM (VALUES('booking_lookup_minute',60,10),
   ('booking_lookup_quarter_hour',900,60)) AS limits(scope,width,maximum)
   ORDER BY width LOOP
  slot:=to_timestamp(floor(extract(epoch FROM instant)/rule.width)*rule.width);
  INSERT INTO appointment_system.request_limits(scope,key_digest,window_start,expires_at,attempts)
   VALUES(rule.scope,p_key,slot,slot+make_interval(secs=>rule.width)+interval '24 hours',1)
   ON CONFLICT(scope,key_digest,window_start) DO UPDATE
    SET attempts=least(appointment_system.request_limits.attempts+1,rule.maximum+1)
   RETURNING attempts INTO used;
  IF used>rule.maximum THEN
   wait_seconds:=greatest(wait_seconds,greatest(1,ceil(extract(epoch FROM slot+make_interval(secs=>rule.width)-instant))::integer));
  END IF;
 END LOOP;
 RETURN jsonb_build_object('allowed',wait_seconds=0,'retry_after',greatest(1,wait_seconds));
END $function$;
REVOKE ALL ON FUNCTION appointment_system.consume_booking_lookup_limits(text,uuid) FROM PUBLIC;

-- 21. api_booking_link, re-made from its running definition (079). Changes, marked "088": my_booking_admission; and beside
-- the receipt facts, `cancel` (booking_cancel_offer) when the customer may cancel, or `cancelled` (booking_cancelled_money)
-- once the booking is.
CREATE OR REPLACE FUNCTION appointment_system.api_booking_link(p_booking uuid, p_epoch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE instant timestamptz:=clock_timestamp(); b appointment_system.bookings%ROWTYPE; offer jsonb; told jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 PERFORM appointment_system.my_booking_admission(p_epoch); -- 088
 SELECT * INTO b FROM appointment_system.bookings WHERE id=p_booking;
 IF NOT FOUND OR b.personal_erased_at IS NOT NULL THEN RETURN jsonb_build_object('code','link_unavailable'); END IF;
 offer:=appointment_system.booking_cancel_offer(b,instant); told:=appointment_system.booking_cancelled_money(b); -- 088
 RETURN jsonb_build_object('code','ok','link_epoch',b.link_epoch,'server_now',instant,
  'booking',appointment_system.booking_receipt_facts(b,instant))
  ||CASE WHEN offer IS NOT NULL THEN jsonb_build_object('cancel',offer) ELSE '{}'::jsonb END
  ||CASE WHEN told IS NOT NULL THEN jsonb_build_object('cancelled',told) ELSE '{}'::jsonb END;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.api_booking_link(uuid,uuid) FROM PUBLIC;

-- 22. api_booking_lookup_list, re-made from its running definition (079). Changes, marked "088": my_booking_admission; and
-- one booking's answer carries `cancel` or `cancelled` as the link's does. The list itself is as it was.
CREATE OR REPLACE FUNCTION appointment_system.api_booking_lookup_list(p_context uuid, p_grant_digest text, p_epoch uuid, p_request uuid, p_as_of timestamp with time zone, p_bucket integer, p_starts timestamp with time zone, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE instant timestamptz:=clock_timestamp(); ordering_at timestamptz:=coalesce(p_as_of,instant); number text; result jsonb;
 route text; address text; offer jsonb; told jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 PERFORM appointment_system.my_booking_admission(p_epoch); -- 088
 SELECT g.phone,c.channel,c.destination_digest INTO number,route,address FROM appointment_system.phone_code_grants g
 JOIN appointment_system.phone_code_challenges c ON c.id=g.challenge_id AND c.context_id=g.context_id AND c.purpose='booking_lookup'
 WHERE p_grant_digest ~ '^[a-f0-9]{64}$' AND g.digest=p_grant_digest AND g.context_id=p_context AND g.purpose='booking_lookup'
  AND g.expires_at>instant AND g.revoked_at IS NULL;
 IF number IS NULL THEN RETURN jsonb_build_object('code','lookup_expired'); END IF;
 IF (p_as_of IS NULL AND (p_bucket IS NOT NULL OR p_starts IS NOT NULL OR p_id IS NOT NULL))
  OR (p_as_of IS NOT NULL AND (p_bucket IS NULL OR p_starts IS NULL OR p_id IS NULL
    OR NOT isfinite(p_as_of) OR NOT isfinite(p_starts) OR p_as_of>instant OR p_as_of<instant-interval '24 hours'
    OR p_bucket NOT IN (0,1) OR p_id='00000000-0000-0000-0000-000000000000'::uuid OR (p_bucket=0 AND p_starts<p_as_of)))
  OR (p_request IS NOT NULL AND p_as_of IS NOT NULL) THEN
  RETURN jsonb_build_object('code','invalid_cursor'); END IF;
 IF p_request IS NOT NULL THEN
  WITH matched AS MATERIALIZED (
   SELECT b FROM appointment_system.bookings b WHERE b.phone=number AND b.request_id=p_request
    AND (route='sms' OR appointment_system.booking_lookup_pin(b.email)=address)
  ) SELECT appointment_system.booking_receipt_facts(m.b,instant),appointment_system.booking_cancel_offer(m.b,instant), -- 088
   appointment_system.booking_cancelled_money(m.b) INTO result,offer,told FROM matched m;
  RETURN jsonb_build_object('server_now',instant,'booking',result)||CASE WHEN offer IS NOT NULL THEN jsonb_build_object('cancel',offer) ELSE '{}'::jsonb END
   ||CASE WHEN told IS NOT NULL THEN jsonb_build_object('cancelled',told) ELSE '{}'::jsonb END;
 END IF;
 WITH sorted AS MATERIALIZED (
  SELECT b.request_id,b.revision,b.service_snapshot->>'name' AS service_name,b.starts_at,b.ends_at,b.practice_timezone,
   b.state,b.hold_expires_at,b.resource_id,b.service_snapshot,b.booking_number,b.service_id,
   CASE WHEN b.starts_at>=ordering_at AND b.state NOT IN ('cancelled','expired')
     AND NOT (b.state='held' AND b.hold_expires_at<=ordering_at) THEN 0 ELSE 1 END AS bucket
  FROM appointment_system.bookings b WHERE b.phone=number AND (route='sms' OR appointment_system.booking_lookup_pin(b.email)=address)
 ), upcoming AS MATERIALIZED (
  SELECT * FROM sorted WHERE bucket=0 AND (p_bucket IS NULL OR (p_bucket=0 AND (starts_at,request_id)>(p_starts,p_id)))
  ORDER BY starts_at,request_id LIMIT 21
 ), earlier AS MATERIALIZED (
  SELECT * FROM sorted WHERE bucket=1 AND (p_bucket IS NULL OR p_bucket=0 OR (starts_at,request_id)<(p_starts,p_id))
  ORDER BY starts_at DESC,request_id DESC LIMIT 21
 ), page AS MATERIALIZED (
  SELECT * FROM (SELECT * FROM upcoming UNION ALL SELECT * FROM earlier) candidates
  ORDER BY bucket,CASE WHEN bucket=0 THEN starts_at END,CASE WHEN bucket=0 THEN request_id END,
   CASE WHEN bucket=1 THEN starts_at END DESC,CASE WHEN bucket=1 THEN request_id END DESC LIMIT 21
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('request_id',request_id,'booking_revision',revision,
    'service_name',service_name,'starts_at',starts_at,'ends_at',ends_at,'timezone',practice_timezone,'bucket',bucket,
    'appointment_state',CASE WHEN state='held' AND hold_expires_at<=instant THEN 'expired' ELSE state END)||CASE WHEN service_snapshot->'facts_version'='2'::jsonb THEN jsonb_build_object('facts_version',2,'resource_id',resource_id,'resource_name',service_snapshot->>'resource_name','display_duration',service_snapshot->'display_duration') ELSE '{}'::jsonb END
    ||CASE WHEN service_snapshot->'settings_version'='3'::jsonb THEN jsonb_build_object('booking_number',booking_number,'service_id',service_id) ELSE '{}'::jsonb END
   ORDER BY bucket,CASE WHEN bucket=0 THEN starts_at END,CASE WHEN bucket=0 THEN request_id END,
    CASE WHEN bucket=1 THEN starts_at END DESC,CASE WHEN bucket=1 THEN request_id END DESC),'[]'::jsonb)
  INTO result FROM page;
 RETURN jsonb_build_object('server_now',instant,'as_of',ordering_at,'items',result);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.api_booking_lookup_list(uuid,text,uuid,uuid,timestamptz,integer,timestamptz,uuid) FROM PUBLIC;

-- 23. api_booking_lookup_start, re-made from its running definition (079). Change, marked "088": lock_my_booking_context.
CREATE OR REPLACE FUNCTION appointment_system.api_booking_lookup_start(p_operation uuid, p_context uuid, p_phone text, p_language text, p_turnstile text, p_code_digest text, p_digest_key_id text, p_values_ciphertext text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE locked jsonb; spec jsonb; c appointment_system.phone_code_challenges%ROWTYPE; a appointment_system.phone_code_actions%ROWTYPE;
 fingerprint text; instant timestamptz:=clock_timestamp(); number_digest text; job uuid; result jsonb; refusal text; route text;
BEGIN
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 locked:=appointment_system.lock_my_booking_context(p_context); -- 088
 IF locked->>'code'<>'ok' THEN RETURN locked; END IF;
 spec:=locked->'spec';
 IF p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000' OR p_phone IS NULL OR p_phone !~ '^\+[1-9][0-9]{6,14}$'
  OR p_language IS NULL OR p_language NOT IN ('en','hi','hi-Latn')
  OR p_code_digest IS NULL OR p_code_digest !~ '^[a-f0-9]{64}$' OR p_digest_key_id IS NULL OR p_digest_key_id !~ '^[a-z0-9][a-z0-9_-]{0,31}$'
  OR p_values_ciphertext IS NULL OR length(p_values_ciphertext) NOT BETWEEN 100 AND 8192
 THEN RETURN jsonb_build_object('code','invalid_request'); END IF;
 IF spec->'version' IS DISTINCT FROM '3'::jsonb THEN RETURN jsonb_build_object('code','lookup_unavailable'); END IF;
 IF NOT coalesce(spec->'languages' ? p_language,false) THEN RETURN jsonb_build_object('code','invalid_request'); END IF;
 route:=appointment_system.booking_lookup_channel(spec,p_language);
 IF route IS NULL THEN RETURN jsonb_build_object('code','lookup_unavailable'); END IF;
 fingerprint:=appointment_system.settings_digest(jsonb_build_object('action','lookup_start','context',p_context,'phone',p_phone,'language',p_language));
 PERFORM pg_advisory_xact_lock(hashtextextended('phone-code-operation:'||p_operation::text,0));
 SELECT * INTO a FROM appointment_system.phone_code_actions WHERE operation_id=p_operation;
 IF FOUND THEN
  IF a.context_id<>p_context OR a.action<>'start' OR a.input_digest<>fingerprint THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
  RETURN a.result;
 END IF;
 IF p_turnstile IS DISTINCT FROM 'verified' THEN RETURN jsonb_build_object('code','turnstile_required'); END IF;
 number_digest:=appointment_system.phone_code_digest(p_phone);
 SELECT * INTO c FROM appointment_system.phone_code_challenges WHERE context_id=p_context AND purpose='booking_lookup' ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF FOUND AND c.phone=p_phone AND c.verified_at IS NULL AND c.expires_at>instant AND c.attempts<5 THEN
  result:=appointment_system.phone_code_waiting(c,NULL)||jsonb_build_object('channel',c.channel);
  INSERT INTO appointment_system.phone_code_actions(purpose,operation_id,context_id,challenge_id,action,input_digest,phone_digest,result)
  VALUES('booking_lookup',p_operation,p_context,c.id,'start',fingerprint,number_digest,result);
  RETURN result;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('phone-code:'||p_phone,0));
 refusal:=appointment_system.booking_lookup_refusal(p_context,number_digest,spec,instant,true);
 IF refusal IS NOT NULL THEN RETURN jsonb_build_object('code',refusal); END IF;
 BEGIN
  UPDATE appointment_system.phone_code_challenges SET expires_at=least(expires_at,instant) WHERE context_id=p_context AND verified_at IS NULL
   AND purpose='booking_lookup';
  UPDATE appointment_system.phone_code_grants SET revoked_at=instant WHERE context_id=p_context AND consumed_request IS NULL AND revoked_at IS NULL
   AND purpose='booking_lookup';
  -- By email, the address the code goes to is pinned now (security review 04 H1).
  INSERT INTO appointment_system.phone_code_challenges(id,context_id,phone,phone_digest,purpose,channel,language,code_digest,digest_key_id,expires_at,last_code_at,turnstile_at,destination_digest)
  VALUES(p_operation,p_context,p_phone,number_digest,'booking_lookup',route,p_language,p_code_digest,p_digest_key_id,instant+interval '10 minutes',instant,instant,
   CASE WHEN route='email' THEN appointment_system.booking_lookup_pin(appointment_system.booking_lookup_email(p_phone)) END)
  RETURNING * INTO c;
  -- Every start queues its message (security review 04 L1); the claim sends nothing for a number with no bookings (no
  -- paid message for a number with nothing to show), so the answer, the counted send and the work done here are the same
  -- either way.
  job:=appointment_system.queue_phone_code_sms(c.id,p_values_ciphertext);
  result:=appointment_system.phone_code_waiting(c,job)||jsonb_build_object('channel',route);
  INSERT INTO appointment_system.phone_code_actions(purpose,operation_id,context_id,challenge_id,action,input_digest,phone_digest,sent,result)
  VALUES('booking_lookup',p_operation,p_context,c.id,'start',fingerprint,number_digest,true,result);
 EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('code','request_conflict');
 END;
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.api_booking_lookup_start(uuid,uuid,text,text,text,text,text,text) FROM PUBLIC;

-- 24. api_booking_lookup_resend, re-made from its running definition (079). Change, marked "088": lock_my_booking_context.
CREATE OR REPLACE FUNCTION appointment_system.api_booking_lookup_resend(p_operation uuid, p_context uuid, p_challenge uuid, p_code_digest text, p_digest_key_id text, p_values_ciphertext text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE locked jsonb; spec jsonb; c appointment_system.phone_code_challenges%ROWTYPE; a appointment_system.phone_code_actions%ROWTYPE;
 fingerprint text; instant timestamptz:=clock_timestamp(); job uuid; result jsonb; refusal text;
BEGIN
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 locked:=appointment_system.lock_my_booking_context(p_context); -- 088
 IF locked->>'code'<>'ok' THEN RETURN locked; END IF;
 spec:=locked->'spec';
 IF p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000' OR p_challenge IS NULL
  OR p_code_digest IS NULL OR p_code_digest !~ '^[a-f0-9]{64}$' OR p_digest_key_id IS NULL OR p_digest_key_id !~ '^[a-z0-9][a-z0-9_-]{0,31}$'
  OR p_values_ciphertext IS NULL OR length(p_values_ciphertext) NOT BETWEEN 100 AND 8192
 THEN RETURN jsonb_build_object('code','invalid_request'); END IF;
 IF spec->'version' IS DISTINCT FROM '3'::jsonb THEN RETURN jsonb_build_object('code','lookup_unavailable'); END IF;
 fingerprint:=appointment_system.settings_digest(jsonb_build_object('action','lookup_resend','context',p_context,'challenge',p_challenge));
 PERFORM pg_advisory_xact_lock(hashtextextended('phone-code-operation:'||p_operation::text,0));
 SELECT * INTO a FROM appointment_system.phone_code_actions WHERE operation_id=p_operation;
 IF FOUND THEN
  IF a.context_id<>p_context OR a.action<>'resend' OR a.input_digest<>fingerprint THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
  RETURN a.result;
 END IF;
 SELECT * INTO c FROM appointment_system.phone_code_challenges WHERE id=p_challenge AND context_id=p_context AND purpose='booking_lookup' FOR UPDATE;
 IF NOT FOUND OR c.verified_at IS NOT NULL OR EXISTS(SELECT 1 FROM appointment_system.phone_code_challenges n
   WHERE n.context_id=p_context AND n.purpose='booking_lookup' AND n.created_at>c.created_at) THEN RETURN jsonb_build_object('code','code_expired'); END IF;
 IF appointment_system.booking_lookup_channel(spec,c.language) IS DISTINCT FROM c.channel THEN
  RETURN jsonb_build_object('code','lookup_unavailable'); END IF;
 IF c.attempts>=5 THEN RETURN jsonb_build_object('code','code_tries_used'); END IF;
 IF c.generation>=3 THEN RETURN jsonb_build_object('code','code_sends_used'); END IF;
 IF c.last_code_at>instant-interval '30 seconds' THEN
  RETURN jsonb_build_object('code','code_wait','retry_after',greatest(1,ceil(extract(epoch FROM c.last_code_at+interval '30 seconds'-instant))::integer));
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('phone-code:'||c.phone,0));
 refusal:=appointment_system.booking_lookup_refusal(p_context,c.phone_digest,spec,instant,true);
 IF refusal IS NOT NULL THEN RETURN jsonb_build_object('code',refusal); END IF;
 UPDATE appointment_system.phone_code_challenges SET generation=generation+1,code_digest=p_code_digest,digest_key_id=p_digest_key_id,
  expires_at=instant+interval '10 minutes',last_code_at=instant,
  destination_digest=CASE WHEN c.channel='email' THEN appointment_system.booking_lookup_pin(appointment_system.booking_lookup_email(c.phone)) END
 WHERE id=c.id RETURNING * INTO c;
 -- As at the start: the address pinned again for the new code, and the message always queued (security review 04 H1, L1).
 job:=appointment_system.queue_phone_code_sms(c.id,p_values_ciphertext);
 result:=appointment_system.phone_code_waiting(c,job)||jsonb_build_object('channel',c.channel);
 INSERT INTO appointment_system.phone_code_actions(purpose,operation_id,context_id,challenge_id,action,input_digest,phone_digest,sent,result)
 VALUES('booking_lookup',p_operation,p_context,c.id,'resend',fingerprint,c.phone_digest,true,result);
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.api_booking_lookup_resend(uuid,uuid,uuid,text,text,text) FROM PUBLIC;

-- 25. api_booking_lookup_check, re-made from its running definition (079). Change, marked "088": lock_my_booking_context.
CREATE OR REPLACE FUNCTION appointment_system.api_booking_lookup_check(p_operation uuid, p_context uuid, p_challenge uuid, p_code_digest text, p_grant_digest text, p_grant_sealed text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE locked jsonb; spec jsonb; c appointment_system.phone_code_challenges%ROWTYPE; a appointment_system.phone_code_actions%ROWTYPE;
 fingerprint text; instant timestamptz:=clock_timestamp(); refusal text; expiry timestamptz; result jsonb;
BEGIN
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 locked:=appointment_system.lock_my_booking_context(p_context); -- 088
 IF locked->>'code'<>'ok' THEN RETURN locked; END IF;
 spec:=locked->'spec';
 IF p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000' OR p_challenge IS NULL
  OR p_code_digest IS NULL OR p_code_digest !~ '^[a-f0-9]{64}$' OR p_grant_digest IS NULL OR p_grant_digest !~ '^[a-f0-9]{64}$'
  OR p_grant_sealed IS NULL OR length(p_grant_sealed) NOT BETWEEN 100 AND 8192 THEN RETURN jsonb_build_object('code','invalid_request'); END IF;
 fingerprint:=appointment_system.settings_digest(jsonb_build_object('action','lookup_check','context',p_context,'challenge',p_challenge,'code_digest',p_code_digest));
 PERFORM pg_advisory_xact_lock(hashtextextended('phone-code-operation:'||p_operation::text,0));
 SELECT * INTO a FROM appointment_system.phone_code_actions WHERE operation_id=p_operation;
 IF FOUND THEN
  IF a.context_id<>p_context OR a.action<>'check' OR a.input_digest<>fingerprint THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
  RETURN a.result;
 END IF;
 SELECT * INTO c FROM appointment_system.phone_code_challenges WHERE id=p_challenge AND context_id=p_context AND purpose='booking_lookup' FOR UPDATE;
 IF NOT FOUND OR c.verified_at IS NOT NULL OR EXISTS(SELECT 1 FROM appointment_system.phone_code_challenges n
   WHERE n.context_id=p_context AND n.purpose='booking_lookup' AND n.created_at>c.created_at) THEN RETURN jsonb_build_object('code','code_expired'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('phone-code:'||c.phone,0));
 IF c.attempts>=5 THEN RETURN jsonb_build_object('code','code_tries_used'); END IF;
 refusal:=appointment_system.booking_lookup_refusal(p_context,c.phone_digest,spec,instant,false);
 IF refusal IS NOT NULL THEN RETURN jsonb_build_object('code',refusal); END IF;
 IF c.expires_at<=instant THEN RETURN jsonb_build_object('code','code_expired'); END IF;
 IF c.code_digest IS DISTINCT FROM p_code_digest THEN
  UPDATE appointment_system.phone_code_challenges SET attempts=attempts+1 WHERE id=c.id RETURNING * INTO c;
  result:=jsonb_build_object('code','code_wrong','tries_left',5-c.attempts);
  INSERT INTO appointment_system.phone_code_actions(purpose,operation_id,context_id,challenge_id,action,input_digest,phone_digest,wrong,result)
  VALUES('booking_lookup',p_operation,p_context,c.id,'check',fingerprint,c.phone_digest,true,result);
  RETURN result;
 END IF;
 expiry:=least((locked->>'expires_at')::timestamptz,instant+interval '30 minutes');
 BEGIN
  INSERT INTO appointment_system.phone_code_grants(digest,context_id,challenge_id,phone,purpose,expires_at)
  VALUES(p_grant_digest,p_context,c.id,c.phone,'booking_lookup',expiry);
 EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('code','request_conflict');
 END;
 UPDATE appointment_system.phone_code_challenges SET verified_at=instant,grant_digest=p_grant_digest WHERE id=c.id;
 result:=jsonb_build_object('code','verified','expires_at',expiry,'grant_sealed',p_grant_sealed);
 INSERT INTO appointment_system.phone_code_actions(purpose,operation_id,context_id,challenge_id,action,input_digest,phone_digest,result)
 VALUES('booking_lookup',p_operation,p_context,c.id,'check',fingerprint,c.phone_digest,result);
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.api_booking_lookup_check(uuid,uuid,uuid,text,text,text) FROM PUBLIC;

-- Part 5. The customer cancels.

-- 26. api_booking_cancel: `POST /api/booking/cancel`. The proof is either the private link (its booking and `link_epoch`,
-- which Python has read and whose signature it has checked) or a one-time code's grant with the booking's reference; both
-- are judged again here, under the booking's lock. A name and a number are never a proof.
--
-- Order: the operation's lock (the staff's own, so an operation is one thing everywhere), the proof, the booking's context
-- and row, as the staff's cancel and move take them; then everything is judged at one instant. A repeat of the same
-- operation gives the same answer, and needs the proof again. What the page showed (`p_revision`, `p_refund`, `p_amount`)
-- must still be true, or nothing changes and the answer is what is true now.
CREATE FUNCTION appointment_system.api_booking_cancel(p_operation uuid,p_booking uuid,p_link_epoch integer,p_context uuid,
 p_grant_digest text,p_request uuid,p_revision integer,p_refund text,p_amount bigint,p_epoch uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE b appointment_system.bookings%ROWTYPE; old appointment_system.staff_appointment_actions%ROWTYPE; claim uuid;
 instant timestamptz; offer jsonb; shown jsonb:=jsonb_build_object('refund',p_refund,'amount_paise',p_amount);
 by_link boolean:=p_booking IS NOT NULL; number text; route text; address text; target uuid; context uuid;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['web']);
 PERFORM appointment_system.my_booking_admission(p_epoch);
 PERFORM appointment_system.locked_settings_version();
 IF p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000' OR p_context IS NULL OR p_revision IS NULL
  OR p_revision NOT BETWEEN 1 AND 2147483646 OR p_refund IS NULL OR p_refund NOT IN ('full','none','talk','nothing_paid')
  OR p_amount IS NULL OR p_amount NOT BETWEEN 0 AND 2147483647
  OR (CASE WHEN by_link THEN p_link_epoch IS NULL OR p_grant_digest IS NOT NULL OR p_request IS NOT NULL
   ELSE p_link_epoch IS NOT NULL OR p_request IS NULL OR coalesce(p_grant_digest,'') !~ '^[a-f0-9]{64}$' END)
 THEN RETURN jsonb_build_object('code','invalid_request'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('staff-appointment-operation:'||p_operation::text,0));
 IF NOT EXISTS(SELECT 1 FROM appointment_system.checkout_contexts WHERE id=p_context AND expires_at>clock_timestamp()) THEN
  RETURN jsonb_build_object('code','context_expired'); END IF;
 IF by_link THEN target:=p_booking;
 ELSE
  SELECT g.phone,c.channel,c.destination_digest INTO number,route,address FROM appointment_system.phone_code_grants g
  JOIN appointment_system.phone_code_challenges c ON c.id=g.challenge_id AND c.context_id=g.context_id AND c.purpose='booking_lookup'
  WHERE g.digest=p_grant_digest AND g.context_id=p_context AND g.purpose='booking_lookup'
   AND g.expires_at>clock_timestamp() AND g.revoked_at IS NULL;
  IF number IS NULL THEN RETURN jsonb_build_object('code','lookup_expired'); END IF;
  SELECT id INTO target FROM appointment_system.bookings WHERE request_id=p_request AND phone=number;
 END IF;
 SELECT context_id INTO context FROM appointment_system.bookings WHERE id=target;
 PERFORM 1 FROM appointment_system.checkout_contexts WHERE id=context FOR UPDATE;
 SELECT * INTO b FROM appointment_system.bookings WHERE id=target FOR UPDATE;
 -- One instant from here on. The proof again, now that nothing can change under it: a raised link, an erased booking, a
 -- corrected number or address, a grant that ended or was withdrawn while this request waited.
 instant:=clock_timestamp();
 IF by_link THEN
  IF b.id IS NULL OR b.personal_erased_at IS NOT NULL OR b.link_epoch IS DISTINCT FROM p_link_epoch THEN
   RETURN jsonb_build_object('code','link_unavailable'); END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM appointment_system.phone_code_grants g WHERE g.digest=p_grant_digest AND g.context_id=p_context
    AND g.purpose='booking_lookup' AND g.expires_at>instant AND g.revoked_at IS NULL) THEN
   RETURN jsonb_build_object('code','lookup_expired'); END IF;
  IF b.id IS NULL OR b.personal_erased_at IS NOT NULL OR b.phone IS DISTINCT FROM number
   OR NOT (route='sms' OR coalesce(appointment_system.booking_lookup_pin(b.email)=address,false)) THEN
   RETURN jsonb_build_object('code','booking_not_found'); END IF;
 END IF;
 SELECT * INTO old FROM appointment_system.staff_appointment_actions WHERE operation_id=p_operation;
 IF NOT FOUND THEN
  SELECT id INTO claim FROM appointment_system.slot_claims WHERE booking_id=b.id AND released_at IS NULL;
  offer:=appointment_system.booking_cancel_offer(b,instant);
  IF offer IS NULL OR claim IS NULL THEN RETURN jsonb_build_object('code','cancel_closed'); END IF;
  IF b.revision<>p_revision OR offer->>'refund'<>p_refund OR (offer->>'amount_paise')::bigint<>p_amount THEN
   RETURN jsonb_build_object('code','cancel_changed','cancel',offer,'booking_revision',b.revision); END IF;
  PERFORM appointment_system.cancel_confirmed_booking(b,p_operation,claim,'customer:online','Cancelled online by the customer',
   'visitor',shown,instant);
  SELECT * INTO STRICT old FROM appointment_system.staff_appointment_actions WHERE operation_id=p_operation;
 ELSIF old.actor<>'customer:online' OR old.booking_id<>b.id OR old.previous_revision<>p_revision
  OR old.cancel_facts->'shown' IS DISTINCT FROM shown THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
 -- One answer, read from the cancel's own record, for the first time and for every repeat.
 RETURN jsonb_build_object('code','cancelled','revision',old.revision,'email',old.cancel_facts->'email')||shown;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.api_booking_cancel(uuid,uuid,integer,uuid,text,uuid,integer,text,bigint,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION appointment_system.api_booking_cancel(uuid,uuid,integer,uuid,text,uuid,integer,text,bigint,uuid)
 TO appointment_system_web_access;
