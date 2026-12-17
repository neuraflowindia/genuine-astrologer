/* Shared test helpers: the website's settings as the booking system's public read gives them today (a read recorded
   from a local installation of this website's own settings, tests/fixtures/public-read.json), mapped and checked by
   the real code, and a way to change a copy. */
import read from './fixtures/public-read.json' with { type: 'json' };
import { fromPublicRead, parseSettings, type SiteSettings } from '../src/lib/settings-source.ts';

export const publicRead = (): Record<string, any> => structuredClone(read) as Record<string, any>;
export const rawSettings = (): Record<string, any> => fromPublicRead(publicRead());
export const today = (): SiteSettings => parseSettings(rawSettings());
export function changed(fn: (doc: Record<string, any>) => void): SiteSettings {
  const doc = rawSettings();
  fn(doc);
  return parseSettings(doc);
}

/** Every part on: online payment and the phone code on, and the six readings offered by phone, video and (the four
    longer readings) in person, as the pages were designed. Today's read has online payment and the code off, video
    waiting for his Google connection and in-person readings off; the wording tests cover every part either way. */
export const everythingOn = (): SiteSettings =>
  changed((d) => {
    d.booking.online_payment = true;
    d.booking.verify_code = true;
    for (const slug of Object.keys(d.readings)) {
      d.readings[slug].meetings = slug === 'muhurat' || slug === 'one-question' ? ['phone', 'video'] : ['phone', 'video', 'in-person'];
    }
  });
