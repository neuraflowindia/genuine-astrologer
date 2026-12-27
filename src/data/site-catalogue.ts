/* site-catalogue.ts — the website's own switches, declared in booking 2.0's `site_catalogue` shape
   (releases/2.0.0-rc.1/docs/format-3-site-catalogue.md on the branch abs-2.0, section 2).

   Each entry has exactly 2.0's members except `on`, which the room sets: the installation's settings
   (appointment-settings/business-settings.json, `site_catalogue`) hold every entry with its `on`, and the website
   reads them back through the public read (src/lib/settings-source.ts).

   `off_text` is 2.0's single "words for off". This website's off-wording differs from place to place, so every
   place's words live in src/lib/switches.ts and `off_text` stays null here. The labels are the room's words (1–80 characters, never shown on the website).

   The readings and the ways to talk are not switches here: they are 2.0's services and meetings
   (the settings document's `readings`), and the booking switches and rules are 2.0's own members (`booking`). */

export const CATALOGUE_GROUPS = ['booking', 'contact', 'content', 'offers', 'other'] as const;
export type CatalogueGroup = (typeof CATALOGUE_GROUPS)[number];

export interface CatalogueEntry {
  key: string;
  group: CatalogueGroup;
  label: { en: string };
  off_text: { en: string } | null;
}

export const SITE_CATALOGUE = [
  { key: 'about', group: 'content', label: { en: 'About Vinay Verma page' }, off_text: null },
  { key: 'how-it-works', group: 'content', label: { en: 'How a reading works' }, off_text: null },
  { key: 'chart', group: 'content', label: { en: 'The sky on the day you were born' }, off_text: null },
  { key: 'reviews', group: 'content', label: { en: 'Kind words (reviews)' }, off_text: null },
  { key: 'questions', group: 'content', label: { en: 'Questions page and answers' }, off_text: null },
  { key: 'moon', group: 'other', label: { en: 'Tonight’s moon in the footer' }, off_text: null },
  { key: 'action-bar', group: 'other', label: { en: 'Quick actions bar on phones' }, off_text: null },
  { key: 'whatsapp', group: 'contact', label: { en: 'WhatsApp' }, off_text: null },
  { key: 'call', group: 'contact', label: { en: 'Phone calls' }, off_text: null },
  { key: 'email', group: 'contact', label: { en: 'Email' }, off_text: null },
  { key: 'contact-form', group: 'contact', label: { en: 'Contact form' }, off_text: null },
] as const satisfies readonly CatalogueEntry[];

export type SwitchKey = (typeof SITE_CATALOGUE)[number]['key'];
export const SWITCH_KEYS: readonly SwitchKey[] = SITE_CATALOGUE.map((e) => e.key);

/** The six readings, in the website's order (2.0's services). */
export const READING_SLUGS = [
  'birth-chart',
  'marriage-matching',
  'career-and-money',
  'children-and-family',
  'muhurat',
  'one-question',
] as const;
export type ReadingSlug = (typeof READING_SLUGS)[number];

/** The ways to talk (2.0's meetings), in the order every page names them. The booking system calls them chat, phone,
    google_meet and in_person (src/lib/settings-source.ts); their words are in src/lib/format.ts. */
export const MEETINGS = ['chat', 'phone', 'video', 'in-person'] as const;
export type Meeting = (typeof MEETINGS)[number];

/** 2.0's key pattern for a switch, and its id pattern for a review. */
export const KEY_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;
