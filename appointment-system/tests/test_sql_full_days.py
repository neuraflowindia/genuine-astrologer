"""Hours that close at 24:00 (migration 086) on a real database, all invented: who may save them, which starts they give for
every length, that a consultation runs past midnight only into a day that opens at 00:00, that no start is offered twice or
lost, and that whatever runs past midnight still closes the next day's first starts. The starts are worked out a second time
here, in Python, from the hours alone."""
from datetime import date, datetime, timedelta
from random import Random
from zoneinfo import ZoneInfo

from tools.checks.sql_target import literal
from .schedule_before import BeforeMixin
from .settings_v3_cases import NIGHT, base
from .sql_public_read import PublicReadFixture
from .sql_settings_v3 import WEB, booking_profile, full_profile
from .test_sql_start_notice import DAY, KOLKATA, NoticeFixture, all_day, at

HALF_HOURS = ['%02d:%02d' % divmod(minute, 60) for minute in range(0, 1440, 30)]


def window(weekday, start, end, **changes):
    return {'weekday': weekday, 'start': start, 'end': end, 'start_grace_minutes': 0, 'extra_starts': []} | changes


def minute(clock):
    return int(clock[:2]) * 60 + int(clock[3:])


def expected(hours, duration, day, step=30, zone=KOLKATA):
    """Her starts on one day, as the rule says it (docs/format-3-booking.md, "Hours round the clock"): from each window's
    opening in steps, and its extra starts, while the consultation ends by the closing time and its grace; after a closing
    time of 24:00 also while it ends inside the next day's window, where that opens at 00:00. Never a time or an end that
    the day's clocks skip."""
    weekday, found = day.weekday(), set()
    for item in (entry for entry in hours if entry['weekday'] == weekday):
        stops = minute(item['end']) + item['start_grace_minutes']
        if item['end'] == '24:00':
            stops += max([minute(entry['end']) for entry in hours if entry['weekday'] == (weekday + 1) % 7 and entry['start'] == '00:00'], default=0)
        wanted = [*range(minute(item['start']), 1440, step), *map(minute, item['extra_starts'])]
        found |= {start for start in wanted if start + duration <= stops}
    kept, utc = [], ZoneInfo('UTC')
    for start in sorted(found):
        local = datetime.combine(day, datetime.min.time()) + timedelta(minutes=start)
        instant = local.replace(tzinfo=ZoneInfo(zone), fold=1).astimezone(utc)
        back = [(instant + timedelta(minutes=extra)).astimezone(ZoneInfo(zone)).replace(tzinfo=None, fold=0) for extra in (0, duration)]
        if back == [local, local + timedelta(minutes=duration)]:
            kept.append(local.strftime('%H:%M'))
    return kept


class FullDayFixture(NoticeFixture):
    def open(self, hours, **members):
        self.hours = hours
        self.fill('asha', booking_profile() | {'hours': hours})
        return self.website(**members)

    def listed(self, day, duration, **options):
        """The free times' list of one day, long before it, after proving that the checkout's and the moves' is the same."""
        early = at('00:00', DAY - timedelta(days=3))
        states = self.states(day, early, duration=duration, **options)
        self.assertEqual(self.offered(day, early, duration=duration, **options), [local for local, state in states.items()])
        return list(states)


