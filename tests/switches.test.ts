import assert from 'node:assert/strict';
import { test } from 'node:test';
import questionsJson from '../src/content/questions.json' with { type: 'json' };
import readingsJson from '../src/content/readings.json' with { type: 'json' };
import { SITE_CATALOGUE, SWITCH_KEYS, KEY_PATTERN } from '../src/data/site-catalogue.ts';
import {
  activeVariants, answerFor, applyOff, bookAction, contactFormLine, contactLede, deriveBoard, fallbackAction,
  legalPhoneLabel, legalPhoneShown, mailHref, makeOn, OFF_WORDING, phrase, PHRASES, pick, policyReach, questionsCloseLine, reachPhrase, reachWords,
  settleGrounds, telHref, timingsMeta, waHref, waysOn, type PhraseKey,
} from '../src/lib/switches.ts';
import { changed, everythingOn, today } from './helpers.ts';

type Variants = Record<string, string | null>;
const questions = questionsJson as unknown as { id: string; answer: string; variants: Variants }[];
const readings = readingsJson as unknown as { id: string; send: { icon: string; label: string; variants?: Variants }[] }[];
const board = (...off: string[]) => deriveBoard(applyOff(everythingOn(), off).settings);
const details = today().details;
const q = (id: string) => {
  const found = questions.find((x) => x.id === id);
  assert.ok(found, id);
  return found;
};

test('the catalogue follows 2.0’s rules', () => {
  assert.equal(new Set(SWITCH_KEYS).size, SWITCH_KEYS.length);
  for (const e of SITE_CATALOGUE) {
    assert.match(e.key, KEY_PATTERN);
    assert.ok(['booking', 'contact', 'content', 'offers', 'other'].includes(e.group));
    assert.ok(e.label.en.length >= 1 && e.label.en.length <= 80 && e.label.en.trim() === e.label.en);
  }
});

test('everything on', () => {
  const b = board();
  for (const [k, v] of Object.entries(b)) assert.equal(v, k === 'book-as-whatsapp' || k === 'no-actions' || k === 'call-line' ? false : true, k);
});

test('derived keys', () => {
  let b = board('booking');
  assert.deepEqual([b['book-button'], b['book-as-whatsapp'], b['wa-twin'], b['no-actions']], [true, true, false, false]);
  b = board('booking', 'whatsapp');
  assert.deepEqual([b['book-button'], b['book-as-whatsapp'], b['no-actions'], b['call-line']], [false, false, true, true]);
  b = board('whatsapp', 'call');
  assert.equal(b['call-line'], false);
  assert.equal(board()['code-step'], true);
  assert.equal(board('verify-code')['code-step'], false);
  assert.equal(board('verify-code', 'online-payment')['code-step'], false, 'paying at the reading needs no code: Cloudflare checks the visitor');
  assert.equal(deriveBoard(today())['code-step'], false, 'today: the phone code is off');
  assert.equal(board('contact-form')['contact-form-shown'], false);
  assert.equal(board('whatsapp', 'email')['contact-form-shown'], false);
  assert.equal(board('whatsapp')['contact-form-shown'], true);
  // a way to talk is "on" while any reading that is on offers it
  b = board('birth-chart', 'marriage-matching', 'career-and-money', 'children-and-family');
  assert.equal(b['format:in-person'], false);
  assert.equal(b['format:phone'], true);
  assert.equal(board('in-person')['format:in-person'], false);
  assert.deepEqual(waysOn(board('phone')), ['chat', 'video', 'in-person']);
  // My booking stays while customers can cancel by themselves; it follows how the booking system finds a booking
  b = board('booking');
  assert.equal(b['my-booking'], true);
  assert.equal(board('booking', 'self-cancel')['my-booking'], false);
  assert.equal(board('self-cancel')['my-booking'], true);
  assert.equal(b['lookup-code'], true);
  assert.equal(deriveBoard(changed((d) => { d.booking.lookup = 'name_phone'; }))['lookup-code'], false);
});

