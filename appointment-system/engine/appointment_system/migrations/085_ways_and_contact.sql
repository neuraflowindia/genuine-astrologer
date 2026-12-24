-- 2.0.0-rc.3, ways and contact: a text chat beside the ways there are, how an audio call reaches the customer, the
-- compulsory email in a correction, and the words and facts of both. Each re-made function comes from its running
-- definition (pg_get_functiondef on a database migrated 001-084) with only the change named above it.
--
-- Section 1 is this release's whole schema: two nullable columns, no default, so no row is rewritten.
SET LOCAL ROLE appointment_system_owner;

-- 1. Schema.
-- How this booking's customer is reached: a chat always by WhatsApp, an audio call by WhatsApp or an ordinary call.
-- NULL: a video call, a visit, an audio call on a website without a `contact_rule`, and every booking made before 085.
-- It goes with the personal data (privacy_strip_booking).
ALTER TABLE appointment_system.bookings
 ADD COLUMN contact_channel text NULL CONSTRAINT bookings_contact_channel_check
  CHECK (contact_channel IS NULL OR contact_channel IN ('whatsapp','phone'));
COMMENT ON COLUMN appointment_system.bookings.contact_channel IS
 'How the customer is reached for a chat or an audio call: whatsapp or phone (085).';
-- What a cancellation meant when it was made: {"verdict","refund_paise","email"} and, for one the customer made online,
-- "shown" (the refund the page showed). NULL: every cancellation before 088, and every move. No personal data.
ALTER TABLE appointment_system.staff_appointment_actions
 ADD COLUMN cancel_facts jsonb NULL CONSTRAINT staff_appointment_actions_cancel_facts_check
  CHECK (cancel_facts IS NULL OR (action='cancel' AND jsonb_typeof(cancel_facts)='object'));
COMMENT ON COLUMN appointment_system.staff_appointment_actions.cancel_facts IS
 'What a cancellation meant when it was made (088): the verdict, the refund owed in paise, whether an email goes.';

-- Whether this booking was cancelled with the whole payment owed back, so its "cancelled" email may say "You will get a
-- full refund" (never "refunded"). False for every booking cancelled before 088, for every other verdict, and where a part
-- was given back before: the message then says nothing of money, and a person tells the customer.
CREATE FUNCTION appointment_system.cancelled_refund(p_booking uuid) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT EXISTS(SELECT 1 FROM appointment_system.staff_appointment_actions a JOIN appointment_system.bookings b ON b.id=a.booking_id
  WHERE a.booking_id=p_booking AND a.action='cancel' AND a.cancel_facts->>'verdict'='refund'
   AND (a.cancel_facts->>'refund_paise')::bigint=b.amount_paise)
$function$;
REVOKE ALL ON FUNCTION appointment_system.cancelled_refund(uuid) FROM PUBLIC;

-- 2. contact_channel_answer(rule, way, number, asked): how this way reaches this customer. {"channel": "whatsapp" |
-- "phone" | null}, or {"code": "contact_unavailable"} when the way, the number and the channel asked for do not fit.
-- `p_rule` is the website's `contact_rule`, or for a booking already made the one frozen in its promise; NULL: none.
-- A chat is always WhatsApp and needs a number. An audio call without a rule is what it always was (no channel); with
-- one, the first value the number fits: `phone_in` fits a +91 number only, `whatsapp` and `phone` any. The same vectors
-- judge this function and the browser module (tests/fixtures/ways-to-talk/contact-channels.json).
CREATE FUNCTION appointment_system.contact_channel_answer(p_rule jsonb,p_kind text,p_phone text,p_asked text) RETURNS jsonb
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT coalesce(CASE
  WHEN p_kind='chat' THEN CASE WHEN coalesce(p_phone,'')<>'' AND coalesce(p_asked,'whatsapp')='whatsapp'
   THEN '{"channel":"whatsapp"}'::jsonb END
  WHEN p_kind='phone' AND jsonb_typeof(p_rule->'phone')='array' THEN (SELECT jsonb_build_object('channel',v.channel)
   FROM (SELECT CASE r.value WHEN 'whatsapp' THEN 'whatsapp' ELSE 'phone' END AS channel,r.value,r.n
    FROM jsonb_array_elements_text(p_rule->'phone') WITH ORDINALITY r(value,n)) v
   WHERE coalesce(p_phone,'')<>'' AND (v.value<>'phone_in' OR p_phone LIKE '+91%') AND (p_asked IS NULL OR v.channel=p_asked)
   ORDER BY v.n LIMIT 1)
  WHEN p_asked IS NULL THEN '{"channel":null}'::jsonb END,'{"code":"contact_unavailable"}'::jsonb)
$function$;
REVOKE ALL ON FUNCTION appointment_system.contact_channel_answer(jsonb,text,text,text) FROM PUBLIC;

