/* The other pages' own helpers (About, Questions, Contact, the legal pages): the answers' contact links, the FAQ
   structured data, and the quiet pages' lines for the ways to talk and the office. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillLinks } from '../src/components/questions/fill-links.ts';
import { faqJsonLd, plain } from '../src/components/questions/faq.ts';
import { shortFirst } from '../src/components/questions/short-first.ts';
import { officeLine, placeLine, wayLines } from '../src/components/legal/legal.ts';
import questionFile from '../src/content/questions.json' with { type: 'json' };
import readingFile from '../src/content/readings.json' with { type: 'json' };
import { joinSite, type QuestionView, type SiteState } from '../src/lib/site-join.ts';
import { applyOff } from '../src/lib/switches.ts';
import { changed, everythingOn } from './helpers.ts';

const details = {
  telHref: 'tel:+911234567890',
  mailHref: 'mailto:vinay@example.in',
  waHref: (opts?: { contact?: boolean }) => (opts?.contact ? 'https://wa.me/911234567890?text=Hi&amp;x' : 'https://wa.me/wrong'),
  phoneDisplay: '+91 12345 67890',
  email: 'vinay@example.in',
  office: { line1: 'Lajpat Nagar II', line2: 'New Delhi 110024', mapsQuery: 'Lajpat Nagar II, New Delhi' },
} as unknown as SiteState['details'];
const joined = (settings = everythingOn()): SiteState =>
  joinSite({ settings, readings: readingFile as any, questions: questionFile as any, origin: 'https://example.org', dev: { enabled: false, off: [], unknown: [] } });
const site = (...off: string[]) => joined(applyOff(everythingOn(), off).settings);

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

test('shortFirst sets an answer’s first sentence apart when it is short and plain', () => {
  assert.deepEqual(shortFirst('No. He never sells remedies.'), { lead: 'No.', rest: 'He never sells remedies.', size: 'word' });
  assert.deepEqual(shortFirst('24 hours, every day. Book ahead.'), { lead: '24 hours, every day.', rest: 'Book ahead.', size: 'brief' });
  assert.deepEqual(shortFirst('Vinay prepares your chart before you talk.&nbsp;Then he explains.'), { lead: 'Vinay prepares your chart before you talk.', rest: 'Then he explains.', size: 'line' });
  assert.deepEqual(shortFirst('English and&nbsp;Hindi.'), { lead: 'English and&nbsp;Hindi.', rest: '', size: 'brief' });
  // left whole: a long first sentence, one that holds a link, and words without an end
  const long = 'The companies that help run our bookings handle them only to do that job. Never sold.';
  for (const html of [long, 'See <a href="/booking-policy/">Booking and cancellations</a>. Then book.', 'no full stop']) assert.deepEqual(shortFirst(html), { lead: '', rest: html, size: 'line' });
});

test('every answer on the site opens with a short sentence or the way to do it, whatever is switched off', () => {
  for (const q of questionFile as unknown as { id: string; answer: string; variants?: Record<string, string | null> }[]) {
    for (const html of [q.answer, ...Object.values(q.variants ?? {})]) {
      if (html) assert.ok(shortFirst(html).lead || html.split('. ')[0]!.includes('<a '), `${q.id}: ${html.slice(0, 70)}`);      // or with the way to do it
    }
  }
});

test('one line for each way to talk that is on', () => {
  const lines = (s: SiteState) => Object.fromEntries(wayLines(s).map((x) => [x.key, x.text]));
  assert.deepEqual(wayLines(site()).map((x) => x.label), ['Text chat', 'Audio call', 'Video call', 'In person']);
  assert.deepEqual(wayLines(site('video', 'in-person')).map((x) => x.key), ['chat', 'phone']);
  assert.equal(lines(site()).phone, 'Vinay calls you at the booked time, by phone or on WhatsApp.');
  assert.equal(lines(site()).video, 'The Google Meet link comes to you by email before your reading. Open it at the booked time on your phone or computer.');
  assert.match(lines(joined(changed((d) => { d.booking.confirmation_channels = []; d.readings['birth-chart'].meetings = ['video']; }))).video, /comes to you on WhatsApp before/);
  assert.equal(lines(joined(changed((d) => { d.booking.contact_rule = null; }))).phone, 'Vinay calls you at the booked time, by phone.');
});

test('a quiet place, for every reading that is not a visit', () => {
  assert.equal(placeLine(site('in-person')), 'Choose a quiet place with a good network.');
  assert.equal(placeLine(site()), 'Unless you come in person, choose a quiet place with a good network.');
  assert.equal(placeLine(site('chat', 'phone', 'video')), null);
});

test('the office line keeps the PIN with its city', () => {
  assert.equal(officeLine(details), 'Lajpat Nagar II, New Delhi 110024');
  assert.equal(officeLine({ ...details, office: { ...details.office, line2: '' } }), 'Lajpat Nagar II');
  assert.equal(officeLine({ ...details, office: { ...details.office, line2: 'Delhi' } }), 'Lajpat Nagar II, Delhi');
  assert.equal(officeLine({ ...details, office: { line1: '', line2: '', mapsQuery: '' } }), '', 'no address: nothing to draw');
});
