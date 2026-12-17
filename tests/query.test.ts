import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forwardTarget, isInternalPath, notFoundHeaders, offList, pageHeaders, permanentForward, switchedOffForward, unavailable, withPageHeaders } from '../src/lib/query.ts';
import { handleRequest, needsSlash, type Prepared } from '../src/lib/request.ts';
import { today } from './helpers.ts';

const u = (s: string) => new URL(s, 'https://genuine-astrologer.vercel.app');
const live = { dev: false };
const dev = { dev: true };

test('a clean address is drawn as it is', () => {
  assert.equal(forwardTarget(u('/readings/'), live), null);
  assert.equal(forwardTarget(u('/readings/?'), live), null);
});

test('every unknown query is forwarded to the clean address', () => {
  assert.equal(forwardTarget(u('/?utm_source=x'), live), '/');
  assert.equal(forwardTarget(u('/readings/muhurat/?a=1&b=2'), live), '/readings/muhurat/');
  assert.equal(forwardTarget(u('/readings/?reading=muhurat'), live), '/readings/', 'reading= is kept on Book only');
});

test('Book keeps ?reading= for one of the six readings only', () => {
  assert.equal(forwardTarget(u('/book/?reading=muhurat'), live), null);
  assert.equal(forwardTarget(u('/book/?reading=muhurat&x=1'), live), '/book/?reading=muhurat');
  assert.equal(forwardTarget(u('/book/?reading=tarot'), live), '/book/');
  assert.equal(forwardTarget(u('/book/?reading=muhurat&reading=one-question'), live), '/book/');
  assert.equal(forwardTarget(u('/book/?reading=Muhurat'), live), '/book/');
});

test('?off= is kept under astro dev only', () => {
  assert.equal(forwardTarget(u('/?off=reviews,fees'), live), '/');
  assert.equal(forwardTarget(u('/?off=reviews,fees'), dev), null);
  assert.equal(forwardTarget(u('/?off=a&off=b'), dev), '/');
  assert.equal(forwardTarget(u('/book/?off=fees&reading=muhurat'), dev), '/book/?reading=muhurat&off=fees');
  assert.deepEqual(offList(u('/?off= reviews, ,fees')), ['reviews', 'fees']);
  assert.deepEqual(offList(u('/')), []);
});

test('Astro’s own addresses keep their queries; every other /_ address is an ordinary address', () => {
  for (const p of ['/_image', '/_image/', '/_server-islands/Card/', '/_actions/send', '/_actions/a/b', '/_astro/x.js']) assert.equal(isInternalPath(p), true, p);
  for (const p of ['/_x/', '/_x', '/_', '/_images/', '/_imagex', '/_astrox/', '/_server-islands', '/_actions', '/_astro', '/readings/_image']) {
    assert.equal(isInternalPath(p), false, p);
  }
  assert.equal(forwardTarget(u('/_image/?href=x'), live), null);
  assert.equal(forwardTarget(u('/_actions/send?x=1'), live), null);
  assert.equal(forwardTarget(u('/_astro/x.js?v=2'), live), null);
  // any other /_ address is forwarded like a page
  assert.equal(forwardTarget(u('/_x/?a=1'), live), '/_x/');
});

test('a forward never leaves the site, however many slashes the address starts with (review finding 8)', () => {
  // full addresses, so that the path itself starts with the slashes (a relative '//evil.com' would be another host)
  const at = (path: string) => new URL(`https://genuine-astrologer.vercel.app${path}`);
  assert.equal(at('//evil.com/?x=1').pathname, '//evil.com/');
  assert.equal(forwardTarget(at('//evil.com/?x=1'), live), '/evil.com/');
  assert.equal(forwardTarget(at('/\\evil.com/?x=1'), live), '/evil.com/', 'a backslash is read as a slash');
  assert.equal(forwardTarget(at('/%5Cevil.com/?x=1'), live), '/%5Cevil.com/', 'an encoded backslash stays encoded');
  assert.equal(forwardTarget(at('///evil.com/?x=1'), live), '/evil.com/');
  assert.equal(forwardTarget(at('//book/?reading=muhurat&x=1'), live), '/book/', 'a doubled slash is not Book: its query is dropped');
});

test('the small responses', async () => {
  const f = permanentForward('/');
  assert.equal(f.status, 308);
  assert.equal(f.headers.get('location'), '/');
  assert.equal(f.headers.get('cache-control'), 'no-store');
  const off = switchedOffForward('/readings/');
  assert.equal(off.status, 302);
  assert.equal(off.headers.get('cache-control'), 'no-store');
  const down = unavailable();
  assert.equal(down.status, 503);
  assert.equal(down.headers.get('retry-after'), '30');
  assert.equal(down.headers.get('cache-control'), 'no-store');
  const html = await down.text();
  assert.match(html, /The website will be back in a moment\. Please try again shortly\./);
  assert.doesNotMatch(html, /preview|demo|placeholder|coming soon|test/i);
});

