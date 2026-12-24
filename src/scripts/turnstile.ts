/* turnstile.ts — Cloudflare's human check, shared by Book (src/scripts/book-client.ts) and My booking
   (src/scripts/my-booking.ts). Cloudflare's script is loaded only when a token is first needed, never with the page, so
   My booking has read its private link and taken it off the address before any script of another company runs. */

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** How long the visitor may take over a question Cloudflare asks. */
const PATIENCE_MS = 120_000;

let api: Promise<TurnstileApi> | null = null;
function load(): Promise<TurnstileApi> {
  api ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const failed = () => { api = null; reject(new Error('turnstile')); };
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : failed());
    s.onerror = failed;
    document.head.appendChild(s);
  });
  return api;
}

/** One token for one action: a widget drawn in `where` (seen only when Cloudflare asks the visitor something) and
    removed once it has answered. Rejects when the check cannot be made. */
export async function turnstileToken(siteKey: string, where: HTMLElement, action: string): Promise<string> {
  const ts = await load();
  return new Promise<string>((resolve, reject) => {
    where.hidden = false;
    let id = '';
    let timer = 0;
    const done = (fn: () => void) => {
      window.clearTimeout(timer);
      try { ts.remove(id); } catch { /* already gone */ }
      where.hidden = true;
      fn();
    };
    const failed = () => done(() => reject(new Error('turnstile')));
    timer = window.setTimeout(failed, PATIENCE_MS);
    id = ts.render(where, {
      sitekey: siteKey,
      action,
      appearance: 'interaction-only',
      theme: 'light',
      language: 'en',
      callback: (token: string) => done(() => resolve(token)),
      'error-callback': failed,
      'expired-callback': failed,
    });
  });
}
