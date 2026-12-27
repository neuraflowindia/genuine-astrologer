/* site-join.ts — the pure part of site-state.ts: joins the checked settings (settings-source.ts) with the prose
   collections and hands components everything they draw. Free of Astro, so the tests pass the collections in
   (tests/site-join.test.ts); site-state.ts reads the collections and calls `joinSite`.

     site.on('reviews')                 a switch or derived key (switches.ts); an unknown key throws
     site.board                         every key at once (for the public block and the dev note)
     site.details                       phone, phoneDisplay, email, office, timings, and the links
     site.readings / site.readingsOn    the six readings (or those switched on), prose + fee, length and ways applied
     site.reading('muhurat')            one reading (throws on an unknown slug)
     site.reviews                       the shown reviews, in the settings' order; site.reviewsFor('home' | 'page');
                                        site.reading(slug).reviews (a reading's own)
     site.questions('home')             the questions drawn at a place, answer variants applied, hidden ones gone
     site.questionGroups                Questions' four groups, each with its drawn questions
     site.book({...}), site.fallback()  Book buttons and the "Email Vinay" fallback (switches.ts)
     site.phrase('how.send') and the wording helpers of switches.ts
     site.publicJson                    the public block for <script type="application/json" id="site-public">
     site.origin                        the site's address (SITE_URL), for canonical, og:image and JSON-LD

   Reviews are tolerant (the settings change in the room, src/data/review-places.json lives in the repo): a listed review
   that is missing or hidden is left out, a reading with none left draws no review section, and a shown review listed
   for no reading is credited without one. Nothing here throws on a settings value that
   passed its check; the checks that remain are about the repo's own prose (its questions and groups). */

import type { CollectionEntry } from 'astro:content';
import groups from '../data/question-groups.json' with { type: 'json' };
import places from '../data/review-places.json' with { type: 'json' };
import questionFile from '../content/questions.json' with { type: 'json' };
import { READING_SLUGS, type Meeting, type ReadingSlug } from '../data/site-catalogue.ts';
import {
  bookAheadLines,
  byMeetings,
  feeText,
  initials,
  joinWords,
  keepTogether,
  meetingItems,
  meetingsLine,
  minutesShort,
  minutesText,
  NBSP,
  roundTheClock,
  timingsLine,
} from './format.ts';
import { contactChoice } from '../../appointment-system/browser/booking/format-3-contact.mjs';
import { cancelRuleWords, type CancelRuleWords } from './cancellation.ts';
import { fillFacts } from './facts.ts';
import { nicheBase } from './niches.ts';
import type { MessageChannel } from './booking-messages.ts';
import { phoneDisplay as plainNumber, type Review, type SiteSettings } from './settings-source.ts';
import {
  answerFor,
  bookAction,
  deriveBoard,
  fallbackAction,
  inPersonPhrase,
  legalPhoneLabel,
  legalPhoneShown,
  lengthsPhrase,
  mailHref,
  makeOn,
  phrase,
  reachPhrase,
  reachWords,
  remotePhrase,
  telHref,
  timingsMeta,
  waHref,
  waysOn,
  type Action,
  type Board,
  type OnKey,
  type PhraseKey,
} from './switches.ts';

export type ReadingProse = CollectionEntry<'readings'>['data'];
export type QuestionData = CollectionEntry<'questions'>['data'];

export interface ReviewView {
  id: string;
  /** the name with no-break spaces ("Sunita M.") */
  name: string;
  place: string | null;
  quote: string;
  /** the quote's language when it is not the page's: "hi" for words written in Hindi letters */
  lang: 'hi' | undefined;
  initials: string;
  /** the reading it is about; null when it is listed for none */
  readingSlug: ReadingSlug | null;
  readingName: string | null;
  planetCss: string | null;
  /** "— Sunita M., Jaipur · Marriage matching" ("— Sunita M., Jaipur" when it is listed for no reading) */
  credit: string;
  /** drawn with the small word "Sample" beside its credit (src/data/review-places.json → samples: id and name) */
  sample: boolean;
}

/** A review drawn on the page of its reading: always credited to that reading. */
export interface ReadingReviewView extends ReviewView {
  readingSlug: ReadingSlug;
  readingName: string;
  planetCss: string;
}

export interface QuestionView {
  id: string;
  anchor: string;
  group: QuestionData['group'];
  groupName: string;
  question: string;
  /** the answer to draw (HTML), variant applied */
  answer: string;
}

