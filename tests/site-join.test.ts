/* The join of the settings with the prose (src/lib/site-join.ts): today's real settings and prose, checked by the real
   content schemas, and the settings edits a room can make (a seventh review, a review removed or hidden, channels off)
   — none of which may take a page down (review finding 1). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { collections } from '../src/content.config.ts';
import { DEFAULT_ORIGIN, joinSite, originOf, type QuestionData, type ReadingProse, type SiteState } from '../src/lib/site-join.ts';
import { NBSP } from '../src/lib/format.ts';
import type { SiteSettings } from '../src/lib/settings-source.ts';
import { writtenWays } from '../src/lib/switches.ts';
import { changed, today } from './helpers.ts';

const content = (name: string) => JSON.parse(readFileSync(new URL(`../src/content/${name}.json`, import.meta.url), 'utf8')) as unknown[];
/* The prose exactly as Astro hands it to the join: each entry checked by the collection's own schema. */
const PROSE = content('readings').map((e) => (collections.readings.schema as any).parse(e) as ReadingProse);
const QUESTIONS = content('questions').map((e) => (collections.questions.schema as any).parse(e) as QuestionData);

const dev = { enabled: false, off: [], unknown: [] };
const join = (settings: SiteSettings, prose: ReadingProse[] = PROSE, questions: QuestionData[] = QUESTIONS): SiteState =>
  joinSite({ settings, readings: prose, questions, origin: DEFAULT_ORIGIN, dev });
const block = (site: SiteState) => JSON.parse(site.publicJson) as Record<string, any>;
const ids = (list: { id: string }[]) => list.map((r) => r.id);

