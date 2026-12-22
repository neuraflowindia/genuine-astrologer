/* settings-source.ts — the ONLY reader of the website's settings.

   The values come from the booking system's public read (`GET <origin>/api/public-read`, sent from the server only,
   with the read's site key in `X-Site-Read`; the key never reaches a browser). `fromPublicRead` maps the read onto the
   same `SiteSettings` the pages have always received, joined with the website's own words that the booking system
   does not keep (src/data/site-content.json: the city, the office lines and the WhatsApp openings).

   `readSettings` reads with a time-out of a few seconds and keeps a short copy in this server instance's memory, so
   a burst of pages costs one read. If a read fails (the free database resting too long, a network fault, an answer
   that fails its check), the pages keep drawing from the last good copy with only booking closed; the whole site
   answers 503 only when this instance has never had a good copy. The page-clearing link (src/pages/site/clear-pages.ts)
   forgets the copy, so the next page reads the changed settings.

   The contact email is left off the pages while it is the address that takes the booking notices (hideTeamAddress).

   Every value is checked (zod). Anything unexpected — a missing or unknown member, a missing switch, a malformed
   review — throws `SettingsError`. Two kinds of extra are ignored instead, because the booking system can add them
   before the website knows them: a switch key the catalogue does not have, and a service that is not one of the six
   readings. Each is left out and logged once per server instance. */

import { z } from 'astro/zod';
import content from '../data/site-content.json' with { type: 'json' };
import { ID_PATTERN, MEETINGS, READING_SLUGS, SWITCH_KEYS, type Meeting, type ReadingSlug, type SwitchKey } from '../data/site-catalogue.ts';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The booking system's document-wide rule: no control characters in any text. */
const CONTROL = /[\u0000-\u001f\u007f]/;
const text = (min: number, max: number) =>
  z.string().min(min).max(max).refine((s) => !CONTROL.test(s), 'contains a control character');
const trimmed = (min: number, max: number) => text(min, max).refine((s) => s.trim() === s, 'has a space at one end');

/* Every catalogue key is required and true or false; any other key is dropped (z.object strips unknown members) and
   logged once by parseSettings. */
const switchesSchema = z
  .object(Object.fromEntries(SWITCH_KEYS.map((k) => [k, z.boolean().optional()])) as Record<SwitchKey, z.ZodOptional<z.ZodBoolean>>)
  .superRefine((rec, ctx) => {
    for (const k of SWITCH_KEYS) {
      if (rec[k] === undefined) ctx.addIssue({ code: 'custom', message: `missing switch "${k}"` });
    }
  });

const rulesSchema = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    open: z.string().regex(HHMM),
    close: z.string().regex(HHMM),
    notice_minutes: z.number().int().min(0).max(10080),
    horizon_days: z.number().int().min(1).max(366),
    time_zone: z.string().min(1),
  })
  .strict()
  .refine((r) => r.open < r.close, 'the consultation day must open before it closes')
  .refine((r) => new Set(r.days).size === r.days.length, 'a day is listed twice');

const bookingSchema = z
  .object({
    on: z.boolean(),
    fees_shown: z.boolean(),
    online_payment: z.boolean(),
    verify_code: z.boolean(),
    for_someone_else: z.boolean(),
    birth_details: z.boolean(),
    /** how the booking system sends a visitor's confirmation (none: it is shown on screen and in the receipt only) */
    confirmation_channels: z.array(z.enum(['whatsapp', 'sms', 'email'])).max(3),
    rules: rulesSchema,
  })
  .strict();

const readingSchema = z
  .object({
    on: z.boolean(),
    fee_rupees: z.number().int().min(0).max(10_000_000),
    minutes: z.number().int().min(5).max(600),
    meetings: z.array(z.enum(MEETINGS)).refine((m) => new Set(m).size === m.length, 'a way to talk is listed twice'),
    /** how many ways to talk the booking system lists for it (the Book page names one only when it lists several) */
    kinds: z.number().int().min(0).max(3),
  })
  .strict()
  .refine((r) => !r.on || r.meetings.length > 0, { message: 'a reading that is on needs a way to talk', path: ['meetings'] });

/* The six readings are required and checked; any other service is dropped and logged once by parseSettings. */
const readingsSchema = z
  .object(Object.fromEntries(READING_SLUGS.map((k) => [k, readingSchema.optional()])) as Record<ReadingSlug, z.ZodOptional<typeof readingSchema>>)
  .superRefine((rec, ctx) => {
    for (const k of READING_SLUGS) {
      if (rec[k] === undefined) ctx.addIssue({ code: 'custom', message: `missing reading "${k}"` });
    }
  });

