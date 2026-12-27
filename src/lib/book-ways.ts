/* book-ways.ts — what Book draws its first step from: the ways to talk and the readings with their fees, as the page's
   data block (#bk-data) carries them to public/js/page-book.js. The words of the ways are in format.ts; the two lines
   here are Book's own. A way is drawn while at least one reading can be had that way (switches.ts). */
import { contactChoice } from '../../appointment-system/browser/booking/format-3-contact.mjs';
import type { Meeting } from '../data/site-catalogue.ts';
import { MEETINGS } from '../data/site-catalogue.ts';
import { asksOf } from './book-request.ts';
import { capital, rupees, WAY_WORDS } from './format.ts';
import { KIND_TO_MEETING, type ContactRule } from './settings-source.ts';
import type { ReadingView } from './site-join.ts';

export interface BookWay {
  key: Meeting;
  /** the booking system's own word for it */
  kind: string;
  /** "Audio call" */
  name: string;
  /** with what it is on: "Text chat on WhatsApp" */
  full: string;
  /** a visitor can choose it now */
  on: boolean;
  icon: string;
  /** the line on its card */
  line: string;
  /** the same for a visitor abroad */
  away: string;
  /** the line that stands instead of the cards while it is the only way */
  alone: string;
}

const CARD: Record<Meeting, { icon: string; line: string; alone: string }> = {
  chat: { icon: 'i-chat-circle-text', line: 'On WhatsApp.', alone: 'Vinay Verma writes to you on WhatsApp at your booked time.' },
  phone: { icon: 'i-phone', line: 'He calls you.', alone: 'Vinay Verma calls you at your booked time.' },
  video: { icon: 'i-video-camera', line: 'On Google Meet.', alone: 'You talk on Google Meet at your booked time.' },
  'in-person': { icon: 'i-map-pin', line: 'You meet him.', alone: 'You meet Vinay Verma at your booked time.' },
};

/** On what a call comes, by the booking system's rule: at home or abroad (any code but India's); no line of its own while
    the system names no channel, or none reaches such a number. */
function callLine(rule: ContactRule | null, code: string): string | undefined {
  const on = contactChoice(rule, 'phone', code).channels as readonly string[];
  if (on.length > 1) return 'On your phone or WhatsApp.';
  return on.length ? (on[0] === 'whatsapp' ? 'On WhatsApp.' : 'On your phone.') : undefined;
}

/** Every way in the website's order; `on` only for those offered now. */
export function bookWays(offered: readonly Meeting[], rule: ContactRule | null = null): BookWay[] {
  const kindOf = Object.fromEntries(Object.entries(KIND_TO_MEETING).map(([kind, key]) => [key, kind]));
  return MEETINGS.map((key) => {
    const line = (key === 'phone' && callLine(rule, '+91')) || CARD[key].line;
    return {
      key,
      kind: kindOf[key],
      name: WAY_WORDS[key].label,
      full: capital(WAY_WORDS[key].full),
      on: offered.includes(key),
      ...CARD[key],
      line,
      away: (key === 'phone' && callLine(rule, '+1')) || line,
    };
  });
}

/** One reading as Book's script reads it. `fee` stands until a way is chosen, `fees` after it (null: one fee for all). */
export function bookReading(r: ReadingView) {
  return {
    slug: r.slug,
    asks: asksOf(r.slug),
    name: r.name,
    name_plain: r.name_plain,
    lede: r.lede,
    fee: r.fee,
    fees: r.fees && Object.fromEntries(Object.entries(r.fees).map(([way, fee]) => [way, rupees(fee)])),
    minutes: r.minutes,
    length: r.length,
    length_short: r.lengthShort,
    formats: r.meetings,
    kinds: r.kinds,
    promise: r.promise,
    planet: r.planet,
    picture: r.picture,
  };
}
