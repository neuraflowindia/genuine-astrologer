/* check-loads.mjs: opens every page of a finished build the way the live server does, before anything is published.
   Usage (from the source folder, after `astro build`): node --no-experimental-detect-module scripts/check-loads.mjs
   (the flag matters: the live server does not guess a package's format, and Node on a computer does)
   Why: a package can work in the development server and still fail on the live one (Node loads it by stricter rules);
   then the page answers with an error although the build and the tests passed. Loading each built file here finds that.
   It only loads the files; it draws nothing and calls nothing. Exits with code 1 and a list when a file cannot load. */
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Loads every built server file in `folder`. Returns how many there are and a line for each one that cannot load. */
export async function checkLoads(folder) {
  if (!existsSync(folder)) return { count: 0, failed: ['no finished build found (.vercel/output/functions/_render.func)'] };
  const files = readdirSync(folder).filter((name) => name.endsWith('.mjs'));
  const failed = [];
  for (const name of files) {
    try {
      await import(pathToFileURL(join(folder, name)).href);
    } catch (error) {
      failed.push(`${name}: ${String(error?.message ?? error).split('\n')[0]}`);
    }
  }
  return { count: files.length, failed };
}

/* Run as a script (package.json postbuild). */
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // the folder the live server runs from, exactly as it is sent there
  const folder = join(dirname(fileURLToPath(import.meta.url)), '..', '.vercel', 'output', 'functions', '_render.func', 'dist', 'server', 'chunks');
  const { count, failed } = await checkLoads(folder);
  if (failed.length) {
    console.error(`check-loads: ${failed.length} finding(s): the live server could not open this`);
    for (const line of failed) console.error(`  ${line}`);
  } else console.log(`check-loads: all ${count} built server files load`);
  process.exit(failed.length ? 1 : 0);   // a loaded file may hold a connection open
}