const detailsSchema = z
  .object({
    whatsapp: z.string().regex(/^\d{8,15}$/, 'digits only, with the country code'),
    phone: z.string().regex(/^\+\d{8,15}$/, 'a + and digits only'),
    phone_display: trimmed(1, 40),
    email: z.email(),
    city: trimmed(1, 80),
    office: z.object({ line1: trimmed(1, 120), line2: trimmed(1, 120), maps_query: trimmed(1, 200) }).strict(),
    wa_text: z
      .object({
        book: trimmed(1, 300),
        book_reading: trimmed(1, 300).refine((s) => s.includes('{reading}'), 'must contain {reading}'),
        contact: trimmed(1, 300),
      })
      .strict(),
  })
  .strict();

/** A language code for a review's text (en, hi, en-IN …). */
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The booking system's review: exactly these members (its site catalogue contract, section 2). `text` holds the
    document's languages; English is required (the website draws it), the others are checked the same way and kept. */
const reviewSchema = z
  .object({
    id: z.string().regex(ID_PATTERN),
    name: text(1, 80),
    place: text(1, 80).nullable(),
    text: z
      .object({ en: text(1, 600) })
      .catchall(text(1, 600))
      .superRefine((t, ctx) => {
        for (const k of Object.keys(t)) {
          if (!LANGUAGE.test(k)) ctx.addIssue({ code: 'custom', message: `"${k}" is not a language code`, path: [k] });
        }
      }),
    stars: z.number().int().min(1).max(5).nullable(),
    shown: z.boolean(),
  })
  .strict();

const settingsSchema = z
  .object({
    /** the public read's revision: 64 lowercase hex, changed by every change the read shows */
    revision: z.string().regex(/^[a-f0-9]{64}$/, 'a 64-character revision'),
    switches: switchesSchema,
    booking: bookingSchema,
    readings: readingsSchema,
    details: detailsSchema,
    reviews: z
      .array(reviewSchema)
      .max(60)
      .refine((list) => new Set(list.map((r) => r.id)).size === list.length, 'a review id is used twice'),
  })
  .strict()
  .refine((s) => s.switches.whatsapp || s.switches.call || s.switches.email, {
    message: 'WhatsApp, calls and email cannot all be off: visitors need one way to reach Vinay',
    path: ['switches'],
  });

type Parsed = z.infer<typeof settingsSchema>;
export type ReadingSettings = { on: boolean; fee_rupees: number; minutes: number; meetings: Meeting[]; kinds: number };
export type Review = Parsed['reviews'][number];
export type Details = Parsed['details'];
export interface SiteSettings extends Omit<Parsed, 'switches' | 'readings'> {
  switches: Record<SwitchKey, boolean>;
  readings: Record<ReadingSlug, ReadingSettings>;
}

export class SettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsError';
  }
}

/** Messages already logged by this server instance (each ignored extra is logged once, not on every request). */
const logged = new Set<string>();

/** The extras a checked document carries that the website ignores: unknown switch keys and unknown readings. */
export function ignoredExtras(input: { switches: object; readings: object }): string[] {
  const out: string[] = [];
  for (const k of Object.keys(input.switches)) {
    if (!(SWITCH_KEYS as readonly string[]).includes(k)) out.push(`the switch ${JSON.stringify(k)} is not in the website's catalogue`);
  }
  for (const k of Object.keys(input.readings)) {
    if (!(READING_SLUGS as readonly string[]).includes(k)) out.push(`the reading ${JSON.stringify(k)} is not one of the website's six`);
  }
  return out;
}

/** Checks a settings document; throws SettingsError naming every problem. Ignored extras are logged once each. */
export function parseSettings(input: unknown, log: (msg: string) => void = console.warn): SiteSettings {
  const result = settingsSchema.safeParse(input);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.') || '(document)'}: ${i.message}`);
    throw new SettingsError(`The website's settings failed their check: ${problems.join('; ')}`);
  }
  for (const extra of ignoredExtras(input as { switches: object; readings: object })) {
    const msg = `The website's settings: ${extra}; it is ignored.`;
    if (logged.has(msg)) continue;
    logged.add(msg);
    log(msg);
  }
  return result.data as SiteSettings;
}

/* ---------- the public read → the website's settings ---------- */