class WhoMaySave(FullDayFixture, PublicReadFixture):
    def valid(self, *hours, member='hours'):
        return self.db.scalar('SELECT appointment_system.provider_profile_valid(' + literal(full_profile() | {member: list(hours)}) + '::jsonb);') == 't'

    def test_24_00_is_a_closing_time_and_nothing_goes_past_it(self):
        self.assertTrue(self.valid(*all_day()))
        self.assertTrue(self.valid(window(0, '20:00', '24:00', extra_starts=['23:59'])))
        self.assertTrue(self.valid(window(0, '20:00', '24:00'), window(1, '00:00', '02:00')))
        for label, hours in {'grace past midnight': [window(0, '20:00', '24:00', start_grace_minutes=1)],
                             'grace up to midnight': [window(0, '20:00', '23:50', start_grace_minutes=10)],
                             'grace over midnight': [window(0, '20:00', '23:50', start_grace_minutes=30)],
                             'a start at 24:00': [window(0, '24:00', '24:00')],
                             'past 24:00': [window(0, '20:00', '24:01')],
                             'over midnight': [window(0, '20:00', '02:00')],
                             'an extra start at 24:00': [window(0, '20:00', '24:00', extra_starts=['24:00'])],
                             'inside the whole day': [window(0, '00:00', '24:00'), window(0, '10:00', '11:00')],
                             'touching the evening': [window(0, '18:00', '20:00'), window(0, '20:00', '24:00')],
                             'two evenings': [window(0, '18:00', '24:00'), window(0, '20:00', '24:00')]}.items():
            with self.subTest(refused=label):
                self.assertFalse(self.valid(*hours))

    def test_her_own_save_and_the_read(self):
        self.assertIs(self.save_profile(booking_profile() | {'hours': all_day()})['saved'], True)
        self.assertEqual(self.provider('asha')['hours'], [{'weekday': day, 'start': '00:00', 'end': '24:00'} for day in range(7)])
        self.refused('P0422', 'invalid provider profile', self.profile_statement(booking_profile() | {'hours': all_day(start_grace_minutes=5)}))

    def test_the_hours_somebody_can_be_reached_are_as_they_were(self):
        reached = [{'weekday': 0, 'start': '10:00', 'end': '12:00'}, {'weekday': 0, 'start': '12:00', 'end': '24:00'}]
        self.assertTrue(self.valid(*reached, member='contact_hours'))


