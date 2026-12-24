// @ts-check
/* The website of Genuine Astrologer, drawn by the server on Vercel (chunk 04 plan §3).
   - output 'server': every page is drawn per request, so a switched-off part is never sent; Vercel's CDN keeps each
     page for 60 seconds (src/lib/query.ts → pageHeaders) and a deployment clears it.
   - The site's address comes from one setting, SITE_URL (default: the Vercel address); nothing else names it.
   - compressHTML off: the pages keep today's whitespace exactly (inline text and links sit as they did).
   - No secrets exist in this website. */
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import packFiles from './scripts/pack-files.mjs';

export default defineConfig({
  site: process.env.SITE_URL || 'https://genuine-astrologer.vercel.app',
  output: 'server',
  adapter: vercel(),
  integrations: [packFiles()],   // a build links the styles and scripts joined and shrunk (public/pack/)
  trailingSlash: 'ignore',   // the closing slash is added by src/lib/request.ts for pages only: Vercel's own slash redirect would also catch /api/* and /admin
  build: { format: 'directory' },
  compressHTML: false,
  devToolbar: { enabled: false },
  security: { checkOrigin: true },
  vite: { ssr: { noExternal: ['astronomy-engine'] } },   // built into the page: the live server cannot load this package by itself
  server: { port: 4371, host: '127.0.0.1' },
});
