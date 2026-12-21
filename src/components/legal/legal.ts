/* legal.ts — the quiet pages' switch wording that the shared helpers do not cover (was js/page-legal.js §1, now drawn
   by the server; the script still runs and finds nothing left to change):
     legalFormats   data-legal-formats="by phone|by video|in person": the ways to talk, in that order, rewritten when
                    one is switched off ("a, b or c"); with all three on, the drafts' own wording stays
     legalRemote    data-legal-remote: "For phone and video readings, …", rewritten for one way or left out for none
     messageCarriers  the Privacy page's list of the services that carry messages
     officeLine     data-legal-office: "Lajpat Nagar II, New Delhi 110024" with a no-break space before the PIN */

import { NBSP } from '../../lib/format.ts';
import type { SiteState } from '../../lib/site-state.ts';

const WAYS = ['phone', 'video', 'in-person'] as const;

export function legalFormats(site: SiteState, spec: string, text: string): string {
  const on = WAYS.map((w) => site.on(`format:${w}`));
  if (on.every(Boolean)) return text;
  const kept = spec.split('|').filter((_, i) => on[i]);
  if (!kept.length) return text;
  return kept.length === 1 ? kept[0] : `${kept.slice(0, -1).join(', ')} or ${kept[kept.length - 1]}`;
}

/** null: the line is not drawn (neither phone nor video readings). */
export function legalRemote(site: SiteState): string | null {
  const p = site.on('format:phone');
  const v = site.on('format:video');
  if (!p && !v) return null;
  if (p && v) return 'For phone and video readings, choose a quiet place with a good network.';
  return `For ${p ? 'phone' : 'video'} readings, choose a quiet place with a good network.`;
}

/** "WhatsApp, text messages and email": the services that carry messages today, both ways. */
export function messageCarriers(site: SiteState): string {
  const list = [
    (site.on('whatsapp') || site.confirmationBy.includes('whatsapp')) && 'WhatsApp',
    (site.on('code-step') || site.confirmationBy.includes('sms')) && 'text messages',
    'email',
  ].filter((x): x is string => Boolean(x));
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0];
}

export function officeLine(d: SiteState['details']): string {
  const o = d.office;
  return o.line1 + (o.line2 ? `, ${o.line2.replace(/ (\d{6})$/, `${NBSP}$1`)}` : '');
}
