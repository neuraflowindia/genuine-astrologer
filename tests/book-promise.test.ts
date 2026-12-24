/* Terms that changed while the visitor was booking (src/lib/book-promise.ts): the review is drawn from the new ones. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type BookingPromise, changedTerms } from '../src/lib/book-promise.ts';

const WAYS = [{ key: 'chat', kind: 'chat' }, { key: 'phone', kind: 'phone' }, { key: 'video', kind: 'google_meet' }];
const DIGEST = 'a'.repeat(64);
const promise = (more: object = {}): BookingPromise => ({
  payment: 'direct', amount_paise: 160_000, pricing_kind: 'fixed', maximum_questions: 1, duration_minutes: 60, cancellation: { rule: 'refund_then_move', hours: 24 }, ...more,
} as BookingPromise);

test('a new fee and length, paid to Vinay', () => {
  const c = changedTerms(promise(), DIGEST, WAYS);
  assert.equal(c.reading.promise, DIGEST);
  assert.equal(c.reading.fee, '₹1,600');
  assert.equal(c.reading.fees, null);
  assert.equal(c.reading.minutes, 60);
  assert.match(c.reading.length, /^60.minutes$/);
  assert.equal(c.formats, null, 'no ways named: none is gone');
  assert.deepEqual(c.terms, { online: false, code: false, cancellation: { rule: 'refund_then_move', hours: 24 }, contactRule: null });
});

test('now paid online, with a fee for each way, one way gone and a rule for the number', () => {
  const rule = { phone: ['phone_in'] };
  const c = changedTerms(promise({ payment: 'online', meetings: ['chat', 'phone'], fees: { chat: 90_000 }, contact_rule: rule }), DIGEST, WAYS);
  assert.equal(c.reading.fee.replace('\u00a0', ' '), 'from ₹900');
  assert.deepEqual(c.reading.fees, { chat: '₹900', phone: '₹1,600' });
  assert.deepEqual(c.formats, ['chat', 'phone']);
  assert.equal(c.terms.online, true);
  assert.deepEqual(c.terms.contactRule, rule);
});

test('the mobile code is asked for again', () => {
  assert.equal(changedTerms(promise({ phone_code: true }), DIGEST, WAYS).terms.code, true);
});
