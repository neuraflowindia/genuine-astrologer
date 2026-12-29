-- 2.0.0-rc.7: the person who takes the bookings sends the refunds; a contact message reaches them, whole.
-- A. `owner_refunds`, an optional setting (true or false; left out is false), the team's alone. While it is true a room key of the
--    role client_owner that holds `payments.see` works the refunds: it sees the refunds to make and the payment cases, closes
--    them (`payments.done`), reads what a cancellation means, and, with `bookings.change`, cancels before the start. Off, or on
--    a website that never had it: everything as before. One rule decides it (section 2), read when the room's request opens
--    (`plug_open`) and again by each function below (`staff_scope`). The three that close a payment case are as before: they
--    are reached only through a request that was opened.
-- B. The notice of a contact message goes where the booking notices go, where the website has one such address; and its email,
--    like the thank-you, may hold the whole message, so the sealed copy of an email may be longer.
-- C. The email about a cancellation tells the person booked, too, that the customer is owed everything, where the words ask.
-- Every function below is re-made from its running definition, named beside it, with only the changes marked "094"; its owner,
-- its grants and its callers stay (CREATE OR REPLACE keeps them). No table is made; one check of `enquiry_delivery_jobs` is wider.

SET LOCAL ROLE appointment_system_owner;

-- 1. validate_business_v3, re-made from its running definition (090). Change, marked "094": the optional member `owner_refunds`.
-- `plug_settings_sections` (090) already gives a member it does not name to `website.save`, the master's alone; and what a
-- client's key reads and sends (`plug_settings_projection`, `plug_settings_merge`, 090) never names it, so it stays as saved.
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
   -'contact_rule'-'email_required'-'notice_bands'-'self_cancel'-'owner_refunds',ARRAY['version','timezone','languages','provider_word','offer_word',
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
  -- 094: whether the client's own room key works the refunds.
  OR (p_spec ? 'owner_refunds' AND jsonb_typeof(p_spec->'owner_refunds') IS DISTINCT FROM 'boolean')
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

-- 2. plug_refunds(role, features): whether a room key works the refunds. The one place that says so.
CREATE FUNCTION appointment_system.plug_refunds(p_role text,p_features text[]) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT coalesce(p_role='client_owner' AND 'payments.see'=ANY(p_features)
  AND appointment_system.current_business()->'owner_refunds'='true'::jsonb,false)
$function$;
REVOKE ALL ON FUNCTION appointment_system.plug_refunds(text,text[]) FROM PUBLIC;

-- 3. staff_scope, re-made from its running definition (060). Change, marked "094": the scope of a key that works the refunds says
-- so (`refunds`: true); every other scope is exactly what it was.
CREATE OR REPLACE FUNCTION appointment_system.staff_scope(p_session text,p_client text,p_origin text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,appointment_system,pg_temp AS $$
DECLARE checked jsonb; principal text;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 IF p_client='provider' AND p_origin=(appointment_system.installation_value('origin')||'/studio') THEN
  IF appointment_system.current_business()->'version' IS DISTINCT FROM '3'::jsonb
   OR NOT EXISTS(SELECT 1 FROM appointment_system.caller_logins WHERE login_role=session_user AND purpose='provider' AND enabled) THEN
   RETURN NULL; END IF;
  checked:=appointment_system.provider_session_check(p_session,true);
  IF checked IS NULL OR coalesce(checked->>'provider_id','')='' THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('kind','provider','actor','provider:'||(checked->>'provider_id'),'provider_id',checked->>'provider_id',
   'fresh',coalesce(checked->'fresh','false'::jsonb));
 END IF;
 IF EXISTS(SELECT 1 FROM appointment_system.caller_logins WHERE login_role=session_user AND purpose='provider')
  OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles g ON g.oid=m.roleid JOIN pg_roles l ON l.oid=m.member
   WHERE l.rolname=session_user AND g.rolname='appointment_system_provider_access') THEN RETURN NULL; END IF;
 principal:=appointment_system.studio_calendar_actor(p_session,p_client,p_origin);
 IF principal IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('kind',CASE WHEN principal LIKE 'company:%' THEN 'owner' ELSE 'staff' END,'actor',principal,'provider_id',NULL)
  -- 094: only when it is so; the session is the lease's own.
  ||CASE WHEN EXISTS(SELECT 1 FROM appointment_system.plug_leases l WHERE l.session_digest=p_session AND l.ended_at IS NULL
    AND appointment_system.plug_refunds(l.role,l.features)) THEN '{"refunds":true}'::jsonb ELSE '{}'::jsonb END;
END $$;
REVOKE ALL ON FUNCTION appointment_system.staff_scope(text,text,text) FROM PUBLIC;

-- 4. refund_scope(scope): the master, or a client's key that works the refunds.
CREATE FUNCTION appointment_system.refund_scope(p_scope jsonb) RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT coalesce(appointment_system.plug_master_scope(p_scope) OR p_scope->'refunds'='true'::jsonb,false)
$function$;
REVOKE ALL ON FUNCTION appointment_system.refund_scope(jsonb) FROM PUBLIC;

-- 5. The room's catalogue: `payments.done` is also a client owner's, with `payments.see` (`plug_catalogue.CATALOGUE`).
UPDATE appointment_system.plug_actions SET roles=ARRAY['master','client_owner'],features=ARRAY['payments.see'] WHERE name='payments.done';

-- 6. plug_open, re-made from its running definition (070). Changes, marked "094": `payments.done` from a client's key is
-- `not_allowed` where the key does not work the refunds; where it does, the answer says so (`refunds`: true), for the
-- website's own filters (`plug_filters`).
CREATE OR REPLACE FUNCTION appointment_system.plug_open(p_jti_digest text, p_sub uuid, p_role text, p_provider text, p_grants text[], p_sid text, p_sst timestamp with time zone, p_sxp timestamp with time zone, p_auth_time timestamp with time zone, p_amr text[], p_action text, p_operation uuid, p_claim uuid, p_reference uuid, p_case uuid, p_resource text, p_session_digest text, p_csrf_hash text, p_document jsonb, p_profile_provider text, p_kids text[], p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE v_now timestamptz:=clock_timestamp();v_rule appointment_system.plug_actions%ROWTYPE;
 v_state appointment_system.plug_state%ROWTYPE;v_lease appointment_system.plug_leases%ROWTYPE;v_found boolean;
 v_record boolean;v_effective text[];v_format integer;v_changes jsonb;v_old jsonb;v_scope text;v_identity text;
 v_wait integer;v_ends timestamptz;v_fresh timestamptz;v_rows integer;v_generation uuid;v_document jsonb;
 v_revision bigint;v_people text[];v_refunds boolean;
BEGIN
 PERFORM appointment_system.require_registered_caller(ARRAY['company']);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 SELECT * INTO v_rule FROM appointment_system.plug_actions WHERE name=p_action;
 IF NOT FOUND OR p_action='plug.sign_out' OR p_jti_digest IS NULL OR p_jti_digest!~'^[a-f0-9]{64}$' OR p_sub IS NULL
  OR p_role IS NULL OR p_role NOT IN ('master','client_owner','client_staff')
  OR (p_role='client_staff') IS DISTINCT FROM (p_provider IS NOT NULL) OR coalesce(p_provider,'a')!~'^[a-z0-9][a-z0-9-]{0,79}$'
  OR p_sid IS NULL OR p_sid!~'^[a-f0-9]{64}$' OR p_sst IS NULL OR p_sxp IS NULL OR p_sxp<=p_sst
  OR p_sxp>p_sst+interval '8 hours'
  OR (v_rule.scope<>'none' AND (coalesce(p_session_digest,'')!~'^[a-f0-9]{64}$' OR coalesce(p_csrf_hash,'')!~'^[a-f0-9]{64}$'))
  OR p_operation='00000000-0000-0000-0000-000000000000'::uuid OR (p_amr IS NOT NULL AND cardinality(p_amr)>5)
  OR (p_action IN ('fees.save','website.save','hours.save')) IS DISTINCT FROM (p_document IS NOT NULL)
  OR (p_profile_provider IS NOT NULL AND p_action NOT IN ('website.save','hours.save'))
  OR (p_action='hours.save' AND p_profile_provider IS NULL) THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid plug request'; END IF;
 PERFORM appointment_system.plug_note_kids(p_kids);
 IF v_rule.scope<>'none' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('plug-lease:'||p_sid||':'||p_sub::text||':'||p_role||':'||coalesce(p_provider,''),0));
 END IF;
 SELECT * INTO v_state FROM appointment_system.plug_state WHERE singleton;
 INSERT INTO appointment_system.plug_requests(jti_digest,received_at,sub,role,provider_id,action,kind,operation_id,
  booking_id,sid,auth_time,amr)
 VALUES(p_jti_digest,v_now,p_sub,p_role,p_provider,p_action,v_rule.kind,p_operation,
  coalesce((SELECT booking_id FROM appointment_system.slot_claims WHERE id=p_claim),
   (SELECT id FROM appointment_system.bookings WHERE request_id=p_reference),
   (SELECT booking_id FROM appointment_system.payment_cases WHERE id=p_case)),
  p_sid,p_auth_time,p_amr)
 ON CONFLICT(jti_digest) DO NOTHING;
 v_record:=FOUND;
 IF v_state.shut IS DISTINCT FROM false THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,v_record,'plug_shut',NULL); END IF;
 IF EXISTS(SELECT 1 FROM appointment_system.plug_sign_outs WHERE sid=p_sid) OR p_sst<=v_state.restored_at
  OR p_sst<=v_state.sessions_after THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,v_record,'sign_in_required',NULL); END IF;
 IF NOT v_record THEN RETURN jsonb_build_object('code','plug_refused'); END IF;
 IF p_sst>v_now+interval '5 seconds' THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'plug_refused',NULL); END IF;
 v_wait:=appointment_system.plug_limits(v_rule.kind,p_sub,p_role,v_state,v_now);
 IF v_wait IS NOT NULL THEN RETURN appointment_system.plug_wait(p_jti_digest,v_wait,v_now); END IF;
 v_document:=appointment_system.current_business();
 v_format:=CASE WHEN jsonb_typeof(v_document->'version')='number' THEN (v_document->>'version')::integer ELSE 1 END;
 -- 070 (review S3): a person not yet live (`draft`) is refused every write of the catalogue (signing out stays), as an
 -- archived one is refused everything.
 IF p_role='client_staff' AND v_format=3
  AND (coalesce(appointment_system.provider_document_item(p_provider)->>'status','archived')='archived'
   OR (v_rule.kind='write' AND v_rule.scope<>'none'
    AND appointment_system.provider_document_item(p_provider)->>'status' IS DISTINCT FROM 'active')) THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'not_allowed',NULL); END IF;
 IF p_role='master' AND p_grants IS NOT NULL THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'plug_refused',NULL); END IF;
 IF p_role<>'master' THEN
  v_effective:=appointment_system.plug_effective(p_grants);
  IF v_effective IS NULL THEN RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'plug_refused',NULL); END IF;
 END IF;
 v_refunds:=appointment_system.plug_refunds(p_role,v_effective);
 IF NOT p_role=ANY(v_rule.roles)
  OR (p_role<>'master' AND cardinality(v_rule.features)>0 AND NOT v_effective&&v_rule.features)
  OR (p_role<>'master' AND p_resource IN ('agency_sheet','agency'))
  OR (p_role='client_staff' AND p_action='bookings.close_time' AND p_resource IS DISTINCT FROM p_provider)
  -- 094: closing a refund or a payment case, for a client, only where the website lets its owner work the refunds.
  OR (p_role<>'master' AND p_action='payments.done' AND NOT v_refunds) THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'not_allowed',NULL); END IF;
 -- Room map section 9.6 rule 4 (CR-S8; lane B's request B1): site.retry's item key, which Python passes as the resource,
 -- decides its feature: `delivery:` and `message:` need bookings.change, `enquiry-delivery:` inquiries.answer (owner
 -- scope only), `record:` and `payment:` the master; any other item is refused.
 IF p_action='site.retry' AND (coalesce(p_resource,'')!~('^(delivery|message|enquiry-delivery|payment):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   ||'|^record:(client|agency):(booking|enquiry):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[1-9][0-9]{0,18}$')
  OR (p_role<>'master' AND (p_resource~'^(record|payment):'
   OR (p_resource~'^(delivery|message):' AND NOT v_effective&&ARRAY['bookings.change'])
   OR (p_resource~'^enquiry-delivery:' AND (p_role<>'client_owner' OR NOT v_effective&&ARRAY['inquiries.answer']))))) THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'not_allowed',NULL); END IF;
 -- Room map section 9.6 rule 3 (CR-M11, RD-61): a client owner's connection link only while the website has exactly one
 -- person who is not archived, only for that person's calendar, and only while it needs approving again (computed
 -- exactly as 063's plug_providers computes `reconnect_required`).
 IF p_action='connections.link' AND p_role='client_owner' AND v_format=3 THEN
  v_people:=ARRAY(SELECT p->>'id' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_document->'providers')='array'
   THEN v_document->'providers' ELSE '[]'::jsonb END) p WHERE coalesce(p->>'status','archived')<>'archived');
  IF cardinality(v_people)<>1 OR p_resource IS DISTINCT FROM appointment_system.provider_calendar_resource(v_people[1])
   OR NOT EXISTS(SELECT 1 FROM appointment_system.google_resources r
    JOIN appointment_system.google_resource_grants g ON g.id=r.grant_id WHERE r.resource=p_resource
    AND (g.last_error_code='google_reconnect_required' OR g.revoked_at IS NOT NULL OR g.grant_expires_at<=v_now)) THEN
   RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'not_allowed',NULL); END IF;
 END IF;
 -- 070 (build map section 7.4): a team member's key saves its own person's hours only; corrects a contact only on a
 -- booking of its own provider (review S2: any other reference, or none, is refused as a missing one); and asks a link
 -- only without a booking, for its own calendar, while that calendar's connection needs approving again.
 IF p_role='client_staff' AND ((p_action='hours.save' AND p_profile_provider IS DISTINCT FROM p_provider)
  OR (p_action='bookings.correct_contact' AND NOT EXISTS(SELECT 1 FROM appointment_system.bookings
   WHERE request_id=p_reference AND resource_id=p_provider))
  OR (p_action='connections.link' AND (p_reference IS NOT NULL
   OR p_resource IS DISTINCT FROM appointment_system.provider_calendar_resource(p_provider)
   OR NOT EXISTS(SELECT 1 FROM appointment_system.google_resources r
    JOIN appointment_system.google_resource_grants g ON g.id=r.grant_id WHERE r.resource=p_resource
    AND (g.last_error_code='google_reconnect_required' OR g.revoked_at IS NOT NULL OR g.grant_expires_at<=v_now))))) THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'not_allowed',NULL); END IF;
 -- Each save changes only its own members (room map section 9.6 rules 2 and 5): the settings part of fees.save and
 -- website.save, the profile part of hours.save and website.save.
 IF p_action IN ('fees.save','website.save') AND p_profile_provider IS NULL THEN
  SELECT configuration_revision INTO v_revision FROM appointment_system.intake_settings WHERE singleton;
  IF p_revision IS DISTINCT FROM v_revision THEN
   RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'company_state_changed',NULL); END IF;
  v_changes:=appointment_system.plug_settings_sections(v_document,
   appointment_system.plug_settings_merge(v_document,p_document,p_role='master'));
 ELSIF p_action IN ('hours.save','website.save') THEN
  SELECT jsonb_build_object('hours',hours,'contact_hours',contact_hours,'contact',contact,'answering_phone',answering_phone),
   revision INTO v_old,v_revision FROM appointment_system.provider_profiles WHERE provider_id=p_profile_provider;
  IF FOUND AND p_revision IS DISTINCT FROM v_revision THEN
   RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'company_state_changed',NULL); END IF;
  -- 070 (review M1): a `contact` or `answering_phone` the profile leaves out is kept as saved, so it is no change.
  v_changes:=appointment_system.plug_profile_sections(v_old,appointment_system.plug_profile_filled(v_old,p_document));
 END IF;
 IF v_changes IS NOT NULL AND NOT appointment_system.plug_changes_allowed(v_changes,p_action,v_effective) THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'not_allowed',NULL); END IF;
 IF NOT v_rule.old_format AND v_format<>3 THEN
  RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'settings_format_old',NULL); END IF;
 IF v_rule.scope='none' THEN
  RETURN jsonb_build_object('code','ok','lease_id',NULL,'scope',NULL,'format',v_format);
 END IF;

 -- The lease: used when alive; otherwise ended (if open) and made again for this room session.
 v_scope:=CASE WHEN p_role='client_staff' THEN 'provider' ELSE 'owner' END;
 v_identity:=CASE p_role WHEN 'master' THEN 'plug-team' WHEN 'client_owner' THEN 'plug-client' END;
 SELECT * INTO v_lease FROM appointment_system.plug_leases WHERE sid=p_sid AND sub=p_sub AND role=p_role
  AND provider_id IS NOT DISTINCT FROM p_provider AND ended_at IS NULL FOR UPDATE;
 v_found:=FOUND;
 IF v_found AND v_lease.session_digest<>p_session_digest THEN
  PERFORM appointment_system.plug_close_lease(v_lease.id,'ring_changed');v_found:=false;
 ELSIF v_found AND v_lease.ends_at<=v_now THEN
  PERFORM appointment_system.plug_close_lease(v_lease.id,CASE WHEN v_lease.ends_at=v_lease.sxp THEN 'session_end' ELSE 'expired' END);
  v_found:=false;
 ELSIF v_found AND v_lease.last_used_at<=v_now-interval '30 minutes' THEN
  PERFORM appointment_system.plug_close_lease(v_lease.id,'idle');v_found:=false;
 END IF;
 IF v_found THEN
  IF p_sxp<>v_lease.sxp OR p_sst<>v_lease.sst THEN
   RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'plug_refused',NULL); END IF;
  v_fresh:=least(v_now+interval '600 seconds',v_lease.ends_at);
  IF v_scope='owner' THEN
   WITH used AS (UPDATE appointment_system.plug_leases SET last_used_at=v_now,fresh_until=v_fresh,features=v_effective
    WHERE id=v_lease.id
    RETURNING session_digest)
   UPDATE appointment_system.control_company_sessions s SET last_used_at=v_now,fresh_until=v_fresh FROM used
   WHERE s.token_hash=used.session_digest AND s.revoked_at IS NULL;
  ELSE
   WITH used AS (UPDATE appointment_system.plug_leases SET last_used_at=v_now,fresh_until=v_fresh,features=v_effective
    WHERE id=v_lease.id
    RETURNING session_digest)
   UPDATE appointment_system.provider_sessions s SET last_used_at=v_now,fresh_until=v_fresh FROM used
   WHERE s.token_digest=used.session_digest AND s.revoked_at IS NULL;
  END IF;
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  IF v_rows=0 THEN
   -- Its session row was ended some other way: the lease ends with it and is made again below.
   PERFORM appointment_system.plug_close_lease(v_lease.id,'engine_refused');v_found:=false;
  END IF;
 END IF;
 IF NOT v_found THEN
  -- One `sst` per room session (CR-S1): a room session that had a lease here keeps its start.
  IF EXISTS(SELECT 1 FROM appointment_system.plug_leases WHERE sid=p_sid AND sst<>p_sst) THEN
   RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'plug_refused',NULL); END IF;
  v_ends:=least(p_sxp,p_sst+interval '8 hours');
  IF v_ends<=v_now THEN RETURN appointment_system.plug_open_refusal(p_jti_digest,true,'sign_in_required',NULL); END IF;
  v_fresh:=least(v_now+interval '600 seconds',v_ends);
  SELECT restore_generation INTO v_generation FROM appointment_system.control_product_state WHERE singleton;
  INSERT INTO appointment_system.plug_leases(sid,sub,role,provider_id,scope,identity,session_digest,sst,sxp,
   created_at,ends_at,last_used_at,fresh_until,features)
  VALUES(p_sid,p_sub,p_role,p_provider,v_scope,v_identity,p_session_digest,p_sst,p_sxp,v_now,v_ends,v_now,v_fresh,v_effective)
  RETURNING * INTO v_lease;
  IF v_scope='owner' THEN
   INSERT INTO appointment_system.control_company_sessions(token_hash,subject,csrf_hash,restore_generation,created_at,
    expires_at,fresh_until,credential_revision,last_used_at,device_label,source_digest)
   VALUES(p_session_digest,v_identity,p_csrf_hash,v_generation,p_sst,v_ends,v_fresh,1,v_now,'plug',
    encode(sha256(convert_to('plug-lease:'||v_lease.id::text,'UTF8')),'hex'))
   ON CONFLICT(token_hash) DO UPDATE SET subject=excluded.subject,csrf_hash=excluded.csrf_hash,
    restore_generation=excluded.restore_generation,created_at=excluded.created_at,expires_at=excluded.expires_at,
    fresh_until=excluded.fresh_until,credential_revision=1,last_used_at=excluded.last_used_at,revoked_at=NULL,
    ended_reason=NULL,device_label=excluded.device_label,source_digest=excluded.source_digest;
  ELSE
   INSERT INTO appointment_system.provider_sessions(token_digest,provider_id,csrf_hash,method,code_only,must_set_password,
    restore_generation,credential_revision,created_at,expires_at,fresh_until,last_used_at,device_label,source_digest)
   VALUES(p_session_digest,p_provider,p_csrf_hash,'plug',true,false,v_generation,1,p_sst,v_ends,v_fresh,v_now,'plug',
    encode(sha256(convert_to('plug-lease:'||v_lease.id::text,'UTF8')),'hex'))
   ON CONFLICT(token_digest) DO UPDATE SET provider_id=excluded.provider_id,csrf_hash=excluded.csrf_hash,method='plug',
    code_only=true,must_set_password=false,restore_generation=excluded.restore_generation,credential_revision=1,
    created_at=excluded.created_at,expires_at=excluded.expires_at,fresh_until=excluded.fresh_until,
    last_used_at=excluded.last_used_at,revoked_at=NULL,revoked_reason=NULL,device_label=excluded.device_label,
    source_digest=excluded.source_digest;
  END IF;
 END IF;
 UPDATE appointment_system.plug_requests SET lease_id=v_lease.id WHERE jti_digest=p_jti_digest;
 RETURN jsonb_build_object('code','ok','lease_id',v_lease.id,'scope',v_scope,'format',v_format)
  ||CASE WHEN v_refunds THEN '{"refunds":true}'::jsonb ELSE '{}'::jsonb END; -- 094
