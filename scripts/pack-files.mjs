/* pack-files.mjs — joins and shrinks the website's styles and scripts for a build (an Astro integration, used by
   astro.config.mjs; nothing runs under `astro dev`).

   public/css and public/js stay the plain files we write and read. During `astro build` this makes public/pack/:
     - one file for each list in src/data/page-files.json (what every page links, and what Home links);
     - one file for each page's own css/page-*.css and js/page-*.js.
   Comments and spare spaces go; nothing is renamed or reordered. Every name carries a fingerprint of its content
   (home.3f9a1c2b.css), so vercel.json lets browsers keep the files for a year: a change makes a new name. The names
   reach the pages as __PACKS__ (src/lib/head.ts → linked). public/pack/ is not kept in Git. */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

/** The packs to make: { name, kind, files } for each list and each page's own file. */
export function packList(source) {
  const lists = JSON.parse(readFileSync(join(source, 'src/data/page-files.json'), 'utf8'));
  const out = [];
  for (const [name, kinds] of Object.entries(lists)) for (const kind of ['css', 'js']) out.push({ name, kind, files: kinds[kind] });
  for (const kind of ['css', 'js']) {
    for (const f of readdirSync(join(source, 'public', kind)).sort()) {
      if (f.startsWith('page-') && f.endsWith(`.${kind}`)) out.push({ name: f.slice(0, -kind.length - 1), kind, files: [`/${kind}/${f}`] });
    }
  }
  return out;
}

/** Joins the files of one pack. The scripts are separate wrapped programs: a fault in one never stops the next, as
    when each was its own file. */
export function joined(source, { kind, files }) {
  const parts = files.map((f) => readFileSync(join(source, 'public', f), 'utf8'));
  return kind === 'css' ? parts.join('\n') : parts.map((p) => `try{\n${p}\n}catch(e){setTimeout(function(){throw e})}`).join('\n');
}

/** Makes public/pack/ and returns its names: the files' list joined by a space → the packed address.
    @param {string} source the website's folder
    @returns {Promise<Record<string, string>>} */
export async function packFiles(source) {
  const out = join(source, 'public', 'pack');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  /** @type {Record<string, string>} */
  const packs = {};
  for (const pack of packList(source)) {
    const { code } = await transform(joined(source, pack), { loader: pack.kind, minify: true, legalComments: 'none', charset: 'utf8' });
    const name = `${pack.name}.${createHash('sha256').update(code).digest('hex').slice(0, 10)}.${pack.kind}`;
    writeFileSync(join(out, name), code);
    packs[pack.files.join(' ')] = `/pack/${name}`;
  }
  return packs;
}

/** The Astro integration. */
export default function packIntegration() {
  return {
    name: 'pack-files',
    hooks: {
      'astro:config:setup': async ({ command, config, updateConfig }) => {
        const packs = command === 'build' ? await packFiles(fileURLToPath(config.root)) : {};
        updateConfig({ vite: { define: { __PACKS__: JSON.stringify(packs) } } });
      },
    },
  };
}
