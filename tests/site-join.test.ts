/* The join of the settings with the prose (src/lib/site-join.ts): today's real settings and prose, checked by the real
   content schemas, and the settings edits a room can make (a review added, removed or hidden, channels off)
   — none of which may take a page down (review finding 1). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { collections } from '../src/content.config.ts';
import { DEFAULT_ORIGIN, joinSite, originOf, type QuestionData, type ReadingProse, type SiteState } from '../src/lib/site-join.ts';
import { NBSP } from '../src/lib/format.ts';
import placeFile from '../src/data/review-places.json' with { type: 'json' };
import { fromPublicRead, parseSettings, type SiteSettings } from '../src/lib/settings-source.ts';
import { writtenWays } from '../src/lib/switches.ts';
import { changed, publicRead, publicReadBefore, today } from './helpers.ts';

const content = (name: string): any => JSON.parse(readFileSync(new URL(`../src/content/${name}.json`, import.meta.url), 'utf8'));
/* The prose exactly as Astro hands it to the join: each entry checked by the collection's own schema. */
const PROSE: ReadingProse[] = content('readings').map((e: unknown) => (collections.readings.schema as any).parse(e));
const QUESTIONS: QuestionData[] = content('questions').map((e: unknown) => (collections.questions.schema as any).parse(e));

const places = placeFile as { home: string[]; page: string[]; readings: Record<string, string[]> };
const dev = { enabled: false, off: [], unknown: [] };
const join = (settings: SiteSettings, prose: ReadingProse[] = PROSE, questions: QuestionData[] = QUESTIONS): SiteState =>
  joinSite({ settings, readings: prose, questions, origin: DEFAULT_ORIGIN, dev });
const block = (site: SiteState) => JSON.parse(site.publicJson) as Record<string, any>;
const ids = (list: { id: string }[]) => list.map((r) => r.id);

test('today’s settings and prose: every reading draws the reviews listed for it, credited to it', () => {
  const site = join(today());
  assert.equal(site.readings.length, 6);
  assert.equal(site.reviews.length, 22);
  assert.deepEqual(ids(site.reviewsFor('home')), places.home);
  for (const p of PROSE) {
    const r = site.reading(p.id);
    assert.deepEqual(ids(r.reviews), places.readings[p.id], `${p.id} draws its reviews, in their order`);
    assert.ok(r.reviews.every((x) => x.readingSlug === p.id && x.readingName === p.name && x.planetCss === p.planet.css));
  }
  const r1 = site.reviews[0];
  assert.equal(r1.name, `Sunita${NBSP}M.`);
  assert.equal(r1.initials, 'SM');
  assert.equal(r1.lang, undefined);
  assert.equal(r1.credit, `— Sunita${NBSP}M., Jaipur${NBSP}· ${site.reading('marriage-matching').name}`);
  assert.equal(site.reading('muhurat').fee, '₹1,100');
  assert.ok(site.questions('home').length > 0);
  assert.equal(site.questionGroups.length, 4);
  assert.ok(site.questionGroups.every((g) => g.questions.length > 0 && g.anchor));
  assert.throws(() => site.reading('tarot'), /Unknown reading "tarot"/);
});

test('the lists name only reviews that are there, each once, and every review has a reading and a place on its page', () => {
  const known = ids(today().reviews);
  const listed = Object.values(places.readings).flat();
  for (const list of [places.home, places.page, listed]) {
    assert.equal(new Set(list).size, list.length, 'no review twice');
    assert.ok(list.every((id) => known.includes(id)));
  }
  assert.deepEqual([...places.page].sort(), [...known].sort());
  assert.deepEqual([...listed].sort(), [...known].sort());
  assert.deepEqual(ids(join(today()).reviewsFor('page')), places.page);
});

test('words in Hindi letters carry their language', () => {
  const site = join(today());
  assert.deepEqual(ids(site.reviews.filter((r) => r.lang === 'hi')), ['r11', 'r17']);
});

test('a shown review that no list names: drawn uncredited, last on the Reviews page, no page fails', () => {
  const site = join(
    changed((d) => {
      d.reviews.push({ id: 'r90', name: 'Pooja D.', place: null, text: { en: 'Kind and clear.' }, stars: null, shown: true });
    }),
  );
  const extra = site.reviews.find((r) => r.id === 'r90');
  assert.ok(extra);
  assert.equal(extra.readingSlug, null);
  assert.equal(extra.readingName, null);
  assert.equal(extra.planetCss, null);
  assert.equal(extra.credit, `— Pooja${NBSP}D.`, 'no place and no reading: nothing dangles');
  assert.ok(site.readings.every((r) => !ids(r.reviews).includes('r90')));
  assert.deepEqual(ids(site.reviewsFor('home')), places.home);
  assert.equal(site.reviewsFor('page').at(-1)?.id, 'r90');
});

