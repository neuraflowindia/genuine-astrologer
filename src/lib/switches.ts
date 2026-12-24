/* switches.ts — all switch logic in one place. Components never test raw switch pairs: they ask
   `site.on(key)` for one of the keys below, or one of the wording functions, and a switched-off part is simply not
   drawn (nothing is hidden with CSS or by a script).

   Keys (`OnKey`; an unknown key throws, and TypeScript refuses it in `astro check`):
     the catalogue's switches   about, how-it-works, chart (the sky section), reviews, questions, moon, action-bar,
                                whatsapp, call, email, contact-form
     booking (2.0's members)    booking, fees, online-payment, verify-code, for-someone-else, birth-details, email-required,
                                self-cancel
     reading:<slug>             a reading is on (its page, tile, chooser row, About row, Book row)
     format:<meeting>           a way to talk is offered by at least one reading that is on (chat, phone, video, in-person)
     derived
       book-button              a Book button is drawn at all (booking or WhatsApp on)
       book-as-whatsapp         Book buttons become "Ask on WhatsApp" (booking off, WhatsApp on)
       wa-twin                  the WhatsApp button beside a Book button is drawn (both on)
       no-actions               neither booking nor WhatsApp: the "Email Vinay" fallback and timings lines show
       call-line                the footer's "Call …" line (WhatsApp off, calls on)
       code-step                Book shows the mobile code step (the booking system's phone code is on; otherwise a
                                booking paid at the reading is guarded by Cloudflare's check)
       contact-form-shown       Contact's message form is drawn (its switch on, and WhatsApp or email to send by)
       reviews-page             the Reviews page and the links to it: reviews on, and at least one shown
       my-booking               My booking and the links to it: booking on, or customers can cancel by themselves (the
                                booking system then answers it while booking is switched off too)
       lookup-code              My booking finds bookings by a code sent to the email (otherwise by name and number)

   The Book page's own step wording (nothing free, booking closed, confirmation, consent, pay at the reading) is
   written by public/js/page-book.js in the browser, from the same switches (the public block, site-state.ts). */

import { MEETINGS, READING_SLUGS, SWITCH_KEYS, type Meeting, type ReadingSlug, type SwitchKey } from '../data/site-catalogue.ts';
import { byMeetings, joinWords } from './format.ts';
import type { Details, SiteSettings } from './settings-source.ts';

export type BookingKey = 'booking' | 'fees' | 'online-payment' | 'verify-code' | 'for-someone-else' | 'birth-details' | 'email-required' | 'self-cancel';
export type DerivedKey =
  | 'book-button'
  | 'book-as-whatsapp'
  | 'wa-twin'
  | 'no-actions'
  | 'call-line'
  | 'code-step'
  | 'contact-form-shown'
  | 'reviews-page'
  | 'my-booking'
  | 'lookup-code';
export type OnKey = SwitchKey | BookingKey | `reading:${ReadingSlug}` | `format:${Meeting}` | DerivedKey;
export type Board = Record<OnKey, boolean>;

/* ---------- dev only: ?off=a,b ---------- */

/** Old names (js/settings.js and the build contract) accepted by ?off= as well as today's keys. */
const OFF_ALIASES: Record<string, string> = {
  howItWorks: 'how-it-works',
  actionBar: 'action-bar',
  contactForm: 'contact-form',
  onlinePayment: 'online-payment',
  verifyCode: 'verify-code',
  bookingForSomeoneElse: 'for-someone-else',
  birthDetails: 'birth-details',
};
const BOOKING_MEMBER: Record<BookingKey, keyof SiteSettings['booking']> = {
  booking: 'on',
  fees: 'fees_shown',
  'online-payment': 'online_payment',
  'verify-code': 'verify_code',
  'for-someone-else': 'for_someone_else',
  'birth-details': 'birth_details',
  'email-required': 'email_required',
  'self-cancel': 'self_cancel',
};

/** Settings with the named parts switched off (under `astro dev` only). A way to talk is removed from every reading.
    Returns the names it did not recognise. */
