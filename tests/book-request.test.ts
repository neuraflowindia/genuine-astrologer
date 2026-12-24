/* What Book sends to the booking system (src/lib/book-request.ts): the checkout form and the note Vinay reads, for every kind
   of reading, for the visitor and for someone else. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Answers, asksOf, type Birth, birthText, checkoutForm, dateText, notesOf } from '../src/lib/book-request.ts';
import type { ContactRule } from '../src/lib/settings-source.ts';

const RULE: ContactRule = { phone: ['phone_in', 'whatsapp'] };
const BORN: Birth = { date: '1990-04-12', time: '06:30', rough: '', place: 'Jaipur' };
const reading = (slug: string, kinds = 3) => ({ slug, asks: asksOf(slug), kinds, promise: 'f'.repeat(64) });
const answers = (more: Partial<Answers> = {}): Answers => ({
  reading: reading('birth-chart'), way: 'google_meet', at: '2026-12-28T02:00:00+00:00', language: 'English', name: 'Asha Rao', phone: '+919812345678',
  email: 'asha.rao@example.com', channel: '', other: null, birth: BORN, pair: null, family: [], occasion: null, question: null, notes: '', payment: '', ...more,
});
const plain = (s: string) => s.replaceAll('\u00a0', ' ');
const lines = (a: Answers) => plain(notesOf(a)).split('\n');

test('the visitor’s own reading: only the members that apply', () => {
  assert.deepEqual(checkoutForm(answers(), RULE), {
    full_name: 'Asha Rao', phone: '+919812345678', email: 'asha.rao@example.com', service_id: 'birth-chart', starts_at: '2026-12-28T02:00:00+00:00',
    questions: 1, notes: 'Language: English.', promise: 'f'.repeat(64), booking_for: 'self', language: 'en',
    birth_date: '1990-04-12', birth_time: '06:30', birth_place: 'Jaipur', meeting: 'google_meet',
  });
});

test('for someone else: the reading is in that person’s name, and who books is named beside it', () => {
  const adult = checkoutForm(answers({ other: { name: 'Kiran Rao', minor: false } }), RULE);
  assert.deepEqual([adult.full_name, adult.booker_name, adult.booking_for, adult.declaration], ['Kiran Rao', 'Asha Rao', 'other', true]);
  assert.equal(adult.notes, 'Language: English.\n18 or over: knows and agrees that these details are shared.');
  const child = checkoutForm(answers({ other: { name: 'Meera Rao', minor: true } }), RULE);
  assert.match(String(child.notes), /Under 18: the person booking is their parent or guardian, 18 or older\.$/);
  const own = checkoutForm(answers(), RULE);
  assert.ok(!('booker_name' in own) && !('declaration' in own), 'never for the visitor’s own reading');
});

test('what is not given is not sent', () => {
  const bare = checkoutForm(answers({ reading: { ...reading('birth-chart', 1), promise: null }, email: '', birth: { date: '', time: '', rough: '', place: '' } }), RULE);
  assert.deepEqual([bare.email, bare.promise], [null, '']);
  for (const key of ['birth_date', 'birth_time', 'birth_place', 'meeting', 'contact_channel', 'payment']) assert.ok(!(key in bare), key);
  assert.equal(checkoutForm(answers({ birth: null }), RULE).notes, 'Language: English.');
  assert.deepEqual([checkoutForm(answers({ reading: null, way: '' }), null).service_id, checkoutForm(answers({ payment: 'direct' }), RULE).payment], ['', 'direct']);
  assert.equal(String(checkoutForm(answers({ birth: { ...BORN, place: 'x'.repeat(300) } }), RULE).birth_place).length, 200);
});

test('how a call reaches the visitor is named only when it is not the first way for that number', () => {
  const call = (more: Partial<Answers>, rule: ContactRule | null = RULE) => checkoutForm(answers({ way: 'phone', ...more }), rule).contact_channel;
  assert.equal(call({ channel: 'whatsapp' }), 'whatsapp');
  assert.equal(call({ channel: 'phone' }), undefined);
  assert.equal(call({ phone: '+14165550199', channel: 'phone' }), undefined, 'abroad there is one way only');
  assert.equal(call({ channel: 'whatsapp' }, null), undefined, 'no rule yet');
});

test('a birth time that is not known is told to Vinay', () => {
  assert.deepEqual(lines(answers({ birth: { ...BORN, time: '', rough: 'evening' } })), ['Language: English.', 'Birth time: not known (roughly: evening).']);
  assert.deepEqual(lines(answers({ birth: { ...BORN, time: '', rough: 'not known at all' } }))[1], 'Birth time: not known.');
  assert.ok(!('birth_time' in checkoutForm(answers({ birth: { ...BORN, time: '' } }), RULE)));
});

test('marriage matching: the first person’s birth details are the booking’s, the second’s are in the note', () => {
  const second = { name: 'Neha Joshi', date: '1992-11-03', time: '', rough: 'early morning', place: 'Pune' };
  const a = answers({ reading: reading('marriage-matching'), birth: null, pair: [{ name: 'asha rao ', ...BORN }, second] });
  const form = checkoutForm(a, RULE);
  assert.deepEqual([form.birth_date, form.birth_time, form.birth_place], ['1990-04-12', '06:30', 'Jaipur']);
  assert.deepEqual(lines(a), ['Language: English.', 'Second person: Neha Joshi, born 3 Nov 1992, time not known (roughly: early morning), Pune.', 'The other person, or their family, shared these details for matching.']);
  assert.equal(lines({ ...a, name: 'Suresh Rao' })[1], 'First person: asha rao.', 'named when it is not the visitor');
});

test('children and family: every other member, and what was agreed for them', () => {
  const grown = { name: 'Rohan Rao', minor: false, ...BORN }, child = { name: 'Meera Rao', minor: true, ...BORN, date: '2015-01-31', time: '17:05' };
  const a = answers({ reading: reading('children-and-family'), family: [grown, child] });
  assert.deepEqual(lines(a).slice(1), [
    'Family member: Rohan Rao, 18 or over, born 12 Apr 1990, 6:30 am, Jaipur.', 'Family member: Meera Rao, under 18, born 31 Jan 2015, 5:05 pm, Jaipur.',
    'The grown-up family members know and agree.', 'For the family members under 18, a parent or guardian, 18 or older, agreed.',
  ]);
  assert.equal(lines({ ...a, family: [grown] }).length, 3);
});

test('muhurat and one question: the occasion, or the question, with its city', () => {
  const occasion = { what: 'Wedding', from: '2027-02-01', to: '2027-03-15', city: 'Delhi' };
  assert.deepEqual(lines(answers({ reading: reading('muhurat'), birth: null, occasion })), ['Language: English.', 'Occasion: Wedding.', 'Dates: 1 Feb 2027 to 15 Mar 2027.', 'City: Delhi.']);
  const ask = (text: string, city: string) => lines(answers({ reading: reading('one-question'), birth: null, question: { text, city } }));
  assert.deepEqual(ask('Should I take the new job?', 'Jaipur'), ['Language: English.', 'Question: Should I take the new job?', 'City: Jaipur.']);
  assert.deepEqual(ask('क्या मैं नौकरी बदलूँ।', ''), ['Language: English.', 'Question: क्या मैं नौकरी बदलूँ।']);
});

test('every line of the note ends as a sentence, so it still reads well when the lines are joined', () => {
  const note = notesOf(answers({ notes: 'We live in Pune\n\n  Please look at the year ahead! \nShe said "come soon."' }));
  assert.equal(note.replaceAll('\n', ' '), 'Language: English. Notes: We live in Pune. Please look at the year ahead! She said "come soon."');
});

test('birth details in words', () => {
  assert.equal(plain(birthText({ ...BORN, time: '00:05' })), '12 Apr 1990, 12:05 am, Jaipur');
  assert.equal(plain(birthText({ ...BORN, time: '12:00', place: '' })), '12 Apr 1990, 12:00 pm');
  assert.equal(dateText(''), '');
});