test('reviews removed from the settings: their reading draws no review section, the rest is unchanged', () => {
  const gone = places.readings['one-question'];
  const site = join(changed((d) => { d.reviews = d.reviews.filter((r: { id: string }) => !gone.includes(r.id)); }));
  assert.deepEqual(site.reading('one-question').reviews, []);
  assert.deepEqual(ids(site.reading('muhurat').reviews), places.readings.muhurat);
  assert.equal(site.reviews.length, 22 - gone.length);
});

test('the small word Sample: every review listed under `samples` by id and name; one renamed in the room, or a new one, carries none', () => {
  assert.ok(join(today()).reviews.every((r) => r.sample));
  assert.ok(join(today()).readings.every((r) => r.reviews.every((x) => x.sample)));
  const site = join(changed((d) => {
    d.reviews.find((r: { id: string }) => r.id === 'r1').name = 'Asha T.';
    d.reviews.push({ id: 'r91', name: 'Pooja D.', place: null, text: { en: 'Kind and clear.' }, stars: null, shown: true });
  }));
  assert.deepEqual(ids(site.reviews.filter((r) => !r.sample)), ['r1', 'r91']);
});

test('a hidden review: gone from its reading, from Home and from the Reviews page; no page of reviews when all are hidden', () => {
  const site = join(changed((d) => { d.reviews.find((r: { id: string }) => r.id === 'r10').shown = false; }));
  assert.deepEqual(ids(site.reading('birth-chart').reviews), places.readings['birth-chart'].filter((id) => id !== 'r10'));
  assert.deepEqual(ids(site.reviewsFor('home')), places.home.filter((id) => id !== 'r10'));
  assert.ok(!ids(site.reviewsFor('page')).includes('r10'));
  assert.equal(site.on('reviews-page'), true);
  const none = join(changed((d) => { for (const r of d.reviews) r.shown = false; }));
  assert.deepEqual(none.reviewsFor('home'), []);
  assert.equal(none.on('reviews-page'), false);
});

test('reviews switched off: no review anywhere', () => {
  const site = join(changed((d) => { d.switches.reviews = false; }));
  assert.ok(site.readings.every((r) => r.reviews.length === 0));
  assert.deepEqual(site.reviewsFor('home'), []);
  assert.deepEqual(site.reviewsFor('page'), []);
  assert.equal(site.on('reviews-page'), false);
  assert.equal(site.questions('home').length > 0, true);
  const noQuestions = join(changed((d) => { d.switches.questions = false; }));
  assert.deepEqual(noQuestions.questions('home'), []);
  assert.ok(noQuestions.readings.every((r) => r.questions.length === 0));
});

test('the timings and the notices follow his hours', () => {
  const site = join(today());
  assert.equal(site.details.timings, `24${NBSP}hours, every day`);
  assert.equal(site.details.timingsZone, '');
  assert.deepEqual(site.details.bookAhead.map((x) => x.replaceAll(NBSP, ' ')), ['By day, 6 am to 10 pm: book at least 90 minutes ahead.', 'At night, 10 pm to 6 am: book at least 24 hours ahead.']);
  assert.match(site.questions('questions').find((x) => x.id === 'q-when')?.answer ?? '', /^24.hours, every day\. <span class="ln">By day.*<span class="ln">Every time is subject to availability\.<\/span> <span class="ln">Vinay Verma may reschedule or cancel\. If he cancels, you get a full refund\.<\/span>$/);
  const days = join(changed((d) => { Object.assign(d.booking.rules, { days: [1, 2, 3], open: '10:00', close: '19:00' }); }));
  assert.equal(days.details.timingsZone, ', Indian time');
  assert.deepEqual(days.details.bookAhead, [`Book at least 90${NBSP}minutes ahead.`], 'the night notice is outside these hours');
  assert.ok(site.questions('questions').every((q) => !/\{[a-z_]+\}/.test(q.answer)), 'every fact in the answers is filled in');
  assert.ok(!join(changed((d) => { d.booking.on = false; })).questions('questions').some((q) => q.id === 'q-abroad'));
});

