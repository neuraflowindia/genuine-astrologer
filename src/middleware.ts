/* middleware.ts — runs before every page: the one address and the methods, query forwarding, the settings read
   (503 if they fail their check and no good copy exists), the dev-only ?off= preview and the page headers. The steps
   are in src/lib/request.ts (tested without Astro). Under astro dev with no read key set, the settings come from the
   recorded public read in tests/fixtures/ (dev only; a production build never reads it). */

import { defineMiddleware } from 'astro:middleware';
import { handleRequest } from './lib/request.ts';
import { fromPublicRead, parseSettings, readSettings } from './lib/settings-source.ts';

const devRead = async () => parseSettings(fromPublicRead((await import('../tests/fixtures/public-read.json')).default));

/** The website's own host name on Vercel's production; elsewhere null (previews and local runs keep their address). */
function canonicalHost(): string | null {
  if (process.env.VERCEL_ENV !== 'production' || !process.env.PUBLIC_READ_ORIGIN) return null;
  return new URL(process.env.PUBLIC_READ_ORIGIN).host;
}

export const onRequest = defineMiddleware((context, next) =>
  handleRequest(
    context.url,
    { dev: import.meta.env.DEV, method: context.request.method, host: context.request.headers.get('host'), canonicalHost: canonicalHost() },
    import.meta.env.DEV && !process.env.BOOKING_PUBLIC_READ_KEY ? devRead : () => readSettings(),
    async (prepared) => {
      if (prepared) {
        context.locals.settings = prepared.settings;
        context.locals.dev = import.meta.env.DEV;
        context.locals.devOff = prepared.devOff;
        context.locals.devUnknown = prepared.devUnknown;
      }
      return next();
    },
  ),
);
