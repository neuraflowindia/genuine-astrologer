/* my-booking.ts — what "My booking" (/my-booking/) shows, worked out without the page: the number (and name) as the
   booking system takes them, each booking's line in the list, one booking's rows, what a customer who cancels gets
   back, what can still be done about a booking, and the few words for each refusal. The page (src/scripts/my-booking.ts) asks the booking system through its
   browser modules (src/scripts/my-booking-package.ts) and draws what these functions return. Everything shown comes from
   the booking system's answer, which never carries the visitor's note, birth details, phone or email. */
import { REFUND_DAYS } from './cancellation.ts';
import { callName } from './call-name.ts';
import { bookingNumber, capital, WAY_WORDS } from './format.ts';

/** A row of the list, as the lookup answers it (format-3-lookup.mjs, checkedRow). */
export interface LookupRow {
  request_id: string;
  service_name: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  appointment_state: 'held' | 'expired' | 'confirmed' | 'cancelled' | 'payment_review';
  display_duration: boolean;
  booking_number: string;
}

/** The receipt facts of one booking that the page shows (format-3.mjs, checkedReceipt3). */
export interface Receipt extends LookupRow {
  /** the booking system's own clock when it answered */
  server_now: string;
  payment_method: 'online' | 'direct';
  amount_paise: number;
  amount_due_paise: number;
  captured_paise: number;
  refunded_paise: number;
  /** changed by every move of the booking; cancelling names the one the page shows */
  booking_revision: number;
  meeting_mode: 'chat' | 'phone' | 'google_meet' | 'in_person' | 'internal';
  /** what a chat or a call is on; missing where the booking system has no rule for it */
  contact_channel?: 'whatsapp' | 'phone';
  meet_url: string | null;
  location: { name: string; address: string; maps_url: string } | null;
  receipt_number: string | null;
}

/** What cancelling means now, as the booking system answers it (format-3-lookup.mjs, checkedOffer). */
export interface CancelOffer {
  refund: 'full' | 'none' | 'talk' | 'nothing_paid';
  /** what comes back; 0 with `full`: all of it was returned already */
  amount_paise: number;
  full_until: string | null;
  /** one free move to another time is still left */
  free_move: boolean;
}

/** What comes back of a cancelled booking's money, whenever it is opened (format-3-lookup.mjs, checkedCancelled). */
export type CancelledMoney = Pick<CancelOffer, 'refund' | 'amount_paise'>;

/** The mobile number in the international form the booking system stores, or '' when it cannot be one. The same
    reading as Book's: 91 is the country code unless the number carries its own "+" or "00". */
export function phoneE164(value: string, cc = '91'): string {
  const s = value.trim();
  if (!s || /[^\d\s\-+().]/.test(s) || s.lastIndexOf('+') > 0) return '';
  let d = s.replace(/\D/g, '');
  if (s.startsWith('+') || d.startsWith('00')) {
    if (!s.startsWith('+')) d = d.slice(2);
    if (d.startsWith('91')) return /^91[6-9]\d{9}$/.test(d) ? `+${d}` : '';
    return d.length >= 8 && d.length <= 15 ? `+${d}` : '';
  }
  const code = cc.replace(/\D/g, '') || '91';
  if (code === '91') {
    if (/^0[6-9]\d{9}$/.test(d)) d = d.slice(1);
    if (/^91[6-9]\d{9}$/.test(d)) d = d.slice(2);
    return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : '';
  }
  d = d.replace(/^0/, '');
  return d.length >= 6 && (code + d).length >= 8 && (code + d).length <= 15 ? `+${code}${d}` : '';
}

/** The name as the booking system compares it: trimmed, inner spaces made single; '' when it is not 2 to 100 long. */
export function cleanName(value: string): string {
  const s = value.trim().replace(/\s+/g, ' ');
  return s.length >= 2 && s.length <= 100 ? s : '';
}

const NAME_AS_BOOKED = 'Enter the name exactly as on the booking.';

/** A number as people write it: "+91 98123 45678"; from another country as the visitor typed it, with its code. */
export function phoneShown(value: string, cc = '91'): string {
  const mobile = /^\+91(\d{5})(\d{5})$/.exec(phoneE164(value, cc));
  return mobile ? `+91${NB}${mobile[1]}${NB}${mobile[2]}` : `+${cc}${NB}${value.trim().replace(/\s+/g, NB)}`;
}

