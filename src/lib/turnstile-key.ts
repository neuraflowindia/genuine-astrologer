/* turnstile-key.ts — the site key of Cloudflare's human check on this website (the widget "Genuine Astrologer bookings",
   managed, for genuine-astrologer.vercel.app), drawn into Book and My booking for src/scripts/turnstile.ts. It is public
   by design: every visitor's browser is given it. PUBLIC_TURNSTILE_SITE_KEY replaces it (the local checks use their own). */
const SITE_KEY = '0x4AAAAAAG0vpe2O2e2xyuA5';

export const turnstileSiteKey = (env: Record<string, string | undefined> = process.env): string => env.PUBLIC_TURNSTILE_SITE_KEY || SITE_KEY;
