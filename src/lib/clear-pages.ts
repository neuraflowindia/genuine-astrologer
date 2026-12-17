/* clear-pages.ts — the website's half of the booking system's page-clearing link (POST /site/clear-pages; the route
   is src/pages/site/clear-pages.ts). The booking package's own handler (appointment-system/hosting/site-purge.mjs)
   checks the signed call: the signature over the website's origin, a 60-second window, the size and the exact body.
   Then this server instance forgets its short copy of the settings and the host drops every page cached under the
   tag `abs-public`, so the next visitor's page is drawn from the changed settings. */
import { handleSitePurge } from '../../appointment-system/hosting/site-purge.mjs';
import { forgetCopy } from './settings-source.ts';

export type Purge = (tags: string[]) => Promise<unknown>;

export function clearPages(request: Request, env: Record<string, string | undefined>, purge: Purge): Promise<Response> {
  return handleSitePurge(request, {
    origin: env.PUBLIC_READ_ORIGIN ?? '',
    key: env.BOOKING_SITE_PURGE_KEY ?? '',
    purge: async (tags: string[]) => {
      forgetCopy();
      await purge(tags);
    },
  });
}