/** The website's own words that the booking system does not keep (src/data/site-content.json). */
export interface SiteContent {
  city: string;
  office: { line1: string; line2: string; maps_query: string };
  wa_text: { book: string; book_reading: string; contact: string };
}
export const SITE_CONTENT: SiteContent = { city: content.city, office: { line1: content.office.line1, line2: content.office.line2, maps_query: content.office.maps_query }, wa_text: content.wa_text };

/** The booking system's names for the ways to talk, and the website's. */
const KIND_TO_MEETING: Record<string, Meeting> = { phone: 'phone', google_meet: 'video', in_person: 'in-person' };
/** The kinds that need nothing outside the booking system once listed; a video call needs his Google connection, so it
    is shown only while the read says it can be booked. */
const ALWAYS_READY = new Set(['phone', 'in_person']);

type Json = Record<string, any>;
const isObject = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
function need(ok: unknown, what: string): asserts ok {
  if (!ok) throw new SettingsError(`The booking system's public read is not as expected: ${what}`);
}

/** "+919876543210" → "+91 98765 43210"; another country's number keeps its digits after the code as one group. */
export function phoneDisplay(e164: string): string {
  const india = /^\+91(\d{5})(\d{5})$/.exec(e164);
  if (india) return `+91 ${india[1]} ${india[2]}`;
  return e164;
}

/** The day numbers of the website (0 Sunday … 6 Saturday) from the booking system's weekdays (0 Monday … 6 Sunday). */
export function websiteDay(weekday: number): number {
  return (weekday + 1) % 7;
}

/** Maps the public read onto the website's settings document (checked afterwards by parseSettings). The read lists
    the website's one astrologer, Vinay; his services are the six readings. */
export function fromPublicRead(read: unknown, own: SiteContent = SITE_CONTENT): Json {
  need(isObject(read) && read.contract === 1, 'contract 1');
  need(isObject(read.site) && Array.isArray(read.providers), 'site and providers');
  need(read.providers.length === 1 && isObject(read.providers[0]), 'one astrologer');
  const site = read.site as Json;
  const vinay = read.providers[0] as Json;
  const catalogue = isObject(read.site_catalogue) ? (read.site_catalogue as Json) : {};
  need(Array.isArray(vinay.services) && Array.isArray(vinay.hours) && isObject(vinay.contact), "the astrologer's services, hours and contact lines");

  const switches: Json = {};
  for (const [key, entry] of Object.entries(catalogue)) {
    if (key === 'fees-shown') continue;
    switches[key] = isObject(entry) ? entry.on : entry;
  }

  const hours = vinay.hours as Json[];
  need(hours.every((h) => isObject(h) && Number.isInteger(h.weekday) && typeof h.start === 'string' && typeof h.end === 'string'), 'the hours');
  const days = [...new Set(hours.map((h) => websiteDay(h.weekday)))].sort((a, b) => a - b);
  const starts = hours.map((h) => h.start).sort();
  const ends = hours.map((h) => h.end).sort();
  const timing = isObject(vinay.timing) ? (vinay.timing as Json) : {};

  const readings: Json = {};
  for (const s of vinay.services as Json[]) {
    need(isObject(s) && typeof s.id === 'string' && isObject(s.pricing), 'a service');
    const paise = s.pricing.amount_paise;
    need(Number.isInteger(paise) && paise % 100 === 0, `the fee of "${s.id}" in whole rupees`);
    const listed: Json[] = Array.isArray(s.meetings) ? s.meetings : [{ kind: site.meeting, bookable: s.promise !== null }];
    const meetings = listed
      .filter((m) => isObject(m) && KIND_TO_MEETING[m.kind] && (ALWAYS_READY.has(m.kind) || m.bookable === true))
      .map((m) => KIND_TO_MEETING[m.kind]);
    readings[s.id] = { on: meetings.length > 0, fee_rupees: paise / 100, minutes: s.duration_minutes, meetings, kinds: listed.length };
  }
  for (const slug of READING_SLUGS) {
    // A reading the booking system no longer lists (switched off there) is off here: its page and its rows go.
    readings[slug] ??= { on: false, fee_rupees: 0, minutes: 30, meetings: [], kinds: 0 };
  }

  const contact = vinay.contact as Json;
  const phone: unknown = contact.phone ?? contact.whatsapp;
  const whatsapp: unknown = contact.whatsapp ?? contact.phone;
  need(typeof phone === 'string' && typeof whatsapp === 'string', 'a phone number among the contact lines');

  const feesShown = isObject(catalogue['fees-shown']) ? catalogue['fees-shown'].on : undefined;
  need(typeof feesShown === 'boolean', 'the switch "fees-shown"');

  return {
    revision: read.revision,
    switches,
    booking: {
      on: site.booking === true && vinay.booking === true,
      fees_shown: feesShown,
      online_payment: site.online_payment,
      verify_code: site.phone_code,
      for_someone_else: site.booking_for_someone_else,
      birth_details: site.birth_details,
      confirmation_channels: isObject(site.message_channels) && Array.isArray(site.message_channels.booking_confirmation)
        ? site.message_channels.booking_confirmation
        : [],
      rules: {
        days,
        open: starts[0],
        close: ends[ends.length - 1],
        notice_minutes: timing.notice_minutes ?? site.notice_minutes,
        horizon_days: timing.horizon_days ?? site.horizon_days,
        time_zone: site.timezone,
      },
    },
    readings,
    details: {
      whatsapp: whatsapp.replace(/^\+/, ''),
      phone,
      phone_display: phoneDisplay(phone),
      email: contact.email,
      city: own.city,
      office: { ...own.office },
      wa_text: { ...own.wa_text },
    },
    reviews: Array.isArray(read.reviews) ? read.reviews.map((r: Json) => ({ ...r, shown: true })) : read.reviews,
  };
}

