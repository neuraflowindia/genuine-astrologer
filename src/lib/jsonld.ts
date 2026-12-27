/* jsonld.ts — the search data (schema.org, JSON-LD) in every public page's head: one connected set, the same on all of them.

     the website   #website    its name and address
     the business  #business   Genuine Astrologer: its logo, his number, the languages, who founded it, its pages elsewhere
     Vinay         /about/#vinay   his name, his work and his languages
     the page      its name, description and what it is about, and its place in the website (breadcrumbs)
     and what a page adds: a reading (Service, with its fee while fees are shown), the questions, a list of readings

   It says only what the page itself says. There is no postal address, no star, rating or review, and no photograph of
   him. My booking and the 404 page carry none. `pyJson` writes it (", " and ": ", non-ASCII kept as is); "</" is escaped so
   no text can close the script element early. */

import { facts } from './facts.ts';
import { DEFAULT_OG_IMAGE, SITE_NAME } from './head.ts';
import type { ReadingView, SiteState } from './site-join.ts';

export function pyJson(value: unknown): string {
  return write(value).replace(/<\//g, '<\\/');
}

function write(v: unknown): string {
  if (v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(write).join(', ')}]`;
  if (typeof v === 'object') {
    const parts = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${JSON.stringify(k)}: ${write(x)}`);
    return `{${parts.join(', ')}}`;
  }
  throw new TypeError(`Cannot write ${typeof v} as JSON`);
}

type Node = Record<string, unknown>;

/** What the search data reads of the website's state. */
export type SearchSite = Pick<SiteState, 'origin' | 'on' | 'ways' | 'readingsOn'> & { details: Pick<SiteState['details'], 'phone'> };

export interface SearchPage {
  /** schema.org's name for the kind of page */
  type?: 'WebPage' | 'AboutPage' | 'ContactPage' | 'CollectionPage' | 'FAQPage';
  /** the page's name, as its breadcrumb says it */
  name: string;
  description: string;
  path: string;
  /** the pages between Home and this one */
  under?: { name: string; path: string }[];
  /** the page's sharing picture */
  image?: string;
  /** the day the page's words last changed ("2026-12-24") */
  dateModified?: string;
  /** what the page is about: a node given in `extra`, by its id, or him */
  main?: 'vinay' | { '@id': string };
  /** more of the page's own (the questions, a list) */
  more?: Node;
}

const ids = (o: string) => ({ website: `${o}/#website`, business: `${o}/#business`, vinay: `${o}/about/#vinay` });

/** The website, the business and Vinay: the same three on every page. */
function common(site: SearchSite): Node[] {
  const o = site.origin;
  const id = ids(o);
  return [
    { '@type': 'WebSite', '@id': id.website, name: SITE_NAME, url: `${o}/`, inLanguage: 'en-IN', publisher: { '@id': id.business } },
    {
      '@type': 'Organization',
      '@id': id.business,
      name: SITE_NAME,
      url: `${o}/`,
      logo: { '@type': 'ImageObject', url: `${o}/img/genuine-astrologer-logo-512.png`, width: 512, height: 512 },
      image: o + DEFAULT_OG_IMAGE,
      description: `Vedic astrology readings with ${facts.fullName}, ${site.ways}.`,
      founder: { '@id': id.vinay },
      sameAs: facts.social.length ? facts.social.map((s) => s.href) : undefined,
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'customer service',
        url: `${o}/contact/`,
        telephone: site.on('call') || site.on('whatsapp') ? site.details.phone : undefined,
        availableLanguage: facts.languages,
      },
    },
    {
      '@type': 'Person',
      '@id': id.vinay,
      name: facts.fullName,
      jobTitle: 'Vedic astrologer',
      url: site.on('about') ? `${o}/about/` : `${o}/`,
      knowsAbout: 'Vedic astrology',
      knowsLanguage: facts.languageCodes,
      worksFor: { '@id': id.business },
      sameAs: facts.social.length ? facts.social.map((s) => s.href) : undefined,
    },
  ];
}

/** A page's whole search data. */
export function pageJsonLd(site: SearchSite, page: SearchPage, extra: Node[] = []): Node {
  const o = site.origin;
  const url = o + page.path;
  const id = ids(o);
  const trail = [{ name: 'Home', path: '/' }, ...(page.under ?? []), { name: page.name, path: page.path }];
  const isHome = page.path === '/';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      ...common(site),
      {
        '@type': page.type ?? 'WebPage',
        '@id': url,
        url,
        name: page.name,
        description: page.description,
        inLanguage: 'en-IN',
        isPartOf: { '@id': id.website },
        about: isHome ? { '@id': id.business } : undefined,
        primaryImageOfPage: { '@type': 'ImageObject', url: o + (page.image ?? DEFAULT_OG_IMAGE), width: 1200, height: 630 },
        dateModified: page.dateModified,
        breadcrumb: isHome ? undefined : { '@id': `${url}#breadcrumb` },
        mainEntity: page.main === 'vinay' ? { '@id': id.vinay } : page.main,
        ...page.more,
      },
      ...(isHome ? [] : [{
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: trail.map((step, i) => ({ '@type': 'ListItem', position: i + 1, name: step.name, item: o + step.path })),
      }]),
      ...extra,
    ],
  };
}

/** One reading as a service of the business, given by Vinay. Its fee goes while fees are hidden; ways to talk that cost
    different amounts give the lowest and the highest. */
export function readingService(site: SearchSite, r: Pick<ReadingView, 'slug' | 'path' | 'bookHref' | 'name_plain' | 'description' | 'og_image' | 'feeRupees' | 'fees'>): Node {
  const o = site.origin;
  const url = o + r.path;
  const id = ids(o);
  const each = Object.values(r.fees ?? {});
  const offer = each.length
    ? { '@type': 'AggregateOffer', lowPrice: String(Math.min(...each)), highPrice: String(Math.max(...each)), offerCount: each.length, priceCurrency: 'INR', url }
    : { '@type': 'Offer', price: String(r.feeRupees), priceCurrency: 'INR', url };
  return {
    '@type': 'Service',
    '@id': `${url}#reading`,
    name: r.name_plain,
    serviceType: 'Vedic astrology reading',
    description: r.description,
    url,
    image: o + r.og_image,
    provider: { '@id': id.vinay },
    brand: { '@id': id.business },
    availableChannel: site.on('booking') ? { '@type': 'ServiceChannel', serviceUrl: o + r.bookHref, availableLanguage: facts.languageCodes } : undefined,
    offers: site.on('fees') ? offer : undefined,
  };
}
