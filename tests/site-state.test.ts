/* getSiteState (src/lib/site-state.ts): reads the collections (astro:content, stood in for by tests/stubs) and joins
   them with the settings the middleware left in Astro.locals. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error the test stand-in for astro:content (tests/stubs/astro-content.mjs) has no type file
import { setCollections } from 'astro:content';
import { getSiteState } from '../src/lib/site-state.ts';
import { today } from './helpers.ts';

test('getSiteState needs the middleware’s settings', async () => {
  await assert.rejects(getSiteState({ locals: {} }), /middleware\.ts must run before every page/);
});

test('getSiteState joins the settings with the collections', async () => {
  const site = await getSiteState({ locals: { settings: today() }, site: new URL('https://example.in/') });
  assert.equal(site.origin, 'https://example.in');
  assert.equal(site.readings.length, 6);
  assert.deepEqual(site.dev, { enabled: false, off: [], unknown: [] });
  const dev = await getSiteState({ locals: { settings: today(), dev: true, devOff: ['reviews'], devUnknown: ['x'] } });
  assert.deepEqual(dev.dev, { enabled: true, off: ['reviews'], unknown: ['x'] });
});

test('getSiteState draws whatever the collections hold', async () => {
  setCollections({ readings: [] });
  try {
    await assert.rejects(getSiteState({ locals: { settings: today() } }), /No prose for the reading/);
  } finally {
    setCollections(null);
  }
});