test('?off= (dev only) understands today’s keys, the old names, readings and ways to talk', () => {
  const r = applyOff(everythingOn(), ['howItWorks', 'fees', 'onlinePayment', 'muhurat', 'video', 'nonsense', 'reviews']);
  assert.deepEqual(r.unknown, ['nonsense']);
  assert.equal(r.settings.switches['how-it-works'], false);
  assert.equal(r.settings.switches.reviews, false);
  assert.equal(r.settings.booking.fees_shown, false);
  assert.equal(r.settings.booking.online_payment, false);
  assert.equal(r.settings.readings.muhurat.on, false);
  assert.deepEqual(r.settings.readings['birth-chart'].meetings, ['chat', 'phone', 'in-person']);
  assert.equal(today().readings.muhurat.on, true, 'the original is untouched');
});

test('on(): unknown keys stop the page', () => {
  const on = makeOn(board());
  assert.equal(on('reading:muhurat'), true);
  assert.throws(() => on('gift-cards' as never), /Unknown switch key "gift-cards"/);
});

test('links', () => {
  assert.equal(waHref(details), 'https://wa.me/918950575678?text=Namaste%20Vinay%20ji%2C%20I%20would%20like%20to%20book%20a%20reading.');
  assert.equal(waHref(details, { reading: 'muhurat reading' }), 'https://wa.me/918950575678?text=Namaste%20Vinay%20ji%2C%20I%20would%20like%20to%20book%20a%20muhurat%20reading.');
  assert.equal(waHref(details, { contact: true }), 'https://wa.me/918950575678?text=Namaste%20Vinay%20ji%2C%20I%20have%20a%20question.');
  assert.equal(waHref(details, { contact: true, reading: 'muhurat reading' }), 'https://wa.me/918950575678?text=Namaste%20Vinay%20ji%2C%20I%20have%20a%20question%20about%20the%20muhurat%20reading.');
  assert.equal(telHref(details), 'tel:+918950575678');
  assert.equal(mailHref(details), 'mailto:email@email.com');
});

test('Book buttons', () => {
  assert.deepEqual(bookAction(board(), details, { label: 'Book a reading' }), { label: 'Book a reading', href: '/book/', external: false, whatsappIcon: false });
  assert.equal(bookAction(board(), details, { label: 'Book this reading', slug: 'muhurat' })?.href, '/book/?reading=muhurat');
  const chat = bookAction(board('booking'), details, { label: 'Book a reading' });
  assert.deepEqual(chat, { label: 'Ask on WhatsApp', href: waHref(details), external: true, whatsappIcon: true });
  const ask = bookAction(board('booking'), details, { label: 'Book this reading', reading: 'muhurat reading' });
  assert.equal(ask?.label, 'Ask on WhatsApp');
  assert.equal(ask?.href, waHref(details, { reading: 'muhurat reading' }));
  assert.equal(bookAction(board('booking', 'whatsapp'), details, { label: 'Book a reading' }), null);
});

test('the fallback when booking and WhatsApp are off', () => {
  assert.equal(fallbackAction(board(), details), null);
  assert.equal(fallbackAction(board('booking'), details), null);
  assert.deepEqual(fallbackAction(board('booking', 'whatsapp'), details), { label: 'Email Vinay', href: 'mailto:email@email.com', external: false, whatsappIcon: false });
  assert.equal(fallbackAction(board('booking', 'whatsapp', 'email'), details)?.label, 'Call Vinay');
  assert.equal(fallbackAction(board('booking', 'whatsapp', 'email', 'call'), details), null);
});

