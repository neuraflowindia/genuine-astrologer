/* format.ts — every fee, length, ways-to-talk and timings string, made from numbers.
   No-break spaces (U+00A0) sit exactly where the static pages had `&nbsp;`: between a number and its unit
   ("45 minutes", "10 am"), before the middle dot of "₹1,500 · 45 minutes", and inside a phone number or a reviewer's
   name. Astro escapes text, so these are real characters, never entities. */

import { MEETINGS, type Meeting } from '../data/site-catalogue.ts';

export const NBSP = ' ';

/** Joins words as "a", "a or b", "a, b or c" ("and" the same way); "" for none. */
export function joinWords(words: readonly string[], join: 'or' | 'and'): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} ${join} ${words[words.length - 1]}` : (words[0] ?? '');
}

/** The first letter as a capital. */
export function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Every plain space becomes a no-break space (phone numbers, short names such as "Sunita M."). */
export function keepTogether(s: string): string {
  return s.replace(/ /g, NBSP);
}

/** A review as a letter holds it: whole up to `words` words, otherwise cut after a word, its loose comma or full stop
    taken off, with an ellipsis. */
export function shortQuote(quote: string, words = 45): string {
  const all = quote.trim().split(/\s+/);
  return all.length > words ? `${all.slice(0, words).join(' ').replace(/[\s,;:.\-–—]+$/, '')}…` : quote;
}

/** A booking number as it is read out: "1068 1800". Any other text stays as it is. */
export function bookingNumber(n: string): string {
  return n.replace(/^(\d{4})(\d{4})$/, '$1 $2');
}

/** Indian digit grouping: 1500 → "1,500", 150000 → "1,50,000". */
export function groupIndian(n: number): string {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Not a whole, non-negative amount: ${n}`);
  const s = String(n);
  if (s.length <= 3) return s;
  const last = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last}`;
}

/** "₹1,500" */
export function rupees(n: number): string {
  return `₹${groupIndian(n)}`;
}

/** "45 minutes" (no-break space); "1 minute" */
export function minutesText(n: number): string {
  return `${n}${NBSP}${n === 1 ? 'minute' : 'minutes'}`;
}

/** "45 min" (no-break space) */
export function minutesShort(n: number): string {
  return `${n}${NBSP}min`;
}

/** A reading's fee before a way to talk is chosen: "₹1,500"; "from ₹1,500" while its ways cost different amounts. */
export function feeText(lowestRupees: number, differs: boolean): string {
  return `${differs ? `from${NBSP}` : ''}${rupees(lowestRupees)}`;
}

/** How the pages name each way to talk: `label` on its own (a card, a list), `word` inside a sentence, `full` where a
    page also says on what (Privacy, Terms, Booking and cancellations). The one place for these words. */
export const WAY_WORDS: Record<Meeting, { label: string; word: string; full: string }> = {
  chat: { label: 'Text chat', word: 'text chat', full: 'text chat on WhatsApp' },
  phone: { label: 'Audio call', word: 'audio call', full: 'audio call' },
  video: { label: 'Video call', word: 'video call', full: 'video call on Google Meet' },
  'in-person': { label: 'In person', word: 'in person', full: 'in person' },
};

/** The ways to talk in the website's order, whatever order they were saved in. */
export function orderMeetings(list: readonly Meeting[]): Meeting[] {
  return MEETINGS.filter((m) => list.includes(m));
}

/** [{ key: 'chat', label: 'Text chat' }, …] */
export function meetingItems(list: readonly Meeting[]): { key: Meeting; label: string }[] {
  return orderMeetings(list).map((key) => ({ key, label: WAY_WORDS[key].label }));
}

/** "text chat, audio call or video call", "audio call"; "" for none. */
export function meetingWords(list: readonly Meeting[], kind: 'word' | 'full' = 'word'): string {
  return joinWords(orderMeetings(list).map((m) => WAY_WORDS[m][kind]), 'or');
}

/** The same as a line of its own: "Text chat, audio call or video call", "Audio call"; "" for none. */
export function meetingsLine(list: readonly Meeting[]): string {
  return capital(meetingWords(list));
}

/** The same after a verb: "by text chat, audio call or video call", "by audio call", "in person"; "" for none. */
export function byMeetings(list: readonly Meeting[], kind: 'word' | 'full' = 'word'): string {
  const words = meetingWords(list, kind);
  return words && words !== WAY_WORDS['in-person'][kind] ? `by ${words}` : words;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "10:00" → "10 am", "19:00" → "7 pm", "10:30" → "10:30 am", "12:00" → "12 pm"; a day's start and end, "00:00" and
    "24:00", are "midnight". */
export function clockText(hhmm: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) throw new RangeError(`Not a time of day: ${hhmm}`);
  if (hhmm === '00:00' || hhmm === '24:00') return 'midnight';
  const h = Number(m[1]);
  const min = m[2];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${min === '00' ? '' : `:${min}`}${NBSP}${h < 12 ? 'am' : 'pm'}`;
}

