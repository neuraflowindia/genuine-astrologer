/* check-output.mjs — the private-file guards of 0007-deployment/prepare-hosted-site.sh, run on a build's output.
   Usage (from the source folder):
     node scripts/check-output.mjs              checks dist/ and .vercel/output/ (whichever exist; at least one must)
     node scripts/check-output.mjs dist         checks one output folder (package.json runs this after `astro build`)
   What is published as files (dist/client/, .vercel/output/static/):
     - at its root: no board/owner.html, board/img/owner, board/BUILD-CONTRACT.md, and none of the old static
       build's sources (parts, pages, shared, data, notes, site.json, copy-deck.md, BUILD-CONTRACT.md, build.sh, build.py)
     - at any depth: no folder or file named parts or notes, no build.*, site.json, *.tmp, __pycache__, *.py, *.pyc,
       no Markdown file, no .env file, nothing hidden; no HTML, JS or CSS linking to owner.html or img/owner;
       no website HTML (outside board/) linking to the board
   The server bundle (dist/server/; every other folder of .vercel/output/): no .env file, no owner page, no Markdown outside
   node_modules, and nothing traced in from the project's planning, asset or deployment folders.
   Exits with code 1 and a list on any finding. Works from wherever the project folder sits (rule 9.7). */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    out.push({ path: p, name, dir: st.isDirectory() });
    if (st.isDirectory()) walk(p, out);
  }
  return out;
}

export const ROOT_PRIVATE = [
  'board/owner.html', 'board/img/owner', 'board/BUILD-CONTRACT.md', 'board/css/tab-owner.css', 'board/.impeccable',
  'parts', 'pages', 'shared', 'data', 'notes', 'site.json', 'copy-deck.md', 'BUILD-CONTRACT.md', 'build.sh', 'build.py',
];
const PRIVATE_NAME = /^(parts|notes|site\.json|__pycache__)$|^build\.|\.(tmp|py|pyc|md)$|^\.env/i;
const OWNER_LINK = /owner\.html|img\/owner/;
const BOARD_LINK = /href="[^"]*board\//;
const PROJECT_FOLDER = /(^|\/)000[0-9]-[a-z-]+\//;   // the project's numbered folders (planning, pictures, deployment …)

/** Checks build output inside `source` (the source folder). `targets` are folders inside it (dist, .vercel/output);
    `named` says the caller named them, so a missing one is a finding. Returns the findings and how many were checked. */
export function checkOutput(source, targets, named) {
  const findings = [];
  const rel = (p) => relative(source, p).split(sep).join('/');

  function checkStatic(root) {
    if (!existsSync(root)) return;
    for (const p of ROOT_PRIVATE) if (existsSync(join(root, p))) findings.push(`private file published: ${rel(join(root, p))}`);
    for (const e of walk(root)) {
      const r = relative(root, e.path).split(sep).join('/');
      if (e.name.startsWith('.')) findings.push(`hidden file published: ${rel(e.path)}`);
      else if (PRIVATE_NAME.test(e.name)) findings.push(`source or notes file published: ${rel(e.path)}`);
      if (e.dir || !/\.(html|js|css)$/.test(e.name)) continue;
      const text = readFileSync(e.path, 'utf8');
      if (OWNER_LINK.test(text)) findings.push(`links to the owner-only page: ${rel(e.path)}`);
      if (e.name.endsWith('.html') && !r.startsWith('board/') && BOARD_LINK.test(text)) findings.push(`the website links to the board: ${rel(e.path)}`);
    }
  }

  function checkServer(root) {
    if (!existsSync(root)) return;
    for (const e of walk(root)) {
      const r = relative(root, e.path).split(sep).join('/');
      const inModules = r.split('/').includes('node_modules');
      if (/^\.env/i.test(e.name)) findings.push(`settings file in the server bundle: ${rel(e.path)}`);
      if (e.name === 'owner.html') findings.push(`owner page in the server bundle: ${rel(e.path)}`);
      if (!inModules && !e.dir && e.name.toLowerCase().endsWith('.md')) findings.push(`Markdown file in the server bundle: ${rel(e.path)}`);
      if (PROJECT_FOLDER.test(r)) findings.push(`project folder traced into the server bundle: ${rel(e.path)}`);
    }
  }

  let checked = 0;
  for (const t of targets) {
    const base = join(source, t);
    if (!existsSync(base)) {
      if (named) findings.push(`no output folder at ${t}`);
      continue;
    }
    checked++;
    if (t.replace(/\/+$/, '').endsWith('.vercel/output')) {
      checkStatic(join(base, 'static'));
      for (const name of readdirSync(base)) if (name !== 'static' && statSync(join(base, name)).isDirectory()) checkServer(join(base, name));
    } else {
      checkStatic(join(base, 'client'));
      checkServer(join(base, 'server'));
    }
  }
  if (!checked && !named) findings.push('no build output found (dist/ or .vercel/output/)');
  return { findings, checked };
}

/* Run as a script (package.json postbuild and check:output). */
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = join(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const targets = args.length ? args : ['dist', '.vercel/output'];
  const { findings } = checkOutput(source, targets, args.length > 0);
  if (findings.length) {
    console.error(`check-output: ${findings.length} finding(s)`);
    for (const f of findings) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log(`check-output: ${targets.filter((t) => existsSync(join(source, t))).join(' and ')} clean`);
}
