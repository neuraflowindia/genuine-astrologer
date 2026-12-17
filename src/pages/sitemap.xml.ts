/* /sitemap.xml — only the pages that are drawn today (switched-off pages left out). Linked nowhere until the site
   opens to search engines (chunk 06); robots.txt still says Disallow: /. */
import type { APIRoute } from 'astro';
import { sitemapPaths, sitemapXml } from '../lib/nav.ts';
import { getSiteState } from '../lib/site-state.ts';

export const GET: APIRoute = async (context) => {
  const site = await getSiteState(context);
  return new Response(sitemapXml(site.origin, sitemapPaths(site.on)), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
