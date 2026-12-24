/* book-times.ts — the parts of a day on Book, and why some hours have no time to choose. The booking system leaves out
   every start that needs a longer notice (its `notice_bands`, sent with the read's timing); this only explains it, with
   the system's own reading of the rule, and finds the next start of those hours that is still free. */
import { noticeBand, noticeBands, startWait } from '../../appointment-system/browser/booking/format-3-notice.mjs';
import { clockText, noticeText } from './format.ts';

/** Clock times are minutes of the day, Indian time; India keeps one offset all year. */
const OFFSET = '+05:30';
const ZONE = 'Asia/Kolkata';
const STEP = 30;
const DAY = 1440;

export type Timing = Record<string, unknown> | null;
export type Part = 'morning' | 'afternoon' | 'evening' | 'night';
interface Band {
  start: string;
  end: string;
  notice_minutes: number;
}

const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const local = (date: string, minute: number): string =>
  `${date}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00`;

/** The hours with a longer notice; none when the timing cannot be read, so an explanation never stands in the way of booking. */
function bandsOf(timing: Timing): readonly Band[] {
  try {
    return timing ? (noticeBands(timing) as readonly Band[]) : [];
  } catch {
    return [];
  }
}

/** The night: the hours across midnight that ask a longer notice, else 10 pm to 6 am. */
export function nightHours(timing: Timing): { from: number; to: number } {
  const band = bandsOf(timing).find((b) => b.end < b.start);
  return band ? { from: minutes(band.start), to: minutes(band.end) } : { from: 22 * 60, to: 6 * 60 };
}

export function partOf(minute: number, night: { from: number; to: number }): Part {
  if (minute < night.to || minute >= night.from) return 'night';
  return minute < 720 ? 'morning' : minute < 1020 ? 'afternoon' : 'evening';
}

/** "a day’s notice", "2 days’ notice", "12 hours’ notice", "90 minutes’ notice" */
function noticeWords(asked: number): string {
  if (asked === DAY) return 'a day’s notice';
  if (asked % DAY === 0) return `${asked / DAY} days’ notice`;
  return `${noticeText(asked)}${asked === 60 ? '’s' : '’'} notice`;
}

export interface FreeDay {
  /** "2026-12-26" */
  key: string;
  works: boolean;
  slots: { at: string; h: number; mi: number }[];
}

export interface Late {
  /** "Night times need a day’s notice." */
  words: string;
  /** the next free start of those hours, on a later day; null when the day shown has some, or none is left */
  next: string | null;
}

/** What to say while some hours of the day shown are left out for their longer notice; null when none are.
    `shown`: the minutes of the day the visitor is looking at. `now`: the booking system's own time. */
export function lateNotice(q: {
  timing: Timing;
  now: string;
  open: string;
  close: string;
  /** the reading's length in minutes */
  lasts: number;
  days: readonly FreeDay[];
  key: string;
  shown: (minute: number) => boolean;
}): Late | null {
  const day = q.days.find((d) => d.key === q.key);
  if (!day?.works || !bandsOf(q.timing).length) return null;
  const bandAt = (date: string, minute: number): Band | null => noticeBand(q.timing, local(date, minute)) as Band | null;
  let held: Band | null = null;
  for (let m = minutes(q.open); !held && m + q.lasts <= minutes(q.close); m += STEP) {
    if (!q.shown(m) || !bandAt(day.key, m)) continue;
    const wait = startWait(q.timing, { starts_at: `${local(day.key, m)}${OFFSET}`, now: q.now, timezone: ZONE });
    if (wait?.reason === 'band') held = wait.band as Band;
  }
  if (!held) return null;
  const { start, end, notice_minutes } = held;
  const inBand = (date: string, s: FreeDay['slots'][number]): boolean => bandAt(date, s.h * 60 + s.mi)?.start === start;
  const some = day.slots.some((s) => inBand(day.key, s));
  const later = some ? null : q.days.filter((d) => d.key > day.key).flatMap((d) => d.slots.filter((s) => inBand(d.key, s)))[0];
  const hours = end < start ? 'Night times need' : `Times between ${clockText(start)} and ${clockText(end)} need`;
  return { words: `${hours} ${noticeWords(notice_minutes)}.`, next: later?.at ?? null };
}
