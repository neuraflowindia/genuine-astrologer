/* head.ts — the styles and scripts every page links, in order (src/data/page-files.json; js/site-public.js first).

   A built website links them packed: scripts/pack-files.mjs joins each list into one small file during `astro build`
   and names it by its content, so a phone waits for one request instead of seven and a visitor's browser can keep it
   for good. `packs` is that list of names (a list of files, joined by a space → its packed address). Under `astro dev`
   it is empty and every file is linked as it stands. */

import files from '../data/page-files.json' with { type: 'json' };

export const SHARED_CSS: string[] = files.shared.css;
export const SHARED_JS: string[] = files.shared.js;
export const HOME_CSS: string[] = files.home.css;
export const HOME_JS: string[] = files.home.js;

/** What a page links for one of the lists above plus its own files: the packed addresses where they exist. */
export function linked(list: string[], own: string[], packs: Record<string, string>): string[] {
  const one = packs[list.join(' ')];
  return [...(one ? [one] : list), ...own.map((file) => packs[file] ?? file)];
}

export const SITE_NAME = 'Genuine Astrologer';
export const THEME_COLOUR = '#F6F3EE';
export const DEFAULT_OG_IMAGE = '/img/share-1200x630.jpg';
/** Every page may be listed by search engines, with a large picture; My booking and the 404 page say otherwise themselves. */
export const DEFAULT_ROBOTS = 'index, follow, max-image-preview:large';

/** Privacy is there in English and in Hindi: each page names both to search engines. */
export const privacyAlternates = (origin: string): string =>
  [['en-IN', '/privacy/'], ['hi-IN', '/hi/privacy/'], ['x-default', '/privacy/']].map(([lang, path]) => `<link rel="alternate" hreflang="${lang}" href="${origin}${path}">`).join('');