class RoundTheClock(FullDayFixture):
    def test_forty_eight_starts_of_every_length(self):
        for duration in (30, 45, 60, 90):
            with self.subTest(duration=duration):
                self.open(all_day())
                week = [(day, local) for day in (DAY + timedelta(days=n) for n in range(8)) for local in self.listed(day, duration)]
                self.assertEqual(week, [(DAY + timedelta(days=n), local) for n in range(8) for local in HALF_HOURS])
                # Over the days too: every half hour once.
                starts = [at(local, day) for day, local in week]
                self.assertEqual({later - earlier for earlier, later in zip(starts, starts[1:])}, {timedelta(minutes=30)})

    def test_the_answer_a_page_gets(self):
        for duration in (30, 90):
            with self.subTest(duration=duration):
                self.document['services'][0]['duration_minutes'] = duration
                self.open(all_day())
                # From the day after tomorrow: late in the evening the notice already takes tomorrow's first starts.
                days = self.db.value('SELECT appointment_system.available_times_range(' + literal('asha-first') + ',' + literal(str(self.local_day(2))) +
                                     '::date,28,1);', role=WEB)['days']
                starts = [datetime.fromisoformat(slot['starts_at']) for day in days for slot in day['slots']]
                self.assertEqual((len(starts), len(set(starts))), (28 * 48, 28 * 48))
                self.assertEqual({len(day['slots']) for day in days}, {48})

    def test_the_next_day_decides_how_late_she_starts(self):
        """Tuesday closes at 24:00; the last start of each length for each kind of Wednesday."""
        cases = {'closed': ([], {30: '23:30', 45: '23:00', 60: '23:00', 90: '22:30'}),
                 'opens at 09:00': ([window(2, '09:00', '18:00')], {30: '23:30', 45: '23:00', 60: '23:00', 90: '22:30'}),
                 'opens at 00:01': ([window(2, '00:01', '18:00')], {30: '23:30', 60: '23:00', 90: '22:30'}),
                 'open until 00:30': ([window(2, '00:00', '00:30')], {30: '23:30', 45: '23:30', 60: '23:30', 90: '23:00'}),
                 'open until 01:00, and again later': ([window(2, '12:00', '18:00'), window(2, '00:00', '01:00')], {60: '23:30', 90: '23:30', 120: '23:00'}),
                 'open all day': ([window(2, '00:00', '24:00')], {30: '23:30', 90: '23:30', 480: '23:30'})}
        for label, (wednesday, last) in cases.items():
            self.open([window(1, '20:00', '24:00'), *wednesday])
            for duration, local in last.items():
                with self.subTest(wednesday=label, duration=duration):
                    evening = self.listed(DAY, duration)
                    if duration < 480:
                        self.assertEqual((evening[0], evening[-1]), ('20:00', local))
                    self.assertEqual(evening, expected(self.hours, duration, DAY))

    def test_sunday_runs_into_monday(self):
        self.open([window(6, '22:00', '24:00'), window(0, '00:00', '02:00')])
        sunday = DAY + timedelta(days=5)
        self.assertEqual((sunday.weekday(), self.listed(sunday, 60)), (6, ['22:00', '22:30', '23:00', '23:30']))
        self.assertEqual(self.listed(sunday + timedelta(days=1), 60), ['00:00', '00:30', '01:00'])

    def test_midnight_belongs_to_the_next_day_alone(self):
        for step, first in ((5, 288), (15, 96), (120, 12)):
            with self.subTest(step=step):
                self.open(all_day(), slot_step_minutes=step)
                self.assertEqual(self.listed(DAY, 30), [local for local in expected(self.hours, 30, DAY, step)])
                self.assertEqual(len(self.listed(DAY, 30)), first)
        # An odd opening time and an extra start in the last minutes.
        self.open([window(1, '23:20', '24:00', extra_starts=['23:59']), window(2, '00:00', '03:00')])
        self.assertEqual(self.listed(DAY, 30), ['23:20', '23:50', '23:59'])
        self.open([window(1, '23:20', '24:00', extra_starts=['23:59'])])
        self.assertEqual(self.listed(DAY, 30), ['23:20'])

    def test_any_week_is_what_the_rule_says(self):
        chance = Random(86)
        ends = ['24:00', '24:00', '23:59', '23:30', '18:00', '02:10']
        for _ in range(25):
            hours = []
            for weekday in range(7):
                if chance.random() < .2:
                    continue
                start, end = chance.choice(['00:00', '00:00', '00:20', '01:00']), chance.choice(ends)
                hours.append(window(weekday, start, end, extra_starts=sorted(chance.sample(['01:55', '02:05'], chance.randint(0, 2)))))
                if end == '02:10' and chance.random() < .7:
                    hours.append(window(weekday, '21:15', '24:00', extra_starts=chance.choice([[], ['23:40']])))
            chance.shuffle(hours)
            self.assertEqual(self.db.scalar('SELECT appointment_system.weekly_windows_valid(' + literal(hours) +
                                            "::jsonb,ARRAY['weekday','start','end','start_grace_minutes','extra_starts']);"), 't')
            self.open(hours)
            for duration in chance.sample([30, 45, 60, 90, 240, 480], 2):
                day = DAY + timedelta(days=chance.randint(0, 6))
                with self.subTest(hours=hours, duration=duration, day=day):
                    self.assertEqual(self.listed(day, duration), expected(hours, duration, day))


