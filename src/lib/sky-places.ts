/* sky-places.ts — where the nine grahas stand at a moment, or stood on a given day, for the sky wheel on Home.

   Vedic (sidereal) places: the tropical longitude from the mean equinox of the day, less the ayanamsha. The ayanamsha
   is Lahiri, the usual one in India; another one is one value away (AYANAMSHA). The day is an Indian day (midnight to
   midnight, UTC+5:30) and the places are those of its noon; a graha that crosses into another rashi between the two
   midnights has both, because a date alone cannot say which of them is the visitor's.

   Rahu is the mean node of the Moon's path and Ketu stands opposite, as in most Indian panchangs.
   The positions come from astronomy-engine (MIT). tests/sky-places.test.ts holds them against the Swiss Ephemeris.
   The server draws the wheel with the sky of the moment; a visitor's browser loads this file only when it is needed for
   a birth date (src/scripts/home-sky.ts), and the date never leaves the device. */
import { Body, Ecliptic, GeoVector, MakeTime, e_tilt } from 'astronomy-engine';
import type { AstroTime } from 'astronomy-engine';

export const GRAHAS = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const;
export type Graha = (typeof GRAHAS)[number];

export interface Place {
  graha: Graha;
  /** Sidereal longitude, 0 to 360, from the start of Mesh (Aries). */
  longitude: number;
  /** The rashi it stood in, 0 (Mesh) to 11 (Meen); two when it crossed from one into the other during the day. */
  rashis: number[];
}

/** The ayanamsha at the start of the year 2000, in degrees. Lahiri. */
export const AYANAMSHA = 23.857092;

const BODY: Record<Exclude<Graha, 'rahu' | 'ketu'>, Body> = {
  sun: Body.Sun, moon: Body.Moon, mars: Body.Mars, mercury: Body.Mercury,
  jupiter: Body.Jupiter, venus: Body.Venus, saturn: Body.Saturn,
};

const turn = (degrees: number) => ((degrees % 360) + 360) % 360;
const centuries = (time: AstroTime) => time.tt / 36525;

/** The ayanamsha on a day: its value in 2000 carried along by the precession of the equinoxes (IAU 2006). */
export const ayanamsha = (time: AstroTime) => {
  const t = centuries(time);
  return AYANAMSHA + (5028.796195 * t + 1.1054348 * t * t) / 3600;
};

function longitude(graha: Graha, time: AstroTime): number {
  if (graha === 'ketu') return turn(longitude('rahu', time) + 180);
  const t = centuries(time);
  const tropical = graha === 'rahu'
    ? 125.0445479 - 1934.1362891 * t + 0.0020754 * t * t + (t * t * t) / 467441
    : Ecliptic(GeoVector(BODY[graha], time, true)).elon - e_tilt(time).dpsi / 3600;   // the mean equinox: without nutation
  return turn(tropical - ayanamsha(time));
}

const rashiOf = (degrees: number) => Math.floor(degrees / 30) % 12;

/** The nine places at one moment. */
export function skyAt(moment: Date): Place[] {
  const time = MakeTime(moment);
  return GRAHAS.map((graha) => {
    const at = longitude(graha, time);
    return { graha, longitude: at, rashis: [rashiOf(at)] };
  });
}

/** The nine places on an Indian day, 'YYYY-MM-DD'. */
export function skyOn(date: string): Place[] {
  const midnight = Date.parse(`${date}T00:00:00+05:30`);
  if (Number.isNaN(midnight)) throw new RangeError(`not a date: ${date}`);
  const [first, noon, last] = [0, 12, 24].map((hours) => skyAt(new Date(midnight + hours * 3_600_000)));
  return noon.map((place, i) => ({ ...place, rashis: [...new Set([first[i].rashis[0], last[i].rashis[0]])] }));
}
