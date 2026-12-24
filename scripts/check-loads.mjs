/* check-loads.mjs: opens every page of a finished build the way the live server does, before anything is published.
   Usage (from the source folder, after `astro build`): node --no-experimental-detect-module scripts/check-loads.mjs
   (the flag matters: the live server does not guess a package's format, and Node on a computer does)
   Why: a package can work in the development server and still fail on the live one (Node loads it by stricter rules);
   then the page answers with an error although the build and the tests passed. Loading each built file here finds that.
   It only loads the files; it draws nothing and calls nothing. Exits with code 1 and a list when a file cannot load. */
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const source = join(dirname(fileURLToPath(import.meta.url)), '..');
// the folder the live server runs from, exactly as it is sent there
const chunks = join(source, '.vercel', 'output', 'functions', '_render.func', 'dist', 'server', 'chunks');
if (!existsSync(chunks)) {
  console.error('check-loads: no finished build found (.vercel/output/functions/_render.func)');
  process.exit(1);
}
const files = readdirSync(chunks).filter((name) => name.endsWith('.mjs'));
const failed = [];
for (const name of files) {
  try {
    await import(pathToFileURL(join(chunks, name)).href);
  } catch (error) {
    failed.push(`${name}: ${String(error?.message ?? error).split('\n')[0]}`);
  }
}
if (failed.length) {
  console.error(`check-loads: ${failed.length} built file(s) cannot load on the server`);
  for (const line of failed) console.error(`  ${line}`);
  process.exit(1);
}
console.log(`check-loads: all ${files.length} built server files load`);
process.exit(0);
