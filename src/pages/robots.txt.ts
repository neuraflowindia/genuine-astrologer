/* /robots.txt — what search engines may read, and where the sitemap is (nav.ts). Made by the server, so that it names the
   website's own address, and so that an address the website has moved from forwards to the new one's. */
import type { APIRoute } from 'astro';
import { robotsTxt } from '../lib/nav.ts';
import { originOf } from '../lib/site-join.ts';

export const GET: APIRoute = ({ site }) =>
  new Response(robotsTxt(originOf(site)), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate', 'Vercel-CDN-Cache-Control': 'max-age=3600' },
  });