export function applyOff(settings: SiteSettings, keys: readonly string[]): { settings: SiteSettings; unknown: string[] } {
  const s: SiteSettings = structuredClone(settings);
  const unknown: string[] = [];
  for (const raw of keys) {
    const k = OFF_ALIASES[raw] ?? raw;
    if ((SWITCH_KEYS as readonly string[]).includes(k)) s.switches[k as SwitchKey] = false;
    else if (k in BOOKING_MEMBER) (s.booking[BOOKING_MEMBER[k as BookingKey]] as boolean) = false;
    else if ((READING_SLUGS as readonly string[]).includes(k)) s.readings[k as ReadingSlug].on = false;
    else if ((MEETINGS as readonly string[]).includes(k)) {
      for (const slug of READING_SLUGS) s.readings[slug].meetings = s.readings[slug].meetings.filter((m) => m !== k);
    } else unknown.push(raw);
  }
  return { settings: s, unknown };
}

/* ---------- the board ---------- */

export function deriveBoard(settings: SiteSettings): Board {
  const b = {} as Board;
  for (const k of SWITCH_KEYS) b[k] = settings.switches[k];
  for (const [key, member] of Object.entries(BOOKING_MEMBER) as [BookingKey, keyof SiteSettings['booking']][]) {
    b[key] = settings.booking[member] === true;
  }
  for (const slug of READING_SLUGS) b[`reading:${slug}`] = settings.readings[slug].on;
  for (const m of MEETINGS) {
    b[`format:${m}`] = READING_SLUGS.some((slug) => settings.readings[slug].on && settings.readings[slug].meetings.includes(m));
  }
  const wa = b.whatsapp;
  const book = b.booking;
  b['book-button'] = book || wa;
  b['book-as-whatsapp'] = !book && wa;
  b['wa-twin'] = book && wa;
  b['no-actions'] = !book && !wa;
  b['call-line'] = !wa && b.call;
  b['code-step'] = b['verify-code'];
  b['contact-form-shown'] = b['contact-form'] && (wa || b.email);
  b['reviews-page'] = b.reviews && settings.reviews.some((r) => r.shown);
  b['my-booking'] = book || b['self-cancel'];
  b['lookup-code'] = settings.booking.lookup === 'code';
  return b;
}

/** `on(key)`, refusing any key the board does not have. */
export function makeOn(board: Board): (key: OnKey) => boolean {
  return (key) => {
    if (!Object.prototype.hasOwnProperty.call(board, key)) throw new Error(`Unknown switch key "${key}"`);
    return board[key];
  };
}

/* ---------- links ---------- */

/** WhatsApp to Vinay with a first line ready: a question (`contact`), about one reading when it is named, or a wish to
    book, for the Book buttons while booking is off. */
export function waHref(details: Details, opts: { reading?: string; contact?: boolean } = {}): string {
  const text = details.wa_text;
  const about = opts.contact ? text.ask_reading : text.book_reading;
  const t = opts.reading ? about.replace('{reading}', opts.reading) : opts.contact ? text.contact : text.book;
  return `https://wa.me/${details.whatsapp}?text=${encodeURIComponent(t)}`;
}
export const telHref = (details: Details) => `tel:${details.phone}`;
export const mailHref = (details: Details) => `mailto:${details.email}`;

/* ---------- Book buttons ---------- */

export interface Action {
  label: string;
  href: string;
  /** opens WhatsApp in a new tab (target="_blank" rel="noopener") */
  external: boolean;
  /** the WhatsApp logo goes before the label (a Book button turned into WhatsApp gains it) */
  whatsappIcon: boolean;
}

/** A Book button (`data-book` today); while booking is off it becomes "Ask on WhatsApp". `reading` is the reading's
    lower-case name for the WhatsApp line (for example "muhurat reading"); `slug` adds ?reading= to /book/.
    null: no Book button at all (booking and WhatsApp both off). */
export function bookAction(
  board: Board,
  details: Details,
  opts: { label: string; reading?: string; slug?: ReadingSlug },
): Action | null {
  if (board.booking) {
    return { label: opts.label, href: opts.slug ? `/book/?reading=${opts.slug}` : '/book/', external: false, whatsappIcon: false };
  }
  if (!board.whatsapp) return null;
  return {
    label: OFF_WORDING.askOnWhatsapp,
    href: waHref(details, { reading: opts.reading }),
    external: true,
    whatsappIcon: true,
  };
}

