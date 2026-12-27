/* hindi.ts — the words of the Hindi Privacy page that its parts share (LegalScroll, and the link to it from the English page).
   This file and PrivacyHindi.astro are drawn in the whole Hindi set ('Vesper Libre Hindi', css/fonts.css), so their words are
   not in src/data/hindi-lines.json (tests/hindi-lines.test.ts). */
import type { Meeting } from '../../data/site-catalogue.ts';
import type { SiteState } from '../../lib/site-state.ts';

export const HINDI_NAME = 'विनय वर्मा';
export const IN_HINDI = { href: '/hi/privacy/', label: 'हिन्दी में पढ़ें', lang: 'hi' };
export const IN_ENGLISH = { href: '/privacy/', label: 'Read in English', lang: 'en' };

/** LegalScroll's own words. */
export const SCROLL_HINDI = { updated: 'आख़िरी बदलाव:', date: '27\u00a0दिसंबर 2026', onThisPage: 'इस पन्ने पर', inShort: 'संक्षेप में' };

const list = (items: (string | false)[], or = 'या') => {
  const xs = items.filter((x): x is string => Boolean(x));
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${or} ${xs[xs.length - 1]}`;
};

const WAYS: Record<Meeting, string> = { chat: 'WhatsApp चैट', phone: 'ऑडियो कॉल', video: 'वीडियो कॉल', 'in-person': 'मिलकर' };
/** "WhatsApp चैट या ऑडियो कॉल": the ways to talk that are on. */
export const waysHindi = (site: SiteState) => list(site.meetings.map((m) => WAYS[m]));

/** "फ़ोन या WhatsApp पर": how he reaches a customer; '' while no way needs it. */
export function reachedHindi(site: SiteState): string {
  const ways = list([site.reachedBy.any.includes('phone') && 'फ़ोन', site.reachedBy.any.includes('WhatsApp') && 'WhatsApp']);
  return ways && `${ways} पर`;
}

/** "WhatsApp या ईमेल से": where a visitor can write to him. */
export function writtenHindi(site: SiteState): string {
  const ways = list([site.on('whatsapp') && 'WhatsApp', site.on('email') && 'ईमेल']);
  return ways && `${ways} से`;
}

const CHANNELS: Record<string, string> = { email: 'ईमेल', sms: 'टेक्स्ट मैसेज', whatsapp: 'WhatsApp' };
/** "ईमेल और WhatsApp से": how the agreement on Book says he writes about a booking (book-words.ts `agreement`). */
export const channelsHindi = (site: SiteState) => `${list([...new Set([...site.confirmationBy, site.on('whatsapp') ? 'whatsapp' : 'email'])].sort().map((c) => CHANNELS[c]!), 'और')} से`;

/** Beside his number: "WhatsApp", "फ़ोन" or both, as the English pages name it. */
export const phoneLabelHindi = (site: SiteState) => (site.legalPhoneLabel('grievance') ?? '').replace('Phone', 'फ़ोन').replace(' and ', ' और ');

/** His hours, while he is open day and night; '' for any other hours, which the English pages say. */
export const timingsHindi = (timings: string) => (/^24\shours, every day$/.test(timings) ? '24 घंटे, हर दिन' : '');

/** The services that carry the messages, as legal.ts `messageCarriers` lists them. */
export const carriersHindi = (carriers: string) => list([carriers.includes('WhatsApp') && 'WhatsApp', carriers.includes('text') && 'टेक्स्ट मैसेज', 'ईमेल'], 'और');
