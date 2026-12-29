/* search.test.ts — what search engines are told: who may be listed (robots.txt, vercel.json's headers, the pages' own word),
   and the search data in the head of every public page. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import questions from '../src/content/questions.json' with { type: 'json' };
import readings from '../src/content/readings.json' with { type: 'json' };
import { facts, factsFrom, type FactsFile } from '../src/lib/facts.ts';
import { DEFAULT_ROBOTS } from '../src/lib/head.ts';
import { pageJsonLd, pyJson, readingService } from '../src/lib/jsonld.ts';
import { robotsTxt } from '../src/lib/nav.ts';
import { handleRequest } from '../src/lib/request.ts';
import { joinSite, type JoinInput } from '../src/lib/site-join.ts';
import type { SiteSettings } from '../src/lib/settings-source.ts';
import { applyOff } from '../src/lib/switches.ts';
import vercel from '../vercel.json' with { type: 'json' };
import { today } from './helpers.ts';

const root = new URL('../', import.meta.url);
const O = 'https://a.example';
const join = (settings: SiteSettings) => joinSite({
  settings, origin: O, readings: readings as unknown as JoinInput['readings'], questions: questions as unknown as JoinInput['questions'], dev: { enabled: false, off: [], unknown: [] },
});
type Graph = { '@graph': Record<string, any>[] };
const graph = (value: unknown) => (value as Graph)['@graph'];
const find = (value: unknown, type: string) => graph(value).find((n) => n['@type'] === type);

test('robots.txt opens every page, keeps the booking system’s addresses out and names the sitemap at the website’s own address', () => {
  assert.equal(robotsTxt(`${O}/`), `User-agent: *\nDisallow: /api/\n\nSitemap: ${O}/sitemap.xml\n`);
  assert.ok(!existsSync(new URL('public/robots.txt', root)), 'a file would stand in front of the one the server makes');
});

test('robots.txt never waits for the settings, and forwards from an address the website has left', async () => {
  const draw = async (prepared: unknown) => new Response(prepared === null ? 'robots' : 'page');
  const failing = async () => { throw new Error('no settings'); };
  const res = await handleRequest(new URL(`${O}/robots.txt`), { dev: false }, failing, draw, () => {});
  assert.equal(await res.text(), 'robots');
  const old = await handleRequest(new URL('https://old.example/robots.txt'), { dev: false, host: 'old.example', canonicalHost: 'a.example' }, failing, draw);
  assert.equal(old.status, 308);
  assert.equal(old.headers.get('location'), `${O}/robots.txt`);
});

test('pages may be listed; the booking system’s addresses and My booking never', () => {
  assert.match(DEFAULT_ROBOTS, /^index, follow/);
  const closed = vercel.headers.filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && /noindex/.test(x.value))).map((h) => new RegExp(`^${h.source}$`));
  const isClosed = (path: string) => closed.some((r) => r.test(path));
  for (const p of ['/api/x', '/my-booking/', '/site/clear-pages', '/board/sections.html']) assert.ok(isClosed(p), p);
  for (const p of ['/', '/readings/', '/readings/muhurat/', '/book/', '/about/', '/reviews/', '/questions/', '/contact/', '/privacy/', '/hi/privacy/', '/terms/', '/booking-policy/', '/sitemap.xml', '/robots.txt', '/img/share-1200x630.jpg']) assert.ok(!isClosed(p), p);
  const own = (page: string) => /robots="([^"]+)"/.exec(readFileSync(new URL(`src/pages/${page}`, root), 'utf8'))?.[1];
  assert.equal(own('my-booking/index.astro'), 'noindex, nofollow');
  assert.equal(own('404.astro'), 'noindex');
  for (const page of ['index', 'book/index', 'about/index', 'reviews/index', 'questions/index', 'contact/index', 'readings/index', 'readings/[slug]', 'terms/index', 'privacy/index', 'hi/privacy/index', 'booking-policy/index']) {
    assert.equal(own(`${page}.astro`), undefined, page);
  }
});

test('nobody signs in on this website: no rule, page or robots line for /admin or another team address', () => {
  const rules = [...vercel.rewrites, ...vercel.redirects, ...vercel.headers].map((r) => r.source).join(' ');
  const pages = readdirSync(new URL('src/pages', root), { recursive: true }).join(' ');
  for (const text of [rules, pages, robotsTxt(O)]) assert.doesNotMatch(text, /admin|company|studio|log-?in|sign-?in|staff/i);
});

test('one connected set: the website, the business and Vinay on every page; every id it names is there', () => {
  const site = join(today());
  const home = pageJsonLd(site, { name: 'Home', description: 'd', path: '/' });
  const about = pageJsonLd(site, { type: 'AboutPage', name: 'About Vinay', description: 'd', path: '/about/', main: 'vinay', dateModified: '2026-12-24' });
  for (const page of [home, about]) {
    const text = pyJson(page);
    const has = new Set(graph(page).map((n) => n['@id']));
    for (const [, id] of text.matchAll(/\{"@id": "([^"]+)"\}/g)) assert.ok(has.has(id), id);
    assert.equal(find(page, 'WebSite')?.name, 'Genuine Astrologer');
    assert.equal(find(page, 'Person')?.name, facts.fullName);
    assert.deepEqual(find(page, 'Person')?.knowsLanguage, facts.languageCodes);
    assert.match(find(page, 'Organization')?.contactPoint.telephone, /^\+\d+$/);
    assert.doesNotMatch(text, /PostalAddress|Rating|Review|undefined/);
  }
  assert.equal(find(home, 'BreadcrumbList'), undefined);
  assert.deepEqual(find(about, 'BreadcrumbList')?.itemListElement.map((x: { item: string }) => x.item), [`${O}/`, `${O}/about/`]);
  assert.equal(find(about, 'AboutPage')?.dateModified, '2026-12-24');
});

test('the business gives his number only while calls or WhatsApp are on', () => {
  const quiet = join(applyOff(today(), ['whatsapp', 'call', 'email']).settings);
  const contact = find(pageJsonLd(quiet, { name: 'Home', description: 'd', path: '/' }), 'Organization')?.contactPoint;
  assert.equal(contact.telephone, undefined);
});

test('a reading: a service given by Vinay, with its fee while fees are shown, and the lowest and highest when they differ', () => {
  const site = join(today());
  const r = site.reading('birth-chart');
  const service = readingService(site, r) as Record<string, any>;
  assert.equal(service.provider['@id'], `${O}/about/#vinay`);
  assert.equal(service['@id'], `${O}/readings/birth-chart/#reading`);
  assert.deepEqual([service.offers.price, service.offers.priceCurrency], [String(r.feeRupees), 'INR']);
  const own = readingService(site, { ...r, fees: { chat: 900, phone: 1500 } }) as Record<string, any>;
  assert.deepEqual([own.offers['@type'], own.offers.lowPrice, own.offers.highPrice, own.offers.offerCount], ['AggregateOffer', '900', '1500', 2]);
  const hidden = join(applyOff(today(), ['fees']).settings);
  assert.equal((readingService(hidden, r) as Record<string, any>).offers, undefined);
  const page = pageJsonLd(site, { name: r.name_plain, description: 'd', path: r.path, under: [{ name: 'Readings', path: '/readings/' }], image: r.og_image, main: { '@id': `${O}${r.path}#reading` } }, [service]);
  assert.equal(find(page, 'BreadcrumbList')?.itemListElement.length, 3);
  assert.equal(find(page, 'WebPage')?.primaryImageOfPage.url, O + r.og_image);
});

test('Google’s ownership tag: none until its code is there', () => {
  const file = (search?: { google_tag: string }) => factsFrom({ person: { full_name: 'V', experience: '', tradition: '' }, languages: ['English'], office: { line1: '', line2: '', maps_query: '' }, portrait: null, search } as FactsFile);
  assert.equal(file().googleTag, '');
  assert.equal(file({ google_tag: 'abc' }).googleTag, 'abc');
});

test('the announcing key: one public file, named by the key it holds', () => {
  const keys = readdirSync(new URL('public/', root)).filter((f) => /^[0-9a-f]{32}\.txt$/.test(f));
  assert.equal(keys.length, 1);
  assert.equal(readFileSync(new URL(`public/${keys[0]}`, root), 'utf8').trim(), keys[0]!.replace('.txt', ''));
});
