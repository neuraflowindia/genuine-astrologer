/* The sky wheel's places against the Swiss Ephemeris (tests/fixtures/sky-swiss-ephemeris.json). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GRAHAS, skyAt, skyOn } from '../src/lib/sky-places.ts';
import type { Graha } from '../src/lib/sky-places.ts';

interface Day { date: string; at: Record<Graha, number>; changed: Graha[] }
const swiss: { days: Day[]; crossings: Day[] } = JSON.parse(readFileSync(new URL('./fixtures/sky-swiss-ephemeris.json', import.meta.url), 'utf8'));
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

test('forty days from 1940 to 2025: every graha within 0.1 degree of the Swiss Ephemeris', () => {
  assert.equal(swiss.days.length, 40);
  let worst = 0;
  for (const day of swiss.days) {
    for (const p of skyOn(day.date)) {
      const off = apart(p.longitude, day.at[p.graha]);
      worst = Math.max(worst, off);
      assert.ok(off < 0.1, `${day.date} ${p.graha}: ${off.toFixed(4)} degrees off`);
    }
  }
  assert.ok(worst < 0.02, `the largest difference is ${worst.toFixed(4)} degrees`);
});

test('the same rashi, and the same days on which a graha changes rashi', () => {
  for (const day of [...swiss.days, ...swiss.crossings]) {
    const places = skyOn(day.date);
    assert.deepEqual(places.map((p) => p.graha), [...GRAHAS]);
    for (const p of places) {
      assert.ok(p.rashis.includes(Math.floor(day.at[p.graha] / 30)), `${day.date} ${p.graha}`);
      assert.equal(p.rashis.length, day.changed.includes(p.graha) ? 2 : 1, `${day.date} ${p.graha}`);
    }
  }
});

test('the sky of a moment: one rashi each, and the same places as at that day\'s noon', () => {
  const now = skyAt(new Date('1986-04-12T06:30:00Z'));
  const day = skyOn('1986-04-12');
  now.forEach((p, i) => {
    assert.equal(p.longitude, day[i].longitude);
    assert.deepEqual(p.rashis, [Math.floor(p.longitude / 30)]);
  });
});

test('Ketu stands opposite Rahu', () => {
  const [rahu, ketu] = skyOn('1986-04-12').slice(-2);
  assert.ok(Math.abs(apart(rahu.longitude, ketu.longitude) - 180) < 1e-9);
});

test('something that is not a date is refused', () => {
  assert.throws(() => skyOn('1986-13-40'), RangeError);
});