/** The one button that stays when booking and WhatsApp are both off ("Email Vinay", ghost, mailto:).
    With email off as well it is "Call Vinay"; with every way off, nothing. */
export function fallbackAction(board: Board, details: Details): Action | null {
  if (!board['no-actions']) return null;
  if (board.email) return { label: OFF_WORDING.emailVinay, href: mailHref(details), external: false, whatsappIcon: false };
  if (board.call) return { label: OFF_WORDING.callVinay, href: telHref(details), external: false, whatsappIcon: false };
  return null;
}

/* ---------- wording ---------- */

/** The fixed sentences of §0.13 drawn by the server (Book's step wording is page-book.js's, see the header). */
export const OFF_WORDING = {
  askOnWhatsapp: 'Ask on WhatsApp',
  emailVinay: 'Email Vinay',
  callVinay: 'Call Vinay',
  readingUnavailable: 'That reading isn’t available at the moment. Choose another.',
  childSlipSomeoneElseOff: 'Readings are booked by the person they are for',
} as const;

/** Today's `data-off-whatsapp` / `data-off-booking` / `data-off-both` rule: both > booking > WhatsApp > on. */
export interface Phrase {
  on: string;
  whatsapp?: string;
  booking?: string;
  both?: string;
  /** both off, and email too */
  callOnly?: string;
}
export function pick(board: Board, p: Phrase): string {
  const wa = board.whatsapp;
  const book = board.booking;
  if (!wa && !book && !board.email && p.callOnly !== undefined) return p.callOnly;
  if (!wa && !book && p.both !== undefined) return p.both;
  if (!book && p.booking !== undefined) return p.booking;
  if (!wa && p.whatsapp !== undefined) return p.whatsapp;
  return p.on;
}

/** Every switch-dependent phrase of today's pages, by place. Text only (no-break spaces as real characters);
    the places that hold links (Readings' note) are drawn by their page with `pick` and these words. */
export const PHRASES = {
  'how.send': {
    on: 'Date, time and place, by WhatsApp or the booking form.',
    whatsapp: 'Date, time and place, through the booking form.',
    booking: 'Date, time and place, on WhatsApp.',
    both: 'Date, time and place, by email.',
    callOnly: 'Date, time and place, by phone.',
  },
  'how.summary': {
    on: 'The main points and what to do next, on WhatsApp.',
    whatsapp: 'The main points and what to do next, written down for you.',
  },
  /** the legal pages' "on WhatsApp" (booking policy ×4, privacy ×3) */
  'legal.on-whatsapp': { on: 'on WhatsApp', whatsapp: 'by email' },
  'contact.visit': {
    on: 'Please book first, so Vinay can keep the time for you.',
    booking: 'Please contact Vinay first, so he can keep the time for you.',
  },
  'readings.close-title': { on: 'Book a reading, or ask Vinay first', booking: 'Ask Vinay which reading suits you' },
  'readings.close-line': {
    on: 'Not sure which? Send him your question and he’ll suggest one.',
    whatsapp: 'Not sure which? Contact Vinay and he’ll suggest one.',
  },
} as const satisfies Record<string, Phrase>;
export type PhraseKey = keyof typeof PHRASES;

export function phrase(board: Board, key: PhraseKey): string {
  const p = PHRASES[key] as Phrase | undefined;
  if (!p) throw new Error(`Unknown phrase "${key}"`);
  return pick(board, p);
}

/** Joins "a", "a or b", "a, b or c". */
export const orList = (words: readonly string[]): string => joinWords(words, 'or');

/** Contact's lede. WhatsApp on: "The quickest way to reach Vinay is WhatsApp. You can also call or email him."
    WhatsApp off: "You can call or email Vinay.". Calls and email drop out of the sentence when off. */
export function contactLede(board: Board): string | null {
  const verbs = [board.call ? 'call' : '', board.email ? 'email' : ''].filter(Boolean);
  if (board.whatsapp) {
    const first = 'The quickest way to reach Vinay is WhatsApp.';
    return verbs.length ? `${first} You can also ${orList(verbs)} him.` : first;
  }
  return verbs.length ? `You can ${orList(verbs)} Vinay.` : null;
}

