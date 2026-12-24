/* The readings' own looks (lib/niches.ts): every reading has its own niche picture and its own planet; readings next to
   each other in the site's order turn the other way and stand on the other painted wall; every picture is on disk in its
   sizes and formats; each picture has one alt text; the question on the paper fits it. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { READING_SLUGS } from '../src/data/site-catalogue.ts';
import { NICHES, nicheBase } from '../src/lib/niches.ts';
import { PLANET_OF } from '../src/lib/planets.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
interface Item { id: string; question: string; asked?: string; og_image: string; picture: { base: string; alt: string } }
const items: Item[] = JSON.parse(readFileSync(join(root, 'src/content/readings.json'), 'utf8'));
const byId = new Map(items.map((it) => [it.id, it]));
const order = READING_SLUGS.map((slug) => {
  const it = byId.get(slug);
  assert.ok(it, `reading ${slug} is in the readings collection`);
  return { slug, it, niche: NICHES[slug] };
});
const onDisk = (path: string) => assert.ok(existsSync(join(root, 'public', path)), path);

test('each reading has its own planet', () => {
  assert.equal(new Set(order.map((r) => PLANET_OF[r.slug])).size, order.length);
});

test('readings next to each other turn the other way and stand on the other wall', () => {
  for (let i = 1; i < order.length; i++) {
    assert.notEqual(order[i].niche.mirror, order[i - 1].niche.mirror, `${order[i - 1].slug} and ${order[i].slug}`);
    assert.notEqual(order[i].niche.wall, order[i - 1].niche.wall, `${order[i - 1].slug} and ${order[i].slug}`);
  }
});

test('the question on the paper is one short question', () => {
  for (const { slug, it } of order) assert.match(it.asked ?? it.question, /^[A-Z].{15,60}\?$/, slug);
});

test('every picture of a reading is on disk, in both sizes and formats', () => {
  for (const { slug, it } of order) {
    for (const ext of ['avif', 'webp']) {
      for (const size of ['320w', '633w']) onDisk(`${nicheBase(slug)}-${size}.${ext}`);
      for (const size of ['480w', '960w', 'thumb-160w']) onDisk(`/img/readings/${it.picture.base}-${size}.${ext}`);
    }
    const planet = PLANET_OF[slug];
    for (const w of planet === 'saturn' ? [1000, 2000] : [700, 1400]) onDisk(`/img/planets/${planet}-large-${w}w.webp`);
    onDisk(it.og_image);
  }
});

test('each picture has one alt text', () => {
  for (const { slug, it, niche } of order) {
    assert.match(it.picture.alt, /^[A-Z].{40,200}[a-z]$/, slug);
    assert.match(niche.alt, /^[A-Z].{40,200}[a-z]$/, slug);
  }
  const home = readFileSync(join(root, 'src/components/home/Readings.astro'), 'utf8');
  assert.doesNotMatch(home, /\balt:\s*'/, 'Home keeps no alt texts of its own');
});

test('the drawn birth chart stays on Home (owner)', () => {
  for (const part of ['reading/ReadingTop', 'reading/ReadingCovers', 'readings/ReadingsWall']) {
    const code = readFileSync(join(root, `src/components/${part}.astro`), 'utf8');
    assert.doesNotMatch(code, /hero-niche|kundli__|housePath/, part);
  }
});
