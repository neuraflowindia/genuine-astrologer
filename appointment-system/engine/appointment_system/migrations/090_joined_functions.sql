-- 2.0.0-rc.3, the functions several parts of this release share, each re-made once, here, from its running definition
-- (pg_get_functiondef on a database migrated 001-084) with only the changes marked "090". Every new settings member is
-- optional; a document that sets none of them is judged, read, promised, projected and booked exactly as before.
--
-- The parts themselves live in the files before this one, and this file calls them:
--   contact_channel_answer (085)  how a way reaches the customer;
--   start_notice (086)            the notice that counts for one start;
--   service_for_way (087)         a service priced for one way;
--   provider_timing (086), service_meeting_terms (085), public_read_route_choices (087), as before.
--
-- No table, column, timer or schedule. No grant: every function here is called by functions of the same owner, and
-- CREATE OR REPLACE keeps the grants the re-made ones have; the three new ones are closed to PUBLIC.
SET LOCAL ROLE appointment_system_owner;

-- 1. The new members' own rules (twins of `settings._notice_bands`, `_contact_rule` and `_service_fees`).

-- A second notice: none to three bands {start, end, notice_minutes}, website time, minute by minute round the clock:
-- `start` inside, `end` outside, across midnight where `end` is the smaller; no two bands share a minute.
CREATE FUNCTION appointment_system.notice_bands_valid(p_bands jsonb) RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT CASE WHEN jsonb_typeof(p_bands) IS DISTINCT FROM 'array' THEN false
  WHEN jsonb_array_length(p_bands)>3 THEN false
  WHEN EXISTS(SELECT 1 FROM jsonb_array_elements(p_bands) band
   WHERE NOT appointment_system.exact_keys(band,ARRAY['start','end','notice_minutes'])
    OR jsonb_typeof(band->'start') IS DISTINCT FROM 'string' OR band->>'start' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    OR jsonb_typeof(band->'end') IS DISTINCT FROM 'string' OR band->>'end' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    OR band->'start'=band->'end'
    OR NOT appointment_system.bounded_integer(band->'notice_minutes',0,10080)) THEN false
  ELSE NOT EXISTS(
   WITH bands AS (SELECT n,extract(epoch FROM (band->>'start')::time)::integer/60 AS opens,
     (extract(epoch FROM (band->>'end')::time)::integer/60-extract(epoch FROM (band->>'start')::time)::integer/60+1440)%1440 AS lasts
    FROM jsonb_array_elements(p_bands) WITH ORDINALITY entry(band,n))
   SELECT 1 FROM bands a JOIN bands b ON a.n<>b.n WHERE (b.opens-a.opens+1440)%1440<a.lasts) END
$function$;
REVOKE ALL ON FUNCTION appointment_system.notice_bands_valid(jsonb) FROM PUBLIC;

-- How an audio call reaches the customer: {"phone": [...]}, one or two of `whatsapp` (any country), `phone` (an ordinary
-- call, any country) and `phone_in` (an ordinary call, +91 only); an ordinary call is named once.
CREATE FUNCTION appointment_system.contact_rule_valid(p_rule jsonb) RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT coalesce(appointment_system.exact_keys(p_rule,ARRAY['phone'])
  AND p_rule->'phone' IN ('["whatsapp"]'::jsonb,'["phone"]'::jsonb,'["phone_in"]'::jsonb,
   '["whatsapp","phone"]'::jsonb,'["phone","whatsapp"]'::jsonb,'["whatsapp","phone_in"]'::jsonb,'["phone_in","whatsapp"]'::jsonb),false)
$function$;
REVOKE ALL ON FUNCTION appointment_system.contact_rule_valid(jsonb) FROM PUBLIC;