test('phrases follow today’s rule: both > booking > WhatsApp > on', () => {
  const p = PHRASES['how.send'];
  assert.equal(phrase(board(), 'how.send'), p.on);
  assert.equal(phrase(board('whatsapp'), 'how.send'), p.whatsapp);
  assert.equal(phrase(board('booking'), 'how.send'), p.booking);
  assert.equal(phrase(board('booking', 'whatsapp'), 'how.send'), p.both);
  assert.equal(phrase(board('booking', 'whatsapp'), 'how.summary'), PHRASES['how.summary'].whatsapp);
  assert.equal(phrase(board('booking'), 'readings.close-line'), PHRASES['readings.close-line'].on);
  assert.equal(phrase(board('whatsapp'), 'legal.on-whatsapp'), 'by email');
  assert.equal(phrase(board('booking'), 'contact.visit'), 'Please contact Vinay first, so he can keep the time for you.');
  assert.equal(pick(board('booking', 'whatsapp'), { on: 'a', whatsapp: 'b' }), 'b');
  assert.throws(() => phrase(board(), 'nope' as PhraseKey), /Unknown phrase/);
  assert.equal(OFF_WORDING.readingUnavailable, 'That reading isn’t available at the moment. Choose another.');
});

test('Contact’s and the legal pages’ channel wording', () => {
  assert.equal(contactLede(board()), 'The quickest way to reach Vinay is WhatsApp. You can also call or email him.');
  assert.equal(contactLede(board('whatsapp')), 'You can call or email Vinay.');
  assert.equal(contactLede(board('call')), 'The quickest way to reach Vinay is WhatsApp. You can also email him.');
  assert.equal(contactLede(board('call', 'email')), 'The quickest way to reach Vinay is WhatsApp.');
  assert.equal(contactLede(board('whatsapp', 'email')), 'You can call Vinay.');
  assert.equal(contactLede(board('whatsapp', 'email', 'call')), null);
  assert.equal(contactFormLine(board()), 'Your message opens in WhatsApp or email, ready to send.');
  assert.equal(contactFormLine(board('whatsapp')), 'Your message opens in email, ready to send.');
  assert.equal(contactFormLine(board('email')), 'Your message opens in WhatsApp, ready to send.');
  assert.equal(contactFormLine(board('email', 'whatsapp')), null);
  assert.equal(questionsCloseLine(board()), 'Ask Vinay on WhatsApp or by email. He replies himself.');
  assert.equal(questionsCloseLine(board('whatsapp')), 'Ask Vinay by email. He replies himself.');
  assert.equal(questionsCloseLine(board('whatsapp', 'email')), null);
  assert.equal(legalPhoneLabel(board(), 'contact'), 'Call or WhatsApp');
  assert.equal(legalPhoneLabel(board(), 'grievance'), 'Phone and WhatsApp');
  assert.equal(legalPhoneLabel(board('whatsapp'), 'contact'), 'Call');
  assert.equal(legalPhoneLabel(board('whatsapp'), 'grievance'), 'Phone');
  assert.equal(legalPhoneLabel(board('call'), 'grievance'), 'WhatsApp');
  assert.equal(legalPhoneLabel(board('call', 'whatsapp'), 'contact'), null);
  assert.equal(policyReach(board()), 'by phone and WhatsApp');
  assert.equal(policyReach(board('whatsapp')), 'by phone');
  assert.equal(policyReach(board('call')), 'on WhatsApp');
  assert.equal(legalPhoneShown(board()), true);
  assert.equal(legalPhoneShown(board('whatsapp')), true);
  assert.equal(legalPhoneShown(board('call')), true);
  assert.equal(legalPhoneShown(board('call', 'whatsapp')), false);
  assert.equal(policyReach(board('call', 'whatsapp')), null);
  const t = 'Monday to Saturday, 10 am to 7 pm';
  assert.equal(timingsMeta(board(), t, 'email@email.com'), `Consultation timings: ${t}`);
  assert.equal(timingsMeta(board('booking', 'whatsapp'), t, 'email@email.com'), `Consultation timings: ${t} · email@email.com`);
  assert.equal(timingsMeta(board('booking', 'whatsapp', 'email'), t, 'email@email.com'), `Consultation timings: ${t}`);
});

