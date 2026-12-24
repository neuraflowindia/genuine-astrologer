"""The second notice (`notice_bands`, migration 086) on a real database, all invented: the notice that counts for one start
(the vectors the browser module runs too), whose bands count for a person, and that every path which judges a start asks the
same rule: the free times, the next openings, the checkout with its last look, the staff's list of times and their moves.
What the validators and the public read say of the setting is `test_sql_joined_functions` and the settings vectors."""
import json
from copy import deepcopy
from datetime import date, datetime, timedelta
from pathlib import Path
from threading import Thread
from time import sleep
from zoneinfo import ZoneInfo

from tools.checks.sql_target import literal
from .schedule_before import BeforeMixin
from .settings_v3_cases import NIGHT, base, provider
from .sql_public_read import READER, PublicReadFixture
from .sql_settings_v3 import WEB, booking_profile
from .test_sql_staff_v3 import StaffV3Fixture

VECTORS = json.loads((Path(__file__).parent / 'fixtures/ways-to-talk/start-notices.json').read_text())['cases']
MORNING = {'start': '06:00', 'end': '07:30', 'notice_minutes': 600}
NOON = {'start': '12:00', 'end': '13:00', 'notice_minutes': 0}
KOLKATA = 'Asia/Kolkata'
NONE = {'notice_minutes': None, 'horizon_days': None, 'buffer_after_minutes': None}
# A Tuesday far enough from every clock change; the instants asked about it are given, never the clock's.
DAY = date(2027, 1, 12)
# start -> the notice that counts for it under NIGHT and an ordinary notice of 90 minutes.
STARTS = {'21:30': 90, '22:00': 1440, '23:30': 1440, '00:00': 1440, '05:30': 1440, '06:00': 90}


def all_day(end='24:00', **changes):
    return [{'weekday': day, 'start': '00:00', 'end': end, 'start_grace_minutes': 0, 'extra_starts': []} | changes for day in range(7)]


class NoticeFixture(StaffV3Fixture):
    """Asha, open day and night, 30-minute consultations at 30-minute steps, no gaps."""

    def setUp(self):
        super().setUp()
        self.document |= {'horizon_days': 30, 'notice_minutes': 90, 'buffer_after_minutes': 0}
        self.document['services'][0]['duration_minutes'] = 30
        self.fill('asha', booking_profile() | {'hours': all_day()})
        self.website()

    def website(self, *bands, own=None, **members):
        """The website's bands (none: the setting is not there) and Asha's own `timing`."""
        document = deepcopy(self.document) | members
        if bands:
            document['notice_bands'] = list(bands)
        if own:
            document['providers'][0]['timing'] = NONE | own
        self.use(document)
        self.spec = document
        return document

    def states(self, day, instant, *, spec=None, duration=30, zone=KOLKATA):
        """Local start -> state, as the free times class one day of hers at a given instant."""
        rows = self.db.value('SELECT coalesce(jsonb_agg(jsonb_build_array(to_char(starts_at AT TIME ZONE ' + literal(zone) + ",'HH24:MI'),state) "
                             "ORDER BY starts_at),'[]') FROM appointment_system.provider_day_starts(" + literal(spec or self.spec) +
                             "::jsonb,'asha'," + str(duration) + ',' + literal(str(day)) + '::date,' + literal(instant.isoformat()) + ');')
        self.assertEqual(len(dict(rows)), len(rows))
        return dict(rows)

    def offered(self, day, instant, *, spec=None, duration=30, deadline=None, zone=KOLKATA):
        """The starts the checkout, a move and the staff's list judge, at a given instant."""
        return self.db.value('SELECT coalesce(jsonb_agg(to_char(starts_at AT TIME ZONE ' + literal(zone) + ",'HH24:MI') ORDER BY starts_at),'[]') "
                             'FROM appointment_system.resource_schedule_starts(' + literal(spec or self.spec) + "::jsonb,'asha'," + str(duration) + ',' +
                             literal(str(day)) + '::date,' + literal(instant.isoformat()) + (',' + literal(deadline.isoformat()) if deadline else '') + ');')

    def free(self, local, day, instant, **options):
        """One start by both listings, which must say the same."""
        listed = self.states(day, instant, **options).get(local)
        self.assertEqual(listed == 'free', local in self.offered(day, instant, **options), (local, day, instant))
        return listed


