/* The review on Book's last step (src/lib/book-review.ts): every answer once, one row for each step it is changed in. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../src/lib/book-request.ts';
import { reviewRows, type Worded } from '../src/lib/book-review.ts';

const BORN = { date: '1990-04-12', time: '06:30', rough: '', place: 'Jaipur' };
const answers = (more: Partial<Answers> = {}): Answers => ({
  reading: { slug: 'birth-chart', asks: 'birth', kinds: 3, promise: null }, way: 'google_meet', at: '', language: 'English', name: 'Asha Rao', phone: '+919812345678',
  email: 'asha.rao@example.com', channel: '', other: null, birth: BORN, pair: null, family: [], occasion: null, question: null, notes: '', payment: '', ...more,
});
const WORDED: Worded = { reading: 'Birth chart reading', length: '45 minutes', way: 'Video call on Google Meet', when: 'Monday 28 December, 7:30 am', own: '', phone: '+91 98123 45678' };
const drawn = (a: Answers, w: Partial<Worded> = {}) =>
  reviewRows(a, { ...WORDED, ...w }).map((r) => [r.step, r.label, ...r.lines.map((l) => [l.lead && `*${l.lead}*`, l.rest].filter(Boolean).join(', ').replaceAll('\u00a0', ' '))]);

test('the visitor’s own birth chart reading', () => {
  assert.deepEqual(drawn(answers()), [
    [1, 'Your reading', '*Birth chart reading*, 45 minutes', 'Video call on Google Meet, English'],
    [2, 'Day and time', '*Monday 28 December, 7:30 am*'],
    [3, 'Your details', '*Asha Rao*', '+91 98123 45678, asha.rao@example.com'],
    [4, 'Birth details', '*Born 12 Apr 1990*, 6:30 am, Jaipur'],
  ]);
  assert.deepEqual(drawn(answers({ email: '' }), { own: 'Indian time · Sun 9:00 pm your time' }).slice(1, 3), [
    [2, 'Day and time', '*Monday 28 December, 7:30 am*', 'Indian time · Sun 9:00 pm your time'], [3, 'Your details', '*Asha Rao*', '+91 98123 45678'],
  ]);
});

test('for someone else: the person the reading is for leads, then who books', () => {
  const row = (minor: boolean, asks: 'birth' | 'family' = 'birth') => drawn(answers({ other: { name: 'Kiran Rao', minor }, reading: { slug: 'x', asks, kinds: 3, promise: null } }))[2].slice(2);
  assert.deepEqual(row(false), ['*Kiran Rao*', 'Booked by Asha Rao', '+91 98123 45678, asha.rao@example.com']);
  assert.equal(row(true)[0], '*Kiran Rao*, under 18');
  assert.equal(row(true, 'family')[0], '*Kiran Rao*, your child');
});

test('what each reading asks about, in the last row', () => {
  const last = (more: Partial<Answers>) => drawn(answers({ birth: null, ...more })).at(-1);
  assert.deepEqual(last({ question: { text: 'Should I move?', city: 'Jaipur' } }), [4, 'Your question', 'Should I move?', 'Jaipur']);
  assert.deepEqual(last({ occasion: { what: 'Wedding', from: '2027-02-01', to: '2027-03-15', city: 'Delhi' }, birth: { date: '', time: '', rough: '', place: 'Pune' } }),
    [4, 'The occasion', '*Wedding*', '1 Feb 2027 to 15 Mar 2027, Delhi', 'time not known, Pune']);
  assert.deepEqual(last({ pair: [{ name: 'Asha', ...BORN }, { name: 'Dev', ...BORN, time: '' }] }),
    [4, 'Birth details', '*Asha*, born 12 Apr 1990, 6:30 am, Jaipur', '*Dev*, born 12 Apr 1990, time not known, Jaipur']);
  assert.deepEqual(last({ birth: BORN, family: [{ name: 'Meera', minor: true, ...BORN }], notes: 'We live in Pune' }),
    [4, 'Birth details', '*Born 12 Apr 1990*, 6:30 am, Jaipur', '*Meera*, under 18, born 12 Apr 1990, 6:30 am, Jaipur', 'Note: We live in Pune']);
});

test('nothing asked and nothing added: no last row; a note alone has its own', () => {
  assert.equal(drawn(answers({ birth: null })).length, 3);
  assert.deepEqual(drawn(answers({ birth: null, notes: 'Call after 6' })).at(-1), [4, 'Your note', 'Note: Call after 6']);
});
