import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carriersHindi, reachedHindi, waysHindi, writtenHindi } from '../src/components/legal/hindi.ts';
import { messageCarriers } from '../src/components/legal/legal.ts';
import questionFile from '../src/content/questions.json' with { type: 'json' };
import readingFile from '../src/content/readings.json' with { type: 'json' };
import { sentBy } from '../src/lib/booking-messages.ts';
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

test('answers name the ways to talk that are on', () => {
  assert.equal(site(everythingOn()).ways, 'by text chat, audio call, video call or in person');
  const phoneOnly = site(applyOff(today(), ['chat']).settings);
  assert.equal(phoneOnly.ways, 'by audio call');
  assert.equal(answer(phoneOnly, 'q-in-person'), undefined, 'no visits: nothing about them');
  assert.match(answer(phoneOnly, 'q-match-online') ?? '', /talk to him&nbsp;by audio call\.$/);
  assert.match(answer(site(today()), 'q-match-online') ?? '', /talk to him&nbsp;by text chat or audio call\.$/);
  assert.match(answer(site(everythingOn()), 'q-in-person') ?? '', /^No\. Most readings are by text chat, audio call or video call\./);
  const visitsOnly = site(applyOff(everythingOn(), ['chat', 'phone', 'video']).settings);
  assert.equal(answer(visitsOnly, 'q-in-person'), undefined);
  assert.equal(answer(visitsOnly, 'q-match-online'), undefined);
  for (const s of [phoneOnly, site(everythingOn()), visitsOnly]) for (const q of s.questions('questions')) assert.doesNotMatch(q.answer, /[{}]/);
});

test('the services that carry messages', () => {
  assert.equal(messageCarriers(site(today())), 'WhatsApp and email');
  assert.equal(messageCarriers(site(everythingOn())), 'WhatsApp, text messages and email');
  assert.equal(messageCarriers(site(applyOff(today(), ['whatsapp']).settings)), 'WhatsApp and email', 'chats and calls are on WhatsApp too');
  assert.equal(messageCarriers(site(changed((d) => { d.switches.whatsapp = false; d.booking.contact_rule = null; for (const r of Object.values<any>(d.readings)) r.meetings = ['phone']; }))), 'email');
  const texts = site(changed((d) => { d.booking.confirmation_channels = ['sms', 'email']; }));
  assert.equal(messageCarriers(texts), 'WhatsApp, text messages and email');
  assert.deepEqual(texts.confirmationBy, ['sms', 'email']);
});

test('the Hindi Privacy page follows the same settings', () => {
  const all = site(everythingOn());
  assert.equal(waysHindi(all), 'WhatsApp चैट, ऑडियो कॉल, वीडियो कॉल या मिलकर');
  assert.equal(waysHindi(site(applyOff(today(), ['chat']).settings)), 'ऑडियो कॉल');
  assert.equal(reachedHindi(site(today())), 'फ़ोन या WhatsApp पर');
  assert.equal(reachedHindi({ ...all, reachedBy: { call: '', any: '' } }), '', 'only visits: nobody has to be reached');
  assert.equal(writtenHindi(all), 'WhatsApp या ईमेल से');
  assert.equal(writtenHindi(site(applyOff(today(), ['email']).settings)), 'WhatsApp से');
  assert.equal(writtenHindi(site(applyOff(today(), ['whatsapp', 'email']).settings)), '');
  assert.equal(carriersHindi(messageCarriers(all)), 'WhatsApp, टेक्स्ट मैसेज और ईमेल');
  assert.equal(carriersHindi('email'), 'ईमेल');
});