test('today’s settings and prose: every reading credited with the review it names', () => {
  const site = join(today());
  assert.equal(site.readings.length, 6);
  assert.deepEqual(ids(site.reviews), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
  assert.deepEqual(ids(site.reviewsFor('home')), ['r1', 'r2', 'r3']);
  for (const p of PROSE) {
    const r = site.reading(p.id);
    assert.equal(r.review?.id, p.review_id, `${p.id} draws its review`);
    assert.equal(r.review?.readingSlug, p.id);
    assert.equal(r.review?.readingName, p.name);
    assert.equal(r.review?.planetCss, p.planet.css);
    assert.equal(site.reviewFor(p.id)?.id, p.review_id);
  }
  const r1 = site.reviews[0];
  assert.equal(r1.name, `Sunita${NBSP}M.`);
  assert.equal(r1.initials, 'SM');
  assert.equal(r1.credit, `— Sunita${NBSP}M., Jaipur${NBSP}· ${site.reading('marriage-matching').name}`);
  assert.equal(site.reading('muhurat').fee, '₹1,100');
  assert.ok(site.questions('home').length > 0);
  assert.equal(site.questionGroups.length, 4);
  assert.ok(site.questionGroups.every((g) => g.countLabel === `${g.questions.length} ${g.questions.length === 1 ? 'question' : 'questions'}`));
  assert.throws(() => site.reading('tarot'), /Unknown reading "tarot"/);
});

test('a seventh shown review that no reading names: drawn uncredited, no page fails', () => {
  const site = join(
    changed((d) => {
      d.reviews.push({ id: 'r7', name: 'Pooja D.', place: null, text: { en: 'Kind and clear.' }, stars: null, shown: true });
    }),
  );
  const r7 = site.reviews.find((r) => r.id === 'r7');
  assert.ok(r7);
  assert.equal(r7.readingSlug, null);
  assert.equal(r7.readingName, null);
  assert.equal(r7.planetCss, null);
  assert.equal(r7.credit, `— Pooja${NBSP}D.`, 'no place and no reading: nothing dangles');
  assert.ok(site.readings.every((r) => r.review?.id !== 'r7'));
  assert.deepEqual(ids(site.reviewsFor('home')), ['r1', 'r2', 'r3']);
});

test('a review removed from the settings: its reading draws no review section, the rest is unchanged', () => {
  const site = join(changed((d) => { d.reviews = d.reviews.filter((r: { id: string }) => r.id !== 'r6'); }));
  assert.equal(site.reading('one-question').review, null);
  assert.equal(site.reviewFor('one-question'), null);
  assert.equal(site.reading('muhurat').review?.id, 'r5');
  assert.deepEqual(ids(site.reviews), ['r1', 'r2', 'r3', 'r4', 'r5']);
});

test('a hidden review: gone from its reading and from Home; Home’s section goes when all three are hidden', () => {
  const site = join(changed((d) => { d.reviews[2].shown = false; }));
  assert.equal(site.reading('birth-chart').review, null);
  assert.deepEqual(ids(site.reviewsFor('home')), ['r1', 'r2']);
  assert.ok(!ids(site.reviews).includes('r3'));
  const none = join(changed((d) => { for (const r of d.reviews.slice(0, 3)) r.shown = false; }));
  assert.deepEqual(none.reviewsFor('home'), []);
});

test('reviews switched off: no review anywhere', () => {
  const site = join(changed((d) => { d.switches.reviews = false; }));
  assert.ok(site.readings.every((r) => r.review === null));
  assert.deepEqual(site.reviewsFor('home'), []);
  assert.equal(site.questions('home').length > 0, true);
  const noQuestions = join(changed((d) => { d.switches.questions = false; }));
  assert.deepEqual(noQuestions.questions('home'), []);
  assert.ok(noQuestions.readings.every((r) => r.questions.length === 0));
});

test('two readings naming one review: each page credits itself; the review list credits the first', () => {
  const prose = PROSE.map((p) => (p.id === 'one-question' ? { ...p, review_id: 'r5' } : p));
  const site = join(today(), prose);
  assert.equal(site.reading('one-question').review?.readingSlug, 'one-question');
  assert.equal(site.reading('muhurat').review?.readingSlug, 'muhurat');
  assert.equal(site.reviews.find((r) => r.id === 'r5')?.readingSlug, 'muhurat');
  assert.equal(site.reviews.find((r) => r.id === 'r6')?.readingSlug, null);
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
  assert.equal(all.whatsapp, '919999999999');
  assert.equal(all.phone, '+919999999999');
  assert.equal(all.phoneDisplay, `+91${NBSP}99999${NBSP}99999`);
  assert.equal(all.email, 'email@email.com');
  assert.deepEqual(Object.keys(all).slice(0, 5), ['whatsapp', 'phone', 'phoneDisplay', 'email', 'timings'], 'today’s order');

  const quiet = block(join(changed((d) => { d.switches.whatsapp = false; d.switches.call = false; })));
  for (const k of ['whatsapp', 'phone', 'phoneDisplay']) assert.ok(!(k in quiet), `${k} left out`);
  assert.equal(quiet.email, 'email@email.com');
  assert.doesNotMatch(join(changed((d) => { d.switches.whatsapp = false; d.switches.call = false; })).publicJson, /99999/);

  const waOnly = block(join(changed((d) => { d.switches.call = false; d.switches.email = false; })));
  assert.deepEqual([waOnly.whatsapp, waOnly.phone, waOnly.email], ['919999999999', undefined, undefined]);
  assert.ok(waOnly.phoneDisplay, 'the number is shown beside the WhatsApp link');

  const callOnly = block(join(changed((d) => { d.switches.whatsapp = false; d.switches.email = false; })));
  assert.deepEqual([callOnly.whatsapp, callOnly.phone, callOnly.email], [undefined, '+919999999999', undefined]);
  assert.ok(callOnly.phoneDisplay);
  assert.equal(callOnly.features.whatsapp, false);
  assert.equal(callOnly.features.call, true);
});

test('“Can I change or cancel?” names only the ways to reach Vinay that are on', () => {
  const answer = (...off: string[]) => {
    const site = join(changed((d) => { for (const k of off) d.switches[k] = false; }));
    return site.questions('questions').find((q) => q.id === 'q-change')?.answer ?? '';
  };
  assert.equal(
    answer(),
    'Please contact Vinay at <a class="link" data-tel data-setting="phoneDisplay" href="tel:+919999999999">+91&nbsp;99999&nbsp;99999</a> or <a class="link" data-mail data-setting="email" href="mailto:email@email.com">email@email.com</a> as early as you can. The Booking and cancellations page has the&nbsp;details.',
    'today’s words, unchanged',
  );
  for (const off of [[], ['whatsapp'], ['email'], ['whatsapp', 'email'], ['call'], ['call', 'email'], ['call', 'whatsapp']]) {
    const a = answer(...off);
    assert.doesNotMatch(a, /\{reach\}/);
    assert.equal(/data-tel/.test(a), !off.includes('call'), `${off}: the number only while calls are on`);
    assert.equal(/data-mail/.test(a), !off.includes('email'), `${off}: the email only while email is on`);
    assert.equal(/data-wa/.test(a), off.includes('call') && !off.includes('whatsapp'), `${off}: WhatsApp named when calls are off`);
  }
});

test('the public block cannot close its script element', () => {
  const site = join(changed((d) => { d.details.wa_text.contact = 'Hello </script><b>'; }));
  assert.doesNotMatch(site.publicJson, /</);
  assert.equal(block(site).waTextContact, 'Hello </script><b>');
});

test('details, links and wording helpers', () => {
  const site = join(today());
  assert.equal(site.details.telHref, 'tel:+919999999999');
  assert.equal(site.details.mailHref, 'mailto:email@email.com');
  assert.match(site.details.waHref(), /^https:\/\/wa\.me\/919999999999\?text=/);
  assert.equal(site.details.office.mapsQuery, 'Lajpat Nagar II, New Delhi');
  assert.equal(site.book({ label: 'Book a reading' })?.href, '/book/');
  assert.equal(site.fallback(), null);
  assert.equal(typeof site.phrase('how.send'), 'string');
  assert.equal(typeof site.contactLede(), 'string');
  assert.equal(typeof site.contactFormLine(), 'string');
  assert.equal(typeof site.questionsCloseLine(), 'string');
  assert.equal(typeof site.legalPhoneLabel('contact'), 'string');
  assert.equal(typeof site.policyReach('by'), 'string');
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
  assert.equal(both.details.phoneDisplay, `+91${NBSP}99999${NBSP}99999`);
  assert.equal(both.details.whatsappDisplay, `+91${NBSP}94460${NBSP}12345`);
  assert.equal(both.legalPhoneLabel('contact'), 'Call', 'the number for calls is not offered for WhatsApp');
  assert.equal(both.policyReach('verb'), 'call');
  assert.equal(both.policyReach('by'), 'by phone and WhatsApp');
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
  assert.match(followUp ?? '', /^Yes\. A short follow-up within a week is welcome\./);
});
