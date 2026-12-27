/* my-booking.ts — the "My booking" page's behaviour (bundled by Astro; the booking package's modules are never published as
   files of their own). A booking is opened in one of three ways:
     the private link in an email   read from the address and taken off it before anything else, then opened at once
     the one-time code              the number, then the six digits sent to the email (the sixth confirms them by itself)
     the name and number            only while the booking system says so (the page then draws the name field)
   One card shows one view at a time: "opening" (the link), the form, the code, the list, "none found", one booking. With
   one booking the list is skipped. Back (the browser's, "Your bookings", "Change number") returns with everything kept.
   Nothing is stored: the link, the code's proof and what is typed live in this page's memory only. The words come from
   src/lib/my-booking.ts.
   Cancelling is offered while the booking system says this booking can be cancelled: the press sends back exactly what
   the page showed, so the booking system cancels that or nothing. Moving is a WhatsApp message to Vinay with the booking
   number in it. A cancelled booking looks the same just after cancelling and opened again later: first what happens to its
   money, then its rows.
   Fields are checked as Book's (rule 10.11): an error shows once a field has been used and left, goes the moment it is
   right, and a failed press marks each wrong field in a few words and moves focus to the first. */
import { cancelWords } from '../../appointment-system/browser/booking/format-3-cancel.mjs';
import { bookingNumber } from '../lib/format.ts';
import {
  actions, askHref, cancelledLine, cleanName, detailRows, fieldError, lengthText, listLine, moneyBefore, phoneE164, phoneShown, refusalText, sentLine,
  type Action, type LookupRow, type Receipt,
} from '../lib/my-booking.ts';
import {
  createCancel, createCodeLookup, createLinkLookup, createNameLookup, pageContext, takeLinkToken,
  type CancelAnswer, type Found, type Opened, type Page, type Proof, type Sent,
} from './my-booking-package.ts';
import { turnstileToken } from './turnstile.ts';

const linked = takeLinkToken();   // before anything else; the page starts at the foot of this file

type View = 'opening' | 'form' | 'code' | 'list' | 'none' | 'detail';

/** How the bookings on show were found: how to read one again, and what proves that they may be cancelled. */
interface Source {
  page?: (cursor: string | null) => Promise<Page>;
  open: (id: string) => Promise<Found>;
  proof?: (id: string) => Proof;
}

/** After these the way in is over: the visitor starts again at the form. */
const ENDED = new Set(['link_unavailable', 'lookup_expired', 'booking_not_found', 'access_unavailable', 'page_unavailable', 'booking_unavailable']);
/** After these a code cannot be used or sent again: the next one is a new one. */
const CODE_OVER = new Set(['code_expired', 'code_tries_used', 'context_expired']);

function codeOf(err: unknown): string {
  const e = err as { code?: unknown; message?: unknown } | null;
  return typeof e?.code === 'string' ? e.code : e?.message === 'turnstile' ? 'turnstile' : 'temporarily_unavailable';
}

