/* facts.ts — the facts about the astrologer that the pages say and the booking system does not keep, from one file:
   src/data/site-content.json. Change them there and every page, the legal pages and the search data follow.
     person.full_name    the name on the legal lines and in the search data (sentences say "Vinay")
     person.experience   "about 15 years"; empty: About and Home leave it out
     person.tradition    "Parashari"; empty: About names no tradition
     languages           the languages he reads in, the first one first
     office              an address: named only on the Terms page's last card, and to people who visit while in-person
                         readings are on; empty: no page names one
     portrait            null, or his photograph as made by the project's make-portrait.py: { base, alt, wall, desk } */
import { joinWords } from './format.ts';
import content from '../data/site-content.json' with { type: 'json' };

export interface Portrait {
  /** the picture's name in public/img/about/, without its size: <base>-<width>w.avif / .webp */
  base: string;
  alt: string;
  /** the plain wall behind him, its colours down the picture's right edge every 12 % of its height; left out where the
      background is anything else (Home then shows him in a frame) */
  wall?: string[];
  /** the table in front of him, where the picture has one: its share of the picture's height; <base>-desk is the same
      wood drawn on to the right */
  desk?: number;
}
export interface FactsFile {
  person: { full_name: string; experience: string; tradition: string };
  languages: string[];
  office: { line1: string; line2: string; maps_query: string };
  portrait: Portrait | null;
}

/** The widths make-portrait.py makes of his photograph (4:5), and the width it is drawn at in About's arch (the reading
    room's photograph while there is none: roomSet). */
export const PORTRAIT_WIDTHS = [480, 800, 1200];
export const ABOUT_SIZES = '(max-width: 899.98px) 78vw, 470px';
export const portraitSet = (p: Portrait, kind: 'avif' | 'webp') => PORTRAIT_WIDTHS.map((w) => `/img/about/${p.base}-${w}w.${kind} ${w}w`).join(', ');

/** The same wall, painted: a gradient whose colours sit where make-portrait.py read them on the picture. */
export const wallPaint = (wall: string[]) => `linear-gradient(180deg, ${wall.map((c, i) => `${c} ${i * 12 + 2}%`).join(', ')})`;

export const roomSet = (kind: 'avif' | 'webp') => [480, 760, 1024].map((w) => `/img/about/about-room-v1-${w}w.${kind} ${w}w`).join(', ');

/** The web's language codes for the languages an astrologer in India may read in. */
const CODES: Record<string, string> = {
  Hindi: 'hi', English: 'en', Punjabi: 'pa', Gujarati: 'gu', Marathi: 'mr', Bengali: 'bn', Tamil: 'ta', Telugu: 'te', Kannada: 'kn',
  Malayalam: 'ml', Odia: 'or', Urdu: 'ur', Sanskrit: 'sa', Assamese: 'as', Nepali: 'ne', Sindhi: 'sd', Maithili: 'mai', Bhojpuri: 'bho', Rajasthani: 'raj',
};

export function factsFrom(file: FactsFile) {
  const { person } = file;
  return {
    fullName: person.full_name,
    experience: person.experience,
    tradition: person.tradition,
    /** "Vedic (Parashari)", or "Vedic astrology" with no tradition named */
    traditionShort: person.tradition ? `Vedic (${person.tradition})` : 'Vedic astrology',
    /** "About 15 years of practice", for the short lists of facts; "" while it is not known */
    experienceShort: person.experience && `${person.experience.charAt(0).toUpperCase()}${person.experience.slice(1).replace(/ (?=\S+$)/, '\u00a0')} of practice`,
    /** About's sentences on where he learnt: each is said only while its fact is known */
    practice: [
      person.experience && `I have practised Vedic astrology for ${person.experience}, and only Vedic astrology.`,
      `${person.experience ? 'It' : 'Vedic astrology'} is a wide subject: kundlis, predictions, matching two charts, good dates, and a chart drawn for a single question.`,
      person.tradition && `I follow the ${person.tradition} tradition, the way it has been taught for centuries.`,
    ].filter(Boolean).join(' '),
    languages: file.languages,
    languagesOr: joinWords(file.languages, 'or'),
    languagesAnd: joinWords(file.languages, 'and'),
    languageCodes: file.languages.map((l) => CODES[l] ?? l),
    portrait: file.portrait,
  };
}

export const facts = factsFrom(content as FactsFile);

/** Fills the facts named in a text of src/content/: {languages_or} ("English or Hindi"), {languages_and}. */
export function fillFacts<T extends string | null>(text: T, from: ReturnType<typeof factsFrom> = facts): T {
  return (text === null
    ? null
    : text.replaceAll('{languages_or}', from.languagesOr).replaceAll('{languages_and}', from.languagesAnd)) as T;
}