/** The few words under a field that is not right yet ('' while it is). */
export function fieldError(field: 'name' | 'phone', value: string, cc = '91'): string {
  if (field === 'name') return value.trim() ? (cleanName(value) ? '' : NAME_AS_BOOKED) : 'Enter the name on the booking.';
  if (!value.trim()) return 'Enter the number you booked with.';
  if (phoneE164(value, cc)) return '';
  const local = cc.replace(/\D/g, '') === '91' && !value.trim().startsWith('+') && !/^00/.test(value.replace(/\D/g, ''));
  return local ? 'Enter a 10-digit mobile number, for example 98765 43210.' : 'Check the number.';
}

const NB = '\u00a0';

/** "Saturday 20 December 2026" in the booking's own time zone. */
export function dayLong(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(new Date(iso));
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return `${p('weekday')} ${p('day')}${NB}${p('month')} ${p('year')}`;
}

/** "11:30 am" in the booking's own time zone. */
export function clock(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(iso));
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return `${p('hour')}:${p('minute')}${NB}${p('dayPeriod').toLowerCase()}`;
}

/** The booking's time where the visitor is: "5:30 am", with its day when that is another one there ("Fri 11:30 pm");
    '' while his clock shows the same time as the booking's. */
export function ownTime(iso: string, timeZone: string, visitorZone: string): string {
  if (!visitorZone || clock(iso, timeZone) === clock(iso, visitorZone)) return '';
  const day = (zone: string) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' }).format(new Date(iso));
  const there = day(visitorZone);
  return `${there === day(timeZone) ? '' : `${there} `}${clock(iso, visitorZone)}`;
}

/** "45 minutes", "60 minutes": as the pages say a reading's length. */
export function lengthText(startIso: string, endIso: string): string {
  return `${Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000)}${NB}minutes`;
}

