/* Every file of working code is measured: Node counts only the files a test loads, so this loads
   every file the coverage command names (package.json `test`), and checks that the command names every such folder.
   A new file in these folders is then measured from the start, tested or not. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOME_CSS, HOME_JS, SHARED_CSS, SHARED_JS } from '../src/lib/head.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE = ['src/lib/*.ts', 'src/components/questions/*.ts', 'src/components/legal/*.ts', 'scripts/*.mjs'];

test('the coverage command measures exactly these folders, at the 90 % gates', () => {
  const cmd: string = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts.test;
  const included = [...cmd.matchAll(/--test-coverage-include='([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(included, SCOPE);
  assert.doesNotMatch(cmd, /--test-coverage-exclude/);
  for (const gate of ['lines', 'branches', 'functions']) assert.match(cmd, new RegExp(`--test-coverage-${gate}=90\\b`));
});

test('every file in scope is loaded, so it is measured', async () => {
  const files = SCOPE.flatMap((glob) => {
    const [dir, pattern] = [dirname(glob), glob.slice(glob.lastIndexOf('/') + 1)];
    const ext = pattern.replace('*', '');
    return readdirSync(join(root, dir))
      .filter((n) => n.endsWith(ext) && statSync(join(root, dir, n)).isFile())
      .map((n) => join(root, dir, n));
  });
  assert.ok(files.length >= 15);
  for (const f of files) await import(pathToFileURL(f).href);
});

test('head.ts: every shared style and script exists, the public settings first', () => {
  for (const p of [...SHARED_CSS, ...SHARED_JS, ...HOME_CSS, ...HOME_JS]) assert.ok(statSync(join(root, 'public', p)).isFile(), p);
  assert.equal(SHARED_JS[0], '/js/site-public.js');
  assert.equal(HOME_JS[0], '/js/site-public.js');
});