/** Contact's message-form line (drawn only while `contact-form-shown`). */
export function contactFormLine(board: Board): string | null {
  const ways = [board.whatsapp ? 'WhatsApp' : '', board.email ? 'email' : ''].filter(Boolean);
  return ways.length ? `Your message opens in ${orList(ways)}, ready to send.` : null;
}

/** The written ways to reach Vinay that are on: "on WhatsApp", "by email" (the privacy page). */
export function writtenWays(board: Board): string[] {
  return [board.whatsapp ? 'on WhatsApp' : '', board.email ? 'by email' : ''].filter(Boolean);
}

/** Questions' closing line: "Ask Vinay on WhatsApp or by email. He replies himself." */
export function questionsCloseLine(board: Board): string | null {
  const ways = [board.whatsapp ? 'on WhatsApp' : '', board.email ? 'by email' : ''].filter(Boolean);
  return ways.length ? `Ask Vinay ${orList(ways)}. He replies himself.` : null;
}

/** The legal pages' label before the phone number: "Call or WhatsApp" (contact block), "Phone and WhatsApp"
    (grievance officer). null: the line goes (calls and WhatsApp both off). */
export function legalPhoneLabel(board: Board, kind: 'contact' | 'grievance'): string | null {
  const callWord = kind === 'contact' ? 'Call' : 'Phone';
  const join = kind === 'contact' ? ' or ' : ' and ';
  if (board.call && board.whatsapp) return `${callWord}${join}WhatsApp`;
  if (board.call) return callWord;
  if (board.whatsapp) return 'WhatsApp';
  return null;
}

/** How Vinay tries to reach a customer who misses a reading: "by phone and WhatsApp". null: neither is on. */
export function policyReach(board: Board): string | null {
  if (board.call && board.whatsapp) return 'by phone and WhatsApp';
  if (board.call) return 'by phone';
  return board.whatsapp ? 'on WhatsApp' : null;
}

/** The legal pages' "please contact Vinay at <phone> or <email>": the phone number is named only while calls or
    WhatsApp are on, the address only while Email is on (the settings check refuses WhatsApp, calls and email all off,
    so one of the two is always there). */
export function legalPhoneShown(board: Board): boolean {
  return board.call || board.whatsapp;
}

/** The closing panels' meta when booking and WhatsApp are both off:
    "Consultation timings: Monday to Saturday, 10 am to 7 pm · email@email.com" (the address only while email is on). */
export function timingsMeta(board: Board, timings: string, email: string): string {
  const base = `Consultation timings: ${timings}`;
  return board['no-actions'] && board.email ? `${base} · ${email}` : base;
}

/** How to reach Vinay about a booking, naming only the ways that are on, as HTML inside a sentence (the `{reach}` of an
    answer in src/content/questions.json, and the quiet pages; its links are the ones fill-links.ts fills):
      WhatsApp on     "message Vinay on <WhatsApp>"
      WhatsApp off    "contact Vinay at <number> or <email>"; calls alone, or email alone, name that one
    The settings check keeps at least one way on. */
export function reachPhrase(board: Board, details: Details): string {
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  if (board.whatsapp) return `message Vinay on <a class="link" data-wa href="${esc(waHref(details, { contact: true }))}" rel="noopener" target="_blank">WhatsApp</a>`;
  const tel = `<a class="link" data-tel data-setting="phoneDisplay" href="${esc(telHref(details))}">${esc(details.phone_display).replace(/ /g, '&nbsp;')}</a>`;
  const mail = `<a class="link" data-mail data-setting="email" href="${esc(mailHref(details))}">${esc(details.email)}</a>`;
  return `contact Vinay at ${orList([...(board.call ? [tel] : []), ...(board.email ? [mail] : [])])}`;
}

/** The same in plain words with the number, for the lines My booking writes in the browser: "message Vinay on WhatsApp
    at +91 98765 43210". `whatsapp`: that number as it is written. */
export function reachWords(board: Board, details: Details, whatsapp: string): string {
  if (board.whatsapp) return `message Vinay on WhatsApp at ${whatsapp}`;
  return `contact Vinay at ${orList([...(board.call ? [details.phone_display] : []), ...(board.email ? [details.email] : [])])}`;
}

/** The ways to talk that at least one reading offers now. */
export const waysOn = (board: Board): Meeting[] => MEETINGS.filter((m) => board[`format:${m}`]);

