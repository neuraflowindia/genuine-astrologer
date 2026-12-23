/* The other pages' own helpers (About, Questions, Contact, the legal pages): the answers' contact links, the FAQ
   structured data, and the quiet pages' way-to-talk wording and office line. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillLinks } from '../src/components/questions/fill-links.ts';
import { faqJsonLd, plain } from '../src/components/questions/faq.ts';
import { legalFormats, legalRemote, officeLine } from '../src/components/legal/legal.ts';
import { applyOff, deriveBoard, makeOn } from '../src/lib/switches.ts';
import type { QuestionView, SiteState } from '../src/lib/site-state.ts';
import { everythingOn } from './helpers.ts';

const details = {
  telHref: 'tel:+911234567890',
  mailHref: 'mailto:vinay@example.in',
  waHref: (opts?: { contact?: boolean }) => (opts?.contact ? 'https://wa.me/911234567890?text=Hi&amp;x' : 'https://wa.me/wrong'),
  phoneDisplay: '+91 12345 67890',
  email: 'vinay@example.in',
  office: { line1: 'Lajpat Nagar II', line2: 'New Delhi 110024', mapsQuery: 'Lajpat Nagar II, New Delhi' },
} as unknown as SiteState['details'];
const site = (...off: string[]) => ({ on: makeOn(deriveBoard(applyOff(everythingOn(), off).settings)) }) as unknown as SiteState;

test('fillLinks fills only an answer’s data-tel and data-mail links from the settings', () => {
  const html =
    'Call <a class="link" data-tel data-setting="phoneDisplay" href="tel:+919999999999">+91&nbsp;99999&nbsp;99999</a> or ' +
    '<a class="link" data-mail data-setting="email" href="mailto:old@old.in">old@old.in</a>, see <a href="/booking-policy/">this</a>.';
  assert.equal(
    fillLinks(html, details),
    'Call <a class="link" data-tel data-setting="phoneDisplay" href="tel:+911234567890">+91 12345 67890</a> or ' +
      '<a class="link" data-mail data-setting="email" href="mailto:vinay@example.in">vinay@example.in</a>, see <a href="/booking-policy/">this</a>.',
  );
  // a WhatsApp link opens a chat with Contact's line; its words, target and rel stay
  assert.equal(
    fillLinks('Message <a class="link" data-wa href="https://wa.me/919999999999" rel="noopener" target="_blank">WhatsApp</a>.', details),
    'Message <a class="link" data-wa href="https://wa.me/911234567890?text=Hi&amp;amp;x" rel="noopener" target="_blank">WhatsApp</a>.',
  );
  // a link without data-setting keeps its own words; text is escaped
  assert.equal(fillLinks('<a data-mail href="x">write</a>', details), '<a data-mail href="mailto:vinay@example.in">write</a>');
  assert.equal(fillLinks('<a data-tel href="x">x</a>', { ...details, telHref: 'tel:"&<' }), '<a data-tel href="tel:&quot;&amp;&lt;">x</a>');
  assert.equal(fillLinks('<a data-mail data-setting="email" href="x">x</a>', { ...details, email: 'a<b>' }), '<a data-mail data-setting="email" href="mailto:vinay@example.in">a&lt;b&gt;</a>');
  assert.equal(fillLinks('plain text', details), 'plain text');
});

test('plain() and the FAQ structured data', () => {
  assert.equal(plain(' Yes.&nbsp;A <a href="#">link</a> &amp; &#8220;quote&#x201D; &rsquo;s &unknown; '), 'Yes. A link & “quote” ’s &unknown;');
  const q = { question: 'Why?', answer: 'Because&nbsp;so.' } as QuestionView;
  assert.deepEqual(faqJsonLd('https://a.in', [q]), {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    url: 'https://a.in/questions/',
    inLanguage: 'en-IN',
    mainEntity: [{ '@type': 'Question', name: 'Why?', acceptedAnswer: { '@type': 'Answer', text: 'Because so.' } }],
  });
});

test('the quiet pages’ ways to talk (js/page-legal.js §1, now on the server)', () => {
  const spec = 'by phone|by video call on Google Meet|in person in Delhi';
  const text = 'by phone, by video call on Google Meet, or in person in Delhi';
  assert.equal(legalFormats(site(), spec, text), text);
  assert.equal(legalFormats(site('in-person'), spec, text), 'by phone or by video call on Google Meet');
  assert.equal(legalFormats(site('video'), spec, text), 'by phone or in person in Delhi');
  assert.equal(legalFormats(site('phone', 'video'), spec, text), 'in person in Delhi');
  assert.equal(legalFormats(site('phone', 'video', 'in-person'), spec, text), text);
  assert.equal(legalRemote(site()), 'For phone and video readings, choose a quiet place with a good network.');
  assert.equal(legalRemote(site('video')), 'For phone readings, choose a quiet place with a good network.');
  assert.equal(legalRemote(site('phone')), 'For video readings, choose a quiet place with a good network.');
  assert.equal(legalRemote(site('phone', 'video')), null);
});

test('the office line keeps the PIN with its city', () => {
  assert.equal(officeLine(details), 'Lajpat Nagar II, New Delhi 110024');
  assert.equal(officeLine({ ...details, office: { ...details.office, line2: '' } }), 'Lajpat Nagar II');
  assert.equal(officeLine({ ...details, office: { ...details.office, line2: 'Delhi' } }), 'Lajpat Nagar II, Delhi');
  assert.equal(officeLine({ ...details, office: { line1: '', line2: '', mapsQuery: '' } }), '', 'no address: nothing to draw');
});