/** The address that takes the booking notices is not a contact address: while the two are the same, the pages are drawn
    with Email off, and WhatsApp and the phone number carry every contact line. With WhatsApp and calls both off the
    address stays, because visitors need one way to reach him. */
export function hideTeamAddress(settings: SiteSettings, teamEmail: string | undefined): SiteSettings {
  const team = teamEmail?.trim().toLowerCase();
  if (!team || settings.details.email.toLowerCase() !== team) return settings;
  if (!settings.switches.whatsapp && !settings.switches.call) return settings;
  return { ...settings, switches: { ...settings.switches, email: false } };
}

/** The same settings with booking closed: what the pages draw from the last good copy while a read fails. */
export function bookingClosed(settings: SiteSettings): SiteSettings {
  return { ...settings, booking: { ...settings.booking, on: false } };
}

/* ---------- reading, with a time-out, a short copy and the last good copy ---------- */

/** How long one good read is reused by this server instance. */
export const COPY_MS = 10_000;
/** The read's time-out: long enough for a resting free database to wake. */
export const TIMEOUT_MS = 4_000;

export interface ReadDeps {
  fetch: typeof fetch;
  env: Record<string, string | undefined>;
  now: () => number;
  log: (msg: unknown) => void;
}

interface Copy {
  settings: SiteSettings;
  at: number;
  /** the last read failed: the copy is drawn with booking closed until a read succeeds again */
  closed: boolean;
}
let good: Copy | null = null;

/** Drops this instance's copy (the page-clearing link, and the tests). */
export function forgetCopy(): void {
  good = null;
}

/** One read of the booking system's public read, checked. */
export async function fetchSettings(deps: ReadDeps): Promise<SiteSettings> {
  const origin = deps.env.PUBLIC_READ_ORIGIN;
  const key = deps.env.BOOKING_PUBLIC_READ_KEY;
  if (!origin || !key) throw new SettingsError('PUBLIC_READ_ORIGIN and BOOKING_PUBLIC_READ_KEY are needed to read the settings');
  const res = await deps.fetch(new URL('/api/public-read', origin), {
    headers: { 'X-Site-Read': key, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status !== 200) throw new SettingsError(`The public read answered ${res.status}`);
  return hideTeamAddress(parseSettings(fromPublicRead(await res.json())), deps.env.BOOKING_TEAM_EMAIL);
}

const DEFAULT_DEPS: ReadDeps = { fetch: (...a) => fetch(...a), env: process.env, now: Date.now, log: console.error };

/** The settings for this request: the short copy, else a fresh read, else the last good copy with booking closed. */
export async function readSettings(deps: ReadDeps = DEFAULT_DEPS): Promise<SiteSettings> {
  const now = deps.now();
  if (good && now - good.at < COPY_MS) return good.closed ? bookingClosed(good.settings) : good.settings;
  try {
    const settings = await fetchSettings(deps);
    good = { settings, at: now, closed: false };
    return settings;
  } catch (err) {
    if (!good) throw err;
    deps.log(err);
    // The next read is tried after another short while, so pages are not held up by a read that keeps failing.
    good = { settings: good.settings, at: now, closed: true };
    return bookingClosed(good.settings);
  }
}
