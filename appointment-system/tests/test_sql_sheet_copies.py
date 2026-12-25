"""A copy for a Google Sheet is queued only where the website has that sheet (092, 2.0.0-rc.4).

Three proofs, each on invented bookings and enquiries:
- one booking walked through everything that queued a copy (confirmed, its meeting made, moved, cancelled) on a website with
  both sheets, with one and with none: only the copies of the sheets it has not are missing, nothing else differs;
- the same for an enquiry;
- the upgrade: copies in every state, queued as 001-091 queue them, before and after 092's own file runs.
"""
from pathlib import Path
from uuid import uuid4

from tools.checks.sql_target import literal
from .plug_fixtures import CLIENT
from .sql_settings_v3 import SettingsV3Fixture
from .sql_store import IsolatedStore
from .test_sql_interests_v3 import InterestV3Fixture
from .test_sql_staff import ORIGIN, StaffFixture

SHEETS = ('client_sheet', 'agency_sheet')
MIGRATION = Path(__file__).resolve().parents[1] / 'engine/appointment_system/migrations/092_sheet_copies.sql'
WAITING = ('pending', 'processing', 'retry_wait', 'delivery_unknown', 'needs_review')
ENDED = ('completed', 'failed', 'suppressed')
CLAIM = ("lease_token=CASE WHEN {0}='processing' THEN gen_random_uuid() END,"
         "lease_expires_at=CASE WHEN {0}='processing' THEN clock_timestamp()+interval '60 seconds' END,"
         'attempts=1,claim_installation=gen_random_uuid(),claim_generation=gen_random_uuid(),claim_release=repeat(\'a\',64),claim_contract=1')


def without(fixture, *names):
    """The website has none of these sheets."""
    fixture.db.sql('DELETE FROM appointment_system.google_resources WHERE resource IN (' + ','.join(map(literal, names)) + ');')


def upgraded(fixture, before, answer):
    """092's own file on the tables as 001-091 leave them, after `before`; what `answer` reads then. Nothing is kept."""
    return fixture.db.value(
        'BEGIN;DROP TRIGGER queue_sheet_copy ON appointment_system.delivery_jobs;'
        'DROP TRIGGER queue_sheet_copy ON appointment_system.enquiry_delivery_jobs;DROP FUNCTION appointment_system.queue_sheet_copy();'
        + before + MIGRATION.read_text() + 'RESET ROLE;' + answer + 'ROLLBACK;')