/** `{remote}` in an answer: the ways to talk that need no visit ("by text chat, audio call or video call"). */
export const remotePhrase = (board: Board): string => byMeetings(waysOn(board).filter((m) => m !== 'in-person'));

/** What an answer calls each reading before the word "reading". */
const SHORT_READING: Record<ReadingSlug, string> = {
  'birth-chart': 'birth chart', 'marriage-matching': 'marriage matching', 'career-and-money': 'career',
  'children-and-family': 'family', muhurat: 'muhurat', 'one-question': 'One question',
};
type ReadingsNow = SiteSettings['readings'];

/** `{in_person_readings}`: "The birth chart, marriage matching, career and family readings", "Every reading". */
export function inPersonPhrase(readings: ReadingsNow): string {
  const on = READING_SLUGS.filter((slug) => readings[slug].on);
  const inPerson = on.filter((slug) => readings[slug].meetings.includes('in-person')).map((slug) => SHORT_READING[slug]);
  if (inPerson.length === on.length) return 'Every reading';
  return `The ${joinWords(inPerson, 'and')} ${inPerson.length > 1 ? 'readings' : 'reading'}`;
}

/** `{lengths}`: "Between 30 and 60 minutes, depending on the reading", or "45 minutes" when all are as long; null when
    no reading is on (the question goes). */
export function lengthsPhrase(readings: ReadingsNow): string | null {
  const minutes = READING_SLUGS.filter((slug) => readings[slug].on).map((slug) => readings[slug].minutes);
  if (!minutes.length) return null;
  const [least, most] = [Math.min(...minutes), Math.max(...minutes)];
  return least === most ? `${least} minutes` : `Between ${least} and ${most} minutes, depending on the reading`;
}

/* ---------- answers ---------- */

export type VariantKey =
  | 'whatsapp_off'
  | 'one_question_off'
  | 'whatsapp_one_question_off'
  | 'marriage_matching_off'
  | 'muhurat_off'
  | 'booking_for_someone_else_off'
  | 'in_person_off'
  | 'remote_off'
  | 'self_cancel_on'
  | 'online_payment_off'
  | 'fees_off'
  | 'booking_off';

export function activeVariants(board: Board): Record<VariantKey, boolean> {
  const wa = !board.whatsapp;
  const oq = !board['reading:one-question'];
  return {
    whatsapp_off: wa,
    one_question_off: oq,
    whatsapp_one_question_off: wa && oq,
    marriage_matching_off: !board['reading:marriage-matching'],
    muhurat_off: !board['reading:muhurat'],
    booking_for_someone_else_off: !board['for-someone-else'],
    in_person_off: !board['format:in-person'],
    remote_off: remotePhrase(board) === '',
    self_cancel_on: board['self-cancel'],
    online_payment_off: !board['online-payment'],
    fees_off: !board.fees,
    booking_off: !board.booking,
  };
}

/** The answer to draw, or null when the question goes. A variant set to null hides the question while it applies;
    the combined WhatsApp-and-One-question variant wins, then the question's own order of variants
    (today's page-questions.js and page-reading.js). Unknown variant names throw. */
export function answerFor(q: { answer: string; variants?: Record<string, string | null> | null }, board: Board): string | null {
  const active = activeVariants(board);
  const entries = Object.entries(q.variants ?? {});
  for (const [k] of entries) if (!(k in active)) throw new Error(`Unknown answer variant "${k}"`);
  const applying = entries.filter(([k]) => active[k as VariantKey]);
  if (applying.some(([, v]) => v === null)) return null;
  const combined = applying.find(([k]) => k === 'whatsapp_one_question_off');
  const chosen = combined ?? applying[0];
  return chosen ? (chosen[1] as string) : q.answer;
}

/* ---------- grounds ---------- */

/** Never three plain paper grounds in a row: walking the drawn sections in order, the middle one of three papers
    becomes mist (today's switches.js rule, now on the server). Returns the ground each section is drawn with. */
export function settleGrounds(grounds: readonly string[]): string[] {
  const out = [...grounds];
  for (let i = 1; i < out.length - 1; i++) {
    if (out[i - 1] === 'paper' && out[i] === 'paper' && out[i + 1] === 'paper') out[i] = 'mist';
  }
  return out;
}
