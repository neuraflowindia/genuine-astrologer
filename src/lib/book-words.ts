/* book-words.ts — Book's words that follow the booking itself: the line under the total, the agreement, what happens next
   on the last screen, and the calendar file. `kind` and `channel` are the booking system's words (`google_meet`,
   `whatsapp`). */
import type { MessageChannel } from './booking-messages.ts';
import type { Channel } from './call-name.ts';
import { cancelRuleWords, type CancelRule } from './cancellation.ts';
import { joinWords, noticeText } from './format.ts';

/** One line on cancelling, for a booking paid online; "" when the rule has no words. */
export function cancelLine(rule: CancelRule | null, startsAt: number, now: number): string {
  if (rule?.rule !== 'refund_then_move' || !rule.hours) return cancelRuleWords(rule)?.short ?? '';
  if (startsAt - now < rule.hours * 3_600_000) return 'You can move it once, free, before it starts.';
  return `Full refund up to ${noticeText(rule.hours * 60)} before. After that, you can move it once, free.`;
}

/** How the fee reaches Vinay while it is not paid on the website. */
export const PAID_TO_VINAY = 'Vinay Verma sends you the payment details.';

const BY: Record<MessageChannel, string> = { email: 'email', sms: 'text message', whatsapp: 'WhatsApp' };
/** What the visitor agrees to before booking: the use, the keeping and the messages. `channels`: how the booking
    messages go; Vinay himself writes on WhatsApp while that is on, else by email. */
export function agreement(channels: readonly MessageChannel[], whatsapp: boolean): string {
  const all = [...channels, whatsapp ? 'whatsapp' : 'email'];
  const by = (['email', 'sms', 'whatsapp'] as const).filter((c) => all.includes(c)).map((c) => BY[c]);
  return `I agree that Vinay Verma may use these details for my reading, keep them in his booking records and message me about it ${by[0] === BY.whatsapp ? 'on' : 'by'} ${joinWords(by, 'and')}.`;
}

/** What happens at the booked time, or what is on its way, in one line. `to`: the number or the email, "" when the page no
    longer knows it (it was opened again). `mail`: the booking messages go by email. `link`: the video call's link stands. */
export function nextLine(kind: string, channel: Channel | null, to: { phone: string; email: string }, about: { mail: boolean; link: boolean }): string {
  if (kind === 'chat') return `Vinay Verma will write to you on WhatsApp${to.phone && ` at ${to.phone}`}.`;
  if (kind === 'phone') return channel === 'whatsapp' ? `Vinay Verma will call you on WhatsApp${to.phone && ` at ${to.phone}`}.` : `Vinay Verma will call you${to.phone && ` on ${to.phone}`}.`;
  if (kind !== 'google_meet') return 'You meet Vinay Verma at the place below.';
  if (about.link) return 'Your Google Meet link is below.';
  return about.mail ? `Your Google Meet link is on its way to ${to.email || 'your email'}.` : 'Vinay Verma sends you the Google Meet link.';
}

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escaped = (s: string): string => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
/** Lines over 70 characters go on in the next one, after a space (RFC 5545). */
function folded(line: string): string {
  const parts = [line.slice(0, 70)];
  for (let i = 70; i < line.length; i += 69) parts.push(line.slice(i, i + 69));
  return parts.join('\r\n ');
}

/** The booking as a calendar file (.ics), with a reminder an hour before. */
export function calendarFile(b: { number: string; name: string; startsAt: number; endsAt: number; where: string; notes: string[]; now: number }): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Genuine Astrologer//Booking//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${b.number}@genuine-astrologer`, `DTSTAMP:${stamp(b.now)}`, `DTSTART:${stamp(b.startsAt)}`, `DTEND:${stamp(b.endsAt)}`,
    `SUMMARY:${escaped(`Reading with Vinay Verma: ${b.name}`)}`, `DESCRIPTION:${escaped(b.notes.join('\n'))}`, `LOCATION:${escaped(b.where)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Reading with Vinay Verma in one hour', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].map(folded).join('\r\n') + '\r\n';
}
