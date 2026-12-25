/* request.ts — what happens to every request before and after a page is drawn (used by src/middleware.ts; kept free
   of Astro so the tests can run it):
   1. an address with a query string is forwarded (308) to its clean address (query.ts);
   1b. a page address without its closing slash is forwarded (308) to it (Astro's own rule is off, see needsSlash);
   2. the settings are read and checked once; if that fails the visitor gets the short 503 page, Retry-After: 30,
      never cached (fails closed);
   3. under astro dev only, ?off=a,b switches parts off for this request (test-only, rule 8.3);
   4. the drawn page gets its caching headers, the cache label and X-Settings-Revision (a 404: never cached).
   Astro's own addresses (query.ts `isInternalPath`: /_image, /_server-islands/, /_actions/, /_astro/) are never
   forwarded and keep their own headers, but their settings are still read: when one does not exist (a missing
   /_astro/ file, an unknown action) Astro answers with the 404 page, which needs them. If the read fails there, the
   endpoint is still asked (it needs no settings). Every other address, /_x/ included, is an ordinary address.
   Two rules come first, as the booking package's hosting guide asks of a website that draws its own pages:
   - the one address: on Vercel's production only, a page asked under any other host name (a deployment's own
     address) gets a 308 to the same path on the website's address;
   - the methods: a page answers GET and HEAD only, anything else 405 with `Allow: GET, HEAD`, never cached.
   robots.txt needs no settings: a failed read can never close the website to search engines.
   The booking system's page-clearing link (POST /site/clear-pages) is passed straight to its endpoint: it reads no
   settings, so a failed read can never stop pages from being cleared. */

import { forwardTarget, isInternalPath, offList, permanentForward, unavailable, withPageHeaders } from './query.ts';
import type { SiteSettings } from './settings-source.ts';
import { applyOff } from './switches.ts';

export interface Prepared {
  settings: SiteSettings;
  devOff: string[];
  devUnknown: string[];
}

/** The page-clearing link's address (src/pages/site/clear-pages.ts), with or without its closing slash. */
export const CLEAR_PAGES = /^\/site\/clear-pages\/?$/;

/** What search engines may read (src/pages/robots.txt.ts): the same whatever the settings say, so it never waits for them. */
export const ROBOTS = '/robots.txt';

export interface RequestOptions {
  /** true only under astro dev */
  dev: boolean;
  /** the request's method (default GET) */
  method?: string;
  /** the request's Host header */
  host?: string | null;
  /** the website's own host name, given only on Vercel's production (then any other host is sent there) */
  canonicalHost?: string | null;
}

/** A page address without its closing slash (a last part with no dot): it gets one, as every page address has.
    Astro's own slash rule is off (astro.config.mjs), because on Vercel it would also catch the booking package's
    /api/* and /admin addresses, which never reach this code. */
export function needsSlash(pathname: string): boolean {
  return !pathname.endsWith('/') && !/\.[^/]*$/.test(pathname);
}

/** 405 for a method a page does not answer. */
export function methodNotAllowed(): Response {
  return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
}

export async function handleRequest(
  url: URL,
  opts: RequestOptions,
  read: () => Promise<SiteSettings>,
  draw: (prepared: Prepared | null) => Promise<Response>,
  log: (msg: unknown) => void = console.error,
): Promise<Response> {
  if (CLEAR_PAGES.test(url.pathname)) return draw(null);
  const internal = isInternalPath(url.pathname);
  const method = (opts.method ?? 'GET').toUpperCase();
  if (!internal && method !== 'GET' && method !== 'HEAD') return methodNotAllowed();
  if (!internal && opts.canonicalHost && opts.host !== opts.canonicalHost) {
    return permanentForward(`https://${opts.canonicalHost}${url.pathname}${url.search}`);
  }
  if (!internal && needsSlash(url.pathname)) {
    const slashed = new URL(url);
    slashed.pathname += '/';
    return permanentForward(forwardTarget(slashed, opts) ?? slashed.pathname + slashed.search);
  }
  const target = forwardTarget(url, opts);
  if (target) return permanentForward(target);
  if (url.pathname === ROBOTS) return draw(null);

  let settings: SiteSettings;
  try {
    settings = await read();
  } catch (err) {
    log(err);
    return internal ? draw(null) : unavailable();
  }

  let devOff: string[] = [];
  let devUnknown: string[] = [];
  if (opts.dev) {
    devOff = offList(url);
    if (devOff.length) {
      const applied = applyOff(settings, devOff);
      settings = applied.settings;
      devUnknown = applied.unknown;
      if (devUnknown.length) log(`?off= names unknown parts: ${devUnknown.join(', ')}`);
    }
  }

  const res = await draw({ settings, devOff, devUnknown });
  // An endpoint's own answer keeps its headers; a 404 (Astro's 404 page) is never cached, wherever it is drawn.
  if (internal && res.status !== 404) return res;
  return withPageHeaders(res, settings.revision);
}