def at(local, day=DAY, zone=KOLKATA):
    return datetime.fromisoformat(str(day) + 'T' + local).replace(tzinfo=ZoneInfo(zone))


class TheRule(NoticeFixture):
    def test_every_shared_case(self):
        answers = self.db.value("SELECT jsonb_agg(appointment_system.start_notice(c->'timing',(c->>'start')::timestamp) ORDER BY n) "
                                'FROM jsonb_array_elements(' + literal(VECTORS) + '::jsonb) WITH ORDINALITY v(c,n);')
        self.assertEqual({case['name']: answer for case, answer in zip(VECTORS, answers)},
                         {case['name']: case['notice_minutes'] for case in VECTORS})
        self.assertGreaterEqual(len(VECTORS), 21)

    def test_only_its_own_owner_may_ask_it(self):
        self.assertEqual(self.db.value("SELECT to_jsonb(ARRAY[p.provolatile::text,p.proconfig::text,coalesce(p.proacl::text,'')]) FROM pg_proc p WHERE "
                                       "p.oid='appointment_system.start_notice(jsonb,timestamp)'::regprocedure;"),
                         ['i', '{"search_path=pg_catalog, appointment_system, pg_temp"}', '{appointment_system_owner=X/appointment_system_owner}'])

    def effective(self, website=None, own=None, person='asha'):
        document = base() | ({} if website is None else {'notice_bands': website})
        document['providers'].append(provider('bina'))
        if own is not None:
            document['providers'][0]['timing'] = own
        answer = self.db.value('SELECT appointment_system.provider_timing(' + literal(document) + '::jsonb,' + literal(person) + ');')
        # Nothing but the four members ever differs from the document.
        changed = {key for key in document.keys() | answer.keys() if document.get(key) != answer.get(key)}
        self.assertLessEqual(changed, {'notice_minutes', 'horizon_days', 'buffer_after_minutes', 'notice_bands'})
        return answer['notice_minutes'], answer.get('notice_bands')

    def test_whose_bands_count(self):
        # No notice of her own: the website's notice and the website's bands, whatever else is hers.
        for own in (None, NONE, NONE | {'horizon_days': 5}, NONE | {'notice_bands': []}):
            with self.subTest(own=own):
                self.assertEqual(self.effective([NIGHT], own), (120, [NIGHT]))
                self.assertEqual(self.effective(None, own), (120, None))
        # A notice of her own, 0 too: her own bands, or none.
        for minutes in (0, 60):
            with self.subTest(minutes=minutes):
                own = NONE | {'notice_minutes': minutes}
                self.assertEqual(self.effective([NIGHT], own), (minutes, None))
                self.assertEqual(self.effective([NIGHT], own | {'notice_bands': []}), (minutes, []))
                self.assertEqual(self.effective([NIGHT], own | {'notice_bands': [NOON]}), (minutes, [NOON]))
                self.assertEqual(self.effective(None, own | {'notice_bands': [NOON]}), (minutes, [NOON]))
        # Another person, and a name nobody has, keep the website's.
        own = NONE | {'notice_minutes': 60, 'notice_bands': [NOON]}
        self.assertEqual(self.effective([NIGHT], own, 'bina'), (120, [NIGHT]))
        self.assertEqual(self.effective([NIGHT], own, 'nobody'), (120, [NIGHT]))
        # Bands without a notice of her own are refused by both validators; were they stored, they would not count.
        self.assertEqual(self.effective([NIGHT], NONE | {'notice_bands': [NOON]}), (120, [NIGHT]))


