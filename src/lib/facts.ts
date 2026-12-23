/* facts.ts — the facts about the astrologer that the pages say and the booking system does not keep, from one file:
   src/data/site-content.json. Change them there and every page, the legal pages and the search data follow.
     person.full_name    the name on the legal lines and in the search data (sentences say "Vinay")
     person.experience   "about 15 years"; empty: About and Home leave it out
     person.tradition    "Parashari"; empty: About names no tradition
     languages           the languages he reads in, the first one first
     night               the hours that count as night and how many hours before they must be booked (Book offers no
                         night time later than that); null: night is like day
     office              the address, with its town, state and PIN for the search data
     courts              the place whose courts the Terms name
     portrait            null, or his photograph as made by the project's make-portrait.py: { base, alt } */
import type { NightRule } from './format.ts';
import content from '../data/site-content.json' with { type: 'json' };

export interface Portrait {
  /** the picture's name in public/img/about/, without its size: <base>-<width>w.avif / .webp */
  base: string;
  alt: string;
}
export interface FactsFile {
  city: string;
  courts: string;
  person: { full_name: string; experience: string; tradition: string };
  languages: string[];
  office: { line1: string; line2: string; maps_query: string; town: string; state: string; pin: string };
  portrait: Portrait | null;
  night: NightRule | null;
}

/** The widths make-portrait.py makes of his photograph (4:5), and the width it is drawn at in About's arch (the reading
    room there until his photograph comes: roomSet). */
export const PORTRAIT_WIDTHS = [480, 800, 1200];
export const ABOUT_SIZES = '(max-width: 899.98px) 78vw, 470px';
export const portraitSet = (p: Portrait, kind: 'avif' | 'webp') => PORTRAIT_WIDTHS.map((w) => `/img/about/${p.base}-${w}w.${kind} ${w}w`).join(', ');

export const roomSet = (kind: 'avif' | 'webp') => [480, 760, 1024].map((w) => `/img/about/about-room-v1-${w}w.${kind} ${w}w`).join(', ');

/** The web's language codes for the languages an astrologer in India may read in. */
const CODES: Record<string, string> = {
  Hindi: 'hi', English: 'en', Punjabi: 'pa', Gujarati: 'gu', Marathi: 'mr', Bengali: 'bn', Tamil: 'ta', Telugu: 'te', Kannada: 'kn',
  Malayalam: 'ml', Odia: 'or', Urdu: 'ur', Sanskrit: 'sa', Assamese: 'as', Nepali: 'ne', Sindhi: 'sd', Maithili: 'mai', Bhojpuri: 'bho', Rajasthani: 'raj',
};

function list(words: string[], join: 'or' | 'and'): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} ${join} ${words[words.length - 1]}` : words[0];
}

export function factsFrom(file: FactsFile) {
  const { person, office } = file;
  const address = { '@type': 'PostalAddress', addressLocality: office.town, addressRegion: office.state, addressCountry: 'IN' };
  return {
    fullName: person.full_name,
    city: file.city,
    courts: file.courts,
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
    languagesOr: list(file.languages, 'or'),
    languagesAnd: list(file.languages, 'and'),
    languageCodes: file.languages.map((l) => CODES[l] ?? l),
    /** the search data's address: the town, and with `full` its PIN */
    postalAddress: (full = false): Record<string, string> => (full ? { ...address, postalCode: office.pin } : address),
    portrait: file.portrait,
    night: file.night,
  };
}

export const facts = factsFrom(content as FactsFile);

/** Fills the facts named in a text of src/content/: {city}, {languages_or} ("English or Hindi"), {languages_and}. */
export function fillFacts<T extends string | null>(text: T, from: ReturnType<typeof factsFrom> = facts): T {
  return (text === null
    ? null
    : text.replaceAll('{city}', from.city).replaceAll('{languages_or}', from.languagesOr).replaceAll('{languages_and}', from.languagesAnd)) as T;
}