/** ₹2,100 (Indian grouping). */
export function rupees(paise: number): string {
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(paise / 100)}`;
}

const STATE: Record<LookupRow['appointment_state'], string> = {
  confirmed: 'Booked',
  cancelled: 'Cancelled',
  held: 'Being booked',
  expired: 'Not completed',
  payment_review: 'Payment being checked',
};

export interface ListLine {
  id: string;
  reading: string;
  when: string;
  /** the same moment on the visitor's clock ("Fri 9:30 pm your time"); '' while it shows the booking's own time */
  own: string;
  number: string;
  state: string;
  /** the state word is shown only for a booking that is not simply booked */
  quiet: boolean;
  past: boolean;
}

/** Said above the times of a list, and beside one booking's, only where the visitor's clock shows another time. */
export const ZONE_LINE = 'Indian time, with your own time below';

const yourTime = (row: LookupRow, visitorZone: string): string => {
  const own = ownTime(row.starts_at, row.timezone, visitorZone);
  return own && `${own} your time`;
};

/** One line of the list: the reading, its day and time (and the visitor's own time, elsewhere), its number and its
    state. */
export function listLine(row: LookupRow, now: number, visitorZone = ''): ListLine {
  return {
    id: row.request_id,
    reading: row.service_name,
    when: `${dayLong(row.starts_at, row.timezone)}, ${clock(row.starts_at, row.timezone)}`,
    own: yourTime(row, visitorZone),
    number: bookingNumber(row.booking_number),
    state: STATE[row.appointment_state],
    quiet: row.appointment_state === 'confirmed',
    past: Date.parse(row.ends_at) <= now,
  };
}

export interface DetailRow {
  label: string;
  value: string;
  sub?: string;
  link?: { href: string; text: string };
  /** no longer true for a cancelled booking: drawn in a paler grey */
  over?: boolean;
}

/** How a booking's way to talk is named: "Text chat on WhatsApp", "WhatsApp call", "Phone call", "Video call". */
export function wayName(b: Pick<Receipt, 'meeting_mode' | 'contact_channel'>): string {
  switch (b.meeting_mode) {
    case 'chat': return capital(WAY_WORDS.chat.full);
    case 'phone': return callName(b.contact_channel);
    case 'google_meet': return WAY_WORDS.video.label;
    case 'in_person': return WAY_WORDS['in-person'].label;
    default: return '';
  }
}

/** The way to talk, and, while the reading is still to come, how it reaches the visitor. */
function wayRow(b: Receipt, open: boolean): DetailRow | null {
  const value = wayName(b);
  if (!value) return null;
  const row = { label: 'Way to talk', value };
  if (!open) return row;
  if (b.meeting_mode === 'chat') return { ...row, sub: 'Vinay Verma will write to you on the number you booked with.' };
  if (b.meeting_mode === 'phone') return { ...row, sub: 'Vinay Verma will call you on the number you booked with.' };
  if (b.location) return { ...row, sub: `${b.location.name}, ${b.location.address}`, link: { href: b.location.maps_url, text: 'Open in Google Maps' } };
  return b.meet_url ? { ...row, link: { href: b.meet_url, text: 'Join on Google Meet' } } : { ...row, sub: 'The Google Meet link comes before your reading.' };
}

function paymentRow(b: Receipt, open: boolean, money?: CancelledMoney): DetailRow | null {
  const row = { label: 'Fee' };
  if (b.captured_paise) {
    const receipt = b.receipt_number ? { sub: `Receipt ${b.receipt_number}` } : {};
    const returned = b.refunded_paise ? `${rupees(b.refunded_paise)} returned` : '';
    if (b.refunded_paise === b.captured_paise || (money?.refund === 'full' && !money.amount_paise)) return { label: 'Refund', value: `${rupees(b.captured_paise)} returned`, ...receipt };
    if (money?.refund === 'full') return { label: 'Refund', value: returned ? `${rupees(money.amount_paise)} to come, ${returned}` : rupees(money.amount_paise), ...receipt };
    return { ...row, value: [`Paid ${rupees(b.captured_paise)}`, returned].filter(Boolean).join(', '), ...receipt };
  }
  if (b.appointment_state === 'cancelled') return null;      // nothing was paid here; the line above the rows says the rest
  if (b.appointment_state === 'expired') return { ...row, value: 'Nothing to pay' };
  if (b.payment_method === 'direct') return { ...row, value: rupees(b.amount_due_paise), ...(open ? { sub: 'Vinay Verma sends you the payment details.' } : {}) };
  return { ...row, value: `${rupees(b.amount_paise)}, payment being checked` };
}

/** One booking's rows, in Book's confirmation order (its reading and length are the view's heading): day and time, way
    to talk, fee. What still has to happen is said only while the booking stands and its time is not over. `money`:
    a cancelled booking's. */
export function detailRows(b: Receipt, now: number, visitorZone = '', money?: CancelledMoney): DetailRow[] {
  const open = b.appointment_state === 'confirmed' && Date.parse(b.ends_at) > now;
  const over = b.appointment_state === 'cancelled' ? { over: true } : {};
  const own = yourTime(b, visitorZone);
  const zone = b.timezone === 'Asia/Kolkata' ? `Indian time${NB}· ` : '';
  const way = wayRow(b, open), fee = paymentRow(b, open, money);
  return [
    { label: 'Day and time', value: `${dayLong(b.starts_at, b.timezone)}, ${clock(b.starts_at, b.timezone)}`, ...(own ? { sub: `${zone}${own}` } : {}), ...over },
    ...(way ? [{ ...way, ...over }] : []),
    ...(fee ? [fee] : []),
  ];
}

/** What the visitor can still do about a booking: ask Vinay for another time, or cancel it by themselves; while the booking system does not let customers cancel, ask him for either. Nothing once it started. */
export type Action = 'cancel' | 'move' | 'change';
export function actions(b: Receipt, offer?: CancelOffer): Action[] {
  if (b.appointment_state !== 'confirmed' || Date.parse(b.starts_at) <= Date.parse(b.server_now)) return [];
  if (!offer) return ['change'];
  return ['move', 'cancel'];
}

const ASKS = {
  move: 'I would like to move my reading.',
  change: 'I would like to change or cancel my reading.',
  fee: 'I have a question about my fee.',
};

/** A WhatsApp message to Vinay about this booking, its number already in it; Contact while WhatsApp is off. */
export function askHref(whatsapp: string, about: keyof typeof ASKS, number: string): string {
  if (!whatsapp) return '/contact/';
  return `https://wa.me/${whatsapp}?text=${encodeURIComponent(`Namaste Vinay ji, ${ASKS[about]} Booking number: ${bookingNumber(number)}.`)}`;
}

