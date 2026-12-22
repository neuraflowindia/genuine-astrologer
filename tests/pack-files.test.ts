import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import packIntegration, { joined, packFiles, packList } from '../scripts/pack-files.mjs';
import { HOME_CSS, HOME_JS, linked, SHARED_CSS, SHARED_JS } from '../src/lib/head.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A small website folder with two shared files and one page's own. */
function small(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  for (const d of ['public/css', 'public/js', 'src/data']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'src/data/page-files.json'), JSON.stringify({ shared: { css: ['/css/a.css', '/css/b.css'], js: ['/js/a.js', '/js/b.js'] } }));
  writeFileSync(join(dir, 'public/css/a.css'), '/* a note */\n.x { color: red; background: url("../img/x.webp"); }\n');
  writeFileSync(join(dir, 'public/css/b.css'), '.x { color: blue; }\n');
  writeFileSync(join(dir, 'public/css/page-one.css'), '.one { margin: 0px; }\n');
  writeFileSync(join(dir, 'public/js/a.js'), "(function () { 'use strict'; window.out = ['a']; throw new Error('a stops'); })();\n");
  writeFileSync(join(dir, 'public/js/b.js'), "(function () { window.out.push('b'); })(); // the last line is a note");
  writeFileSync(join(dir, 'public/js/page-one.js'), '(function () { window.one = true; })();\n');
  return dir;
}

test('a build joins each list in order, keeps picture addresses, and names files by their content', async () => {
  const dir = small();
  try {
    const packs = await packFiles(dir);
    assert.deepEqual(Object.keys(packs).sort(), ['/css/a.css /css/b.css', '/css/page-one.css', '/js/a.js /js/b.js', '/js/page-one.js']);
    const css = readFileSync(join(dir, 'public', packs['/css/a.css /css/b.css']), 'utf8');
    assert.ok(!css.includes('a note') && css.includes('../img/x.webp'), css);
    assert.ok(css.indexOf('red') < css.indexOf('blue') || css.indexOf('red') < css.indexOf('#00f'), 'the order stands');
    assert.match(packs['/css/page-one.css'], /^\/pack\/page-one\.[a-f0-9]{10}\.css$/);

    const again = await packFiles(dir);
    assert.deepEqual(again, packs, 'the same content keeps its name');
    writeFileSync(join(dir, 'public/css/page-one.css'), '.one { margin: 1px; }\n');
    const changed = await packFiles(dir);
    assert.notEqual(changed['/css/page-one.css'], packs['/css/page-one.css'], 'a change makes a new name');
    assert.equal(readdirSync(join(dir, 'public/pack')).length, 4, 'old packs are cleared');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a fault in one script never stops the next one in its pack', () => {
  const dir = small();
  try {
    const code = joined(dir, { kind: 'js', files: ['/js/a.js', '/js/b.js'] });
    const window: { out?: string[] } = {};
    const later: (() => void)[] = [];
    new Function('window', 'setTimeout', code)(window, (f: () => void) => later.push(f));
    assert.deepEqual(window.out, ['a', 'b']);
    assert.throws(later[0], /a stops/, 'the fault is still reported');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every page’s own styles and scripts are packed, and the lists are the ones the pages link', () => {
  const list = packList(root);
  const of = (name: string, kind: string) => list.find((p) => p.name === name && p.kind === kind)?.files;
  assert.deepEqual(of('shared', 'css'), SHARED_CSS);
  assert.deepEqual(of('shared', 'js'), SHARED_JS);
  assert.deepEqual(of('home', 'css'), HOME_CSS);
  assert.deepEqual(of('home', 'js'), HOME_JS);
  for (const kind of ['css', 'js']) {
    for (const f of readdirSync(join(root, 'public', kind)).filter((n) => n.startsWith('page-'))) {
      assert.deepEqual(of(f.replace(`.${kind}`, ''), kind), [`/${kind}/${f}`]);
    }
  }
});

test('the integration packs for a build only; without packs the pages link the plain files', async () => {
  const dir = small();
  try {
    const seen: string[] = [];
    const setup = packIntegration().hooks['astro:config:setup'] as (o: unknown) => Promise<void>;
    const config = { root: pathToFileURL(`${dir}/`) };
    const updateConfig = (c: { vite: { define: { __PACKS__: string } } }) => seen.push(c.vite.define.__PACKS__);
    await setup({ command: 'dev', config, updateConfig });
    await setup({ command: 'build', config, updateConfig });
    assert.equal(seen[0], '{}');
    const packs = JSON.parse(seen[1]);
    assert.match(linked(['/css/a.css', '/css/b.css'], ['/css/page-one.css', '/css/other.css'], packs).join(' '), /^\/pack\/shared\.\w+\.css \/pack\/page-one\.\w+\.css \/css\/other\.css$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(linked(SHARED_JS, ['/js/page-about.js'], {}), [...SHARED_JS, '/js/page-about.js']);
});
