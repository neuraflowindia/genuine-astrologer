/* jsonld.ts — structured data written exactly as today's pages write it.
   build.py wrote page.json's `jsonld` with Python's json.dumps(ensure_ascii=False): ", " between items and ": " after
   keys, non-ASCII kept as is. `pyJson` writes the same bytes, so the HTML comparison of the port matches. Base.astro
   draws a string as it is (Home's hand-written block) and anything else through pyJson. "</" is escaped so no text
   can close the script element early. */

import { facts } from './facts.ts';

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

/** A reading page's structured data (Service + its offer + breadcrumbs). The offer goes while fees are hidden. */
export function readingJsonLd(
  origin: string,
  r: { slug: string; namePlain: string; description: string; feeRupees: number },
  feesShown: boolean,
): unknown {
  const url = `${origin}/readings/${r.slug}/`;
  const service: Record<string, unknown> = {
    '@type': 'Service',
    name: r.namePlain,
    serviceType: 'Vedic astrology reading',
    description: r.description,
    url,
    provider: { '@type': 'Person', name: facts.fullName, jobTitle: 'Vedic astrologer' },
    areaServed: { '@type': 'Country', name: 'India' },
    availableLanguage: facts.languageCodes,
  };
  if (feesShown) service.offers = { '@type': 'Offer', price: String(r.feeRupees), priceCurrency: 'INR', url };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      service,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
          { '@type': 'ListItem', position: 2, name: 'Readings', item: `${origin}/readings/` },
          { '@type': 'ListItem', position: 3, name: r.namePlain, item: url },
        ],
      },
    ],
  };
}
