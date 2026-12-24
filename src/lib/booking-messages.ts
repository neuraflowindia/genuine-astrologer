/* booking-messages.ts — how the booking system writes to the person who booked, in words. The channels are the ones
   that really carry the booking confirmation (settings.booking.confirmation_channels), never the ways to contact Vinay. */

import { joinWords } from './format.ts';

export type MessageChannel = 'whatsapp' | 'sms' | 'email';

const HOW: Record<MessageChannel, string> = { email: 'by email', sms: 'by text message', whatsapp: 'on WhatsApp' };
const ORDER: MessageChannel[] = ['email', 'sms', 'whatsapp'];

/** "by email", "by email and on WhatsApp"; "" while nothing is sent. */
export function sentBy(channels: readonly MessageChannel[]): string {
  return joinWords(ORDER.filter((c) => channels.includes(c)).map((c) => HOW[c]), 'and');
}
