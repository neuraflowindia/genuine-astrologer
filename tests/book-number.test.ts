/* The number Book asks for (src/lib/book-number.ts): its label by way and country, how a call reaches it, and how the
   visitor reads it back. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numberField, numberSoFar, numberText } from '../src/lib/book-number.ts';
import type { ContactRule } from '../src/lib/settings-source.ts';

const RULE: ContactRule = { phone: ['phone_in', 'whatsapp'] };

test('the number as far as it is typed, with its country code', () => {
  assert.equal(numberSoFar('', '91'), '+91');
  assert.equal(numberSoFar('98123 45678', '91'), '+919812345678');
  assert.equal(numberSoFar('(416) 555-0199', '1'), '+14165550199');
  assert.equal(numberSoFar(' +44 7400 123456', '91'), '+447400123456', 'its own code counts');
  assert.equal(numberSoFar('0044 7400', '91'), '+447400');
});

test('the number read back: an Indian one in two groups, one from another country as typed, always with its code', () => {
  assert.equal(numberText('98123 45678', '91', '+919812345678'), '+91 98123 45678');
  assert.equal(numberText('098123-45678', '91', '+919812345678'), '+91 98123 45678');
  assert.equal(numberText('(416) 555-0199', '1', '+14165550199'), '+1 (416) 555-0199');
  assert.equal(numberText('+44 7400 123456', '91', '+447400123456'), '+44 7400 123456');
  assert.equal(numberText('0044 7400 123456', '91', '+447400123456'), '+44 7400 123456', 'the zeros of a call abroad become a "+"');
  assert.equal(numberText('00 44 7400 123456', '91', '+447400123456'), '+44 7400 123456');
  assert.equal(numberText('981', '91', ''), '981', 'not a number yet');
});

test('a chat and a video call ask for the WhatsApp number, with nothing to choose; a mobile number while Vinay is not on WhatsApp', () => {
  for (const number of ['+919812345678', '+14165550199', '+91']) {
    assert.deepEqual(numberField(RULE, 'chat', number, ''), { label: 'WhatsApp number', choices: [], channel: 'whatsapp', reachable: true });
    const video = numberField(RULE, 'google_meet', number, '');
    assert.deepEqual([video.label, video.choices, video.reachable], ['WhatsApp number', [], true]);
    assert.equal(numberField(RULE, 'google_meet', number, '', false).label, 'Mobile number');
    assert.equal(numberField(RULE, 'chat', number, '', false).label, 'WhatsApp number');
  }
});

test('a call to an Indian number: by phone, or on WhatsApp when picked', () => {
  const first = numberField(RULE, 'phone', '+91', '');
  assert.equal(first.label, 'Phone number');
  assert.deepEqual(first.choices, [{ value: 'phone', label: 'Phone call' }, { value: 'whatsapp', label: 'WhatsApp call' }]);
  assert.equal(first.channel, 'phone');
  assert.equal(numberField(RULE, 'phone', '+919812345678', 'whatsapp').channel, 'whatsapp');
});

test('a call to a number abroad: on WhatsApp, with nothing to choose, whatever was picked before', () => {
  for (const picked of ['', 'phone', 'whatsapp']) {
    assert.deepEqual(numberField(RULE, 'phone', '+14165550199', picked), { label: 'WhatsApp number', choices: [], channel: 'whatsapp', reachable: true });
  }
});

test('no way to reach that number; and no rule yet, as before the new settings', () => {
  assert.equal(numberField({ phone: ['phone_in'] }, 'phone', '+447400123456', '').reachable, false);
  assert.equal(numberField({ phone: ['phone_in'] }, 'phone', '+919812345678', '').reachable, true);
  const none = numberField(null, 'phone', '+447400123456', '');
  assert.deepEqual([none.label, none.choices, none.channel, none.reachable], ['Phone number', [], null, true]);
});
