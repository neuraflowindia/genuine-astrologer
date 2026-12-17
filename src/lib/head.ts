/* head.ts — the styles and scripts every page links, in today's order (site.json → site.css / site.js;
   Home's own order from parts/00-head.html). js/site-public.js takes the place of js/settings.js + js/switches.js. */

export const SHARED_CSS = ['/css/tokens.css', '/css/base.css', '/css/home-frame.css', '/css/finish.css'];
export const SHARED_JS = ['/js/site-public.js', '/js/icons.js', '/js/scene.js', '/js/site.js', '/js/home-frame.js', '/js/finish.js'];

export const HOME_CSS = [
  '/css/tokens.css',
  '/css/base.css',
  '/css/home-top.css',
  '/css/home-middle.css',
  '/css/home-lower.css',
  '/css/home-frame.css',
  '/css/finish.css',
];
export const HOME_JS = [
  '/js/site-public.js',
  '/js/icons.js',
  '/js/scene.js',
  '/js/site.js',
  '/js/kundli.js',
  '/js/night-window.js',
  '/js/diya.js',
  '/js/art.js',
  '/js/home-top.js',
  '/js/home-middle.js',
  '/js/home-lower.js',
  '/js/home-frame.js',
  '/js/finish.js',
];

export const SITE_NAME = 'Genuine Astrologer';
export const THEME_COLOUR = '#F6F3EE';
export const DEFAULT_OG_IMAGE = '/img/share-1200x630.jpg';
export const DEFAULT_ROBOTS = 'noindex, nofollow';
