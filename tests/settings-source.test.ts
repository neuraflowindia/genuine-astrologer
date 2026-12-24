import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ignoredExtras, parseSettings, SettingsError } from '../src/lib/settings-source.ts';
import { rawSettings, today } from './helpers.ts';

const refuses = (fn: (d: Record<string, any>) => void, words: RegExp) => {
  const d = rawSettings();
  fn(d);
  assert.throws(() => parseSettings(d), (e: unknown) => e instanceof SettingsError && words.test((e as Error).message));
};

test('today’s settings pass their check', () => {
  const s = today();
  assert.match(s.revision, /^[a-f0-9]{64}$/);
  assert.equal(s.switches.whatsapp, true);
  // video waits for his Google connection and in-person readings are off: each reading is offered by text chat and audio call
  const { promise, ...muhurat } = s.readings.muhurat;
  assert.deepEqual(muhurat, { on: true, fee_rupees: 1100, fees: null, minutes: 30, meetings: ['chat', 'phone'], kinds: 3 });
  assert.match(promise ?? '', /^[a-f0-9]{64}$/);
  assert.equal(s.details.phone_display, '+91 89505 75678');
  assert.equal(s.reviews.length, 22);
  assert.deepEqual(s.reviews[0], { id: 'r1', name: 'Sunita M.', place: 'Jaipur', text: { en: 'Got my daughters kundli matched with two rishtas. He told us clearly which one suits her better and why, and what to keep in mind later on. No long list of poojas or stones to buy. Very patient with my 100 questions 🙏' }, stars: null, shown: true });
});

test('the document as a whole', () => {
  assert.throws(() => parseSettings(null), SettingsError);
  refuses((d) => { d.extra = 1; }, /extra|Unrecognized/i);
  refuses((d) => { d.revision = 1; }, /revision/);
  refuses((d) => { d.revision = 'ABC'; }, /revision/);
  refuses((d) => { delete d.details; }, /details/);
});

test('switches: every catalogue key, each true or false; an unknown key is ignored and logged once', () => {
  refuses((d) => { delete d.switches.moon; }, /missing switch "moon"/);
  refuses((d) => { d.switches.moon = null; }, /switches\.moon/);
  refuses((d) => { d.switches.moon = 'yes'; }, /switches\.moon/);
  refuses((d) => { d.switches.whatsapp = false; d.switches.call = false; d.switches.email = false; }, /one way to reach Vinay/);
  const d = rawSettings();
  d.switches.whatsapp = false; d.switches.email = false;
  assert.equal(parseSettings(d).switches.call, true);

  const logs: string[] = [];
  const log = (m: string) => { logs.push(m); };
  const gift = rawSettings();
  gift.switches.gift = true;
  gift.switches['gift-wrap'] = 'not even a boolean';
  const s = parseSettings(gift, log);
  assert.ok(!('gift' in s.switches) && !('gift-wrap' in s.switches), 'left out of the checked settings');
  assert.equal(s.switches.moon, true);
  assert.deepEqual(logs, [
    'The website\'s settings: the switch "gift" is not in the website\'s catalogue; it is ignored.',
    'The website\'s settings: the switch "gift-wrap" is not in the website\'s catalogue; it is ignored.',
  ]);
  parseSettings(gift, log);
  assert.equal(logs.length, 2, 'logged once per server instance, not on every request');
});

test('booking and its rules', () => {
  refuses((d) => { d.booking.extra = true; }, /booking/);
  refuses((d) => { d.booking.rules.open = '25:00'; }, /open/);
  refuses((d) => { d.booking.rules.open = '24:00'; }, /open/);
  refuses((d) => { d.booking.rules.close = '24:01'; }, /close/);
  refuses((d) => { d.booking.rules.open = '19:00'; d.booking.rules.close = '10:00'; }, /open before it closes/);
  refuses((d) => { d.booking.rules.notice_bands = [{ start: '22:00', end: '06:00' }]; }, /notice_bands/);
  refuses((d) => { d.booking.contact_rule = { phone: ['pigeon'] }; }, /contact_rule/);
  refuses((d) => { d.booking.lookup = 'passport'; }, /lookup/);
  refuses((d) => { d.booking.rules.days = [1, 1]; }, /listed twice/);
  refuses((d) => { d.booking.rules.days = [7]; }, /days/);
  refuses((d) => { d.booking.rules.notice_minutes = -1; }, /notice_minutes/);
  refuses((d) => { d.booking.rules.step_minutes = 30; }, /rules/);
});