class BookingCopies(StaffFixture):
    def setUp(self):
        super().setUp()
        self.name_calendar()
        self.db.scalar("SELECT appointment_system.provision_login('abs_worker','worker');")
        self.worker = IsolatedStore(self.db, 'abs_worker')

    def walk(self, start, move_to):
        """Everything queued for one booking on its way, as (kind, recipient, revision, event)."""
        booking = self.confirmed(start=start)
        job = self.worker.claim_google_delivery('calendar')
        event = self.db.scalar('SELECT appointment_system.calendar_event_identity(id,revision,calendar_protocol) FROM '
                               'appointment_system.bookings WHERE id=' + literal(booking['booking']) + ';')
        self.assertTrue(self.worker.finish_google_delivery(job, 'done', provider=event, meet='https://meet.google.com/abc-defg-hij'))
        self.assertEqual(self.move(booking, move_to)['code'], 'rescheduled')
        self.assertEqual(self.staff.studio_appointment_cancel(self.session, CLIENT, ORIGIN, uuid4(), booking['claim'], 2,
                                                              'Synthetic cancellation')['code'], 'cancelled')
        return [tuple(row) for row in self.db.value(
            "SELECT jsonb_agg(jsonb_build_array(kind,recipient_role,booking_revision,event_key) ORDER BY kind,recipient_role,"
            'booking_revision,event_key) FROM appointment_system.delivery_jobs WHERE booking_id=' + literal(booking['booking']) + ';')]

    def copies(self, *names):
        return {('sheet_booking', name, revision, event) for name in names
                for revision, event in ((1, ''), (1, 'meeting-ready'), (2, ''), (3, ''))}

    def test_only_the_copies_of_missing_sheets_are_missing(self):
        both = self.walk(self.starts[0], self.starts[1])
        self.assertEqual({row for row in both if row[0] == 'sheet_booking'}, self.copies(*SHEETS))
        for missing in (SHEETS, SHEETS[:1], SHEETS[1:]):
            with self.subTest(missing=missing):
                self.setUp()  # the same website with no booking yet
                without(self, *missing)
                walked = self.walk(self.starts[0], self.starts[1])
                self.assertEqual(walked, [row for row in both if row not in self.copies(*missing)])

    def test_a_sheet_whose_approval_was_never_given_still_gets_its_copies(self):
        self.assertEqual(self.db.scalar("SELECT count(*) FROM appointment_system.google_resources WHERE resource LIKE '%_sheet' "
                                        'AND grant_id IS NULL;'), '2')
        self.confirmed()
        self.assertEqual(self.db.scalar("SELECT string_agg(recipient_role||' '||state,', ' ORDER BY recipient_role) FROM "
                                        "appointment_system.delivery_jobs WHERE kind='sheet_booking';"),
                         'agency_sheet pending, client_sheet pending')

    def test_a_website_without_sheets_leaves_the_worker_nothing_to_do_and_no_attention(self):
        without(self, *SHEETS)
        self.confirmed()
        job = self.worker.claim_google_delivery('calendar')
        event = self.db.scalar('SELECT appointment_system.calendar_event_identity(id,revision,calendar_protocol) FROM '
                               'appointment_system.bookings;')
        self.assertTrue(self.worker.finish_google_delivery(job, 'done', provider=event, meet='https://meet.google.com/abc-defg-hij'))
        self.assertEqual(self.due(), '0')
        self.assertIsNone(self.worker.claim_google_delivery('client_sheet'))

    def due(self):
        return self.db.scalar("SELECT count(*) FROM appointment_system.recovery_due_work WHERE lane='booking_records';")

    def test_the_upgrade_closes_the_copies_that_wait_for_a_missing_sheet(self):
        """One copy for each sheet in every state, on one booking, whose emails and calendar event wait too."""
        booking = literal(self.confirmed()['booking'])
        states = WAITING + ENDED
        copies = ("DELETE FROM appointment_system.delivery_jobs WHERE kind='sheet_booking';"
                  'INSERT INTO appointment_system.delivery_jobs(id,booking_id,kind,recipient_role,booking_revision,state) SELECT '
                  "gen_random_uuid()," + booking + ",'sheet_booking',sheet,place,'pending' FROM unnest(ARRAY['client_sheet','agency_sheet']) sheet,"
                  'generate_series(1,' + str(len(states)) + ') place;'
                  'UPDATE appointment_system.delivery_jobs j SET state=s.state,' + CLAIM.format('s.state') + ' FROM unnest(ARRAY[' +
                  ','.join(map(literal, states)) + "]) WITH ORDINALITY s(state,place) WHERE j.kind='sheet_booking' AND j.booking_revision=s.place;")
        rows = ("SELECT jsonb_agg(jsonb_build_array(kind,recipient_role,state,last_error_code,lease_token IS NULL) ORDER BY kind,recipient_role,"
                'booking_revision,event_key) FROM appointment_system.delivery_jobs;')
        others = self.db.value(rows.replace('delivery_jobs;', "delivery_jobs WHERE kind<>'sheet_booking';"))
        self.assertTrue(others)
        for missing in ((), SHEETS[:1], SHEETS[1:], SHEETS):
            with self.subTest(missing=missing):
                SettingsV3Fixture.sheets(self)
                if missing:
                    without(self, *missing)
                after = upgraded(self, copies, rows)
                self.assertEqual([row for row in after if row[0] != 'sheet_booking'], others)
                for sheet in SHEETS:
                    expected = [['sheet_booking', sheet, 'suppressed', 'sheet_absent', True] if sheet in missing and state in WAITING else
                                ['sheet_booking', sheet, state, None, state != 'processing'] for state in states]
                    self.assertEqual([row for row in after if row[:2] == ['sheet_booking', sheet]], expected)

    def test_nobody_but_the_database_reaches_the_rule(self):
        for role in ('appointment_system_web', 'abs_worker', 'abs_company'):
            self.assertEqual(self.db.scalar("SELECT has_function_privilege(" + literal(role) +
                                            ",'appointment_system.queue_sheet_copy()','EXECUTE');"), 'f')


class EnquiryCopies(InterestV3Fixture):
    def kinds(self):
        request = self.request()
        self.assertEqual(self.db.value(self.statement(request), role='appointment_system_web')['state'], 'received')
        return set(self.db.value('SELECT jsonb_agg(kind) FROM appointment_system.enquiry_delivery_jobs WHERE request_id=' +
                                 literal(request['id']) + ';') or [])

    def test_only_the_copies_of_missing_sheets_are_missing(self):
        both = self.kinds()
        self.assertLessEqual(set(SHEETS), both)
        for missing in (SHEETS, SHEETS[:1], SHEETS[1:]):
            with self.subTest(missing=missing):
                self.clear(); self.mail()
                self.sheets()
                without(self, *missing)
                self.assertEqual(self.kinds(), both - set(missing))

    def test_the_upgrade_closes_the_copies_that_wait_for_a_missing_sheet(self):
        request = self.request()
        self.assertEqual(self.db.value(self.statement(request), role='appointment_system_web')['state'], 'received')
        others = self.db.value("SELECT jsonb_agg(jsonb_build_array(kind,state) ORDER BY kind) FROM appointment_system.enquiry_delivery_jobs "
                               "WHERE kind NOT IN ('client_sheet','agency_sheet');")
        rows = ("SELECT jsonb_object_agg(kind,jsonb_build_array(state,last_error_code,lease_token IS NULL)) FROM "
                'appointment_system.enquiry_delivery_jobs;')
        for missing in ((), SHEETS[:1], SHEETS):
            self.sheets()
            if missing:
                without(self, *missing)
            for state in WAITING + ENDED:
                with self.subTest(missing=missing, state=state):
                    after = upgraded(self, 'UPDATE appointment_system.enquiry_delivery_jobs SET state=' + literal(state) + ',' +
                                     CLAIM.format(literal(state)) + " WHERE kind IN ('client_sheet','agency_sheet');", rows)
                    for sheet in SHEETS:
                        self.assertEqual(after.pop(sheet), ['suppressed', 'sheet_absent', True] if sheet in missing and state in WAITING
                                         else [state, None, state != 'processing'])
                    self.assertEqual(sorted([kind, row[0]] for kind, row in after.items()), others or [])