class TheMinute(NoticeFixture):
    """Every start judged to the minute, at given instants, by the two listings all paths use."""

    def test_the_six_starts(self):
        self.website(NIGHT)
        for local, notice in STARTS.items():
            for ahead in (1440, 1439, 90, 89):
                with self.subTest(start=local, ahead=ahead):
                    self.assertEqual(self.free(local, DAY, at(local) - timedelta(minutes=ahead)), 'free' if ahead >= notice else 'passed')
            # One second inside the notice is inside it.
            self.assertEqual(self.free(local, DAY, at(local) - timedelta(minutes=notice) + timedelta(seconds=1)), 'passed')

    def test_a_night_seen_from_its_evening(self):
        # Tuesday 20:00: tonight's late starts are listed as passed, never lost; after midnight they wait a day too.
        self.website(NIGHT)
        evening = at('20:00')
        tuesday, wednesday, thursday = (self.states(DAY + timedelta(days=n), evening) for n in range(3))
        self.assertEqual([len(day) for day in (tuesday, wednesday, thursday)], [48, 48, 48])
        self.assertEqual([local for local, state in tuesday.items() if state == 'free'], ['21:30'])
        self.assertEqual([local for local, state in wednesday.items() if state != 'free'],
                         ['00:00', '00:30', '01:00', '01:30', '02:00', '02:30', '03:00', '03:30', '04:00', '04:30', '05:00', '05:30'])
        self.assertEqual(set(thursday.values()), {'free'})

    def test_two_bands_that_touch(self):
        self.website(NIGHT, MORNING)
        for local, notice in {'05:30': 1440, '06:00': 600, '07:00': 600, '07:30': 90}.items():
            with self.subTest(start=local):
                self.assertEqual(self.free(local, DAY, at(local) - timedelta(minutes=notice)), 'free')
                self.assertEqual(self.free(local, DAY, at(local) - timedelta(minutes=notice - 1)), 'passed')

    def test_a_band_with_a_shorter_notice(self):
        self.website(NOON, notice_minutes=300)
        self.assertEqual(self.free('12:30', DAY, at('12:30')), 'free')
        self.assertEqual(self.free('12:30', DAY, at('12:30') + timedelta(seconds=1)), 'passed')
        self.assertEqual(self.free('13:00', DAY, at('13:00') - timedelta(minutes=299)), 'passed')
        self.assertEqual(self.free('11:30', DAY, at('11:30') - timedelta(minutes=300)), 'free')

    def test_her_own_notice_against_the_website_s_bands(self):
        hour_ahead = at('23:30') - timedelta(minutes=60)
        self.website(NIGHT)
        self.assertEqual(self.free('23:30', DAY, hour_ahead), 'passed')
        self.website(NIGHT, own={'notice_minutes': 60})
        self.assertEqual(self.free('23:30', DAY, hour_ahead), 'free')
        self.assertEqual(self.free('23:30', DAY, hour_ahead + timedelta(minutes=1)), 'passed')
        self.website(NIGHT, own={'notice_minutes': 60, 'notice_bands': [{'start': '23:00', 'end': '00:00', 'notice_minutes': 600}]})
        self.assertEqual(self.free('23:30', DAY, hour_ahead), 'passed')
        self.assertEqual(self.free('23:30', DAY, at('23:30') - timedelta(minutes=600)), 'free')
        self.assertEqual(self.free('22:30', DAY, at('22:30') - timedelta(minutes=60)), 'free')
        self.assertEqual(self.free('00:00', DAY, at('00:00') - timedelta(minutes=60)), 'free')

    def test_the_older_move_rule_s_last_day_is_held_to_the_band_too(self):
        # A deadline lifts the booking window, never the notice.
        self.website(NIGHT)
        deadline = at('23:30')
        self.assertIn('23:30', self.offered(DAY, at('23:30') - timedelta(minutes=1440), deadline=deadline))
        self.assertNotIn('23:30', self.offered(DAY, at('23:30') - timedelta(minutes=1439), deadline=deadline))
        self.assertIn('21:30', self.offered(DAY, at('21:30') - timedelta(minutes=90), deadline=deadline))

    def test_a_clock_change(self):
        """New York: 14 March 2027 has no 02:00-03:00, 7 November 2027 has 01:00-02:00 twice (the second is offered). The
        notice is real time, the band the clock's: a whole day before 03:00 on the short day is 02:00 the day before."""
        zone = 'America/New_York'
        spring, autumn = date(2027, 3, 14), date(2027, 11, 7)
        document = self.website({'start': '01:00', 'end': '03:30', 'notice_minutes': 1440}, timezone=zone)
        options = {'spec': document, 'zone': zone}
        early = datetime(2027, 3, 13, 5, tzinfo=ZoneInfo('UTC'))
        # 01:30 would end at 02:00, which that night does not have: left out, as it always was.
        self.assertEqual([local for local in self.states(spring, early, **options) if '01:00' <= local < '04:00'], ['01:00', '03:00', '03:30'])
        before = at('02:00', spring - timedelta(days=1), zone)
        self.assertEqual(self.free('03:00', spring, before, **options), 'free')
        self.assertEqual(self.free('03:00', spring, before + timedelta(minutes=1), **options), 'passed')
        self.assertEqual(self.free('03:30', spring, datetime(2027, 3, 14, 6, tzinfo=ZoneInfo('UTC')), **options), 'free')
        # 01:30 that comes twice: listed once, at 06:30 UTC, its day counted back from there.
        second = datetime(2027, 11, 7, 6, 30, tzinfo=ZoneInfo('UTC'))
        self.assertEqual(self.free('01:30', autumn, second - timedelta(minutes=1440), **options), 'free')
        self.assertEqual(self.free('01:30', autumn, second - timedelta(minutes=1439), **options), 'passed')
        listed = self.states(autumn, second - timedelta(days=2), **options)
        self.assertEqual((len(listed), listed['01:00'], listed['01:30'], listed['02:00']), (48, 'free', 'free', 'free'))