test('the public block carries the booking system’s own members, null or false while it sends none', () => {
  const { booking, features } = block(join(today()));
  assert.deepEqual(Object.keys(booking), ['days', 'open', 'close', 'noticeMinutes', 'horizonDays', 'timezone', 'timing', 'contactRule', 'emailRequired', 'cancellation', 'selfCancel']);
  assert.deepEqual(booking.timing, publicRead().providers[0].timing);
  assert.deepEqual([booking.contactRule, booking.emailRequired, booking.selfCancel], [{ phone: ['phone_in', 'whatsapp'] }, true, true]);
  assert.deepEqual(features.formats, { chat: true, phone: true, video: false, 'in-person': false });
  const before = block(join(parseSettings(fromPublicRead(publicReadBefore()))));
  assert.deepEqual([before.booking.contactRule, before.booking.emailRequired, before.booking.selfCancel, before.booking.close], [null, false, false, '23:59']);
  assert.deepEqual(before.features.formats, { chat: false, phone: true, video: false, 'in-person': false });
});

test('the ways to talk, how a customer is reached and the fee that says “from”', () => {
  const site = join(today());
  assert.deepEqual([site.ways, site.waysFull], ['by text chat or audio call', 'by text chat on WhatsApp or audio call']);
  assert.deepEqual(site.meetings, ['chat', 'phone']);
  assert.deepEqual(site.reachedBy, { call: 'by phone or on WhatsApp', any: 'by phone or on WhatsApp' });
  const before = join(parseSettings(fromPublicRead(publicReadBefore())));
  assert.deepEqual(before.reachedBy, { call: 'by phone', any: 'by phone' }, 'no rule: an ordinary call');
  const chats = join(changed((d) => { for (const r of Object.values<any>(d.readings)) r.meetings = ['chat']; }));
  assert.equal(chats.reachedBy.any, 'on WhatsApp');
  const video = join(changed((d) => { for (const r of Object.values<any>(d.readings)) r.meetings = ['video']; }));
  assert.equal(video.reachedBy.any, '', 'a video call needs no number');

  const r = site.reading('birth-chart');
  assert.deepEqual([r.fee, r.feeLengthShort, r.meetingsLine, r.kinds], ['₹1,500', `₹1,500${NBSP}· 45${NBSP}min`, 'Text chat or audio call', 3]);
  assert.match(r.promise ?? '', /^[a-f0-9]{64}$/);
  const dearer = join(changed((d) => { Object.assign(d.readings['birth-chart'], { fee_rupees: 1000, fees: { chat: 1000, phone: 1500 } }); })).reading('birth-chart');
  assert.deepEqual([dearer.fee, dearer.feeRupees, dearer.fees], [`from${NBSP}₹1,000`, 1000, { chat: 1000, phone: 1500 }]);
});

test('the repo’s own prose must be whole: a missing reading, question or group is an error', () => {
  assert.throws(() => join(today(), PROSE.filter((p) => p.id !== 'muhurat')), /No prose for the reading "muhurat"/);
  const lost = PROSE[0].question_ids[0];
  assert.throws(() => join(today(), PROSE, QUESTIONS.filter((q) => q.id !== lost)), /names an unknown question/);
  assert.throws(() => join(today(), PROSE, QUESTIONS.map((q, i) => (i === 0 ? { ...q, group: 'tea' as QuestionData['group'] } : q))), /Unknown question group "tea"/);
  // the collection's order does not matter: questions follow src/content/questions.json
  assert.deepEqual(ids(join(today(), PROSE, [...QUESTIONS].reverse()).questions('questions')), ids(join(today()).questions('questions')));
});