test('answers: variants of §0.13', () => {
  const which = q('q-which');
  assert.equal(answerFor(which, board()), which.answer);
  assert.equal(answerFor(which, board('whatsapp')), which.variants.whatsapp_off);
  assert.equal(answerFor(which, board('one-question')), which.variants.one_question_off);
  assert.equal(answerFor(which, board('one-question', 'whatsapp')), which.variants.whatsapp_one_question_off);
  assert.equal(answerFor(q('q-someone-else'), board('for-someone-else')), null);
  assert.equal(answerFor(q('q-full-price'), board('fees')), null);
  assert.equal(answerFor(q('q-in-person'), board('in-person')), null);
  assert.equal(answerFor(q('q-pay'), board('online-payment')), q('q-pay').variants.online_payment_off);
  assert.equal(answerFor({ answer: 'a' }, board('whatsapp')), 'a');
  assert.equal(answerFor({ answer: 'a', variants: null }, board()), 'a');
  assert.throws(() => answerFor({ answer: 'a', variants: { snow_off: 'b' } }, board()), /Unknown answer variant/);
  assert.equal(activeVariants(board()).fees_off, false);
  // every variant name in the data is one the switches know
  for (const x of questions) answerFor(x, board());
  for (const r of readings) for (const s of r.send) answerFor({ answer: s.label, variants: s.variants }, board());
  const child = readings.find((r) => r.id === 'children-and-family')?.send.find((s) => s.variants);
  assert.ok(child);
  assert.equal(answerFor({ answer: child.label, variants: child.variants }, board('for-someone-else')), OFF_WORDING.childSlipSomeoneElseOff);
});

test('never three paper grounds in a row', () => {
  assert.deepEqual(settleGrounds(['paper', 'paper', 'paper']), ['paper', 'mist', 'paper']);
  assert.deepEqual(settleGrounds(['paper', 'paper', 'paper', 'paper', 'paper']), ['paper', 'mist', 'paper', 'mist', 'paper']);
  assert.deepEqual(settleGrounds(['paper', 'night', 'paper']), ['paper', 'night', 'paper']);
  assert.deepEqual(settleGrounds([]), []);
});

test('how to reach Vinay: on WhatsApp while that is on, else by the ways that are', () => {
  const tel = '<a class="link" data-tel data-setting="phoneDisplay" href="tel:+918950575678">+91&nbsp;89505&nbsp;75678</a>';
  const mail = '<a class="link" data-mail data-setting="email" href="mailto:email@email.com">email@email.com</a>';
  const wa = '<a class="link" data-wa href="https://wa.me/918950575678?text=Namaste%20Vinay%20ji%2C%20I%20have%20a%20question." rel="noopener" target="_blank">WhatsApp</a>';
  const cases: [string[], string][] = [
    [[], `message Vinay on ${wa}`],
    [['call'], `message Vinay on ${wa}`],
    [['email'], `message Vinay on ${wa}`],
    [['whatsapp'], `contact Vinay at ${tel} or ${mail}`],
    [['whatsapp', 'email'], `contact Vinay at ${tel}`],
    [['call', 'whatsapp'], `contact Vinay at ${mail}`],
  ];
  for (const [off, phrase] of cases) assert.equal(reachPhrase(board(...off), details), phrase, off.join(',') || 'all on');
  const number = '+91 89505 75678';
  assert.equal(reachWords(board(), details, number), 'message Vinay on WhatsApp at +91 89505 75678');
  assert.equal(reachWords(board('whatsapp'), details, number), 'contact Vinay at +91 89505 75678 or email@email.com');
  assert.equal(reachWords(board('whatsapp', 'call'), details, number), 'contact Vinay at email@email.com');
  const odd = { ...details, email: 'a"b<c>&d@x.in' };
  assert.match(reachPhrase(board('whatsapp'), odd), /href="mailto:a&quot;b&lt;c&gt;&amp;d@x\.in">a&quot;b&lt;c&gt;&amp;d@x\.in</);
});
