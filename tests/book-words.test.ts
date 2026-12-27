/* Book's words that follow the booking (src/lib/book-words.ts): cancelling, the agreement, what comes next, the calendar. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agreement, calendarFile, cancelLine, nextLine } from '../src/lib/book-words.ts';

const HOUR = 3_600_000;
const now = Date.parse('2026-12-24T06:30:00Z');
const plain = (s: string) => s.replaceAll('\u00a0', ' ');
const RULE = { rule: 'refund_then_move', hours: 24 };

test('one line on cancelling, by how far ahead the reading is', () => {
  assert.equal(plain(cancelLine(RULE, now + 24 * HOUR, now)), 'Full refund up to 24 hours before. After that, you can move it once, free.');
  assert.equal(cancelLine(RULE, now + 24 * HOUR - 1, now), 'You can move it once, free, before it starts.');
  assert.match(plain(cancelLine({ rule: 'free_until', hours: 24 }, now, now)), /^Cancel 24 hours or more before your reading/);
  assert.equal(cancelLine({ rule: 'talk', hours: null }, now, now), '');
  assert.equal(cancelLine(null, now, now), '');
  assert.equal(cancelLine({ rule: 'refund_then_move', hours: null }, now, now), '');
});

test('what the visitor agrees to: how Vinay may message them, by what is on', () => {
  const said = (how: string) => `I agree that Vinay Verma may use these details for my reading, keep them in his booking records and message me about it ${how}.`;
  assert.equal(agreement(['email'], true), said('by email and WhatsApp'));
  assert.equal(agreement([], true), said('on WhatsApp'));
  assert.equal(agreement(['sms', 'email', 'whatsapp'], true), said('by email, text message and WhatsApp'));
  assert.equal(agreement([], false), said('by email'));
});

test('what comes next, for each way, with and without the number and the email', () => {
  const to = { phone: '+91 98123 45678', email: 'asha.rao@example.com' }, none = { phone: '', email: '' };
  const mail = { mail: true, link: false }, off = { mail: false, link: false };
  assert.equal(nextLine('chat', 'whatsapp', to, mail), 'Vinay Verma will write to you on WhatsApp at +91 98123 45678.');
  assert.equal(nextLine('chat', 'whatsapp', none, mail), 'Vinay Verma will write to you on WhatsApp.');
  assert.equal(nextLine('phone', 'whatsapp', to, mail), 'Vinay Verma will call you on WhatsApp at +91 98123 45678.');
  assert.equal(nextLine('phone', 'phone', to, mail), 'Vinay Verma will call you on +91 98123 45678.');
  assert.equal(nextLine('phone', null, none, mail), 'Vinay Verma will call you.');
  assert.equal(nextLine('google_meet', null, to, mail), 'Your Google Meet link is on its way to asha.rao@example.com.');
  assert.equal(nextLine('google_meet', null, none, mail), 'Your Google Meet link is on its way to your email.');
  assert.equal(nextLine('google_meet', null, to, off), 'Vinay Verma sends you the Google Meet link.');
  assert.equal(nextLine('google_meet', null, to, { mail: true, link: true }), 'Your Google Meet link is below.');
  assert.equal(nextLine('in_person', null, to, mail), 'You meet Vinay Verma at the place below.');
});

test('the calendar file: the time, the place, a reminder, lines no longer than 75 characters', () => {
  const file = calendarFile({
    number: '12345678', name: 'Career, and money; now', startsAt: Date.parse('2026-12-26T07:00:00Z'), endsAt: Date.parse('2026-12-26T07:45:00Z'),
    where: 'https://meet.google.com/abc-defg-hij', now, notes: ['Vinay Verma calls you on WhatsApp.', 'Booking number: 12345678', 'To change or cancel, please contact Vinay at +91 98765 43210 or vinay@example.com.'],
  });
  const lines = file.split('\r\n');
  for (const l of lines) assert.ok(l.length <= 75, l);
  assert.ok(lines.includes('DTSTART:20261226T070000Z') && lines.includes('DTEND:20261226T074500Z') && lines.includes('UID:12345678@genuine-astrologer'));
  assert.ok(lines.includes('SUMMARY:Reading with Vinay Verma: Career\\, and money\\; now'));
  assert.ok(lines.includes('LOCATION:https://meet.google.com/abc-defg-hij') && lines.includes('TRIGGER:-PT1H'));
  assert.match(file.replaceAll('\r\n ', ''), /DESCRIPTION:Vinay Verma calls you on WhatsApp\.\\nBooking number: 12345678\\nTo change or cancel/);
  assert.ok(file.endsWith('END:VCALENDAR\r\n'));
});
