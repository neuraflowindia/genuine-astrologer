/* legal.ts — the quiet pages' wording that follows the switches and the ways to talk:
     wayLines         "How your reading is given": one line for each way to talk that is on
     placeLine        "Before your reading": the place to talk from; null while readings are only in person
     messageCarriers  the Privacy page's list of the services that carry messages
     officeLine       the address with a no-break space before its PIN; "" while there is none */

import type { Meeting } from '../../data/site-catalogue.ts';
import { sentBy } from '../../lib/booking-messages.ts';
import { joinWords, NBSP, WAY_WORDS } from '../../lib/format.ts';
import type { SiteState } from '../../lib/site-state.ts';

export interface WayLine {
  key: Meeting;
  label: string;
  text: string;
}

export function wayLines(site: SiteState): WayLine[] {
  /* the link travels with the booking's own messages; while none are sent, Vinay Verma sends it himself */
  const linkComes = sentBy(site.confirmationBy) || site.phrase('legal.on-whatsapp');
  const text: Record<Meeting, string> = {
    chat: 'Vinay Verma writes to you on WhatsApp at the booked time. The chat ends when its time is over.',
    phone: `Vinay Verma calls you at the booked time, ${site.reachedBy.call}.`,
    video: `The Google Meet link comes to you ${linkComes} before your reading. Open it at the booked time on your phone or computer.`,
    'in-person': `At Vinay Verma’s office, ${officeLine(site.details)}. Please arrive a few minutes early.`,
  };
  return site.meetings.map((key) => ({ key, label: WAY_WORDS[key].label, text: text[key] }));
}

export function placeLine(site: SiteState): string | null {
  const away = site.meetings.filter((m) => m !== 'in-person');
  if (!away.length) return null;
  const place = 'hoose a quiet place with a good network.';
  return away.length === site.meetings.length ? `C${place}` : `Unless you come in person, c${place}`;
}

/** "WhatsApp, text messages and email": the services that carry messages today, both ways. */
export function messageCarriers(site: SiteState): string {
  return joinWords(
    [
      (site.on('whatsapp') || site.confirmationBy.includes('whatsapp') || site.reachedBy.any.includes('WhatsApp')) && 'WhatsApp',
      (site.on('code-step') || site.confirmationBy.includes('sms')) && 'text messages',
      'email',
    ].filter((x): x is string => Boolean(x)),
    'and',
  );
}

export function officeLine(d: SiteState['details']): string {
  const o = d.office;
  return o.line1 + (o.line2 ? `, ${o.line2.replace(/ (\d{6})$/, `${NBSP}$1`)}` : '');
}
