/* nav.ts — the header's, menu's and footer's links (was the `nav` map of site.json and build.py's fix_nav), the
   switched-off pages' forwards (302), the sitemap's list and robots.txt.

   Section anchors in the shared parts become real addresses: #readings → /readings/, #about → /about/,
   #reviews → /reviews/, #questions → /questions/, #contact → /contact/; #top and #how stay anchors on Home (they are Home's own sections)
   and become / and /#how on every other page. Book buttons go to /book/ (switches.ts → bookAction). */

import { READING_SLUGS, type ReadingSlug } from '../data/site-catalogue.ts';
import type { OnKey } from './switches.ts';
import { switchedOffForward } from './query.ts';

export type Anchor = '#top' | '#readings' | '#about' | '#reviews' | '#questions' | '#contact' | '#how' | '#my-booking';

const TARGET: Record<Anchor, { home: string; other: string }> = {
  '#top': { home: '#top', other: '/' },
  '#readings': { home: '/readings/', other: '/readings/' },
  '#about': { home: '/about/', other: '/about/' },
  '#reviews': { home: '/reviews/', other: '/reviews/' },
  '#questions': { home: '/questions/', other: '/questions/' },
  '#contact': { home: '/contact/', other: '/contact/' },
  '#how': { home: '#how', other: '/#how' },
  '#my-booking': { home: '/my-booking/', other: '/my-booking/' },
};

export function navHref(anchor: Anchor, isHome: boolean): string {
  return isHome ? TARGET[anchor].home : TARGET[anchor].other;
}

/** A link of the header, the menu sheet or the footer. `nav` is the id marked aria-current; `for` the switch that
    must be on for the link to be drawn. */
export interface NavLink {
  label: string;
  anchor: Anchor;
  nav?: 'readings' | 'about' | 'reviews' | 'questions' | 'contact' | 'my-booking';
  for?: OnKey;
}

export const HEADER_LINKS: NavLink[] = [
  { label: 'Readings', anchor: '#readings', nav: 'readings' },
  { label: 'About Vinay Verma', anchor: '#about', nav: 'about', for: 'about' },
  { label: 'Questions', anchor: '#questions', nav: 'questions', for: 'questions' },
  { label: 'Contact', anchor: '#contact', nav: 'contact' },
  { label: 'My booking', anchor: '#my-booking', nav: 'my-booking', for: 'my-booking' },
];

export const MENU_LINKS: NavLink[] = [
  { label: 'Readings', anchor: '#readings', nav: 'readings' },
  { label: 'About Vinay Verma', anchor: '#about', nav: 'about', for: 'about' },
  { label: 'How it works', anchor: '#how', for: 'how-it-works' },
  { label: 'Reviews', anchor: '#reviews', nav: 'reviews', for: 'reviews-page' },
  { label: 'Questions', anchor: '#questions', nav: 'questions', for: 'questions' },
  { label: 'Contact', anchor: '#contact', nav: 'contact' },
  { label: 'My booking', anchor: '#my-booking', nav: 'my-booking', for: 'my-booking' },
];

export const FOOTER_LINKS: NavLink[] = [
  { label: 'Readings', anchor: '#readings' },
  { label: 'About Vinay Verma', anchor: '#about', for: 'about' },
  { label: 'How it works', anchor: '#how', for: 'how-it-works' },
  { label: 'Reviews', anchor: '#reviews', for: 'reviews-page' },
  { label: 'Questions', anchor: '#questions', for: 'questions' },
  { label: 'Contact', anchor: '#contact' },
  { label: 'My booking', anchor: '#my-booking', for: 'my-booking' },
];

/* ---------- switched-off pages ---------- */

export type Guard = { page: 'about' | 'reviews' | 'questions' | 'book' | 'my-booking' } | { reading: ReadingSlug };

const PAGE_GUARD = {
  about: { key: 'about', to: '/' },
  reviews: { key: 'reviews-page', to: '/' },
  questions: { key: 'questions', to: '/' },
  book: { key: 'booking', to: '/contact/' },
  'my-booking': { key: 'my-booking', to: '/contact/' },
} as const satisfies Record<string, { key: OnKey; to: string }>;

/** The 302 a switched-off page answers with, or null while it is on. In a page's frontmatter:
      const off = offForward(site.on, { page: 'about' }); if (off) return off; */
export function offForward(on: (k: OnKey) => boolean, guard: Guard): Response | null {
  if ('reading' in guard) return on(`reading:${guard.reading}`) ? null : switchedOffForward('/readings/');
  const g = PAGE_GUARD[guard.page];
  return on(g.key) ? null : switchedOffForward(g.to);
}

/* ---------- search engines: sitemap.xml and robots.txt ---------- */

/** Every address that is drawn today, in the website's order (the 404 page is never listed). */
export function sitemapPaths(on: (k: OnKey) => boolean): string[] {
  const paths = ['/', '/readings/'];
  for (const slug of READING_SLUGS) if (on(`reading:${slug}`)) paths.push(`/readings/${slug}/`);
  if (on('booking')) paths.push('/book/');
  if (on('about')) paths.push('/about/');
  if (on('reviews-page')) paths.push('/reviews/');
  if (on('questions')) paths.push('/questions/');
  paths.push('/contact/', '/booking-policy/', '/privacy/', '/hi/privacy/', '/terms/');
  return paths;
}

export function sitemapXml(origin: string, paths: readonly string[]): string {
  const base = origin.replace(/\/+$/, '');
  const urls = paths.map((p) => `  <url><loc>${base}${p}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** robots.txt: every page is open. The team's screens and the booking system's own addresses are not pages. My booking
    stays readable on purpose: a search engine has to open it to see that it says "noindex". */
export function robotsTxt(origin: string): string {
  return `User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /company/\n\nSitemap: ${origin.replace(/\/+$/, '')}/sitemap.xml\n`;
}
