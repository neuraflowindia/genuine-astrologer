-- 2.0.0-rc.5: a payment that is kept can be closed as kept, and chats and calls stand in the person's Google Calendar.
--
-- Each re-made function comes from its running definition (pg_get_functiondef on a database migrated 001-092) with only the
-- change named above it, marked "093" inside. No table, column, timer or schedule is added; two rules of `staff_reviews`
-- learn the new action.
--
-- Grants: `studio_inbox_payment_kept` to the company's login, which alone closes payment cases. Everything else keeps what it
-- had or is closed.
SET LOCAL ROLE appointment_system_owner;

-- Part 1. A payment that is kept.
--
-- A payment case (paid twice, a wrong amount, too late, a part given back) was closed only by a full refund, or, for a
-- dispute, by its outcome. Where the business and the customer agree that the money stays, the case stayed open for ever: on
-- the team's list and in the monitor, and a confirmed, cancelled or expired booking's data could not be removed.

-- 1. payment_money(booking, payment): what one payment of a booking came to, from everything the payment company said: what was
-- paid, what of it went back, since when it is known, and the latest evidence. No row while no money was seen taken. A refund
-- that failed did not go back: it is taken off the company's highest total, but only where it was seen failing after that total
-- was told (a total told later did not count it). In doubt more is shown as gone back, never less.
CREATE FUNCTION appointment_system.payment_money(p_booking uuid,p_payment text)
 RETURNS TABLE(payment_id text,paid_paise bigint,returned_paise bigint,paid_at timestamptz,evidence uuid)
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 WITH seen AS (SELECT o.id,o.amount_paise,o.refunded_paise,o.observed_at FROM appointment_system.payment_observations o
   JOIN appointment_system.bookings b ON b.id=o.booking_id AND b.currency=o.currency
   WHERE o.booking_id=p_booking AND o.payment_id=p_payment AND (o.captured OR o.status IN ('captured','refunded'))),
  told AS (SELECT s.refunded_paise AS total,min(s.observed_at) AS since FROM seen s GROUP BY s.refunded_paise ORDER BY s.refunded_paise DESC LIMIT 1),
  refunds AS (SELECT f.status,f.amount_paise,f.observed_at FROM appointment_system.financial_resource_states f
   WHERE f.booking_id=p_booking AND f.payment_id=p_payment AND f.kind='refund')
 SELECT p_payment,(SELECT max(s.amount_paise) FROM seen s)::bigint,
  greatest(told.total-(SELECT coalesce(sum(r.amount_paise),0) FROM refunds r WHERE r.status='failed' AND r.observed_at>=told.since),
   (SELECT coalesce(sum(r.amount_paise),0) FROM refunds r WHERE r.status='processed'))::bigint,
  (SELECT min(s.observed_at) FROM seen s),(SELECT s.id FROM seen s ORDER BY s.observed_at DESC,s.id DESC LIMIT 1) FROM told
$function$;
REVOKE ALL ON FUNCTION appointment_system.payment_money(uuid,text) FROM PUBLIC;

-- 2. The review that records it, with the evidence it was judged by, as a verified refund has.
ALTER TABLE appointment_system.staff_reviews DROP CONSTRAINT staff_reviews_action_check,DROP CONSTRAINT staff_reviews_check,
 ADD CONSTRAINT staff_reviews_action_check CHECK(action IN ('note','retry','verified_refund','resource_reviewed','payment_kept')),
 ADD CONSTRAINT staff_reviews_check CHECK((action IN ('verified_refund','payment_kept'))=(evidence_id IS NOT NULL));

