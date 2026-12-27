import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/* The Hindi heading font (public/fonts/vesper-libre-500-hindi-3.woff2) holds only the joined letters of the Hindi words
   written in the website, noted in src/data/hindi-lines.json. A new word could be drawn with broken joins, so adding or
   changing Hindi means running the project's 0003-generated-assets/00011-fonts/make-fonts.py again (the same search is
   in it). */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HINDI = /[\u0900-\u097f][\u0900-\u097f\u200c\u200d]*/g;

/* the list itself, and the Hindi Privacy page: that page is drawn in the whole Hindi set */
const OTHERS = new Set(['hindi-lines.json', 'hindi.ts', 'PrivacyHindi.astro']);

function files(dir: string, kinds: Set<string>): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), kinds) : kinds.has(extname(e.name)) && !OTHERS.has(e.name) ? [join(dir, e.name)] : [],
  );
}

test('every Hindi word written in the website is in its Hindi font', () => {
  const made = new Set<string>(JSON.parse(readFileSync(join(root, 'src/data/hindi-lines.json'), 'utf8')));
  const written = [...files('src', new Set(['.astro', '.ts', '.json'])), ...files('public/js', new Set(['.js']))]
    .flatMap((f) => readFileSync(join(root, f), 'utf8').match(HINDI) ?? []);
  assert.ok(written.length > 20);
  assert.deepEqual([...new Set(written)].filter((w) => !made.has(w)), [], 'run make-fonts.py again: these words are not in the font');
});
