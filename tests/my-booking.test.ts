/* "My booking": the name and number as the booking system takes them, the field errors, the list lines, one booking's
   rows, what cancelling gives back (before, after and opened again later), what can still be done, and the refusal
   lines (src/lib/my-booking.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actions,
  askHref,
  cancelledLine,
  cleanName,
  clock,
  dayLong,
  detailRows,
  fieldError,
  lengthText,
  listLine,
  moneyBefore,
  ownTime,
  phoneE164,
  phoneShown,
  refusalText,
  rupees,
  sentLine,
  wayName,
  type CancelledMoney,
  type CancelOffer,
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
  server_now: '2026-12-18T00:00:00Z',
  booking_revision: 1,
  payment_method: 'direct',
  amount_paise: 210000,
  amount_due_paise: 210000,
  captured_paise: 0,
  refunded_paise: 0,
  meeting_mode: 'phone',
  meet_url: null,
  location: null,
  receipt_number: null,
};
const NOW = Date.parse(RECEIPT.server_now);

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
  assert.equal(phoneShown('09876543210'), `+91${NB}98765${NB}43210`);
  assert.equal(phoneShown('7400 123456', '44'), `+44${NB}7400${NB}123456`, 'from another country as it was typed');
});

test('the name is trimmed and checked; the field errors are a few words', () => {
  assert.equal(cleanName('  Priya   Sharma '), 'Priya Sharma');
  assert.equal(cleanName('P'), '');
  assert.equal(cleanName('x'.repeat(101)), '');
  assert.equal(fieldError('name', ''), 'Enter the name on the booking.');
  assert.equal(fieldError('name', 'P'), 'Enter the name exactly as on the booking.');
  assert.equal(fieldError('name', 'Priya'), '');
  assert.equal(fieldError('phone', ' '), 'Enter the number you booked with.');
  assert.equal(fieldError('phone', '98765'), 'Enter a 10-digit mobile number, for example 98765 43210.');
  assert.equal(fieldError('phone', '+44 12'), 'Check the number.');
  assert.equal(fieldError('phone', '12', '44'), 'Check the number.');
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

test('the visitor’s own time, only where her clock shows another one', () => {
  assert.equal(ownTime(ROW.starts_at, 'Asia/Kolkata', 'Asia/Calcutta'), '', 'an older name of the same zone');
  assert.equal(ownTime(ROW.starts_at, 'Asia/Kolkata', 'Asia/Colombo'), '');
  assert.equal(ownTime(ROW.starts_at, 'Asia/Kolkata', ''), '');
  assert.equal(ownTime(ROW.starts_at, 'Asia/Kolkata', 'Europe/London'), `5:30${NB}am`);
  assert.equal(ownTime(ROW.starts_at, 'Asia/Kolkata', 'America/New_York'), `12:30${NB}am`);
  assert.equal(ownTime(ROW.starts_at, 'Asia/Kolkata', 'America/Los_Angeles'), `Fri 9:30${NB}pm`);
});

test('a list line names the reading, its day and time and number; the state shows only when it is not simply booked', () => {
  const before = Date.parse('2026-12-18T00:00:00Z'), after = Date.parse('2026-12-20T00:00:00Z');
  assert.deepEqual(listLine(ROW, before), {
    id: ROW.request_id, reading: 'Marriage matching', when: `Saturday 19${NB}December 2026, 11:00${NB}am`, own: '', number: '4021 7385',
    state: 'Booked', quiet: true, past: false,
  });
  assert.equal(listLine(ROW, after).past, true);
  assert.equal(listLine(ROW, before, 'Asia/Kolkata').own, '', 'nothing about time zones on Indian time');
  const far = listLine(ROW, before, 'America/Los_Angeles');
  assert.deepEqual([far.when, far.own], [`Saturday 19${NB}December 2026, 11:00${NB}am`, `Fri 9:30${NB}pm your time`]);
  const states: [LookupRow['appointment_state'], string][] = [['cancelled', 'Cancelled'], ['held', 'Being booked'], ['expired', 'Not completed'], ['payment_review', 'Payment being checked']];
  for (const [s, word] of states) {
    const l = listLine({ ...ROW, appointment_state: s }, before);
    assert.equal(l.state, word);
    assert.equal(l.quiet, false);
  }
});

test('one booking’s rows: day and time, way to talk, fee (the reading and its length are the heading)', () => {
  assert.deepEqual(detailRows(RECEIPT, NOW), [
    { label: 'Day and time', value: `Saturday 19${NB}December 2026, 11:00${NB}am` },
    { label: 'Way to talk', value: 'Audio call', sub: 'Vinay Verma will call you on the number you booked with.' },
    { label: 'Fee', value: '₹2,100', sub: 'Vinay Verma sends you the payment details.' },
  ]);
  assert.equal(detailRows(RECEIPT, NOW, 'Europe/London')[0].sub, `Indian time${NB}· 5:30${NB}am your time`);
  assert.equal(detailRows(RECEIPT, NOW, 'Asia/Kolkata')[0].sub, undefined, 'nothing about time zones on Indian time');
  const elsewhere = detailRows({ ...RECEIPT, timezone: 'Europe/London' }, NOW, 'Europe/Paris');
  assert.equal(elsewhere[0].sub, `6:30${NB}am your time`, 'another time zone is not called Indian time');
});

test('every way to talk, in the pages’ own words', () => {
  const way = (over: Partial<Receipt>, now = NOW) => detailRows({ ...RECEIPT, ...over }, now).find((r) => r.label === 'Way to talk');
  assert.deepEqual(way({ meeting_mode: 'chat', contact_channel: 'whatsapp' }), { label: 'Way to talk', value: 'Text chat on WhatsApp', sub: 'Vinay Verma will write to you on the number you booked with.' });
  assert.equal(way({ contact_channel: 'whatsapp' })?.value, 'WhatsApp call');
  assert.equal(way({ contact_channel: 'phone' })?.value, 'Phone call');
  assert.deepEqual(way({ meeting_mode: 'google_meet' }), { label: 'Way to talk', value: 'Video call', sub: 'The Google Meet link comes before your reading.' });
  assert.deepEqual(way({ meeting_mode: 'google_meet', meet_url: 'https://meet.google.com/abc-defg-hij' })?.link, { href: 'https://meet.google.com/abc-defg-hij', text: 'Join on Google Meet' });
  const place = { name: 'Genuine Astrologer', address: 'Lajpat Nagar II, New Delhi 110024', maps_url: 'https://maps.google.com/?q=x' };
  const visit = way({ meeting_mode: 'in_person', location: place });
  assert.deepEqual([visit?.value, visit?.sub, visit?.link?.href], ['In person', 'Genuine Astrologer, Lajpat Nagar II, New Delhi 110024', place.maps_url]);
  assert.equal(way({ meeting_mode: 'internal' }), undefined);
  assert.equal(wayName({ meeting_mode: 'internal' }), '');
  // a booking that is over or cancelled promises nothing any more
  assert.deepEqual(way({ meeting_mode: 'google_meet', meet_url: 'https://meet.google.com/abc-defg-hij', appointment_state: 'cancelled' }), { label: 'Way to talk', value: 'Video call', over: true });
  assert.deepEqual(way({}, Date.parse(ROW.ends_at)), { label: 'Way to talk', value: 'Audio call' });
});

const ONLINE = { payment_method: 'online', captured_paise: 210000 } as const;
const CANCELLED = { appointment_state: 'cancelled' } as const;

test('the fee, in every state', () => {
  const pay = (over: Partial<Receipt>, now = NOW, money?: CancelledMoney) => detailRows({ ...RECEIPT, ...over }, now, '', money).at(-1);
  assert.deepEqual(pay({ ...ONLINE, receipt_number: 'GA/2026-27/0042' }), { label: 'Fee', value: 'Paid ₹2,100', sub: 'Receipt GA/2026-27/0042' });
  assert.equal(pay({ ...ONLINE, refunded_paise: 50000 })?.value, 'Paid ₹2,100, ₹500 returned');
  assert.equal(pay({ payment_method: 'online' })?.value, '₹2,100, payment being checked');
  assert.equal(pay({ payment_method: 'online', appointment_state: 'expired' })?.value, 'Nothing to pay');
  assert.equal(pay({ ...CANCELLED, amount_due_paise: 0 })?.label, 'Way to talk', 'cancelled with nothing paid here: no fee at all');
  assert.deepEqual(pay({}, Date.parse(ROW.ends_at)), { label: 'Fee', value: '₹2,100' });
  // cancelled: what comes back, never "Paid" while the money returns
  assert.deepEqual(pay({ ...ONLINE, ...CANCELLED, receipt_number: 'GA/2026-27/0042' }, NOW, { refund: 'full', amount_paise: 210000 }), { label: 'Refund', value: '₹2,100', sub: 'Receipt GA/2026-27/0042' });
  assert.deepEqual(pay({ ...ONLINE, ...CANCELLED, refunded_paise: 50000 }, NOW, { refund: 'full', amount_paise: 160000 }), { label: 'Refund', value: '₹1,600 to come, ₹500 returned' });
  assert.deepEqual(pay({ ...ONLINE, ...CANCELLED }, NOW, { refund: 'full', amount_paise: 0 }), { label: 'Refund', value: '₹2,100 returned' });
  assert.deepEqual(pay({ ...ONLINE, ...CANCELLED, refunded_paise: 210000 }), { label: 'Refund', value: '₹2,100 returned' });
  assert.deepEqual(pay({ ...ONLINE, ...CANCELLED }, NOW, { refund: 'none', amount_paise: 0 }), { label: 'Fee', value: 'Paid ₹2,100' });
  assert.deepEqual(pay({ ...ONLINE, ...CANCELLED }), { label: 'Fee', value: 'Paid ₹2,100' });
});

test('the day and time and the way to talk of a cancelled booking are over', () => {
  assert.deepEqual(detailRows({ ...RECEIPT, ...CANCELLED }, NOW).map((r) => r.over), [true, true]);
  assert.ok(detailRows(RECEIPT, NOW).every((r) => r.over === undefined));
});

test('what cancelling gives back, said before the press', () => {
  const offer = (refund: CancelOffer['refund'], amount_paise = 0): CancelOffer => ({ refund, amount_paise, full_until: null, free_move: false });
  assert.equal(moneyBefore(offer('full', 150000), 150000), 'You’ll get your ₹1,500 back in full.');
  assert.equal(moneyBefore(offer('full', 100000), 150000), 'You’ll get ₹1,000 back.', 'a part was returned before');
  assert.equal(moneyBefore(offer('full'), 150000), 'Your payment was already returned.');
  assert.equal(moneyBefore(offer('none'), 150000), 'No refund now.');
  assert.equal(moneyBefore(offer('talk'), 150000), 'Vinay Verma will talk to you about your payment.');
  assert.equal(moneyBefore(offer('nothing_paid'), 0), 'If you have already paid, contact Vinay Verma about your fee.');
});

test('a cancelled booking says what happens to its money, whatever the booking system answers', () => {
  const paid: Receipt = { ...RECEIPT, ...ONLINE, ...CANCELLED };
  const line = (money?: CancelledMoney, over: Partial<Receipt> = {}) => cancelledLine({ ...paid, ...over }, money);
  assert.equal(line({ refund: 'full', amount_paise: 210000 }), `Your ₹2,100 comes back 10 to 12${NB}working days after cancelling.`);
  assert.equal(line({ refund: 'full', amount_paise: 160000 }, { refunded_paise: 50000 }), `₹1,600 comes back 10 to 12${NB}working days after cancelling.`);
  assert.equal(line({ refund: 'full', amount_paise: 0 }), 'Your ₹2,100 has been returned.');
  assert.equal(line({ refund: 'none', amount_paise: 0 }), 'There is no refund.');
  assert.equal(line({ refund: 'talk', amount_paise: 0 }), 'Vinay Verma will talk to you about your payment.');
  const direct = 'If you have already paid, contact Vinay Verma about your fee.';
  assert.equal(line({ refund: 'nothing_paid', amount_paise: 0 }, { payment_method: 'direct', captured_paise: 0 }), direct);
  // the booking system says nothing of it: the receipt does
  assert.equal(line(undefined, { payment_method: 'direct', captured_paise: 0 }), direct);
  assert.equal(line(undefined, { refunded_paise: 210000 }), 'Your ₹2,100 has been returned.');
  assert.equal(line(undefined, { refunded_paise: 50000 }), '₹500 of your ₹2,100 has been returned.');
  assert.equal(line(), 'Contact Vinay Verma about your payment.');
});

test('what can still be done: cancel or move, moving first when cancelling gives nothing back', () => {
  const offer = (refund: CancelOffer['refund']): CancelOffer => ({ refund, amount_paise: 0, full_until: null, free_move: true });
  assert.deepEqual(actions(RECEIPT, offer('full')), ['move', 'cancel']);
  assert.deepEqual(actions(RECEIPT, offer('nothing_paid')), ['move', 'cancel']);
  assert.deepEqual(actions(RECEIPT, offer('none')), ['move', 'cancel']);
  assert.deepEqual(actions(RECEIPT), ['change'], 'customers cannot cancel by themselves: Vinay does both');
  assert.deepEqual(actions({ ...RECEIPT, ...CANCELLED }), []);
  assert.deepEqual(actions({ ...RECEIPT, appointment_state: 'payment_review' }), []);
  assert.deepEqual(actions({ ...RECEIPT, server_now: RECEIPT.starts_at }), [], 'it has started');
});

test('a message to Vinay already holds the booking number', () => {
  assert.equal(decodeURIComponent(askHref('919999999999', 'move', '40217385')), 'https://wa.me/919999999999?text=Namaste Vinay ji, I would like to move my reading. Booking number: 4021 7385.');
  assert.match(decodeURIComponent(askHref('919999999999', 'change', '40217385')), /change or cancel my reading\. Booking number: 4021 7385\.$/);
  assert.match(decodeURIComponent(askHref('919999999999', 'fee', '40217385')), /question about my fee\. Booking number: 4021 7385\.$/);
  assert.equal(askHref('', 'move', '40217385'), '/contact/', 'without WhatsApp, Contact shows the ways to reach him');
});

test('where the code went, without saying whether the number has a booking', () => {
  assert.equal(sentLine('email', '+91 98765 43210'), 'If there’s a booking on +91 98765 43210, it’s on its way to the email you booked with.');
  assert.equal(sentLine('sms', '+91 98765 43210'), 'If there’s a booking on +91 98765 43210, it’s on its way by text message.');
});

test('a refusal is one line that says what to do', () => {
  const reach = 'message Vinay on WhatsApp at +91 99999 99999';
  const contact = ' Message Vinay on WhatsApp at +91 99999 99999.';
  const lines: [string, string][] = [
    ['please_wait', 'Too many tries. Wait a minute, then try again.'],
    ['invalid_name', 'Enter the name exactly as on the booking.'],
    ['code_wrong', 'That code isn’t right. Check it and try again.'],
    ['code_expired', 'That code has expired. Ask for a new one.'],
    ['context_expired', 'That code has expired. Ask for a new one.'],
    ['code_tries_used', 'Too many tries. Ask for a new code.'],
    ['code_wait', 'Wait a moment before asking for a new code.'],
    ['code_sends_used', 'We’ve sent several codes already. Try again later.'],
    ['code_limit_reached', 'We’ve sent several codes already. Try again later.'],
    ['lookup_unavailable', `We can’t send a code just now.${contact}`],
    ['lookup_expired', 'Ask for a new code to see your bookings.'],
    ['booking_not_found', 'Ask for a new code to see your bookings.'],
    ['link_unavailable', 'This link no longer opens a booking. Look it up here.'],
    ['cancel_closed', 'This booking can no longer be cancelled here.'],
    ['turnstile', 'The security check didn’t finish. Try again.'],
    ['turnstile_required', 'The security check didn’t finish. Try again.'],
    ['booking_unavailable', `Bookings can’t be looked up here just now.${contact}`],
    ['page_unavailable', `Bookings can’t be looked up here just now.${contact}`],
    ['temporarily_unavailable', 'We couldn’t reach the booking system. Try again.'],
  ];
  for (const [code, line] of lines) assert.equal(refusalText(code, reach), line, code);
  assert.equal(refusalText('access_unavailable', ''), 'Bookings can’t be looked up here just now.');
});
