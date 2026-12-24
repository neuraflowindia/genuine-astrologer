/* The parts of a day on Book, and the line that says why some hours have no time (src/lib/book-times.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lateNotice, nightHours, partOf, type FreeDay, type Timing } from '../src/lib/book-times.ts';

const TIMING: Timing = { notice_minutes: 90, horizon_days: 21, notice_bands: [{ start: '22:00', end: '06:00', notice_minutes: 1440 }] };
const slot = (date: string, hhmm: string) => ({ at: new Date(`${date}T${hhmm}:00+05:30`).toISOString(), h: Number(hhmm.slice(0, 2)), mi: Number(hhmm.slice(3)) });
const day = (key: string, times: string[], works = true): FreeDay => ({ key, works, slots: times.map((t) => slot(key, t)) });
/* 24 December 2026, 12 noon in India */
const ask = (more: Partial<Parameters<typeof lateNotice>[0]> = {}) =>
  lateNotice({
    timing: TIMING, now: '2026-12-24T06:30:00Z', open: '00:00', close: '24:00', lasts: 45, key: '2026-12-24', shown: () => true,
    days: [day('2026-12-24', ['15:00', '18:00']), day('2026-12-25', ['10:00', '22:30', '23:00']), day('2026-12-26', ['00:30'])], ...more,
  });

test('the night is the hours that need the longer notice, else 10 pm to 6 am', () => {
  assert.deepEqual(nightHours(TIMING), { from: 1320, to: 360 });
  assert.deepEqual(nightHours({ notice_minutes: 90, notice_bands: [{ start: '21:30', end: '07:00', notice_minutes: 720 }] }), { from: 1290, to: 420 });
  assert.deepEqual(nightHours({ notice_minutes: 90, notice_bands: [{ start: '08:00', end: '10:00', notice_minutes: 720 }] }), { from: 1320, to: 360 });
  assert.deepEqual(nightHours(null), { from: 1320, to: 360 });
  assert.deepEqual(nightHours({ notice_bands: 'soon' }), { from: 1320, to: 360 }, 'a timing it cannot read');
});

test('the parts of the day', () => {
  const night = { from: 1320, to: 360 };
  assert.deepEqual([0, 359, 360, 719, 720, 1019, 1020, 1319, 1320].map((m) => partOf(m, night)),
    ['night', 'night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night']);
});

test('tonight is too soon: why, and the next free night time', () => {
  assert.deepEqual(ask(), { words: 'Night times need a day’s notice.', next: '2026-12-25T17:00:00.000Z' });
});

test('nothing to say: a part that has no such hours, a night far enough ahead, a day off, no rule', () => {
  assert.equal(ask({ shown: (m) => m >= 720 && m < 1020 }), null);
  assert.equal(ask({ key: '2026-12-26' }), null);
  assert.equal(ask({ days: [day('2026-12-24', [], false)] }), null);
  assert.equal(ask({ key: '2027-02-01' }), null);
  assert.equal(ask({ timing: null }), null);
  assert.equal(ask({ timing: { notice_minutes: 90 } }), null);
  assert.equal(ask({ timing: { notice_bands: 'soon' } }), null);
});

test('a night of which the later half is still free: said, with no other day offered', () => {
  const late = ask({ key: '2026-12-25' });
  assert.deepEqual(late, { words: 'Night times need a day’s notice.', next: null });
});

test('no free night left in the days shown: said, with nothing to offer', () => {
  assert.equal(ask({ days: [day('2026-12-24', ['15:00']), day('2026-12-25', ['10:00'])] })?.next, null);
});

test('hours of the reading that would run past closing time are not promised', () => {
  assert.equal(ask({ open: '09:00', close: '22:30' }), null);
  assert.notEqual(ask({ open: '09:00', close: '22:45' }), null);
});

test('the words of the rule: other hours, other notices', () => {
  const said = (start: string, end: string, notice_minutes: number) => {
    const late = ask({ timing: { notice_minutes: 90, notice_bands: [{ start, end, notice_minutes }] }, now: '2026-12-23T18:30:00Z' });
    return late?.words.replaceAll('\u00a0', ' ');
  };
  assert.equal(said('22:00', '06:00', 2880), 'Night times need 2 days’ notice.');
  assert.equal(said('22:00', '06:00', 720), 'Night times need 12 hours’ notice.');
  assert.equal(said('06:00', '08:00', 600), 'Times between 6 am and 8 am need 10 hours’ notice.');
});