test('page headers', () => {
  assert.deepEqual(pageHeaders('7a'), {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Vercel-CDN-Cache-Control': 'max-age=60',
    'Vercel-Cache-Tag': 'abs-public',
    'X-Settings-Revision': '7a',
  });
  const page = withPageHeaders(new Response('<p>hi</p>'), '3');
  assert.equal(page.headers.get('x-settings-revision'), '3');
  // every 404 is never cached, whoever drew it (review finding 6)
  assert.deepEqual(notFoundHeaders('3'), { 'Cache-Control': 'no-store', 'X-Settings-Revision': '3' });
  const missing = withPageHeaders(new Response('', { status: 404 }), '3');
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.equal(missing.headers.get('vercel-cdn-cache-control'), null);
  assert.equal(missing.headers.get('vercel-cache-tag'), null);
  assert.equal(missing.headers.get('x-settings-revision'), '3');
  const cachedMissing = new Response('', { status: 404, headers: { 'Cache-Control': 'public, max-age=60', 'Vercel-CDN-Cache-Control': 'max-age=60', 'Vercel-Cache-Tag': 'site' } });
  const fixed = withPageHeaders(cachedMissing, '3');
  assert.equal(fixed.headers.get('cache-control'), 'no-store');
  assert.equal(fixed.headers.get('vercel-cdn-cache-control'), null);
  assert.equal(fixed.headers.get('vercel-cache-tag'), null);
  const ownCache = withPageHeaders(new Response('', { headers: { 'Cache-Control': 'no-store' } }), '3');
  assert.equal(ownCache.headers.get('x-settings-revision'), null, 'a 200 that says how to cache itself is left alone');
  const redirect = switchedOffForward('/');
  assert.equal(withPageHeaders(redirect, '3').headers.get('cache-control'), 'no-store');
  const error = new Response('', { status: 500 });
  assert.equal(withPageHeaders(error, '3').headers.get('x-settings-revision'), null);
  // immutable headers (Response.redirect): copied into a new response
  const frozen = Response.error();
  assert.equal(withPageHeaders(frozen, '3'), frozen);
  const immutable = Response.json({ a: 1 });
  Object.defineProperty(immutable, 'headers', { value: new Proxy(immutable.headers, { get: (t, p) => (p === 'set' ? () => { throw new TypeError('immutable'); } : Reflect.get(t, p).bind?.(t) ?? Reflect.get(t, p)) }) });
  const copied = withPageHeaders(immutable, '4');
  assert.notEqual(copied, immutable);
  assert.equal(copied.headers.get('x-settings-revision'), '4');
  assert.equal(copied.status, 200);
  const frozen404 = new Response('', { status: 404, headers: { 'Vercel-Cache-Tag': 'site' } });
  Object.defineProperty(frozen404, 'headers', { value: new Proxy(frozen404.headers, { get: (t, p) => (p === 'set' || p === 'delete' ? () => { throw new TypeError('immutable'); } : Reflect.get(t, p).bind?.(t) ?? Reflect.get(t, p)) }) });
  const copied404 = withPageHeaders(frozen404, '4');
  assert.equal(copied404.status, 404);
  assert.equal(copied404.headers.get('cache-control'), 'no-store');
  assert.equal(copied404.headers.get('vercel-cache-tag'), null);
});

