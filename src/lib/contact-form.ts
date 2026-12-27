/* contact-form.ts — Contact's message to Vinay Verma, kept by the booking system (its general contact message): what is asked, what
   is wrong with a field in a few words, what is sent, and what a refusal says. The page's behaviour is in
   src/scripts/contact-form.ts; the steps, the reference and the retries are the package's (its browser/enquiry). */
import { messageFor } from '../../appointment-system/browser/enquiry/messages.mjs';
import { phoneE164 } from './my-booking.ts';

/** What the message is about. `subject`: how it is headed where it is read. A link to Contact can choose one
    ("/contact/#complaint", on the legal pages); otherwise it is a question. */
export const ABOUT = [
  { key: 'question', label: 'Question', subject: 'A question' },
  { key: 'booking', label: 'Booking', subject: 'About a booking' },
  { key: 'complaint', label: 'Complaint', subject: 'A complaint' },
] as const;
export type About = (typeof ABOUT)[number]['key'];
export const aboutFrom = (value: string | null): About => ABOUT.find((a) => a.key === value)?.key ?? 'question';

export interface Letter {
  about: string;
  message: string;
  name: string;
  email: string;
  phone: string;
}
export type LetterField = 'message' | 'name' | 'email' | 'phone';
/** In the order they stand on the sheet. */
export const LETTER_FIELDS: readonly LetterField[] = ['message', 'name', 'email', 'phone'];

const oneLine = (s: string) => s.trim().replace(/\s+/g, ' ');

/** The few words under a field that is not right yet ('' while it is). */
export function letterError(field: LetterField, value: string): string {
  const v = value.trim();
  switch (field) {
    case 'message':
      return v.length < 2 ? 'Write your message.' : '';
    case 'name':
      return oneLine(v).length < 2 ? 'Enter your name.' : '';
    case 'email':
      return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(v) ? '' : v ? 'Check the email address.' : 'Enter your email.';
    default:
      return !v || phoneE164(v) ? '' : v.startsWith('+') ? 'Check the number.' : 'Enter 10 digits, or start with + and the country code.';
  }
}

export interface LetterRequest {
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  source: 'contact';
  kind: 'contact';
}

/** The message as the booking system takes it. */
export function letterRequest(l: Letter): LetterRequest {
  const about = ABOUT.find((a) => a.key === aboutFrom(l.about))!;
  return { name: oneLine(l.name), email: l.email.trim(), phone: phoneE164(l.phone), subject: about.subject, message: l.message.trim(), source: 'contact', kind: 'contact' };
}

/** Only the parts of the package's state that the page draws from. */
export interface LetterState {
  started: boolean;
  blocked: boolean;
  error: string;
  expired: boolean;
  receipt: { state: string; sends_remaining: number } | null;
}

/** Which of its three faces the sheet shows: the letter, the code, or "it has reached him". */
export function letterStage(s: LetterState): 'write' | 'code' | 'received' {
  if (!s.receipt) return 'write';
  return s.receipt.state === 'received' ? 'received' : 'code';
}

/** No code can be asked for any more: the letter is sent again from the start, with every word kept. */
export const codesUsedUp = (s: LetterState): boolean => !!s.receipt && s.receipt.state !== 'received' && s.receipt.sends_remaining < 1 && (s.expired || s.receipt.state !== 'awaiting_verification');

const REFUSALS: Record<string, string> = {
  invalid_request: 'Check your details and send it again.',
  verification_incorrect: 'That code is not right.',
  verification_changed: 'Use the newest code we emailed you.',
  verification_expired: 'That code has run out. Ask for a new one.',
  verification_limit: 'Too many tries. Ask for a new code.',
  please_wait: 'Please wait a minute, then try again.',
  storage_unavailable: 'Your browser is blocking storage for this site. Allow it, then send again.',
};
const TEXTS = new Map(Object.keys(REFUSALS).map((code) => [(messageFor as (e: { code: string }) => string)({ code }), code]));

/** What stands under the code: that it has run out, as soon as it has, or why the last try was refused; `quiet` is a refusal
    already read, once the visitor types again. */
export function codeLine(s: LetterState, reach: string, quiet = ''): string {
  if (codesUsedUp(s)) return 'No more codes for this message. Go back and send it again.';
  if (s.expired) return REFUSALS.verification_expired!;
  return s.error === quiet ? '' : letterRefusal(s.error, reach);
}

/** What went wrong, in one line, from the package's own sentence. `reach`: "message Vinay Verma on WhatsApp at +91 …". */
export function letterRefusal(sentence: string, reach: string): string {
  if (!sentence) return '';
  const code = TEXTS.get(sentence);
  return code ? REFUSALS[code] : `Your message could not be sent. Try again, or ${reach}.`;
}
