/* fill-links.ts — an answer's contact links, filled from the settings on the server (was js/switches.js, which set the
   href and the shown number or address of every `data-tel` / `data-mail` link in the browser). An answer is trusted
   HTML from src/content/questions.json; only its own <a … data-tel …>, <a … data-mail …> and <a … data-wa …> links are
   touched (a WhatsApp link opens a chat with the contact line, as Contact's does). */

import type { SiteState } from '../../lib/site-state.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function fillLinks(html: string, d: SiteState['details']): string {
  return html.replace(/<a\b([^>]*)>([^<]*)<\/a>/g, (all, attrs: string, text: string) => {
    const tel = /\sdata-tel\b/.test(attrs);
    const mail = /\sdata-mail\b/.test(attrs);
    const wa = /\sdata-wa\b/.test(attrs);
    if (!tel && !mail && !wa) return all;
    const href = tel ? d.telHref : mail ? d.mailHref : d.waHref({ contact: true });
    const setting = /data-setting="(\w+)"/.exec(attrs)?.[1];
    const shown = setting === 'phoneDisplay' ? esc(d.phoneDisplay) : setting === 'email' ? esc(d.email) : text;
    return `<a${attrs.replace(/\shref="[^"]*"/, ` href="${esc(href)}"`)}>${shown}</a>`;
  });
}