class TheDayAfter(FullDayFixture):
    def test_the_last_day_of_the_booking_window(self):
        """The window decides by the start: 23:30 on the last day is offered and ends the day after, whose 00:00 is not."""
        self.document['services'][0]['duration_minutes'] = 90
        self.open(all_day(), horizon_days=5)
        last, after = self.available(day=self.local_day(4)), self.available(day=self.local_day(5))
        self.assertEqual(self.local_starts(last), HALF_HOURS)
        self.assertEqual((after['slots'], after['day']), ([], 'off'))
        self.assertEqual(self.reserve(self.draft(start=self.at('23:30', self.local_day(4))))['code'], 'reserved')
        self.refused_booking(self.draft(start=self.at('00:00', self.local_day(5))), 'time_unavailable')

    def test_a_day_off_on_the_next_day(self):
        self.document['services'][0]['duration_minutes'] = 60
        self.open(all_day())
        after = self.day + timedelta(days=1)
        self.leave('asha', self.at('00:00', after), self.at('00:00', after + timedelta(days=1)))
        self.assertEqual(self.local_starts(self.available()), HALF_HOURS[:-1])
        self.assertEqual((self.available(day=after)['day'], self.available(day=after)['slots']), ('off', []))
        # The day after the day off opens at 00:00 again.
        self.assertEqual(self.local_starts(self.available(day=after + timedelta(days=1))), HALF_HOURS)
        self.refused_booking(self.draft(start=self.at('23:30')), 'time_unavailable')
        self.assertEqual(self.reserve(self.draft(start=self.at('23:00')))['code'], 'reserved')

    def test_a_booking_past_midnight_closes_the_next_day_s_first_starts(self):
        self.document['services'][0]['duration_minutes'] = 60
        self.open(all_day(), buffer_after_minutes=30)
        after = self.day + timedelta(days=1)
        booking = self.confirmed(start=self.at('23:30'))
        answer = self.available(day=after)
        self.assertEqual(self.local_starts(answer), HALF_HOURS[2:])
        self.assertEqual(self.local_starts({'slots': [{'starts_at': item} for item in answer['taken']]}), ['00:00'])
        for local in ('00:00', '00:30'):
            self.refused_booking(self.draft(start=self.at(local, after)), 'time_unavailable')
        self.assertEqual(self.reserve(self.draft(start=self.at('01:00', after)))['code'], 'reserved')
        # Another booking moved onto its last half hour meets it; the booking itself may move over midnight.
        other = self.confirmed(start=self.at('12:00'))
        self.assertEqual(self.move(other, '00:00', day=after), {'code': 'time_already_reserved'})
        self.assertEqual(self.move(booking, '20:00')['code'], 'rescheduled')
        self.assertEqual(self.move(other, '23:30')['code'], 'rescheduled')

    def test_the_next_day_s_first_booking_closes_the_evening_before(self):
        self.document['services'][0]['duration_minutes'] = 90
        self.open(all_day())
        after = self.day + timedelta(days=1)
        self.confirmed(start=self.at('00:00', after))
        answer = self.available()
        self.assertEqual(self.local_starts(answer), HALF_HOURS[:-2])
        self.assertEqual(self.local_starts({'slots': [{'starts_at': item} for item in answer['taken']]}), ['23:00', '23:30'])

    def test_time_closed_over_midnight(self):
        self.open(all_day())
        after = self.day + timedelta(days=1)
        self.leave('asha', self.at('22:15'), self.at('00:45', after))
        self.assertEqual(self.local_starts(self.available()), HALF_HOURS[:44])
        self.assertEqual(self.local_starts(self.available(day=after)), HALF_HOURS[2:])

    def test_the_staff_s_list_of_times_names_each_once(self):
        self.open(all_day())
        booking = self.confirmed(start=self.at('12:00'))
        times = [datetime.fromisoformat(item['starts_at']) for item in self.staff('studio_move_times', booking['claim'])['times']]
        self.assertEqual(len(times), len(set(times)))
        between = [start for start in times if self.at('00:00') <= start.astimezone(ZoneInfo(KOLKATA)).isoformat() < self.at('00:00', self.day + timedelta(days=3))]
        self.assertEqual(len(between), 3 * 48 - 1)

    def test_the_night_s_own_notice_on_a_full_day(self):
        self.open(all_day(), notice_bands=[NIGHT])
        self.assertEqual(len(self.states(DAY, at('23:59', DAY - timedelta(days=2)))), 48)