test('the public block leaves out every way to reach Vinay that is switched off (review finding 4)', () => {
  const all = block(join(today()));
  assert.equal(all.whatsapp, '918950575678');
  assert.equal(all.phone, '+918950575678');
  assert.equal(all.phoneDisplay, `+91${NBSP}89505${NBSP}75678`);
  assert.equal(all.email, 'email@email.com');
  assert.deepEqual(Object.keys(all).slice(0, 5), ['whatsapp', 'phone', 'phoneDisplay', 'email', 'timings'], 'today’s order');

  const quiet = block(join(changed((d) => { d.switches.whatsapp = false; d.switches.call = false; })));
  for (const k of ['whatsapp', 'phone', 'phoneDisplay']) assert.ok(!(k in quiet), `${k} left out`);
  assert.equal(quiet.email, 'email@email.com');
  assert.doesNotMatch(join(changed((d) => { d.switches.whatsapp = false; d.switches.call = false; })).publicJson, /89505|75678/);

  const waOnly = block(join(changed((d) => { d.switches.call = false; d.switches.email = false; })));
  assert.deepEqual([waOnly.whatsapp, waOnly.phone, waOnly.email], ['918950575678', undefined, undefined]);
  assert.ok(waOnly.phoneDisplay, 'the number is shown beside the WhatsApp link');

  const callOnly = block(join(changed((d) => { d.switches.whatsapp = false; d.switches.email = false; })));
  assert.deepEqual([callOnly.whatsapp, callOnly.phone, callOnly.email], [undefined, '+918950575678', undefined]);
  assert.ok(callOnly.phoneDisplay);
  assert.equal(callOnly.features.whatsapp, false);
  assert.equal(callOnly.features.call, true);
});

test('“Can I change or cancel?”: in My booking, or by a message to Vinay on the ways that are on', () => {
  const answer = (...off: string[]) => {
    const site = join(changed((d) => { d.booking.self_cancel = off.includes('self'); for (const k of off) if (k !== 'self') d.switches[k] = false; }));
    return site.questions('questions').find((q) => q.id === 'q-change')?.answer ?? '';
  };
  assert.equal(
    answer(),
    'Please message Vinay Verma on <a class="link" data-wa href="https://wa.me/918950575678?text=Namaste%20Vinay%20ji%2C%20I%20have%20a%20question." rel="noopener" target="_blank">WhatsApp</a> as early as you can. The details are in <a class="link" href="/booking-policy/">Booking and&nbsp;cancellations</a>.',
    'while customers cannot cancel by themselves',
  );
  assert.equal(answer('self'), 'Yes. Cancel or move it in <a class="link" href="/my-booking/">My booking</a>. The details are in <a class="link" href="/booking-policy/">Booking and&nbsp;cancellations</a>.');
  for (const off of [[], ['whatsapp'], ['email'], ['whatsapp', 'email'], ['call'], ['call', 'email'], ['call', 'whatsapp']]) {
    const a = answer(...off);
    assert.doesNotMatch(a, /\{reach\}/);
    const wa = !off.includes('whatsapp');
    assert.equal(/data-wa/.test(a), wa, `${off}: WhatsApp while it is on`);
    assert.equal(/data-tel/.test(a), !wa && !off.includes('call'), `${off}: the number only while WhatsApp is off and calls are on`);
    assert.equal(/data-mail/.test(a), !wa && !off.includes('email'), `${off}: the email only while WhatsApp is off and email is on`);
  }
});

test('the public block cannot close its script element', () => {
  const site = join(changed((d) => { d.details.wa_text.contact = 'Hello </script><b>'; }));
  assert.doesNotMatch(site.publicJson, /</);
  assert.equal(block(site).waTextContact, 'Hello </script><b>');
});

test('details, links and wording helpers', () => {
  const site = join(today());
  assert.equal(site.details.telHref, 'tel:+918950575678');
  assert.equal(site.details.mailHref, 'mailto:email@email.com');
  assert.match(site.details.waHref(), /^https:\/\/wa\.me\/918950575678\?text=/);
  assert.deepEqual(site.details.office, { line1: '', line2: '', mapsQuery: '' }, 'no address is known, so no page names one');
  assert.ok(!('office' in block(site)) && !('city' in block(site)));
  assert.equal(site.book({ label: 'Book a reading' })?.href, '/book/');
  assert.equal(site.fallback(), null);
  assert.equal(typeof site.phrase('how.send'), 'string');
  assert.equal(typeof site.legalPhoneLabel('contact'), 'string');
  assert.equal(site.legalPhoneShown(), true);
  assert.equal(typeof site.timingsMeta(), 'string');
  assert.equal(site.on('reviews'), true);
  assert.equal(site.board.whatsapp, true);
  assert.equal(site.readingsOn.length, 6);
  assert.equal(join(changed((d) => { d.readings.muhurat.on = false; })).readingsOn.length, 5);
  assert.match(site.revision, /^[a-f0-9]{64}$/);
  assert.deepEqual(site.dev, dev);
});

test('the site’s address', () => {
  assert.equal(originOf(undefined), DEFAULT_ORIGIN);
  assert.equal(originOf(new URL('https://example.in/')), 'https://example.in');
});