class EveryPath(NoticeFixture):
    """The same rule on the real clock: a band's notice one minute inside, or one minute outside, the time that is left."""

    def left(self, local, day):
        """Whole minutes until a start."""
        start = datetime.fromisoformat(self.at(local, day))
        return int(float(self.db.scalar('SELECT extract(epoch FROM ' + literal(start.isoformat()) + '::timestamptz-clock_timestamp())/60;')))

    def band(self, minutes):
        return {'start': '22:00', 'end': '06:00', 'notice_minutes': minutes}

    def test_the_free_times_the_checkout_and_the_range_agree(self):
        for local in ('22:00', '23:30', '00:00', '05:30'):
            left = self.left(local, self.day)
            for minutes, free in ((left - 1, True), (left + 1, False)):
                with self.subTest(start=local, free=free):
                    self.website(self.band(minutes))
                    self.assertEqual(local in self.local_starts(self.available()), free)
                    ranged = self.db.value('SELECT appointment_system.available_times_range(' + literal('asha-first') + ',' + literal(str(self.day)) +
                                           '::date,1,1);', role=WEB)['days'][0]
                    self.assertEqual(ranged['slots'], self.available()['slots'])
                    draft = self.draft(start=self.at(local))
                    if free:
                        self.assertEqual(self.reserve(draft)['code'], 'reserved')
                        self.db.sql('TRUNCATE appointment_system.checkout_contexts CASCADE;')
                    else:
                        self.refused_booking(draft, 'time_unavailable')
        for local in ('21:30', '06:00'):
            self.website(self.band(10080))
            self.assertIn(local, self.local_starts(self.available()))
            self.assertEqual(self.reserve(self.draft(start=self.at(local)))['code'], 'reserved')

    def test_a_move_into_the_night_and_the_staff_s_list_of_times(self):
        booking = self.confirmed(start=self.at('12:00'))
        night, left = self.at('23:30'), self.left('23:30', self.day)

        def listed():
            answer = self.staff('studio_move_times', booking['claim'])
            self.assertEqual(answer['code'], 'ok', answer)
            return {datetime.fromisoformat(item['starts_at']) for item in answer['times']}
        self.website(self.band(left + 1))
        self.assertNotIn(datetime.fromisoformat(night), listed())
        self.assertIn(datetime.fromisoformat(self.at('21:30')), listed())
        self.assertEqual(self.move(booking, '23:30'), {'code': 'time_unavailable'})
        self.website(self.band(left - 1))
        self.assertIn(datetime.fromisoformat(night), listed())
        self.assertEqual(self.move(booking, '23:30')['code'], 'rescheduled')
        # Out of the night again: the day's own notice.
        self.website(self.band(10080))
        self.assertEqual(self.move(booking, '21:30', revision=2)['code'], 'rescheduled')

    def test_a_booked_night_start_inside_its_notice_is_not_called_taken(self):
        self.confirmed(start=self.at('23:30'))
        self.assertEqual(self.local_starts({'slots': [{'starts_at': item} for item in self.available()['taken']]}), ['23:30'])
        self.website(self.band(self.left('23:30', self.day) + 1))
        answer = self.available()
        self.assertEqual((answer['taken'], '21:30' in self.local_starts(answer)), ([], True))

    def test_a_day_wholly_inside_its_bands_is_passed(self):
        self.website({'start': '06:00', 'end': '22:00', 'notice_minutes': 10080}, {'start': '22:00', 'end': '06:00', 'notice_minutes': 10080})
        self.assertEqual((self.available()['day'], self.available()['slots']), ('passed', []))

    def test_the_checkout_s_last_look_after_a_wait(self):
        """The notice runs out while the checkout waits for the time's lock. A website's own minute is moved to the coming
        seconds by an invented zone, so the test never waits for the clock's."""
        for minutes, code in ((0, 'time_unavailable'), (-60, 'reserved')):
            with self.subTest(code=code):
                now = datetime.fromisoformat(self.db.scalar("SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS');"))
                turn = now + timedelta(seconds=6)
                zone = '<X>-00:00:%02d' % ((60 - turn.second) % 60)
                start = (turn + timedelta(days=2)).replace(microsecond=0)
                local = (start + timedelta(seconds=(60 - turn.second) % 60))
                self.assertEqual(local.second, 0)
                self.fill('asha', booking_profile() | {'hours': all_day('23:59', extra_starts=[local.strftime('%H:%M')])})
                opens = local.replace(second=0)
                band = {'start': opens.strftime('%H:%M'), 'end': (opens + timedelta(minutes=1)).strftime('%H:%M'), 'notice_minutes': 2880 + minutes}
                self.website(band, timezone=zone)
                draft = self.draft(start=start.isoformat() + '+00:00')
                self.assertEqual(self.admit(draft), 'pending')
                locks = ';'.join('SELECT pg_advisory_xact_lock(82178,(' + literal(str(start.date() + timedelta(days=n))) + "::date-'1970-01-01'::date))" for n in (-1, 0, 1))
                holder = Thread(target=lambda: self.db.sql('BEGIN;' + locks + ';SELECT pg_sleep(8);COMMIT;'))
                holder.start()
                self.addCleanup(holder.join)
                for _ in range(50):
                    if self.db.scalar("SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND classid=82178 AND granted;") != '0':
                        break
                    sleep(0.05)
                # Still free for the first look: only the wait can take it away.
                self.assertIn(start.strftime('%H:%M'), self.local_starts(self.available(day=start.date()), 'UTC'))
                answer = self.reserve(draft, admitted=True)
                holder.join()
                self.assertEqual(answer['code'], code)
                self.assertEqual(self.outcome(draft), 'rejected' if code == 'time_unavailable' else 'committed')
                self.db.sql('TRUNCATE appointment_system.checkout_contexts CASCADE;')


