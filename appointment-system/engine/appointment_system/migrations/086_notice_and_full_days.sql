-- 2.0.0-rc.3, a second notice and full days: a start inside a `notice_bands` band is held to that band's own notice, and
-- a day's hours may close at 24:00. Each re-made function comes from its running definition (pg_get_functiondef on a
-- database migrated 001-084) with only the change named above it. No table, column, timer, schedule or grant.
SET LOCAL ROLE appointment_system_owner;

-- 1. start_notice(timing, local start): the notice in minutes that counts for one start. `p_timing` is what
-- provider_timing answers for the person (her own values over the website's); `p_local_start` the start's website time.
-- The band whose hours hold the start (`start` inside, `end` outside; across midnight where `end` is the smaller) gives
-- its own notice, longer or shorter, in place of the ordinary one. Two bands never share a minute (notice_bands_valid,
-- 090). The clock decides, not the instant: an hour that comes twice when the clocks go back is in the same band twice.
-- plpgsql, because it is asked once or twice for every start of a page's whole range: as an SQL function each call was
-- planned anew and a round-the-clock range became a fifth slower.
CREATE FUNCTION appointment_system.start_notice(p_timing jsonb,p_local_start timestamp) RETURNS integer
 LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
DECLARE bands jsonb:=p_timing->'notice_bands'; band jsonb; clock time; opens time; closes time;
BEGIN
 IF jsonb_typeof(bands)='array' THEN
  clock:=p_local_start::time;
  FOR n IN 0..jsonb_array_length(bands)-1 LOOP
   band:=bands->n; opens:=(band->>'start')::time; closes:=(band->>'end')::time;
   IF (opens<closes AND clock>=opens AND clock<closes) OR (opens>closes AND (clock>=opens OR clock<closes)) THEN
    RETURN (band->>'notice_minutes')::integer; END IF;
  END LOOP;
 END IF;
 RETURN (p_timing->>'notice_minutes')::integer;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.start_notice(jsonb,timestamp) FROM PUBLIC;

-- 2. provider_timing, re-made from its running definition (041). Change, marked "086": the bands go with the notice. A
-- person with a notice of her own has her own bands or none; one without has the website's notice and the website's bands.
CREATE OR REPLACE FUNCTION appointment_system.provider_timing(p_spec jsonb, p_provider text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT CASE WHEN jsonb_typeof(p_spec->'providers')='array' THEN
  -- 086: her own notice leaves the website's bands behind.
  CASE WHEN p_spec ? 'notice_bands' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p_spec->'providers') item
    WHERE item->>'id'=p_provider AND jsonb_typeof(item#>'{timing,notice_minutes}')='number') THEN p_spec-'notice_bands' ELSE p_spec END
  ||coalesce((
   SELECT jsonb_object_agg(field.name,item#>ARRAY['timing',field.name])
   FROM jsonb_array_elements(p_spec->'providers') item
   CROSS JOIN unnest(ARRAY['notice_minutes','horizon_days','buffer_after_minutes','notice_bands']) field(name)
   WHERE item->>'id'=p_provider AND CASE WHEN field.name='notice_bands' -- 086: her own bands, beside her own notice only
    THEN jsonb_typeof(item#>'{timing,notice_bands}')='array' AND jsonb_typeof(item#>'{timing,notice_minutes}')='number'
    ELSE jsonb_typeof(item#>ARRAY['timing',field.name])='number' END),'{}'::jsonb)
  ELSE p_spec END
$function$;
REVOKE ALL ON FUNCTION appointment_system.provider_timing(jsonb,text) FROM PUBLIC;

-- 3. schedule_starts_from_windows, re-made from its running definition (043). Change, marked "086": each start is held to
-- the notice of its own hour (start_notice). Without bands that is the one notice, as before.
CREATE OR REPLACE FUNCTION appointment_system.schedule_starts_from_windows(p_spec jsonb, p_windows jsonb, p_duration integer, p_day date, p_now timestamp with time zone, p_deadline timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(starts_at timestamp with time zone, ends_at timestamp with time zone, occupied_start timestamp with time zone, occupied_end timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
BEGIN
 RETURN QUERY WITH windows AS (
  SELECT p_day+(w->>'start')::time opening,p_day+(w->>'end')::time+make_interval(mins=>(w->>'start_grace_minutes')::integer) last_start,w
  FROM jsonb_array_elements(coalesce(p_windows,'[]'::jsonb)) w
  WHERE (w->>'weekday')::integer=extract(isodow FROM p_day)::integer-1
 ), local_starts AS (
  SELECT generate_series(opening,last_start,make_interval(mins=>(p_spec->>'slot_step_minutes')::integer)) local_start FROM windows
  UNION SELECT p_day+extra::time FROM windows CROSS JOIN LATERAL jsonb_array_elements_text(w->'extra_starts') extra
 ), converted AS (SELECT local_start,local_start AT TIME ZONE(p_spec->>'timezone') utc_start FROM local_starts)
 SELECT utc_start,utc_start+make_interval(mins=>p_duration),
 utc_start-make_interval(mins=>(p_spec->>'buffer_before_minutes')::integer),
 utc_start+make_interval(mins=>p_duration+(p_spec->>'buffer_after_minutes')::integer)
 FROM converted WHERE p_duration BETWEEN 5 AND 480 AND p_duration%5=0
 AND p_day>=(p_now AT TIME ZONE(p_spec->>'timezone'))::date
 AND(p_deadline IS NOT NULL OR p_day<=(p_now AT TIME ZONE(p_spec->>'timezone'))::date+(p_spec->>'horizon_days')::integer)
 AND utc_start>=p_now+make_interval(mins=>appointment_system.start_notice(p_spec,local_start)) -- 086: this start's own notice
 AND(p_deadline IS NULL OR utc_start<=p_deadline)
 AND utc_start AT TIME ZONE(p_spec->>'timezone')=local_start
 AND(utc_start+make_interval(mins=>p_duration)) AT TIME ZONE(p_spec->>'timezone')=local_start+make_interval(mins=>p_duration)
 ORDER BY utc_start;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.schedule_starts_from_windows(jsonb,jsonb,integer,date,timestamptz,timestamptz) FROM PUBLIC;

-- 4. provider_day_starts, re-made from its running definition (048). Changes, marked "086": the day is listed with every
-- notice off, the bands too, so a night start inside its own notice is listed and classed, never lost; and each start is
-- classed by the notice of its own hour (start_notice), in both places the one notice stood. Her values are worked out once
-- for the day (MATERIALIZED): folded into the query, they and the saved settings were unpacked again for every start.
CREATE OR REPLACE FUNCTION appointment_system.provider_day_starts(p_spec jsonb, p_provider text, p_duration integer, p_day date, p_instant timestamp with time zone)
 RETURNS TABLE(starts_at timestamp with time zone, ends_at timestamp with time zone, state text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 WITH her AS MATERIALIZED ( -- 086
  SELECT timing,p_spec->>'timezone' AS zone,(p_instant AT TIME ZONE(p_spec->>'timezone'))::date AS today
  FROM (SELECT appointment_system.provider_timing(p_spec,p_provider) AS timing) effective),
 listed AS (
  -- 086: the first instant this start may be booked, by the notice of its own hour.
  SELECT offer.*,offer.starts_at>=p_instant+make_interval(mins=>appointment_system.start_notice(her.timing,
    offer.starts_at AT TIME ZONE her.zone)) AS ahead FROM her
  CROSS JOIN LATERAL appointment_system.schedule_starts_from_windows((her.timing-'notice_bands')||'{"notice_minutes":0}'::jsonb, -- 086: no bands
   appointment_system.provider_windows((SELECT r.hours FROM appointment_system.provider_profiles r WHERE r.provider_id=p_provider),p_duration),
   p_duration,p_day,p_day::timestamp AT TIME ZONE(p_spec->>'timezone'),(p_day+1)::timestamp AT TIME ZONE(p_spec->>'timezone')) offer
  WHERE p_day BETWEEN her.today AND her.today+(her.timing->>'horizon_days')::integer-1)
 SELECT listed.starts_at,listed.ends_at,CASE
  WHEN listed.ahead -- 086
   AND EXISTS(SELECT 1 FROM appointment_system.slot_claims c JOIN appointment_system.bookings b ON b.id=c.booking_id
    WHERE c.released_at IS NULL AND c.resource_id=p_provider
     AND NOT coalesce(b.state='held' AND b.hold_expires_at<=p_instant,false)
     AND tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(listed.starts_at,listed.ends_at,'[)')) THEN 'booked'
  WHEN EXISTS(SELECT 1 FROM appointment_system.slot_claims c
    WHERE c.released_at IS NULL AND c.resource_id=p_provider AND c.closure_reason IS NOT NULL
     AND tstzrange(c.starts_at,c.ends_at,'[)') && tstzrange(listed.occupied_start,listed.occupied_end,'[)')) THEN 'closed'
  WHEN NOT listed.ahead THEN 'passed' -- 086
  WHEN EXISTS(SELECT 1 FROM appointment_system.slot_claims c
    LEFT JOIN appointment_system.bookings b ON b.id=c.booking_id
    WHERE c.released_at IS NULL AND c.resource_id=p_provider
     AND NOT coalesce(b.state='held' AND b.hold_expires_at<=p_instant,false)
     AND tstzrange(c.starts_at,c.ends_at,'[)') && tstzrange(listed.occupied_start,listed.occupied_end,'[)')) THEN 'gap'
  ELSE 'free' END
 FROM listed
$function$;
REVOKE ALL ON FUNCTION appointment_system.provider_day_starts(jsonb,text,integer,date,timestamptz) FROM PUBLIC;

-- 5. weekly_windows_valid, re-made from its running definition (041). Change, marked "086": a person's consultation hours
-- may close at 24:00, without grace minutes (nothing of the next day belongs to this window). The rest as before.
CREATE OR REPLACE FUNCTION appointment_system.weekly_windows_valid(p_windows jsonb, p_keys text[])
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
DECLARE w jsonb; e jsonb; seen jsonb:='[]'::jsonb; opening integer; closing integer; last_start integer; extra integer;
 touching integer:=CASE WHEN 'start_grace_minutes'=ANY(p_keys) THEN 1 ELSE 0 END;
BEGIN
 IF jsonb_typeof(p_windows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_windows)>28 THEN RETURN false; END IF;
 FOR w IN SELECT value FROM jsonb_array_elements(p_windows) LOOP
  IF NOT appointment_system.exact_keys(w,p_keys)
   OR NOT appointment_system.bounded_integer(w->'weekday',0,6)
   OR coalesce(w->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
   OR coalesce(w->>'end','') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
   OR NOT appointment_system.bounded_integer(coalesce(w->'start_grace_minutes','0'::jsonb),0,120)
   OR jsonb_typeof(coalesce(w->'extra_starts','[]'::jsonb))<>'array'
   OR jsonb_array_length(coalesce(w->'extra_starts','[]'::jsonb))>24 THEN RETURN false; END IF;
  opening:=extract(epoch FROM (w->>'start')::time)::integer/60;
  closing:=extract(epoch FROM (w->>'end')::time)::integer/60;
  last_start:=closing+coalesce((w->>'start_grace_minutes')::integer,0);
  -- 086: 24:00 itself is allowed, minutes past it are not.
  IF opening>=closing OR (w ? 'start_grace_minutes' AND last_start>=1440 AND NOT (closing=1440 AND last_start=1440)) THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(seen) old WHERE old->'weekday'=w->'weekday'
   AND opening<(old->>'last_start')::integer+touching AND last_start+touching>(old->>'opening')::integer) THEN RETURN false; END IF;
  seen:=seen||jsonb_build_array(jsonb_build_object('weekday',w->'weekday','opening',opening,'last_start',last_start));
  IF (SELECT count(*)<>count(DISTINCT value) FROM jsonb_array_elements(coalesce(w->'extra_starts','[]'::jsonb))) THEN RETURN false; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(coalesce(w->'extra_starts','[]'::jsonb)) LOOP
   IF jsonb_typeof(e)<>'string' OR e#>>'{}' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RETURN false; END IF;
   extra:=extract(epoch FROM (e#>>'{}')::time)::integer/60;
   IF extra<opening OR extra>last_start THEN RETURN false; END IF;
  END LOOP;
 END LOOP;
 RETURN true;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.weekly_windows_valid(jsonb,text[]) FROM PUBLIC;

-- 6. provider_windows, re-made from its running definition (043). Change, marked "086": a window closing at 24:00 runs on
-- into the next weekday's window where that one opens at 00:00, as far as it stays open, and otherwise stops at midnight.
-- Its last start is 23:59 at the latest, so 00:00 belongs to the next day alone and no start is offered twice.
CREATE OR REPLACE FUNCTION appointment_system.provider_windows(p_hours jsonb, p_duration integer)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'appointment_system', 'pg_temp'
AS $function$
 SELECT coalesce(jsonb_agg(w.item
   ||jsonb_build_object('end',lpad((greatest(w.closing-p_duration,0)/60)::text,2,'0')||':'||lpad((greatest(w.closing-p_duration,0)%60)::text,2,'0'))
   ||CASE WHEN w.closing-p_duration<0 THEN jsonb_build_object('start_grace_minutes',w.closing-p_duration+w.grace) ELSE '{}'::jsonb END
   ||CASE WHEN w.item ? 'extra_starts' THEN jsonb_build_object('extra_starts',coalesce((SELECT jsonb_agg(extra.value ORDER BY extra.position)
     FROM jsonb_array_elements(w.item->'extra_starts') WITH ORDINALITY extra(value,position)
     WHERE extract(epoch FROM (extra.value#>>'{}')::time)::integer/60+p_duration<=w.closing+w.grace),'[]'::jsonb)) ELSE '{}'::jsonb END
  ORDER BY w.position),'[]'::jsonb)
 FROM (SELECT entry.item,entry.position,
   extract(epoch FROM (entry.item->>'start')::time)::integer/60 AS opening,
   -- 086: the minute she stops, counted from this day's midnight: past 1440 only into a next day that opens at 00:00.
   CASE WHEN entry.item->>'end'='24:00' THEN least(1439+p_duration,1440+coalesce((
     SELECT max(extract(epoch FROM (following.item->>'end')::time)::integer/60) FROM jsonb_array_elements(p_hours) following(item)
     WHERE (following.item->>'weekday')::integer=((entry.item->>'weekday')::integer+1)%7 AND following.item->>'start'='00:00'),0))
    ELSE extract(epoch FROM (entry.item->>'end')::time)::integer/60 END AS closing,
   coalesce((entry.item->>'start_grace_minutes')::integer,0) AS grace
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_hours)='array' AND p_duration>=0 THEN p_hours ELSE '[]'::jsonb END)
   WITH ORDINALITY entry(item,position)) w
 WHERE w.closing-p_duration+w.grace>=w.opening
$function$;
REVOKE ALL ON FUNCTION appointment_system.provider_windows(jsonb,integer) FROM PUBLIC;