-- 3. service_meeting_terms, re-made from its running definition (065): a chat's `meeting_platform` is "WhatsApp chat".
-- An audio call keeps "Phone call" (its channel is told from `contact_channel`, never from the platform).
CREATE OR REPLACE FUNCTION appointment_system.service_meeting_terms(p_spec jsonb, p_service jsonb, p_kind text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('meeting',to_jsonb(p_kind),
  'meeting_platform',CASE p_kind WHEN 'google_meet' THEN to_jsonb('Google Meet'::text) WHEN 'in_person' THEN to_jsonb(chosen.place->>'name')
   WHEN 'phone' THEN to_jsonb('Phone call'::text) WHEN 'chat' THEN to_jsonb('WhatsApp chat'::text) ELSE to_jsonb('Arrange directly'::text) END,
  'location',CASE WHEN p_kind='in_person' THEN chosen.place ELSE 'null'::jsonb END)
 FROM (SELECT CASE WHEN jsonb_typeof(p_service->'location')='object' THEN p_service->'location' ELSE p_spec->'location' END AS place) chosen
$function$;
REVOKE ALL ON FUNCTION appointment_system.service_meeting_terms(jsonb,jsonb,text) FROM PUBLIC;

-- 4. The words of each way in a message pack. meeting_words_line, re-made from its running definition (065): a chat's
-- line and the line of an audio call on WhatsApp (`whatsapp`).
CREATE OR REPLACE FUNCTION appointment_system.meeting_words_line(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE p_kind WHEN 'google_meet' THEN 'meetingMeet' WHEN 'phone' THEN 'meetingPhone' WHEN 'in_person' THEN 'meetingVisit'
  WHEN 'chat' THEN 'meetingChat' WHEN 'whatsapp' THEN 'meetingWhatsapp' END
$function$;
REVOKE ALL ON FUNCTION appointment_system.meeting_words_line(text) FROM PUBLIC;

-- message_pack_missing_words(pack, settings): every line of words a pack lacks for the ways the settings offer, named and
-- ordered as message_pack_meeting_words (065) names the first of them; empty when none is missing. It is that function's
-- body with all lines instead of one, because a settings save compares what was missing before with what would be after
-- (090). `meetingChat` is asked only where a service offers a chat, `meetingWhatsapp` only where a service offers an audio
-- call and the website's `contact_rule` allows it on WhatsApp.
CREATE FUNCTION appointment_system.message_pack_missing_words(p_pack jsonb, p_spec jsonb)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT coalesce(array_agg('formats.'||(l.language#>>'{}')||'.forms.'||appointment_system.meeting_words_line(k.kind) ORDER BY k.n,l.m),
  ARRAY[]::text[])
 FROM (VALUES ('google_meet','google_meet',1),('phone','phone',2),('in_person','in_person',3),('chat','chat',4),('whatsapp','phone',5)) k(kind,way,n)
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p_pack->'languages')='array' THEN p_pack->'languages' ELSE '[]'::jsonb END)
  WITH ORDINALITY l(language,m)
 WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_spec->'services')='array' THEN p_spec->'services' ELSE '[]'::jsonb END) s
   WHERE jsonb_typeof(s->'meetings')='array' AND s->'meetings' @> jsonb_build_array(k.way))
  AND (k.kind<>'whatsapp' OR coalesce(p_spec#>'{contact_rule,phone}' @> '["whatsapp"]'::jsonb,false))
  AND NOT coalesce(jsonb_typeof(p_pack#>ARRAY['formats',l.language#>>'{}','forms',appointment_system.meeting_words_line(k.kind)])='string'
   AND length(p_pack#>>ARRAY['formats',l.language#>>'{}','forms',appointment_system.meeting_words_line(k.kind)])>0,false)
$function$;
REVOKE ALL ON FUNCTION appointment_system.message_pack_missing_words(jsonb,jsonb) FROM PUBLIC;

-- message_pack_meeting_words, re-made from its running definition (065): the first of those lines, NULL when none.
CREATE OR REPLACE FUNCTION appointment_system.message_pack_meeting_words(p_pack jsonb, p_spec jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT (appointment_system.message_pack_missing_words(p_pack,p_spec))[1]
$function$;
REVOKE ALL ON FUNCTION appointment_system.message_pack_meeting_words(jsonb,jsonb) FROM PUBLIC;

-- 5. What a message knows of a booking. message_booking_facts, re-made from its running definition (080): `channel`
-- where the booking has one, never null.
CREATE OR REPLACE FUNCTION appointment_system.message_booking_facts(b appointment_system.bookings, p_contact jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('pay',CASE WHEN b.payment_method='online' THEN 'online' ELSE 'direct' END,
  'other',b.booking_for='other',
  'ask',coalesce(b.service_snapshot#>>'{pricing,kind}'='per_question',false),
  'birth',coalesce(b.service_snapshot#>>'{pricing,kind}' IS DISTINCT FROM 'per_question'
   AND b.service_snapshot->'required_preparation' ?| ARRAY['birth_date','birth_time','birth_place'],false),
  'pair',jsonb_typeof(b.preparation->'person2')='object',
  'wa',coalesce(p_contact#>'{whatsapp,shown}'='true'::jsonb AND p_contact#>>'{whatsapp,value}' ~ '^\+[1-9][0-9]{6,14}$',false),
  'email',coalesce(b.email,'')<>'',
  'q',coalesce(btrim(b.preparation->>'notes'),'')<>'',
  'meeting',b.service_snapshot->>'meeting',
  'booker',b.booker_name IS NOT NULL,'minor',b.guardian_at IS NOT NULL,'link_epoch',b.link_epoch)
  ||CASE WHEN b.contact_channel IS NOT NULL THEN jsonb_build_object('channel',b.contact_channel) ELSE '{}'::jsonb END
$function$;
REVOKE ALL ON FUNCTION appointment_system.message_booking_facts(appointment_system.bookings,jsonb) FROM PUBLIC;

-- message_booking_snapshot, re-made from its running definition (080): the booking's `contact_channel` where it has
-- one.
CREATE OR REPLACE FUNCTION appointment_system.message_booking_snapshot(p_booking uuid, p_contact jsonb, p_previous jsonb, p_change text, p_visitor boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('format',3,'booking',appointment_system.booking_snapshot(b.id)
   ||jsonb_strip_nulls(jsonb_build_object('booker_name',b.booker_name,'relation',b.relation,'age_years',b.age_years,
    'guardian_at',b.guardian_at,'contact_channel',b.contact_channel))||jsonb_build_object('link_epoch',b.link_epoch),'contact',p_contact,
  'paid_at',(SELECT o.observed_at FROM appointment_system.accepted_payments a
   JOIN appointment_system.payment_observations o ON o.id=a.observation_id WHERE a.booking_id=b.id),
  'previous',p_previous,
  'ical_uid',(SELECT m.ical_uid FROM appointment_system.meeting_events m WHERE m.booking_id=b.id AND m.booking_revision=b.revision),
  'change_kind',p_change,
  'reply_to',CASE WHEN p_visitor THEN appointment_system.message_her_email(p_contact,b.service_snapshot->'seller') END)
 FROM appointment_system.bookings b WHERE b.id=p_booking
$function$;
REVOKE ALL ON FUNCTION appointment_system.message_booking_snapshot(uuid,jsonb,jsonb,text,boolean) FROM PUBLIC;

-- message_state, re-made from its running definition (080): `chat` under `meeting`, `wacall` (an audio call on
-- WhatsApp) under the new key `call`, `fullrefund` (cancelled with a full refund owed) under the new key `refund`. A
-- pack that lists neither new key has today's names.
CREATE OR REPLACE FUNCTION appointment_system.message_state(p_states jsonb, p_facts jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT coalesce(string_agg(c.name,'+' ORDER BY c.name COLLATE "C"),'-')
 FROM (VALUES
  ('online','pay',p_facts->>'pay' IS DISTINCT FROM 'direct'),('direct','pay',p_facts->>'pay'='direct'),
  ('self','other',p_facts->'other' IS DISTINCT FROM 'true'::jsonb),('other','other',p_facts->'other'='true'::jsonb),
  ('birth','birth',p_facts->'birth'='true'::jsonb),('nobirth','birth',p_facts->'birth' IS DISTINCT FROM 'true'::jsonb),
  ('wa','wa',p_facts->'wa'='true'::jsonb),('pair','pair',p_facts->'pair'='true'::jsonb),('ask','ask',p_facts->'ask'='true'::jsonb),
  ('email','email',p_facts->'email'='true'::jsonb),('q','q',p_facts->'q'='true'::jsonb),
  ('topics','topics',p_facts->'topics'='true'::jsonb),('note','note',p_facts->'note'='true'::jsonb),
  ('course','course',p_facts->'course'='true'::jsonb),('nocourse','course',p_facts->'course' IS DISTINCT FROM 'true'::jsonb),
  ('account','form',p_facts->>'form' IN ('refused','nokeys','mismatch')),('refused','form',p_facts->>'form'='refused'),
  ('nokeys','form',p_facts->>'form'='nokeys'),('mismatch','form',p_facts->>'form'='mismatch'),
  ('meetwait','form',p_facts->>'form'='meetwait'),('daylimit','form',p_facts->>'form'='daylimit'),
  ('meet','meeting',p_facts->>'meeting'='google_meet'),('phone','meeting',p_facts->>'meeting'='phone'),
  ('visit','meeting',p_facts->>'meeting'='in_person'),('chat','meeting',p_facts->>'meeting'='chat'),
  ('wacall','call',p_facts->>'meeting'='phone' AND p_facts->>'channel'='whatsapp'),
  ('fullrefund','refund',p_facts->'refund'='true'::jsonb),
  ('booker','booker',p_facts->'booker'='true'::jsonb),('minor','minor',p_facts->'minor'='true'::jsonb)) c(name,state_key,holds)
 WHERE c.holds AND jsonb_typeof(p_states)='array' AND p_states ? c.state_key
$function$;
REVOKE ALL ON FUNCTION appointment_system.message_state(jsonb,jsonb) FROM PUBLIC;

-- message_email_payload, re-made from its running definition (080): the customer's email of a cancellation knows
-- whether a full refund is owed (cancelled_refund). The provider's never does.
CREATE OR REPLACE FUNCTION appointment_system.message_email_payload(p_booking uuid, p_revision integer, p_kind text, p_role text, p_payload jsonb, p_event_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE b appointment_system.bookings%ROWTYPE; spec jsonb:=appointment_system.current_business(); provider jsonb; contact jsonb;
 change text; pack_kind text; pack appointment_system.message_packs%ROWTYPE; states jsonb; visitor boolean:=p_role='customer';
 made jsonb; earlier jsonb;
BEGIN
 SELECT * INTO b FROM appointment_system.bookings WHERE id=p_booking;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT entry INTO provider FROM jsonb_array_elements(CASE WHEN jsonb_typeof(spec->'providers')='array' THEN spec->'providers'
  ELSE '[]'::jsonb END) entry WHERE entry->>'id'=b.resource_id;
 contact:=appointment_system.message_her_contact(b.resource_id);
 change:=CASE WHEN p_payload->>'change_kind' IN ('rescheduled','contact_corrected') THEN p_payload->>'change_kind' END;
 pack_kind:=CASE p_kind
  WHEN 'booking_ack' THEN CASE WHEN change='rescheduled' THEN CASE WHEN visitor THEN 'moved' ELSE 'movedTeacher' END
   WHEN visitor THEN 'booking' ELSE 'bookingTeacher' END
  WHEN 'booking_cancelled' THEN CASE WHEN visitor THEN 'cancelled' ELSE 'cancelledTeacher' END
  WHEN 'payment_review' THEN 'paymentReview' WHEN 'booking_reminder' THEN 'reminder' END;
 SELECT * INTO pack FROM appointment_system.message_pack_now();
 SELECT k->'states' INTO states FROM jsonb_array_elements(CASE WHEN pack.revision IS NOT NULL THEN pack.pack->'kinds' ELSE '[]'::jsonb END) k
 WHERE k->>'id'=pack_kind;
 -- The event to cancel (WT's finding): a move's `previous` is the time before it (its UID, else the latest meeting
 -- made before it); a contact correction's and a cancellation's `previous` is the latest meeting made before this
 -- revision, and a cancellation's `ical_uid` is that meeting's (a staff cancel raises the revision past it).
 made:=appointment_system.message_meeting_made(b.id,p_revision);
 earlier:=CASE WHEN change='rescheduled' THEN appointment_system.message_previous(b.id,p_revision)
  WHEN change='contact_corrected' OR p_kind='booking_cancelled' THEN made END;
 IF change='rescheduled' AND earlier IS NOT NULL AND earlier->>'ical_uid' IS NULL AND made IS NOT NULL THEN
  earlier:=earlier||jsonb_build_object('ical_uid',made->'ical_uid'); END IF;
 RETURN appointment_system.message_booking_snapshot(b.id,contact,earlier,change,visitor)
  ||CASE WHEN p_kind='booking_cancelled' THEN jsonb_build_object('ical_uid',made->'ical_uid') ELSE '{}'::jsonb END
  ||CASE WHEN p_kind='payment_review' THEN jsonb_build_object('review',appointment_system.message_review(p_event_key)) ELSE '{}'::jsonb END
  ||jsonb_build_object('pack_kind',pack_kind,'pack_revision',pack.revision,
   'state',CASE WHEN states IS NOT NULL THEN appointment_system.message_state(states,appointment_system.message_booking_facts(b,contact)
    ||CASE WHEN p_kind='booking_cancelled' AND visitor AND appointment_system.cancelled_refund(b.id) THEN '{"refund":true}'::jsonb ELSE '{}'::jsonb END) END,
   'language',CASE WHEN visitor THEN coalesce(to_jsonb(b)->>'language',spec->'languages'->>0,'en')
    ELSE coalesce(provider->>'message_language',b.service_snapshot->>'message_language',spec->'languages'->>0,'en') END);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.message_email_payload(uuid,integer,text,text,jsonb,text) FROM PUBLIC;

-- 6. configure_message_pack, re-made from its running definition (076): a pack may name the grid row
-- `booking_cancelled`, and may carry the email's look (`look`; message_pack.parse judges what is in it).
CREATE OR REPLACE FUNCTION appointment_system.configure_message_pack(p_pack jsonb, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE spec jsonb; current appointment_system.message_packs%ROWTYPE; next_revision integer; body text;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock(hashtextextended('appointment-message-pack',0));
 PERFORM 1 FROM appointment_system.intake_settings WHERE singleton FOR SHARE;
 spec:=appointment_system.current_business();
 IF spec->'version' IS DISTINCT FROM '3'::jsonb THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='settings version not supported here'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 OR p_reason ~ '[[:cntrl:]]' THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid message pack reason'; END IF;
 IF jsonb_typeof(p_pack) IS DISTINCT FROM 'object'
  OR NOT appointment_system.exact_keys(p_pack-'look',ARRAY['format','digest','site','brand','languages','kinds','templates','index','vars',
   'formats','people','facts','courses','links','smsLinks','limits','cal','foot','mailFoot','registered'])
  OR p_pack->'format' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(p_pack->'look')<>'object'
  OR coalesce(p_pack->>'digest','') !~ '^[a-f0-9]{64}$'
  OR jsonb_typeof(p_pack->'languages') IS DISTINCT FROM 'array'
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_pack->'languages') l WHERE l NOT IN ('"en"'::jsonb,'"hi"'::jsonb,'"hi-Latn"'::jsonb))
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(spec->'languages') l WHERE NOT p_pack->'languages' @> jsonb_build_array(l))
  OR jsonb_typeof(p_pack->'kinds') IS DISTINCT FROM 'array' OR jsonb_typeof(p_pack->'templates') IS DISTINCT FROM 'object'
  OR jsonb_typeof(p_pack->'index') IS DISTINCT FROM 'object' OR jsonb_typeof(p_pack->'registered') IS DISTINCT FROM 'object'
  OR p_pack->>'site' IS DISTINCT FROM appointment_system.installation_value('origin')
 THEN RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid message pack'; END IF;
 body:=appointment_system.canonical_json(p_pack-'digest');
 IF octet_length(body)>1048576 OR encode(sha256(convert_to(body,'UTF8')),'hex') IS DISTINCT FROM p_pack->>'digest' THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid message pack'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_pack->'kinds') k WHERE jsonb_typeof(k) IS DISTINCT FROM 'object'
   OR coalesce(k->>'id','') !~ '^[A-Za-z]{1,40}$' OR k->>'to' NOT IN ('visitor','her','team') OR k->>'to' IS NULL
   OR jsonb_typeof(k->'channels') IS DISTINCT FROM 'array' OR jsonb_typeof(k->'states') IS DISTINCT FROM 'array'
   OR k->>'grid' IS NULL OR k->>'grid' NOT IN ('booking_confirmation','booking_new','booking_changed','enquiry_new','enquiry_received','booking_reminder',
    'booking_cancelled','security','team'))
  OR EXISTS(SELECT 1 FROM jsonb_each(p_pack->'index') e WHERE jsonb_typeof(e.value) IS DISTINCT FROM 'array'
   OR e.key !~ '^[A-Za-z]{1,40}\|(whatsapp|sms|email|calendar)\|(en|hi|hi-Latn)\|(-|[a-z]+(\+[a-z]+)*)$'
   OR jsonb_array_length(e.value) NOT BETWEEN 1 AND 20
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(e.value) t WHERE jsonb_typeof(t) IS DISTINCT FROM 'string' OR NOT p_pack->'templates' ? (t#>>'{}')))
  OR EXISTS(SELECT 1 FROM jsonb_each(p_pack->'registered') r WHERE NOT p_pack->'templates' ? r.key OR jsonb_typeof(r.value) IS DISTINCT FROM 'object')
 THEN RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid message pack'; END IF;
 SELECT * INTO current FROM appointment_system.message_pack_now();
 IF current.digest IS NOT DISTINCT FROM p_pack->>'digest' THEN
  RETURN jsonb_build_object('revision',current.revision,'digest',current.digest);
 END IF;
 next_revision:=coalesce(current.revision,0)+1;
 INSERT INTO appointment_system.message_packs(revision,digest,pack,loaded_at,reason)
 VALUES(next_revision,p_pack->>'digest',p_pack,clock_timestamp(),btrim(p_reason));
 PERFORM appointment_system.refresh_public_read();
 RETURN jsonb_build_object('revision',next_revision,'digest',p_pack->>'digest');
END $function$;
REVOKE ALL ON FUNCTION appointment_system.configure_message_pack(jsonb,text) FROM PUBLIC;

-- 7. How the customer is reached, beside the booking's other facts and only where it is known (the number itself is
-- shown nowhere new). booking_receipt_facts, re-made from its running definition (065): also a chat has no meeting to
-- make.
CREATE OR REPLACE FUNCTION appointment_system.booking_receipt_facts(p_booking appointment_system.bookings, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE WHEN b.service_snapshot->'facts_version'='2'::jsonb THEN jsonb_build_object(
 'facts_version',2,'resource_id',b.resource_id,'resource_name',b.service_snapshot->>'resource_name',
 'payment_method',b.payment_method,'amount_due_paise',CASE WHEN appointment_system.paid_outside(b.payment_method) AND b.state='confirmed' THEN b.amount_paise ELSE 0 END,
 'location',b.service_snapshot->'location','display_duration',b.service_snapshot->'display_duration') ELSE '{}'::jsonb END || jsonb_build_object(
  'request_id',b.request_id,'booking_revision',b.revision,'meeting_mode',b.service_snapshot->>'meeting',
'state',b.state,'order_state',CASE WHEN appointment_system.paid_outside(b.payment_method) THEN 'not_required' ELSE p.state END,'attempted_at',p.attempted_at,
        'provider_order_id',p.provider_order_id,'resolution',p.resolution,'resolved_at',p.resolved_at,
        'hold_expires_at',b.hold_expires_at,'service_name',b.service_snapshot->>'name',
        'amount_paise',b.amount_paise,'currency',b.currency,'starts_at',b.starts_at,'ends_at',b.ends_at,
        'practice_timezone',b.practice_timezone,
        'payment_state',CASE WHEN b.payment_method='at_clinic' THEN 'due_at_clinic' WHEN b.payment_method='direct' THEN 'due_to_provider'
          WHEN EXISTS(SELECT 1 FROM appointment_system.payment_cases WHERE booking_id=b.id AND resolved_at IS NULL) THEN 'needs_attention'
          WHEN amounts.captured_paise>0 AND amounts.refunded_paise>=amounts.captured_paise THEN 'refunded'
          WHEN amounts.refunded_paise>0 THEN 'partially_refunded'
          WHEN EXISTS(SELECT 1 FROM appointment_system.accepted_payments WHERE booking_id=b.id) THEN 'captured'
          WHEN EXISTS(SELECT 1 FROM appointment_system.payment_observations WHERE booking_id=b.id AND status='captured' AND captured) THEN 'captured'
          WHEN EXISTS(SELECT 1 FROM (
            SELECT DISTINCT ON (merchant_id,mode,payment_id) status
            FROM appointment_system.payment_observations WHERE booking_id=b.id
            ORDER BY merchant_id,mode,payment_id,observed_at DESC,
              CASE status WHEN 'refunded' THEN 5 WHEN 'captured' THEN 4
                WHEN 'failed' THEN 3 WHEN 'authorized' THEN 2 ELSE 1 END DESC,id DESC
          ) latest WHERE status IN ('created','authorized')) THEN 'pending'
          WHEN EXISTS(SELECT 1 FROM appointment_system.payment_observations WHERE booking_id=b.id AND status='failed') THEN 'failed_observed'
          ELSE 'unobserved' END,
        'captured_paise',coalesce(amounts.captured_paise,0),'refunded_paise',coalesce(amounts.refunded_paise,0),
        'payment_checked_at',(SELECT max(observed_at) FROM appointment_system.payment_observations WHERE booking_id=b.id),
        'meeting_state',CASE
          WHEN b.state='cancelled' THEN 'cancelled' WHEN b.service_snapshot->>'meeting' IN ('internal','in_person','phone','chat') THEN 'not_created'
          WHEN EXISTS(SELECT 1 FROM appointment_system.delivery_jobs WHERE booking_id=b.id AND booking_revision=b.revision
                       AND kind='booking_calendar' AND state='needs_review') THEN 'needs_attention'
          WHEN b.state='confirmed' AND EXISTS(SELECT 1 FROM appointment_system.meeting_events WHERE booking_id=b.id
                       AND booking_revision=b.revision AND state='ready') THEN 'ready'
          WHEN b.state='confirmed' THEN 'preparing' ELSE 'not_created' END,
        'meet_url',CASE WHEN b.state='confirmed' THEN (SELECT meet_url FROM appointment_system.meeting_events
          WHERE booking_id=b.id AND booking_revision=b.revision AND state='ready') ELSE NULL END,
        'acknowledgement_state',CASE WHEN b.email IS NULL THEN 'not_requested' ELSE coalesce((SELECT appointment_system.email_delivery_state(id) FROM appointment_system.delivery_jobs WHERE booking_id=b.id
           AND booking_revision=b.revision AND kind='booking_ack' AND recipient_role='customer'),'not_queued') END,
        'meeting_email_state',CASE WHEN b.email IS NULL THEN 'not_requested' ELSE coalesce((SELECT appointment_system.email_delivery_state(id) FROM appointment_system.delivery_jobs WHERE booking_id=b.id
           AND booking_revision=b.revision AND kind='booking_details' AND recipient_role='customer'),'not_queued') END
 )||CASE WHEN b.payment_method='direct' THEN jsonb_build_object('direct_note',b.service_snapshot->'direct_note') ELSE '{}'::jsonb END
 ||CASE WHEN b.service_snapshot->'settings_version'='3'::jsonb THEN jsonb_build_object('booking_number',b.booking_number,
   'receipt_number',b.receipt_number,'seller',b.service_snapshot->'seller',
   'service_id',b.service_id,
   'paid_at',(SELECT o.observed_at FROM appointment_system.accepted_payments a
    JOIN appointment_system.payment_observations o ON o.id=a.observation_id WHERE a.booking_id=b.id),
   'payment_reference',(SELECT a.payment_id FROM appointment_system.accepted_payments a WHERE a.booking_id=b.id),
   'cancelled_at',b.cancelled_at) ELSE '{}'::jsonb END
 ||CASE WHEN b.contact_channel IS NOT NULL THEN jsonb_build_object('contact_channel',b.contact_channel) ELSE '{}'::jsonb END FROM (SELECT (p_booking).*) b
 LEFT JOIN appointment_system.payment_orders p ON p.booking_id=b.id

      LEFT JOIN LATERAL (
        SELECT accepted.amount_paise AS captured_paise,coalesce(max(o.refunded_paise),0) AS refunded_paise
        FROM appointment_system.accepted_payments a
        JOIN appointment_system.payment_observations accepted ON accepted.id=a.observation_id
        JOIN appointment_system.payment_observations o ON o.booking_id=a.booking_id AND o.merchant_id=a.merchant_id
          AND o.mode=a.mode AND o.payment_id=a.payment_id
        WHERE a.booking_id=b.id
        GROUP BY accepted.amount_paise
      ) amounts ON true

$function$;
REVOKE ALL ON FUNCTION appointment_system.booking_receipt_facts(appointment_system.bookings,timestamptz) FROM PUBLIC;

-- staff_booking_facts, re-made from its running definition (081).
CREATE OR REPLACE FUNCTION appointment_system.staff_booking_facts(p_booking appointment_system.bookings, p_scope jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT jsonb_build_object(
  -- 070 (security review 03 S-7): in provider scope, the receipt without its payment facts (a team member's key never
  -- holds `payments.see`); the way of paying (`payment_method`), the amount to collect and the direct note stay.
  'receipt',appointment_system.booking_receipt_facts(p_booking,p_at)
   -CASE WHEN p_scope->>'kind'='provider' THEN ARRAY['payment_state','captured_paise','refunded_paise',
    'payment_checked_at','order_state','attempted_at','provider_order_id','resolution','resolved_at','paid_at',
    'payment_reference'] ELSE ARRAY[]::text[] END,
  'contact',jsonb_build_object('name',b.full_name,'mobile',b.phone,'email',b.email),
  'people',jsonb_build_array(jsonb_build_object('name',b.full_name,
    'birth_date',nullif(b.preparation->>'birth_date',''),'birth_time',nullif(b.preparation->>'birth_time',''),
    'birth_place',nullif(b.preparation->>'birth_place','')))
   ||CASE WHEN jsonb_typeof(b.preparation->'person2')='object' THEN jsonb_build_array(jsonb_build_object(
    'name',coalesce(b.preparation#>>'{person2,name}',''),'birth_date',nullif(b.preparation#>>'{person2,birth_date}',''),
    'birth_time',nullif(b.preparation#>>'{person2,birth_time}',''),'birth_place',nullif(b.preparation#>>'{person2,birth_place}','')))
    ELSE '[]'::jsonb END,
  'question',CASE WHEN coalesce(btrim(b.preparation->>'notes'),'')='' THEN NULL ELSE b.preparation->>'notes' END,
  'language',b.language,
  'booker_name',b.booker_name,'relation',b.relation,'age_years',b.age_years,'guardian_agreed',b.guardian_at IS NOT NULL,
  'payment_method',b.payment_method,
  'reminder',(SELECT CASE WHEN count(*)>0 THEN jsonb_build_object('due_at',b.starts_at-make_interval(hours=>CASE WHEN
     appointment_system.bounded_integer(appointment_system.current_business()#>'{messages,reminder_hours_before}',2,72)
     THEN (appointment_system.current_business()#>>'{messages,reminder_hours_before}')::integer ELSE 24 END),
    'channels',jsonb_object_agg(r.channel,r.state ORDER BY r.n)) END
   FROM (SELECT m.channel,CASE m.channel WHEN 'whatsapp' THEN 1 ELSE 2 END n,CASE WHEN m.state='not_sent' THEN 'not_sent'
     WHEN m.state='failed' OR m.delivery='failed' THEN 'failed' WHEN m.state IN ('pending','held','processing','delivery_unknown')
     THEN 'waiting' ELSE 'sent' END state
    FROM appointment_system.message_jobs m WHERE m.subject='booking' AND m.booking_id=b.id AND m.revision=b.revision
     AND m.kind='reminder' AND m.recipient='visitor' AND m.state<>'suppressed'
     AND m.not_sent_reason IS DISTINCT FROM 'channel_off' AND m.not_sent_reason IS DISTINCT FROM 'cell_off'
    UNION ALL
    SELECT 'email',3,CASE WHEN d.state='completed' THEN 'sent' WHEN d.state IN ('pending','processing','retry_wait','delivery_unknown')
     THEN 'waiting' ELSE 'failed' END
    FROM appointment_system.delivery_jobs d WHERE d.booking_id=b.id AND d.booking_revision=b.revision
     AND d.kind='booking_reminder' AND d.recipient_role='customer' AND d.state<>'suppressed') r),
  'did_not_take_place',coalesce(b.state='cancelled' AND b.cancelled_at>=b.starts_at,false))
  ||CASE WHEN b.contact_channel IS NOT NULL THEN jsonb_build_object('contact_channel',b.contact_channel) ELSE '{}'::jsonb END
 FROM (SELECT (p_booking).*) b
$function$;
REVOKE ALL ON FUNCTION appointment_system.staff_booking_facts(appointment_system.bookings,jsonb,timestamptz) FROM PUBLIC;

-- plug_calendar_item, re-made from its running definition (081).
CREATE OR REPLACE FUNCTION appointment_system.plug_calendar_item(p_claim uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('id',s.id,'kind',CASE WHEN s.booking_id IS NULL THEN 'closure' ELSE 'appointment' END,
  'starts_at',coalesce(b.starts_at,s.starts_at),'ends_at',coalesce(b.ends_at,s.ends_at),
  'name',b.full_name,'service',b.service_snapshot->>'name','state',b.state,
  'booker_name',b.booker_name,'age_years',b.age_years,'payment_method',b.payment_method,
  'did_not_take_place',CASE WHEN s.booking_id IS NOT NULL THEN coalesce(b.state='cancelled' AND b.cancelled_at>=b.starts_at,false) END,
  'closure_id',CASE WHEN s.booking_id IS NULL THEN coalesce(a.operation_id,l.operation_id) END,
  'closure_starts_at',CASE WHEN s.booking_id IS NULL THEN coalesce(a.starts_at,s.starts_at) END,
  'closure_ends_at',CASE WHEN s.booking_id IS NULL THEN coalesce(a.ends_at,s.ends_at) END,
  'closure_public',CASE WHEN s.booking_id IS NULL AND a.public_kind IS NOT NULL THEN jsonb_build_object('kind',a.public_kind)
   ||CASE WHEN a.public_names IS NOT NULL THEN jsonb_build_object('names',a.public_names) ELSE '{}'::jsonb END END,
  'resource_id',s.resource_id,
  'resource_name',coalesce(b.service_snapshot->>'resource_name',(SELECT r#>>ARRAY['names',d.spec->'languages'->>0]
    FROM jsonb_array_elements(d.spec->'providers') r WHERE r->>'id'=s.resource_id)))
  ||CASE WHEN b.contact_channel IS NOT NULL THEN jsonb_build_object('contact_channel',b.contact_channel) ELSE '{}'::jsonb END
 FROM appointment_system.slot_claims s LEFT JOIN appointment_system.bookings b ON b.id=s.booking_id
 CROSS JOIN (SELECT appointment_system.current_business() AS spec) d
 LEFT JOIN LATERAL (SELECT r.operation_id,r.starts_at,r.ends_at,r.public_kind,r.public_names FROM appointment_system.resource_closure_actions r
   WHERE s.booking_id IS NULL AND s.id=ANY(r.claim_ids) ORDER BY r.operation_id LIMIT 1) a ON true
 LEFT JOIN LATERAL (SELECT c.operation_id FROM appointment_system.staff_calendar_actions c
   WHERE s.booking_id IS NULL AND c.claim_id=s.id AND c.action='close' ORDER BY c.operation_id LIMIT 1) l ON true
 WHERE s.id=p_claim
$function$;
REVOKE ALL ON FUNCTION appointment_system.plug_calendar_item(uuid) FROM PUBLIC;

-- 8. entry_studio_support_change, re-made from its running definition (078): a correction never takes away the email
-- the website asks of everyone (`email_required`, judged by the settings as they are now), and a new number is judged
-- by the rule the booking was made under: the booking's way of reaching the customer stays while the number allows it,
-- else that rule's own choice, else the correction is refused. A booking without a channel keeps none.
CREATE OR REPLACE FUNCTION appointment_system.entry_studio_support_change(p_session text, p_client text, p_origin text, p_operation uuid, p_reference uuid, p_revision integer, p_action text, p_reason text, p_payment text, p_email text, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE actor text;prior appointment_system.receipt_recoveries%ROWTYPE;b appointment_system.bookings%ROWTYPE;context uuid;instant timestamptz;old_snapshot jsonb;snapshot jsonb;new_revision integer; frozen_email_required boolean;
 scope jsonb;resource text;reached jsonb;
BEGIN
 -- 070: staff_scope instead of studio_calendar_actor.
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 actor:=scope->>'actor';
 IF actor IS NULL OR actor LIKE 'agency:%' THEN RETURN jsonb_build_object('code','access_unavailable');END IF;
 IF scope->>'kind'='provider' AND appointment_system.provider_document_item(scope->>'provider_id')->>'status' IS DISTINCT FROM 'active' THEN
  RETURN jsonb_build_object('code','not_allowed'); END IF;
 IF p_operation IS NULL OR p_reference IS NULL OR p_revision IS NULL OR p_revision<1 OR p_revision>=2147483647
 OR p_action IS NULL OR p_action<>'contact_correction' OR coalesce(length(btrim(p_reason)),0) NOT BETWEEN 2 AND 500 OR p_reason ~ '[[:cntrl:]]'
 OR (p_payment IS NOT NULL AND p_payment !~ '^pay_[A-Za-z0-9]{1,64}$')
 OR (p_action='contact_correction' AND((p_email IS NOT NULL AND (length(p_email) NOT BETWEEN 3 AND 254 OR p_email ~ '[[:cntrl:]]' OR p_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$')) OR p_phone IS NULL OR p_phone !~ '^\+[1-9][0-9]{6,14}$')) THEN RETURN jsonb_build_object('code','invalid_change');END IF;
 SELECT context_id,resource_id INTO context,resource FROM appointment_system.bookings WHERE request_id=p_reference;
 -- 070: another provider's booking is a missing one, before any lock or count.
 IF NOT FOUND OR NOT appointment_system.staff_sees(scope,resource) THEN RETURN jsonb_build_object('code','booking_unavailable');END IF;
 PERFORM 1 FROM appointment_system.checkout_contexts WHERE id=context FOR UPDATE;
 SELECT * INTO b FROM appointment_system.bookings WHERE request_id=p_reference FOR UPDATE;
 -- 070: the caller again by staff_scope, and the locked booking hers.
 IF appointment_system.staff_scope(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable');END IF;
 IF NOT appointment_system.staff_sees(scope,b.resource_id) THEN RETURN jsonb_build_object('code','booking_unavailable');END IF;
 SELECT * INTO prior FROM appointment_system.receipt_recoveries WHERE operation_id=p_operation;
 IF FOUND THEN
  IF prior.request_id<>p_reference OR prior.actor<>actor OR prior.action<>p_action OR prior.reason<>p_reason OR prior.previous_revision<>p_revision OR prior.verified_payment_id IS DISTINCT FROM p_payment
  OR prior.new_email IS DISTINCT FROM p_email OR prior.new_phone IS DISTINCT FROM p_phone THEN RETURN jsonb_build_object('code','request_conflict');END IF;
  RETURN jsonb_build_object('code','contact_corrected','revision',prior.revision,'operation_id',p_operation,'reference',prior.request_id);
 END IF;
 IF p_action='contact_correction' THEN
  SELECT (specification#>>'{booking_verification,email}')::boolean INTO frozen_email_required
   FROM appointment_system.booking_policies WHERE version=b.policy_version;
  IF frozen_email_required IS NULL OR (frozen_email_required AND p_email IS NULL) THEN RETURN jsonb_build_object('code','invalid_change'); END IF;
 END IF;
 IF b.revision<>p_revision THEN RETURN jsonb_build_object('code','revision_changed');END IF;
 instant:=clock_timestamp();
 IF b.state='held' OR (appointment_system.paid_outside(b.payment_method) AND p_payment IS NOT NULL) OR (b.payment_method='online' AND (p_payment IS NULL OR NOT EXISTS(SELECT 1 FROM appointment_system.payment_observations o JOIN appointment_system.payment_orders p ON p.booking_id=o.booking_id
 WHERE o.booking_id=b.id AND o.payment_id=p_payment AND o.merchant_id=p.merchant_id AND o.mode=p.mode AND o.provider_order_id=p.provider_order_id
 AND o.currency=b.currency AND o.amount_paise>0 AND(o.captured OR o.refunded_paise>0)))) THEN RETURN jsonb_build_object('code','support_verification_unavailable');END IF;
 IF (SELECT count(*) FROM appointment_system.receipt_recoveries WHERE request_id=b.request_id AND created_at>instant-interval '1 hour')>=3 THEN RETURN jsonb_build_object('code','support_wait');END IF;
 IF p_action='contact_correction' AND(b.state<>'confirmed' OR b.starts_at<=instant OR (b.email IS NOT DISTINCT FROM p_email AND b.phone IS NOT DISTINCT FROM p_phone)) THEN RETURN jsonb_build_object('code','invalid_change');END IF;
 -- 085: the compulsory email, then how the new number is reached.
 IF p_email IS NULL AND b.email IS NOT NULL AND appointment_system.current_business()->'email_required'='true'::jsonb THEN
  RETURN jsonb_build_object('code','invalid_details'); END IF;
 reached:=jsonb_build_object('channel',b.contact_channel);
 IF b.contact_channel IS NOT NULL AND p_phone<>b.phone THEN
  SELECT coalesce((SELECT a.answer FROM (VALUES (b.contact_channel,1),(NULL,2)) c(asked,n)
   CROSS JOIN LATERAL (SELECT appointment_system.contact_channel_answer(b.service_snapshot#>'{promise,contact_rule}',
    b.service_snapshot->>'meeting',p_phone,c.asked) AS answer) a WHERE a.answer ? 'channel' ORDER BY c.n LIMIT 1),
   '{"code":"contact_unavailable"}'::jsonb) INTO reached;
  IF reached ? 'code' THEN RETURN reached; END IF;
 END IF;
 -- 078 (A2): the new number's bookings are not counted and the number is not locked.
 new_revision:=b.revision+CASE WHEN p_action='contact_correction' THEN 1 ELSE 0 END;
 UPDATE appointment_system.receipt_recoveries SET superseded_at=instant WHERE request_id=b.request_id AND superseded_at IS NULL;
 INSERT INTO appointment_system.receipt_recoveries(operation_id,request_id,action,actor,reason,verified_payment_id,previous_revision,revision,previous_email,previous_phone,new_email,new_phone,verification_method)
 VALUES(p_operation,b.request_id,p_action,actor,p_reason,p_payment,b.revision,new_revision,CASE WHEN p_action='contact_correction' THEN b.email END,CASE WHEN p_action='contact_correction' THEN b.phone END,p_email,p_phone,CASE WHEN b.payment_method='at_clinic' THEN 'staff_confirmed_clinic_booking' WHEN b.payment_method='direct' THEN 'staff_confirmed_direct_booking' ELSE 'existing_phone_callback' END) RETURNING * INTO prior;
 -- Contact correction revokes the old receipt; lookup reads the corrected phone.
 -- No replacement receipt secret or customer code is issued.
 UPDATE appointment_system.bookings SET receipt_revoked_at=instant WHERE id=b.id;
 IF p_action='contact_correction' THEN
  old_snapshot:=appointment_system.booking_snapshot(b.id);
  -- 078 (B3, lane K): the corrected contact ends every private link made before it.
  UPDATE appointment_system.bookings SET email=p_email,phone=p_phone,contact_channel=reached->>'channel',revision=new_revision,link_epoch=link_epoch+1 WHERE id=b.id;
  snapshot:=appointment_system.booking_snapshot(b.id);
  IF b.service_snapshot->>'meeting'='google_meet' THEN
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
  VALUES(gen_random_uuid(),b.id,'booking_cancelled','calendar',b.revision,old_snapshot) ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
  END IF;
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
  SELECT gen_random_uuid(),b.id,kind,role,new_revision,snapshot FROM(VALUES('sheet_booking','client_sheet'),('sheet_booking','agency_sheet'),('booking_calendar','calendar'))jobs(kind,role) WHERE kind<>'booking_calendar' OR b.service_snapshot->>'meeting'='google_meet';
  INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,payload)
  SELECT gen_random_uuid(),b.id,'booking_ack',role,new_revision,jsonb_build_object('booking_id',b.id,'reference',b.request_id,'service',b.service_snapshot->>'name','starts_at',b.starts_at,'ends_at',b.ends_at,'amount_paise',b.amount_paise,'currency',b.currency,'change_kind','contact_corrected') FROM(VALUES('customer'),('client'))roles(role) WHERE role<>'customer' OR p_email IS NOT NULL;
 END IF;
 RETURN jsonb_build_object('code','contact_corrected','revision',new_revision,'operation_id',p_operation,'reference',b.request_id);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('code','request_conflict');
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_studio_support_change(text,text,text,uuid,uuid,integer,text,text,text,text,text) FROM PUBLIC;

-- 9. Privacy: how the customer was reached goes with the personal data. privacy_strip_booking, re-made from its running
-- definition (079).
CREATE OR REPLACE FUNCTION appointment_system.privacy_strip_booking(p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE WHEN p IS NULL OR jsonb_typeof(p)<>'object' THEN p
  WHEN jsonb_typeof(p->'booking')='object'
   THEN jsonb_set(p-ARRAY['full_name','email','phone','preparation','person2','booker_name','relation','age_years','contact_channel'],'{booking}',
    (p->'booking')-ARRAY['full_name','email','phone','preparation','person2','booker_name','relation','age_years','contact_channel'])
  ELSE p-ARRAY['full_name','email','phone','preparation','person2','booker_name','relation','age_years','contact_channel'] END
$function$;
REVOKE ALL ON FUNCTION appointment_system.privacy_strip_booking(jsonb) FROM PUBLIC;

-- privacy_erase_consultation, re-made from its running definition (079).
CREATE OR REPLACE FUNCTION appointment_system.privacy_erase_consultation(p_booking uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE b appointment_system.bookings%ROWTYPE;
BEGIN
 PERFORM set_config('appointment_system.privacy_target',p_booking::text,true);
 SELECT * INTO b FROM appointment_system.bookings WHERE id=p_booking FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM appointment_system.delivery_jobs WHERE booking_id=p_booking ORDER BY id FOR UPDATE;
 PERFORM 1 FROM appointment_system.message_jobs WHERE booking_id=p_booking ORDER BY id FOR UPDATE;
 IF b.personal_erased_at IS NULL THEN
  UPDATE appointment_system.bookings SET full_name='',email=NULL,phone='',preparation='{}'::jsonb,booker_name=NULL,relation=NULL,
   age_years=NULL,contact_channel=NULL,personal_erased_at=clock_timestamp()
   WHERE id=p_booking;
 END IF;
 UPDATE appointment_system.delivery_jobs SET state='suppressed',lease_token=NULL,lease_expires_at=NULL,last_error_code='privacy_removed'
  WHERE booking_id=p_booking AND state IN ('pending','processing','retry_wait','delivery_unknown');
 UPDATE appointment_system.delivery_jobs SET message_snapshot=NULL,destination=CASE WHEN receipt_copy_request IS NOT NULL THEN '' END,
  payload=appointment_system.privacy_strip_booking(payload)
  WHERE booking_id=p_booking AND (message_snapshot IS NOT NULL OR destination IS DISTINCT FROM (CASE WHEN receipt_copy_request IS NOT NULL THEN '' END)
   OR payload IS DISTINCT FROM appointment_system.privacy_strip_booking(payload));
 UPDATE appointment_system.sheet_rows r SET values_json=appointment_system.privacy_blank_cells(r.values_json,CASE WHEN jsonb_array_length(r.values_json)>=18 THEN ARRAY[8,9,10,14,15,16,17] ELSE ARRAY[8,9,10] END),
  erased_from=coalesce(r.erased_from,appointment_system.privacy_values_digest(r.values_json))
  FROM appointment_system.delivery_jobs j
  WHERE j.id=r.job_id AND j.booking_id=p_booking
   AND appointment_system.privacy_blank_cells(r.values_json,CASE WHEN jsonb_array_length(r.values_json)>=18 THEN ARRAY[8,9,10,14,15,16,17] ELSE ARRAY[8,9,10] END) IS DISTINCT FROM r.values_json;
 -- Each history row is re-written at its own row by its own job, from the saved (now blank) values.
 UPDATE appointment_system.delivery_jobs j SET state='pending',next_attempt_at=clock_timestamp(),lease_token=NULL,lease_expires_at=NULL,
  last_error_code=NULL,attempts=0
  WHERE j.booking_id=p_booking AND j.kind='sheet_booking' AND EXISTS(SELECT 1 FROM appointment_system.sheet_rows r WHERE r.job_id=j.id);
 UPDATE appointment_system.sheet_current_records SET snapshot=NULL,approved_digest=NULL,sequence=sequence+1,due_at=clock_timestamp(),
  attention=false,failures=0,last_error_code=NULL
  WHERE booking_id=p_booking;
 UPDATE appointment_system.message_jobs SET state=CASE WHEN state IN ('pending','held','processing') THEN 'suppressed' ELSE state END,
  lease_token=NULL,lease_expires_at=NULL,snapshot=NULL,values_ciphertext=NULL,destination_digest=NULL
  WHERE booking_id=p_booking;
 UPDATE appointment_system.receipt_recoveries SET previous_email=NULL,previous_phone=NULL,new_email=NULL,new_phone=NULL
  WHERE request_id=b.request_id AND (previous_email IS NOT NULL OR previous_phone IS NOT NULL OR new_email IS NOT NULL OR new_phone IS NOT NULL);
 DELETE FROM appointment_system.phone_code_grants WHERE consumed_request=b.request_id
  OR (context_id=b.context_id AND consumed_request IS NULL AND expires_at<clock_timestamp());
 DELETE FROM appointment_system.phone_code_actions a USING appointment_system.phone_code_challenges c
  WHERE a.challenge_id=c.id AND c.context_id=b.context_id AND c.expires_at<clock_timestamp();
 DELETE FROM appointment_system.message_jobs m USING appointment_system.phone_code_challenges c
  WHERE m.subject='code' AND m.event_key LIKE 'challenge:'||c.id::text||':%' AND c.context_id=b.context_id AND c.expires_at<clock_timestamp()
   AND m.state NOT IN ('pending','processing');
 DELETE FROM appointment_system.phone_code_challenges WHERE context_id=b.context_id AND expires_at<clock_timestamp();
 -- The email code (booking_verification_*, off for this website) of the same context, when it has ended.
 DELETE FROM appointment_system.booking_verification_grants WHERE consumed_request=b.request_id
  OR (context_id=b.context_id AND consumed_request IS NULL AND expires_at<clock_timestamp());
 PERFORM appointment_system.privacy_remove_email_code(ARRAY(SELECT id FROM appointment_system.booking_verification_challenges
  WHERE context_id=b.context_id AND expires_at<clock_timestamp()));
 RETURN true;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.privacy_erase_consultation(uuid) FROM PUBLIC;