test('readings: the six slugs, whole fees, ways to talk once each; another service is ignored and logged once', () => {
  refuses((d) => { delete d.readings.muhurat; }, /missing reading "muhurat"/);
  refuses((d) => { d.readings.muhurat = null; }, /readings\.muhurat/);
  refuses((d) => { d.readings.muhurat.fee_rupees = 10.5; }, /fee_rupees/);
  refuses((d) => { d.readings.muhurat.meetings = []; }, /a reading that is on needs a way to talk/);
  const quiet = rawSettings();
  quiet.readings.muhurat = { on: false, fee_rupees: 0, fees: null, minutes: 30, meetings: [], kinds: 0, promise: null };
  assert.equal(parseSettings(quiet).readings.muhurat.on, false);
  refuses((d) => { d.readings.muhurat.meetings = ['phone', 'phone']; }, /listed twice/);
  refuses((d) => { d.readings.muhurat.meetings = ['carrier-pigeon']; }, /meetings/);
  refuses((d) => { d.readings.muhurat.fees = { chat: 10.5 }; }, /fees/);
  refuses((d) => { d.readings.muhurat.fees = { telegram: 100 }; }, /fees/);
  refuses((d) => { d.readings.muhurat.colour = 'gold'; }, /readings\.muhurat/);

  const logs: string[] = [];
  const d = rawSettings();
  d.readings.tarot = { on: true, anything: 'at all' };
  const s = parseSettings(d, (m) => logs.push(m));
  assert.ok(!('tarot' in s.readings));
  assert.equal(Object.keys(s.readings).length, 6);
  assert.deepEqual(logs, ['The website\'s settings: the reading "tarot" is not one of the website\'s six; it is ignored.']);
  assert.deepEqual(ignoredExtras({ switches: { moon: true }, readings: { muhurat: {} } }), []);
});

test('details', () => {
  refuses((d) => { d.details.whatsapp = '+91 99999'; }, /digits only/);
  refuses((d) => { d.details.phone = '99999'; }, /a \+ and digits/);
  refuses((d) => { d.details.email = 'not-an-email'; }, /email/);
  refuses((d) => { d.details.phone_display = ' 89505 75678'; }, /space at one end/);
  refuses((d) => { d.details.wa_text.book_reading = 'Namaste'; }, /\{reading\}/);
  refuses((d) => { d.details.office.line1 = 'Lajpat\u0007Nagar'; }, /control character/);
});

test('reviews in 2.0’s shape', () => {
  refuses((d) => { d.reviews = 'none'; }, /reviews/);
  const none = rawSettings();
  none.reviews = [];
  assert.equal(parseSettings(none).reviews.length, 0, 'every review hidden in the room: the pages draw none');
  refuses((d) => { d.reviews[1].id = 'r1'; }, /used twice/);
  refuses((d) => { d.reviews[0].id = 'R1'; }, /reviews\.0\.id/);
  refuses((d) => { d.reviews[0].stars = 6; }, /stars/);
  refuses((d) => { d.reviews[0].home = true; }, /reviews\.0/);
  refuses((d) => { delete d.reviews[0].shown; }, /reviews\.0\.shown/);
  refuses((d) => { d.reviews[0].text = { hi: 'y' }; }, /reviews\.0\.text\.en/);
  refuses((d) => { d.reviews[0].text = {}; }, /reviews\.0\.text\.en/);
  refuses((d) => { d.reviews[0].text.en = 'x'.repeat(601); }, /reviews\.0\.text\.en/);
  refuses((d) => { d.reviews[0].text.hi = ''; }, /reviews\.0\.text\.hi/);
  refuses((d) => { d.reviews[0].text.hi = 'x'.repeat(601); }, /reviews\.0\.text\.hi/);
  refuses((d) => { d.reviews[0].text.hi = 'a\u0007b'; }, /reviews\.0\.text\.hi: contains a control character/);
  refuses((d) => { d.reviews[0].text.Hindi = 'y'; }, /reviews\.0\.text\.Hindi: "Hindi" is not a language code/);
  refuses((d) => { d.reviews[0].text.hi = 3; }, /reviews\.0\.text\.hi/);
  const d = rawSettings();
  d.reviews[0].place = null; d.reviews[0].stars = 5;
  assert.equal(parseSettings(d).reviews[0].stars, 5);
  // the document's languages: English is required and drawn, others (Hindi …) are kept
  const both = rawSettings();
  both.reviews[0].text = { hi: 'बहुत अच्छा', en: 'Very good', 'en-IN': 'Very good' };
  assert.deepEqual(parseSettings(both).reviews[0].text, { en: 'Very good', hi: 'बहुत अच्छा', 'en-IN': 'Very good' });
});
