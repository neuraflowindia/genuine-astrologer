/* "My booking": the name and number as the booking system takes them, the field errors, the list lines, one booking's
   rows and the refusal lines (src/lib/my-booking.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanName,
  clock,
  dayLong,
  detailRows,
  fieldError,
  lengthText,
  listLine,
  phoneE164,
  refusalText,
  rupees,
  type LookupRow,
  type Receipt,
} from '../src/lib/my-booking.ts';

const NB = '\u00a0';
const ROW: LookupRow = {
  request_id: '3f2a6c1e-8a51-4c8e-9b0d-1f7a2e5c9d40',
  service_name: 'Marriage matching',
  starts_at: '2026-12-19T05:30:00Z',
  ends_at: '2026-12-19T06:30:00Z',
  timezone: 'Asia/Kolkata',
  appointment_state: 'confirmed',
  display_duration: true,
  booking_number: '40217385',
};
const RECEIPT: Receipt = {
  ...ROW,
  payment_method: 'direct',
  amount_paise: 210000,
  amount_due_paise: 210000,
  captured_paise: 0,
  refunded_paise: 0,
  meeting_mode: 'phone',
  meet_url: null,
  location: null,
  direct_note: { en: 'At the reading, by UPI or cash' },
  receipt_number: null,
};

test('the mobile number is read as Book reads it', () => {
  assert.equal(phoneE164('98765 43210'), '+919876543210');
  assert.equal(phoneE164('098765 43210'), '+919876543210');
  assert.equal(phoneE164('919876543210'), '+919876543210');
  assert.equal(phoneE164('+91 98765-43210'), '+919876543210');
  assert.equal(phoneE164('0091 98765 43210'), '+919876543210');
  assert.equal(phoneE164('+91 12345 67890'), '', 'an Indian mobile starts with 6 to 9');
  assert.equal(phoneE164('+44 7700 900123'), '+447700900123');
  assert.equal(phoneE164('+1 23'), '', 'too short');
  assert.equal(phoneE164('7700 900123', '44'), '+447700900123');
  assert.equal(phoneE164('07700 900123', '+44'), '+447700900123', 'the trunk 0 is not dialled after a country code');
  assert.equal(phoneE164('123', '44'), '');
  assert.equal(phoneE164('98765 43210', ''), '+919876543210', 'an empty code box means 91');
  assert.equal(phoneE164('12345'), '');
  assert.equal(phoneE164(''), '');
  assert.equal(phoneE164('98765x43210'), '', 'letters are never part of a number');
  assert.equal(phoneE164('98+76543210'), '', 'a + only at the start');
});

test('the name is trimmed and checked; the field errors are a few words', () => {
  assert.equal(cleanName('  Priya   Sharma '), 'Priya Sharma');
  assert.equal(cleanName('P'), '');
  assert.equal(cleanName('x'.repeat(101)), '');
  assert.equal(fieldError('name', ''), 'Please enter your name.');
  assert.equal(fieldError('name', 'P'), 'Please enter your name as you gave it when booking.');
  assert.equal(fieldError('name', 'Priya'), '');
  assert.equal(fieldError('phone', ' '), 'Please enter your mobile number.');
  assert.equal(fieldError('phone', '98765'), 'Please enter a 10-digit mobile number, for example 98765 43210.');
  assert.equal(fieldError('phone', '+44 12'), 'Please check the number.');
  assert.equal(fieldError('phone', '12', '44'), 'Please check the number.');
  assert.equal(fieldError('phone', '98765 43210'), '');
});

test('days, times, lengths and amounts read as the rest of the website writes them', () => {
  assert.equal(dayLong(ROW.starts_at, 'Asia/Kolkata'), `Saturday 19${NB}December 2026`);
  assert.equal(clock(ROW.starts_at, 'Asia/Kolkata'), `11:00${NB}am`);
  assert.equal(clock('2026-12-19T12:15:00Z', 'Asia/Kolkata'), `5:45${NB}pm`);
  assert.equal(lengthText(ROW.starts_at, ROW.ends_at), `60${NB}minutes`);
  assert.equal(lengthText('2026-12-19T05:30:00Z', '2026-12-19T06:15:00Z'), `45${NB}minutes`);
  assert.equal(rupees(210000), '₹2,100');
  assert.equal(rupees(11000050), '₹1,10,000.5');
});

test('a list line names the reading, its day and time and number; the state shows only when it is not simply booked', () => {
  const before = Date.parse('2026-12-18T00:00:00Z'), after = Date.parse('2026-12-20T00:00:00Z');
  assert.deepEqual(listLine(ROW, before), {
    id: ROW.request_id, reading: 'Marriage matching', when: `Saturday 19${NB}December 2026, 11:00${NB}am`, number: '40217385',
    state: 'Booked', quiet: true, past: false,
  });
  assert.equal(listLine(ROW, after).past, true);
  const states: [LookupRow['appointment_state'], string][] = [['cancelled', 'Cancelled'], ['held', 'Being booked'], ['expired', 'Not completed'], ['payment_review', 'Payment being checked']];
  for (const [s, word] of states) {
    const l = listLine({ ...ROW, appointment_state: s }, before);
    assert.equal(l.state, word);
    assert.equal(l.quiet, false);
  }
});

test('one booking’s rows: day and time, length, way to talk, payment (the reading is the heading)', () => {
  assert.deepEqual(detailRows(RECEIPT), [
    { label: 'Day and time', value: `Saturday 19${NB}December 2026, 11:00${NB}am`, sub: 'Indian time' },
    { label: 'Length', value: `60${NB}minutes` },
    { label: 'Way to talk', value: 'Phone call', sub: 'Vinay will call you on the number you booked with.' },
    { label: 'Payment', value: '₹2,100', sub: 'You pay in advance. Vinay sends you the payment details.' },
  ]);
  const away = detailRows({ ...RECEIPT, timezone: 'Europe/London', display_duration: false });
  assert.equal(away[0].sub, undefined, 'another time zone is not called Indian time');
  assert.ok(!away.some((r) => r.label === 'Length'), 'no length while the booking system hides it');
});

test('every way to talk and every payment reads as it should', () => {
  const meetLater = detailRows({ ...RECEIPT, meeting_mode: 'google_meet' }).find((r) => r.label === 'Way to talk');
  assert.deepEqual(meetLater, { label: 'Way to talk', value: 'Video call', sub: 'Vinay sends you the Google Meet link before the reading.' });
  const meet = detailRows({ ...RECEIPT, meeting_mode: 'google_meet', meet_url: 'https://meet.google.com/abc-defg-hij' }).find((r) => r.label === 'Way to talk');
  assert.deepEqual(meet?.link, { href: 'https://meet.google.com/abc-defg-hij', text: 'Join on Google Meet' });
  const place = { name: 'Genuine Astrologer', address: 'Lajpat Nagar II, New Delhi 110024', maps_url: 'https://maps.google.com/?q=x' };
  const visit = detailRows({ ...RECEIPT, meeting_mode: 'in_person', location: place }).find((r) => r.label === 'Way to talk');
  assert.equal(visit?.sub, 'Genuine Astrologer, Lajpat Nagar II, New Delhi 110024');
  assert.equal(visit?.link?.href, place.maps_url);
  assert.ok(!detailRows({ ...RECEIPT, meeting_mode: 'internal' }).some((r) => r.label === 'Way to talk'));
  const pay = (over: Partial<Receipt>) => detailRows({ ...RECEIPT, ...over }).at(-1);
  assert.deepEqual(pay({ appointment_state: 'cancelled', amount_due_paise: 0 }), { label: 'Payment', value: 'Nothing to pay' });
  assert.equal(pay({ appointment_state: 'cancelled', payment_method: 'online', captured_paise: 210000, refunded_paise: 210000 })?.value, 'Refunded ₹2,100');
  assert.deepEqual(pay({ payment_method: 'online', captured_paise: 210000, receipt_number: 'GA/2026-27/0042' }), { label: 'Payment', value: 'Paid ₹2,100', sub: 'Receipt GA/2026-27/0042' });
  assert.deepEqual(pay({ payment_method: 'online', captured_paise: 0 }), { label: 'Payment', value: '₹2,100, payment being checked', sub: undefined });
  assert.equal(pay({ direct_note: undefined })?.sub, 'You pay in advance. Vinay sends you the payment details.', 'the line is the website’s own, whatever note the booking system keeps');
});

test('a refusal is one line that says what to do', () => {
  assert.equal(refusalText('please_wait', ''), 'Too many tries in a short time. Please wait a minute, then try again.');
  assert.equal(refusalText('invalid_name', ''), 'Please enter your name as you gave it when booking.');
  assert.equal(refusalText('booking_unavailable', '+91 99999 99999'), 'Bookings can’t be looked up here just now. Please contact Vinay at +91 99999 99999.');
  assert.equal(refusalText('access_unavailable', ''), 'Bookings can’t be looked up here just now.');
  assert.equal(refusalText('temporarily_unavailable', ''), 'We couldn’t reach the booking system. Please try again.');
});