class ClockChanges(FullDayFixture):
    def test_a_day_of_23_and_a_day_of_25_hours(self):
        """New York. The short day has no 02:00 and 02:30; the long day's 01:00 and 01:30 are offered once each. No start of
        the days beside them is lost or doubled."""
        zone = 'America/New_York'
        document = self.open(all_day(), timezone=zone, horizon_days=365)
        for changed in (date(2027, 3, 14), date(2027, 11, 7)):
            for duration in (30, 90):
                with self.subTest(day=changed, duration=duration):
                    starts = []
                    for day in (changed + timedelta(days=n) for n in (-1, 0, 1)):
                        early = at('00:00', DAY, zone)
                        local = list(self.states(day, early, duration=duration, spec=document, zone=zone))
                        self.assertEqual(local, expected(self.hours, duration, day, zone=zone))
                        starts += [datetime.fromisoformat(str(day) + 'T' + item).replace(tzinfo=ZoneInfo(zone), fold=1).timestamp() for item in local]
                    self.assertEqual(len(starts), len(set(starts)))
                    self.assertEqual(starts, sorted(starts))

    def test_a_zone_whose_midnight_is_skipped(self):
        """Santiago's clocks jump from 24:00 to 01:00 on 5 September 2027: that day has no 00:00, and 23:30 the evening
        before is offered only for a consultation that ends at a time the clocks have."""
        zone = 'America/Santiago'
        document = self.open(all_day(), timezone=zone, horizon_days=365)
        changed = date(2027, 9, 5)
        for day in (changed - timedelta(days=1), changed):
            for duration in (30, 60, 90):
                with self.subTest(day=day, duration=duration):
                    self.assertEqual(list(self.states(day, at('00:00', DAY, zone), duration=duration, spec=document, zone=zone)),
                                     expected(self.hours, duration, day, zone=zone))
        self.assertEqual(self.states(changed, at('00:00', DAY, zone), spec=document, zone=zone).get('00:00'), None)


class AnyOtherHours(BeforeMixin, FullDayFixture):
    """Hours that end before 24:00 give what they gave, and are accepted or refused as they were."""

    def weeks(self):
        chance, clocks = Random(84), ['00:00', '00:20', '06:00', '09:00', '10:30', '12:00', '12:01', '18:00', '22:00', '23:00', '23:30', '23:50', '23:59']
        for _ in range(1500):
            hours = []
            for _ in range(chance.randint(0, 4)):
                hours.append(window(chance.choice([0, 0, 1, 6, 7]), chance.choice(clocks), chance.choice(clocks), start_grace_minutes=chance.choice([0, 0, 9, 10, 30, 120, 121]),
                                    extra_starts=chance.sample(clocks, chance.choice([0, 0, 1, 2]))))
            yield hours
        yield from (None, {}, '10:00', [1], [{}], [window(0, '9:00', '10:00')], [window(0, '10:00', 'now')], [window(0, '10:00', '24:01')])

    def test_the_shape_rule(self):
        cases = [{'hours': hours} for hours in self.weeks()]
        for keys, prepared in ((['weekday', 'start', 'end', 'start_grace_minutes', 'extra_starts'], cases),
                               (['weekday', 'start', 'end'], [{'hours': [{key: item[key] for key in ('weekday', 'start', 'end')} for item in case['hours']]
                                                               if isinstance(case['hours'], list) and all(isinstance(item, dict) and item for item in case['hours'])
                                                               else case['hours']} for case in cases])):
            with self.subTest(keys=keys):
                told = self.same("AT.weekly_windows_valid(c.value->'hours'," + 'ARRAY[' + ','.join(literal(key) for key in keys) + '])', prepared)
                self.assertEqual(told['answers'], 2)

    def test_the_windows_for_every_length(self):
        usable = [hours for hours in self.weeks() if hours is None or isinstance(hours, (list, dict)) and all(
            isinstance(item, dict) and item.get('end') != 'now' and item.get('end') != '24:01' for item in hours)]
        cases = [{'hours': hours, 'long': long} for hours in usable for long in (None, -5, 0, 5, 30, 45, 90, 480)]
        told = self.same("AT.provider_windows(c.value->'hours',(c.value->>'long')::integer)", cases)
        self.assertGreater(told['answers'], 1000)

    def test_a_document_before_these_settings_has_no_band_anywhere(self):
        self.assertNotIn('notice_bands', base())
