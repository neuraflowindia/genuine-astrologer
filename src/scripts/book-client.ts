/* book-client.ts — the Book page's link to the booking system (bundled into the site's own scripts by Astro; the
   booking package's browser modules are never published as files of their own). It reads the page's booking block
   (#bk-booking: the installation id, its environment and Cloudflare's site key, all public) and hands
   public/js/page-book.js one object, window.GABooking:
     booking      createFormat3Booking: free times (whole window and one day), checkout, status, the kept credential
     phoneCode()  a new createPhoneCode, for the mobile code step (only while the booking system asks for the code)
     turnstile()  a promise of Cloudflare's token for one action, from a widget drawn in the given place
   then sends `gabooking:ready`. The browser keeps nothing the visitor typed: the checkout credential only. */
import { createFormat3Booking, createPhoneCode, Format3Error } from './booking-package.ts';

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
    GABooking?: unknown;
  }
}

/** Cloudflare's script, loaded once, only on Book, the first time a token is needed. */
let api: Promise<TurnstileApi> | null = null;
function loadTurnstile(): Promise<TurnstileApi> {
  api ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')));
    s.onerror = () => { api = null; reject(new Error('turnstile')); };
    document.head.appendChild(s);
  });
  return api;
}

/** One token: a widget drawn in `where` (shown only when Cloudflare asks the visitor something), removed once used. */
function turnstile(siteKey: string, where: HTMLElement, action: string): Promise<string> {
  return loadTurnstile().then(
    (ts) =>
      new Promise<string>((resolve, reject) => {
        where.hidden = false;
        let id = '';
        const done = (fn: () => void) => { try { ts.remove(id); } catch { /* already gone */ } where.hidden = true; fn(); };
        const timer = window.setTimeout(() => done(() => reject(new Error('turnstile'))), 120_000);
        id = ts.render(where, {
          sitekey: siteKey,
          action,
          appearance: 'interaction-only',
          theme: 'light',
          language: 'en',
          callback: (token: string) => { window.clearTimeout(timer); done(() => resolve(token)); },
          'error-callback': () => { window.clearTimeout(timer); done(() => reject(new Error('turnstile'))); },
          'expired-callback': () => { window.clearTimeout(timer); done(() => reject(new Error('turnstile'))); },
        });
      }),
  );
}

const block = document.getElementById('bk-booking');
if (block) {
  const cfg = JSON.parse(block.textContent || '{}') as { installation_id: string; environment: string; turnstile_site_key: string };
  let storage: Storage | { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  try {
    storage = window.localStorage;
  } catch {
    const m = new Map<string, string>();
    storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
  }
  window.GABooking = {
    booking: createFormat3Booking({ installation_id: cfg.installation_id, environment: cfg.environment, storage }),
    phoneCode: () => createPhoneCode({}),
    turnstile: (where: HTMLElement, action: string) => turnstile(cfg.turnstile_site_key, where, action),
    Format3Error,
  };
  document.dispatchEvent(new CustomEvent('gabooking:ready'));
}