-- 3. studio_inbox_payment_kept: `payments.done`'s kind `kept`, in the steps of studio_inbox_refund_verified. Refused as
-- `payment_not_kept` unless it is true: money of that payment is still there, no refund of it is under way or unclear, and no
-- dispute about it is open or was lost (a dispute's own case is closed by its outcome). It closes the case and nothing else:
-- no email, no booking confirmed, no time taken. The same payment seen again leaves it closed. A refund later is seen as before:
-- it opens a case (its own, or this one where a part given back was kept); of a wrong amount the case stays closed.
CREATE FUNCTION appointment_system.entry_studio_inbox_payment_kept(p_session text,p_client text,p_origin text,p_operation uuid,p_item text,
 p_revision integer,p_note text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE actor text;prior appointment_system.staff_reviews%ROWTYPE;c appointment_system.payment_cases%ROWTYPE;
 current_revision integer;booking uuid;identity uuid;money record;
BEGIN
 actor:=appointment_system.studio_calendar_actor(p_session,p_client,p_origin);
 IF actor IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 IF p_operation IS NULL OR p_item IS NULL OR p_item !~ '^payment:[a-f0-9-]{36}$' OR p_revision IS NULL OR p_revision<0 OR p_revision>=2147483647
  OR coalesce(length(btrim(p_note)),0) NOT BETWEEN 2 AND 1000 OR p_note ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('code','invalid_request'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('appointment-staff-review:'||p_item,0));
 IF appointment_system.studio_calendar_actor(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 SELECT * INTO prior FROM appointment_system.staff_reviews WHERE operation_id=p_operation;
 IF FOUND THEN
  IF prior.action<>'payment_kept' OR prior.item_key<>p_item OR prior.actor<>actor OR prior.note<>p_note OR prior.revision<>p_revision+1 THEN
   RETURN jsonb_build_object('code','request_conflict'); END IF;
  RETURN jsonb_build_object('code','payment_kept','revision',prior.revision);
 END IF;
 SELECT coalesce(max(revision),0) INTO current_revision FROM appointment_system.staff_reviews WHERE item_key=p_item;
 IF current_revision<>p_revision THEN RETURN jsonb_build_object('code','revision_changed'); END IF;
 identity:=split_part(p_item,':',2)::uuid;
 SELECT booking_id INTO booking FROM appointment_system.payment_cases WHERE id=identity;
 -- The booking first, then its payment, as everywhere: what the payment company says in this moment waits, or is seen here.
 PERFORM 1 FROM appointment_system.bookings WHERE id=booking FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('code','item_unavailable'); END IF;
 PERFORM 1 FROM appointment_system.payment_orders WHERE booking_id=booking FOR SHARE;
 SELECT * INTO c FROM appointment_system.payment_cases WHERE id=identity FOR UPDATE;
 IF c.resolved_at IS NOT NULL THEN RETURN jsonb_build_object('code','item_unavailable'); END IF;
 SELECT * INTO money FROM appointment_system.payment_money(booking,split_part(c.event_key,':',1));
 IF NOT FOUND OR money.paid_paise<=money.returned_paise OR split_part(c.event_key,':',2) ~ '^disp_' OR c.reason LIKE 'financial_dispute_%'
  OR EXISTS(SELECT 1 FROM appointment_system.financial_resource_states f WHERE f.booking_id=booking AND f.payment_id=money.payment_id
   AND (NOT f.verified OR f.attention_reason IS NOT NULL OR (f.kind='refund' AND f.status='pending')
    OR (f.kind='dispute' AND (f.status NOT IN ('won','closed') OR f.outcome='lost')))) THEN
  RETURN jsonb_build_object('code','payment_not_kept'); END IF;
 INSERT INTO appointment_system.staff_reviews(operation_id,item_key,revision,actor,note,action,evidence_id)
 VALUES(p_operation,p_item,current_revision+1,actor,p_note,'payment_kept',money.evidence);
 UPDATE appointment_system.payment_cases SET resolved_at=clock_timestamp(),resolution_actor=actor,
  resolution_note='Payment kept, observation '||money.evidence||'. '||p_note WHERE id=identity;
 RETURN jsonb_build_object('code','payment_kept','revision',current_revision+1);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('code','request_conflict');
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_studio_inbox_payment_kept(text,text,text,uuid,text,integer,text) FROM PUBLIC;
CREATE FUNCTION appointment_system.studio_inbox_payment_kept(p_session text,p_client text,p_origin text,p_operation uuid,p_item text,
 p_revision integer,p_note text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
BEGIN PERFORM appointment_system.require_registered_caller(ARRAY['company']);
 RETURN appointment_system.entry_studio_inbox_payment_kept(p_session,p_client,p_origin,p_operation,p_item,p_revision,p_note); END $function$;
REVOKE ALL ON FUNCTION appointment_system.studio_inbox_payment_kept(text,text,text,uuid,text,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION appointment_system.studio_inbox_payment_kept(text,text,text,uuid,text,integer,text) TO appointment_system_company_access;

-- 4. plug_money_to_do, re-made from its running definition (088). Change, marked "093": a payment case names its payment and what
-- was paid with it, when, and what went back (NULL where no money was seen taken); `amount_paise` stays the booking's fee.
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
      WHERE r.item_key='payment:'||c.id),0),
     'payment_id',money.payment_id,'paid_paise',money.paid_paise,'returned_paise',money.returned_paise,'paid_at',money.paid_at) -- 093
     ORDER BY c.next_check_at,c.id)
    FROM (SELECT * FROM appointment_system.payment_cases WHERE resolved_at IS NULL ORDER BY next_check_at,id LIMIT 50) c
    JOIN appointment_system.bookings b ON b.id=c.booking_id
    LEFT JOIN appointment_system.financial_resource_states f ON f.booking_id=b.id AND f.resource_id=split_part(c.event_key,':',2)
    LEFT JOIN LATERAL appointment_system.payment_money(b.id,split_part(c.event_key,':',1)) money ON true), -- 093
   '[]'::jsonb))