const TALK = 'Vinay Verma will talk to you about your payment.';
/** For a booking not paid on the website: only Vinay knows whether its fee has reached him. */
const PAID_DIRECTLY = 'If you have already paid, contact Vinay Verma about your fee.';

/** What comes back, said before the visitor presses. After a refusal of the money the page adds how to move the booking
    while that is still free (`free_move`). `paid`: what the booking was paid with. */
export function moneyBefore(offer: CancelOffer, paid: number): string {
  switch (offer.refund) {
    case 'full':
      if (!offer.amount_paise) return 'Your payment was already returned.';
      return offer.amount_paise === paid ? `You’ll get your ${rupees(paid)} back in full.` : `You’ll get ${rupees(offer.amount_paise)} back.`;
    case 'none': return 'No refund now.';
    case 'talk': return TALK;
    default: return PAID_DIRECTLY;
  }
}

/** What a cancelled booking says of its money, the same just after cancelling and when it is opened again later. Vinay
    gives the money back himself, so it is on its way until the booking system says that it was returned. Without `money`
    (cancelled another way, or before the booking system kept it) the receipt says what it knows. */
export function cancelledLine(b: Receipt, money?: CancelledMoney): string {
  const [paid, returned] = [b.captured_paise, b.refunded_paise];
  if (paid && (returned === paid || (money?.refund === 'full' && !money.amount_paise))) return `Your ${rupees(paid)} has been returned.`;
  if (!money) {
    if (!paid) return PAID_DIRECTLY;
    return returned ? `${rupees(returned)} of your ${rupees(paid)} has been returned.` : 'Contact Vinay Verma about your payment.';
  }
  switch (money.refund) {
    case 'full': return `${money.amount_paise === paid ? `Your ${rupees(paid)}` : rupees(money.amount_paise)} comes back ${REFUND_DAYS} after cancelling.`;
    case 'none': return 'There is no refund.';
    case 'talk': return TALK;
    default: return PAID_DIRECTLY;
  }
}

/** Said under the code box: the booking system never tells whether a number has bookings, so neither does this. */
export function sentLine(channel: 'sms' | 'email', phone: string): string {
  return `If there’s a booking on ${phone}, it’s on its way ${channel === 'email' ? 'to the email you booked with' : 'by text message'}.`;
}

/** The one line shown when the booking system refuses or cannot answer, by its code. `reach`: how to reach Vinay
    ("message Vinay on WhatsApp at +91 …"), as reachWords says it. */
export function refusalText(code: string, reach: string): string {
  const contact = reach ? ` ${capital(reach)}.` : '';
  switch (code) {
    case 'please_wait':
      return 'Too many tries. Wait a minute, then try again.';
    case 'invalid_name':
      return NAME_AS_BOOKED;
    case 'code_wrong':
      return 'That code isn’t right. Check it and try again.';
    case 'code_expired':
    case 'context_expired':
      return 'That code has expired. Ask for a new one.';
    case 'code_tries_used':
      return 'Too many tries. Ask for a new code.';
    case 'code_wait':
      return 'Wait a moment before asking for a new code.';
    case 'code_sends_used':
    case 'code_limit_reached':
      return 'We’ve sent several codes already. Try again later.';
    case 'lookup_unavailable':
      return `We can’t send a code just now.${contact}`;
    case 'lookup_expired':
    case 'booking_not_found':
      return 'Ask for a new code to see your bookings.';
    case 'link_unavailable':
      return 'This link no longer opens a booking. Look it up here.';
    case 'cancel_closed':
      return 'This booking can no longer be cancelled here.';
    case 'turnstile':
    case 'turnstile_required':
    case 'turnstile_unavailable':
      return 'The security check didn’t finish. Try again.';
    case 'booking_unavailable':
    case 'access_unavailable':
    case 'page_unavailable':
      return `Bookings can’t be looked up here just now.${contact}`;
    default:
      return 'We couldn’t reach the booking system. Try again.';
  }
}
