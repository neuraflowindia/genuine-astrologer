/* book-request.ts — what Book sends to the booking system (its format 3 checkout form, the package's
   docs/format-3-booking.md), from the answers public/js/page-book.js reads off the form. `full_name` is the person the
   reading is for; `booker_name`, only when that is someone else, is the one who books. What the system has no field for
   goes to Vinay as a note. The system joins the note's lines into one, so every line ends as a sentence does. */
import { contactField } from '../../appointment-system/browser/booking/format-3-contact.mjs';
import { NBSP } from './format.ts';
import type { ContactRule } from './settings-source.ts';

/** What a reading asks about besides the visitor: one person's birth details (with a family's), two people's, an
    occasion, or a question. */
export type Asks = 'birth' | 'family' | 'match' | 'muhurat' | 'question';
const ASKS: Record<string, Asks> = { 'children-and-family': 'family', 'marriage-matching': 'match', muhurat: 'muhurat', 'one-question': 'question' };
export const asksOf = (slug: string): Asks => ASKS[slug] ?? 'birth';

export interface Birth {
  /** "1990-04-12"; "" while not given */
  date: string;
  /** "06:30"; "" when it is not known */
  time: string;
  /** "early morning"; "" when the visitor did not say */
  rough: string;
  place: string;
}
export interface Person extends Birth {
  name: string;
}
export interface Answers {
  reading: { slug: string; asks: Asks; /** how many ways it is offered in */ kinds: number; promise: string | null } | null;
  /** the way's own word in the booking system ("google_meet"); "" while none is chosen */
  way: string;
  /** the chosen time as the system sent it */
  at: string;
  /** "English", "English or Hindi" */
  language: string;
  name: string;
  phone: string;
  email: string;
  /** how a call reaches the number, as picked */
  channel: string;
  /** the person the reading is for, when it is not the visitor */
  other: { name: string; minor: boolean } | null;
  /** the one birth chart asked for: the person the reading is for, or an occasion's main person when any of it is given */
  birth: Birth | null;
  /** both people of a matching */
  pair: [Person, Person] | null;
  family: (Person & { minor: boolean })[];
  occasion: { what: string; from: string; to: string; city: string } | null;
  question: { text: string; city: string } | null;
  notes: string;
  /** the way of paying, only once the system asked for it by name */
  payment: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "1990-04-12" → "12 Apr 1990"; "" for none */
export function dateText(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : '';
}
/** "06:30" → "6:30 am" */
function timeText(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3, 5)}${NBSP}${h < 12 ? 'am' : 'pm'}`;
}
const roughText = (b: Birth): string => (b.rough && b.rough !== 'not known at all' ? ` (roughly: ${b.rough})` : '');
/** "12 Apr 1990, 6:30 am, Jaipur"; "12 Apr 1990, time not known (roughly: evening), Pune" */
export function birthText(b: Birth): string {
  return [dateText(b.date), b.time ? timeText(b.time) : `time not known${roughText(b)}`, b.place].filter(Boolean).join(', ');
}

const sentence = (line: string): string => (/[.!?…\u0964]["”’)]?$/.test(line) ? line : `${line}.`);
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The note Vinay reads with the booking. */
export function notesOf(a: Answers): string {
  const lines = [`Language: ${a.language}`];
  if (a.other) lines.push(a.other.minor ? 'Under 18: the person booking is their parent or guardian, 18 or older' : '18 or over: knows and agrees that these details are shared');
  const chart = a.pair ? a.pair[0] : a.birth;
  if (chart && !chart.time) lines.push(`Birth time: not known${roughText(chart)}`);
  if (a.pair) {
    const [first, second] = a.pair;
    if (!same(first.name, a.name)) lines.push(`First person: ${first.name}`);
    lines.push(`Second person: ${second.name}, born ${birthText(second)}`, 'The other person, or their family, shared these details for matching');
  }
  for (const m of a.family) lines.push(`Family member: ${m.name}, ${m.minor ? 'under 18' : '18 or over'}, born ${birthText(m)}`);
  if (a.family.some((m) => !m.minor)) lines.push('The grown-up family members know and agree');
  if (a.family.some((m) => m.minor)) lines.push('For the family members under 18, a parent or guardian, 18 or older, agreed');
  if (a.occasion) lines.push(`Occasion: ${a.occasion.what}`, `Dates: ${dateText(a.occasion.from)} to ${dateText(a.occasion.to)}`, `City: ${a.occasion.city}`);
  if (a.question) lines.push(`Question: ${a.question.text}`, ...(a.question.city ? [`City: ${a.question.city}`] : []));
  if (a.notes) lines.push(`Notes: ${a.notes}`);
  return lines.flatMap((line) => line.split('\n')).map((line) => line.trim()).filter(Boolean).map(sentence).join('\n');
}

export type CheckoutForm = Record<string, string | number | boolean | null>;

/** The checkout form: only the members that apply. The way to talk is named only for a reading offered in several, how a
    call reaches the visitor only when they picked another way than the first. */
export function checkoutForm(a: Answers, rule: ContactRule | null): CheckoutForm {
  const form: CheckoutForm = {
    full_name: a.other ? a.other.name : a.name,
    phone: a.phone,
    email: a.email || null,
    service_id: a.reading?.slug ?? '',
    starts_at: a.at,
    questions: 1,
    notes: notesOf(a),
    promise: a.reading?.promise ?? '',
    booking_for: a.other ? 'other' : 'self',
    language: 'en',
  };
  if (a.other) Object.assign(form, { booker_name: a.name, declaration: true });
  const chart = a.pair ? a.pair[0] : a.birth;
  if (chart?.date) form.birth_date = chart.date;
  if (chart?.time) form.birth_time = chart.time;
  if (chart?.place) form.birth_place = chart.place.slice(0, 200);
  if (a.way && a.reading && a.reading.kinds > 1) form.meeting = a.way;
  if (a.payment) form.payment = a.payment;
  return a.way ? Object.assign(form, contactField(rule, a.way, a.phone, a.channel)) : form;
}
