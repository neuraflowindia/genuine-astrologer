/* booking-messages.ts — how the booking system writes to the person who booked, in words. The channels are the ones
   that really carry the booking confirmation (settings.booking.confirmation_channels), never the ways to contact Vinay;
   the written summary is Vinay's own message, on WhatsApp while that is on and by email otherwise. */

export type MessageChannel = 'whatsapp' | 'sms' | 'email';

const HOW: Record<MessageChannel, string> = { email: 'by email', sms: 'by text message', whatsapp: 'on WhatsApp' };
const ORDER: MessageChannel[] = ['email', 'sms', 'whatsapp'];

/** "by email", "by email and on WhatsApp"; "" while nothing is sent. */
export function sentBy(channels: readonly MessageChannel[]): string {
  const words = ORDER.filter((c) => channels.includes(c)).map((c) => HOW[c]);
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : (words[0] ?? '');
}

/** What the person agrees Vinay may send: "send my booking messages by email and my written summary on WhatsApp".
    `whose` is "my" on Book's own box and "your" on the Privacy page. */
export function agreedMessages(channels: readonly MessageChannel[], whatsapp: boolean, whose: 'my' | 'your'): string {
  const booking = sentBy(channels);
  const summary = whatsapp ? HOW.whatsapp : HOW.email;
  if (!booking) return `send ${whose} written summary ${summary}`;
  if (booking === summary) return `send ${whose} booking messages and written summary ${summary}`;
  return `send ${whose} booking messages ${booking} and ${whose} written summary ${summary}`;
}
