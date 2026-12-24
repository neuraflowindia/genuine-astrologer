/* What Book draws its first step from (src/lib/book-ways.ts): the ways to talk that can be booked now, each with the
   booking system's own word for it, and every reading with its fee, or its fees by way. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { collections } from '../src/content.config.ts';
import { bookReading, bookWays } from '../src/lib/book-ways.ts';
import type { ContactRule, SiteSettings } from '../src/lib/settings-source.ts';
import { DEFAULT_ORIGIN, joinSite } from '../src/lib/site-join.ts';
import { waysOn } from '../src/lib/switches.ts';
import { changed, everythingOn, today } from './helpers.ts';

const prose = (name: 'readings' | 'questions') =>
  JSON.parse(readFileSync(new URL(`../src/content/${name}.json`, import.meta.url), 'utf8')).map((e: unknown) => (collections[name].schema as any).parse(e));
const siteState = (settings: SiteSettings) =>
  joinSite({ settings, readings: prose('readings'), questions: prose('questions'), origin: DEFAULT_ORIGIN, dev: { enabled: false, off: [], unknown: [] } });

test('every way in the website’s order, on or off, in the booking system’s words', () => {
  const ways = bookWays(waysOn(siteState(today()).board));
  assert.deepEqual(ways.map((w) => [w.key, w.kind, w.on]), [
    ['chat', 'chat', true], ['phone', 'phone', true], ['video', 'google_meet', false], ['in-person', 'in_person', false],
  ]);
  assert.deepEqual(ways.map((w) => w.name), ['Text chat', 'Audio call', 'Video call', 'In person']);
  assert.deepEqual(ways.slice(0, 3).map((w) => w.line), ['On WhatsApp.', 'Vinay calls you.', 'On Google Meet.']);
  assert.equal(ways[0].full, 'Text chat on WhatsApp');
  for (const w of ways) assert.match(w.alone, /at your booked time\.$/);
  assert.ok(bookWays(waysOn(siteState(everythingOn()).board)).every((w) => w.on));
});

test('a call’s own line: on what it comes, by the booking system’s rule, at home and abroad', () => {
  const lines = (phone: ContactRule['phone']) => { const w = bookWays(['phone'], { phone }).find((x) => x.key === 'phone')!; return [w.line, w.away]; };
  assert.deepEqual(lines(['phone_in', 'whatsapp']), ['On your phone or WhatsApp.', 'On WhatsApp.']);
  assert.deepEqual(lines(['whatsapp']), ['On WhatsApp.', 'On WhatsApp.']);
  assert.deepEqual(lines(['phone_in']), ['On your phone.', 'On your phone.'], 'nobody abroad can be called: the number itself says so');
  const none = bookWays(['phone', 'chat']);
  assert.deepEqual(none.map((w) => w.away), none.map((w) => w.line), 'no rule: the same everywhere');
});

test('what each reading asks about', () => {
  const asks = Object.fromEntries(siteState(everythingOn()).readings.map(bookReading).map((r) => [r.slug, r.asks]));
  assert.deepEqual(asks, { 'birth-chart': 'birth', 'marriage-matching': 'match', 'career-and-money': 'birth', 'children-and-family': 'family', muhurat: 'muhurat', 'one-question': 'question' });
});

test('a reading: one fee for every way, its ways, its length in minutes and the mark of its terms', () => {
  const [r] = siteState(today()).readings.map(bookReading);
  assert.equal(r.fees, null);
  assert.match(r.fee, /^₹[\d,]+$/);
  assert.deepEqual(r.formats, ['chat', 'phone']);
  assert.equal(r.length_short.startsWith(String(r.minutes)), true);
  assert.match(String(r.promise), /^[a-f0-9]{64}$/);
});

test('a reading whose fee differs by way: each way’s fee, and "from" until one is chosen', () => {
  const site = siteState(changed((d) => { Object.assign(d.readings['birth-chart'], { fee_rupees: 900, fees: { chat: 900, phone: 1200 } }); }));
  const r = bookReading(site.reading('birth-chart')!);
  assert.deepEqual(r.fees, { chat: '₹900', phone: '₹1,200' });
  assert.equal(r.fee.replace('\u00a0', ' '), 'from ₹900');
});