export interface ReadingView extends Omit<ReadingProse, 'id' | 'send'> {
  /** "Have ready", switch wording applied */
  send: { icon: string; label: string }[];
  slug: ReadingSlug;
  path: string;
  bookHref: string;
  on: boolean;
  /** the fee in rupees; the lowest one while its ways to talk cost different amounts */
  feeRupees: number;
  /** null: one fee for every way to talk; otherwise each offered way's own, in rupees */
  fees: Partial<Record<Meeting, number>> | null;
  minutes: number;
  /** "₹1,500"; "from ₹1,500" while its ways cost different amounts */
  fee: string;
  /** "45 minutes", "45 min" */
  length: string;
  lengthShort: string;
  /** "₹1,500 · 45 min" */
  feeLengthShort: string;
  meetings: Meeting[];
  /** the booking system's mark of the facts shown here (Book sends it with the booking); null while it cannot be booked */
  promise: string | null;
  /** how many ways to talk the booking system lists for it (Book names the chosen one only when it lists several) */
  kinds: number;
  meetingItems: { key: Meeting; label: string }[];
  /** "Text chat, audio call or video call" */
  meetingsLine: string;
  inPerson: boolean;
  /** the first screen's picture preload (raw <link>) */
  preloads: string;
  /** its shown reviews, in the order of src/data/review-places.json; none while reviews are off */
  reviews: ReadingReviewView[];
  questions: QuestionView[];
}

export interface QuestionGroupView {
  id: QuestionData['group'];
  name: string;
  anchor: string;
  questions: QuestionView[];
}

export interface SiteState {
  revision: string;
  origin: string;
  on: (key: OnKey) => boolean;
  board: Board;
  details: {
    whatsapp: string;
    phone: string;
    /** the number for calls, with no-break spaces (the WhatsApp number while calls are off) */
    phoneDisplay: string;
    whatsappDisplay: string;
    email: string;
    office: { line1: string; line2: string; mapsQuery: string };
    /** "Monday to Saturday, 10 am to 7 pm", "24 hours, every day" */
    timings: string;
    /** ", Indian time" after the timings; "" while he is open day and night */
    timingsZone: string;
    /** One short line for each notice: "By day, 6 am to 10 pm: book at least 90 minutes ahead." */
    bookAhead: string[];
    waHref: (opts?: { reading?: string; contact?: boolean }) => string;
    telHref: string;
    mailHref: string;
  };
  /** the ways to talk that are on: "by text chat, audio call or video call", "by audio call" */
  ways: string;
  /** the same with what each is on: "by text chat on WhatsApp, audio call or video call on Google Meet" */
  waysFull: string;
  /** the ways to talk that at least one reading offers now, in order */
  meetings: Meeting[];
  /** how a customer's number is used at the booked time: `call` for an audio call ("by phone or on WhatsApp"), `any` for
      every way that is on */
  reachedBy: { call: string; any: string };
  /** how to reach Vinay about a booking: "message Vinay on WhatsApp", with its link (HTML), and in plain words with the
      number */
  reach: string;
  reachWords: string;
  /** what a customer who cancels gets back, in words; null while the booking system names no rule for it */
  cancelRule: CancelRuleWords | null;
  /** the channels that carry the booking confirmation; empty while nothing is sent */
  confirmationBy: readonly MessageChannel[];
  readings: ReadingView[];
  readingsOn: ReadingView[];
  reading: (slug: string) => ReadingView;
  reviews: ReviewView[];
  reviewsFor: (place: 'home' | 'page') => ReviewView[];
  questions: (place: string) => QuestionView[];
  questionGroups: QuestionGroupView[];
  book: (opts: { label: string; reading?: string; slug?: ReadingSlug }) => Action | null;
  fallback: () => Action | null;
  phrase: (key: PhraseKey) => string;
  legalPhoneLabel: (kind: 'contact' | 'grievance') => string | null;
  legalPhoneShown: () => boolean;
  timingsMeta: () => string;
  publicJson: string;
  dev: { enabled: boolean; off: string[]; unknown: string[] };
}

export interface JoinInput {
  settings: SiteSettings;
  /** the readings collection's entries (their data) */
  readings: readonly ReadingProse[];
  /** the questions collection's entries (their data), in any order */
  questions: readonly QuestionData[];
  /** the site's address, no slash at the end */
  origin: string;
  dev: { enabled: boolean; off: string[]; unknown: string[] };
}

