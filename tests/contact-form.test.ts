import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messageFor } from '../appointment-system/browser/enquiry/messages.mjs';
import { ABOUT, aboutFrom, codeLine, codesUsedUp, LETTER_FIELDS, letterError, letterRefusal, letterRequest, letterStage, type LetterState } from '../src/lib/contact-form.ts';

const receipt = (state: string, sends_remaining = 2) => ({ state, sends_remaining });
const state = (over: Partial<LetterState> = {}): LetterState => ({ started: false, blocked: false, error: '', expired: false, receipt: null, ...over });

test('what a message is about: a question unless the link says otherwise', () => {
  assert.deepEqual(ABOUT.map((a) => a.label), ['Question', 'Booking', 'Complaint']);
  assert.equal(aboutFrom('complaint'), 'complaint');
  assert.equal(aboutFrom('booking'), 'booking');
  assert.equal(aboutFrom(null), 'question');
  assert.equal(aboutFrom('something'), 'question');
});

test('each field says in a few words what is wrong, and nothing once it is right', () => {
  assert.deepEqual(LETTER_FIELDS, ['message', 'name', 'email', 'phone']);
  assert.equal(letterError('message', '  '), 'Write your message.');
  assert.equal(letterError('message', 'Namaste'), '');
  assert.equal(letterError('name', ' a '), 'Enter your name.');
  assert.equal(letterError('name', 'Asha'), '');
  assert.equal(letterError('email', ''), 'Enter your email.');
  for (const wrong of ['asha', 'asha@', 'asha@mail', 'asha@mail.', 'a sha@mail.com', '@mail.com']) assert.equal(letterError('email', wrong), 'Check the email address.', wrong);
  for (const right of ['asha@example.com', ' asha.k+1@mail.co.in ']) assert.equal(letterError('email', right), '', right);
  assert.equal(letterError('phone', ''), '', 'the number can be left out');
  assert.equal(letterError('phone', '98123 45678'), '');
  assert.equal(letterError('phone', '+44 7700 900123'), '');
  assert.equal(letterError('phone', '12345'), 'Enter 10 digits, or start with + and the country code.');
  assert.equal(letterError('phone', '+12'), 'Check the number.');
});

test('the message as the booking system takes it', () => {
  const letter = { about: 'complaint', message: ' The call\ndid not come. ', name: ' Asha   Kaur ', email: ' asha@example.com ', phone: '98123 45678' };
  assert.deepEqual(letterRequest(letter), { name: 'Asha Kaur', email: 'asha@example.com', phone: '+919812345678', subject: 'A complaint', message: 'The call\ndid not come.', source: 'contact', kind: 'contact' });
  assert.deepEqual([letterRequest({ ...letter, about: '', phone: '' }).subject, letterRequest({ ...letter, phone: '' }).phone], ['A question', '']);
});

test('the sheet’s three faces', () => {
  assert.equal(letterStage(state()), 'write');
  assert.equal(letterStage(state({ started: true })), 'write', 'nothing was answered yet');
  assert.equal(letterStage(state({ receipt: receipt('awaiting_verification') })), 'code');
  assert.equal(letterStage(state({ receipt: receipt('received') })), 'received');
});

test('no code left to ask for: the letter is sent again from the start', () => {
  assert.equal(codesUsedUp(state()), false);
  assert.equal(codesUsedUp(state({ expired: true, receipt: receipt('awaiting_verification', 1) })), false);
  assert.equal(codesUsedUp(state({ receipt: receipt('awaiting_verification', 0) })), false, 'the last code still works');
  assert.equal(codesUsedUp(state({ expired: true, receipt: receipt('awaiting_verification', 0) })), true);
  assert.equal(codesUsedUp(state({ receipt: receipt('verification_expired', 0) })), true);
  assert.equal(codesUsedUp(state({ expired: true, receipt: receipt('received', 0) })), false);
});

test('a refusal is one line that says what to do', () => {
  const reach = 'message Vinay Verma on WhatsApp at +91 99999 99999';
  const said = (code: string) => letterRefusal((messageFor as (e: { code: string }) => string)({ code }), reach);
  assert.equal(letterRefusal('', reach), '');
  assert.equal(said('verification_incorrect'), 'That code is not right.');
  assert.equal(said('verification_expired'), 'That code has run out. Ask for a new one.');
  assert.equal(said('please_wait'), 'Please wait a minute, then try again.');
  assert.equal(said('no_such_code'), `Your message could not be sent. Try again, or ${reach}.`);
  assert.equal(letterRefusal('Something else.', reach), `Your message could not be sent. Try again, or ${reach}.`);
});

test('under the code: that it has run out, or why the last try was refused until another is typed', () => {
  const wrong = (messageFor as (e: { code: string }) => string)({ code: 'verification_incorrect' });
  const waiting = { receipt: receipt('awaiting_verification', 2) };
  assert.equal(codeLine(state(waiting), 'write'), '');
  assert.equal(codeLine(state({ ...waiting, error: wrong }), 'write'), 'That code is not right.');
  assert.equal(codeLine(state({ ...waiting, error: wrong }), 'write', wrong), '');
  assert.equal(codeLine(state({ ...waiting, expired: true, error: wrong }), 'write', wrong), 'That code has run out. Ask for a new one.');
  assert.equal(codeLine(state({ expired: true, receipt: receipt('awaiting_verification', 0) }), 'write'), 'No more codes for this message. Go back and send it again.');
});