END $function$;
REVOKE ALL ON FUNCTION appointment_system.plug_open(text,uuid,text,text,text[],text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text[],text,uuid,uuid,uuid,uuid,text,text,text,jsonb,text,text[],bigint) FROM PUBLIC;

-- 7. plug_hello_facts, re-made from its running definition (063). Change, marked "094": whether `owner_refunds` is on, which
-- `plug.hello` names among its `features` only then.
CREATE OR REPLACE FUNCTION appointment_system.plug_hello_facts() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,appointment_system,pg_temp AS $$
DECLARE spec jsonb; format integer;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['company']);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 spec:=appointment_system.current_business();
 format:=CASE WHEN spec->'version' IN ('2'::jsonb,'3'::jsonb) THEN (spec->>'version')::integer ELSE 1 END;
 RETURN jsonb_build_object('format',format,'provider_word',CASE WHEN format=3 THEN spec->'provider_word' END,
  'booking_enabled',(SELECT enabled FROM appointment_system.control_product_state WHERE singleton),
  'owner_refunds',format=3 AND coalesce(spec->'owner_refunds'='true'::jsonb,false)); -- 094
END $$;
REVOKE ALL ON FUNCTION appointment_system.plug_hello_facts() FROM PUBLIC;

-- 8. studio_site_state, re-made from its running definition (081). Change, marked "094": the refunds to make and the payment cases
-- are also for a client's key that works the refunds.
CREATE OR REPLACE FUNCTION appointment_system.studio_site_state(p_session text, p_client text, p_origin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE scope jsonb;spec jsonb;zone text;today date;master boolean;owner boolean;instant timestamptz:=clock_timestamp();
 items jsonb:='[]'::jsonb;counts jsonb;single text;money jsonb;waiting integer:=0;result jsonb;granted text[];
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['company','provider']);
 PERFORM appointment_system.locked_settings_version();
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 IF scope IS NULL OR scope->>'kind' NOT IN ('owner','provider') THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 spec:=appointment_system.current_business();
 IF spec->'version' IS DISTINCT FROM '3'::jsonb THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='settings version not supported here'; END IF;
 master:=appointment_system.plug_master_scope(scope);
 owner:=scope->>'kind'='owner';
 IF NOT master THEN
  SELECT l.features INTO granted FROM appointment_system.plug_leases l WHERE l.session_digest=p_session AND l.ended_at IS NULL;
  granted:=coalesce(granted,ARRAY[]::text[]);
 END IF;
 zone:=spec->>'timezone';
 today:=(instant AT TIME ZONE zone)::date;
 SELECT jsonb_agg(jsonb_build_object('day',d.day,'bookings',(SELECT count(*) FROM appointment_system.bookings b
   WHERE b.state='confirmed' AND appointment_system.staff_sees(scope,b.resource_id)
    AND b.starts_at>=(d.day::timestamp AT TIME ZONE zone) AND b.starts_at<((d.day+1)::timestamp AT TIME ZONE zone)))
  ORDER BY d.day) INTO counts
 FROM (SELECT (today+n) AS day FROM generate_series(0,7) n) d;

 -- 094: and for a client's key that works the refunds.
 IF appointment_system.refund_scope(scope) THEN
  money:=appointment_system.plug_money_to_do();
  items:=items||coalesce((SELECT jsonb_agg(r||jsonb_build_object('kind','refund_to_make')) FROM jsonb_array_elements(money->'refunds') r),'[]'::jsonb)
   ||coalesce((SELECT jsonb_agg(c||jsonb_build_object('kind','payment_case','key','payment:'||(c->>'case_id')))
    FROM jsonb_array_elements(money->'cases') c),'[]'::jsonb);
 END IF;
 -- Google connections needing approval again: every one for the master; a client owner's one person's calendar
 -- (section 9.6 rule 3); a staff member's own calendar.
 IF owner AND NOT master THEN
  SELECT CASE WHEN count(*)=1 THEN min(p->>'id') END INTO single FROM jsonb_array_elements(CASE WHEN
   jsonb_typeof(spec->'providers')='array' THEN spec->'providers' ELSE '[]'::jsonb END) p
  WHERE coalesce(p->>'status','archived')<>'archived';
 END IF;
 IF master OR 'bookings.change'=ANY(granted) THEN
 items:=items||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','google','resource',r.resource,'provider_id',
   (SELECT p->>'id' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(spec->'providers')='array' THEN spec->'providers'
     ELSE '[]'::jsonb END) p WHERE appointment_system.provider_calendar_resource(p->>'id')=r.resource),'since',
   coalesce(g.revoked_at,CASE WHEN g.grant_expires_at<=instant THEN g.grant_expires_at END,r.updated_at)) ORDER BY r.resource)
  FROM appointment_system.google_resources r JOIN appointment_system.google_resource_grants g ON g.id=r.grant_id
  WHERE (g.last_error_code='google_reconnect_required' OR g.revoked_at IS NOT NULL OR g.grant_expires_at<=instant)
   AND (master OR (owner AND single IS NOT NULL AND r.resource=appointment_system.provider_calendar_resource(single))
    OR (NOT owner AND r.resource=appointment_system.provider_calendar_resource(scope->>'provider_id')))),'[]'::jsonb);
 END IF;
 IF master THEN
  items:=items
   ||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','approval','attempt_id',a.id,'resource',a.resource,
     'expires_at',a.expires_at) ORDER BY a.created_at,a.id) FROM appointment_system.google_resource_attempts a
    WHERE a.authority='company' AND a.parent_digest=p_session AND a.result='pending' AND a.expires_at>instant),'[]'::jsonb)
   ||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','record','key','record:'||r.role||':'||r.record_kind||':'||r.record_id
     ||':'||r.sequence,'role',r.role,'reference',coalesce(b.request_id,e.request_id),'last_error_code',r.last_error_code,
     'attention',r.attention,'due_at',r.due_at) ORDER BY r.attention DESC,r.due_at,r.role,r.record_kind,r.record_id)
    FROM (SELECT * FROM appointment_system.sheet_current_records WHERE attention OR last_error_code IS NOT NULL
     OR due_at<instant-interval '30 minutes' ORDER BY attention DESC,due_at,role,record_kind,record_id LIMIT 50) r
    LEFT JOIN appointment_system.bookings b ON b.id=r.booking_id LEFT JOIN appointment_system.enquiries e ON e.request_id=r.enquiry_id),'[]'::jsonb)
   ||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','record_delivery','key',i.item_key,'role',i.category,
     'reference',i.reference,'state',i.state,'last_error_code',i.reason,'revision',coalesce((SELECT max(v.revision)
      FROM appointment_system.staff_reviews v WHERE v.item_key=i.item_key),0)) ORDER BY i.created_at,i.item_key)
    FROM (SELECT * FROM appointment_system.staff_items('client') WHERE category IN ('client_records','agency_records')
     ORDER BY created_at,item_key LIMIT 50) i),'[]'::jsonb)
   ||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','payment_account','provider_id',a.provider_id,'state',a.state,
     'mode',a.mode,'problem',a.problem,'next_check_at',a.next_check_at) ORDER BY a.provider_id)
    FROM appointment_system.provider_payment_accounts a WHERE a.state='waiting' OR (a.state='active' AND a.problem IS NOT NULL)),'[]'::jsonb)
   ||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','team_message','key','message:'||j.id,'provider_id',j.provider_id,
     'at',j.created_at,'last_error_code',j.last_error_code,'revision',coalesce((SELECT max(v.revision)
      FROM appointment_system.staff_reviews v WHERE v.item_key='message:'||j.id),0)) ORDER BY j.created_at,j.id)
    FROM (SELECT * FROM appointment_system.message_jobs WHERE subject='team' AND (state='failed' OR delivery='failed')
     ORDER BY created_at DESC,id LIMIT 50) j WHERE appointment_system.plug_message_failed(j.id,instant)),'[]'::jsonb)
   -- 081 (C1, RD-91): a channel switched on whose connection is not ready, and the phone-code switch on while the code
   -- cannot act (configuration only: the switch, the SMS connection row, the code template in every language).
   ||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','channel_not_connected','channel',c.channel) ORDER BY c.n)
    FROM (VALUES ('whatsapp',1),('sms',2)) c(channel,n) WHERE spec#>ARRAY['messages','channels',c.channel]='true'::jsonb
     AND NOT EXISTS(SELECT 1 FROM appointment_system.message_connections m WHERE m.channel=c.channel AND m.state='ready')),'[]'::jsonb)
   ||CASE WHEN spec#>'{booking_verification,sms}'='true'::jsonb AND NOT coalesce(appointment_system.phone_code_effective(spec),false)
    THEN jsonb_build_array(jsonb_build_object('kind','phone_code_not_ready','reason',CASE WHEN EXISTS(SELECT 1
     FROM appointment_system.message_connections m WHERE m.channel='sms' AND m.state='ready') THEN 'code_not_registered'
     ELSE 'sms_not_connected' END)) ELSE '[]'::jsonb END;
 END IF;
 -- People to call: bookings that have not started, inside a live closure of their own provider (063: `providers`
 -- covers it and `reopened_providers` does not), holds and payment reviews included as 063's closure_booked lists them.
 IF master OR 'bookings.see'=ANY(granted) THEN
 items:=items||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','inside_closed_time','claim_id',x.claim_id,
   'reference',x.request_id,'provider_id',x.resource_id,'starts_at',x.starts_at,'ends_at',x.ends_at,'name',x.full_name,
   'mobile',x.phone,'state',x.state,'revision',x.revision) ORDER BY x.starts_at,x.id)
  FROM (SELECT b.*,c.id claim_id FROM appointment_system.bookings b JOIN appointment_system.slot_claims c ON c.booking_id=b.id
   AND c.released_at IS NULL WHERE b.state IN ('held','payment_review','confirmed') AND b.starts_at>instant
    AND appointment_system.staff_sees(scope,b.resource_id)
    AND EXISTS(SELECT 1 FROM appointment_system.resource_closure_actions a WHERE a.providers@>ARRAY[b.resource_id]
     AND NOT a.reopened_providers@>ARRAY[b.resource_id] AND a.starts_at<b.ends_at AND a.ends_at>b.starts_at)
   ORDER BY b.starts_at,b.id LIMIT 50) x),'[]'::jsonb);
 -- A booking's email or calendar update that did not go (the inbox's items, 001) and its WhatsApp or SMS that failed
 -- (053), in scope; for a client, never the team's copy (`agency`) or the agency copy (M1).
 items:=items||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','booking_message','key',i.item_key,'channel',
   CASE i.category WHEN 'meeting' THEN 'calendar' ELSE 'email' END,'recipient',j.recipient_role,'reference',b.request_id,
   'claim_id',(SELECT c.id FROM appointment_system.slot_claims c WHERE c.booking_id=b.id),'name',b.full_name,
   'email',b.email,'booking_revision',b.revision,'state',i.state,'last_error_code',i.reason,
   'revision',coalesce((SELECT max(v.revision) FROM appointment_system.staff_reviews v WHERE v.item_key=i.item_key),0))
   ORDER BY i.created_at,i.item_key)
  FROM (SELECT * FROM appointment_system.staff_items('client') WHERE item_key LIKE 'delivery:%'
   AND category IN ('booking_email','meeting')) i
  JOIN appointment_system.delivery_jobs j ON j.id=split_part(i.item_key,':',2)::uuid
  JOIN appointment_system.bookings b ON b.id=j.booking_id WHERE appointment_system.staff_sees(scope,b.resource_id)
   AND (master OR j.recipient_role NOT IN ('agency','agency_sheet'))),'[]'::jsonb)
  ||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','booking_message','key','message:'||j.id,'channel',j.channel,
   'recipient',j.recipient,'reference',b.request_id,'claim_id',(SELECT c.id FROM appointment_system.slot_claims c
    WHERE c.booking_id=b.id),'name',b.full_name,'mobile',b.phone,'booking_revision',b.revision,'state',j.state,
   'last_error_code',j.last_error_code,'revision',coalesce((SELECT max(v.revision) FROM appointment_system.staff_reviews v
    WHERE v.item_key='message:'||j.id),0)) ORDER BY j.created_at,j.id)
  -- 070 (editor pass 03 F-1, ledger P5 section 3.2): the scope's bound inside the limit, so another provider's newer
  -- failed messages never push hers out of the 200.
  FROM (SELECT m.* FROM appointment_system.message_jobs m JOIN appointment_system.bookings mb ON mb.id=m.booking_id
   WHERE m.subject='booking' AND m.lane='messages' AND (m.state='failed' OR m.delivery='failed')
    AND appointment_system.staff_sees(scope,mb.resource_id) ORDER BY m.created_at DESC,m.id LIMIT 200) j
  JOIN appointment_system.bookings b ON b.id=j.booking_id
  WHERE appointment_system.staff_sees(scope,b.resource_id) AND appointment_system.plug_message_failed(j.id,instant)),'[]'::jsonb);
 END IF;
 -- Inquiries (owner scope only): how many wait for an answer, and an inquiry's thank-you or notice that did not go.
 IF owner AND (master OR 'inquiries.see'=ANY(granted)) THEN
  SELECT count(*) INTO waiting FROM appointment_system.enquiries e WHERE e.verified_at IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM appointment_system.staff_reviews r WHERE r.item_key='enquiry:'||e.request_id);
  IF waiting>0 THEN items:=items||jsonb_build_array(jsonb_build_object('kind','inquiries','waiting',waiting)); END IF;
  items:=items||coalesce((SELECT jsonb_agg(jsonb_build_object('kind','inquiry_message','key',i.item_key,'reference',i.reference,
    'state',i.state,'last_error_code',i.reason,'revision',coalesce((SELECT max(v.revision) FROM appointment_system.staff_reviews v
     WHERE v.item_key=i.item_key),0)) ORDER BY i.created_at,i.item_key)
   FROM appointment_system.staff_items('client') i WHERE i.item_key LIKE 'enquiry-delivery:%' AND i.category='enquiry_email'),'[]'::jsonb);
 END IF;
 result:=jsonb_build_object('code','ok','booking',jsonb_build_object('enabled',(SELECT enabled FROM
   appointment_system.control_product_state WHERE singleton)),'timezone',zone,'today',today,
  'providers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p->>'id','names',p->'names','status',p->>'status',
    'shown',p->'shown') ORDER BY o) FROM jsonb_array_elements(spec->'providers') WITH ORDINALITY x(p,o)
   WHERE appointment_system.staff_sees(scope,p->>'id')),'[]'::jsonb),
  'counts',counts,'items',items);
 IF NOT (master OR 'bookings.see'=ANY(granted)) THEN result:=result-'counts'; END IF;
 IF master THEN
  result:=result||jsonb_build_object('figures',jsonb_build_object('bookings_today',(counts->0->>'bookings')::integer,
   'money',appointment_system.plug_payment_figures(instant),'inquiries_waiting',waiting))
  -- 081 (D4): what Python needs for `direct_unguarded` (the host's Turnstile value is out of the database's sight):
  -- the effective phone code and the listed people the read offers `direct`. Python removes it from every answer.
  ||jsonb_build_object('direct_guard',jsonb_build_object('phone_code',coalesce(appointment_system.phone_code_effective(spec),false),
   'providers',coalesce((SELECT jsonb_agg(p->>'id' ORDER BY o) FROM jsonb_array_elements(spec->'providers') WITH ORDINALITY x(p,o)
    WHERE p->>'status'='active' AND p->'shown'='true'::jsonb AND 'direct'=ANY(appointment_system.public_read_routes(spec,p))),'[]'::jsonb)));
 END IF;
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.studio_site_state(text,text,text) FROM PUBLIC;