export const DEFAULT_ORIGIN = 'https://genuine-astrologer.vercel.app';

/** The site's address from Astro's `site` (astro.config.mjs), without a slash at the end. */
export function originOf(site: URL | undefined): string {
  return (site?.toString() ?? DEFAULT_ORIGIN).replace(/\/+$/, '');
}

const placesOf = (slug: ReadingSlug): string[] => places.readings[slug];
const samples: Record<string, string | undefined> = places.samples;

/** Said after his hours and how late a reading can be booked. */
const AVAILABLE = 'Every time is subject to availability.';
const HIS_CHANGES = 'Vinay Verma may reschedule or cancel. If he cancels, you get a full refund.';

/** One shown review, credited to its reading when it is listed for one. */
function reviewView(r: Review, rd: ReadingProse): ReadingReviewView;
function reviewView(r: Review, rd: ReadingProse | undefined): ReviewView;
function reviewView(r: Review, rd: ReadingProse | undefined): ReviewView {
  const name = keepTogether(r.name);
  const who = `— ${name}${r.place ? `, ${r.place}` : ''}`;
  return {
    id: r.id,
    name,
    place: r.place,
    quote: r.text.en,
    lang: /[\u0900-\u097f]/.test(r.text.en) ? 'hi' : undefined,
    initials: initials(r.name),
    readingSlug: rd ? rd.id : null,
    readingName: rd ? rd.name : null,
    planetCss: rd ? rd.planet.css : null,
    credit: rd ? `${who}${NBSP}· ${rd.name}` : who,
    sample: samples[r.id] === r.name,
  };
}