class Openings(NoticeFixture, PublicReadFixture):
    def test_the_next_openings(self):
        """Every start is night and a week away, but one half hour: that is the first opening."""
        self.website({'start': '15:30', 'end': '15:00', 'notice_minutes': 10080})
        self.db.sql('SELECT appointment_system.refresh_public_read();')
        openings = self.db.value('SELECT appointment_system.public_openings();', role=READER)['providers']['asha']
        self.assertEqual([item['time'] for item in openings], ['15:00'] * 3)
        self.website()
        openings = self.db.value('SELECT appointment_system.public_openings();', role=READER)['providers']['asha']
        self.assertNotEqual([item['time'] for item in openings], ['15:00'] * 3)


class NothingSet(BeforeMixin, NoticeFixture):
    """A website without bands: what 001-084 answered, on every question asked here."""

    def test_the_person_s_values(self):
        cases = []
        for own in (None, NONE, NONE | {'notice_minutes': 0}, NONE | {'notice_minutes': 45, 'horizon_days': 3}, NONE | {'buffer_after_minutes': 30},
                    NONE | {'notice_minutes': '30'}, {}, None):
            document = base()
            document['providers'].append(provider('bina', timing=NONE | {'notice_minutes': 10}))
            if own is not None:
                document['providers'][0]['timing'] = own
            cases += [{'spec': document, 'who': who} for who in ('asha', 'bina', 'nobody', '')]
        cases += [{'spec': spec, 'who': 'asha'} for spec in ({}, {'providers': None}, {'providers': []}, {'providers': [{}]}, [], None)]
        self.same("AT.provider_timing(c.value->'spec',c.value->>'who')", cases)

    def test_every_start_of_many_days(self):
        # A booking, a hold and a day off give the listing something to say beside `free` and `passed`.
        self.confirmed(start=self.at('12:00'))
        self.reserve(self.draft(start=self.at('15:00')))
        self.leave('asha', self.at('17:00'), self.at('18:15'))
        today = self.local_day(0)
        now = datetime.fromisoformat(self.db.scalar('SELECT to_jsonb(clock_timestamp())#>>\'{}\';'))
        cases = []
        for timezone in (KOLKATA, 'America/New_York', 'Pacific/Auckland'):
            for notice, own in ((0, None), (120, None), (120, NONE | {'notice_minutes': 2880}), (10080, NONE | {'horizon_days': 4})):
                spec = {key: self.spec[key] for key in self.spec} | {'timezone': timezone, 'notice_minutes': notice, 'buffer_after_minutes': 10}
                spec['providers'] = [provider(**({'timing': own} if own else {}))]
                cases += [{'spec': spec, 'day': str(today + timedelta(days=days)), 'long': long, 'now': (now + timedelta(hours=hours)).isoformat(),
                           'last': last}
                          for days in (-1, 0, 1, 2, 3, 30) for long in (30, 45, 90, 480) for hours in (0, 30)
                          for last in (None, (now + timedelta(days=3)).isoformat())]
        self.assertGreater(len(cases), 1000)
        for name, end, extra in (('hours', '23:30', []), ('evening', '23:59', ['23:50', '00:10'])):
            with self.subTest(hours=name):
                self.fill('asha', booking_profile() | {'hours': all_day(end, start_grace_minutes=0, extra_starts=extra)})
                told = self.same("SELECT jsonb_agg(to_jsonb(o)) FROM AT.provider_day_starts(c.value->'spec','asha',(c.value->>'long')::integer,"
                                 "(c.value->>'day')::date,(c.value->>'now')::timestamptz) o", cases)
                self.assertGreater(told['answers'], 100)
                told = self.same("SELECT jsonb_agg(to_jsonb(o)) FROM AT.resource_schedule_starts(c.value->'spec','asha',(c.value->>'long')::integer,"
                                 "(c.value->>'day')::date,(c.value->>'now')::timestamptz,(c.value->>'last')::timestamptz) o", cases)
                self.assertGreater(told['answers'], 100)
