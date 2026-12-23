import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messageCarriers } from '../src/components/legal/legal.ts';
import questionFile from '../src/content/questions.json' with { type: 'json' };
import readingFile from '../src/content/readings.json' with { type: 'json' };
import { agreedMessages, sentBy } from '../src/lib/booking-messages.ts';
import { byMeetings } from '../src/lib/format.ts';
import { joinSite, type SiteState } from '../src/lib/site-join.ts';
import type { SiteSettings } from '../src/lib/settings-source.ts';
import { applyOff } from '../src/lib/switches.ts';
import { changed, everythingOn, today } from './helpers.ts';

const site = (settings: SiteSettings): SiteState =>
  joinSite({ settings, readings: readingFile as any, questions: questionFile as any, origin: 'https://example.org', dev: { enabled: false, off: [], unknown: [] } });
const answer = (s: SiteState, id: string) => s.questions('questions').find((q) => q.id === id)?.answer;

test('the confirmation’s channels, in words', () => {
  assert.equal(sentBy([]), '');
  assert.equal(sentBy(['email']), 'by email');
  assert.equal(sentBy(['whatsapp', 'email']), 'by email and on WhatsApp');
  assert.equal(sentBy(['whatsapp', 'sms', 'email']), 'by email, by text message and on WhatsApp');
});

test('the agreement names only the messages that are sent', () => {
  assert.equal(agreedMessages([], true, 'my'), 'send my written summary on WhatsApp');
  assert.equal(agreedMessages([], false, 'my'), 'send my written summary by email');
  assert.equal(agreedMessages(['email'], true, 'my'), 'send my booking messages by email and my written summary on WhatsApp');
  assert.equal(agreedMessages(['email'], false, 'your'), 'send your booking messages and written summary by email');
  assert.equal(agreedMessages(['whatsapp'], true, 'your'), 'send your booking messages and written summary on WhatsApp');
});

test('the ways to talk follow what is on', () => {
  assert.equal(byMeetings(['in-person', 'phone', 'video']), 'by phone, video or in person');
  assert.equal(byMeetings(['phone']), 'by phone');
  assert.equal(byMeetings(['in-person']), 'in person');
  assert.equal(byMeetings([]), '');
  assert.equal(site(today()).ways, 'by phone');
  assert.equal(site(everythingOn()).ways, 'by phone, video or in person');
});

test('answers name the ways to talk that are on', () => {
  const phoneOnly = site(today());
  assert.equal(answer(phoneOnly, 'q-in-person'), undefined, 'no visits: nothing about them');
  assert.match(answer(phoneOnly, 'q-match-online') ?? '', /talk to Vinay&nbsp;by phone\.$/);
  assert.match(answer(site(everythingOn()), 'q-in-person') ?? '', /^No\. Most readings are by phone or video call\./);
  const visitsOnly = site(applyOff(everythingOn(), ['phone', 'video']).settings);
  assert.equal(answer(visitsOnly, 'q-in-person'), undefined);
  assert.equal(answer(visitsOnly, 'q-match-online'), undefined);
  for (const s of [phoneOnly, site(everythingOn()), visitsOnly]) for (const q of s.questions('questions')) assert.doesNotMatch(q.answer, /[{}]/);
});

test('the services that carry messages', () => {
  assert.equal(messageCarriers(site(today())), 'WhatsApp and email');
  assert.equal(messageCarriers(site(everythingOn())), 'WhatsApp, text messages and email');
  assert.equal(messageCarriers(site(applyOff(today(), ['whatsapp']).settings)), 'email');
  const texts = site(changed((d) => { d.booking.confirmation_channels = ['sms', 'email']; }));
  assert.equal(messageCarriers(texts), 'WhatsApp, text messages and email');
  assert.deepEqual(texts.confirmationBy, ['sms', 'email']);
});
