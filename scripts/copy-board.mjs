/* copy-board.mjs — copies the direction board into public/board/ before every `astro build` and `astro dev`
   (package.json predev / prebuild; chunk 04 plan §3). Was 0007-deployment/prepare-hosted-board.sh; keeps its every
   exclusion and guard:
     left out   owner.html (the owner-only tab), img/owner/ (its reference screenshots of other websites),
                BUILD-CONTRACT.md, css/tab-owner.css, .impeccable/ and every hidden file or folder
     guards     none of those may reach public/board/, and no copied HTML, JS or CSS may link to owner.html or img/owner
   Where the board is: ../outside-the-website.json beside the website folder (`board`, relative to that file), so no
   folder of the project is named in the website's own files and the project folder can move. The website's public copy
   holds the website folder only: there that file is absent, the board is left out of the build, and the run says so.
   public/board/ is not kept in Git. */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Paths inside the board (with / separators) that must never be published. */
export const EXCLUDED = ['owner.html', 'img/owner', 'BUILD-CONTRACT.md', 'css/tab-owner.css', '.impeccable'];

/** Whether a path inside the board (with / separators; '' is the board itself) is copied. */
export function isCopied(rel) {
  if (rel === '') return true;
  if (rel.split('/').some((part) => part.startsWith('.'))) return false;
  return !EXCLUDED.some((x) => rel === x || rel.startsWith(`${x}/`));
}

/** The guards, run on a finished copy: the first problem found, or null when the copy is clean. */
export function guardCopy(out) {
  for (const x of EXCLUDED) if (existsSync(join(out, x))) return { problem: `a private file reached the copy: board/${x}` };
  const files = [];
  let hidden = null;
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (name.startsWith('.')) {
        hidden ??= p;
        continue;
      }
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  })(out);
  if (hidden) return { problem: `a hidden file reached the copy: ${relative(out, hidden)}` };
  const linking = files.filter((p) => /\.(html|js|css)$/.test(p) && /owner\.html|img\/owner/.test(readFileSync(p, 'utf8')));
  if (linking.length) return { problem: `a copied file still links to the owner-only page: ${linking.map((p) => relative(out, p)).join(', ')}` };
  return { problem: null, files: files.length };
}

/** Copies the board into `out` (emptied first) and runs the guards. Returns the problem, or the number of files. */
export function copyBoard(board, out) {
  if (!existsSync(join(board, 'index.html'))) {
    return { problem: `the direction board was not found (${board}/index.html)` };
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(board, out, { recursive: true, filter: (src) => isCopied(relative(board, src).split(sep).join('/')) });
  return guardCopy(out);
}

/** The script's run (package.json predev / prebuild): `here` is this file's folder; the source folder is one level up, and
    the file naming the board sits beside the source folder. Prints the outcome and returns the exit code: 0 when the
    board was copied or this copy of the website has no board (anything left in public/board/ is then removed), 1 when
    the named board is missing or a guard fails. */
export function main(here = dirname(fileURLToPath(import.meta.url))) {
  const source = join(here, '..');
  const out = join(source, 'public', 'board');
  const named = join(source, '..', 'outside-the-website.json');
  if (!existsSync(named)) {
    rmSync(out, { recursive: true, force: true });
    console.log('copy-board: no direction board for this copy of the website; it is left out');
    return 0;
  }
  let board;
  try {
    board = JSON.parse(readFileSync(named, 'utf8')).board;
  } catch {
    board = undefined;
  }
  if (typeof board !== 'string' || !board) {
    console.error('copy-board: the file naming the board has no "board" entry');
    return 1;
  }
  const result = copyBoard(resolve(dirname(named), board), out);
  if (result.problem) {
    console.error(`copy-board: ${result.problem.replace(resolve(source, '..', '..'), 'the project folder')}`);
    return 1;
  }
  console.log(`copy-board: ${result.files} files copied to public/board/`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