export function joinSite(input: JoinInput): SiteState {
  const { settings, origin } = input;
  const board = deriveBoard(settings);
  const on = makeOn(board);
  /* The number for calls and the number for WhatsApp can differ. "The number" (d.phone) is the one for calls; while
     calls are off it is the WhatsApp number. A line that offers both ways on one number names calls only when they differ. */
  const given = settings.details;
  const d = board.whatsapp && !board.call ? { ...given, phone: `+${given.whatsapp}`, phone_display: plainNumber(`+${given.whatsapp}`) } : given;
  const oneNumber: Board = d.phone === `+${d.whatsapp}` ? board : { ...board, whatsapp: false };
  const timings = timingsLine(settings.booking.rules);
  const timingsZone = roundTheClock(settings.booking.rules) ? '' : ', Indian time';
  const bookAhead = bookAheadLines(settings.booking.rules);
  const whenLines = [`${timings}${timingsZone}.`, ...[...bookAhead, AVAILABLE, HIS_CHANGES].map((line) => `<span class="ln">${line}</span>`)].join(' ');

  const prose = new Map(input.readings.map((p) => [p.id as string, p]));
  for (const slug of READING_SLUGS) if (!prose.has(slug)) throw new Error(`No prose for the reading "${slug}"`);

  /* reviews: the shown ones, each credited to the first reading (in the website's order) it is listed for */
  const shown = settings.reviews.filter((r) => r.shown);
  const shownById = new Map(shown.map((r) => [r.id, r]));
  const firstReadingOf = new Map<string, ReadingProse>();
  for (const slug of READING_SLUGS) {
    const p = prose.get(slug) as ReadingProse;
    for (const id of placesOf(slug)) if (!firstReadingOf.has(id)) firstReadingOf.set(id, p);
  }
  const reviews: ReviewView[] = shown.map((r) => reviewView(r, firstReadingOf.get(r.id)));
  const reviewById = new Map(reviews.map((r) => [r.id, r]));

  /* questions: answer variants applied, hidden ones gone */
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const allQuestions = new Map<string, { data: QuestionData; view: QuestionView | null }>();
  /* The collection does not promise an order: questions are drawn in the order of
     src/content/questions.json. */
  const questionRank = new Map(questionFile.map((q, i) => [q.id, i]));
  const inFileOrder = [...input.questions].sort((x, y) => (questionRank.get(x.id) ?? 0) - (questionRank.get(y.id) ?? 0));
  for (const q of inFileOrder) {
    /* `{reach}`: how to reach Vinay; `{remote}`: how to talk without a visit. Both name only what is on (switches.ts).
       `{in_person_readings}`, `{lengths}`: which readings can be in person, and how long the readings are.
       `{timings}`, `{timings_zone}`: his hours; `{when_lines}`: the same with how late a reading can be booked, a line for
       each part of the day (format.ts).
       `{languages_or}`, `{languages_and}`: his facts (facts.ts) */
    const lengths = lengthsPhrase(settings.readings);
    const written = q.answer.includes('{lengths}') && lengths === null ? null : answerFor(q, board);
    const answer = fillFacts(written)?.replaceAll('{reach}', reachPhrase(board, d)).replaceAll('{remote}', remotePhrase(board))
      .replaceAll('{in_person_readings}', inPersonPhrase(settings.readings)).replaceAll('{lengths}', lengths ?? '')
      .replaceAll('{timings}', timings).replaceAll('{timings_zone}', timingsZone).replaceAll('{when_lines}', whenLines).trim() ?? null;
    const name = groupName.get(q.group);
    if (!name) throw new Error(`Unknown question group "${q.group}"`);
    allQuestions.set(q.id, {
      data: q,
      view: answer === null ? null : { id: q.id, anchor: q.id, group: q.group, groupName: name, question: q.question, answer },
    });
  }
  const questions = (place: string): QuestionView[] =>
    [...allQuestions.values()].filter((q) => q.view && q.data.shown_on.includes(place)).map((q) => q.view as QuestionView);

  /* readings: prose + settings */
  const readings: ReadingView[] = READING_SLUGS.map((slug) => {
    const p = prose.get(slug) as ReadingProse;
    const s = settings.readings[slug];
    const { id: _id, ...rest } = p;
    const qs = p.question_ids.map((qid) => {
      const q = allQuestions.get(qid);
      if (!q) throw new Error(`The reading "${slug}" names an unknown question "${qid}"`);
      return q.view;
    });
    /* "Have ready": a line may have its own switch wording (Children and family's "A parent or guardian books for
       a child" → "Readings are booked by the person they are for"); a line whose variant is null goes. */
    const send = p.send
      .map((item) => ({ icon: item.icon, label: answerFor({ answer: item.label, variants: item.variants }, board) }))
      .filter((item): item is { icon: string; label: string } => item.label !== null);
    const fee = feeText(s.fee_rupees, s.fees !== null);
    const own = placesOf(slug).map((id) => shownById.get(id)).filter((x): x is Review => !!x);
    return {
      ...rest,
      description: fillFacts(p.description),
      languages: fillFacts(p.languages),
      send,
      slug,
      path: `/readings/${slug}/`,
      bookHref: `/book/?reading=${slug}`,
      on: s.on,
      feeRupees: s.fee_rupees,
      fees: s.fees,
      minutes: s.minutes,
      fee,
      length: minutesText(s.minutes),
      lengthShort: minutesShort(s.minutes),
      feeLengthShort: `${fee}${NBSP}· ${minutesShort(s.minutes)}`,
      meetings: s.meetings,
      promise: s.promise,
      kinds: s.kinds,
      meetingItems: meetingItems(s.meetings),
      meetingsLine: meetingsLine(s.meetings),
      inPerson: s.meetings.includes('in-person'),
      preloads: `<link rel="preload" as="image" type="image/avif" imagesrcset="${nicheBase(slug)}-320w.avif 320w, ${nicheBase(slug)}-633w.avif 633w" imagesizes="(min-width: 1680px) and (min-height: 860px) 500px, (min-width: 1200px) 26vw, (min-width: 900px) 22vw, 50vw" fetchpriority="high">`,
      reviews: on('reviews') ? own.map((x) => reviewView(x, p)) : [],
      questions: on('questions') ? qs.filter((q): q is QuestionView => q !== null) : [],
    };
  });
  const bySlug = new Map(readings.map((r) => [r.slug as string, r]));

  const questionGroups: QuestionGroupView[] = groups.map((g) => {
    const list = questions('questions').filter((q) => q.group === g.id);
    return { id: g.id as QuestionData['group'], name: g.name, anchor: g.anchor, questions: list };
  });

  const phoneDisplay = keepTogether(d.phone_display);
  const whatsappDisplay = keepTogether(plainNumber(`+${d.whatsapp}`));
  const office = { line1: d.office.line1, line2: d.office.line2, mapsQuery: d.office.maps_query };
  const booking = settings.booking;
  const r = booking.rules;

  const meetings = waysOn(board);
  /* The package says which channels a way can use for the system's own rule; without a rule a call is an ordinary one. */
  const reached = (ways: readonly Meeting[]): string => {
    const channels = ways.flatMap((way) => {
      const list: readonly string[] = contactChoice(booking.contact_rule, way).channels;
      return way === 'phone' && !list.length ? ['phone'] : list;
    });
    return joinWords([channels.includes('phone') && 'by phone', channels.includes('whatsapp') && 'on WhatsApp'].filter((x) => x !== false), 'or');
  };

  /* The public block: today's window.SITE shape, public values only (public/js/site-public.js turns it back into
     window.SITE and window.SITE_FEATURES for the page scripts). */
  const features = {
    readings: Object.fromEntries(READING_SLUGS.map((slug) => [slug, board[`reading:${slug}`]])),
    formats: { chat: board['format:chat'], phone: board['format:phone'], video: board['format:video'], 'in-person': board['format:in-person'] },
    fees: board.fees,
    whatsapp: board.whatsapp,
    booking: board.booking,
    howItWorks: board['how-it-works'],
    about: board.about,
    chart: board.chart,
    reviews: board.reviews,
    questions: board.questions,
    actionBar: board['action-bar'],
    moon: board.moon,
    contactForm: board['contact-form'],
    verifyCode: board['verify-code'],
    bookingForSomeoneElse: board['for-someone-else'],
    birthDetails: board['birth-details'],
    onlinePayment: board['online-payment'],
    call: board.call,
    email: board.email,
  };
  /* A way to reach Vinay that is switched off is not public, so it is left out of the block: the WhatsApp number
     while WhatsApp is off, the phone number while calls are off, the number as written while both are off, the email address while email is off. The page scripts treat a missing value as empty. */
  const publicSite = {
    ...(board.whatsapp ? { whatsapp: d.whatsapp } : {}),
    ...(board.call ? { phone: d.phone } : {}),
    ...(board.whatsapp || board.call ? { phoneDisplay } : {}),
    ...(board.email ? { email: d.email } : {}),
    timings,
    ...(board['format:in-person'] ? { office } : {}),
    booking: {
      days: r.days,
      open: r.open,
      close: r.close,
      noticeMinutes: r.notice_minutes,
      horizonDays: r.horizon_days,
      timezone: r.time_zone,
      /* the booking system's own members, for the parts of its browser package Book uses; null or false while it sends none */
      timing: booking.timing,
      contactRule: booking.contact_rule,
      emailRequired: booking.email_required,
      cancellation: booking.cancellation,
      selfCancel: booking.self_cancel,
    },
    confirmationBy: booking.confirmation_channels,
    waText: d.wa_text.book,
    waTextReading: d.wa_text.book_reading,
    waTextContact: d.wa_text.contact,
    features,
  };

  return {
    revision: settings.revision,
    origin,
    on,
    board,
    details: {
      whatsapp: d.whatsapp,
      phone: d.phone,
      phoneDisplay,
      whatsappDisplay,
      email: d.email,
      office,
      timings,
      timingsZone,
      bookAhead,
      waHref: (opts) => waHref(d, opts),
      telHref: telHref(d),
      mailHref: mailHref(d),
    },
    ways: byMeetings(meetings),
    waysFull: byMeetings(meetings, 'full'),
    meetings,
    reachedBy: { call: reached(['phone']), any: reached(meetings) },
    reach: reachPhrase(board, d),
    reachWords: reachWords(board, d, whatsappDisplay),
    cancelRule: cancelRuleWords(booking.cancellation),
    confirmationBy: booking.confirmation_channels,
    readings,
    readingsOn: readings.filter((x) => x.on),
    reading: (slug) => {
      const v = bySlug.get(slug);
      if (!v) throw new Error(`Unknown reading "${slug}"`);
      return v;
    },
    reviews,
    reviewsFor: (place) => {
      if (!on('reviews')) return [];
      const listed = places[place].map((id) => reviewById.get(id)).filter((x): x is ReviewView => !!x);
      return place === 'home' ? listed : [...listed, ...reviews.filter((r) => !listed.includes(r))];
    },
    questions: (place) => (on('questions') ? questions(place) : []),
    questionGroups,
    book: (opts) => bookAction(board, d, opts),
    fallback: () => fallbackAction(board, d),
    phrase: (key) => phrase(board, key),
    legalPhoneLabel: (kind) => legalPhoneLabel(oneNumber, kind),
    legalPhoneShown: () => legalPhoneShown(board),
    timingsMeta: () => timingsMeta(board, timings, d.email),
    publicJson: JSON.stringify(publicSite).replace(/</g, '\\u003c'),
    dev: input.dev,
  };
}
