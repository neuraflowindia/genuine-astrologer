/* The reading pages' first screens (session 4 design brief, fit review 18): three compositions (orbit, band, half),
   each used by exactly two readings, once as itself and once as its variant, so that no two readings are laid out alike,
   and never by two readings next to each other in the site's order; every picture a first screen names is on disk, the
   wide band files included; each picture has one alt text. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { READING_SLUGS } from '../src/data/site-catalogue.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
interface Item { id: string; first_screen: string; picture: { base: string; alt: string } }
const items: Item[] = JSON.parse(readFileSync(join(root, 'src/content/readings.json'), 'utf8'));
const byId = new Map(items.map((it) => [it.id, it]));
const order = READING_SLUGS.map((slug) => {
  const it = byId.get(slug);
  assert.ok(it, `reading ${slug} is in the readings collection`);
  return it;
});

const family = (it: Item) => it.first_screen.split('-')[0];

test('each composition is used by exactly two readings, and no two readings are laid out alike', () => {
  const count: Record<string, number> = {};
  for (const it of order) count[family(it)] = (count[family(it)] ?? 0) + 1;
  assert.deepEqual(count, { orbit: 2, band: 2, half: 2 });
  assert.equal(new Set(order.map((it) => it.first_screen)).size, order.length);
});

test('no two readings next to each other share a composition', () => {
  for (let i = 1; i < order.length; i++) {
    assert.notEqual(family(order[i]), family(order[i - 1]), `${order[i - 1].id} and ${order[i].id}`);
  }
});

test('every first-screen picture is on disk, the wide band files included', () => {
  const dir = join(root, 'public/img/readings');
  for (const it of order) {
    const sizes = family(it) === 'band' ? ['band-960w', 'band-1536w', '480w', '960w'] : ['480w', '960w'];
    for (const size of [...sizes, 'thumb-160w']) {
      for (const ext of ['avif', 'webp']) {
        const f = `${it.picture.base}-${size}.${ext}`;
        assert.ok(existsSync(join(dir, f)), f);
      }
    }
    assert.ok(existsSync(join(root, 'public/img/share', `${it.id}-1200x630.jpg`)), `share image for ${it.id}`);
  }
});

test('each picture has one alt text, kept in the readings collection', () => {
  for (const it of order) assert.match(it.picture.alt, /^[A-Z].{40,200}[a-z]$/, it.id);
  const home = readFileSync(join(root, 'src/components/home/Readings.astro'), 'utf8');
  assert.doesNotMatch(home, /\balt:\s*'/, 'Home keeps no alt texts of its own');
});
