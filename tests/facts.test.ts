import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import content from '../src/data/site-content.json' with { type: 'json' };
import { facts, factsFrom, fillFacts, portraitSet, roomSet, PORTRAIT_WIDTHS, type FactsFile } from '../src/lib/facts.ts';
import { readingJsonLd } from '../src/lib/jsonld.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = (over: Partial<FactsFile> = {}): FactsFile => ({ ...(structuredClone(content) as FactsFile), ...over });

test('the facts file holds what the pages need, and any photograph it names is there', () => {
  for (const v of [facts.fullName, facts.city, facts.courts, ...facts.languages, content.office.line1, content.office.town, content.office.state]) {
    assert.ok(v && v.trim() === v, JSON.stringify(v));
  }
  for (const k of ['avif', 'webp'] as const) for (const f of roomSet(k).split(', ')) assert.ok(existsSync(join(root, 'public', f.split(' ')[0])), f);
  if (facts.night) {
    assert.match(facts.night.from, /^\d\d:\d\d$/);
    assert.match(facts.night.to, /^\d\d:\d\d$/);
    assert.ok(facts.night.notice_hours > 0);
  }
  assert.match(content.office.pin, /^\d{6}$/);
  assert.ok(content.office.line2.endsWith(content.office.pin), 'the address line carries the same PIN');
  if (facts.portrait) {
    assert.ok(facts.portrait.alt);
    for (const w of PORTRAIT_WIDTHS) for (const k of ['avif', 'webp']) assert.ok(existsSync(join(root, `public/img/about/${facts.portrait.base}-${w}w.${k}`)));
  }
});

test('languages read naturally in a sentence, however many there are', () => {
  const f = factsFrom(file({ languages: ['Hindi', 'Punjabi', 'English'] }));
  assert.equal(f.languagesOr, 'Hindi, Punjabi or English');
  assert.equal(f.languagesAnd, 'Hindi, Punjabi and English');
  assert.deepEqual(f.languageCodes, ['hi', 'pa', 'en']);
  const one = factsFrom(file({ languages: ['Tulu'] }));
  assert.equal(one.languagesOr, 'Tulu');
  assert.deepEqual(one.languageCodes, ['Tulu'], 'a language with no code keeps its name');
});

test('About says only what is known of his practice', () => {
  const person = (experience: string, tradition: string) => factsFrom(file({ person: { full_name: 'Vinay', experience, tradition } }));
  assert.equal(person('nine years', 'Parashari').practice, 'I have practised Vedic astrology for nine years, and only Vedic astrology. It is a wide subject: kundlis, predictions, matching two charts, good dates, and a chart drawn for a single question. I follow the Parashari tradition, the way it has been taught for centuries.');
  assert.equal(person('', 'KP').practice, 'Vedic astrology is a wide subject: kundlis, predictions, matching two charts, good dates, and a chart drawn for a single question. I follow the KP tradition, the way it has been taught for centuries.');
  assert.equal(person('', '').practice, 'Vedic astrology is a wide subject: kundlis, predictions, matching two charts, good dates, and a chart drawn for a single question.');
  assert.equal(person('about 15 years', '').experienceShort, 'About 15\u00a0years of practice');
  assert.equal(person('', '').experienceShort, '');
  assert.equal(person('', '').traditionShort, 'Vedic astrology');
  assert.equal(person('', 'KP').traditionShort, 'Vedic (KP)');
});

test('a reading’s search data names him and his languages from the facts', () => {
  const service = (readingJsonLd('https://a.example', { slug: 'muhurat', namePlain: 'Muhurat', description: 'x', feeRupees: 1 }, false) as any)['@graph'][0];
  assert.equal(service.provider.name, facts.fullName);
  assert.deepEqual(service.availableLanguage, facts.languageCodes);
});

test('the search data’s address and the texts’ facts come from the same file', () => {
  const f = factsFrom(file({ city: 'Pune', languages: ['Marathi', 'Hindi'], office: { ...content.office, town: 'Pune', state: 'Maharashtra', pin: '411004' } }));
  assert.deepEqual(f.postalAddress(), { '@type': 'PostalAddress', addressLocality: 'Pune', addressRegion: 'Maharashtra', addressCountry: 'IN' });
  assert.equal(f.postalAddress(true).postalCode, '411004');
  assert.equal(fillFacts('{languages_and}, in {city}: {languages_or}', f), 'Marathi and Hindi, in Pune: Marathi or Hindi');
  assert.equal(fillFacts(null), null);
  assert.equal(portraitSet({ base: 'x', alt: '' }, 'webp'), '/img/about/x-480w.webp 480w, /img/about/x-800w.webp 800w, /img/about/x-1200w.webp 1200w');
});
