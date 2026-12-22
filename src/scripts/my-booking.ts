/* my-booking.ts — the "My booking" page's behaviour (bundled by Astro; the booking package's lookup module is never
   published as a file of its own). Four views in one card: the form (name and number), her bookings, "none found",
   and one booking. With one booking the list is skipped. Back (the browser's, or "Your bookings") returns from a
   booking to the list with everything kept. Nothing typed is stored; the name and number live in this page only.
   Checks as Book's (rule 10.11): an error shows once a field has been used and left, goes the moment it is right, and
   a failed Show marks each wrong field in a few words and moves focus to the first. Wording: src/lib/my-booking.ts. */
import { createLookup, Format3Error } from './booking-package.ts';
import { cleanName, detailRows, fieldError, listLine, phoneE164, refusalText, type LookupRow, type Receipt } from '../lib/my-booking.ts';

const card = document.getElementById('mb-card');
if (card) {
  const lookup = createLookup({});
  const section = card.closest<HTMLElement>('.mb');   // which view shows, for the lines outside the card
  const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = card) => root.querySelector(sel) as T;
  const form = $<HTMLFormElement>('#mb-form');
  const name = $<HTMLInputElement>('#mb-name');
  const phone = $<HTMLInputElement>('#mb-phone');
  const cc = $<HTMLInputElement>('#mb-cc');
  const go = $<HTMLButtonElement>('.mb-go');
  const alertBox = $('.mb-alert');
  const live = document.getElementById('mb-live');
  const reach = card.getAttribute('data-reach') || '';
  const used = new Set<HTMLInputElement>();

  let who: { full_name: string; phone: string } | null = null;
  let rows: LookupRow[] = [];
  let cursor: string | null = null;
  let serverNow = Date.now();
  let busy = false;

  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
  const say = (s: string) => { if (live) live.textContent = s; };

  function show(view: 'form' | 'list' | 'none' | 'detail', focus?: string) {
    card!.querySelectorAll<HTMLElement>('.mb-view').forEach((v) => { v.hidden = v.getAttribute('data-view') !== view; });
    card!.setAttribute('data-showing', view);
    section?.setAttribute('data-showing', view);
    if (focus) $(focus).focus({ preventScroll: true });
    const top = card!.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) card!.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  /* ---- the fields ---- */
  function errorOf(el: HTMLInputElement): string {
    return el === name ? fieldError('name', name.value) : fieldError('phone', phone.value, cc.value);
  }
  function mark(el: HTMLInputElement, text: string) {
    const err = document.getElementById(`${el.id}-err`)!;
    err.hidden = !text;
    err.innerHTML = text ? `<svg class="icon" aria-hidden="true"><use href="#i-warning-circle"/></svg>${esc(text)}` : '';
    el.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (el === phone) cc.setAttribute('aria-invalid', text ? 'true' : 'false');
  }
  function check(el: HTMLInputElement) { if (used.has(el)) mark(el, errorOf(el)); }
  [name, phone].forEach((el) => {
    el.addEventListener('blur', () => { if (el.value) used.add(el); check(el); });
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true') mark(el, errorOf(el)); alertBox.hidden = true; });
  });
  cc.addEventListener('input', () => {
    const digits = cc.value.replace(/\D/g, '');
    if (digits !== cc.value) cc.value = digits;
    check(phone);
  });
  phone.addEventListener('input', () => {   // a number pasted with +91 or 0091 moves its 91 into the code box
    const m = /^\s*(?:\+|00)91[\s-]*(.*)$/.exec(phone.value);
    if (m && m[1].replace(/\D/g, '').length >= 10) { cc.value = '91'; phone.value = m[1].trim(); }
  });

  function busyOn(on: boolean) {
    busy = on;
    go.classList.toggle('is-loading', on);
    if (on) go.setAttribute('aria-busy', 'true'); else go.removeAttribute('aria-busy');
  }
  function refuse(err: unknown) {
    const code = err instanceof Format3Error ? err.code : 'temporarily_unavailable';
    if (code === 'invalid_name') { used.add(name); mark(name, refusalText(code, reach)); name.focus(); return; }
    show('form');
    $('.mb-alert__text').textContent = refusalText(code, reach);
    alertBox.hidden = false;
    alertBox.focus();
  }

  /* ---- the list ---- */
  function drawList() {
    const now = serverNow;
    $('#mb-items').innerHTML = rows.map((r) => {
      const l = listLine(r, now);
      return `<li><button type="button" class="mb-item${l.past ? ' is-past' : ''}" data-open="${esc(l.id)}">`
        + `<span class="mb-item__text"><span class="mb-item__name">${esc(l.reading)}</span>`
        + `<span class="mb-item__when">${esc(l.when)}</span>`
        + `<span class="mb-item__num">Booking number <span class="tnum">${esc(l.number)}</span></span></span>`
        + (l.quiet ? '' : `<span class="mb-chip">${esc(l.state)}</span>`)
        + '<svg class="icon mb-item__go" aria-hidden="true"><use href="#i-caret-right"/></svg></button></li>';
    }).join('');
    $<HTMLButtonElement>('[data-more]').hidden = !cursor;
  }

  async function open(id: string, push: boolean) {
    if (!who || busy) return;
    busyOn(true);
    try {
      const { booking } = await lookup.detail(who, id);
      if (!booking) { show(rows.length ? 'list' : 'none', rows.length ? '#mb-list-h' : '#mb-none-h'); return; }
      const b = booking as unknown as Receipt;
      $('#mb-detail-h').textContent = b.service_name;
      $('[data-ref]').textContent = b.booking_number;
      const line = listLine(b, Date.parse(String((booking as { server_now?: string }).server_now)) || serverNow);
      const chip = $('[data-state]');
      chip.hidden = line.quiet;
      chip.textContent = line.state;
      $('#mb-rows').innerHTML = detailRows(b).map((r) => `<div class="bk-review__row"><dt>${esc(r.label)}</dt><dd><span class="bk-review__v">${esc(r.value)}`
        + (r.sub ? `<span class="bk-sub">${esc(r.sub)}</span>` : '')
        + (r.link ? `<span class="bk-sub"><a class="link" href="${esc(r.link.href)}" target="_blank" rel="noopener">${esc(r.link.text)}<span class="visually-hidden"> (opens in a new tab)</span></a></span>` : '')
        + '</span></dd></div>').join('');
      ($('[data-back]') as HTMLElement).hidden = rows.length < 2;
      if (push) history.pushState({ mb: 'detail', id }, '');
      show('detail', '#mb-detail-h');
      say(`${b.service_name}, booking number ${b.booking_number}.`);
    } catch (err) {
      refuse(err);
    } finally {
      busyOn(false);
    }
  }

  async function search() {
    if (!who || busy) return;
    busyOn(true);
    try {
      const page = await lookup.list(who);
      rows = [...(page.items as LookupRow[])];
      cursor = page.cursor;
      serverNow = Date.parse(page.server_now) || Date.now();
      if (!rows.length) { show('none', '#mb-none-h'); say('No bookings found.'); return; }
      drawList();
      if (rows.length === 1 && !cursor) { busyOn(false); await open(rows[0].request_id, false); return; }
      history.pushState({ mb: 'list' }, '');
      show('list', '#mb-list-h');
      say(`${rows.length}${cursor ? ' or more' : ''} bookings found.`);
    } catch (err) {
      refuse(err);
    } finally {
      busyOn(false);
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    used.add(name); used.add(phone);
    const bad = [name, phone].filter((el) => { const t = errorOf(el); mark(el, t); return !!t; });
    if (bad.length) { bad[0].focus(); return; }
    alertBox.hidden = true;
    who = { full_name: cleanName(name.value), phone: phoneE164(phone.value, cc.value) };
    void search();
  });

  card.addEventListener('click', (e) => {
    const t = (e.target as Element).closest('button');
    if (!t) return;
    if (t.hasAttribute('data-open')) void open(t.getAttribute('data-open')!, true);
    else if (t.hasAttribute('data-back')) history.back();
    else if (t.hasAttribute('data-again')) { history.replaceState(null, ''); show('form', '#mb-name'); }
    else if (t.hasAttribute('data-more') && who && cursor && !busy) {
      busyOn(true);
      lookup.list(who, cursor).then((page) => {
        rows = rows.concat(page.items as LookupRow[]);
        cursor = page.cursor;
        drawList();
      }, refuse).finally(() => busyOn(false));
    }
  });

  window.addEventListener('popstate', (e) => {
    const s = e.state as { mb?: string } | null;
    if (s?.mb === 'list' && rows.length) show('list', '#mb-list-h');
    else if (s?.mb === 'detail' && who) void open((s as { id: string }).id, false);
    else show('form');
  });
}
