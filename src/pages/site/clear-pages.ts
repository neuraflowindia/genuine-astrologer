/* POST /site/clear-pages — the booking system's page-clearing link (src/lib/clear-pages.ts). Outside /api/ and every
   booking address; drawn on demand. Vercel's CDN drops the pages tagged `abs-public`. */
import type { APIRoute } from 'astro';
import { dangerouslyDeleteByTag } from '@vercel/functions';
import { clearPages } from '../../lib/clear-pages.ts';

export const prerender = false;

export const ALL: APIRoute = ({ request }) => clearPages(request, process.env, (tags) => dangerouslyDeleteByTag(tags));
