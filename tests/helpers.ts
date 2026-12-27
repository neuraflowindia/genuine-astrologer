/* Shared test helpers: the website's settings as the booking system's public read gives them (tests/fixtures/), mapped
   and checked by the real code, and a way to change a copy. `public-read.json` uses everything the website's version of
   the booking system can send (three ways to talk, hours to 24:00, a night notice, the rule for reaching a customer,
   cancelling by oneself); `public-read-before.json` is a read that uses none of it, as an older setting still sends it. */
import read from './fixtures/public-read.json' with { type: 'json' };
import before from './fixtures/public-read-before.json' with { type: 'json' };
import { fromPublicRead, parseSettings, type SiteSettings } from '../src/lib/settings-source.ts';

export const publicRead = (): Record<string, any> => structuredClone(read) as Record<string, any>;
export const publicReadBefore = (): Record<string, any> => structuredClone(before) as Record<string, any>;
export const rawSettings = (): Record<string, any> => fromPublicRead(publicRead());
export const today = (): SiteSettings => parseSettings(rawSettings());
export function changed(fn: (doc: Record<string, any>) => void): SiteSettings {
  const doc = rawSettings();
  fn(doc);
  return parseSettings(doc);
}

/** Every part on: online payment, the phone code and messages kept by the booking system on, and the six readings offered by text chat, audio call, video call
    and (the four longer readings) in person. Today's read has online payment, the code and those messages off, video waiting for his
    Google connection and in-person readings off; the wording tests cover every part either way. */
export const everythingOn = (): SiteSettings =>
  changed((d) => {
    d.booking.online_payment = true;
    d.booking.verify_code = true;
    d.booking.enquiry = true;
    for (const slug of Object.keys(d.readings)) {
      d.readings[slug].meetings = slug === 'muhurat' || slug === 'one-question' ? ['chat', 'phone', 'video'] : ['chat', 'phone', 'video', 'in-person'];
    }
  });
