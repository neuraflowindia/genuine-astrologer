/* What a customer who cancels gets back, in the pages' words (src/lib/cancellation.ts), for every rule of the booking
   system, and the public key of the human check both booking pages draw (src/lib/turnstile-key.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelRuleWords } from '../src/lib/cancellation.ts';
import { NBSP } from '../src/lib/format.ts';
import { turnstileSiteKey } from '../src/lib/turnstile-key.ts';

const words = (rule: string, hours: number | null = 24) => cancelRuleWords({ rule, hours });
const plain = (s: string | undefined) => s?.replaceAll(NBSP, ' ');

test('the full fee in time, and later one free move', () => {
  const w = words('refund_then_move');
  assert.equal(plain(w?.short), 'Full refund up to 24 hours before your reading. After that, you can move it once, free.');
  assert.deepEqual(w?.cases.map((c) => plain(`${c.when} ${c.what}`)), [
    '24 hours or more before your reading: you get the full fee back, or a new time if you prefer.',
    'Later than that: the fee is not returned, but you can move your reading to a new time once, free, any time before it starts.',
    'After that free move: the fee is not returned.',
  ]);
  assert.match(plain(words('refund_then_move', 48)?.short) ?? '', /^Full refund up to 48 hours before/);
  assert.match(plain(words('refund_then_move', 1)?.short) ?? '', /^Full refund up to 1 hour before/);
});

test('the full fee in time and nothing later; one free move and no refund', () => {
  assert.equal(plain(words('free_until')?.short), 'Cancel 24 hours or more before your reading and you get the full fee back. Later, the fee is not returned.');
  assert.equal(words('free_until')?.cases.length, 2);
  assert.equal(plain(words('one_change')?.short), 'You can move your reading to a new time once, free, up to 24 hours before it starts. If you cancel, the fee is not returned.');
  assert.equal(words('one_change')?.cases.length, 2);
});

test('no words for a rule that promises nothing, or one the website does not know', () => {
  assert.equal(cancelRuleWords(null), null);
  assert.equal(words('talk', null), null);
  assert.equal(words('talk'), null);
  assert.equal(words('moon'), null);
  assert.equal(words('refund_then_move', null), null, 'a rule without its hours');
});

test('the public key of the human check: the live widget’s, or the one a local check names', () => {
  assert.match(turnstileSiteKey({}), /^0x4[A-Za-z0-9_-]+$/);
  assert.equal(turnstileSiteKey({ PUBLIC_TURNSTILE_SITE_KEY: '1x00' }), '1x00');
});
