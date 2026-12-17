/* query.ts — the query-string rule and the server's small responses (chunk 04 plan §4).

   Every query string is forwarded (308) to the clean address before a page is drawn, so the cache holds one copy of
   each page and nothing in a link can change what a visitor sees. Two exceptions:
     - /book/?reading=<slug>, when the slug is one of the six readings (switched off or not: Book itself says
       "That reading isn't available at the moment" for one that is off). Anything else on /book/ is dropped.
     - ?off=a,b under `astro dev` only, to look at switched-off states (test-only). Any other
       build treats `off` as an unknown query and forwards it away, so it can never change a published page. */

import { READING_SLUGS } from '../data/site-catalogue.ts';

export interface ForwardOptions {
  /** true only under `astro dev` */
  dev: boolean;
}

/** Astro 7's own addresses: its endpoints, the image service (/_image), server islands (/_server-islands/<name>) and
    actions (/_actions/<path>), and its built files (/_astro/…, which Vercel serves as files before the server is
    asked). Their queries are theirs (never forwarded) and their answers keep their own headers (request.ts). Every
    other address beginning with /_ is an ordinary address: checked like any other, and answered with the 404 page. */
export function isInternalPath(pathname: string): boolean {
  return (
    pathname === '/_image' ||
    pathname === '/_image/' ||
    pathname.startsWith('/_server-islands/') ||
    pathname.startsWith('/_actions/') ||
    pathname.startsWith('/_astro/')
  );
}

/** The clean address to forward to (path + kept query), or null when the request may be drawn as it is. */
export function forwardTarget(url: URL, opts: ForwardOptions): string | null {
  if (!url.search || isInternalPath(url.pathname)) return null;
  const params = new URLSearchParams(url.search);
  const keep = new URLSearchParams();

  if (url.pathname === '/book/') {
    const reading = params.get('reading');
    if (reading !== null && params.getAll('reading').length === 1 && (READING_SLUGS as readonly string[]).includes(reading)) {
      keep.set('reading', reading);
    }
  }
  if (opts.dev) {
    const off = params.getAll('off');
    if (off.length === 1) keep.set('off', off[0]);
  }

  const kept = keep.toString();
  // Unchanged when every parameter was kept as it was (same names, values and order).
  if (kept === params.toString()) return null;
  // One leading slash only, so the target can never read as another site's address (//evil.com/).
  return '/' + url.pathname.replace(/^\/+/, '') + (kept ? `?${kept}` : '');
}

/** The keys named in ?off=a,b (dev only; the caller checks dev). */
export function offList(url: URL): string[] {
  const v = url.searchParams.get('off');
  if (!v) return [];
  return v
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

/** 308 to the clean address; never cached under a query, so it is cheap to keep. */
export function permanentForward(location: string): Response {
  return new Response(null, { status: 308, headers: { Location: location, 'Cache-Control': 'no-store' } });
}

/** 302 for a switched-off page (a reading → /readings/, Book → /contact/, About and Questions → /). */
export function switchedOffForward(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } });
}

const UNAVAILABLE_PAGE = `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Genuine Astrologer</title>
<style>
html{background:#F6F3EE;color:#1E2350;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box}
main{max-width:30rem;text-align:center}
h1{font-family:Georgia,"Times New Roman",serif;font-weight:500;font-size:28px;margin:0 0 12px}
p{font-size:17px;line-height:1.6;margin:0}
</style>
</head>
<body>
<main>
<h1>Genuine Astrologer</h1>
<p>The website will be back in a moment. Please try again shortly.</p>
</main>
</body>
</html>
`;

/** 503 when the settings cannot be read or fail their check (fails closed; never cached). */
export function unavailable(): Response {
  return new Response(UNAVAILABLE_PAGE, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '30', 'Cache-Control': 'no-store' },
  });
}

/** The page headers: kept by browsers for no time, by Vercel's CDN for 60 seconds under the booking system's cache tag
    (cleared by its page-clearing link on every change), and the read's revision. */
export function pageHeaders(revision: string): Record<string, string> {
  return {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Vercel-CDN-Cache-Control': 'max-age=60',
    'Vercel-Cache-Tag': 'abs-public',
    'X-Settings-Revision': String(revision),
  };
}

/** The headers of a 404: never cached, by browsers or by Vercel (404.astro says the same). */
export function notFoundHeaders(revision: string): Record<string, string> {
  return { 'Cache-Control': 'no-store', 'X-Settings-Revision': String(revision) };
}
/** Headers a 404 must not carry. */
const NOT_ON_404 = ['Vercel-CDN-Cache-Control', 'Vercel-Cache-Tag'];

/** Adds the page headers to a drawn page: a 200 gets the caching headers unless it already says how to cache itself;
    every 404 (Astro's 404 page, or a page that answers 404 itself) is never cached. */
export function withPageHeaders(res: Response, revision: string): Response {
  if (res.status !== 200 && res.status !== 404) return res;
  const notFound = res.status === 404;
  if (!notFound && res.headers.has('Cache-Control')) return res;
  const add = notFound ? notFoundHeaders(revision) : pageHeaders(revision);
  const remove = notFound ? NOT_ON_404 : [];
  try {
    for (const k of remove) res.headers.delete(k);
    for (const [k, v] of Object.entries(add)) res.headers.set(k, v);
    return res;
  } catch {
    // Headers of some responses are immutable: copy the response instead.
    const headers = new Headers(res.headers);
    for (const k of remove) headers.delete(k);
    for (const [k, v] of Object.entries(add)) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
}
