/* sky-words.ts — the names on the sky wheel and the few sentences under it (Sky.astro draws them, src/scripts/home-sky.ts
   writes them again for a birth date). The places themselves: sky-places.ts. */
import type { Graha, Place } from './sky-places.ts';

export const GRAHA_NAMES: Record<Graha, string> = {
  sun: 'Sun', moon: 'Moon', mars: 'Mars', mercury: 'Mercury', jupiter: 'Jupiter', venus: 'Venus', saturn: 'Saturn', rahu: 'Rahu', ketu: 'Ketu',
};

/** The twelve rashis in their order: the name as it is said in India, in Hindi, and the English one. */
export const RASHIS = [
  { name: 'Mesh', hindi: 'मेष', english: 'Aries' },
  { name: 'Vrishabh', hindi: 'वृषभ', english: 'Taurus' },
  { name: 'Mithun', hindi: 'मिथुन', english: 'Gemini' },
  { name: 'Kark', hindi: 'कर्क', english: 'Cancer' },
  { name: 'Singh', hindi: 'सिंह', english: 'Leo' },
  { name: 'Kanya', hindi: 'कन्या', english: 'Virgo' },
  { name: 'Tula', hindi: 'तुला', english: 'Libra' },
  { name: 'Vrishchik', hindi: 'वृश्चिक', english: 'Scorpio' },
  { name: 'Dhanu', hindi: 'धनु', english: 'Sagittarius' },
  { name: 'Makar', hindi: 'मकर', english: 'Capricorn' },
  { name: 'Kumbh', hindi: 'कुंभ', english: 'Aquarius' },
  { name: 'Meen', hindi: 'मीन', english: 'Pisces' },
] as const;

export const FIRST_BIRTH_DATE = '1900-01-01';

const full = (rashi: number) => `${RASHIS[rashi].name} (${RASHIS[rashi].english})`;

/** A graha's place in the list: "Kark" and "Cancer", or "Kark or Singh" on a day it moved from one into the other. */
export const placeWords = ({ rashis }: Pick<Place, 'rashis'>) =>
  rashis.length === 1
    ? { rashi: RASHIS[rashis[0]].name as string, english: RASHIS[rashis[0]].english as string }
    : { rashi: rashis.map((r) => RASHIS[r].name).join(' or '), english: '' };

/** '1986-04-12' as "12 April 1986". */
export const dateWords = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The two lines under the wheel for a birth date. A person's rashi is the one the Moon stood in. */
export function birthLines(date: string, places: Place[]): { title: string; line: string } {
  const { rashis } = places.find((p) => p.graha === 'moon')!;
  const day = dateWords(date);
  return rashis.length === 1
    ? { title: `Your rashi is ${full(rashis[0])}`, line: `The Moon stood there on ${day}.` }
    : {
      title: `Your rashi is ${placeWords({ rashis }).rashi}`,
      line: `The Moon moved between them on ${day}. Your birth time decides.`,
    };
}

/** Today in India, 'YYYY-MM-DD': no one is born later. */
export const todayInIndia = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** What is wrong with a date typed into the field ('' when nothing is). `unfinished`: the browser holds a half-typed date. */
export function dateTrouble(date: string, unfinished: boolean, today = todayInIndia()): string {
  if (!date) return unfinished ? 'Enter the day, month and year.' : '';
  return date < FIRST_BIRTH_DATE || date > today ? 'Enter a date from 1900 to today.' : '';
}