$function$;

-- Part 2. Chats and calls in the person's Google Calendar.
--
-- Only a video call (as its Meet) and a visit (as a private copy, 040) stood in the calendar of the person who gives them; a
-- text chat or an audio call was missing there. Now each has a private copy too, on the calendar the person's video calls use
-- (`provider_calendar_resource`), once that calendar was connected. Never connected: nothing is queued, so nothing waits
-- and nothing asks for attention. The worker makes and removes them as it does the visits' (docs/private-resource-calendars.md).

-- 5. calendar_copy(booking): the calendar that holds a private copy of this booking; NULL for a video call (its Meet stands
-- there), for the website's own arrangement, and where there is no such calendar. A visit's as before (040); a chat's or a call's
-- under settings format 3 only, once Google's approval was given (`grant_id`; one that ended since keeps its copies waiting).
CREATE FUNCTION appointment_system.calendar_copy(b appointment_system.bookings) RETURNS text
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT CASE
  WHEN b.service_snapshot->>'meeting'='in_person' THEN (SELECT 'calendar_'||b.resource_id
   WHERE appointment_system.google_resource_owner('calendar_'||b.resource_id) IS NOT NULL)
  WHEN b.service_snapshot->>'meeting' IN ('phone','chat') AND b.service_snapshot->'settings_version'='3'::jsonb THEN (SELECT r.resource
   FROM appointment_system.google_resources r WHERE r.resource=appointment_system.provider_calendar_resource(b.resource_id)
    AND r.grant_id IS NOT NULL AND appointment_system.google_resource_owner(r.resource) IS NOT NULL) END
$function$;
REVOKE ALL ON FUNCTION appointment_system.calendar_copy(appointment_system.bookings) FROM PUBLIC;
-- What the copy is made from: the booking's snapshot, and for a chat or a call how the customer is reached (`contact_channel`,
-- never the number; the privacy removal takes it out of a stored payload as it does everywhere, privacy_strip_booking).
CREATE FUNCTION appointment_system.calendar_copy_snapshot(b appointment_system.bookings) RETURNS jsonb
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT appointment_system.booking_snapshot(b.id)
  ||CASE WHEN b.contact_channel IS NOT NULL THEN jsonb_build_object('contact_channel',b.contact_channel) ELSE '{}'::jsonb END
$function$;
REVOKE ALL ON FUNCTION appointment_system.calendar_copy_snapshot(appointment_system.bookings) FROM PUBLIC;

-- 6. capture_in_person_calendar_revision, re-made from its running definition (040). Change, marked "093": it goes by
-- calendar_copy; a chat's or a call's copy is taken out only where one was queued (a booking made before the calendar was connected
-- has none).
CREATE OR REPLACE FUNCTION appointment_system.capture_in_person_calendar_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE snapshot jsonb;
BEGIN
 IF OLD.state='confirmed' AND (NEW.state IS DISTINCT FROM OLD.state OR NEW.revision IS DISTINCT FROM OLD.revision)
  AND (appointment_system.calendar_copy(OLD) IS NOT NULL AND OLD.service_snapshot->>'meeting'='in_person' -- 093
   OR OLD.service_snapshot->>'meeting' IN ('phone','chat') AND EXISTS(SELECT 1 FROM appointment_system.delivery_jobs
    WHERE booking_id=OLD.id AND booking_revision=OLD.revision AND kind='booking_calendar')) THEN -- 093
  snapshot:=appointment_system.calendar_copy_snapshot(OLD); -- 093
  -- Never replace an attempted snapshot; only fill a not-yet-captured old revision.
  UPDATE appointment_system.delivery_jobs SET payload=snapshot WHERE booking_id=OLD.id AND booking_revision=OLD.revision
   AND kind='booking_calendar' AND recipient_role='calendar' AND payload IS NULL;
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
   VALUES(gen_random_uuid(),OLD.id,'booking_cancelled','calendar',OLD.revision,snapshot)
   ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
 END IF;
 RETURN NEW;
END $function$;

-- enqueue_in_person_calendar_revision, re-made from its running definition (040) with the same change.
CREATE OR REPLACE FUNCTION appointment_system.enqueue_in_person_calendar_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN
 IF NEW.state='confirmed' AND (TG_OP='INSERT' OR OLD.state IS DISTINCT FROM NEW.state OR OLD.revision IS DISTINCT FROM NEW.revision)
  AND appointment_system.calendar_copy(NEW) IS NOT NULL THEN -- 093
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
   VALUES(gen_random_uuid(),NEW.id,'booking_calendar','calendar',NEW.revision,appointment_system.calendar_copy_snapshot(NEW)) -- 093
   ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
 END IF;
 RETURN NEW;
