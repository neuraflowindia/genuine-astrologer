/* format.ts — every fee, length, ways-to-talk and timings string, made from numbers (chunk 04 plan §4).
   No-break spaces (U+00A0) sit exactly where the static pages had `&nbsp;`: between a number and its unit
   ("45 minutes", "10 am"), before the middle dot of "₹1,500 · 45 minutes", inside "In person" in the short list,
   and inside a phone number or a reviewer's name. Astro escapes text, so these are real characters, never entities. */

import type { Meeting } from '../data/site-catalogue.ts';

export const NBSP = ' ';

/** Every plain space becomes a no-break space (phone numbers, short names such as "Sunita M."). */
export function keepTogether(s: string): string {
  return s.replace(/ /g, NBSP);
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

/** "₹1,500 · 45 minutes" — the fee, a no-break space, the middle dot, a space, the length. */
export function feeLength(feeRupees: number, minutes: number): string {
  return `${rupees(feeRupees)}${NBSP}· ${minutesText(minutes)}`;
}

/** "₹1,500 · 45 min" */
export function feeLengthShort(feeRupees: number, minutes: number): string {
  return `${rupees(feeRupees)}${NBSP}· ${minutesShort(minutes)}`;
}

const MEETING_LABEL: Record<Meeting, string> = { phone: 'Phone', video: 'Video', 'in-person': 'In person' };
const MEETING_WORD: Record<Meeting, string> = { phone: 'phone', video: 'video', 'in-person': 'in person' };

/** The ways to talk in the website's order, whatever order they were saved in. */
export function orderMeetings(list: readonly Meeting[]): Meeting[] {
  const order: Meeting[] = ['phone', 'video', 'in-person'];
  return order.filter((m) => list.includes(m));
}

/** [{ key: 'phone', label: 'Phone' }, …] */
export function meetingItems(list: readonly Meeting[]): { key: Meeting; label: string }[] {
  return orderMeetings(list).map((key) => ({ key, label: MEETING_LABEL[key] }));
}

/** "Phone, video or in person", "Phone or video", "Video"; "" for none. */
export function meetingsLine(list: readonly Meeting[]): string {
  const words = orderMeetings(list).map((m) => MEETING_WORD[m]);
  if (!words.length) return '';
  const text = words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}` : words[0];
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The same after a verb: "by phone, video or in person", "by phone", "in person"; "" for none. */
export function byMeetings(list: readonly Meeting[]): string {
  const line = meetingsLine(list).toLowerCase();
  return line && line !== MEETING_WORD['in-person'] ? `by ${line}` : line;
}

/** "Phone · Video · In person" with no-break spaces before each dot and inside "In person". */
export function meetingsShort(list: readonly Meeting[]): string {
  return orderMeetings(list)
    .map((m) => keepTogether(MEETING_LABEL[m]))
    .join(`${NBSP}· `);
}

/** "phone video in-person" (the data-formats attribute of today's pages). */
export function meetingKeys(list: readonly Meeting[]): string {
  return orderMeetings(list).join(' ');
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "10:00" → "10 am", "19:00" → "7 pm", "10:30" → "10:30 am", "12:00" → "12 pm", "00:00" → "12 am". */
export function clockText(hhmm: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) throw new RangeError(`Not a time of day: ${hhmm}`);
  const h = Number(m[1]);
  const min = m[2];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${min === '00' ? '' : `:${min}`}${NBSP}${h < 12 ? 'am' : 'pm'}`;
}

/** Joins words as "a", "a and b", "a, b and c". */
function andList(words: string[]): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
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
  return andList(parts);
}

export interface DayRules {
  days: readonly number[];
  open: string;
  close: string;
}

/** Open day and night: from midnight to the day's last minute (the booking system's hours end at 23:59 at the latest). */
export function roundTheClock(rules: DayRules): boolean {
  return rules.open === '00:00' && rules.close >= '23:30';
}

/** "Monday to Saturday, 10 am to 7 pm" from the booking rules; open day and night: "24 hours, every day". */
export function timingsLine(rules: DayRules): string {
  const days = daysPhrase(rules.days);
  if (roundTheClock(rules)) return `24${NBSP}hours, ${rules.days.length === 7 ? 'every day' : days}`;
  return `${days}, ${clockText(rules.open)} to ${clockText(rules.close)}`;
}

/** The hours that count as night, and how many hours before they must be booked (src/data/site-content.json). */
export interface NightRule {
  from: string;
  to: string;
  notice_hours: number;
}

/** The night rule, while the opening hours reach into the night; otherwise null (nothing to say about it). */
export function nightRuleFor(rules: DayRules, night: NightRule | null): NightRule | null {
  return night && (rules.open < night.to || rules.close > night.from) ? night : null;
}

/** 90 → "90 minutes", 120 → "2 hours", 60 → "1 hour" */
export function noticeText(minutes: number): string {
  if (minutes < 60 || minutes % 60) return minutesText(minutes);
  return `${minutes / 60}${NBSP}${minutes === 60 ? 'hour' : 'hours'}`;
}

/** How late a reading can still be booked: "Book a day reading at least 90 minutes ahead, and a night reading (10 pm to
    6 am) at least 24 hours ahead."; without a night rule "Book at least 2 hours ahead."; "" when no notice is asked. */
export function bookAheadLine(rules: DayRules & { notice_minutes: number }, night: NightRule | null): string {
  const day = rules.notice_minutes ? `at least ${noticeText(rules.notice_minutes)} ahead` : 'at any time before';
  const late = nightRuleFor(rules, night);
  if (late) return `Book a day reading ${day}, and a night reading (${clockText(late.from)} to ${clockText(late.to)}) at least ${noticeText(late.notice_hours * 60)} ahead.`;
  return rules.notice_minutes ? `Book ${day}.` : '';
}

/** "Sunita M." → "SM", "Pooja and Nikhil" → "PN", "R. K. Gupta" → "RG": never more than two letters */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !/^(and|&|aur)$/i.test(w));
  const ends = words.length > 2 ? [words[0], words[words.length - 1]] : words;
  return ends.map((w) => w.charAt(0).toUpperCase()).join('');
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** 5 → "five", 1 → "one", 0 → "no"; 13 and above stay as digits. `capital` starts it with a capital ("Five readings"). */
export function numberWord(n: number, capital = false): string {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Not a whole, non-negative count: ${n}`);
  const w = NUMBER_WORDS[n] ?? String(n);
  return capital ? w.charAt(0).toUpperCase() + w.slice(1) : w;
}