/** [1,2,3,4,5,6] → "Monday to Saturday"; [1,3,5] → "Monday, Wednesday and Friday"; all seven → "Every day".
    Days are 0 (Sunday) to 6 (Saturday); the week is read from Monday, so Saturday and Sunday join as one run. */
export function daysPhrase(days: readonly number[]): string {
  const set = new Set(days);
  if (set.size === 0) throw new RangeError('No consultation days');
  if (set.size === 7) return 'Every day';
  const week = [1, 2, 3, 4, 5, 6, 0].filter((d) => set.has(d));
  const runs: number[][] = [];
  for (const d of week) {
    const run = runs[runs.length - 1];
    const prev = run ? run[run.length - 1] : undefined;
    if (run && prev !== undefined && (prev + 1) % 7 === d) run.push(d);
    else runs.push([d]);
  }
  const parts = runs.flatMap((run) =>
    run.length >= 3 ? [`${DAY_NAMES[run[0]]} to ${DAY_NAMES[run[run.length - 1]]}`] : run.map((d) => DAY_NAMES[d]),
  );
  return joinWords(parts, 'and');
}

export interface DayRules {
  days: readonly number[];
  open: string;
  /** "24:00": to the day's end */
  close: string;
}

/** Open day and night: from midnight to the day's end ("24:00", or its last minutes as an older setting wrote it). */
export function roundTheClock(rules: DayRules): boolean {
  return rules.open === '00:00' && rules.close >= '23:30';
}

/** "Monday to Saturday, 10 am to 7 pm" from the booking rules; open day and night: "24 hours, every day". */
export function timingsLine(rules: DayRules): string {
  const days = daysPhrase(rules.days);
  if (roundTheClock(rules)) return `24${NBSP}hours, ${rules.days.length === 7 ? 'every day' : days}`;
  return `${days}, ${clockText(rules.open)} to ${clockText(rules.close)}`;
}

/** Some hours with a notice of their own, as the booking system sends them ("22:00" to "06:00" runs across midnight). */
export interface NoticeBand {
  start: string;
  end: string;
  notice_minutes: number;
}

/** 90 → "90 minutes", 120 → "2 hours", 60 → "1 hour" */
export function noticeText(minutes: number): string {
  if (minutes < 60 || minutes % 60) return minutesText(minutes);
  return `${minutes / 60}${NBSP}${minutes === 60 ? 'hour' : 'hours'}`;
}

/** Whether the opening hours reach into a band. */
function reaches(rules: DayRules, band: NoticeBand): boolean {
  const [early, late] = [rules.open < band.end, rules.close > band.start];
  return band.start < band.end ? early && late : early || late;
}

/** How late a reading can still be booked, a line for each part of the day: "By day, 6 am to 10 pm: book at least 90
    minutes ahead." and "At night, 10 pm to 6 am: book at least 24 hours ahead."; with one notice for every hour "Book at
    least 2 hours ahead."; none when no notice is asked. A band outside his hours, or with the ordinary notice, is not
    worth a word. */
export function bookAheadLines(rules: DayRules & { notice_minutes: number; notice_bands: readonly NoticeBand[] }): string[] {
  const ahead = (minutes: number) => (minutes ? `at least ${noticeText(minutes)} ahead` : 'right up to the start');
  const bands = rules.notice_bands.filter((b) => b.notice_minutes !== rules.notice_minutes && reaches(rules, b));
  if (!bands.length) return rules.notice_minutes ? [`Book ${ahead(rules.notice_minutes)}.`] : [];
  const hours = (from: string, to: string) => `${clockText(from)} to ${clockText(to)}`;
  const night = bands.length === 1 && bands[0].start > bands[0].end ? bands[0] : null;
  return [
    `${night ? `By day, ${hours(rules.open > night.end ? rules.open : night.end, night.start)}` : 'Most times'}: book ${ahead(rules.notice_minutes)}.`,
    ...bands.map((b) => `${b.start > b.end ? 'At night' : 'In between'}, ${hours(b.start, b.end)}: book ${ahead(b.notice_minutes)}.`),
  ];
}

/** "Sunita M." → "SM", "Pooja and Nikhil" → "PN", "R. K. Gupta" → "RG": never more than two letters */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !/^(and|&|aur)$/i.test(w));
  const ends = words.length > 2 ? [words[0], words[words.length - 1]] : words;
  return ends.map((w) => w.charAt(0).toUpperCase()).join('');
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** 5 → "five", 1 → "one", 0 → "no"; 13 and above stay as digits. `startsLine` gives it a capital ("Five readings"). */
export function numberWord(n: number, startsLine = false): string {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Not a whole, non-negative count: ${n}`);
  const w = NUMBER_WORDS[n] ?? String(n);
  return startsLine ? capital(w) : w;
}
