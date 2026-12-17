/* The project folder can be renamed or moved, so no full location inside it may appear in code, scripts, settings or
   data kept in Git. node_modules, build output and the copied board are not kept in Git. The factory folder's own name
   is not spelled here (the website's public copy must not carry it): it is read from ../outside-the-website.json
   beside the website folder, and that one check is skipped, saying why, where the file is absent (the public copy). */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', 'dist', '.vercel', '.astro', 'board', 'img']);
const FULL = /\/mnt\/[a-z]\/|[A-Z]:\\\\|[A-Z]:\\(?![nrtu])|\/home\/[a-z]|\/Users\/[A-Za-z]/;
const OUTSIDE = join(root, '..', 'outside-the-website.json');
const factoryName: unknown = existsSync(OUTSIDE) ? JSON.parse(readFileSync(OUTSIDE, 'utf8')).factory_folder_name : undefined;

/** Every file kept in Git whose text matches `pattern`, as paths from the source folder. */
function filesMatching(pattern: RegExp): string[] {
  const found: string[] = [];
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      if (SKIP.has(name) || name === 'no-full-paths.test.ts') continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!/\.(ts|mjs|js|cjs|astro|json|css|html|txt)$/.test(name) || name === 'package-lock.json') continue;
      if (pattern.test(readFileSync(p, 'utf8'))) found.push(relative(root, p));
    }
  })(root);
  return found;
}

test('no full location of the project in any file kept in Git', () => {
  assert.deepEqual(filesMatching(FULL), []);
});

test('the factory folder’s name appears in no file kept in Git',
  { skip: typeof factoryName === 'string' && factoryName ? false : 'outside-the-website.json is not beside this folder (the website’s public copy), so the name is not known here' },
  () => {
    const escaped = (factoryName as string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ _-]?');
    assert.deepEqual(filesMatching(new RegExp(escaped, 'i')), []);
  });