-- A fee per way: {way: paise}, at least one, only ways in the service's own `meetings`, each within the limit the
-- service's own fee has, for its largest number of questions too.
CREATE FUNCTION appointment_system.service_fees_valid(p_service jsonb) RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT CASE WHEN jsonb_typeof(p_service->'fees') IS DISTINCT FROM 'object' OR p_service->'fees'='{}'::jsonb
   OR jsonb_typeof(p_service->'meetings') IS DISTINCT FROM 'array'
   OR NOT appointment_system.bounded_integer(p_service#>'{pricing,maximum_questions}',1,10) THEN false
  ELSE NOT EXISTS(SELECT 1 FROM jsonb_each(p_service->'fees') fee
   WHERE NOT p_service->'meetings' @> jsonb_build_array(fee.key)
    OR CASE WHEN appointment_system.bounded_integer(fee.value,1,2147483647)
     THEN (fee.value#>>'{}')::bigint*(p_service#>>'{pricing,maximum_questions}')::bigint>2147483647 ELSE true END) END
$function$;
REVOKE ALL ON FUNCTION appointment_system.service_fees_valid(jsonb) FROM PUBLIC;

-- 2. provider_timing_valid, re-made from its running definition (041). Change, marked "090": the optional member
-- `notice_bands`, a list of its own bands, holding any only beside a notice of her own.
CREATE OR REPLACE FUNCTION appointment_system.provider_timing_valid(p_timing jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE WHEN appointment_system.exact_keys(CASE WHEN jsonb_typeof(p_timing)='object' THEN p_timing-'notice_bands' ELSE p_timing END,
   ARRAY['notice_minutes','horizon_days','buffer_after_minutes']) THEN
  (p_timing->'notice_minutes'='null'::jsonb OR appointment_system.bounded_integer(p_timing->'notice_minutes',0,10080))
  AND (p_timing->'horizon_days'='null'::jsonb OR appointment_system.bounded_integer(p_timing->'horizon_days',1,365))
  AND (p_timing->'buffer_after_minutes'='null'::jsonb OR appointment_system.bounded_integer(p_timing->'buffer_after_minutes',0,120))
  -- 090: her own bands.
  AND (NOT p_timing ? 'notice_bands' OR (appointment_system.notice_bands_valid(p_timing->'notice_bands')
   AND (p_timing->'notice_minutes'<>'null'::jsonb OR p_timing->'notice_bands'='[]'::jsonb)))
 ELSE false END
$function$;
REVOKE ALL ON FUNCTION appointment_system.provider_timing_valid(jsonb) FROM PUBLIC;

-- 3. cancellation_valid, re-made from its running definition (041). Change, marked "090": the rule
-- `refund_then_move`, with 12, 24 or 48 hours like the other two.
CREATE OR REPLACE FUNCTION appointment_system.cancellation_valid(p_value jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE WHEN NOT appointment_system.exact_keys(p_value,ARRAY['rule','hours']) THEN false
  WHEN p_value->'rule'='"talk"'::jsonb THEN p_value->'hours'='null'::jsonb
  -- 090: `refund_then_move`.
  WHEN p_value->'rule' IN ('"free_until"'::jsonb,'"one_change"'::jsonb,'"refund_then_move"'::jsonb) THEN
   appointment_system.bounded_integer(p_value->'hours',12,48) AND p_value->'hours' IN ('12'::jsonb,'24'::jsonb,'48'::jsonb)
  ELSE false END
$function$;
REVOKE ALL ON FUNCTION appointment_system.cancellation_valid(jsonb) FROM PUBLIC;

-- 4. settings_provider_valid, re-made from its running definition (076). Change, marked "090": the optional switch
-- `payment.online_only`; true needs online payment on and no direct route beside it.
CREATE OR REPLACE FUNCTION appointment_system.settings_provider_valid(p_item jsonb, p_languages text[])
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN
 -- `timing` (session 3.1, D-100/D-103) is optional: absent means all three are the website's.
 IF NOT appointment_system.exact_keys(CASE WHEN jsonb_typeof(p_item)='object' THEN p_item-'timing' ELSE p_item END,
   ARRAY['id','status','shown','names','booking','payment','cancellation','self_service','message_language','seller'])
  OR (p_item ? 'timing' AND NOT appointment_system.provider_timing_valid(p_item->'timing'))
  -- 066: `default` only while the saved document allows it (G2).
  OR NOT appointment_system.settings_id(p_item->'id')
  OR (p_item->>'id'='default' AND NOT appointment_system.settings_default_allowed(appointment_system.current_business()))
  OR jsonb_typeof(p_item->'status') IS DISTINCT FROM 'string' OR p_item->>'status' NOT IN ('draft','active','archived')
  OR jsonb_typeof(p_item->'shown') IS DISTINCT FROM 'boolean'
  OR (p_item->'shown'='true'::jsonb AND p_item->>'status'<>'active')
  OR NOT appointment_system.language_words(p_item->'names',p_languages,80)
  OR jsonb_typeof(p_item->'booking') IS DISTINCT FROM 'boolean'
  OR NOT appointment_system.exact_keys(CASE WHEN jsonb_typeof(p_item->'payment')='object'
   THEN (p_item->'payment')-'direct'-'account'-'online_only' ELSE p_item->'payment' END,ARRAY['online','direct_note'])
  OR jsonb_typeof(p_item#>'{payment,online}') IS DISTINCT FROM 'boolean'
  -- 076 (RD-88, RD-90): `direct` (absent: not online) and `account` (absent: own); offering neither route is refused.
  OR (p_item->'payment' ? 'direct' AND jsonb_typeof(p_item#>'{payment,direct}') IS DISTINCT FROM 'boolean')
  OR (p_item->'payment' ? 'account' AND (jsonb_typeof(p_item#>'{payment,account}') IS DISTINCT FROM 'string'
      OR p_item#>>'{payment,account}' NOT IN ('own','website')))
  OR (p_item#>'{payment,online}'='false'::jsonb AND p_item#>'{payment,direct}'='false'::jsonb)
  -- 090: `online_only`, no booking without payment.
  OR (p_item->'payment' ? 'online_only' AND (jsonb_typeof(p_item#>'{payment,online_only}') IS DISTINCT FROM 'boolean'
   OR (p_item#>'{payment,online_only}'='true'::jsonb AND (p_item#>'{payment,online}' IS DISTINCT FROM 'true'::jsonb
    OR p_item#>'{payment,direct}'='true'::jsonb))))
  OR NOT appointment_system.language_words(p_item#>'{payment,direct_note}',p_languages,80)
  OR NOT appointment_system.cancellation_valid(p_item->'cancellation')
  OR NOT appointment_system.switches_valid(p_item->'self_service',ARRAY['hours_and_leave','contact_lines','see_enquiries'])
  OR jsonb_typeof(p_item->'message_language') IS DISTINCT FROM 'string' OR NOT p_item->>'message_language'=ANY(p_languages)
  OR NOT appointment_system.seller_valid(p_item->'seller',p_languages)
 THEN RETURN false; END IF;
 RETURN NOT EXISTS(SELECT 1 FROM jsonb_each_text(p_item#>'{payment,direct_note}') note
  WHERE note.value ~ appointment_system.direct_note_pattern());
END $function$;
REVOKE ALL ON FUNCTION appointment_system.settings_provider_valid(jsonb,text[]) FROM PUBLIC;

-- 5. settings_service_valid, re-made from its running definition (065). Changes, marked "090": the way `chat`, so up to
-- four ways; the optional member `fees` (service_fees_valid).
CREATE OR REPLACE FUNCTION appointment_system.settings_service_valid(p_item jsonb, p_providers text[], p_languages text[])
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN
 IF NOT appointment_system.exact_keys(CASE WHEN jsonb_typeof(p_item)='object' THEN p_item-'meetings'-'location'-'fees' END,ARRAY['id','provider_id','enabled','names','duration_minutes','pricing','required_preparation'])
  OR NOT appointment_system.settings_id(p_item->'id')
  OR jsonb_typeof(p_item->'provider_id') IS DISTINCT FROM 'string' OR NOT p_item->>'provider_id'=ANY(p_providers)
  OR NOT appointment_system.language_words(p_item->'names',p_languages,80)
  OR jsonb_typeof(p_item->'enabled') IS DISTINCT FROM 'boolean'
  OR NOT appointment_system.bounded_integer(p_item->'duration_minutes',5,480)
  OR (p_item->>'duration_minutes')::integer%5<>0
  OR NOT appointment_system.exact_keys(p_item->'pricing',ARRAY['kind','amount_paise','maximum_questions'])
  OR jsonb_typeof(p_item#>'{pricing,kind}') IS DISTINCT FROM 'string'
  OR p_item#>>'{pricing,kind}' NOT IN ('fixed','per_question')
  OR NOT appointment_system.bounded_integer(p_item#>'{pricing,amount_paise}',1,2147483647)
  OR NOT appointment_system.bounded_integer(p_item#>'{pricing,maximum_questions}',1,10)
  OR (p_item#>>'{pricing,amount_paise}')::bigint*(p_item#>>'{pricing,maximum_questions}')::bigint>2147483647
  OR (p_item#>>'{pricing,kind}'='fixed' AND p_item#>'{pricing,maximum_questions}'<>'1'::jsonb)
  OR jsonb_typeof(p_item->'required_preparation') IS DISTINCT FROM 'array'
  -- 090: `chat`, and up to four ways.
  OR (p_item ? 'meetings' AND NOT CASE WHEN jsonb_typeof(p_item->'meetings')='array' THEN
    jsonb_array_length(p_item->'meetings') BETWEEN 1 AND 4
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_item->'meetings') k
     WHERE jsonb_typeof(k) IS DISTINCT FROM 'string' OR k#>>'{}' NOT IN ('google_meet','phone','in_person','chat'))
    AND (SELECT count(DISTINCT k) FROM jsonb_array_elements(p_item->'meetings') k)=jsonb_array_length(p_item->'meetings')
   ELSE false END)
  OR (p_item ? 'location' AND NOT appointment_system.meeting_location_valid(p_item->'location'))
  -- 090: a fee per way.
  OR (p_item ? 'fees' AND NOT appointment_system.service_fees_valid(p_item))
 THEN RETURN false; END IF;
 RETURN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_item->'required_preparation') field
   WHERE jsonb_typeof(field)<>'string' OR field#>>'{}' NOT IN ('birth_date','birth_time','birth_place','notes','second_person'))
  AND (SELECT count(*)=count(DISTINCT field) FROM jsonb_array_elements(p_item->'required_preparation') field);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.settings_service_valid(jsonb,text[],text[]) FROM PUBLIC;

-- 6. validate_business_v3, re-made from its running definition (076). Changes, marked "090": the optional members
-- `contact_rule`, `email_required`, `notice_bands` and `self_cancel` (true needs `lookup` "code"), the optional grid row
-- `booking_cancelled`, and a service offering `chat` needs the phone asked, as one offering `phone` does.
CREATE OR REPLACE FUNCTION appointment_system.validate_business_v3(p_spec jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE item jsonb; languages text[]; visits boolean; kinds jsonb; providers text[]:=ARRAY[]::text[]; seen text[]:=ARRAY[]::text[];
BEGIN
 IF octet_length(p_spec::text)>131072 OR NOT appointment_system.bounded_integer(p_spec->'version',3,3)
  OR NOT appointment_system.exact_keys(p_spec-'appointment_changes'-'site_catalogue'-'reviews'-'lookup'-'ages'
   -'contact_rule'-'email_required'-'notice_bands'-'self_cancel',ARRAY['version','timezone','languages','provider_word','offer_word',
   'slot_step_minutes','notice_minutes','horizon_days','buffer_before_minutes','buffer_after_minutes','meeting','location',
   'display_duration','booking_verification','required_contacts','email_budget','site','messages','providers','services','offers'])
  OR NOT appointment_system.no_control_characters(p_spec)
  OR (p_spec ? 'lookup' AND (jsonb_typeof(p_spec->'lookup') IS DISTINCT FROM 'string'
      OR p_spec->>'lookup' NOT IN ('name_phone','code')))
  OR (p_spec ? 'ages' AND (NOT appointment_system.exact_keys(p_spec->'ages',ARRAY['asked','adult_from'])
      OR jsonb_typeof(p_spec#>'{ages,asked}') IS DISTINCT FROM 'boolean'
      OR NOT appointment_system.bounded_integer(p_spec#>'{ages,adult_from}',12,21)))
  -- 090: how a customer is called, the compulsory email, the second notice, cancelling online.
  OR (p_spec ? 'contact_rule' AND NOT appointment_system.contact_rule_valid(p_spec->'contact_rule'))
  OR (p_spec ? 'email_required' AND jsonb_typeof(p_spec->'email_required') IS DISTINCT FROM 'boolean')
  OR (p_spec ? 'notice_bands' AND NOT appointment_system.notice_bands_valid(p_spec->'notice_bands'))
  OR (p_spec ? 'self_cancel' AND (jsonb_typeof(p_spec->'self_cancel') IS DISTINCT FROM 'boolean'
   OR (p_spec->'self_cancel'='true'::jsonb AND p_spec->'lookup' IS DISTINCT FROM '"code"'::jsonb)))
  OR NOT appointment_system.settings_catalogue_valid(p_spec)
  OR (p_spec ? 'appointment_changes' AND (jsonb_typeof(p_spec->'appointment_changes') IS DISTINCT FROM 'string'
      OR p_spec->>'appointment_changes' NOT IN ('legacy_notice','staff_discretion')))
  OR jsonb_typeof(p_spec->'timezone') IS DISTINCT FROM 'string'
  OR NOT appointment_system.bounded_integer(p_spec->'slot_step_minutes',5,120)
  OR (p_spec->>'slot_step_minutes')::integer%5<>0
  OR NOT appointment_system.bounded_integer(p_spec->'notice_minutes',0,10080)
  OR NOT appointment_system.bounded_integer(p_spec->'horizon_days',1,365)
  OR NOT appointment_system.bounded_integer(p_spec->'buffer_before_minutes',0,120)
  OR NOT appointment_system.bounded_integer(p_spec->'buffer_after_minutes',0,120)
  OR jsonb_typeof(p_spec->'display_duration') IS DISTINCT FROM 'boolean'
  OR jsonb_typeof(p_spec->'meeting') IS DISTINCT FROM 'string'
  OR p_spec->>'meeting' NOT IN ('internal','google_meet','in_person')
  OR NOT appointment_system.exact_keys(p_spec->'booking_verification',ARRAY['email','sms'])
  OR jsonb_typeof(p_spec#>'{booking_verification,email}') IS DISTINCT FROM 'boolean'
  OR jsonb_typeof(p_spec#>'{booking_verification,sms}') IS DISTINCT FROM 'boolean'
  OR p_spec->'required_contacts' NOT IN ('[]'::jsonb,'["phone"]'::jsonb,'["email"]'::jsonb,'["email","phone"]'::jsonb,'["phone","email"]'::jsonb)
  OR (p_spec->'required_contacts' @> '["email"]'::jsonb) IS DISTINCT FROM (p_spec#>'{booking_verification,email}'='true'::jsonb)
  OR NOT appointment_system.exact_keys(p_spec->'email_budget',ARRAY['daily','rolling','verification_daily','verification_rolling'])
  OR NOT appointment_system.settings_languages_valid(p_spec->'languages')
  OR NOT appointment_system.switches_valid(p_spec->'site',ARRAY['online_payment','offers','enquiry','booking_for_someone_else','birth_details'])
  OR NOT appointment_system.exact_keys(CASE WHEN jsonb_typeof(p_spec->'messages')='object' THEN (p_spec->'messages')-'reminder_hours_before'
   ELSE p_spec->'messages' END,ARRAY['channels','grid','team_copy','daily_limit','code_daily_limit'])
  OR (p_spec->'messages' ? 'reminder_hours_before'
      AND NOT appointment_system.bounded_integer(p_spec#>'{messages,reminder_hours_before}',2,72))
  OR NOT appointment_system.switches_valid(p_spec#>'{messages,channels}',ARRAY['whatsapp','sms','email'])
  OR NOT appointment_system.exact_keys(CASE WHEN jsonb_typeof(p_spec#>'{messages,grid}')='object'
   THEN (p_spec#>'{messages,grid}')-'booking_reminder'-'booking_cancelled' ELSE p_spec#>'{messages,grid}' END,ARRAY['booking_confirmation','booking_new','booking_changed','enquiry_new','enquiry_received'])
  OR jsonb_typeof(p_spec#>'{messages,team_copy}') IS DISTINCT FROM 'boolean'
  OR NOT appointment_system.bounded_integer(p_spec#>'{messages,daily_limit}',1,5000)
  OR NOT appointment_system.bounded_integer(p_spec#>'{messages,code_daily_limit}',1,5000)
  OR jsonb_typeof(p_spec->'providers') IS DISTINCT FROM 'array' OR jsonb_array_length(p_spec->'providers') NOT BETWEEN 1 AND 50
  OR jsonb_typeof(p_spec->'services') IS DISTINCT FROM 'array' OR jsonb_array_length(p_spec->'services') NOT BETWEEN 1 AND 200
  OR jsonb_typeof(p_spec->'offers') IS DISTINCT FROM 'array' OR jsonb_array_length(p_spec->'offers')>50
 THEN RETURN false; END IF;
 visits:=EXISTS(SELECT 1 FROM jsonb_array_elements(p_spec->'services') s
  WHERE jsonb_typeof(s->'meetings')='array' AND s->'meetings' @> '["in_person"]'::jsonb);
 IF p_spec->>'meeting'='in_person' OR (visits AND p_spec->'location'<>'null'::jsonb) THEN
  IF NOT appointment_system.meeting_location_valid(p_spec->'location') THEN RETURN false; END IF;
 ELSIF p_spec->'location'<>'null'::jsonb THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_spec->'email_budget') budget WHERE NOT appointment_system.bounded_integer(budget.value,0,100000))
  OR EXISTS(SELECT 1 FROM jsonb_each(p_spec#>'{messages,grid}') kind WHERE NOT appointment_system.switches_valid(kind.value,ARRAY['whatsapp','sms','email']))
 THEN RETURN false; END IF;
 IF (p_spec#>>'{email_budget,daily}')::integer>(p_spec#>>'{email_budget,rolling}')::integer
  OR (p_spec#>>'{email_budget,verification_daily}')::integer>(p_spec#>>'{email_budget,daily}')::integer
  OR (p_spec#>>'{email_budget,verification_rolling}')::integer>(p_spec#>>'{email_budget,rolling}')::integer
  OR (p_spec#>>'{email_budget,verification_daily}')::integer>(p_spec#>>'{email_budget,verification_rolling}')::integer
 THEN RETURN false; END IF;
 SELECT array_agg(value) INTO languages FROM jsonb_array_elements_text(p_spec->'languages');
 IF NOT appointment_system.language_words(p_spec->'provider_word',languages,40)
  OR NOT appointment_system.language_words(p_spec->'offer_word',languages,40) THEN RETURN false; END IF;
 IF NOT appointment_system.settings_providers_valid(p_spec) OR NOT appointment_system.has_shown_provider(p_spec) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_spec->'providers') WITH ORDINALITY a(item,n)
   JOIN jsonb_array_elements(p_spec->'providers') WITH ORDINALITY b(item,n) ON a.n<b.n
    AND a.item#>>'{seller,receipt_prefix}'=b.item#>>'{seller,receipt_prefix}' AND a.item->'seller'<>b.item->'seller')
 THEN RETURN false; END IF;
 SELECT array_agg(entry.value->>'id') INTO providers FROM jsonb_array_elements(p_spec->'providers') entry;
 FOR item IN SELECT value FROM jsonb_array_elements(p_spec->'services') LOOP
  IF NOT appointment_system.settings_service_valid(item,providers,languages) OR item->>'id'=ANY(seen) THEN RETURN false; END IF;
  kinds:=appointment_system.service_meetings(p_spec,item);
  IF (item ? 'location' AND NOT kinds @> '["in_person"]'::jsonb)
   OR (kinds @> '["in_person"]'::jsonb AND NOT item ? 'location' AND p_spec->'location'='null'::jsonb)
   OR ((kinds @> '["phone"]'::jsonb OR kinds @> '["chat"]'::jsonb) AND NOT p_spec->'required_contacts' @> '["phone"]'::jsonb) THEN RETURN false; END IF;
  seen:=array_append(seen,item->>'id');
 END LOOP;
 seen:=ARRAY[]::text[];
 FOR item IN SELECT value FROM jsonb_array_elements(p_spec->'offers') LOOP
  IF NOT appointment_system.settings_offer_valid(item,providers,languages) OR item->>'id'=ANY(seen) THEN RETURN false; END IF;
  seen:=array_append(seen,item->>'id');
 END LOOP;
 RETURN EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_spec->>'timezone');
END $function$;
REVOKE ALL ON FUNCTION appointment_system.validate_business_v3(jsonb) FROM PUBLIC;

-- 7. public_read_promise_route, re-made from its running definition (077). Changes, marked "090": the promise carries the
-- fee of every way that has its own (`fees`), and for a service offering an audio call the website's `contact_rule`. Both
-- only while set, so any other promise keeps its members and its digest.
CREATE OR REPLACE FUNCTION appointment_system.public_read_promise_route(p_spec jsonb, p_switch boolean, p_provider jsonb, p_hours jsonb, p_service jsonb, p_route text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE WHEN p_route=ANY(appointment_system.public_read_routes(p_spec,p_provider))
   AND appointment_system.public_read_bookable(p_spec,p_switch,p_provider,p_hours)
   AND p_service->'provider_id'=p_provider->'id' AND p_service->'enabled'='true'::jsonb
   AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(appointment_system.service_meetings(p_spec,p_service)) k(kind)
    WHERE appointment_system.meeting_ready(p_provider->>'id',k.kind)) THEN
  jsonb_build_object('provider_id',p_provider->'id','service_id',p_service->'id',
   'payment',p_route,
   'amount_paise',p_service#>'{pricing,amount_paise}','maximum_questions',p_service#>'{pricing,maximum_questions}',
   'pricing_kind',p_service#>'{pricing,kind}','duration_minutes',p_service->'duration_minutes',
   'cancellation',appointment_system.public_read_route_cancellation(p_provider,p_route))
  ||CASE WHEN p_route='direct'
   THEN jsonb_build_object('phone_code',appointment_system.phone_code_effective(p_spec)) ELSE '{}'::jsonb END
  ||CASE WHEN jsonb_typeof(p_service->'meetings')='array' THEN jsonb_build_object('meetings',p_service->'meetings') ELSE '{}'::jsonb END
  -- 090: what each way costs, and how an audio call reaches the customer.
  ||CASE WHEN p_service ? 'fees' THEN jsonb_build_object('fees',p_service->'fees') ELSE '{}'::jsonb END
  ||CASE WHEN p_spec ? 'contact_rule' AND appointment_system.service_meetings(p_spec,p_service) @> '["phone"]'::jsonb
   THEN jsonb_build_object('contact_rule',p_spec->'contact_rule') ELSE '{}'::jsonb END END
$function$;
REVOKE ALL ON FUNCTION appointment_system.public_read_promise_route(jsonb,boolean,jsonb,jsonb,jsonb,text) FROM PUBLIC;

-- 8. public_read_provider, re-made from its running definition (077). Changes, marked "090": `timing.notice_bands`, the
-- bands that count for this person (provider_timing), and a service's `fees`. Both only while set.
CREATE OR REPLACE FUNCTION appointment_system.public_read_provider(p_spec jsonb, p_switch boolean, p_provider jsonb, p_profile jsonb, p_offers jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('id',p_provider->'id','names',p_provider->'names',
  'booking',route.bookable,
  'timing',jsonb_build_object('notice_minutes',route.timing->'notice_minutes','horizon_days',route.timing->'horizon_days')
   -- 090: the second notice that counts for this person.
   ||CASE WHEN jsonb_typeof(route.timing->'notice_bands')='array' AND route.timing->'notice_bands'<>'[]'::jsonb
    THEN jsonb_build_object('notice_bands',route.timing->'notice_bands') ELSE '{}'::jsonb END,
  'hours',coalesce((SELECT jsonb_agg(jsonb_build_object('weekday',w->'weekday','start',w->'start','end',w->'end')
    ORDER BY w->'weekday',w->>'start',w->>'end') FROM jsonb_array_elements(p_profile->'hours') w),'[]'::jsonb),
  'payment',route.payment,'direct_note',CASE WHEN route.bookable AND 'direct'=ANY(route.routes) THEN p_provider#>'{payment,direct_note}' END,
  'cancellation',CASE WHEN route.bookable THEN appointment_system.public_read_route_cancellation(p_provider,route.payment)
   ELSE '{"rule":"talk","hours":null}'::jsonb END,
  'services',coalesce((SELECT jsonb_agg(jsonb_build_object('id',service->'id','names',service->'names',
     'duration_minutes',service->'duration_minutes','pricing',service->'pricing',
     'preparation',appointment_system.public_read_preparation(p_spec,service),
     'promise',CASE WHEN promise IS NOT NULL THEN appointment_system.settings_digest(promise) END)
    ||CASE WHEN promise IS NOT NULL AND cardinality(route.routes)>1 THEN jsonb_build_object('promises',(SELECT jsonb_object_agg(o.route,
      appointment_system.settings_digest(appointment_system.public_read_promise_route(p_spec,p_switch,p_provider,p_profile->'hours',service,o.route)))
      FROM unnest(route.routes) o(route))) ELSE '{}'::jsonb END
    ||CASE WHEN jsonb_typeof(service->'meetings')='array' THEN jsonb_build_object('meetings',(SELECT jsonb_agg(jsonb_build_object('kind',k.kind,
      'bookable',promise IS NOT NULL AND appointment_system.meeting_ready(p_provider->>'id',k.kind#>>'{}')) ORDER BY k.n)
      FROM jsonb_array_elements(service->'meetings') WITH ORDINALITY k(kind,n))) ELSE '{}'::jsonb END
    ||CASE WHEN jsonb_typeof(service->'location')='object' THEN jsonb_build_object('location',service->'location') ELSE '{}'::jsonb END
    -- 090: the fee of each way that has its own.
    ||CASE WHEN service ? 'fees' THEN jsonb_build_object('fees',service->'fees') ELSE '{}'::jsonb END ORDER BY m)
    FROM jsonb_array_elements(p_spec->'services') WITH ORDINALITY b(service,m)
    CROSS JOIN LATERAL (SELECT appointment_system.public_read_promise(p_spec,p_switch,p_provider,p_profile->'hours',service) AS promise) terms
    WHERE service->'provider_id'=p_provider->'id' AND service->'enabled'='true'::jsonb),'[]'::jsonb),
  'contact',jsonb_build_object(
   'whatsapp',CASE WHEN p_profile#>'{contact,whatsapp,shown}'='true'::jsonb THEN p_profile#>'{contact,whatsapp,value}' END,
   'phone',CASE WHEN p_profile#>'{contact,phone,shown}'='true'::jsonb THEN p_profile#>'{contact,phone,value}' END,
   'phone_2',CASE WHEN p_profile#>'{contact,phone,shown}'='true'::jsonb AND jsonb_typeof(p_profile#>'{contact,phone,value}')='string'
    THEN p_profile#>'{contact,phone,second}' END,
   'email',CASE WHEN p_profile#>'{contact,email,shown}'='true'::jsonb THEN p_profile#>'{contact,email,value}' END,
   'map',CASE WHEN p_profile#>'{contact,map,shown}'='true'::jsonb THEN jsonb_build_object('kind',p_profile#>'{contact,map,kind}',
    'label',p_profile#>'{contact,map,label}','url',p_profile#>'{contact,map,url}') END),
  'contact_hours',coalesce(p_profile->'contact_hours','[]'::jsonb),
  'answering_phone',coalesce(p_profile->'answering_phone','false'::jsonb),
  'offers',p_offers)
  ||CASE WHEN route.bookable AND cardinality(route.routes)>1 THEN jsonb_build_object('payments',to_jsonb(route.routes)) ELSE '{}'::jsonb END
  ||CASE WHEN route.away IS NOT NULL THEN jsonb_build_object('away',route.away) ELSE '{}'::jsonb END
 FROM (SELECT bookable,routes,CASE WHEN bookable THEN routes[1] END AS payment,
   appointment_system.provider_timing(p_spec,p_provider->>'id') AS timing,appointment_system.public_read_away(p_provider->>'id') AS away
  FROM (SELECT appointment_system.public_read_bookable(p_spec,p_switch,p_provider,p_profile->'hours') AS bookable,
    appointment_system.public_read_routes(p_spec,p_provider) AS routes) effective) route
$function$;
REVOKE ALL ON FUNCTION appointment_system.public_read_provider(jsonb,boolean,jsonb,jsonb,jsonb) FROM PUBLIC;

-- 9. public_read_body, re-made from its running definition (077). Changes, marked "090": four members of `site`, each only
-- while it says something: `contact_rule`, `email_required` (true), `notice_bands` (not empty), `self_cancel` (true).
CREATE OR REPLACE FUNCTION appointment_system.public_read_body(p_spec jsonb, p_switch boolean, p_profiles jsonb, p_email boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 WITH listed AS (
  SELECT item AS provider,n,p_profiles->(item->>'id') AS profile
  FROM jsonb_array_elements(p_spec->'providers') WITH ORDINALITY a(item,n)
  WHERE item->>'status'='active' AND item->'shown'='true'::jsonb),
 offered AS (
  SELECT item AS offer,n,(SELECT coalesce(jsonb_agg(teacher->'provider_id' ORDER BY m),'[]'::jsonb)
    FROM jsonb_array_elements(item->'teachers') WITH ORDINALITY b(teacher,m)
    WHERE appointment_system.public_read_teacher_listed(p_spec,item,teacher)) AS teachers
  FROM jsonb_array_elements(p_spec->'offers') WITH ORDINALITY a(item,n)
  WHERE p_spec#>'{site,offers}'='true'::jsonb AND item->'enabled'='true'::jsonb)
 SELECT jsonb_build_object('contract',1,
  'site',jsonb_build_object('booking',p_switch,'online_payment',p_spec#>'{site,online_payment}','offers',p_spec#>'{site,offers}',
   'enquiry',p_spec#>'{site,enquiry}','booking_for_someone_else',p_spec#>'{site,booking_for_someone_else}',
   'birth_details',p_spec#>'{site,birth_details}','languages',p_spec->'languages','provider_word',p_spec->'provider_word',
   'offer_word',p_spec->'offer_word','timezone',p_spec->'timezone','horizon_days',p_spec->'horizon_days',
   'notice_minutes',p_spec->'notice_minutes','meeting',p_spec->'meeting','location',p_spec->'location',
   'display_duration',p_spec->'display_duration',
   'phone_code',appointment_system.phone_code_effective(p_spec),
   'channels',jsonb_build_object('booking_confirmation',appointment_system.public_read_channels(p_spec,'booking_confirmation',p_email),
    'booking_changed',appointment_system.public_read_channels(p_spec,'booking_changed',p_email),
    'enquiry_received',appointment_system.public_read_channels(p_spec,'enquiry_received',p_email)),
   'message_channels',jsonb_build_object('booking_confirmation',appointment_system.public_read_message_channels(p_spec,'booking_confirmation'),
    'booking_changed',appointment_system.public_read_message_channels(p_spec,'booking_changed'),
    'enquiry_received',appointment_system.public_read_message_channels(p_spec,'enquiry_received')))
   ||CASE WHEN closed.entries IS NOT NULL THEN jsonb_build_object('closed',closed.entries) ELSE '{}'::jsonb END
   ||CASE WHEN p_spec ? 'lookup' THEN jsonb_build_object('lookup',p_spec->'lookup') ELSE '{}'::jsonb END
   ||CASE WHEN p_spec ? 'ages' THEN jsonb_build_object('ages',p_spec->'ages') ELSE '{}'::jsonb END
   -- 090: only while set.
   ||CASE WHEN p_spec ? 'contact_rule' THEN jsonb_build_object('contact_rule',p_spec->'contact_rule') ELSE '{}'::jsonb END
   ||CASE WHEN p_spec->'email_required'='true'::jsonb THEN '{"email_required":true}'::jsonb ELSE '{}'::jsonb END
   ||CASE WHEN jsonb_typeof(p_spec->'notice_bands')='array' AND p_spec->'notice_bands'<>'[]'::jsonb
    THEN jsonb_build_object('notice_bands',p_spec->'notice_bands') ELSE '{}'::jsonb END
   ||CASE WHEN p_spec->'self_cancel'='true'::jsonb THEN '{"self_cancel":true}'::jsonb ELSE '{}'::jsonb END,
  'providers',coalesce((SELECT jsonb_agg(appointment_system.public_read_provider(p_spec,p_switch,listed.provider,listed.profile,
    (SELECT coalesce(jsonb_agg(offered.offer->'id' ORDER BY offered.n),'[]'::jsonb) FROM offered
     WHERE offered.teachers @> jsonb_build_array(listed.provider->'id'))) ORDER BY listed.n) FROM listed),'[]'::jsonb),
  'offers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',offer->'id','names',offer->'names','teachers',teachers) ORDER BY n)
    FROM offered WHERE teachers<>'[]'::jsonb),'[]'::jsonb))
  ||appointment_system.public_catalogue_members(p_spec)
 FROM (SELECT appointment_system.public_read_closed() AS entries) closed
$function$;
REVOKE ALL ON FUNCTION appointment_system.public_read_body(jsonb,boolean,jsonb,boolean) FROM PUBLIC;

-- 10. plug_settings_sections, re-made from its running definition (081). Changes, marked "090": the four new top-level
-- members are the Website screen's (`website.save` with `website.change`), a service's `fees` the fees screen's
-- (`fees.save` with `fees.change`). Twin of `plug_features.settings_changes`.
CREATE OR REPLACE FUNCTION appointment_system.plug_settings_sections(p_old jsonb, p_new jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE v_found text[]:='{}';v_name text;v_inner text;v_before jsonb;v_after jsonb;v_old_ids text[];v_new_ids text[];
 v_id text;v_old_item jsonb;v_new_item jsonb;v_field text;v_switch text;
BEGIN
 -- Each changed member is noted as 'action|feature', '' standing for none.
 IF jsonb_typeof(p_old) IS DISTINCT FROM 'object' OR jsonb_typeof(p_new) IS DISTINCT FROM 'object' THEN
  v_found:=v_found||'website.save|'::text;
 ELSE
  FOR v_name IN SELECT k FROM (SELECT jsonb_object_keys(p_old) k UNION SELECT jsonb_object_keys(p_new)) s
   ORDER BY k COLLATE "C" LOOP
   v_before:=p_old->v_name;v_after:=p_new->v_name;
   CONTINUE WHEN v_before IS NOT DISTINCT FROM v_after;
   IF v_name='version' THEN
    v_found:=v_found||'|'::text;
   ELSIF v_name IN ('slot_step_minutes','notice_minutes','horizon_days','buffer_before_minutes','buffer_after_minutes',
    'location','booking_verification','required_contacts','lookup','ages',
    -- 090: the website's new members.
    'contact_rule','email_required','notice_bands','self_cancel') THEN
    v_found:=v_found||'website.save|website.change'::text;
   ELSIF v_name IN ('site','messages') THEN
    IF jsonb_typeof(v_before) IS DISTINCT FROM 'object' OR jsonb_typeof(v_after) IS DISTINCT FROM 'object' THEN
     v_found:=v_found||'website.save|'::text;
    ELSE
     FOR v_inner IN SELECT k FROM (SELECT jsonb_object_keys(v_before) k UNION SELECT jsonb_object_keys(v_after)) s LOOP
      CONTINUE WHEN v_before->v_inner IS NOT DISTINCT FROM v_after->v_inner;
      IF (v_name='site' AND v_inner IN ('online_payment','offers','enquiry','booking_for_someone_else','birth_details'))
       OR (v_name='messages' AND v_inner='channels') THEN
       v_found:=v_found||'website.save|website.change'::text;
      ELSE v_found:=v_found||'website.save|'::text; END IF;
     END LOOP;
    END IF;
   ELSIF v_name IN ('providers','services') THEN
    v_old_ids:=appointment_system.plug_section_ids(v_before);v_new_ids:=appointment_system.plug_section_ids(v_after);
    IF v_old_ids IS NULL OR v_new_ids IS NULL THEN
     v_found:=v_found||'website.save|'::text;
    ELSE
     -- People or services added, removed or reordered: the master's, through fees.save.
     IF v_old_ids IS DISTINCT FROM v_new_ids THEN v_found:=v_found||'fees.save|'::text; END IF;
     FOR v_id IN SELECT unnest(v_old_ids) INTERSECT SELECT unnest(v_new_ids) LOOP
      SELECT e INTO v_old_item FROM jsonb_array_elements(v_before) e WHERE e->>'id'=v_id;
      SELECT e INTO v_new_item FROM jsonb_array_elements(v_after) e WHERE e->>'id'=v_id;
      FOR v_inner IN SELECT k FROM (SELECT jsonb_object_keys(v_old_item) k UNION SELECT jsonb_object_keys(v_new_item)) s LOOP
       CONTINUE WHEN v_old_item->v_inner IS NOT DISTINCT FROM v_new_item->v_inner;
       IF (v_name='providers' AND v_inner='shown')
        OR (v_name='services' AND v_inner IN ('enabled','duration_minutes','pricing','fees')) THEN -- 090: `fees`
        v_found:=v_found||'fees.save|fees.change'::text;
       ELSIF (v_name='providers' AND v_inner IN ('names','status','booking'))
        OR (v_name='services' AND v_inner IN ('names','provider_id','required_preparation','meetings','location')) THEN
        v_found:=v_found||'fees.save|'::text;
       ELSIF v_name='providers' AND v_inner='self_service' THEN NULL;
       ELSE v_found:=v_found||'website.save|'::text; END IF;
      END LOOP;
     END LOOP;
    END IF;
   ELSIF v_name IN ('site_catalogue','reviews') THEN
    -- G9 (067): switches matched by `key`, reviews by `id`; entries added, removed or reordered are the master's;
    -- an entry's own switch (`on`, `shown`) a website.change key's; any other member of an entry the master's.
    v_field:=CASE v_name WHEN 'site_catalogue' THEN 'key' ELSE 'id' END;
    v_switch:=CASE v_name WHEN 'site_catalogue' THEN 'on' ELSE 'shown' END;
    v_old_ids:=appointment_system.plug_entry_keys(v_before,v_field);v_new_ids:=appointment_system.plug_entry_keys(v_after,v_field);
    IF v_old_ids IS NULL OR v_new_ids IS NULL THEN
     v_found:=v_found||'website.save|'::text;
    ELSE
     IF v_old_ids IS DISTINCT FROM v_new_ids THEN v_found:=v_found||'website.save|'::text; END IF;
     FOR v_id IN SELECT unnest(v_old_ids) INTERSECT SELECT unnest(v_new_ids) LOOP
      SELECT e INTO v_old_item FROM jsonb_array_elements(v_before) e WHERE e->>v_field=v_id;
      SELECT e INTO v_new_item FROM jsonb_array_elements(v_after) e WHERE e->>v_field=v_id;
      FOR v_inner IN SELECT k FROM (SELECT jsonb_object_keys(v_old_item) k UNION SELECT jsonb_object_keys(v_new_item)) s LOOP
       CONTINUE WHEN v_old_item->v_inner IS NOT DISTINCT FROM v_new_item->v_inner;
       IF v_inner=v_switch THEN v_found:=v_found||'website.save|website.change'::text;
       ELSE v_found:=v_found||'website.save|'::text; END IF;
      END LOOP;
     END LOOP;
    END IF;
   ELSE
    v_found:=v_found||'website.save|'::text;
   END IF;
  END LOOP;
 END IF;
 RETURN appointment_system.plug_section_members(v_found);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.plug_settings_sections(jsonb,jsonb) FROM PUBLIC;

-- 11. plug_settings_projection, re-made from its running definition (081). Changes, marked "090": a client reads the four
-- new top-level members and a service's `fees`, and beside `fees` the service's `meetings` (which ways there are fees
-- for; read only, plug_settings_merge does not take it). Twin of `owner_operations.settings_projection`.
CREATE OR REPLACE FUNCTION appointment_system.plug_settings_projection(p_doc jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT (SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(p_doc)
   WHERE key IN ('version','timezone','languages','provider_word','offer_word','meeting','slot_step_minutes','notice_minutes',
    'horizon_days','buffer_before_minutes','buffer_after_minutes','location','site','booking_verification','required_contacts',
    'site_catalogue','reviews','lookup','ages',
    -- 090
    'contact_rule','email_required','notice_bands','self_cancel'))
  ||CASE WHEN jsonb_typeof(p_doc->'messages')='object' AND p_doc->'messages' ? 'channels'
   THEN jsonb_build_object('messages',jsonb_build_object('channels',p_doc#>'{messages,channels}')) ELSE '{}'::jsonb END
  ||CASE WHEN jsonb_typeof(p_doc->'providers')='array' THEN jsonb_build_object('providers',(SELECT coalesce(jsonb_agg(
    (SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(item) WHERE key IN ('id','names','status','shown','timing'))
    ORDER BY place),'[]'::jsonb) FROM jsonb_array_elements(p_doc->'providers') WITH ORDINALITY listed(item,place))) ELSE '{}'::jsonb END
  ||CASE WHEN jsonb_typeof(p_doc->'services')='array' THEN jsonb_build_object('services',(SELECT coalesce(jsonb_agg(
    (SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(item)
     -- 090: `fees`, and `meetings` beside them.
     WHERE key IN ('id','provider_id','names','enabled','duration_minutes','pricing','fees') OR (key='meetings' AND item ? 'fees'))
    ORDER BY place),'[]'::jsonb)
    FROM jsonb_array_elements(p_doc->'services') WITH ORDINALITY listed(item,place))) ELSE '{}'::jsonb END
$function$;
REVOKE ALL ON FUNCTION appointment_system.plug_settings_projection(jsonb) FROM PUBLIC;

-- 12. plug_settings_merge, re-made from its running definition (081). Change, marked "090": the four new top-level members
-- and a service's `fees` are taken from what a client sent; one it leaves out stays as saved. `"fees": null`, from a client
-- or the master, takes the service's own fees off (no saved document holds a null). Twin of `owner_operations.merge_settings`.
CREATE OR REPLACE FUNCTION appointment_system.plug_settings_merge(p_saved jsonb, p_sent jsonb, p_whole boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE merged jsonb;name text;list text;keys text[];items jsonb;item jsonb;base jsonb;
BEGIN
 IF jsonb_typeof(p_sent) IS DISTINCT FROM 'object' THEN RETURN p_sent; END IF;
 IF p_whole OR jsonb_typeof(p_saved) IS DISTINCT FROM 'object' THEN merged:=p_sent;
 ELSE
  merged:=p_saved;
  FOREACH name IN ARRAY ARRAY['version','timezone','languages','provider_word','offer_word','meeting','slot_step_minutes',
   'notice_minutes','horizon_days','buffer_before_minutes','buffer_after_minutes','location','site','booking_verification',
   'required_contacts','site_catalogue','reviews','lookup','ages',
   -- 090
   'contact_rule','email_required','notice_bands','self_cancel'] LOOP
   IF p_sent ? name THEN merged:=jsonb_set(merged,ARRAY[name],p_sent->name,true); END IF;
  END LOOP;
  IF jsonb_typeof(p_sent->'messages')='object' AND p_sent->'messages' ? 'channels' AND jsonb_typeof(merged->'messages')='object' THEN
   merged:=jsonb_set(merged,'{messages,channels}',p_sent#>'{messages,channels}',true); END IF;
  FOR list,keys IN SELECT * FROM (VALUES('providers',ARRAY['id','names','status','shown','timing']),
   ('services',ARRAY['id','provider_id','names','enabled','duration_minutes','pricing','fees'])) lists(list,keys) LOOP
   IF jsonb_typeof(p_sent->list)='array' THEN
    items:='[]'::jsonb;
    FOR item IN SELECT value FROM jsonb_array_elements(p_sent->list) WITH ORDINALITY AS sent(value,place) ORDER BY place LOOP
     IF jsonb_typeof(item)<>'object' THEN items:=items||jsonb_build_array(item); CONTINUE; END IF;
     base:=NULL;
     IF jsonb_typeof(p_saved->list)='array' THEN
      SELECT saved.value INTO base FROM jsonb_array_elements(p_saved->list) WITH ORDINALITY AS saved(value,place)
      WHERE jsonb_typeof(saved.value)='object' AND saved.value->'id'=item->'id' ORDER BY saved.place LIMIT 1;
     END IF;
     SELECT coalesce(base,'{}'::jsonb)||coalesce(jsonb_object_agg(key,value),'{}'::jsonb) INTO base
     FROM jsonb_each(item) WHERE key=ANY(keys);
     items:=items||jsonb_build_array(base);
    END LOOP;
    merged:=jsonb_set(merged,ARRAY[list],items,true);
   END IF;
  END LOOP;
 END IF;
 -- 090: a service sent with `fees` null has none of its own any more.
 IF jsonb_typeof(merged->'services')='array' THEN
  merged:=jsonb_set(merged,'{services}',(SELECT coalesce(jsonb_agg(CASE WHEN value->'fees'='null'::jsonb THEN value-'fees' ELSE value END
   ORDER BY place),'[]'::jsonb) FROM jsonb_array_elements(merged->'services') WITH ORDINALITY AS sent(value,place)));
 END IF;
 IF jsonb_typeof(merged#>'{booking_verification,email}')='boolean' AND jsonb_typeof(merged->'required_contacts')='array' THEN
  merged:=jsonb_set(merged,'{required_contacts}',CASE WHEN (merged#>>'{booking_verification,email}')::boolean
    THEN '["email"]'::jsonb ELSE '[]'::jsonb END
   ||coalesce((SELECT jsonb_agg(contact ORDER BY place) FROM jsonb_array_elements(merged->'required_contacts')
    WITH ORDINALITY AS contacts(contact,place) WHERE contact<>'"email"'::jsonb),'[]'::jsonb));
 END IF;
 RETURN merged;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.plug_settings_merge(jsonb,jsonb,boolean) FROM PUBLIC;

-- 13. entry_reserve_checkout_v3, re-made from its running definition (078). Changes, marked "090": the way `chat`; the
-- optional member `contact_channel`, judged after the details and saved in the booking; the chosen way's own fee; the
-- compulsory email; the last look at the notice asks start_notice, so a night start is held to its own notice. With none
-- of the new settings and no `contact_channel` every answer and every row is 078's.
CREATE OR REPLACE FUNCTION appointment_system.entry_reserve_checkout_v3(p_context uuid, p_request uuid, p_receipt text, p_fingerprint text, p_input jsonb, p_expected jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE ctx appointment_system.checkout_contexts%ROWTYPE; admission appointment_system.checkout_admissions%ROWTYPE;
 settings appointment_system.intake_settings%ROWTYPE; spec jsonb; service jsonb; provider text; promised jsonb; terms jsonb;
 instant timestamptz:=clock_timestamp(); starts timestamptz; local_day date; offer record; identifier uuid; existing_id uuid;
 reason text; answer jsonb; quantity integer; whom text; preparation jsonb;
 grant_row appointment_system.booking_verification_grants%ROWTYPE;
 her_account appointment_system.provider_payment_accounts%ROWTYPE; her_route text; her_note jsonb; visitor_phone text; listed boolean;
 phone_check text; phone_row appointment_system.phone_code_grants%ROWTYPE; number text; kinds jsonb; chosen text;
 her_item jsonb; her_holder text; routes text[]; minor boolean:=false; contact jsonb;
BEGIN
 -- 1. Locks and context. The wrapper already holds these; taking them again is harmless.
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 SELECT * INTO settings FROM appointment_system.intake_settings WHERE singleton FOR SHARE;
 SELECT specification INTO spec FROM appointment_system.booking_policies WHERE version=settings.policy_version;
 IF spec->'version' IS DISTINCT FROM '3'::jsonb THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='settings version not supported here'; END IF;
 SELECT * INTO ctx FROM appointment_system.checkout_contexts WHERE id=p_context FOR UPDATE;
 IF NOT FOUND OR ctx.expires_at<=instant THEN RETURN jsonb_build_object('code','context_expired'); END IF;
 PERFORM appointment_system.control_admission(ctx.activation_epoch);
 -- 2. The admission row, as 038.
 SELECT * INTO admission FROM appointment_system.checkout_admissions WHERE request_id=p_request AND context_id=p_context;
 IF NOT FOUND OR admission.receipt_digest IS DISTINCT FROM p_receipt
  OR admission.request_fingerprint IS DISTINCT FROM p_fingerprint
  OR p_input->>'request_id' IS DISTINCT FROM p_request::text
  OR appointment_system.settings_digest(p_input-'turnstile') IS DISTINCT FROM p_fingerprint
 THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
 IF admission.outcome='committed' THEN
  SELECT id INTO existing_id FROM appointment_system.bookings WHERE request_id=p_request;
  RETURN jsonb_build_object('code','existing','booking_id',existing_id);
 END IF;
 IF admission.outcome<>'pending' THEN RETURN jsonb_build_object('code','request_rejected'); END IF;
 -- 078: the members 078 reads (the route and the booker's) count only when they hold a value.
 p_input:=p_input-ARRAY(SELECT e.key FROM jsonb_each(p_input) e WHERE e.value='null'::jsonb
  AND e.key IN ('payment','booker_name','relation','age_years','guardian','contact_channel')); -- 090: `contact_channel`
 -- 3. The request's shape: a page from before the move to format 3 is told to refresh. The page's
 -- language (session 3.4) is one of the document's.
 IF p_input ? 'quote_version' OR p_input ? 'payment_method' THEN reason:='upgrade_required';
 ELSIF jsonb_typeof(p_input->'promise') IS DISTINCT FROM 'string' OR p_input->>'promise' !~ '^[a-f0-9]{64}$'
  OR jsonb_typeof(p_input->'booking_for') IS DISTINCT FROM 'string' OR p_input->>'booking_for' NOT IN ('self','other')
  OR NOT appointment_system.bounded_integer(p_input->'normalization_version',3,3)
  OR appointment_system.booking_language(spec,p_input) IS NULL
 THEN reason:='invalid_details';
 ELSIF p_input ? 'meeting' AND (jsonb_typeof(p_input->'meeting') IS DISTINCT FROM 'string'
  OR p_input->>'meeting' NOT IN ('google_meet','phone','in_person','chat')) THEN reason:='invalid_request';
 -- 090: the way a call reaches the customer, when named, is one of the two words.
 ELSIF p_input ? 'contact_channel' AND (jsonb_typeof(p_input->'contact_channel') IS DISTINCT FROM 'string'
  OR p_input->>'contact_channel' NOT IN ('whatsapp','phone')) THEN reason:='invalid_request';
 -- 078 (A1): the visitor's route, when named, is one of the two words.
 ELSIF p_input ? 'payment' AND (jsonb_typeof(p_input->'payment') IS DISTINCT FROM 'string'
  OR p_input->>'payment' NOT IN ('online','direct')) THEN reason:='invalid_request';
 END IF;
 -- 4. The service, then her row, then her current account row (S16: intake_settings, then her row,
 -- as her profile save; S18: from P3 her account row FOR SHARE, so neither a mark nor a connection
 -- changes it before her booking is made). She has at most one waiting or active row (049).
 IF reason IS NULL THEN
  SELECT item INTO service FROM jsonb_array_elements(spec->'services') item WHERE item->>'id'=p_input->>'service_id';
  IF service IS NULL THEN reason:='service_unavailable';
  ELSE
   provider:=service->>'provider_id';
   PERFORM 1 FROM appointment_system.provider_profiles WHERE provider_id=provider FOR SHARE;
   -- 078 (A3): the account that serves her: her own, or the website's (holder '*', 076).
   her_item:=(SELECT entry.item FROM jsonb_array_elements(spec->'providers') entry(item) WHERE entry.item->>'id'=provider);
   her_holder:=coalesce(appointment_system.payment_holder(her_item),provider);
   SELECT * INTO her_account FROM appointment_system.provider_payment_accounts
   WHERE holder=her_holder AND state IN ('waiting','active') FOR SHARE;
  END IF;
 END IF;
 -- 5. The promise (S18). NULL covers every switch: hers, the site's payment, the service, her hours.
 -- A direct promise carries the owner's code switch (054), so a flip answers promise_changed here.
 -- 078 (A1): the route. The offered routes are the read's (077); a named route must be offered (option_unavailable),
 -- none named needs exactly one offered (two: payment_choice_required), and the promise is the chosen route's.
 IF reason IS NULL THEN
  routes:=coalesce(appointment_system.public_read_routes(spec,her_item),ARRAY[]::text[]);
  IF p_input ? 'payment' THEN
   her_route:=p_input->>'payment';
   IF cardinality(routes)>0 AND NOT her_route=ANY(routes) THEN reason:='option_unavailable'; END IF;
  ELSIF cardinality(routes)>1 THEN reason:='payment_choice_required';
  ELSE her_route:=routes[1];
  END IF;
 END IF;
 IF reason IS NULL THEN
  promised:=CASE WHEN her_route IS NOT NULL THEN appointment_system.booking_promise_route(provider,service->>'id',her_route) END;
  IF promised IS NULL THEN reason:='service_unavailable';
  ELSIF appointment_system.settings_digest(promised) IS DISTINCT FROM p_input->>'promise' THEN
   reason:='promise_changed';
   answer:=jsonb_build_object('code',reason,'promise',promised,'promise_digest',appointment_system.settings_digest(promised));
  END IF;
 END IF;
 -- 5b. The meeting kind (G1): the service's kinds (its `meetings`, else the website's meeting). Several: the body
 -- names one of them; one: the body names none. The chosen kind must be bookable now (her calendar for a Meet).
 IF reason IS NULL THEN
  kinds:=appointment_system.service_meetings(spec,service);
  IF jsonb_array_length(kinds)>1 AND NOT p_input ? 'meeting' THEN reason:='meeting_required';
  ELSIF p_input ? 'meeting' AND (jsonb_array_length(kinds)=1 OR NOT kinds @> jsonb_build_array(p_input->'meeting')) THEN
   reason:='invalid_request';
  ELSE
   chosen:=coalesce(p_input->>'meeting',kinds->>0);
   IF NOT appointment_system.meeting_ready(provider,chosen) THEN reason:='meeting_unavailable'; END IF;
  END IF;
 END IF;
 -- 6. Her route (session 3.2), from the recomputed promise: since 078 the route the visitor chose, or the one offered.
 -- Online: her account must be ready (as public_read_provider_ready, 054) and listed in the host's
 -- ready list, matched on all four fields, so a key missing on the host never becomes an order on
 -- another account. The refusal names her, and names her account when it is active and unmarked but
 -- not listed (the web marks it host_keys_missing once the host confirms it has no usable record).
 -- Direct: no account and no ready list; the visitor's phone is required (E3 sends her code to it), and
 -- the promise says how it is checked: a code (switch on, and whenever the promise does not say false)
 -- or Turnstile (switch off).
 IF reason IS NULL THEN
  her_route:=promised->>'payment';
  IF her_route='online' THEN
   listed:=EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_expected)='array' THEN p_expected ELSE '[]'::jsonb END) ready(item)
    WHERE ready.item=jsonb_build_object('provider_id',her_holder,'merchant_id',her_account.merchant_id,'mode',her_account.mode,
     'credential_version',her_account.credential_version));
   IF her_account.state IS DISTINCT FROM 'active' OR her_account.credential_version IS NULL OR her_account.problem IS NOT NULL
    OR NOT coalesce(her_account.mode='test' OR appointment_system.installation_value('environment')='production',false) OR NOT listed THEN
    reason:='payment_not_configured';
    answer:=jsonb_build_object('code',reason,'provider_id',her_holder)||CASE WHEN her_account.state='active' AND her_account.problem IS NULL AND NOT listed
     THEN jsonb_build_object('account',jsonb_build_object('merchant_id',her_account.merchant_id,'mode',her_account.mode,
      'credential_version',her_account.credential_version)) ELSE '{}'::jsonb END;
   END IF;
  ELSIF her_route='direct' THEN
   visitor_phone:=nullif(p_input->>'phone','');
   IF visitor_phone IS NULL THEN reason:='invalid_details'; END IF;
   -- Her note (S5), copied unchanged into the booking's terms at step 13 (C23).
   her_note:=(SELECT entry.item#>'{payment,direct_note}' FROM jsonb_array_elements(spec->'providers') entry(item) WHERE entry.item->>'id'=provider);
   phone_check:=CASE WHEN promised->'phone_code'='false'::jsonb THEN 'turnstile' ELSE 'code' END;
  ELSE
   reason:='payment_not_configured';
   answer:=jsonb_build_object('code',reason,'provider_id',provider);
  END IF;
 END IF;
 -- 7. The site's options (S3, decision D4).
 IF reason IS NULL THEN
  whom:=p_input->>'booking_for';
  IF whom='other' AND spec#>'{site,booking_for_someone_else}' IS DISTINCT FROM 'true'::jsonb THEN reason:='option_unavailable';
  ELSIF (whom='other' AND p_input->'declaration' IS DISTINCT FROM 'true'::jsonb) OR (whom='self' AND p_input ? 'declaration') THEN
   reason:='invalid_details';
  ELSIF spec#>'{site,birth_details}' IS DISTINCT FROM 'true'::jsonb AND EXISTS(SELECT 1 FROM unnest(ARRAY['birth_date','birth_time','birth_place']) field
   WHERE coalesce(length(p_input->>field),0)>0) THEN reason:='option_unavailable';
  -- 078 (B4): the booker's name and relation only for someone else; the age only while the website asks it. Under
  -- `ages.adult_from` the booking is for someone else, by a named booker who agrees as the parent or guardian.
  ELSIF (p_input ? 'booker_name' AND (whom<>'other' OR jsonb_typeof(p_input->'booker_name') IS DISTINCT FROM 'string'
    OR coalesce(length(btrim(p_input->>'booker_name')),0) NOT BETWEEN 2 AND 100
    OR p_input->>'booker_name' ~ '[\u0001-\u001F\u007F-\u009F]'))
   OR (p_input ? 'relation' AND (whom<>'other' OR jsonb_typeof(p_input->'relation') IS DISTINCT FROM 'string'
    OR p_input->>'relation' NOT IN ('parent','child','spouse','sibling','other_family','friend','ward')))
   OR (p_input ? 'guardian' AND p_input->'guardian' IS DISTINCT FROM 'true'::jsonb) THEN reason:='invalid_details';
  ELSIF (p_input ? 'age_years' OR p_input ? 'guardian') AND spec#>'{ages,asked}' IS DISTINCT FROM 'true'::jsonb THEN
   reason:='option_unavailable';
  ELSIF spec#>'{ages,asked}'='true'::jsonb AND NOT appointment_system.bounded_integer(p_input->'age_years',0,120) THEN
   reason:='invalid_details';
   answer:=jsonb_build_object('code',reason,'fields',jsonb_build_array('age_years'));
  ELSE
   minor:=spec#>'{ages,asked}'='true'::jsonb AND (p_input->>'age_years')::integer<(spec#>>'{ages,adult_from}')::integer;
   IF minor AND (whom<>'other' OR p_input->'guardian' IS DISTINCT FROM 'true'::jsonb OR NOT p_input ? 'booker_name') THEN
    reason:='guardian_required';
   ELSIF p_input ? 'guardian' AND whom<>'other' THEN reason:='invalid_details';
   END IF;
  END IF;
 END IF;
 -- 8. The terms. The guard comes before any cast, so a bad value never raises past the admission.
 IF reason IS NULL THEN
  IF NOT appointment_system.bounded_integer(coalesce(p_input->'questions','1'::jsonb),1,10) THEN reason:='invalid_details';
  ELSE
   quantity:=coalesce((p_input->>'questions')::integer,1);
   -- 090: the chosen way's own fee stands in the pricing itself, so the order, the receipt and every amount check use it.
   terms:=appointment_system.booking_terms_v3(spec,appointment_system.service_for_way(service,chosen),quantity,promised)
    ||appointment_system.service_meeting_terms(spec,service,chosen);
   IF terms IS NULL THEN reason:='invalid_details'; END IF;
  END IF;
 END IF;
 -- 9. The time, from her own hours.
 IF reason IS NULL THEN
  IF coalesce(p_input->>'starts_at','') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' THEN reason:='invalid_time';
  ELSE
   BEGIN
    starts:=(p_input->>'starts_at')::timestamptz;
    local_day:=(starts AT TIME ZONE(spec->>'timezone'))::date;
   -- An unknown zone name (22023) is a bad time too, so it is refused, never raised past the admission.
   EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_time_zone_displacement_value
    OR invalid_parameter_value THEN reason:='invalid_time'; END;
  END IF;
 END IF;
 IF reason IS NULL THEN
  SELECT * INTO offer FROM appointment_system.resource_schedule_starts(spec,provider,(service->>'duration_minutes')::integer,local_day,instant)
  WHERE starts_at=starts;
  IF NOT FOUND OR NOT isfinite(starts) THEN reason:='time_unavailable'; END IF;
 END IF;
 -- 10a (090). The compulsory email is looked at before the other details, so a missing one is always named, also where the
 -- website verifies the email too and the details' own check would refuse it without a name.
 IF reason IS NULL AND spec->'email_required'='true'::jsonb AND p_input->>'email' IS NULL THEN
  reason:='invalid_details';
  answer:=jsonb_build_object('code',reason,'fields',jsonb_build_array('email'));
 END IF;
 -- 10. The visitor's details, against what this service requires now (052: the second person too).
 IF reason IS NULL THEN
  reason:=appointment_system.checkout_details_reason(spec,p_input,terms->'required_preparation',instant);
  preparation:=appointment_system.checkout_preparation(spec,terms->'required_preparation',p_input);
 END IF;
 -- 10b (090). How this way reaches the customer (contact_channel_answer): the channel is frozen in the booking, the rule
 -- it was judged by in its promise.
 IF reason IS NULL THEN
  contact:=appointment_system.contact_channel_answer(spec->'contact_rule',chosen,nullif(p_input->>'phone',''),p_input->>'contact_channel');
  reason:=contact->>'code';
 END IF;
 -- 11. Email verification, as 038 (only while the website's settings switch it on).
 IF reason IS NULL AND spec#>'{booking_verification,email}'='true'::jsonb THEN
  SELECT * INTO grant_row FROM appointment_system.booking_verification_grants
  WHERE digest=p_input->>'verification_grant' AND context_id=p_context AND email=p_input->>'email'
   AND purpose='booking' AND policy_digest=appointment_system.verification_policy(spec)
   AND expires_at>instant AND consumed_request IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN reason:='verification_required'; END IF;
 END IF;
 -- 11b. The visitor's phone for a direct booking (E3, C12, C13): the code grant bound to this context and
 -- this exact number, or with the owner's switch off Python's passing Turnstile check.
 IF reason IS NULL AND her_route='direct' THEN
  IF phone_check='code' THEN
   IF NOT EXISTS(SELECT 1 FROM appointment_system.phone_code_grants
    WHERE digest=p_input->>'phone_grant' AND context_id=p_context AND phone=visitor_phone
     AND purpose='direct_booking' AND expires_at>instant AND consumed_request IS NULL AND revoked_at IS NULL)
   THEN reason:='phone_code_required'; END IF;
  ELSIF p_input->'turnstile' IS DISTINCT FROM '"verified"'::jsonb THEN
   reason:=CASE WHEN p_input->'turnstile'='"unavailable"'::jsonb THEN 'turnstile_unavailable' ELSE 'turnstile_required' END;
  END IF;
 END IF;
 IF reason IS NOT NULL THEN
  UPDATE appointment_system.checkout_admissions SET outcome='rejected' WHERE request_id=p_request;
  RETURN coalesce(answer,jsonb_build_object('code',reason));
 END IF;
 -- 12. Capacity, as 038, on her own claims. 078 (A2): no lock on the visitor's number; nothing counts its bookings.
 PERFORM appointment_system.lock_capacity_window(offer.occupied_start,offer.occupied_end);
 instant:=clock_timestamp();
 -- Her own notice (session 3.1, D-100): the same effective value the offer above was found with.
 -- 090: and the notice of this start's own hour (start_notice).
 IF offer.starts_at<instant+make_interval(mins=>appointment_system.start_notice(appointment_system.provider_timing(spec,provider),
  offer.starts_at AT TIME ZONE(spec->>'timezone'))) THEN
  UPDATE appointment_system.checkout_admissions SET outcome='rejected' WHERE request_id=p_request;
  RETURN jsonb_build_object('code','time_unavailable');
 END IF;
 IF spec#>'{booking_verification,email}'='true'::jsonb THEN
  SELECT * INTO grant_row FROM appointment_system.booking_verification_grants
   WHERE digest=p_input->>'verification_grant' AND context_id=p_context AND email=p_input->>'email'
    AND purpose='booking' AND policy_digest=appointment_system.verification_policy(spec)
    AND expires_at>instant AND consumed_request IS NULL AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
   UPDATE appointment_system.checkout_admissions SET outcome='rejected' WHERE request_id=p_request;
   RETURN jsonb_build_object('code','verification_required');
  END IF;
 END IF;
 -- The code grant, locked (054): the code requests of this context wait on the context row checkout holds.
 IF her_route='direct' AND phone_check='code' THEN
  SELECT * INTO phone_row FROM appointment_system.phone_code_grants
   WHERE digest=p_input->>'phone_grant' AND context_id=p_context AND phone=visitor_phone
    AND purpose='direct_booking' AND expires_at>instant AND consumed_request IS NULL AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
   UPDATE appointment_system.checkout_admissions SET outcome='rejected' WHERE request_id=p_request;
   RETURN jsonb_build_object('code','phone_code_required');
  END IF;
 END IF;
 PERFORM appointment_system.expire_relevant(offer.occupied_start,offer.occupied_end);
 IF ctx.active_checkout_id IS NOT NULL THEN
  -- Clear only this context's pointer after proving the old order is resolved.
  IF EXISTS(SELECT 1 FROM appointment_system.payment_orders WHERE booking_id=ctx.active_checkout_id AND resolved_at IS NOT NULL)
  THEN UPDATE appointment_system.checkout_contexts SET active_checkout_id=NULL WHERE id=p_context;
  ELSE
   UPDATE appointment_system.checkout_admissions SET outcome='rejected' WHERE request_id=p_request;
   RETURN jsonb_build_object('code','checkout_in_progress');
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE released_at IS NULL AND resource_id=provider
  AND tstzrange(starts_at,ends_at,'[)')&&tstzrange(offer.occupied_start,offer.occupied_end,'[)'))
 THEN
  UPDATE appointment_system.checkout_admissions SET outcome='rejected' WHERE request_id=p_request;
  RETURN jsonb_build_object('code','time_unavailable');
 END IF;
 -- 13. The booking and its claim. Online: held for 10 minutes, its order on her own merchant, mode
 -- and version (the row locked at step 4). Direct (C20): confirmed at once, no hold, no order, the
 -- context's checkout pointer left null, her note frozen in its terms (an online booking's terms gain
 -- no key), and the jobs a paid booking gets when its payment is accepted (036:490-496) queued at
 -- once: both acknowledgements (the visitor's only with an email), her Meet, both Sheets rows.
 -- Every booking gets its 8-digit number (052, drawn last: it locks its candidate) and the page's language.
 -- 078 (B4): the booker's name, the relation, the age, and for a child the instant the guardian agreed.
 identifier:=gen_random_uuid();
 number:=appointment_system.new_booking_number();
 BEGIN
  INSERT INTO appointment_system.bookings(id,request_id,context_id,state,service_id,policy_version,service_snapshot,
   amount_paise,currency,starts_at,ends_at,practice_timezone,full_name,email,phone,preparation,
   hold_expires_at,receipt_expires_at,created_at,original_starts_at,activation_epoch,receipt_format,receipt_key_id,
   resource_id,payment_method,booking_for,booking_number,language,booker_name,relation,age_years,guardian_at,
   contact_channel)
  VALUES(identifier,p_request,p_context,CASE WHEN her_route='direct' THEN 'confirmed' ELSE 'held' END,service->>'id',settings.policy_version,
   CASE WHEN her_route='direct' THEN terms||jsonb_build_object('direct_note',her_note) ELSE terms END,
   (terms->>'amount_paise')::bigint,'INR',offer.starts_at,offer.ends_at,spec->>'timezone',
   p_input->>'full_name',p_input->>'email',nullif(p_input->>'phone',''),preparation,
   CASE WHEN her_route='online' THEN least(offer.starts_at,instant+interval '10 minutes') END,offer.ends_at+interval '24 hours',instant,
   offer.starts_at,ctx.activation_epoch,'v1',p_input#>>'{_receipt,key_id}',provider,her_route,whom,number,
   appointment_system.booking_language(spec,p_input),btrim(p_input->>'booker_name'),p_input->>'relation',
   (p_input->>'age_years')::integer,CASE WHEN minor THEN instant END,contact->>'channel');
  -- The occupied range carries the website's gap before and her own gap after (session 3.1): a
  -- later change of her gap leaves this booking's claim as it was booked.
  INSERT INTO appointment_system.slot_claims(id,booking_id,starts_at,ends_at,resource_id)
  VALUES(gen_random_uuid(),identifier,offer.occupied_start,offer.occupied_end,provider);
  IF her_route='online' THEN
   INSERT INTO appointment_system.payment_orders(booking_id,merchant_id,mode,credential_version)
   VALUES(identifier,her_account.merchant_id,her_account.mode,her_account.credential_version);
  ELSE
   INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision)
   SELECT gen_random_uuid(),identifier,kind,role,1
   FROM (VALUES ('booking_ack','customer'),('booking_ack','client'),('booking_calendar','calendar'),
                ('sheet_booking','client_sheet'),('sheet_booking','agency_sheet')) jobs(kind,role)
   WHERE (kind<>'booking_calendar' OR terms->>'meeting'='google_meet')
    AND (role<>'customer' OR p_input->>'email' IS NOT NULL)
   ON CONFLICT(kind,booking_id,recipient_role,booking_revision,event_key) DO NOTHING;
  END IF;
  IF grant_row.digest IS NOT NULL THEN
   UPDATE appointment_system.booking_verification_grants SET consumed_request=p_request
   WHERE digest=grant_row.digest AND consumed_request IS NULL AND expires_at>clock_timestamp() AND revoked_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='verification changed'; END IF;
  END IF;
  -- The code grant is used once, by this booking, in its own transaction (as the email grant above).
  IF phone_row.digest IS NOT NULL THEN
   UPDATE appointment_system.phone_code_grants SET consumed_request=p_request,consumed_at=clock_timestamp()
   WHERE digest=phone_row.digest AND consumed_request IS NULL AND expires_at>clock_timestamp() AND revoked_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='verification changed'; END IF;
  END IF;
  IF her_route='online' THEN UPDATE appointment_system.checkout_contexts SET active_checkout_id=identifier WHERE id=p_context; END IF;
  UPDATE appointment_system.checkout_admissions SET outcome='committed' WHERE request_id=p_request;
 EXCEPTION WHEN exclusion_violation THEN
  UPDATE appointment_system.checkout_admissions SET outcome='rejected' WHERE request_id=p_request;
  RETURN jsonb_build_object('code','time_unavailable');
 END;
 RETURN jsonb_build_object('code','reserved','booking_id',identifier);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_reserve_checkout_v3(uuid,uuid,text,text,jsonb,jsonb) FROM PUBLIC;

-- 14. company_save_settings_body, re-made from its running definition (072). Change, marked "090": a save that newly offers
-- a way to talk (a chat, a call the contact rule now lets reach the customer on WhatsApp, a visit, ...) for which the
-- website's current message pack has no line is refused, so nobody pays for a way whose messages could never leave. A
-- website whose pack already lacked a line may save everything else; one without a pack is still being set up.
--
-- The pack and the settings cannot pass each other: configure_message_pack (085) holds intake_settings FOR SHARE to its
-- end and judges its pack against the saved settings, this function holds it FOR UPDATE and judges the settings against
-- the newest pack. A new pack is a new row, so it is that lock, not the one on the pack's own row, that keeps it out. The
-- pack is locked last, after intake_settings; the pack's save locks no older pack, so the two never wait for each other in
-- a circle.
CREATE OR REPLACE FUNCTION appointment_system.company_save_settings_body(p_principal text, p_session text, p_csrf text, p_operation uuid, p_expected bigint, p_spec jsonb, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE actor text;old appointment_system.company_configuration_actions%ROWTYPE;config appointment_system.intake_settings%ROWTYPE;
 prior jsonb;digest text;result jsonb;clean_reason text;known text[];listed text[];archived text[];ended text;words jsonb;
BEGIN
 -- 066: the company session (no principal) or the operator (no session, no CSRF value); nothing else.
 IF p_principal IS NOT NULL AND (p_principal<>'operator' OR p_session IS NOT NULL OR p_csrf IS NOT NULL) THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid business settings'; END IF;
 IF p_spec->'version' IS DISTINCT FROM '3'::jsonb THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='settings version not supported here'; END IF;
 IF octet_length(p_spec::text)>131072 THEN RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='settings too large'; END IF;
 IF NOT appointment_system.has_shown_provider(p_spec) AND appointment_system.settings_providers_valid(p_spec) THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='no provider active and shown'; END IF;
 clean_reason:=appointment_system.settings_reason(p_reason);
 -- 066: the CSRF value is required of the company session only.
 IF (p_principal IS NULL AND p_csrf IS NULL) OR p_operation IS NULL OR p_expected IS NULL OR p_expected<1 OR p_expected>=9223372036854775807
  OR NOT appointment_system.settings_reason_valid(clean_reason)
  OR appointment_system.validate_business(p_spec) IS DISTINCT FROM true THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid business settings'; END IF;
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 -- 066: the private calendar map names listed providers, never `default` (resource_calendar_map_valid, 065).
 IF NOT appointment_system.resource_calendar_map_valid((SELECT specification FROM appointment_system.installation WHERE singleton),p_spec) THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='calendar resources must remain declared';END IF;
 -- 066: the operator, or the company session's identity (never named like the operator).
 IF p_principal IS NULL THEN
  actor:=appointment_system.control_authorize(p_session,'service_controller',p_csrf,false);
  IF actor='operator' THEN RAISE EXCEPTION USING ERRCODE='P0401',MESSAGE='company session required'; END IF;
 ELSE actor:=p_principal; END IF;
 SELECT * INTO config FROM appointment_system.intake_settings WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM appointment_system.company_configuration_actions WHERE operation_id=p_operation;
 IF FOUND THEN
  IF old.actor IS DISTINCT FROM actor OR old.expected_revision IS DISTINCT FROM p_expected
   OR old.specification IS DISTINCT FROM p_spec OR old.reason IS DISTINCT FROM clean_reason THEN
   RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='configuration operation changed'; END IF;
  RETURN old.result;
 END IF;
 -- 066: the second authorization is the company session's only.
 IF p_principal IS NULL THEN
  PERFORM appointment_system.control_authorize(p_session,'service_controller',p_csrf,true);
 END IF;
 IF config.configuration_revision<>p_expected THEN
  RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='settings changed'; END IF;
 SELECT specification INTO prior FROM appointment_system.booking_policies WHERE version=config.policy_version;
 PERFORM appointment_system.refuse_settings_removals(prior,p_spec);
 known:=appointment_system.settings_ids(prior,'providers');
 listed:=appointment_system.settings_ids(p_spec,'providers');
 IF prior->'version'='3'::jsonb THEN
  PERFORM appointment_system.refuse_provider_moves(prior,p_spec);
  PERFORM appointment_system.refuse_booked_service_moves(prior,p_spec);
  PERFORM appointment_system.refuse_new_incompleteness(prior,p_spec);
  -- 090: a way to talk is offered only once the website's messages can name it. What was missing before may stay so.
  SELECT p.pack INTO words FROM appointment_system.message_packs p ORDER BY p.revision DESC LIMIT 1 FOR SHARE;
  IF words IS NOT NULL AND NOT appointment_system.message_pack_missing_words(words,p_spec)
   <@ appointment_system.message_pack_missing_words(words,prior) THEN
   RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='message pack has no words for this way'; END IF;
 ELSE
  -- 072 (plan section 8.1): the one-way save over a saved version 1 or 2 document is the operator's alone (the move's
  -- step 6); the company session on an unconverted database is refused.
  IF p_principal IS DISTINCT FROM 'operator' THEN
   RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='settings version not supported here'; END IF;
  -- The first format 3 document is set-up: her row cannot exist yet, so a provider may start
  -- active (S5) and only U6 applies (S7); after it, no save may make her incomplete.
  IF EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE released_at IS NULL AND ends_at>clock_timestamp()
   AND NOT resource_id=ANY(listed)) THEN
   RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='provider with active claims cannot be removed'; END IF;
 END IF;
 IF clean_reason IS NULL AND appointment_system.settings_reason_required(prior,p_spec) THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='reason required'; END IF;
 digest:=appointment_system.settings_digest(p_spec);
 INSERT INTO appointment_system.booking_policies(version,specification) VALUES(digest,p_spec)
 ON CONFLICT(version) DO NOTHING;
 UPDATE appointment_system.intake_settings SET policy_version=digest,configuration_revision=configuration_revision+1 WHERE singleton;
 INSERT INTO appointment_system.provider_profiles(provider_id,updated_by)
 SELECT id,actor FROM unnest(listed) id WHERE NOT id=ANY(known);
 SELECT coalesce(array_agg(after->>'id'),ARRAY[]::text[]) INTO archived
 FROM jsonb_array_elements(prior->'providers') before JOIN jsonb_array_elements(p_spec->'providers') after ON before->>'id'=after->>'id'
 WHERE before->>'status'<>'archived' AND after->>'status'='archived';
 -- 064: her own sign-in is gone with 058's accounts; her sessions still end with her archiving, server-side, so
 -- un-archiving her revives nothing (the first statement of 058's ending of her access, the only one left).
 UPDATE appointment_system.provider_sessions SET revoked_at=clock_timestamp(),revoked_reason='archived'
 WHERE provider_id=ANY(archived) AND revoked_at IS NULL;
 result:=jsonb_build_object('saved',true,'revision',(config.configuration_revision+1)::text,'quote_version',digest,
  'upcoming_bookings',appointment_system.upcoming_bookings_of(archived));
 INSERT INTO appointment_system.company_configuration_actions(operation_id,actor,expected_revision,
  configuration_revision,settings_digest,specification,reason,result,previous_settings_digest)
 VALUES(p_operation,actor,p_expected,config.configuration_revision+1,digest,p_spec,clean_reason,result,config.policy_version);
 -- 069's hook (build map 10 section 7.1): the read stays within its limit, or nothing is saved.
 PERFORM appointment_system.public_read_size_guard();
 -- S16, last: public_read_state after intake_settings and her rows (migration 042).
 PERFORM appointment_system.refresh_public_read();
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.company_save_settings_body(text,text,text,uuid,bigint,jsonb,text) FROM PUBLIC;
