/* site-state.ts — one call per page: `const site = await getSiteState(Astro);` (chunk 04 plan §4).
   The middleware has already read and checked the settings (settings-source.ts) and, under `astro dev` only, applied
   ?off=a,b. This reads the prose collections and hands both to `joinSite` (site-join.ts, the pure part, where the
   list of what `site` offers is written). The types are re-exported here for the components. */

import { getCollection } from 'astro:content';
import { joinSite, originOf, type SiteState } from './site-join.ts';

export type {
  QuestionGroupView,
  QuestionView,
  ReadingReviewView,
  ReadingView,
  ReviewView,
  SiteState,
} from './site-join.ts';

export interface AstroLike {
  locals: App.Locals;
  site?: URL | undefined;
}

export async function getSiteState(Astro: AstroLike): Promise<SiteState> {
  const settings = Astro.locals.settings;
  if (!settings) throw new Error('The settings were not read: src/middleware.ts must run before every page.');
  const [readings, questions] = await Promise.all([getCollection('readings'), getCollection('questions')]);
  return joinSite({
    settings,
    readings: readings.map((e) => e.data),
    questions: questions.map((e) => e.data),
    origin: originOf(Astro.site),
    dev: { enabled: Astro.locals.dev === true, off: Astro.locals.devOff ?? [], unknown: Astro.locals.devUnknown ?? [] },
  });
}
