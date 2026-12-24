/* Reading the booking system's public read: the mapping onto the website's settings, the short copy, the time-out,
   and the last good copy with only booking closed. The two reads are in tests/fixtures/ (helpers.ts says what each
   holds); the network is a stand-in function. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bookingClosed,
  COPY_MS,
  fetchSettings,
  forgetCopy,
  fromPublicRead,
  parseSettings,
  phoneDisplay,
  readSettings,
  SettingsError,
  SITE_CONTENT,
  websiteDay,
  type ReadDeps,
} from '../src/lib/settings-source.ts';
import { publicRead, publicReadBefore } from './helpers.ts';

const KEY = 'k'.repeat(48);
const ORIGIN = 'https://genuine-astrologer.vercel.app';

function deps(answers: (() => Response | Promise<Response>)[], over: Partial<ReadDeps> = {}) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const logs: unknown[] = [];
  let clock = 1_000_000;
  const d: ReadDeps & { calls: typeof calls; logs: unknown[]; tick: (ms: number) => void } = {
    fetch: (async (url: URL | string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const next = answers.shift();
      if (!next) throw new TypeError('fetch failed');
      return next();
    }) as typeof fetch,
    env: { PUBLIC_READ_ORIGIN: ORIGIN, BOOKING_PUBLIC_READ_KEY: KEY },
    now: () => clock,
    log: (m) => logs.push(m),
    calls,
    logs,
    tick: (ms) => { clock += ms; },
    ...over,
  };
  return d;
}
const ok = (body: unknown = publicRead()) => () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

test('the read maps onto the website’s settings: switches, booking, readings, contact lines, reviews', () => {
  const s = parseSettings(fromPublicRead(publicRead()));
  assert.equal(s.booking.on, true);
  assert.equal(s.booking.fees_shown, true);
  assert.equal(s.booking.online_payment, false, 'paid at the reading');
  assert.equal(s.booking.verify_code, false, 'no phone code: Cloudflare checks the visitor instead');
  assert.deepEqual(s.booking.rules, {
    days: [0, 1, 2, 3, 4, 5, 6], open: '00:00', close: '24:00', notice_minutes: 90, horizon_days: 21, time_zone: 'Asia/Kolkata',
    notice_bands: [{ start: '22:00', end: '06:00', notice_minutes: 1440 }],
  });
  assert.deepEqual(s.booking.timing, publicRead().providers[0].timing, 'as sent, for the Book page');
  assert.deepEqual(s.booking.contact_rule, { phone: ['phone_in', 'whatsapp'] });
  assert.equal(s.booking.email_required, true);
  assert.equal(s.booking.lookup, 'code');
  assert.equal(s.booking.self_cancel, true);
  assert.deepEqual(s.booking.cancellation, { rule: 'talk', hours: null });
  assert.deepEqual(s.readings['marriage-matching'], {
    on: true, fee_rupees: 2100, fees: null, minutes: 60, meetings: ['chat', 'phone'], kinds: 3,
    promise: publicRead().providers[0].services.find((x: { id: string }) => x.id === 'marriage-matching').promise,
  });
  assert.equal(s.details.whatsapp, '918950575678');
  assert.equal(s.details.phone, '+918950575678');
  assert.equal(s.details.email, 'email@email.com');
  assert.deepEqual(s.details.office, SITE_CONTENT.office);
  assert.ok(!('fees-shown' in s.switches), 'Fees shown is a booking member, not a page switch');
  assert.equal(s.reviews.every((r) => r.shown), true);
});

test('a read that uses nothing new gives what it always gave: one notice, no rule, name and number, no cancelling', () => {
  const s = parseSettings(fromPublicRead(publicReadBefore()));
  assert.deepEqual(s.booking.rules, { days: [0, 1, 2, 3, 4, 5, 6], open: '00:00', close: '23:59', notice_minutes: 90, notice_bands: [], horizon_days: 21, time_zone: 'Asia/Kolkata' });
  const { contact_rule, email_required, lookup, self_cancel, cancellation } = s.booking;
  assert.deepEqual({ contact_rule, email_required, lookup, self_cancel, cancellation }, { contact_rule: null, email_required: false, lookup: 'name_phone', self_cancel: false, cancellation: { rule: 'talk', hours: null } });
  const older = publicReadBefore();
  delete older.providers[0].cancellation;
  assert.equal(parseSettings(fromPublicRead(older)).booking.cancellation, null);
  for (const r of Object.values(s.readings)) assert.deepEqual([r.meetings, r.kinds, r.fees], [['phone'], 2, null]);
});

test('what the booking system adds before the website knows it never takes a page down', () => {
  const read = publicRead();
  const logs: string[] = [];
  Object.assign(read, { later: { a: 1 } });
  Object.assign(read.site, { later: true, lookup: 'face', contact_rule: { phone: ['pigeon'] }, message_channels: { booking_confirmation: ['email', 'pigeon'] } });
  Object.assign(read.providers[0], { later: [], cancellation: { rule: 'moon', hours: 3, later: 1 } });
  Object.assign(read.providers[0].services[0], { later: 'x' });
  read.providers[0].services[0].meetings.push({ kind: 'hologram', bookable: true, later: 1 });
  Object.assign(read.reviews[0], { later: 'x' });
  read.site_catalogue.later = { on: true };
  const s = parseSettings(fromPublicRead(read, SITE_CONTENT, (m) => logs.push(m)), (m) => logs.push(m));
  assert.deepEqual(s.readings['birth-chart'].meetings, ['chat', 'phone'], 'a way the website cannot name is not offered');
  assert.equal(s.booking.lookup, 'name_phone');
  assert.equal(s.booking.contact_rule, null);
  assert.deepEqual(s.booking.confirmation_channels, ['email']);
  assert.deepEqual(s.booking.cancellation, { rule: 'moon', hours: 3 });
  assert.equal(s.reviews.length, 22);
  assert.deepEqual(logs, [
    'The website\'s settings: the rule for reaching a customer is one the website does not know; it is ignored.',
    'The website\'s settings: the switch "later" is not in the website\'s catalogue; it is ignored.',
  ]);
  fromPublicRead(read, SITE_CONTENT, (m) => logs.push(m));
  assert.equal(logs.length, 2, 'logged once');
});

test('a fee for each way to talk: named only while the ways that are offered cost different amounts', () => {
  const read = publicRead();
  const [birth, match, career] = read.providers[0].services;
  birth.fees = { chat: 100000 };
  match.fees = { google_meet: 300000 };
  career.meetings[2].bookable = true;
  career.fees = { google_meet: 250000 };
  const s = parseSettings(fromPublicRead(read));
  assert.deepEqual([s.readings['birth-chart'].fee_rupees, s.readings['birth-chart'].fees], [1000, { chat: 1000, phone: 1500 }]);
  assert.deepEqual([s.readings['marriage-matching'].fee_rupees, s.readings['marriage-matching'].fees], [2100, null], 'the video call is not offered yet');
  assert.deepEqual(s.readings['career-and-money'].fees, { chat: 1500, phone: 1500, video: 2500 });
  birth.fees = { chat: 100050 };
  assert.throws(() => fromPublicRead(read), /whole rupees/);
  birth.fees = { hologram: 100000 };
  assert.throws(() => fromPublicRead(read), /the fee of each way of "birth-chart"/);
});

test('online payment counts as off while his bookings are paid to him directly', () => {
  const read = publicRead();
  read.site.online_payment = true;
  assert.equal(parseSettings(fromPublicRead(read)).booking.online_payment, false);
  read.providers[0].payment = 'online';
  assert.equal(parseSettings(fromPublicRead(read)).booking.online_payment, true);
});

test('ways to talk: video only while his Google is connected; the others once listed', () => {
  const read = publicRead();
  const svc = read.providers[0].services;
  svc[0].meetings = [{ kind: 'chat', bookable: false }, { kind: 'phone', bookable: false }, { kind: 'google_meet', bookable: true }, { kind: 'in_person', bookable: false }];
  svc[1].meetings = [{ kind: 'google_meet', bookable: false }];
  delete svc[2].meetings;
  svc[2].promise = null;
  const s = parseSettings(fromPublicRead(read));
  assert.deepEqual(s.readings['birth-chart'].meetings, ['chat', 'phone', 'video', 'in-person']);
  assert.equal(s.readings['marriage-matching'].on, false, 'nothing to talk by: the reading is off');
  assert.deepEqual(s.readings['career-and-money'].meetings, [], 'the website’s own meeting, a video call not ready');
  assert.equal(s.readings['career-and-money'].kinds, 1);
  // a reading the booking system no longer lists is off; another service is ignored
  read.providers[0].services = svc.filter((x: { id: string }) => x.id !== 'muhurat');
  read.providers[0].services.push({ ...svc[3], id: 'tarot' });
  const logs: string[] = [];
  const t = parseSettings(fromPublicRead(read), (m) => logs.push(m));
  assert.equal(t.readings.muhurat.on, false);
  assert.ok(!('tarot' in t.readings));
  assert.equal(logs.length, 1);
});

test('the read: booking follows both the website’s switch and his own; his hours and his own notice and window', () => {
  const read = publicRead();
  read.providers[0].booking = false;
  assert.equal(parseSettings(fromPublicRead(read)).booking.on, false);
  const r2 = publicRead();
  r2.site.booking = false;
  assert.equal(parseSettings(fromPublicRead(r2)).booking.on, false);
  const r3 = publicRead();
  r3.providers[0].hours = [{ weekday: 6, start: '09:30', end: '13:00' }, { weekday: 0, start: '11:00', end: '20:00' }];
  delete r3.providers[0].timing;
  r3.site.notice_minutes = 120;
  const rules = parseSettings(fromPublicRead(r3)).booking.rules;
  assert.deepEqual([rules.days, rules.open, rules.close, rules.notice_minutes], [[0, 1], '09:30', '20:00', 120]);
});

test('the read: contact lines, one number for both when one is hidden', () => {
  const read = publicRead();
  read.providers[0].contact.whatsapp = null;
  assert.equal(parseSettings(fromPublicRead(read)).details.whatsapp, '918950575678');
  const r2 = publicRead();
  r2.providers[0].contact.phone = null;
  assert.equal(parseSettings(fromPublicRead(r2)).details.phone, '+918950575678');
  const r3 = publicRead();
  r3.providers[0].contact.phone = null;
  r3.providers[0].contact.whatsapp = null;
  assert.throws(() => fromPublicRead(r3), /a phone number among the contact lines/);
});

test('the read: anything else is refused', () => {
  const bad = (fn: (r: Record<string, any>) => void, words: RegExp) => {
    const r = publicRead();
    fn(r);
    assert.throws(() => parseSettings(fromPublicRead(r)), (e: unknown) => e instanceof SettingsError && words.test((e as Error).message));
  };
  assert.throws(() => fromPublicRead(null), /contract 1/);
  bad((r) => { r.contract = 2; }, /contract 1/);
  bad((r) => { delete r.site; }, /site and providers/);
  bad((r) => { r.providers.push(r.providers[0]); }, /one astrologer/);
  bad((r) => { delete r.providers[0].hours; }, /services, hours and contact lines/);
  bad((r) => { r.providers[0].hours = [{ weekday: 'Monday' }]; }, /the hours/);
  bad((r) => { r.providers[0].hours = []; }, /days/);
  bad((r) => { r.providers[0].services[0] = 'birth-chart'; }, /a service/);
  bad((r) => { r.providers[0].services[0].pricing.amount_paise = 150050; }, /whole rupees/);
  bad((r) => { delete r.site_catalogue['fees-shown']; }, /fees-shown/);
  bad((r) => { delete r.site_catalogue; }, /fees-shown/);
  bad((r) => { r.site_catalogue.moon = 'on'; }, /switches\.moon/);
  bad((r) => { delete r.site_catalogue.moon; }, /missing switch "moon"/);
  bad((r) => { r.reviews = null; }, /reviews/);
});

test('phone numbers as the pages write them; the week from Monday to the website’s days', () => {
  assert.equal(phoneDisplay('+919876543210'), '+91 98765 43210');
  assert.equal(phoneDisplay('+447700900123'), '+447700900123');
  assert.deepEqual([0, 5, 6].map(websiteDay), [1, 6, 0]);
});

test('readSettings: one read is reused for a short while, then read again', async () => {
  forgetCopy();
  const d = deps([ok(), ok()]);
  const a = await readSettings(d);
  assert.equal(d.calls.length, 1);
  assert.equal(d.calls[0].url, `${ORIGIN}/api/public-read`);
  assert.equal((d.calls[0].init?.headers as Record<string, string>)['X-Site-Read'], KEY);
  assert.equal(d.calls[0].init?.redirect, 'error');
  assert.ok(d.calls[0].init?.signal instanceof AbortSignal);
  assert.equal(await readSettings(d), a, 'the same copy');
  d.tick(COPY_MS);
  await readSettings(d);
  assert.equal(d.calls.length, 2);
  forgetCopy();
});

test('readSettings: a failed read keeps the last good copy with only booking closed, and tries again later', async () => {
  forgetCopy();
  const d = deps([ok(), () => new Response('{}', { status: 503 })]);
  const first = await readSettings(d);
  assert.equal(first.booking.on, true);
  d.tick(COPY_MS);
  const closed = await readSettings(d);
  assert.equal(closed.booking.on, false);
  assert.deepEqual(closed.switches, first.switches);
  assert.match(String(d.logs[0]), /answered 503/);
  assert.equal((await readSettings(d)).booking.on, false, 'still closed while the copy is reused');
  assert.equal(d.calls.length, 2, 'not read again at once');
  d.tick(COPY_MS);
  const back = deps([ok()]);
  back.tick(COPY_MS * 3);
  assert.equal((await readSettings(back)).booking.on, true, 'a good read opens booking again');
  forgetCopy();
});

test('readSettings: with no good copy a failure fails the page; a wrong answer is a failure', async () => {
  forgetCopy();
  await assert.rejects(readSettings(deps([])), /fetch failed/);
  await assert.rejects(readSettings(deps([ok({ contract: 1 })])), SettingsError);
  await assert.rejects(readSettings(deps([], { env: {} })), /PUBLIC_READ_ORIGIN and BOOKING_PUBLIC_READ_KEY/);
  await assert.rejects(fetchSettings(deps([], { env: { PUBLIC_READ_ORIGIN: ORIGIN } })), /BOOKING_PUBLIC_READ_KEY/);
  assert.equal(bookingClosed(parseSettings(fromPublicRead(publicRead()))).booking.on, false);
});

test('the confirmation channels come from the read; none listed means the confirmation is on screen only', () => {
  assert.deepEqual(parseSettings(fromPublicRead(publicRead())).booking.confirmation_channels, ['email']);
  assert.deepEqual(parseSettings(fromPublicRead(publicReadBefore())).booking.confirmation_channels, []);
  const sent = publicRead();
  sent.site.message_channels = { booking_confirmation: ['whatsapp'], booking_changed: [], enquiry_received: [] };
  assert.deepEqual(parseSettings(fromPublicRead(sent)).booking.confirmation_channels, ['whatsapp']);
  const bare = publicRead();
  delete bare.site.message_channels;
  assert.deepEqual(parseSettings(fromPublicRead(bare)).booking.confirmation_channels, []);
});

test('the booking team’s own address is never shown: Email is off while it is the contact email, back with his own', async () => {
  forgetCopy();
  const team = 'Email@Email.com';
  const withTeam = (body: unknown, env = {}) => deps([ok(body)], { env: { PUBLIC_READ_ORIGIN: ORIGIN, BOOKING_PUBLIC_READ_KEY: KEY, BOOKING_TEAM_EMAIL: team, ...env } });
  const hidden = await fetchSettings(withTeam(publicRead()));
  assert.equal(hidden.switches.email, false, 'the contact email is the team’s own address');
  assert.equal(hidden.switches.whatsapp, true);

  const own = publicRead();
  own.providers[0].contact.email = 'vinay@example.com';
  assert.equal((await fetchSettings(withTeam(own))).switches.email, true, 'his own address shows by itself');
  assert.equal((await fetchSettings(withTeam(publicRead(), { BOOKING_TEAM_EMAIL: undefined }))).switches.email, true, 'no team address to compare with');

  const only = publicRead();
  only.site_catalogue.whatsapp.on = false;
  only.site_catalogue.call.on = false;
  assert.equal((await fetchSettings(withTeam(only))).switches.email, true, 'the one way left to reach him stays');
});
