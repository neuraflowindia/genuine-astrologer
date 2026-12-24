-- 2.0.0-rc.3, connecting a person after installation: her notice address and her calendar address, saved together while
-- booking is closed. No table, column, timer, schedule or grant.
SET LOCAL ROLE appointment_system_owner;

-- connect_person(person, notice address, calendar address, reason): the owner login's set-up step
-- (`tools/setup.py connect-person`) for a person the settings already hold. It writes the person's entries in the
-- installation's `resource_notifications` and `resource_calendars` in one statement, so both are saved or neither: the
-- calendar through configure_resource_calendars (065, 072), whose rules it keeps (booking closed, an active or draft person,
-- one calendar one person, a saved calendar owner never changed, private copies of in-person visits queued, the public read
-- refreshed). A notice address without a calendar yet may be corrected here. The reason is kept with the booking switch's own
-- records: the closed state is recorded once more under it, as a change of address (082) does.
-- Answers {"status": "connected" | "unchanged", "profile_digest"}; no answer and no refusal carries an address.
CREATE FUNCTION appointment_system.connect_person(p_provider text,p_notice_email text,p_calendar_email text,p_reason text)
 RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE saved appointment_system.installation%ROWTYPE; product appointment_system.control_product_state%ROWTYPE;
 operation uuid:=gen_random_uuid(); reason text:=btrim(p_reason); notices jsonb; calendars jsonb; next_spec jsonb; answer jsonb;
BEGIN
 IF NOT pg_has_role(session_user,'appointment_system_owner','MEMBER') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner setup required'; END IF;
 IF coalesce(length(reason),0) NOT BETWEEN 5 AND 300 OR reason ~ '[[:cntrl:]]' THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid reason'; END IF;
 PERFORM pg_advisory_xact_lock(83124,4);
 SELECT * INTO saved FROM appointment_system.installation WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='installation is missing'; END IF;
 SELECT * INTO product FROM appointment_system.control_product_state WHERE singleton FOR UPDATE;
 IF NOT FOUND OR product.enabled OR product.requested_enabled THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='booking must be closed'; END IF;
 -- The person: listed, active or draft; `default` meets on the website's own calendar (065).
 IF p_provider IS NULL OR p_provider='default' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(appointment_system.current_business()->'providers') p
   WHERE p->>'id'=p_provider AND p->>'status' IN ('active','draft')) THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='person not in settings'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES(p_notice_email),(p_calendar_email)) given(address) WHERE address IS NULL
   OR length(address) NOT BETWEEN 3 AND 254 OR address<>lower(address) OR address ~ '[[:cntrl:]]'
   OR address !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$') THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='invalid address'; END IF;
 -- The map's own rule (resource_calendar_map_valid): a person's calendar is the one of the notice address.
 IF p_notice_email<>p_calendar_email THEN RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='addresses must be the same'; END IF;
 notices:=coalesce(saved.specification->'resource_notifications','{}'::jsonb);
 calendars:=coalesce(saved.specification->'resource_calendars','{}'::jsonb);
 IF calendars ? p_provider THEN
  IF calendars->>p_provider<>p_calendar_email THEN RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='calendar already saved'; END IF;
  RETURN jsonb_build_object('status','unchanged','profile_digest',appointment_system.settings_digest(saved.specification));
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each_text(calendars) other WHERE other.value=p_calendar_email) THEN
  RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='address of another person'; END IF;
 notices:=notices||jsonb_build_object(p_provider,p_notice_email);
 calendars:=calendars||jsonb_build_object(p_provider,p_calendar_email);
 IF (SELECT count(*) FROM jsonb_each(notices))>100 THEN RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='too many people'; END IF;
 PERFORM appointment_system.control_command_body('operator',NULL,NULL,operation,product.restore_generation,product.revision,false,reason,
  encode(sha256(convert_to(jsonb_build_object('operation_id',operation::text,'generation',product.restore_generation::text,
  'revision',product.revision::text,'enabled',false,'reason',reason)::text,'UTF8')),'hex'));
 next_spec:=saved.specification||jsonb_build_object('resource_notifications',notices);
 UPDATE appointment_system.installation SET specification=next_spec WHERE singleton;
 -- Last: the calendar, by the step that already owns the map; it refuses whatever the map's rules refuse and refreshes the read.
 answer:=appointment_system.configure_resource_calendars(appointment_system.settings_digest(next_spec),calendars);
 RETURN jsonb_build_object('status','connected','profile_digest',answer->'profile_digest');
END $function$;
REVOKE ALL ON FUNCTION appointment_system.connect_person(text,text,text,text) FROM PUBLIC;
