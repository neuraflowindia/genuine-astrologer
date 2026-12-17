/* The page-clearing link: a call signed as the booking system signs it clears the pages and this instance's copy of
   the settings; anything else is refused by the booking package's own handler, and nothing is cleared. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signSitePurge } from '../appointment-system/hosting/site-purge.mjs';
import { clearPages } from '../src/lib/clear-pages.ts';
import { COPY_MS, forgetCopy, readSettings } from '../src/lib/settings-source.ts';
import { publicRead } from './helpers.ts';

const origin = 'https://genuine-astrologer.vercel.app';
const key = 'p'.repeat(48);
const env = { PUBLIC_READ_ORIGIN: origin, BOOKING_SITE_PURGE_KEY: key, BOOKING_PUBLIC_READ_KEY: 'r'.repeat(48) };
const revision = 'a'.repeat(64);

async function call(signature: string | null, timestamp = Math.floor(Date.now() / 1000)) {
  const body = JSON.stringify({ revision, timestamp });
  const sig = signature ?? (await signSitePurge({ origin, key, revision, timestamp }));
  return new Request(`${origin}/site/clear-pages`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Site-Purge-Signature': sig }, body });
}

test('a signed call clears the tagged pages and the settings copy', async () => {
  forgetCopy();
  let reads = 0;
  const deps = {
    fetch: (async () => { reads++; return new Response(JSON.stringify(publicRead()), { status: 200 }); }) as typeof fetch,
    env, now: () => 5_000_000, log: () => {},
  };
  await readSettings(deps);
  await readSettings(deps);
  assert.equal(reads, 1);
  const cleared: string[][] = [];
  const res = await clearPages(await call(null), env, async (tags) => { cleared.push(tags); });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { code: 'cleared' });
  assert.deepEqual(cleared, [['abs-public']]);
  await readSettings(deps);
  assert.equal(reads, 2, 'the next page reads the changed settings');
  assert.ok(COPY_MS > 0);
  forgetCopy();
});

test('a wrong signature, an old call, a missing key: nothing is cleared', async () => {
  const cleared: string[][] = [];
  const purge = async (tags: string[]) => { cleared.push(tags); };
  assert.equal((await clearPages(await call('0'.repeat(64)), env, purge)).status, 401);
  assert.equal((await clearPages(await call(null, Math.floor(Date.now() / 1000) - 600), env, purge)).status, 401);
  assert.equal((await clearPages(await call(null), { PUBLIC_READ_ORIGIN: origin }, purge)).status, 503);
  assert.equal((await clearPages(await call(null), { BOOKING_SITE_PURGE_KEY: key }, purge)).status, 503, 'no origin: closed');
  assert.equal((await clearPages(new Request(`${origin}/site/clear-pages`), env, purge)).status, 405);
  assert.deepEqual(cleared, []);
});