function start(card: HTMLElement, token: string | null) {
  const $ = <T extends Element | null = HTMLElement>(sel: string, root: ParentNode = card) => root.querySelector(sel) as T;
  const live = document.getElementById('mb-live');
  const alertBox = $('.mb-alert');
  const form = $<HTMLFormElement>('#mb-form');
  const name = $<HTMLInputElement | null>('#mb-name');   // only while bookings are found by name and number
  const phone = $<HTMLInputElement>('#mb-phone');
  const cc = $<HTMLInputElement>('#mb-cc');
  const fields = [name, phone].filter((el): el is HTMLInputElement => !!el);
  const codeForm = $<HTMLFormElement | null>('#mb-code');
  const otp = $<HTMLInputElement>('#mb-otp');
  const resend = $<HTMLButtonElement>('[data-resend]');

  const reach = card.dataset.reach || '';
  const whatsapp = card.dataset.wa || '';   // '' while WhatsApp is off
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const words = cancelWords('en') as { button: string; changed: string; again: string };
  const links = createLinkLookup();
  const codes = createCodeLookup();
  const names = createNameLookup();
  const cancellers = new Map<string, ReturnType<typeof createCancel>>();   // one for each booking, kept for every press

  let source: Source | null = null;
  let rows: LookupRow[] = [];
  let cursor: string | null = null;
  let serverNow = Date.now();
  let shown: Opened | null = null;
  let view: View = 'form';
  let busy = false;
  let arriving = !$('[data-view="opening"]').hidden;   // the page is loading from a private link

  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
  const icon = '<svg class="icon" aria-hidden="true"><use href="#i-warning-circle"/></svg>';
  const say = (s: string) => { if (live) live.textContent = s; };

  const bring = (el: HTMLElement, block: ScrollLogicalPosition) => el.scrollIntoView({ block, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  /** Vinay's seal in the window: whole, or empty beside a booking that is cancelled (css). */
  const seal = (whole: boolean) => { card.closest('.bk')?.classList.toggle('is-complete', whole); };

  /** Moves focus to what a press brought. A booking that opens as its page loads moves none: nothing was pressed. */
  function focusOn(el: HTMLElement) {
    if (!arriving) el.focus({ preventScroll: true });
    arriving = false;
  }

  function show(next: View, focus?: string) {
    view = next;
    if (next !== 'detail') seal(true);
    alertBox.hidden = true;
    card.querySelectorAll<HTMLElement>('.mb-view').forEach((v) => { v.hidden = v.dataset.view !== view; });
    if (focus) focusOn($(focus));
    const top = card.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) bring(card, 'start');
  }

  /** One request at a time, its button marked busy; what fails is said by `failed`. */
  async function during(button: HTMLElement | null, work: () => Promise<void>, failed: (err: unknown) => void = refuse) {
    if (busy) return;
    busy = true;
    button?.classList.add('is-loading');
    button?.setAttribute('aria-busy', 'true');
    try {
      await work();
    } catch (err) {
      failed(err);
    } finally {
      busy = false;
      button?.classList.remove('is-loading');
      button?.removeAttribute('aria-busy');
    }
  }

  /** A refusal in one line above the view; the form again when the way in is over. */
  function refuse(err: unknown) {
    const code = codeOf(err);
    if (code === 'lookup_by_code') { location.reload(); return; }   // found by a code from now on: the page draws that form
    if (code === 'invalid_name' && name) { used.add(name); mark(name, refusalText(code, reach)); name.focus(); return; }
    if (ENDED.has(code)) { source = null; show('form'); }
    if (view === 'opening') opening(false);
    $('.mb-alert__text').textContent = refusalText(code, reach);
    alertBox.hidden = false;
    focusOn(alertBox);
  }

  /* ---- the fields ---- */
  const used = new Set<HTMLInputElement>();
  function errorOf(el: HTMLInputElement): string {
    if (el === otp) return /^\d{6}$/.test(otp.value) ? '' : 'Enter all 6 digits.';
    return el === name ? fieldError('name', el.value) : fieldError('phone', phone.value, cc.value);
  }
  function mark(el: HTMLInputElement, text: string) {
    const err = document.getElementById(`${el.id}-err`)!;
    err.hidden = !text;
    err.innerHTML = text ? icon + esc(text) : '';
    el.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (el === phone) cc.setAttribute('aria-invalid', text ? 'true' : 'false');
  }
  function check(el: HTMLInputElement) { if (used.has(el)) mark(el, errorOf(el)); }
  fields.forEach((el) => {
    el.addEventListener('blur', () => { if (el.value) used.add(el); check(el); });
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true') mark(el, errorOf(el)); alertBox.hidden = true; });
  });
  cc.addEventListener('input', () => {
    const digits = cc.value.replace(/\D/g, '');
    if (digits !== cc.value) cc.value = digits;
    check(phone);
  });
  cc.addEventListener('focus', () => cc.select());   // another code is typed over the 91, as on Book
  phone.addEventListener('input', () => {   // a number pasted with +91 or 0091 moves its 91 into the code box
    const m = /^\s*(?:\+|00)91[\s-]*(.*)$/.exec(phone.value);
    if (m && m[1].replace(/\D/g, '').length >= 10) { cc.value = '91'; phone.value = m[1].trim(); }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const bad = fields.filter((el) => { used.add(el); const t = errorOf(el); mark(el, t); return !!t; });
    if (bad.length) { bad[0].focus(); return; }
    alertBox.hidden = true;
    const number = phoneE164(phone.value, cc.value);
    void during($('.mb-go'), async () => {
      if (name) {
        const who = { full_name: cleanName(name.value), phone: number };
        await search({ page: (next) => names.list(who, next), open: (id) => names.detail(who, id) }, 'push');
        return;
      }
      codeSent(await sendCode());
      history.pushState({ mb: 'code' }, '');
      show('code', '#mb-otp');
    });
  });

  /* ---- the one-time code ---- */
  let resendable = false;   // the last code can still be sent again; otherwise the next one is a new one
  let confirmed = false;    // the digits were right: only the list is still to come
  let timer = 0;

  /** Cloudflare's human check, then the code. It belongs to the page's own context cookie, so that comes first. */
  async function sendCode(): Promise<Sent> {
    await pageContext();
    const passed = await turnstileToken(card.dataset.siteKey || '', $('[data-check]'), 'booking_lookup');
    return codes.start({ phone: phoneE164(phone.value, cc.value), language: 'en', turnstile_token: passed });
  }
  function codeSent(sent: Sent) {
    resendable = true;
    confirmed = false;
    otp.value = '';
    mark(otp, '');
    $('#mb-otp-hint').textContent = sentLine(sent.channel, phoneShown(phone.value, cc.value || '91'));
    countDown(Math.round((Date.parse(sent.resend_at) - Date.now()) / 1000));
  }
  /** Never longer than the half minute between two codes, whatever this device's clock says. */
  function countDown(seconds: number) {
    let left = Math.max(0, Math.min(30, seconds));
    window.clearInterval(timer);
    const tick = () => {
      resend.setAttribute('aria-disabled', String(left > 0));
      resend.textContent = left > 0 ? `Send a new code in 0:${String(left).padStart(2, '0')}` : 'Send a new code';
      if (left <= 0) window.clearInterval(timer);
      left -= 1;
    };
    timer = window.setInterval(tick, 1000);
    tick();
  }
  function codeTrouble(err: unknown) {
    const code = codeOf(err);
    if (CODE_OVER.has(code)) { resendable = false; countDown(0); }
    if (code === 'code_wait') countDown((err as { retryAfter?: number }).retryAfter || 30);
    mark(otp, refusalText(code, reach));
    otp.focus();
    otp.select();
  }
  function confirmCode() {
    const wrong = confirmed ? '' : errorOf(otp);
    mark(otp, wrong);
    if (wrong) { otp.focus(); return; }
    void during($('[type="submit"]', codeForm!), async () => {
      if (!confirmed) await codes.check(otp.value);
      confirmed = true;
      await search({ page: (next) => codes.list(next), open: (id) => codes.detail(id), proof: (id) => codes.proof(id) }, 'replace');
    }, codeTrouble);
  }
  codeForm?.addEventListener('submit', (e) => { e.preventDefault(); confirmCode(); });
  codeForm?.addEventListener('input', () => {
    const digits = otp.value.replace(/\D/g, '');
    if (digits !== otp.value) otp.value = digits;
    if (otp.getAttribute('aria-invalid') === 'true') mark(otp, '');
    if (digits.length === 6) confirmCode();
  });
  function newCode() {
    void during(resend, async () => {
      let sent: Sent | null = null;
      if (resendable) {
        try { sent = await codes.resend(); } catch (err) { if (!CODE_OVER.has(codeOf(err))) throw err; }
      }
      codeSent(sent ?? await sendCode());
      say('We’ve sent a new code.');
      otp.focus();
    }, codeTrouble);
  }

  /* ---- the list ---- */
  /** The bookings a way in shows. `how`: the list takes a new place in the browser's history, or the code's. */
  async function search(from: Source, how: 'push' | 'replace') {
    const page = await from.page!(null);
    source = from;
    rows = [...page.items];
    cursor = page.cursor;
    serverNow = Date.parse(page.server_now) || Date.now();
    if (!rows.length) {
      if (how === 'replace') history.replaceState(null, '');
      show('none', '#mb-none-h');
      say('No bookings found.');
      return;
    }
    drawList();
    if (rows.length === 1 && !cursor) { await open(rows[0].request_id, how === 'replace' ? 'replace' : 'stay'); return; }
    history[how === 'push' ? 'pushState' : 'replaceState']({ mb: 'list' }, '');
    show('list', '#mb-list-h');
    say(`${rows.length}${cursor ? ' or more' : ''} bookings found.`);
  }

  function drawList() {
    const lines = rows.map((r) => listLine(r, serverNow, zone));
    $('[data-zone]').hidden = !lines.some((l) => l.own);
    $('#mb-items').innerHTML = lines.map((l) => {
      return `<li><button type="button" class="mb-item${l.past ? ' is-past' : ''}" data-open="${esc(l.id)}">`
        + `<span class="mb-item__text"><span class="mb-item__name">${esc(l.reading)}</span>`
        + `<span class="mb-item__when">${esc(l.when)}</span>`
        + (l.own ? `<span class="mb-item__own">${esc(l.own)}</span>` : '')
        + `<span class="mb-item__num">Booking number <span class="tnum nowrap">${esc(l.number)}</span></span></span>`
        + (l.quiet ? '' : `<span class="mb-chip">${esc(l.state)}</span>`)
        + '<svg class="icon mb-item__go" aria-hidden="true"><use href="#i-caret-right"/></svg></button></li>';
    }).join('');
    $('[data-more]').hidden = !cursor;
  }

  function more(button: HTMLElement) {
    void during(button, async () => {
      const page = await source!.page!(cursor);
      rows = rows.concat(page.items);
      cursor = page.cursor;
      drawList();
    });
  }

  /* ---- one booking ---- */
  async function open(id: string, how: 'push' | 'replace' | 'stay') {
    const found = await source!.open(id);
    if (!found.booking) { show(rows.length > 1 ? 'list' : 'none', rows.length > 1 ? '#mb-list-h' : '#mb-none-h'); return; }
    drawBooking(found);
    if (how !== 'stay') history[how === 'push' ? 'pushState' : 'replaceState']({ mb: 'detail', id }, '');
    show('detail', '#mb-detail-h');
    say(`${found.booking.service_name}, booking number ${bookingNumber(found.booking.booking_number)}.`);
  }

  /** A link to Vinay about the open booking: WhatsApp in a new tab, or Contact while that is off. */
  function pointTo(a: HTMLAnchorElement, about: Parameters<typeof askHref>[1]) {
    a.href = askHref(whatsapp, about, shown!.booking.booking_number);
    if (whatsapp) { a.target = '_blank'; a.rel = 'noopener'; }
  }

  function drawBooking(opened: Opened) {
    shown = opened;
    const b = opened.booking;
    const now = Date.parse(b.server_now);
    const line = listLine(b, now);
    const gone = b.appointment_state === 'cancelled';
    seal(!gone);
    $('#mb-detail-h').textContent = b.service_name;
    $('[data-length]').textContent = lengthText(b.starts_at, b.ends_at);
    $('[data-length]').hidden = !b.display_duration;
    $('[data-ref]').textContent = line.number;
    const chip = $('[data-state]');
    chip.hidden = line.quiet || gone;   // a cancelled booking says so above, with its money
    chip.textContent = line.state;
    $('#mb-rows').innerHTML = detailRows(b, now, zone, opened.cancelled).map((r) => `<div class="bk-review__row${r.over ? ' is-over' : ''}"><dt>${esc(r.label)}</dt><dd><span class="bk-review__v">${esc(r.value)}`
      + (r.sub ? `<span class="bk-sub">${esc(r.sub)}</span>` : '')
      + (r.link ? `<span class="bk-sub"><a class="link" href="${esc(r.link.href)}" target="_blank" rel="noopener">${esc(r.link.text)}<span class="visually-hidden"> (opens in a new tab)</span></a></span>` : '')
      + '</span></dd></div>').join('');
    $('.mb-detail [data-back]').hidden = rows.length < 2;
    $('[data-gone]').hidden = !gone;
    if (gone) sayMoney($('[data-gone-line]'), cancelledLine(b, opened.cancelled));
    const again = document.querySelector<HTMLElement>('[data-rebook]');
    if (again) again.hidden = !gone;
    askCancel(false);
  }

  /** A line on the money, its "contact Vinay Verma" opening WhatsApp with a question about this booking's fee. */
  function sayMoney(el: HTMLElement, text: string) {
    el.innerHTML = esc(text).replace(/contact Vinay Verma/i, '<a class="link">$&</a>');
    const a = el.querySelector('a');
    if (a) pointTo(a, 'fee');
  }

  /** The buttons, or the question of cancelling with what comes back. `note`: why it is asked again, or can no longer be. */
  const ACTION: Record<Action, string> = { cancel: words.button, move: 'Move my reading', change: 'Change or cancel' };
  function askCancel(asking: boolean, note = '') {
    const { booking } = shown!;
    const offer = source?.proof && shown!.cancel;
    const can = actions(booking, offer);
    const acts = $('[data-acts]');
    acts.hidden = !can.length || asking;
    acts.innerHTML = can.map((what, i) => {
      const cls = `btn ${i === 0 && offer?.refund === 'none' ? 'btn--primary' : 'btn--ghost'}`;      // moving is the better way once nothing comes back
      const label = (whatsapp && what !== 'cancel' ? '<svg class="icon" aria-hidden="true"><use href="#i-whatsapp-logo"/></svg>' : '') + esc(ACTION[what]);
      return what === 'cancel' ? `<button type="button" class="${cls}" data-cancel-ask>${label}</button>` : `<a class="${cls}" data-about="${what}">${label}</a>`;
    }).join('');
    acts.querySelectorAll('a').forEach((a) => pointTo(a, a.dataset.about as 'move' | 'change'));
    $('[data-ask]').hidden = !offer || !asking;
    const line = $('[data-note]');
    line.hidden = !note;
    line.innerHTML = note ? icon + esc(note) : '';
    if (!offer) return;
    sayMoney($('[data-money]'), moneyBefore(offer, booking.captured_paise));
    $('[data-free]').hidden = offer.refund !== 'none' || !offer.free_move;
    pointTo($<HTMLAnchorElement>('[data-free-link]'), 'move');
  }

  /** The open booking has just become a cancelled one: what happens to its money is brought into view and read out. */
  function drawCancelled(opened: Opened) {
    rows = rows.map((r) => (r.request_id === opened.booking.request_id ? { ...r, appointment_state: 'cancelled' } : r));
    drawList();
    drawBooking(opened);
    $('[data-gone]').focus({ preventScroll: true });
    bring(card, 'nearest');
  }

  /** The booking as it is now, after the booking system cancelled nothing. */
  async function readAgain(changed: boolean) {
    const found = await source!.open(shown!.booking.request_id);
    if (!found.booking) { show('none', '#mb-none-h'); return; }
    if (found.booking.appointment_state === 'cancelled') { drawCancelled(found); return; }
    drawBooking(found);
    askCancel(changed && !!found.cancel, changed && found.cancel ? words.changed : refusalText('cancel_closed', reach));
    $('[data-note]').focus();
  }

  async function cancelBooking() {
    const { booking, cancel } = shown!;
    const id = booking.request_id;
    const canceller = cancellers.get(id) ?? createCancel();
    cancellers.set(id, canceller);
    let answer: CancelAnswer;
    try {
      answer = await canceller.cancel(source!.proof!(id), { booking_revision: booking.booking_revision, cancel: cancel! });
    } catch (err) {
      const code = codeOf(err);
      if (code === 'cancel_closed') { await readAgain(false); return; }
      if (ENDED.has(code)) throw err;
      askCancel(true, code === 'please_wait' ? refusalText(code, reach) : words.again);   // pressing again never cancels twice
      $('[data-note]').focus();
      return;
    }
    if (answer.code === 'cancelled') drawCancelled({ booking: { ...booking, appointment_state: 'cancelled' } satisfies Receipt, cancelled: answer });
    else await readAgain(true);
  }

  /* ---- the private link ---- */
  /** Under way, or stopped by a refusal that a second try may end. */
  function opening(underWay: boolean) {
    $('[data-opening]').hidden = !underWay;
    $('[data-retry]').hidden = underWay;
  }
  function openLink(key: string) {
    rows = [];
    source = { open: () => links.open(key), proof: () => ({ token: key }) };
    opening(true);
    show('opening');
    void during($('[data-retry]'), () => open('', 'stay'));
  }

  /* ---- presses, Back and forward ---- */
  card.addEventListener('click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('button');
    if (!t || busy) return;
    if (t.dataset.open) void during(t, () => open(t.dataset.open!, 'push'));
    else if (t.hasAttribute('data-back')) history.back();
    else if (t.hasAttribute('data-again')) {
      codes.reset();
      source = null;
      rows = [];
      history.replaceState(null, '');
      show('form', `#${fields[0].id}`);
    } else if (t.hasAttribute('data-more')) more(t);
    else if (t.hasAttribute('data-resend')) { if (t.getAttribute('aria-disabled') !== 'true') newCode(); }
    else if (t.hasAttribute('data-retry')) void during(t, () => open('', 'stay'));
    else if (t.hasAttribute('data-cancel-ask')) { askCancel(true); $('#mb-ask-h').focus({ preventScroll: true }); bring($('[data-ask]'), 'nearest'); }
    else if (t.hasAttribute('data-cancel-no')) { askCancel(false); $('[data-cancel-ask]').focus(); }
    else if (t.hasAttribute('data-cancel-yes')) void during(t, cancelBooking);
  });

  window.addEventListener('popstate', (e) => {
    if (location.hash) return;   // a place on this page ("Skip to content"), or a private link: below
    const s = e.state as { mb?: string; id?: string } | null;
    if (s?.mb === 'code' && resendable && !source) show('code', '#mb-otp');
    else if (s?.mb === 'list' && source && rows.length) show('list', '#mb-list-h');
    else if (s?.mb === 'detail' && source) void during(null, () => open(s.id!, 'stay'));
    else show('form', '#mb-phone');
  });
  window.addEventListener('hashchange', () => {   // another private link, put into this tab's address
    if (!location.hash.startsWith('#k=')) return;
    const key = takeLinkToken();
    if (key) openLink(key);
  });

  if (token) openLink(token);
  else if (arriving) refuse({ code: 'link_unavailable' });   // a link cut short on its way
}

const card = document.getElementById('mb-card');
if (card) start(card, linked);