test('handleRequest: forward, read, fail closed, dev ?off=, headers', async () => {
  const read = async () => today();
  let seen: Prepared | null | undefined;
  const draw = async (p: Prepared | null) => { seen = p; return new Response('<p>page</p>'); };
  const quiet: unknown[] = [];
  const log = (m: unknown) => { quiet.push(m); };

  const fwd = await handleRequest(u('/?x=1'), live, read, draw, log);
  assert.equal(fwd.status, 308);

  const ok = await handleRequest(u('/'), live, read, draw, log);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('x-settings-revision'), today().revision);
  assert.deepEqual(seen?.devOff, []);

  const down = await handleRequest(u('/'), live, async () => { throw new Error('bad settings'); }, draw, log);
  assert.equal(down.status, 503);
  assert.equal((quiet[0] as Error).message, 'bad settings');

  await handleRequest(u('/?off=reviews,bogus'), dev, read, draw, log);
  assert.equal(seen?.settings.switches.reviews, false);
  assert.deepEqual(seen?.devUnknown, ['bogus']);
  assert.match(String(quiet[1]), /bogus/);

  await handleRequest(u('/?off=reviews'), dev, read, draw, log);
  assert.equal(quiet.length, 2, 'nothing logged when every key is known');

  // Astro's own addresses: not forwarded, their answer keeps its own headers, but the settings are read (review finding 3)
  const image = async (p: Prepared | null) => { seen = p; return new Response('img', { headers: { 'Cache-Control': 'public, max-age=31536000' } }); };
  const endpoint = await handleRequest(u('/_image/?href=x'), live, read, image, log);
  assert.ok((seen as Prepared | null | undefined)?.settings);
  assert.equal(endpoint.headers.get('cache-control'), 'public, max-age=31536000');
  assert.equal(endpoint.headers.get('x-settings-revision'), null);
  const action = await handleRequest(u('/_actions/send/'), live, read, draw, log);
  assert.equal(action.headers.get('cache-control'), null, 'an endpoint’s own answer gets no page caching');
  // when the settings cannot be read, an endpoint is still asked (it needs none); a page gets the 503
  const broken = async () => { throw new Error('unreadable'); };
  seen = undefined;
  const stillImage = await handleRequest(u('/_image/?href=x'), live, broken, image, log);
  assert.equal(seen, null);
  assert.equal(stillImage.status, 200);
  assert.equal((await handleRequest(u('/_x/'), live, broken, image, log)).status, 503);
  // an address that does not exist, /_ or a missing built file, gets the 404 page with its settings, never cached
  const notFound = async (p: Prepared | null) => { seen = p; return new Response('<p>not here</p>', { status: 404 }); };
  for (const path of ['/_x/', '/_astro/a.js', '/_astro/a.js?v=1', '/_actions/none/']) {
    seen = undefined;
    const res = await handleRequest(u(path), live, read, notFound, log);
    assert.ok((seen as Prepared | null | undefined)?.settings, `${path}: settings read`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-settings-revision'), today().revision);
  }

  // the default logger is console.error
  const original = console.error;
  const logged: unknown[] = [];
  console.error = (m: unknown) => { logged.push(m); };
  try {
    await handleRequest(u('/'), live, async () => { throw new Error('x'); }, draw);
  } finally {
    console.error = original;
  }
  assert.equal(logged.length, 1);
});

test('handleRequest: the one address, the methods, and the page-clearing link', async () => {
  const read = async () => today();
  let drawn = 0;
  let seen: Prepared | null | undefined;
  const draw = async (p: Prepared | null) => { drawn++; seen = p; return new Response('<p>page</p>'); };
  const prod = { dev: false, host: 'genuine-astrologer-abc123.vercel.app', canonicalHost: 'genuine-astrologer.vercel.app' };
  const moved = await handleRequest(u('/readings/?x=1'), prod, read, draw);
  assert.equal(moved.status, 308);
  assert.equal(moved.headers.get('location'), 'https://genuine-astrologer.vercel.app/readings/?x=1');
  assert.equal(drawn, 0);
  const home = await handleRequest(u('/'), { ...prod, host: 'genuine-astrologer.vercel.app' }, read, draw);
  assert.equal(home.status, 200);
  assert.equal((await handleRequest(u('/'), { dev: false, host: 'anything.example' }, read, draw)).status, 200, 'previews and local runs keep their address');
  for (const method of ['POST', 'put', 'DELETE', 'OPTIONS']) {
    const res = await handleRequest(u('/contact/'), { dev: false, method }, read, draw);
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await handleRequest(u('/'), { dev: false, method: 'HEAD' }, read, draw)).status, 200);
  // the clearing link reads no settings and is never moved or refused here (its own handler answers)
  drawn = 0;
  const broken = async () => { throw new Error('unreadable'); };
  for (const path of ['/site/clear-pages', '/site/clear-pages/']) {
    const res = await handleRequest(u(path), { ...prod, method: 'POST' }, broken, draw);
    assert.equal(res.status, 200, path);
    assert.equal(seen, null);
  }
  assert.equal(drawn, 2);
});

test('handleRequest: a page address gets its closing slash (with its query rules), files and Astro’s own addresses do not', async () => {
  const read = async () => today();
  let drawn = 0;
  const draw = async () => { drawn++; return new Response('<p>page</p>'); };
  const cases: [string, string][] = [
    ['/about', '/about/'],
    ['/readings/birth-chart', '/readings/birth-chart/'],
    ['/book?reading=muhurat', '/book/?reading=muhurat'],
    ['/book?reading=muhurat&x=1', '/book/?reading=muhurat'],
    ['/contact?x=1', '/contact/'],
  ];
  for (const [from, to] of cases) {
    const res = await handleRequest(u(from), live, read, draw);
    assert.equal(res.status, 308, from);
    assert.equal(res.headers.get('location'), to, from);
  }
  assert.equal(needsSlash('/img/favicon.svg'), false, 'a file keeps its name');
  assert.equal(needsSlash('/about/'), false);
  assert.equal(needsSlash('/about'), true);
  assert.equal((await handleRequest(u('/_image'), live, read, draw)).status, 200, 'Astro’s own address is not moved');
  assert.equal(drawn, 1);
});
