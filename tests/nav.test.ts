import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pyJson } from '../src/lib/jsonld.ts';
import { FOOTER_LINKS, HEADER_LINKS, MENU_LINKS, navHref, offForward, sitemapPaths, sitemapXml } from '../src/lib/nav.ts';
import { applyOff, deriveBoard, makeOn } from '../src/lib/switches.ts';
import { today } from './helpers.ts';

const on = (...off: string[]) => makeOn(deriveBoard(applyOff(today(), off).settings));

test('section links (build.py’s nav map)', () => {
  assert.equal(navHref('#top', true), '#top');
  assert.equal(navHref('#top', false), '/');
  assert.equal(navHref('#how', true), '#how');
  assert.equal(navHref('#how', false), '/#how');
  assert.equal(navHref('#readings', true), '/readings/');
  assert.equal(navHref('#contact', false), '/contact/');
  assert.deepEqual(HEADER_LINKS.map((l) => l.label), ['Readings', 'About Vinay Verma', 'Questions', 'Contact', 'My booking']);
  assert.equal(navHref('#my-booking', true), '/my-booking/');
  assert.deepEqual(MENU_LINKS.map((l) => l.label), ['Readings', 'About Vinay Verma', 'How it works', 'Reviews', 'Questions', 'Contact', 'My booking']);
  assert.deepEqual(FOOTER_LINKS.map((l) => l.label), ['Readings', 'About Vinay Verma', 'How it works', 'Reviews', 'Questions', 'Contact', 'My booking']);
  for (const list of [HEADER_LINKS, MENU_LINKS, FOOTER_LINKS]) assert.equal(list.find((l) => l.label === 'My booking')?.for, 'my-booking');
});

test('switched-off pages answer 302', () => {
  assert.equal(offForward(on(), { page: 'about' }), null);
  assert.equal(offForward(on('about'), { page: 'about' })?.headers.get('location'), '/');
  assert.equal(offForward(on('questions'), { page: 'questions' })?.headers.get('location'), '/');
  assert.equal(offForward(on(), { page: 'reviews' }), null);
  assert.equal(offForward(on('reviews'), { page: 'reviews' })?.headers.get('location'), '/');
  assert.equal(offForward(on('booking'), { page: 'book' })?.headers.get('location'), '/contact/');
  assert.equal(offForward(on('booking'), { page: 'my-booking' }), null, 'customers can still cancel while booking is off');
  assert.equal(offForward(on('booking', 'self-cancel'), { page: 'my-booking' })?.headers.get('location'), '/contact/');
  assert.equal(offForward(on(), { reading: 'muhurat' }), null);
  const r = offForward(on('muhurat'), { reading: 'muhurat' });
  assert.equal(r?.status, 302);
  assert.equal(r?.headers.get('location'), '/readings/');
});

test('the sitemap lists only drawn pages', () => {
  assert.equal(sitemapPaths(on()).length, 17);
  assert.ok(sitemapPaths(on()).includes('/reviews/') && !sitemapPaths(on('reviews')).includes('/reviews/'));
  const fewer = sitemapPaths(on('muhurat', 'booking', 'about', 'questions'));
  assert.ok(!fewer.includes('/readings/muhurat/') && !fewer.includes('/book/') && !fewer.includes('/about/') && !fewer.includes('/questions/'));
  assert.equal(fewer.length, 13);
  const xml = sitemapXml('https://example.org/', ['/', '/readings/']);
  assert.match(xml, /<loc>https:\/\/example\.org\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/example\.org\/readings\/<\/loc>/);
});

test('search data is written so that no text can end its script early', () => {
  assert.equal(pyJson({ a: [1, 'b', null, true], c: { d: 'é' }, u: undefined }), '{"a": [1, "b", null, true], "c": {"d": "é"}}');
  assert.equal(pyJson('</script>'), '"<\\/script>"');
  assert.throws(() => pyJson(() => 1), TypeError);
});