test('a WhatsApp number of its own: each line shows the number it opens', () => {
  const two = (off: 'call' | 'whatsapp' | null = null) => join(changed((d) => {
    d.details.whatsapp = '919446012345';
    if (off) d.switches[off] = false;
  }));
  const both = two();
  assert.equal(both.details.phoneDisplay, `+91${NBSP}89505${NBSP}75678`);
  assert.equal(both.details.whatsappDisplay, `+91${NBSP}94460${NBSP}12345`);
  assert.equal(both.legalPhoneLabel('contact'), 'Call', 'the number for calls is not offered for WhatsApp');
  const noCalls = two('call');
  assert.equal(noCalls.details.phoneDisplay, noCalls.details.whatsappDisplay, 'with calls off the number is the WhatsApp one');
  assert.equal(noCalls.details.telHref, 'tel:+919446012345');
  assert.equal(noCalls.legalPhoneLabel('contact'), 'WhatsApp');
  assert.equal(two('whatsapp').details.phoneDisplay, both.details.phoneDisplay);
  const one = join(today());
  assert.equal(one.legalPhoneLabel('contact'), 'Call or WhatsApp');
});

test('answers follow the readings that are on: whose questions stay, their lengths, which can be in person', () => {
  const at = (site: SiteState, id: string) => site.questions('questions').find((x) => x.id === id)?.answer;
  const all = join(today());
  assert.match(at(all, 'q-length') ?? '', /^Between 30 and 60 minutes, depending on the reading\. /);
  assert.ok(at(all, 'q-match-online') && at(all, 'q-muhurat') && at(all, 'q-prashna'));

  const few = join(changed((d) => {
    for (const slug of ['marriage-matching', 'muhurat', 'one-question']) d.readings[slug].on = false;
    for (const slug of ['birth-chart', 'career-and-money', 'children-and-family']) d.readings[slug].minutes = 45;
    d.readings['birth-chart'].meetings = ['phone', 'in-person'];
  }));
  for (const id of ['q-match-online', 'q-both-join', 'q-muhurat', 'q-muhurat-ahead', 'q-prashna', 'q-what-to-ask']) assert.equal(at(few, id), undefined, id);
  assert.match(at(few, 'q-length') ?? '', /^45 minutes\. /);
  assert.match(at(few, 'q-in-person') ?? '', /The birth chart reading can also be in person/);

  const everywhere = join(changed((d) => { for (const slug of Object.keys(d.readings)) d.readings[slug].meetings = ['phone', 'in-person']; }));
  assert.match(at(everywhere, 'q-in-person') ?? '', /Every reading can also be in person/);
  const two = join(changed((d) => { for (const slug of ['birth-chart', 'marriage-matching']) d.readings[slug].meetings = ['phone', 'in-person']; }));
  assert.match(at(two, 'q-in-person') ?? '', /The birth chart and marriage matching readings can also be in person/);
});

test('no reading on: the question about their length goes', () => {
  const none = join(changed((d) => { for (const slug of Object.keys(d.readings)) d.readings[slug].on = false; }));
  assert.equal(none.questions('questions').find((x) => x.id === 'q-length'), undefined);
  for (const x of none.questions('questions')) assert.doesNotMatch(x.answer, /Infinity|\{/, x.id);
});

test('email off: no line offers it as a way to write to him', () => {
  const at = (off: string[]) => join(changed((d) => { for (const k of off) if (k === 'booking') d.booking.on = false; else d.switches[k] = false; }));
  const send = (site: SiteState) => site.phrase('how.send').replaceAll(NBSP, ' ');
  assert.equal(send(at([])), 'Date, time and place, by WhatsApp or the booking form.');
  assert.equal(send(at(['whatsapp', 'booking'])), 'Date, time and place, by email.');
  assert.equal(send(at(['whatsapp', 'booking', 'email'])), 'Date, time and place, by phone.');
  assert.deepEqual(writtenWays(at([]).board), ['on WhatsApp', 'by email']);
  assert.deepEqual(writtenWays(at(['email']).board), ['on WhatsApp']);
  assert.deepEqual(writtenWays(at(['whatsapp', 'email']).board), []);
  const followUp = at(['whatsapp', 'email']).questions('questions').find((x) => x.id === 'q-follow-up')?.answer;
  assert.match(followUp ?? '', /^Yes\. A follow-up consultation is easy to&nbsp;schedule\.$/);
});