-- 9. plug_payments, re-made from its running definition (068). Change, marked "094": the same for `to_do`.
CREATE OR REPLACE FUNCTION appointment_system.plug_payments(p_session text,p_client text,p_origin text,p_before text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,appointment_system,pg_temp AS $function$
DECLARE scope jsonb;instant timestamptz:=clock_timestamp();before_at timestamptz;before_key text;page jsonb;more boolean;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['company']);
 PERFORM appointment_system.locked_settings_version();
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 IF scope IS NULL OR scope->>'kind'<>'owner' THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 IF p_before IS NOT NULL THEN
  IF p_before !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+(Z|[+-][0-9]{2}:[0-9]{2})\|(paid|refund):[0-9a-f-]{36}$' THEN
   RETURN jsonb_build_object('code','invalid_cursor'); END IF;
  BEGIN before_at:=split_part(p_before,'|',1)::timestamptz;
  EXCEPTION WHEN others THEN RETURN jsonb_build_object('code','invalid_cursor'); END;
  before_key:=split_part(p_before,'|',2);
 END IF;
 SELECT jsonb_agg(jsonb_build_object('key',l.key,'at',l.at,'kind',l.kind,'amount_paise',l.amount_paise,'currency',l.currency,
   'how','online','payment_id',l.payment_id,'reference',b.request_id,'claim_id',(SELECT c.id FROM appointment_system.slot_claims c
    WHERE c.booking_id=b.id),'name',b.full_name,'service',b.service_snapshot->>'name') ORDER BY l.at DESC,l.key DESC),
  count(*)>100 INTO page,more
 FROM (SELECT * FROM appointment_system.plug_payment_lines() x WHERE before_at IS NULL OR (x.at,x.key)<(before_at,before_key)
  ORDER BY x.at DESC,x.key DESC LIMIT 101) l JOIN appointment_system.bookings b ON b.id=l.booking_id;
 IF more THEN page:=page-100; END IF;
 RETURN jsonb_build_object('code','ok','to_do',CASE WHEN appointment_system.refund_scope(scope) -- 094
   THEN appointment_system.plug_money_to_do() END,'figures',appointment_system.plug_payment_figures(instant),
  'items',coalesce(page,'[]'::jsonb),'next_cursor',CASE WHEN more THEN to_char((page->99->>'at')::timestamptz AT TIME ZONE 'UTC',
   'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||(page->99->>'key') END);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.plug_payments(text,text,text,text) FROM PUBLIC;

-- 10. plug_refund_close, re-made from its running definition (068). Change: a refund to make is closed by the master or by a
-- client's key that works the refunds (`refund_scope`, 094).
CREATE OR REPLACE FUNCTION appointment_system.plug_refund_close(p_session text,p_client text,p_origin text,p_operation uuid,
 p_reference uuid,p_outcome text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,appointment_system,pg_temp AS $function$
DECLARE scope jsonb;item appointment_system.booking_refund_items%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM appointment_system.require_registered_caller(ARRAY['company']);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 scope:=appointment_system.staff_scope(p_session,p_client,p_origin);
 IF scope IS NULL OR scope->>'kind'<>'owner' THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 IF p_operation IS NULL OR p_reference IS NULL OR p_outcome IS NULL OR p_outcome NOT IN ('refund_made','no_refund') THEN
  RETURN jsonb_build_object('code','invalid_request'); END IF;
 IF NOT appointment_system.refund_scope(scope) THEN RETURN jsonb_build_object('code','item_unavailable'); END IF;
 SELECT i.* INTO item FROM appointment_system.booking_refund_items i JOIN appointment_system.bookings b ON b.id=i.booking_id
 WHERE b.request_id=p_reference FOR UPDATE OF i;
 IF NOT FOUND THEN RETURN jsonb_build_object('code','item_unavailable'); END IF;
 IF item.outcome IS NOT NULL THEN
  IF item.outcome<>p_outcome THEN RETURN jsonb_build_object('code','request_conflict'); END IF;
  RETURN jsonb_build_object('code','refund_closed','reference',p_reference,'outcome',item.outcome,'closed_at',item.closed_at);
 END IF;
 UPDATE appointment_system.booking_refund_items SET outcome=p_outcome,closed_at=clock_timestamp(),closed_by=scope->>'actor'
 WHERE booking_id=item.booking_id RETURNING * INTO item;
 RETURN jsonb_build_object('code','refund_closed','reference',p_reference,'outcome',item.outcome,'closed_at',item.closed_at);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.plug_refund_close(text,text,text,uuid,uuid,text) FROM PUBLIC;

-- 11. staff_appointment_answer, re-made from its running definition (088). Changes, marked "094": a client's key that works the
-- refunds reads the whole meaning of a cancellation, as the master does, and may cancel before the start.
CREATE OR REPLACE FUNCTION appointment_system.staff_appointment_answer(p_scope jsonb, p_claim uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE b appointment_system.bookings%ROWTYPE; spec jsonb; mode text; live boolean;
 master boolean:=appointment_system.refund_scope(p_scope); -- 094: who reads what a cancellation means
 judged timestamptz; meant jsonb; made jsonb; more jsonb:='{}'::jsonb;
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
 'can_cancel',live AND (appointment_system.plug_master_scope(p_scope) OR ((b.starts_at<=clock_timestamp()
   OR master) AND b.starts_at+interval '30 days'>=clock_timestamp())), -- 094: also before the start
 'can_reschedule',live AND b.starts_at>clock_timestamp() AND EXISTS(SELECT 1 FROM jsonb_array_elements(spec->'providers') r WHERE r->>'id'=b.resource_id AND r->>'status'<>'archived'),
 'policy_guidance',CASE WHEN appointment_system.paid_outside(b.payment_method) THEN 'no_payment_received' WHEN mode='staff_discretion' THEN 'staff_decision' WHEN EXISTS(SELECT 1 FROM appointment_system.staff_appointment_actions WHERE booking_id=b.id AND action='reschedule') THEN 'staff_review' WHEN b.starts_at>=clock_timestamp()+interval '24 hours' THEN 'full_refund_review'
 WHEN b.starts_at>=clock_timestamp()+interval '12 hours' THEN 'staff_review' ELSE 'late_reschedule_review' END)||CASE WHEN b.service_snapshot->'facts_version'='2'::jsonb THEN jsonb_build_object('resource_id',b.resource_id,'resource_name',b.service_snapshot->>'resource_name','payment_method',b.payment_method) ELSE jsonb_build_object('resource_id',b.resource_id) END
 ||CASE WHEN b.booking_number IS NOT NULL AND NOT coalesce(b.service_snapshot->'settings_version'='3'::jsonb,false) THEN jsonb_build_object('booking_number',b.booking_number) ELSE '{}'::jsonb END
 ||CASE WHEN b.service_snapshot->'settings_version'='3'::jsonb THEN jsonb_build_object('booking_for',b.booking_for)
   ||appointment_system.staff_booking_facts(b,p_scope,clock_timestamp()) ELSE '{}'::jsonb END||more;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.staff_appointment_answer(jsonb,uuid) FROM PUBLIC;

-- 12. entry_studio_appointment_cancel, re-made from its running definition (088). Changes, marked "094": a client's key that works
-- the refunds cancels before the start too, says who asked, and reads what the cancellation meant.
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
 -- 094: a client's key that works the refunds says whether the customer or the person booked asked, nothing else.
 IF p_asked_by IS NOT NULL AND NOT appointment_system.plug_master_scope(scope)
  AND NOT (appointment_system.refund_scope(scope) AND p_asked_by IN ('visitor','provider')) THEN RETURN jsonb_build_object('code','not_allowed'); END IF;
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
  RETURN appointment_system.staff_cancel_answer(p_operation,appointment_system.refund_scope(scope)); -- 094
 END IF;
 SELECT * INTO b FROM appointment_system.bookings WHERE id=booking FOR UPDATE;
 IF appointment_system.staff_scope(p_session,p_client,p_origin) IS NULL THEN RETURN jsonb_build_object('code','access_unavailable'); END IF;
 instant:=clock_timestamp();
 IF b.revision<>p_revision THEN RETURN jsonb_build_object('code','revision_changed'); END IF;
 IF b.state<>'confirmed' OR NOT EXISTS(SELECT 1 FROM appointment_system.slot_claims WHERE id=p_claim AND released_at IS NULL) THEN RETURN jsonb_build_object('code','appointment_unavailable'); END IF;
 IF b.starts_at>instant AND NOT appointment_system.refund_scope(scope) THEN
  RETURN jsonb_build_object('code','cancel_not_started'); END IF;
 -- 094: before the start it decides whether the fee goes back, so a client's key must say who asked.
 IF b.starts_at>instant AND p_asked_by IS NULL AND NOT appointment_system.plug_master_scope(scope) THEN
  RETURN jsonb_build_object('code','invalid_change'); END IF;
 IF b.starts_at+interval '30 days'<instant AND NOT appointment_system.plug_master_scope(scope) THEN
  RETURN jsonb_build_object('code','cancel_too_late'); END IF;
 PERFORM appointment_system.cancel_confirmed_booking(b,p_operation,p_claim,actor,p_reason,p_asked_by,NULL,instant);
 PERFORM appointment_system.record_staff_access(scope,'cancelled',b.id,NULL,NULL,NULL);
 RETURN appointment_system.staff_cancel_answer(p_operation,appointment_system.refund_scope(scope)); -- 094
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_studio_appointment_cancel(text,text,text,uuid,uuid,integer,text,text) FROM PUBLIC;

-- 13. enquiry_notice_address(): where the notice of a contact message goes. A website whose booking notices all go to one address
-- sends it there; any other keeps the business's own address, as before. Until 094 it was always the business's address
-- (`owners.client_email`), while the email itself could go only to the reply address: where the two differ it never went.
-- Twin of `contact_messages.notice_address`.
CREATE FUNCTION appointment_system.enquiry_notice_address() RETURNS text
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT coalesce((SELECT CASE WHEN count(DISTINCT lower(entry.value))=1 THEN min(entry.value COLLATE "C") END
   FROM appointment_system.installation i,jsonb_each_text(CASE WHEN jsonb_typeof(i.specification->'resource_notifications')='object'
    THEN i.specification->'resource_notifications' ELSE '{}'::jsonb END) entry WHERE i.singleton),
  appointment_system.installation_value('owners.client_email'))
$function$;
REVOKE ALL ON FUNCTION appointment_system.enquiry_notice_address() FROM PUBLIC;

-- 14. entry_claim_enquiry_delivery, re-made from its running definition (075). Change, marked "094": the notice's address.
CREATE OR REPLACE FUNCTION appointment_system.entry_claim_enquiry_delivery(p_lane text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE candidate record;e appointment_system.enquiries%ROWTYPE;j appointment_system.enquiry_delivery_jobs%ROWTYPE;rewrite boolean;
BEGIN
 IF p_lane IS NULL OR p_lane NOT IN ('email','google','verification','notification','client_sheet','agency_sheet') THEN RETURN NULL; END IF;
 FOR candidate IN SELECT id,request_id FROM appointment_system.enquiry_delivery_jobs
  WHERE ((p_lane='google' AND kind IN ('client_sheet','agency_sheet')) OR (p_lane='email' AND kind NOT IN ('client_sheet','agency_sheet')) OR (p_lane='verification' AND kind='verification') OR (p_lane='notification' AND kind NOT IN ('client_sheet','agency_sheet','verification')) OR kind=p_lane)
   AND state IN ('pending','retry_wait','delivery_unknown','processing') AND next_attempt_at<=clock_timestamp()
   AND (lease_expires_at IS NULL OR lease_expires_at<=clock_timestamp()) ORDER BY (kind='verification') DESC,next_attempt_at,id LIMIT 20 LOOP
  SELECT * INTO e FROM appointment_system.enquiries WHERE request_id=candidate.request_id FOR SHARE SKIP LOCKED;
  IF NOT FOUND THEN CONTINUE; END IF;
  SELECT * INTO j FROM appointment_system.enquiry_delivery_jobs WHERE id=candidate.id
    AND state IN ('pending','retry_wait','delivery_unknown','processing') AND next_attempt_at<=clock_timestamp()
    AND (lease_expires_at IS NULL OR lease_expires_at<=clock_timestamp()) FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN CONTINUE; END IF;
  -- 055: an erased interest's re-opened Sheets job rewrites its saved (blank) row: no deadline, no shortcut.
  rewrite:=j.kind IN ('client_sheet','agency_sheet') AND e.personal_erased_at IS NOT NULL;
  IF NOT appointment_system.contact_job_eligible(e,j) OR (NOT rewrite AND j.deadline_at<=clock_timestamp() AND (j.kind NOT IN('acknowledgement','practice_notice','teacher_notice') OR j.send_uncertain OR coalesce(j.last_error_code,'') NOT IN('daily_quota_exceeded','monthly_quota_exceeded','provider_rate_limited'))) THEN
   UPDATE appointment_system.enquiry_delivery_jobs SET state=CASE WHEN kind='verification' THEN 'suppressed' ELSE 'needs_review' END,
    last_error_code='contact_deadline_or_state',lease_token=NULL,lease_expires_at=NULL WHERE id=j.id;
   CONTINUE;
  END IF;
  IF j.provider_id IS NOT NULL AND NOT rewrite THEN
   UPDATE appointment_system.enquiry_delivery_jobs SET state=CASE WHEN kind IN ('client_sheet','agency_sheet') THEN 'completed' ELSE 'completed' END,
    lease_token=NULL,lease_expires_at=NULL WHERE id=j.id; CONTINUE;
  END IF;
  IF j.attempts>=20 THEN UPDATE appointment_system.enquiry_delivery_jobs SET state='needs_review',last_error_code='job_attempt_limit',lease_token=NULL,lease_expires_at=NULL WHERE id=j.id;CONTINUE; END IF;
  UPDATE appointment_system.enquiry_delivery_jobs SET state='processing',lease_token=gen_random_uuid(),
   lease_expires_at=clock_timestamp()+interval '90 seconds',attempts=attempts+1,
   destination=coalesce(destination,CASE WHEN kind='practice_notice' THEN appointment_system.enquiry_notice_address() -- 094
    WHEN kind NOT IN ('client_sheet','agency_sheet') THEN e.payload->>'email' ELSE NULL END) WHERE id=j.id RETURNING * INTO j;
  RETURN to_jsonb(j)||jsonb_build_object('payload',CASE WHEN e.payload->>'format'='3' AND j.kind IN ('acknowledgement','teacher_notice')
    THEN appointment_system.message_interest_email_payload(e.request_id,j.kind) ELSE e.payload END,'verified_at',e.verified_at,
    'render_version',CASE WHEN j.first_attempt_at IS NULL AND j.message_ciphertext IS NULL THEN CASE WHEN coalesce((appointment_system.control_snapshot()->>'enabled')::boolean,false) THEN 2 ELSE 3 END ELSE j.template_version END,
    'observed_product_revision',(appointment_system.control_snapshot()->>'revision')::bigint,
    'observed_product_generation',appointment_system.control_snapshot()->>'restore_generation',
    'code_format',e.code_format,'code_ciphertext',CASE WHEN j.kind='verification' THEN e.code_ciphertext END,'code_expires_at',e.code_expires_at);
 END LOOP;
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_claim_enquiry_delivery(text) FROM PUBLIC;

-- 15. The sealed copy of an enquiry's email may hold a whole message of 4,000 characters, in the text and in the page of it.
ALTER TABLE appointment_system.enquiry_delivery_jobs DROP CONSTRAINT enquiry_delivery_jobs_message_ciphertext_check;
ALTER TABLE appointment_system.enquiry_delivery_jobs ADD CONSTRAINT enquiry_delivery_jobs_message_ciphertext_check
 CHECK(length(message_ciphertext)>=100 AND length(message_ciphertext)<=131072);

-- 16. entry_begin_enquiry_send, re-made from its running definition (053). Change: the same length, 131072 (094).
CREATE OR REPLACE FUNCTION appointment_system.entry_begin_enquiry_send(p_job uuid, p_lease uuid, p_cipher text, p_digest text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE e appointment_system.enquiries%ROWTYPE;j appointment_system.enquiry_delivery_jobs%ROWTYPE;
 owner_id uuid; policy appointment_system.email_policy%ROWTYPE; instant timestamptz:=clock_timestamp();blocked text;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(83124,5);
 PERFORM pg_advisory_xact_lock_shared(83124,4);
 SELECT request_id INTO owner_id FROM appointment_system.enquiry_delivery_jobs WHERE id=p_job;
 SELECT * INTO e FROM appointment_system.enquiries WHERE request_id=owner_id FOR SHARE;
 SELECT * INTO j FROM appointment_system.enquiry_delivery_jobs WHERE id=p_job FOR UPDATE;
 IF NOT FOUND OR j.kind NOT IN ('verification','acknowledgement','practice_notice','teacher_notice') OR p_lease IS NULL
  OR j.lease_token IS DISTINCT FROM p_lease OR j.state<>'processing' OR j.lease_expires_at<=clock_timestamp() OR NOT appointment_system.transport_claim_current(to_jsonb(j)) THEN RETURN NULL; END IF;
 IF NOT appointment_system.contact_job_eligible(e,j) OR (j.deadline_at<=instant AND (j.kind NOT IN('acknowledgement','practice_notice','teacher_notice') OR j.send_uncertain OR coalesce(j.last_error_code,'') NOT IN('daily_quota_exceeded','monthly_quota_exceeded','provider_rate_limited'))) THEN blocked:='contact_deadline_or_state';
 ELSIF j.first_attempt_at IS NOT NULL AND instant>=j.first_attempt_at+interval '23 hours' THEN blocked:='email_retry_window_closed';
 ELSIF appointment_system.email_recipient_suppressed(j.destination) THEN blocked:='email_recipient_suppressed'; END IF;
 IF blocked IS NOT NULL THEN
  UPDATE appointment_system.enquiry_delivery_jobs SET state=CASE WHEN kind='verification' THEN 'suppressed' ELSE 'needs_review' END,
   last_error_code=blocked,lease_token=NULL,lease_expires_at=NULL WHERE id=j.id; RETURN NULL;
 END IF;
 IF j.provider_id IS NOT NULL THEN
  UPDATE appointment_system.enquiry_delivery_jobs SET state='completed',lease_token=NULL,lease_expires_at=NULL WHERE id=j.id; RETURN NULL;
 END IF;
 IF p_cipher IS NULL OR length(p_cipher) NOT BETWEEN 100 AND 131072 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
  OR (j.first_attempt_at IS NOT NULL AND (j.message_ciphertext IS DISTINCT FROM p_cipher OR j.message_digest IS DISTINCT FROM p_digest)) THEN RETURN NULL; END IF;
 blocked:=appointment_system.reserve_mail_budget(NULL,j.id,j.kind='verification');
 IF blocked IS NOT NULL THEN
  UPDATE appointment_system.enquiry_delivery_jobs SET state='pending',last_error_code=blocked,
   next_attempt_at=CASE WHEN kind='verification' THEN least(deadline_at,instant+interval '15 minutes') ELSE instant+interval '15 minutes' END,lease_token=NULL,lease_expires_at=NULL WHERE id=j.id;
  RETURN NULL;
 END IF;
 UPDATE appointment_system.enquiry_delivery_jobs SET message_ciphertext=p_cipher,message_digest=p_digest,message_format=CASE WHEN j.message_ciphertext IS NULL THEN 'v1' ELSE j.message_format END,message_digest_format=CASE WHEN j.message_ciphertext IS NULL THEN 'v1' ELSE j.message_digest_format END,
  first_attempt_at=coalesce(first_attempt_at,instant),prior_send_uncertain=send_uncertain,send_uncertain=true WHERE id=j.id RETURNING * INTO j;
 RETURN to_jsonb(j);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.entry_begin_enquiry_send(uuid,uuid,text,text) FROM PUBLIC;

-- 17. message_email_payload, re-made from its running definition (085). Change (094): "the customer is owed everything" is a fact of
-- every email about a cancellation, no longer of the customer's alone. A pack whose kind does not list the state `refund` for
-- the person booked (every pack made before 094) makes the same email as before.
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
    ||CASE WHEN p_kind='booking_cancelled' AND appointment_system.cancelled_refund(b.id) THEN '{"refund":true}'::jsonb ELSE '{}'::jsonb END) END,
   'language',CASE WHEN visitor THEN coalesce(to_jsonb(b)->>'language',spec->'languages'->>0,'en')
    ELSE coalesce(provider->>'message_language',b.service_snapshot->>'message_language',spec->'languages'->>0,'en') END);
END $function$;
REVOKE ALL ON FUNCTION appointment_system.message_email_payload(uuid,integer,text,text,jsonb,text) FROM PUBLIC;

-- 18. queue_format3_booking, re-made from its running definition (088). Change, marked "094": the same for WhatsApp and SMS.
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
   -- 088: "you will get a full refund", only when one is owed. 094: for both, as each kind's words ask.
   facts||CASE WHEN p_event='cancelled' AND appointment_system.cancelled_refund(b.id) THEN '{"refund":true}'::jsonb ELSE '{}'::jsonb END,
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

RESET ROLE;
