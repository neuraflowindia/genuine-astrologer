/* The private-file guards (scripts/copy-board.mjs, scripts/check-output.mjs and scripts/check-loads.mjs), run on small made-up folders in the
   system's temporary folder, which each test removes again. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { copyBoard, EXCLUDED, guardCopy, isCopied, main as copyBoardMain } from '../scripts/copy-board.mjs';
import { checkLoads } from '../scripts/check-loads.mjs';
import { checkOutput } from '../scripts/check-output.mjs';

const source = join(dirname(fileURLToPath(import.meta.url)), '..');

function scratch(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ga-guards-'));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return root;
}
function inScratch(files: Record<string, string>, fn: (root: string) => void): void {
  const root = scratch(files);
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('copy-board: what is copied', () => {
  assert.deepEqual(EXCLUDED, ['owner.html', 'img/owner', 'BUILD-CONTRACT.md', 'css/tab-owner.css', '.impeccable']);
  for (const p of ['', 'index.html', 'css/site.css', 'img/ownership.png', 'img/owners/a.png']) assert.equal(isCopied(p), true, p);
  for (const p of ['owner.html', 'img/owner', 'img/owner/a.png', 'BUILD-CONTRACT.md', 'css/tab-owner.css', '.impeccable/x', '.git', 'css/.hidden.css']) {
    assert.equal(isCopied(p), false, p);
  }
});

test('copy-board: copies the board without the owner’s files', () => {
  inScratch(
    {
      'board/index.html': '<a href="components.html">x</a>',
      'board/components.html': '',
      'board/css/site.css': '',
      'board/css/tab-owner.css': '',
      'board/owner.html': '',
      'board/img/owner/shot.png': '',
      'board/BUILD-CONTRACT.md': '',
      'board/.impeccable/state.json': '',
      'board/.DS_Store': '',
      'out/stale.html': '',
    },
    (root) => {
      const result = copyBoard(join(root, 'board'), join(root, 'out'));
      assert.deepEqual(result, { problem: null, files: 3 });
      assert.deepEqual(readdirSync(join(root, 'out')).sort(), ['components.html', 'css', 'img', 'index.html']);
      assert.deepEqual(readdirSync(join(root, 'out', 'img')), [], 'img/owner left out');
      assert.deepEqual(readdirSync(join(root, 'out', 'css')), ['site.css']);
    },
  );
  inScratch({ 'board/readme.txt': '' }, (root) => {
    assert.match(copyBoard(join(root, 'board'), join(root, 'out')).problem ?? '', /direction board was not found/);
  });
  inScratch({ 'board/index.html': '<a href="owner.html">owner</a>' }, (root) => {
    assert.match(copyBoard(join(root, 'board'), join(root, 'out')).problem ?? '', /still links to the owner-only page: index\.html/);
  });
});

test('copy-board, as the build runs it: the board named beside the website folder, copied into its public/board/', () => {
  const quiet = { log: console.log, error: console.error };
  const said: string[] = [];
  console.log = (m: string) => { said.push(m); };
  console.error = (m: string) => { said.push(m); };
  try {
    inScratch(
      {
        'project/plans/board/index.html': '',
        'project/plans/board/owner.html': '',
        'project/site/outside-the-website.json': JSON.stringify({ board: '../plans/board' }),
        'project/site/source/scripts/copy-board.mjs': '',
      },
      (root) => {
        const here = join(root, 'project/site/source/scripts');
        assert.equal(copyBoardMain(here), 0);
        assert.deepEqual(readdirSync(join(here, '..', 'public', 'board')), ['index.html']);
        rmSync(join(root, 'project/plans'), { recursive: true });
        assert.equal(copyBoardMain(here), 1, 'a named board that is missing fails the build');
        writeFileSync(join(root, 'project/site/outside-the-website.json'), '{"board": ""}');
        assert.equal(copyBoardMain(here), 1, 'the file must name the board');
        writeFileSync(join(root, 'project/site/outside-the-website.json'), 'not json');
        assert.equal(copyBoardMain(here), 1);
        rmSync(join(root, 'project/site/outside-the-website.json'));
        assert.equal(copyBoardMain(here), 0, 'the public copy of the website has no board and builds without it');
        assert.equal(existsSync(join(here, '..', 'public', 'board')), false, 'nothing of an earlier board is left to publish');
      },
    );
  } finally {
    console.log = quiet.log;
    console.error = quiet.error;
  }
  assert.deepEqual(said, [
    'copy-board: 1 files copied to public/board/',
    'copy-board: the direction board was not found (the project folder/plans/board/index.html)',
    'copy-board: the file naming the board has no "board" entry',
    'copy-board: the file naming the board has no "board" entry',
    'copy-board: no direction board for this copy of the website; it is left out',
  ]);
});

test('copy-board: the guards catch anything that slipped through', () => {
  inScratch({ 'out/index.html': '', 'out/img/owner/a.png': '' }, (root) => {
    assert.match(guardCopy(join(root, 'out')).problem ?? '', /a private file reached the copy: board\/img\/owner/);
  });
  inScratch({ 'out/index.html': '', 'out/css/.secret': '' }, (root) => {
    assert.match(guardCopy(join(root, 'out')).problem ?? '', /a hidden file reached the copy: css\/\.secret/);
  });
  inScratch({ 'out/js/a.js': 'fetch("img/owner/x.png")', 'out/b.css': '' }, (root) => {
    assert.match(guardCopy(join(root, 'out')).problem ?? '', /links to the owner-only page: js\/a\.js/);
  });
});

test('check-output: a clean build passes', () => {
  inScratch(
    {
      'dist/client/index.html': '<a href="/readings/">x</a>',
      'dist/client/board/index.html': '<a href="components.html">x</a>',
      'dist/server/entry.mjs': '',
      'dist/server/node_modules/pkg/README.md': '',
      '.vercel/output/static/index.html': '',
      '.vercel/output/functions/_render.func/entry.mjs': '',
      '.vercel/output/config.json': '{}',
    },
    (root) => {
      assert.deepEqual(checkOutput(root, ['dist', '.vercel/output'], false), { findings: [], checked: 2 });
      assert.deepEqual(checkOutput(root, ['.vercel/output/'], true), { findings: [], checked: 1 });
    },
  );
});

test('check-output: every private file is found', () => {
  inScratch(
    {
      'dist/client/index.html': '<a href="/board/sections.html">board</a>',
      'dist/client/board/owner.html': '',
      'dist/client/notes/a.txt': '',
      'dist/client/copy-deck.md': '',
      'dist/client/.env': '',
      'dist/client/js/x.js': 'location = "owner.html"',
      'dist/client/build.py': '',
      'dist/server/.env.local': '',
      'dist/server/owner.html': '',
      'dist/server/plan.md': '',
      'dist/server/chunks/0002-client-assets/x.json': '',
    },
    (root) => {
      const { findings } = checkOutput(root, ['dist'], true);
      const expect = [
        /private file published: dist\/client\/board\/owner\.html/,
        /private file published: dist\/client\/notes$/,
        /private file published: dist\/client\/copy-deck\.md/,
        /hidden file published: dist\/client\/\.env/,
        /source or notes file published: dist\/client\/build\.py/,
        /links to the owner-only page: dist\/client\/js\/x\.js/,
        /the website links to the board: dist\/client\/index\.html/,
        /settings file in the server bundle: dist\/server\/\.env\.local/,
        /owner page in the server bundle: dist\/server\/owner\.html/,
        /Markdown file in the server bundle: dist\/server\/plan\.md/,
        /project folder traced into the server bundle: dist\/server\/chunks\/0002-client-assets\/x\.json/,
      ];
      for (const e of expect) assert.ok(findings.some((f: string) => e.test(f)), `${e}\n${findings.join('\n')}`);
    },
  );
  inScratch({ '.vercel/output/static/owner.html': '<a href="owner.html">', '.vercel/output/functions/f/.env': '' }, (root) => {
    const { findings } = checkOutput(root, ['.vercel/output'], false);
    assert.ok(findings.some((f: string) => /links to the owner-only page/.test(f)));
    assert.ok(findings.some((f: string) => /settings file in the server bundle/.test(f)));
  });
});

test('check-output: a missing output folder', () => {
  inScratch({ 'other/x': '' }, (root) => {
    assert.deepEqual(checkOutput(root, ['dist'], true), { findings: ['no output folder at dist'], checked: 0 });
    assert.deepEqual(checkOutput(root, ['dist', '.vercel/output'], false), { findings: ['no build output found (dist/ or .vercel/output/)'], checked: 0 });
  });
});

test('check-output, run as a script: exits 1 with its findings, 0 when clean', () => {
  inScratch({ 'bad/client/board/owner.html': '', 'good/client/index.html': '', 'good/server/entry.mjs': '' }, (root) => {
    const run = (target: string) => spawnSync(process.execPath, ['scripts/check-output.mjs', relative(source, join(root, target))], { cwd: source, encoding: 'utf8' });
    const bad = run('bad');
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /check-output: 1 finding\(s\)\n {2}private file published: .*board\/owner\.html/);
    const good = run('good');
    assert.equal(good.status, 0);
    assert.match(good.stdout, /clean/);
  });
});

test('check-loads: a page that the live server could not open is found before it is published', async () => {
  const root = scratch({
    'chunks/good.mjs': "import { join } from 'node:path';\nexport const p = join('a', 'b');\n",
    'chunks/bad.mjs': "import { Body } from './library.cjs';\nexport const b = Body;\n",
    'chunks/library.cjs': "module.exports = Object.fromEntries([['Body', 1]]);\n",
    'chunks/notes.json': '{}',
  });
  try {
    const { count, failed } = await checkLoads(join(root, 'chunks'));
    assert.equal(count, 2);
    assert.equal(failed.length, 1);
    assert.match(failed[0], /^bad\.mjs: .*Body/);
    assert.deepEqual(await checkLoads(join(root, 'nothing-here')), { count: 0, failed: ['no finished build found (.vercel/output/functions/_render.func)'] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
