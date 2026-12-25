-- 2.0.0-rc.4: a booking or an enquiry waits to be copied into a Google Sheet only where the website has that sheet.
--
-- Every confirmed, moved, corrected or cancelled booking, and every enquiry, queued two copies: one for the client's
-- spreadsheet, one for the team's. A website made on version 2 has neither, and no command gives it one
-- (docs/format-3-meet.md), so its copies waited for ever: the worker met `google_connection_unavailable` again and again, its
-- health stayed on "attention", nothing was ever old enough to be erased, and once a person's calendar was connected each copy
-- failed sixty times and asked for attention.
--
-- A website has a sheet when `google_resources` holds that sheet's row (`client_sheet`, `agency_sheet`): the move from version
-- 1.x brings the rows along, before Google's approval is renewed. Such a website is exactly as before, whatever the state of its
-- approval: its copies are queued and wait for it.
--
-- One rule where the copies are queued, so that no function that queues them had to be re-made: whatever else it queues
-- (emails, the calendar) goes on as it was. No table, column, grant, timer or schedule is added.
SET LOCAL ROLE appointment_system_owner;

-- queue_sheet_copy(column): before a copy is queued; the argument names the column that holds the sheet's name. None is
-- queued for a sheet the website does not have.
CREATE FUNCTION appointment_system.queue_sheet_copy() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','appointment_system','pg_temp'
AS $function$
BEGIN
 IF EXISTS(SELECT 1 FROM appointment_system.google_resources WHERE resource=to_jsonb(NEW)->>TG_ARGV[0]) THEN RETURN NEW; END IF;
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION appointment_system.queue_sheet_copy() FROM PUBLIC;
-- Their name puts them before the tables' other triggers, which never see a copy that is not queued.
CREATE TRIGGER queue_sheet_copy BEFORE INSERT ON appointment_system.delivery_jobs
 FOR EACH ROW WHEN (NEW.kind='sheet_booking') EXECUTE FUNCTION appointment_system.queue_sheet_copy('recipient_role');
CREATE TRIGGER queue_sheet_copy BEFORE INSERT ON appointment_system.enquiry_delivery_jobs
 FOR EACH ROW WHEN (NEW.kind IN ('client_sheet','agency_sheet')) EXECUTE FUNCTION appointment_system.queue_sheet_copy('kind');

-- The copies that already wait for a sheet the website does not have are closed. Nothing of the booking or the enquiry
-- changes, and a copy that was written stays as it is.
UPDATE appointment_system.delivery_jobs j SET state='suppressed',last_error_code='sheet_absent',lease_token=NULL,lease_expires_at=NULL
 WHERE j.kind='sheet_booking' AND j.state IN ('pending','processing','retry_wait','delivery_unknown','needs_review')
  AND NOT EXISTS(SELECT 1 FROM appointment_system.google_resources r WHERE r.resource=j.recipient_role);
UPDATE appointment_system.enquiry_delivery_jobs j SET state='suppressed',last_error_code='sheet_absent',lease_token=NULL,lease_expires_at=NULL
 WHERE j.kind IN ('client_sheet','agency_sheet') AND j.state IN ('pending','processing','retry_wait','delivery_unknown','needs_review')
  AND NOT EXISTS(SELECT 1 FROM appointment_system.google_resources r WHERE r.resource=j.kind);
