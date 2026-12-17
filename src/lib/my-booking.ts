/* my-booking.ts — what "My booking" (/my-booking/) shows, worked out without the page: the name and number as the
   booking system takes them, each booking's line in the list, one booking's rows, and the few words for each refusal.
   The page (src/scripts/my-booking.ts) asks the booking system through its format 3 lookup (name and mobile number:
   2 fields, 1 button; docs/format-3-lookup.md) and draws what these functions return. Everything shown comes from the
   booking system's answer, which never carries the visitor's note, birth details, phone or email. */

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
  payment_method: 'online' | 'direct';
  amount_paise: number;
  amount_due_paise: number;
  captured_paise: number;
  refunded_paise: number;
  meeting_mode: 'google_meet' | 'internal' | 'in_person' | 'phone';
  meet_url: string | null;
  location: { name: string; address: string; maps_url: string } | null;
  direct_note?: Record<string, string>;
  receipt_number: string | null;
}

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

/** The few words under a field that is not right yet ('' while it is). */
export function fieldError(field: 'name' | 'phone', value: string, cc = '91'): string {
  if (field === 'name') return value.trim() ? (cleanName(value) ? '' : 'Please enter your name as you gave it when booking.') : 'Please enter your name.';
  if (!value.trim()) return 'Please enter your mobile number.';
  if (phoneE164(value, cc)) return '';
  const local = cc.replace(/\D/g, '') === '91' && !value.trim().startsWith('+') && !/^00/.test(value.replace(/\D/g, ''));
  return local ? 'Please enter a 10-digit mobile number, for example 98765 43210.' : 'Please check the number.';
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

/** "1 hour", "45 minutes", "1 hour 30 minutes". */
export function lengthText(startIso: string, endIso: string): string {
  const m = Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000);
  const h = Math.floor(m / 60), r = m % 60;
  const hours = h ? `${h}${NB}hour${h > 1 ? 's' : ''}` : '';
  const mins = r ? `${r}${NB}minute${r > 1 ? 's' : ''}` : '';
  return [hours, mins].filter(Boolean).join(' ');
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
  number: string;
  state: string;
  /** the state word is shown only for a booking that is not simply booked */
  quiet: boolean;
  past: boolean;
}

/** One line of the list: the reading, its day and time, its number, and its state. */
export function listLine(row: LookupRow, now: number): ListLine {
  return {
    id: row.request_id,
    reading: row.service_name,
    when: `${dayLong(row.starts_at, row.timezone)}, ${clock(row.starts_at, row.timezone)}`,
    number: row.booking_number,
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
}

/** One booking's rows, in Book's confirmation order (its reading is the view's heading): day and time, length, way to
    talk, payment. */
export function detailRows(b: Receipt): DetailRow[] {
  const rows: DetailRow[] = [
    { label: 'Day and time', value: `${dayLong(b.starts_at, b.timezone)}, ${clock(b.starts_at, b.timezone)}`, sub: b.timezone === 'Asia/Kolkata' ? 'Indian time' : undefined },
  ];
  if (b.display_duration) rows.push({ label: 'Length', value: lengthText(b.starts_at, b.ends_at) });
  if (b.meeting_mode === 'phone') rows.push({ label: 'Way to talk', value: 'Phone call', sub: 'Vinay will call you on the number you booked with.' });
  else if (b.meeting_mode === 'google_meet') {
    rows.push(b.meet_url
      ? { label: 'Way to talk', value: 'Video call', link: { href: b.meet_url, text: 'Join on Google Meet' } }
      : { label: 'Way to talk', value: 'Video call', sub: 'Vinay sends you the Google Meet link before the reading.' });
  } else if (b.meeting_mode === 'in_person' && b.location) {
    rows.push({ label: 'Way to talk', value: 'In person', sub: `${b.location.name}, ${b.location.address}`, link: { href: b.location.maps_url, text: 'Open in Google Maps' } });
  }
  if (b.appointment_state === 'cancelled') rows.push({ label: 'Payment', value: b.refunded_paise ? `Refunded ${rupees(b.refunded_paise)}` : 'Nothing to pay' });
  else if (b.payment_method === 'direct') rows.push({ label: 'Payment', value: `To pay at the reading: ${rupees(b.amount_due_paise)}`, sub: b.direct_note?.en });
  else rows.push({ label: 'Payment', value: b.captured_paise ? `Paid ${rupees(b.captured_paise)}` : `${rupees(b.amount_paise)}, payment being checked`, sub: b.receipt_number ? `Receipt ${b.receipt_number}` : undefined });
  return rows;
}

/** The one line shown when the booking system refuses or cannot answer, by its code. */
export function refusalText(code: string, reach: string): string {
  const contact = reach ? ` Please contact Vinay at ${reach}.` : '';
  switch (code) {
    case 'please_wait':
      return 'Too many tries in a short time. Please wait a minute, then try again.';
    case 'invalid_name':
      return 'Please enter your name as you gave it when booking.';
    case 'booking_unavailable':
    case 'access_unavailable':
      return `Bookings can’t be looked up here just now.${contact}`;
    default:
      return 'We couldn’t reach the booking system. Please try again.';
  }
}