END $function$;

-- 7. queue_calendar_copies(resource): the coming chats and calls that have no copy yet, for one calendar or (NULL) for every
-- connected one; and those whose copy, or the taking out of an old one, stopped only because a worker did not know such copies or
-- the approval had ended for longer than the tries last: they start afresh. Called where a calendar is connected (8) and where a
-- worker is bound (9), never by this migration itself: the worker still running then would not know what to do with them. Both
-- callers hold (83124,4) alone, which every booking that is confirmed, moved or cancelled shares: none can slip through between
-- the approval and this look.
CREATE FUNCTION appointment_system.queue_calendar_copies(p_resource text) RETURNS void
 LANGUAGE sql SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 UPDATE appointment_system.delivery_jobs d SET state='pending',attempts=0,next_attempt_at=clock_timestamp(),lease_token=NULL,lease_expires_at=NULL
 FROM appointment_system.bookings b WHERE b.id=d.booking_id AND b.starts_at>clock_timestamp()
  AND b.service_snapshot->>'meeting' IN ('phone','chat') AND d.state='needs_review'
  AND (d.kind='booking_calendar' OR d.kind='booking_cancelled' AND d.recipient_role='calendar')
  AND d.last_error_code IN ('google_calendar_binding_invalid','job_attempt_limit')
  AND appointment_system.calendar_copy(b)=coalesce(p_resource,appointment_system.calendar_copy(b));
 INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
 SELECT gen_random_uuid(),b.id,'booking_calendar','calendar',b.revision,appointment_system.calendar_copy_snapshot(b)
 FROM appointment_system.bookings b WHERE b.state='confirmed' AND b.starts_at>clock_timestamp()
  AND b.service_snapshot->>'meeting' IN ('phone','chat')
  AND appointment_system.calendar_copy(b)=coalesce(p_resource,appointment_system.calendar_copy(b))
 ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING
$function$;
REVOKE ALL ON FUNCTION appointment_system.queue_calendar_copies(text) FROM PUBLIC;

-- 8. finish_resource_consent, re-made from its running definition (065). Change, marked "093": a person's calendar that is
-- connected gets the coming chats and calls at once, so this step holds the bookings' lock alone (7).
CREATE OR REPLACE FUNCTION appointment_system.finish_resource_consent(p_authority text, p_parent text, p_csrf text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE a appointment_system.google_resource_attempts%ROWTYPE;parent_revision bigint;installed boolean;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5); -- 093
 PERFORM pg_advisory_xact_lock(83124,4); -- 093
 SELECT * INTO a FROM appointment_system.google_resource_attempts WHERE id=p_id AND authority=p_authority AND parent_digest=p_parent;
 IF NOT FOUND THEN RETURN jsonb_build_object('code','consent_unavailable'); END IF;
 parent_revision:=appointment_system.resource_parent(p_authority,p_parent,p_csrf,a.signin_client,a.resource,true);
 IF a.result='saved' THEN RETURN jsonb_build_object('code','saved','resource',a.resource); END IF;
 IF a.result IS DISTINCT FROM 'pending' OR NOT appointment_system.resource_consent_current(a) THEN RETURN jsonb_build_object('code','consent_changed'); END IF;
 SELECT * INTO a FROM appointment_system.google_resource_attempts WHERE id=p_id FOR UPDATE;
 IF a.result='saved' THEN RETURN jsonb_build_object('code','saved','resource',a.resource); END IF;
 installed:=appointment_system.install_resource_grant(a.resource,a.resource_revision,a.grant_id,a.subject,a.owner_email,
  a.client_id,ARRAY[a.resource],a.scopes,a.encrypted_grant,a.grant_expires_at,'v1');
 UPDATE appointment_system.google_resource_attempts SET result=CASE WHEN installed THEN 'saved' ELSE 'changed' END,
  finished_at=clock_timestamp(),encrypted_grant=NULL WHERE id=p_id;
 IF installed AND appointment_system.calendar_provider(a.resource) IS NOT NULL THEN
  PERFORM appointment_system.queue_calendar_copies(a.resource); -- 093
  PERFORM appointment_system.refresh_public_read();
 END IF;
 RETURN jsonb_build_object('code',CASE WHEN installed THEN 'saved' ELSE 'consent_changed' END,'resource',a.resource);
END $function$;

