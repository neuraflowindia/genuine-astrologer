/* facts.ts — the facts about the astrologer that the pages say and the booking system does not keep, from one file:
   src/data/site-content.json. Change them there and every page, the legal pages and the search data follow.
     person.full_name    the name on the legal lines and in the search data (the pages write it in full)
     person.experience   "over a decade"; empty: About and Home leave it out
     person.tradition    "Parashari"; empty: About names no tradition
     person.story        how he learned, in his own words: opens his letter on About; empty: the letter begins without it
     languages           the languages he reads in, the first one first
     office              an address: named only on the Terms page's last card, and to people who visit while in-person
                         readings are on; empty: no page names one
     portrait            null, or his photograph as made by the project's make-portrait.py: { base, alt, wall, desk }, and
                         `morning`, the wide picture of him that opens About (make-morning.py); left out, About shows
                         the photograph itself in a frame
     social              his pages elsewhere (Instagram, YouTube): the footer's and Contact's links, and the search data
     search              google_tag: the code of Google's ownership tag, drawn in Home's head; empty: no tag */
import { joinWords, NBSP } from './format.ts';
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
  /** him at his table with the wall and the table run on, for About's first screen: public/img/about/<morning>-<width>w,
      <morning>-tall-<width>w for phones and <morning>-light, the window's light on that wall */
  morning?: string;
}
export interface FactsFile {
  person: { full_name: string; experience: string; tradition: string; story?: string };
  languages: string[];
  office: { line1: string; line2: string; maps_query: string };
  portrait: Portrait | null;
  social?: { instagram?: string; youtube?: string };
  search?: { google_tag: string };
}

/** The widths make-portrait.py makes of his photograph (4:5), and the width it is drawn at in About's frame, where there is
    no wide picture of him (the reading room's photograph while there is no photograph at all: roomSet). */
export const PORTRAIT_WIDTHS = [480, 800, 1200];
export const ABOUT_SIZES = '(max-width: 899.98px) 78vw, 470px';
export const portraitSet = (p: Portrait, kind: 'avif' | 'webp') => PORTRAIT_WIDTHS.map((w) => `/img/about/${p.base}-${w}w.${kind} ${w}w`).join(', ');

/** The same wall, painted: a gradient whose colours sit where make-portrait.py read them on the picture. */
export const wallPaint = (wall: string[]) => `linear-gradient(180deg, ${wall.map((c, i) => `${c} ${i * 12 + 2}%`).join(', ')})`;

/** The wide picture that opens About, and the same cut for phones. */
export const MORNING_WIDTHS = { wide: [1600, 2560, 3184], tall: [560, 1080] };
export const morningSet = (base: string, kind: 'avif' | 'webp', tall = false) => (tall ? MORNING_WIDTHS.tall : MORNING_WIDTHS.wide).map((w) => `/img/about/${base}${tall ? '-tall' : ''}-${w}w.${kind} ${w}w`).join(', ');
/** It covers the first screen, so on a tall window it is drawn wider than the window (2.16 times the section's height). */
export const MORNING_SIZES = 'max(100vw, 205vh)';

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
    /** the first lines of his letter on About: how he learned; "" while it is not known */
    story: person.story ?? '',
    /** "Vedic (Parashari)", or "Vedic astrology" with no tradition named */
    traditionShort: person.tradition ? `Vedic (${person.tradition})` : 'Vedic astrology',
    /** "Over a decade of study and practice", for the short lists of facts; "" while it is not known */
    experienceShort: person.experience && `${person.experience.charAt(0).toUpperCase()}${person.experience.slice(1).replace(/ (?=\S+$)/, '\u00a0')} of${NBSP}study and${NBSP}practice`,
    /** About's first words, in his own voice: how long he has practised, while that is known */
    opening: person.experience ? `I bring ${person.experience} of extensive study and practice in Vedic astrology.` : 'I’m a Vedic astrologer.',
    /** what he practises, next in his letter; the tradition is named only while it is known */
    practice: [
      'I practise only Vedic astrology: reading kundlis, matching two charts, finding good dates, and answering a single question from the chart of its moment.',
      person.tradition && `I follow the ${person.tradition} tradition, the way it has been taught for centuries.`,
    ].filter(Boolean).join(' '),
    languages: file.languages,
    languagesOr: joinWords(file.languages, 'or'),
    languagesAnd: joinWords(file.languages, 'and'),
    languageCodes: file.languages.map((l) => CODES[l] ?? l),
    portrait: file.portrait,
    /** his pages elsewhere, in the order they are shown */
    social: [{ name: 'Instagram', href: file.social?.instagram }, { name: 'YouTube', href: file.social?.youtube }]
      .filter((s): s is { name: string; href: string } => Boolean(s.href)),
    googleTag: file.search?.google_tag ?? '',
  };
}

export const facts = factsFrom(content as FactsFile);

/** Fills the facts named in a text of src/content/: {languages_or} ("English or Hindi"), {languages_and}. */
export function fillFacts<T extends string | null>(text: T, from: ReturnType<typeof factsFrom> = facts): T {
  return (text === null
    ? null
    : text.replaceAll('{languages_or}', from.languagesOr).replaceAll('{languages_and}', from.languagesAnd)) as T;
}
