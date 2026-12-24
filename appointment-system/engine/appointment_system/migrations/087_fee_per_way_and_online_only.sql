-- 2.0.0-rc.3, a fee per way and online only: a service may ask its own fee for each way (`services[].fees`), and a person
-- with `payment.online_only` takes no booking without payment. Each re-made function comes from its running definition
-- (pg_get_functiondef on a database migrated 001-084) with only the change named above it. No table, column, timer,
-- schedule or grant.
SET LOCAL ROLE appointment_system_owner;

-- 1. service_for_way(service, way): the service priced for one way: `pricing.amount_paise` is the way's own fee where
-- `fees` names it, else the service's; `fees` itself is left out of the answer. A service without `fees` is itself.
-- The checkout (090) prices a booking with it, so the order, the frozen terms, the receipt and every exact-amount check
-- carry the one number; per question it multiplies there, as the service's own fee does.
CREATE FUNCTION appointment_system.service_for_way(p_service jsonb,p_kind text) RETURNS jsonb
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
 SELECT CASE WHEN p_service->'fees' ? p_kind
  THEN jsonb_set(p_service-'fees','{pricing,amount_paise}',p_service->'fees'->p_kind) ELSE p_service-'fees' END
$function$;
REVOKE ALL ON FUNCTION appointment_system.service_for_way(jsonb,text) FROM PUBLIC;

-- 2. public_read_route_choices, re-made from its running definition (077). Change, marked "087": a person with
-- `payment.online_only` is never offered the direct route, neither as her second one nor as today's fallback while her
-- online switch or the website's is off. With no route left public_read_routes, public_read_provider_ready,
-- public_read_bookable, the promise and the checkout close by themselves; a booking already made asks none of them.
CREATE OR REPLACE FUNCTION appointment_system.public_read_route_choices(p_spec jsonb, p_provider jsonb)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT array_remove(ARRAY[CASE WHEN switch.online THEN 'online' END,
   CASE WHEN p_provider#>'{payment,online_only}' IS DISTINCT FROM 'true'::jsonb -- 087: no booking without payment.
    AND (NOT switch.online OR coalesce(p_provider#>'{payment,direct}',
     to_jsonb(p_provider#>'{payment,online}' IS DISTINCT FROM 'true'::jsonb))='true'::jsonb) THEN 'direct' END],NULL)
 FROM (SELECT appointment_system.public_read_payment(p_spec,p_provider)='online' AS online) switch
$function$;
REVOKE ALL ON FUNCTION appointment_system.public_read_route_choices(jsonb,jsonb) FROM PUBLIC;