-- 9. configure_worker_release, re-made from its running definition (001, with the barrier 030 added). Change, marked "093": for a
-- website whose calendar was connected before this release, the coming chats and calls are queued once the worker that knows
-- them is bound.
CREATE OR REPLACE FUNCTION appointment_system.configure_worker_release(p_digest text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock(83124,4);
 PERFORM appointment_system.require_registered_caller(ARRAY[]::text[]);
 IF p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION USING ERRCODE='P0400',MESSAGE='release invalid'; END IF;
 INSERT INTO appointment_system.worker_release(release_digest) VALUES(p_digest) ON CONFLICT(singleton) DO UPDATE
 SET release_digest=excluded.release_digest,active_run=NULL,active_until=NULL;
 PERFORM appointment_system.queue_calendar_copies(NULL); -- 093
END $function$;

-- 10. entry_finish_google_delivery, re-made from its running definition (065). Change, marked "093": a chat's or a call's copy is
-- finished as a visit's: no Meet, no `meeting_events` row, nothing the customer's messages wait for. The calendar it stands on is
-- checked as a video call's, which it shares.
CREATE OR REPLACE FUNCTION appointment_system.entry_finish_google_delivery(p_job uuid, p_lease uuid, p_state text, p_provider text, p_meet text, p_error text, p_delay integer, p_ical_uid text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE j appointment_system.delivery_jobs%ROWTYPE; b appointment_system.bookings%ROWTYPE; booking uuid; stale boolean; expected_event text;in_person boolean; v3 boolean; copied boolean; -- 093
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
    IF p_state IS NULL OR p_state NOT IN ('done','waiting','failed','attention','obsolete') OR p_delay IS NULL OR p_delay NOT BETWEEN 15 AND 3600
       OR (p_error IS NOT NULL AND p_error !~ '^[a-z_]{1,80}$')
       OR (p_ical_uid IS NOT NULL AND (length(p_ical_uid) NOT BETWEEN 3 AND 255 OR p_ical_uid ~ '[[:cntrl:][:space:]]')) THEN RETURN false; END IF;
    SELECT booking_id INTO booking FROM appointment_system.delivery_jobs WHERE id=p_job;
    SELECT * INTO b FROM appointment_system.bookings WHERE id=booking FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    v3:=b.service_snapshot->'settings_version'='3'::jsonb;
    SELECT * INTO j FROM appointment_system.delivery_jobs WHERE id=p_job FOR UPDATE;
    IF NOT FOUND OR j.lease_token IS DISTINCT FROM p_lease OR p_lease IS NULL OR j.state<>'processing'
       OR j.lease_expires_at<=clock_timestamp() OR NOT appointment_system.transport_claim_current(to_jsonb(j)) THEN RETURN false; END IF;
    IF j.kind NOT IN ('booking_calendar','sheet_booking') AND NOT(j.kind='booking_cancelled' AND j.recipient_role='calendar') THEN RETURN false; END IF;
    in_person:=j.kind<>'sheet_booking' AND coalesce(j.payload#>>'{service_snapshot,meeting}'='in_person',false);
    copied:=in_person OR j.kind<>'sheet_booking' AND coalesce(j.payload#>>'{service_snapshot,meeting}' IN ('phone','chat'),false); -- 093
    IF copied AND (p_meet IS NOT NULL OR p_state='waiting') THEN RETURN false;END IF; -- 093
    IF in_person AND (j.payload->>'resource_id' IS DISTINCT FROM j.payload#>>'{service_snapshot,resource_id}'
      OR appointment_system.google_resource_owner('calendar_'||(j.payload->>'resource_id')) IS NULL) THEN RETURN false;END IF;
    IF j.kind<>'sheet_booking' AND NOT in_person AND p_state IN ('done','waiting','obsolete')
      AND (j.payload#>'{service_snapshot,settings_version}'='3'::jsonb
       OR EXISTS(SELECT 1 FROM appointment_system.booking_policies WHERE version=b.policy_version AND specification->'version'='3'::jsonb))
      AND (j.payload->>'resource_id' IS DISTINCT FROM j.payload#>>'{service_snapshot,resource_id}'
       OR j.payload->>'resource_id' IS DISTINCT FROM b.resource_id
       OR appointment_system.google_resource_owner(appointment_system.provider_calendar_resource(j.payload->>'resource_id')) IS NULL) THEN RETURN false;END IF;
    stale:=b.state<>'confirmed' OR b.revision<>j.booking_revision;
    IF p_state='obsolete' THEN
      IF j.kind<>'booking_calendar' OR NOT stale THEN RETURN false; END IF;
      IF NOT copied THEN UPDATE appointment_system.meeting_events SET state='cancelled',meet_url=NULL WHERE booking_id=b.id AND booking_revision=j.booking_revision;END IF;
    ELSIF j.kind='booking_calendar' AND p_state IN ('done','waiting') THEN
      expected_event:=appointment_system.calendar_event_identity(b.id,j.booking_revision,b.calendar_protocol);
      IF p_provider IS DISTINCT FROM expected_event THEN RETURN false; END IF;
      IF NOT copied THEN
      INSERT INTO appointment_system.meeting_events(booking_id,booking_revision,event_id,state,meet_url,ical_uid)
        VALUES(b.id,j.booking_revision,p_provider,CASE WHEN p_state='done' THEN 'ready' ELSE 'waiting' END,p_meet,p_ical_uid)
        ON CONFLICT(booking_id,booking_revision) DO UPDATE SET state=excluded.state,meet_url=excluded.meet_url,
         ical_uid=coalesce(excluded.ical_uid,appointment_system.meeting_events.ical_uid);
      END IF;
      IF stale THEN
        INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
          VALUES(gen_random_uuid(),b.id,'booking_cancelled','calendar',j.booking_revision,j.payload)
          ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO UPDATE
          SET state='pending',next_attempt_at=clock_timestamp(),lease_token=NULL,lease_expires_at=NULL;
      ELSIF p_state='done' AND NOT copied THEN
        INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,event_key,payload) SELECT gen_random_uuid(),b.id,'sheet_booking',destination,j.booking_revision,'meeting-ready',appointment_system.booking_snapshot(b.id) FROM unnest(ARRAY['client_sheet','agency_sheet'])destination ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
        IF v3 THEN
         UPDATE appointment_system.delivery_jobs SET next_attempt_at=clock_timestamp()
          WHERE booking_id=b.id AND booking_revision=j.booking_revision AND kind='booking_ack' AND state='pending' AND next_attempt_at='infinity';
        ELSIF b.email IS NOT NULL THEN
         INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision)
          VALUES(gen_random_uuid(),b.id,'booking_details','customer',j.booking_revision)
          ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
        END IF;
      END IF;
    ELSIF j.kind='booking_cancelled' AND p_state='done' AND NOT copied THEN
      UPDATE appointment_system.meeting_events SET state='cancelled',meet_url=NULL
        WHERE booking_id=b.id AND booking_revision=j.booking_revision;
    END IF;
    UPDATE appointment_system.delivery_jobs SET state=CASE WHEN p_state='obsolete' THEN 'suppressed' WHEN stale AND j.kind='booking_calendar' AND p_state IN ('done','waiting') THEN 'suppressed'
      WHEN p_state='done' THEN 'completed' WHEN p_state='attention' THEN 'needs_review' WHEN p_state='waiting' THEN 'retry_wait' ELSE 'retry_wait' END,
      provider_id=coalesce(p_provider,provider_id),last_error_code=p_error,
      next_attempt_at=clock_timestamp()+make_interval(secs=>p_delay),lease_token=NULL,lease_expires_at=NULL WHERE id=p_job;
    RETURN true;
END
$function$;

-- Part 3. "Try again" after the last try.
--
-- A calendar entry, a line in a spreadsheet or an email that failed 20 times waits for a person (`job_attempt_limit`). "Try
-- again" put it back in line with its 20 tries still counted, so the worker set it aside at once: it could never go out, not even
-- after the calendar was connected again. Now a person's "Try again" starts the count afresh; every other rule stands (an email
-- goes out again only within 23 hours of its first try, and once a minute at most).

-- 11. entry_studio_inbox_retry, re-made from its running definition (091). Change, marked "093": the count starts afresh.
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
  UPDATE appointment_system.delivery_jobs SET state='pending',attempts=0,next_attempt_at=instant,lease_token=NULL,lease_expires_at=NULL WHERE id=identity; -- 093
 ELSIF p_item LIKE 'enquiry-delivery:%' THEN
  SELECT request_id INTO enquiry FROM appointment_system.enquiry_delivery_jobs WHERE id=identity;
  PERFORM 1 FROM appointment_system.enquiries WHERE request_id=enquiry FOR SHARE;
  SELECT * INTO e FROM appointment_system.enquiry_delivery_jobs WHERE id=identity FOR UPDATE;
  IF e.kind='verification' OR e.state NOT IN ('needs_review','retry_wait','delivery_unknown','pending','processing') OR e.lease_expires_at>instant OR e.deadline_at<=instant THEN RETURN jsonb_build_object('code','retry_unavailable');END IF;
  IF e.kind IN ('acknowledgement','practice_notice','teacher_notice') AND(e.provider_id IS NOT NULL OR(e.first_attempt_at IS NOT NULL AND instant>=e.first_attempt_at+interval '23 hours')
   OR EXISTS(SELECT 1 FROM appointment_system.enquiry_email_observations WHERE job_id=e.id AND event_type IN ('email.bounced','email.complained','email.suppressed')))
  THEN RETURN jsonb_build_object('code','retry_unavailable');END IF;
  UPDATE appointment_system.enquiry_delivery_jobs SET state='pending',attempts=0,next_attempt_at=instant,lease_token=NULL,lease_expires_at=NULL WHERE id=identity; -- 093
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

-- 12. studio_site_retry, re-made from its running definition (068). Change, marked "093": the same.
CREATE OR REPLACE FUNCTION appointment_system.studio_site_retry(p_session text, p_client text, p_origin text, p_operation uuid, p_item text, p_revision integer, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE scope jsonb;master boolean;identity uuid;role text;provider text;prior appointment_system.staff_reviews%ROWTYPE;
 current_revision integer;instant timestamptz;b appointment_system.bookings%ROWTYPE;j appointment_system.delivery_jobs%ROWTYPE;
 m appointment_system.message_jobs%ROWTYPE;spec jsonb;limit_value integer;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['company','provider']);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 IF scope IS NULL OR scope->>'kind' NOT IN ('owner','provider') THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 IF p_operation IS NULL OR p_item IS NULL OR p_item !~ '^(payment|delivery|enquiry-delivery|message):[a-f0-9-]{36}$'
  OR p_revision IS NULL OR p_revision<0 OR p_revision>=2147483647 OR coalesce(length(btrim(p_note)),0) NOT BETWEEN 2 AND 1000
  OR p_note ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('code','invalid_request'); END IF;
 master:=appointment_system.plug_master_scope(scope);
 identity:=split_part(p_item,':',2)::uuid;
 IF p_item LIKE 'delivery:%' THEN
  SELECT d.recipient_role,bk.resource_id INTO role,provider FROM appointment_system.delivery_jobs d
   JOIN appointment_system.bookings bk ON bk.id=d.booking_id WHERE d.id=identity;
  IF NOT FOUND OR (role IN ('agency','agency_sheet') AND NOT master) OR NOT appointment_system.staff_sees(scope,provider) THEN
   RETURN jsonb_build_object('code','item_unavailable'); END IF;
 ELSIF p_item LIKE 'enquiry-delivery:%' THEN
  SELECT kind INTO role FROM appointment_system.enquiry_delivery_jobs WHERE id=identity;
  IF NOT FOUND OR scope->>'kind'<>'owner' OR (role='agency_sheet' AND NOT master) THEN
   RETURN jsonb_build_object('code','item_unavailable'); END IF;
 ELSIF p_item LIKE 'payment:%' THEN
  IF NOT master THEN RETURN jsonb_build_object('code','item_unavailable'); END IF;
 ELSE
  SELECT mj.subject,coalesce(bk.resource_id,mj.provider_id) INTO role,provider FROM appointment_system.message_jobs mj
   LEFT JOIN appointment_system.bookings bk ON bk.id=mj.booking_id WHERE mj.id=identity;
  IF NOT FOUND OR role NOT IN ('booking','team') OR (role='team' AND NOT master)
   OR (role='booking' AND NOT appointment_system.staff_sees(scope,provider)) THEN
   RETURN jsonb_build_object('code','item_unavailable'); END IF;
 END IF;
 IF scope->>'kind'='owner' AND p_item NOT LIKE 'message:%' THEN
  RETURN appointment_system.entry_studio_inbox_retry(p_session,p_client,p_origin,p_operation,p_item,p_revision,p_note);
 END IF;
 -- From here: a `message:` item in either scope, or a `delivery:` item in provider scope (001's steps).
 PERFORM pg_advisory_xact_lock(hashtextextended('appointment-staff-review:'||p_item,0));
 IF appointment_system.staff_scope(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 SELECT * INTO prior FROM appointment_system.staff_reviews WHERE operation_id=p_operation;
 IF FOUND THEN
  IF prior.action<>'retry' OR prior.item_key<>p_item OR prior.actor<>scope->>'actor' OR prior.note<>p_note
   OR prior.revision<>p_revision+1 THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
  RETURN jsonb_build_object('code','retry_queued','revision',prior.revision);
 END IF;
 instant:=clock_timestamp();
 IF p_item LIKE 'delivery:%' THEN
  IF NOT EXISTS(SELECT 1 FROM appointment_system.staff_items('client') WHERE item_key=p_item) THEN
   RETURN jsonb_build_object('code','item_unavailable'); END IF;
 ELSIF NOT appointment_system.plug_message_failed(identity,instant) THEN
  RETURN jsonb_build_object('code','item_unavailable');
 END IF;
 SELECT coalesce(max(revision),0) INTO current_revision FROM appointment_system.staff_reviews WHERE item_key=p_item;
 IF current_revision<>p_revision THEN RETURN jsonb_build_object('code','revision_changed'); END IF;
 IF EXISTS(SELECT 1 FROM appointment_system.staff_reviews WHERE item_key=p_item AND action='retry'
  AND created_at>instant-interval '1 minute') THEN RETURN jsonb_build_object('code','retry_wait'); END IF;
 IF p_item LIKE 'delivery:%' THEN
  -- 001's delivery branch, unchanged.
  SELECT * INTO b FROM appointment_system.bookings WHERE id=(SELECT booking_id FROM appointment_system.delivery_jobs WHERE id=identity) FOR SHARE;
  SELECT * INTO j FROM appointment_system.delivery_jobs WHERE id=identity FOR UPDATE;
  IF j.state NOT IN ('needs_review','retry_wait','delivery_unknown','pending','processing') OR j.lease_expires_at>instant THEN
   RETURN jsonb_build_object('code','retry_unavailable'); END IF;
  IF appointment_system.is_email_job(j.kind,j.recipient_role) THEN
   IF j.provider_id IS NOT NULL OR (j.first_attempt_at IS NOT NULL AND instant>=j.first_attempt_at+interval '23 hours')
    OR (j.send_deadline_at IS NOT NULL AND j.send_deadline_at<=instant)
    OR (j.kind IN ('booking_ack','booking_details') AND b.starts_at<=instant)
    OR (j.kind<>'payment_review' AND (j.booking_revision<>b.revision OR (j.kind='booking_cancelled' AND b.state<>'cancelled')
     OR (j.kind<>'booking_cancelled' AND b.state<>'confirmed')))
    OR EXISTS(SELECT 1 FROM appointment_system.email_observations o JOIN appointment_system.delivery_jobs d ON d.id=o.job_id
     WHERE d.destination=j.destination AND o.event_type IN ('email.bounced','email.complained','email.suppressed'))
   THEN RETURN jsonb_build_object('code','retry_unavailable'); END IF;
  ELSIF j.kind NOT IN ('booking_calendar','sheet_booking','booking_cancelled') THEN
   RETURN jsonb_build_object('code','retry_unavailable'); END IF;
  UPDATE appointment_system.delivery_jobs SET state='pending',attempts=0,next_attempt_at=instant,lease_token=NULL,lease_expires_at=NULL
  WHERE id=identity; -- 093
 ELSE
  SELECT * INTO m FROM appointment_system.message_jobs WHERE id=identity FOR UPDATE;
  spec:=appointment_system.current_business();
  IF m.snapshot IS NULL OR m.template_keys IS NULL
   OR (m.subject<>'team' AND spec#>ARRAY['messages','channels',m.channel] IS DISTINCT FROM 'true'::jsonb)
   OR (m.channel<>'email' AND NOT EXISTS(SELECT 1 FROM appointment_system.message_connections
    WHERE channel=m.channel AND state='ready'))
   OR (m.channel='email' AND NOT EXISTS(SELECT 1 FROM appointment_system.mail_connection WHERE singleton)) THEN
   RETURN jsonb_build_object('code','retry_unavailable'); END IF;
  IF m.channel<>'email' THEN
   limit_value:=CASE WHEN appointment_system.bounded_integer(spec#>'{messages,daily_limit}',1,5000)
    THEN (spec#>>'{messages,daily_limit}')::integer END;
   IF limit_value IS NULL OR appointment_system.message_day_count()>=limit_value THEN
    RETURN jsonb_build_object('code','retry_unavailable'); END IF;
  END IF;
  INSERT INTO appointment_system.message_jobs(subject,booking_id,request_id,provider_id,revision,event_key,kind,recipient,channel,
   lane,language,message_state,template_keys,pack_revision,snapshot,state,next_attempt_at)
  VALUES(m.subject,m.booking_id,m.request_id,m.provider_id,m.revision,'retry:'||p_operation,m.kind,m.recipient,m.channel,
   m.lane,m.language,m.message_state,m.template_keys,m.pack_revision,m.snapshot,'pending',instant);
 END IF;
 INSERT INTO appointment_system.staff_reviews(operation_id,item_key,revision,actor,note,action)
 VALUES(p_operation,p_item,current_revision+1,scope->>'actor',p_note,'retry');
 RETURN jsonb_build_object('code','retry_queued','revision',current_revision+1);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('code','request_conflict');
END $function$;
