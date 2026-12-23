/* Genuine Astrologer — Book (/book/): six steps, one planet of Vinay's logo each (05-other-pages.md §4); five while
   there is only one way to talk (the language is then asked with the day and time: ORDER), the sixth planet then sets with
   the confirmation.
   Owner: page builder C. Classic script, loaded after the shared scripts (settings → switches → … → finish); an IIFE.
   It exposes window.GABook.request(), the checkout form as it would be sent now (for checks).

   Wired to booking 2.0 through window.GABooking (src/scripts/book-client.ts, its format 3 browser module): the free
   times are its answer for the chosen reading's whole window; Continue on the day and time asks that day again; the
   booking is its checkout, paid at the reading and guarded by Cloudflare's check (or by the mobile code by SMS while
   the booking system asks for one); the booking number and the facts on the confirmation are its receipt. Its module
   keeps only the checkout's own credential in the browser's storage, never what the visitor typed; nothing goes into
   the address (only ?reading=<slug>). `?state=<name>` shows a designed state for the builder's own checks (never
   linked): nofree, loading, taken, paying, promise_changed, closed, unavailable, ratelimit, inprogress, option, payment.

   Validation (modern-web-guidance; say less, ask for less): the form is novalidate; Continue checks only its own step (fields
   in hidden parts are skipped, so a hidden required field never blocks). Fields take only what can be valid (digits in the
   date, code and country-code boxes; digits, spaces, brackets, dashes and a leading + in the number), and are checked as
   they are typed: an error never shows before a field has been used, shows when a used field is left, and goes the moment
   it is put right. A failed Continue marks each wrong field in a few words under its label (aria-invalid in step) and moves
   focus to the first one; there is no separate list repeating them. The six digits of the code confirm it by themselves.
   Enter never submits while Hindi is being typed (IME composition).

   Back and forward: each step opened by the visitor (and the code panel) is one entry in the browser's history, with the
   same address, so the browser's Back button goes to the previous step with everything kept, instead of leaving the page.
   After the confirmation, Back leaves Book.

   Opening, scene "book" (1.2 s, every view; js/scene.js):
     W  0 → 400 ms   h1, Hindi line, lede, strip, the steps and the summary: opacity 0 → 1, y 8 → 0 (fields usable by 400 ms)
     1  0 → 500 ms   the seal's rings and sockets: opacity 0 → 1, scale 0.97 → 1
     2  250 → 850    the six planets come out from the centre to wait 14 px outside their sockets (scale 0.6 → 1), 40 ms apart
     3  850 → 1,200  with ?reading=<slug>: the first planet sets in its socket, and its socket glows once
   A finished step: its planet sets (420 ms), a saffron glow breathes once round the socket, the step folds (280 ms) and the
   next opens; focus moves to the new step's heading. Confirmation: the sixth planet sets (0), the ringed tan planet takes the
   centre (300 → 800 ms) and its ring closes (500 → 1,100 ms): the seal is Vinay's logo. Living layer: the waiting planets
   breathe (opacity 0.5 ↔ 0.62, 6 s, out of step) only while on screen, on a visible tab, after the opening. */
(function () {
  'use strict';
  var root = document.getElementById('book');
  var form = document.getElementById('bk-form');
  if (!root || !form) return;

  /* ---------- 1. Settings, switches and the readings ------------------------------------------------------------ */
  var S = window.SITE || {};
  var F = window.SITE_FEATURES || S.features || {};
  var B = S.booking || {};
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function param(name) { try { return new URLSearchParams(location.search).get(name) || ''; } catch (e) { return ''; } }
  var CHECK = param('state').trim();
  var ALIAS = { booking_disabled: 'closed', service_unavailable: 'closed', booking_unavailable: 'closed', temporarily_unavailable: 'unavailable', checkout_in_progress: 'inprogress', option_unavailable: 'option' };
  if (ALIAS[CHECK]) CHECK = ALIAS[CHECK];
  function on(k) { return F[k] !== false; }
  function readingOn(s) { return !F.readings || F.readings[s] !== false; }
  function formatOn(f) { return !F.formats || F.formats[f] !== false; }
  var WA = on('whatsapp'), ONLINE = on('onlinePayment'), OTHERS = on('bookingForSomeoneElse'), BIRTH = on('birthDetails'), FEES = on('fees');
  var CODE = on('verifyCode');                      // the booking system asks for the mobile code; otherwise Cloudflare's check
  var CHANNELS = S.confirmationBy || [];             // how the booking system sends the confirmation (none: on screen only)
  var ALL = [];
  try { ALL = JSON.parse(document.getElementById('bk-data').textContent).items || []; } catch (e) { ALL = []; }
  var LIST = ALL.filter(function (r) { return readingOn(r.slug); });
  function find(slug, list) { var l = list || LIST; for (var i = 0; i < l.length; i++) if (l[i].slug === slug) return l[i]; return null; }

  /* ---------- 1b. The booking system (src/scripts/book-client.ts hands over window.GABooking) ------------------------- */
  var CLIENT = null;
  function client() {
    if (CLIENT || window.GABooking) { CLIENT = CLIENT || window.GABooking; return Promise.resolve(CLIENT); }
    return new Promise(function (res) { document.addEventListener('gabooking:ready', function () { CLIENT = window.GABooking; res(CLIENT); }, { once: true }); });
  }
  var KIND = { phone: 'phone', video: 'google_meet', 'in-person': 'in_person' };
  // The booking system's refusals, as the page words them (section 13).
  var CODES = {
    booking_disabled: 'closed', booking_unavailable: 'closed', page_unavailable: 'closed', service_unavailable: 'closed',
    intake_closed: 'closed', booking_activation_changed: 'closed', time_unavailable: 'taken', invalid_time: 'taken',
    promise_changed: 'promise_changed', please_wait: 'ratelimit', rate_limited: 'ratelimit', code_limit_reached: 'ratelimit',
    checkout_in_progress: 'inprogress', option_unavailable: 'option', invalid_details: 'option', preparation_required: 'option',
    meeting_required: 'option', meeting_unavailable: 'option', invalid_request: 'option', phone_code_required: 'code'
  };
  function kindOf(e) { return (e && CODES[e.code]) || 'unavailable'; }

  /* ---------- 2. Small helpers -------------------------------------------------------------------------------------- */
  function $(s, el) { return (el || root).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || root).querySelectorAll(s)); }
  var NB = '\u00a0';
  function plain(html) { var d = document.createElement('div'); d.innerHTML = html == null ? '' : String(html); return d.textContent; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function byId(id) { return document.getElementById(id); }
  function val(id) { var el = byId(id); return el ? String(el.value || '').trim() : ''; }
  function checked(name, scope) { var el = (scope || form).querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ''; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function setHidden(el, hide) { if (!el) return; el.hidden = !!hide; if (el.tagName === 'FIELDSET') el.disabled = !!hide; }
  function setBox(el, show) { if (!el) return; el.hidden = !show; $$('input', el).forEach(function (i) { i.disabled = !show; }); }
  var liveEl = byId('bk-live'), liveT = 0;
  function say(t) { clearTimeout(liveT); liveEl.textContent = ''; liveT = setTimeout(function () { liveEl.textContent = t; }, 80); }
  var seq = 0;
  function ensureId(el) { if (!el.id) el.id = 'bk-x' + (++seq); return el.id; }
  var ERR_ICON = '<svg class="icon" aria-hidden="true"><use href="#i-warning-circle"/></svg>';

  /* ---------- 3. Indian time and the visitor's own time ----------------------------------------------------------------
     India keeps one offset all year (UTC+5:30), so a time is turned into an instant without the visitor's clock. */
  var OFF = 330 * 60000;
  var WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var WDS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function ist(ms) { var d = new Date(ms + OFF); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; }
  function minutes(s) { var p = String(s || '').split(':'); return (+p[0] || 0) * 60 + (+p[1] || 0); }
  function clock(h, mi) { return (h % 12 || 12) + ':' + pad(mi) + NB + (h < 12 ? 'am' : 'pm'); }
  function hourText(m) { return (Math.floor(m / 60) % 12 || 12) + (m % 60 ? ':' + pad(m % 60) : '') + NB + (m < 720 ? 'am' : 'pm'); }
  function clock24(v) { var p = String(v || '').split(':'); return p.length > 1 ? clock(+p[0], +p[1]) : ''; }
  var TZ = '';
  try { TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { TZ = ''; }
  var AWAY = !!TZ && TZ !== 'Asia/Kolkata' && TZ !== 'Asia/Calcutta';
  var yourFmt = null;
  if (AWAY) { try { yourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true, weekday: 'short' }); } catch (e) { AWAY = false; } }
  function yourTime(ms) {
    var p = {};
    yourFmt.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    var t = (+p.hour || 12) + ':' + p.minute + NB + String(p.dayPeriod || '').toLowerCase().replace(/\./g, '');
    return WDS[ist(ms).wd] === p.weekday ? t : p.weekday + ' ' + t;
  }
  function whenShort(ms) { var t = ist(ms); return WDS[t.wd] + ' ' + t.d + ' ' + MONS[t.mo] + ', ' + clock(t.h, t.mi); }
  function whenLong(ms, year) { var t = ist(ms); return WD[t.wd] + ' ' + t.d + ' ' + MON[t.mo] + (year ? ' ' + t.y : '') + ', ' + clock(t.h, t.mi) + ' (Indian time)'; }
  function isoIST(ms) { var t = ist(ms); return t.y + '-' + pad(t.mo + 1) + '-' + pad(t.d) + 'T' + pad(t.h) + ':' + pad(t.mi) + ':00+05:30'; }
  function dateText(y, m, d) { return d + ' ' + MONS[m - 1] + ' ' + y; }
  function isoDateText(v) { var p = String(v || '').split('-'); return p.length === 3 ? dateText(+p[0], +p[1], +p[2]) : ''; }

  /* ---------- 4. State ------------------------------------------------------------------------------------------------- */
  var steps = [1, 2, 3, 4, 5, 6].map(function (n) { return byId('bk-step-' + n); });     // step 2 is missing while it is joined to 3
  var JOINED = !steps[1], ORDER = [1, 2, 3, 4, 5, 6].filter(function (n) { return steps[n - 1]; });
  function place(n) { return ORDER.indexOf(n) + 1; }      // where a step stands for the visitor, and its planet on the seal
  var seal = $('.bk-seal'), strip = $('.bk-strip'), done = byId('bk-done');
  var st = { open: 1, done: JOINED ? { 2: true } : {}, r: null, day: '', part: '', slot: 0, verified: '', members: 0, mseq: 0, confirmed: false, paying: false, retried: false, ref: '', checkedTaken: false };
  var FORMAT_NAME = { phone: 'Phone call', video: 'Video call', 'in-person': 'In person' };
  function langText() { var i = document.querySelector('[name="language"]:checked'); return i ? i.getAttribute('data-say') : ''; }
  var WHOSE = {     // the readings that ask "Whose chart should Vinay read?": [label, what 2.0 receives]
    'birth-chart': { a: ['Mine', 'self'], b: ['Someone else’s (a parent, a child or another family member)', 'other'] },
    'career-and-money': { a: ['Mine', 'self'], b: ['Someone else’s (a parent, a child or another family member)', 'other'] },
    'children-and-family': { a: ['My child’s', 'other'], b: ['Mine and my family’s', 'self'] }
  };
  var DOT = { ink: 'ink', charcoal: 'char', saffron: 'saff', sand: 'sand' };
  function dotOf(r) { return DOT[r && r.planet && r.planet.colour] || 'ink'; }
  function office() { var o = S.office || {}; return [o.line1, o.line2].filter(Boolean).join(', '); }
  function waHref() { return 'https://wa.me/' + (S.whatsapp || '') + (S.waText ? '?text=' + encodeURIComponent(S.waText) : ''); }
  // The ways to reach Vinay that are on: the public block leaves out a switched-off channel (the number while calls and
  // WhatsApp are both off, the email while email is off), so every line is worded from what is there.
  function phoneText() { return (S.phoneDisplay || '').replace(/\u00a0/g, ' '); }
  function reachText() {               // "+91 98765 43210 or vinay@…", or one of them, or '' when neither is on
    return [(on('call') || WA) ? phoneText() : '', on('email') ? (S.email || '') : ''].filter(Boolean).join(' or ');
  }

  /* ---------- 5. Step 1: the readings ----------------------------------------------------------------------------------- */
  function src(base, kind) { return '/img/readings/' + base + kind; }
  function renderReadings() {
    $('#bk-readings').innerHTML = LIST.map(function (r) {
      var b = r.picture.base;
      return '<label class="bk-rd" data-slug="' + r.slug + '">' +
        '<input type="radio" name="reading" id="bk-r-' + r.slug + '" value="' + r.slug + '" required aria-describedby="bk-reading-err">' +
        '<picture class="bk-rd__thumb"><source type="image/avif" srcset="' + src(b, '-thumb-160w.avif') + '"><img src="' + src(b, '-thumb-160w.webp') + '" alt="" width="48" height="48" decoding="async"></picture>' +
        '<span class="bk-rd__text"><span class="bk-rd__name">' + r.name + '</span><span class="bk-rd__meta">' + (FEES ? r.fee_length_short : r.length_short) + '</span></span>' +
        '<span class="bk-rd__ring" aria-hidden="true"><span class="bk-ldot bk-ldot--' + dotOf(r) + '"></span></span></label>';
    }).join('');
  }
  // The picture beside the list: the chosen reading's; until one is chosen, the birth chart's (or the one pointed at),
  // with its name, so the panel shows at once what a reading covers. Choosing nothing for the visitor.
  function showPick(chosen, pointed) {
    var r = chosen || pointed || find('birth-chart') || LIST[0];
    if (!r) return;
    var fig = $('.bk-pick'), pics = $('.bk-pick__pics'), cap = $('.bk-pick__cap'), lede = $('.bk-pick__lede'), name = $('.bk-pick__name');
    fig.classList.toggle('is-preview', !chosen);
    cap.hidden = !chosen; name.hidden = !!chosen; lede.hidden = false;
    name.innerHTML = r.name;
    var cur = pics.querySelector('picture:not(.is-leaving)');
    if (cur && cur.getAttribute('data-slug') === r.slug) return;
    var b = r.picture.base, sizes = '(max-width: 1199px) 96px, 240px';
    pics.insertAdjacentHTML('beforeend', '<picture data-slug="' + r.slug + '"><source type="image/avif" srcset="' + src(b, '-480w.avif') + ' 480w, ' + src(b, '-960w.avif') + ' 960w" sizes="' + sizes + '">' +
      '<img src="' + src(b, '-480w.webp') + '" srcset="' + src(b, '-480w.webp') + ' 480w, ' + src(b, '-960w.webp') + ' 960w" sizes="' + sizes + '" alt="' + esc(r.picture.alt) + '" width="480" height="600" decoding="async"></picture>');
    var nu = pics.lastElementChild;
    if (cur) {
      cur.classList.add('is-leaving');
      if (!mqReduce.matches) { nu.style.opacity = '0'; requestAnimationFrame(function () { requestAnimationFrame(function () { nu.style.opacity = ''; }); }); }
      setTimeout(function () { if (cur.parentNode) cur.remove(); }, mqReduce.matches ? 0 : 320);
    }
    $('.bk-pick__planet').className = 'bk-pick__planet bk-ldot bk-ldot--' + dotOf(r);
    $('.bk-pick__caption').innerHTML = r.planet.caption_html || esc(r.planet.caption);
    lede.innerHTML = r.lede;
  }
  // Choosing a different reading clears only what no longer fits it
  function variantOf(r) { var s = r && r.slug; return s === 'marriage-matching' ? 'match' : s === 'muhurat' ? 'muhurat' : s === 'one-question' ? 'question' : s === 'children-and-family' ? 'family' : 'birth'; }
  function setReading(r) {
    var old = st.r;
    st.r = r;
    showPick(r);
    if (old && r && old.slug !== r.slug) {
      var f = checked('format');
      if (f && r.formats.indexOf(f) < 0) { $$('input[name="format"]').forEach(function (i) { i.checked = false; }); st.done[2] = false; }
      if (WHOSE[old.slug] !== WHOSE[r.slug] && (OTHERS && (WHOSE[old.slug] || WHOSE[r.slug]))) {
        $$('input[name="whose"]').forEach(function (i) { i.checked = false; });
        if (WHOSE[r.slug]) st.done[4] = false;
      }
      if (variantOf(old) !== variantOf(r)) st.done[5] = false;
      st.slot = 0; st.day = ''; st.done[3] = false;      // each reading has its own free times
    }
    $('[data-note="reading-off"]').hidden = true;
    renderFormats(); renderWhose(); renderStep5(); updateSummary();
  }

  /* ---------- 6. Step 2: ways to talk -------------------------------------------------------------------------------------- */
  function renderFormats() {
    var r = st.r, avail = [];
    $$('.bk-card').forEach(function (c) {
      var f = c.getAttribute('data-format'), ok = !!r && r.formats.indexOf(f) >= 0 && formatOn(f), input = c.querySelector('input');
      c.hidden = !ok; input.disabled = !ok;
      if (!ok) input.checked = false; else avail.push(input);
    });
    if (avail.length === 1) avail[0].checked = true;
  }
  function talkText() { return [FORMAT_NAME[checked('format')], langText()].filter(Boolean).join(NB + '· '); }

  /* ---------- 7. Step 3: days and times ----------------------------------------------------------------------------------
     The free times are the booking system's (its whole window for the chosen reading in one answer, kept for a minute):
     a day is "No readings" when Vinay is not reading that day, "No times left" when every time is taken or past. Each
     time chip is one of the answer's free starts, in Indian time. Continue asks that day again, so a time just taken is
     caught before the details.
     Two notices: the booking system keeps the one for the day; a night time (the public block's booking.night, from
     src/data/site-content.json) needs its own, longer one, so a night time that begins sooner than that is left out
     here (takeTimes). A window long enough to be hard to scan is shown one part of the day at a time. */
  var TIMES = { slug: '', at: 0, loading: null, days: [], promise: '', error: '' };
  function toSlot(s) { var ms = Date.parse(s.starts_at), t = ist(ms); return { ms: ms, h: t.h, mi: t.mi, state: 'free', at: s.starts_at }; }
  function toDay(d) {
    var p = d.date.split('-'), y = +p[0], mo = +p[1] - 1, dd = +p[2];
    return takeTimes({ y: y, mo: mo, d: dd, wd: new Date(Date.UTC(y, mo, dd)).getUTCDay(), key: d.date, works: d.day !== 'off' }, d.slots);
  }
  var NIGHT = B.night || null, DUSK = minutes(NIGHT ? NIGHT.from : '22:00'), DAWN = minutes(NIGHT ? NIGHT.to : '06:00');
  function partOf(s) {
    var m = s.h * 60 + s.mi;
    return m < DAWN || m >= DUSK ? 'night' : m < 720 ? 'morning' : m < 1020 ? 'afternoon' : 'evening';
  }
  function takeTimes(day, times) {
    var all = times.map(toSlot), from = Date.now() + (NIGHT ? NIGHT.notice_hours * 3600000 : 0);
    day.slots = all.filter(function (s) { return !NIGHT || partOf(s) !== 'night' || s.ms >= from; });
    day.nightSoon = day.slots.length < all.length;       // some night times are left out: they are too soon
    return day;
  }
  function fresh() { return !!st.r && TIMES.slug === st.r.slug && !TIMES.error && !TIMES.loading && Date.now() - TIMES.at < 60000; }
  // The window, a week at a time: open day and night, three weeks of times are more than the booking client takes in one answer.
  function weeks() {
    var t = ist(Date.now()), left = B.horizonDays || 21, out = [];
    for (var n = 0; left > 0; n += 7, left -= 7) {
      var d = new Date(Date.UTC(t.y, t.mo, t.d + n));
      out.push({ from: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()), days: Math.min(7, left) });
    }
    return out;
  }
  function loadTimes() {
    var slug = st.r.slug;
    if (TIMES.loading && TIMES.slug === slug) return TIMES.loading;
    TIMES.slug = slug; TIMES.error = ''; TIMES.days = [];
    var p = client().then(function (c) { return Promise.all(weeks().map(function (w) { return c.booking.times({ service_id: slug, from: w.from, days: w.days }); })); })
      .then(function (all) {
        if (TIMES.slug !== slug) return;
        TIMES.at = Date.now(); TIMES.promise = all[all.length - 1].promise;
        TIMES.days = all.reduce(function (days, ans) { return days.concat(ans.days.map(toDay)); }, []);
      }, function (e) { if (TIMES.slug === slug) TIMES.error = kindOf(e); })
      .then(function () { if (TIMES.loading === p) TIMES.loading = null; });
    TIMES.loading = p;
    return p;
  }
  function dayOf(key) { for (var i = 0; i < TIMES.days.length; i++) if (TIMES.days[i].key === key) return TIMES.days[i]; return null; }
  function slotsOf(day) { return day ? day.slots : []; }
  function freeIn(day) { return slotsOf(day).length; }
  var PARTS = [['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['night', 'Night']];
  function longDays() { return TIMES.days.some(function (d) { return freeIn(d) > 20; }); }
  function slotsIn(day, part) { return slotsOf(day).filter(function (s) { return partOf(s) === part; }); }
  // The part shown: the chosen time's; else the one last looked at, if it still has times; else the day's first with any.
  function partFor(day) {
    var hit = st.slot && slotAt(st.slot);
    if (hit) return partOf(hit);
    if (st.part && (slotsIn(day, st.part).length || (st.part === 'night' && day.nightSoon))) return st.part;
    for (var i = 0; i < PARTS.length; i++) if (slotsIn(day, PARTS[i][0]).length) return PARTS[i][0];
    return 'night';
  }
  function slotAt(ms) {
    var t = ist(ms), day = dayOf(t.y + '-' + pad(t.mo + 1) + '-' + pad(t.d));
    var hit = slotsOf(day).filter(function (s) { return s.ms === ms; });
    return hit.length ? hit[0] : null;
  }
  function stepError(n, kind) {
    var box = steps[n - 1].querySelector('.bk-errors');
    var text = kind === 'closed' ? closedText() : kind === 'ratelimit' ? REFUSAL.ratelimit : 'We can’t show the free times at the moment. Please try again in a few minutes.';
    box.innerHTML = '<p class="bk-errors__h">' + ERR_ICON + esc(text) + '</p>' +
      (kind === 'closed' ? (WA ? '<p><a class="btn btn--ghost btn--sm" href="' + esc(waHref()) + '" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#i-whatsapp-logo"/></svg>Chat on WhatsApp</a></p>' : '')
        : '<p><button type="button" class="btn btn--primary btn--sm" data-times-again>Try again</button></p>');
    box.hidden = false;
    say(text);
  }
  function renderDays() {
    if (!st.r) return;
    var box = steps[2].querySelector('.bk-errors');
    box.hidden = true; box.innerHTML = '';
    if (!fresh()) {
      if (TIMES.error && TIMES.slug === st.r.slug && !TIMES.loading) {
        $('#bk-days').innerHTML = ''; byId('bk-times').innerHTML = ''; byId('bk-loading').hidden = true;
        byId('bk-nofree').hidden = true; $('.bk-when').hidden = true;
        $('[data-continue="3"]').closest('.bk-step__foot').hidden = true;
        stepError(3, TIMES.error);
        TIMES.slug = '';                                   // the next opening of this step asks again
        return;
      }
      $('.bk-when').hidden = false; byId('bk-nofree').hidden = true;
      $('#bk-days').innerHTML = '';
      renderTimes(true);
      loadTimes().then(function () { if (st.open === 3 && !st.confirmed) renderDays(); });
      return;
    }
    var any = false;
    $('#bk-days').innerHTML = TIMES.days.map(function (day) {
      var free = freeIn(day); if (free) any = true;
      var note = !day.works ? 'No readings' : (free ? MONS[day.mo] : 'No times left');
      return '<label class="bk-day"><input type="radio" name="day" value="' + day.key + '"' + (free ? '' : ' disabled') + '>' +
        '<span class="bk-day__face"><span class="bk-day__wd">' + WDS[day.wd] + '</span><span class="bk-day__d">' + day.d + '</span><span class="bk-day__m">' + note + '</span></span></label>';
    }).join('');
    byId('bk-nofree').hidden = any;
    $('.bk-when').hidden = !any;
    $('[data-continue="3"]').closest('.bk-step__foot').hidden = !any;
    if (!any) { st.day = ''; st.slot = 0; return; }
    var keep = st.slot ? ist(st.slot) : null, want = keep ? keep.y + '-' + pad(keep.mo + 1) + '-' + pad(keep.d) : st.day;
    var input = want && $('#bk-days input[value="' + want + '"]:not(:disabled)');
    if (!input) { input = $('#bk-days input:not(:disabled)'); st.slot = 0; }
    input.checked = true; st.day = input.value;
    keepInView(input.parentNode);
    renderTimes(false);
    byId('bk-tz').hidden = !AWAY;
    if (AWAY) byId('bk-tz').textContent = 'Indian time, with your own time below it (' + TZ.split('/').pop().replace(/_/g, ' ') + ').';
    byId('bk-length').textContent = 'Your reading lasts ' + plain(st.r.length) + '.';
  }
  function keepInView(chip, gently) {
    var box = byId('bk-days');
    if (!chip || !box) return;
    var left = Math.max(0, chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2);
    if (gently && box.scrollTo) box.scrollTo({ left: left, behavior: mqReduce.matches ? 'auto' : 'smooth' }); else box.scrollLeft = left;
    navState();
  }
  function navState() {
    var box = byId('bk-days'), max = box.scrollWidth - box.clientWidth - 2;
    $$('[data-days]').forEach(function (b) { b.disabled = +b.getAttribute('data-days') < 0 ? box.scrollLeft <= 2 : box.scrollLeft >= max; });
  }
  function renderTimes(loading) {
    var box = byId('bk-times'), day = dayOf(st.day);
    if (loading || CHECK === 'loading') {
      box.innerHTML = new Array(7).join('<span class="bk-time--ghost" aria-hidden="true"></span>');
      box.setAttribute('aria-busy', 'true');
      byId('bk-loading').hidden = false;
      say('Finding free times…');
      return;
    }
    byId('bk-loading').hidden = true;
    box.removeAttribute('aria-busy');
    var parts = byId('bk-parts'), soon = byId('bk-soon');
    if (!day) { box.innerHTML = ''; parts.hidden = soon.hidden = true; return; }
    box.classList.toggle('is-away', AWAY);
    if (st.slot && !slotAt(st.slot)) st.slot = 0;
    var split = longDays(), part = split ? partFor(day) : '', list = split ? slotsIn(day, part) : slotsOf(day);
    parts.hidden = !split;
    if (split) {
      parts.innerHTML = PARTS.map(function (p) {
        var some = slotsIn(day, p[0]).length || (p[0] === 'night' && day.nightSoon);
        return '<button type="button" class="chip bk-part" data-part="' + p[0] + '" aria-pressed="' + (p[0] === part) + '"' + (some ? '' : ' disabled') + '>' + p[1] + '</button>';
      }).join('');
    }
    soon.hidden = !(day.nightSoon && (!split || part === 'night'));
    if (!soon.hidden) soon.textContent = 'Night times (' + hourText(DUSK) + ' to ' + hourText(DAWN) + ') need ' + NIGHT.notice_hours + NB + 'hours’ notice.' + (list.length ? '' : ' Please choose a later day.');
    // A night belongs to two dates: its early hours and its late hours are named apart, each with the day it falls on.
    var early = list.filter(function (s) { return s.h * 60 + s.mi < DAWN; }).length, headed = part === 'night';
    function head(i) {
      if (!headed || (i !== 0 && i !== early)) return '';
      return '<p class="bk-times__h">' + (i < early ? 'Early ' + WD[day.wd] + ', before ' + hourText(DAWN) : 'Late ' + WD[day.wd] + ', from ' + hourText(DUSK)) + '</p>';
    }
    box.innerHTML = list.map(function (s, i) {
      var sub = AWAY ? yourTime(s.ms) + '<span class="visually-hidden"> your time</span>' : '';
      return head(i) + '<label class="bk-time"><input type="radio" name="slot" id="bk-t-' + s.ms + '" value="' + s.ms + '" required aria-describedby="bk-time-err"' +
        (s.ms === st.slot ? ' checked' : '') + '><span class="bk-time__face"><span class="bk-time__t">' + clock(s.h, s.mi) + '</span>' +
        (sub ? '<span class="bk-time__s">' + sub + '</span>' : '') + '</span></label>';
    }).join('');
  }
  // Continue on step 3: the chosen day is asked again; a time taken meanwhile is caught here. If the question itself
  // cannot be answered, the visitor goes on (the booking is checked again when it is made).
  function checkDay() {
    var b = $('[data-continue="3"]'), slug = st.r.slug, key = st.day, ms = st.slot;
    b.setAttribute('aria-busy', 'true'); b.classList.add('is-loading');
    client().then(function (c) { return c.booking.day({ service_id: slug, day: key }); }).then(function (ans) {
      var day = dayOf(key);
      TIMES.promise = ans.promise;
      if (day) takeTimes(day, ans.slots);
      if (!slotAt(ms)) { timeTaken(); return; }
      complete(3);
    }, function (e) {
      var kind = kindOf(e);
      if (kind === 'closed') { stepError(3, kind); return; }
      complete(3);
    }).then(function () { b.removeAttribute('aria-busy'); b.classList.remove('is-loading'); });
  }

  /* ---------- 8. Step 4: your details and the mobile code ------------------------------------------------------------------- */
  function whoseConf() { return OTHERS && st.r ? WHOSE[st.r.slug] || null : null; }
  function whose() { var c = whoseConf(); if (!c) return 'self'; var v = checked('whose'); return v ? c[v][1] : ''; }
  function isFamily() { return !!st.r && st.r.slug === 'children-and-family'; }
  function renderWhose() {
    var c = whoseConf();
    setHidden(byId('bk-whose'), !c);
    if (c) { $('[data-whose-label="a"]').textContent = c.a[0]; $('[data-whose-label="b"]').textContent = c.b[0]; }
    updateOther();
  }
  function updateOther() {
    var other = whose() === 'other', minor = checked('minor');
    setHidden(byId('bk-other'), !other);
    $('[data-their-label]').textContent = isFamily() ? 'Your child’s name' : 'Their name';
    $('[data-minor-label]').textContent = isFamily() ? 'Is your child under 18?' : 'Is this person under 18?';
    setBox(byId('bk-box-adult'), other && minor === 'no');
    setBox(byId('bk-box-child'), other && minor === 'yes');
  }
  // The number and its country code (its own box, 91 filled in). A number typed or pasted with its own "+" (or "00")
  // carries its code and is read whole; "+91 …" and "0091 …" move the 91 into the code box (see the input handler).
  function ccNow() { var c = String(val('bk-cc')).replace(/\D/g, ''); return c || '91'; }
  function phoneE164(v, cc) {
    var s = String(v || '').trim();
    if (!s || /[^\d\s\-+().]/.test(s) || s.lastIndexOf('+') > 0) return '';
    var d = s.replace(/\D/g, '');
    if (s.charAt(0) === '+' || /^00/.test(d)) {
      if (s.charAt(0) !== '+') d = d.slice(2);
      if (/^91/.test(d)) return /^91[6-9]\d{9}$/.test(d) ? '+' + d : '';
      return d.length >= 8 && d.length <= 15 ? '+' + d : '';
    }
    cc = String(cc == null ? '91' : cc).replace(/\D/g, '') || '91';
    if (cc === '91') {
      if (/^0[6-9]\d{9}$/.test(d)) d = d.slice(1);
      if (/^91[6-9]\d{9}$/.test(d)) d = d.slice(2);
      return /^[6-9]\d{9}$/.test(d) ? '+91' + d : '';
    }
    d = d.replace(/^0/, '');                            // a trunk 0 is not dialled after a country code
    return d.length >= 6 && (cc + d).length >= 8 && (cc + d).length <= 15 ? '+' + cc + d : '';
  }
  function phoneNow() { return phoneE164(val('bk-phone'), ccNow()); }
  function phoneShow() {
    var e = phoneNow(), v = val('bk-phone');
    if (/^\+91\d{10}$/.test(e)) return '+91' + NB + e.slice(3, 8) + NB + e.slice(8);
    if (!e) return v;
    return (v.charAt(0) === '+' ? v : '+' + ccNow() + ' ' + v).replace(/\s+/g, NB);   // other countries: as the visitor typed it
  }
  function phoneMsg() {
    var v = val('bk-phone'), d = v.replace(/\D/g, '');
    if (!v) return 'Please enter your mobile number.';
    if (ccNow() === '91' && v.charAt(0) !== '+' && !/^00/.test(d)) return 'Please enter a 10-digit mobile number, for example 98765 43210.';
    return 'Please check the number.';
  }
  var resendT = 0;
  function startResend(seconds) {
    var b = $('[data-resend]'), left = seconds == null ? 30 : seconds;
    clearInterval(resendT);
    function tick() {
      if (left <= 0) { clearInterval(resendT); b.setAttribute('aria-disabled', 'false'); b.textContent = 'Send a new code'; return; }
      b.setAttribute('aria-disabled', 'true'); b.textContent = 'Send a new code in ' + Math.floor(left / 60) + ':' + pad(left % 60); left--;
    }
    tick(); resendT = setInterval(tick, 1000);
  }
  // The mobile code (only while the booking system asks for it): Cloudflare's check, then the code by SMS.
  var CODE_WORDS = {
    code_wrong: 'That code isn’t right. Please check it and try again.',
    code_expired: 'That code has expired. Please ask for a new one.',
    code_tries_used: 'Too many tries. Please ask for a new code in a few minutes.',
    code_sends_used: 'We’ve sent several codes already. Please try again in a few minutes.',
    code_wait: 'Please wait a moment before asking for a new code.',
    code_unavailable: 'We couldn’t send the code just now. Please try again in a few minutes.'
  };
  function codeTrouble(e) {
    var c = checkFor(byId('bk-otp'));
    c.ok = false; c.msg = (e && CODE_WORDS[e.code]) || CODE_WORDS.code_unavailable;
    paint(c, true); say(c.msg);
  }
  function sendCode() {
    var phone = phoneNow();
    st.pc = null;
    var c0;
    return client().then(function (c) { c0 = c; return c.booking.context(); }).then(function () {   // the code needs the checkout's cookie
      st.pc = c0.phoneCode();
      return c0.turnstile($('[data-turnstile="code"]'), 'phone_code');
    }).then(function (token) {
      return st.pc.start({ phone: phone, language: 'en', turnstile_token: token });
    });
  }
  function openCode(fromHistory) {
    var shown = phoneShow(), b = $('[data-continue="4"]');
    b.classList.add('is-loading'); b.setAttribute('aria-busy', 'true');
    sendCode().then(function (ans) {
      $('[data-bk="phone-show"]').textContent = shown;
      byId('bk-otp').value = '';
      paintClear(byId('bk-otp'));
      byId('bk-code').hidden = false;
      $('[data-foot="4"]').hidden = true;
      var d = $('.bk-details'); d.inert = true; d.classList.add('is-paused');
      startResend(Math.max(0, Math.round((Date.parse(ans.resend_at) - Date.now()) / 1000)));
      say('We’ve sent a 6-digit code to ' + shown + '.');
      if (!fromHistory) remember({ code: 1 });
      setTimeout(function () { byId('bk-otp').focus(); }, 60);
    }, function (e) {
      var kind = kindOf(e);
      if (kind === 'closed') { refuse('closed'); return; }
      var c = checkInput(byId('bk-phone'));
      c.ok = false; c.msg = (e && CODE_WORDS[e.code]) || CODE_WORDS.code_unavailable;
      paint(c, true); summary(4, [c]);
    }).then(function () { b.classList.remove('is-loading'); b.removeAttribute('aria-busy'); });
  }
  function codeOpen() { return !byId('bk-code').hidden; }
  function closeCode(toPhone) {
    if (!codeOpen()) return;
    clearInterval(resendT);
    byId('bk-code').hidden = true;
    $('[data-foot="4"]').hidden = false;
    var d = $('.bk-details'); d.inert = false; d.classList.remove('is-paused');
    if (toPhone) byId('bk-phone').focus();
  }
  function confirmCode() {
    var c = checkFor(byId('bk-otp'));
    paint(c, true);
    if (!c.ok || !st.pc || st.checking) { if (!c.ok) byId('bk-otp').focus(); return; }
    st.checking = true;
    st.pc.check(val('bk-otp')).then(function (ans) {
      st.grant = ans.grant;
      st.verified = phoneNow();
      closeCode(false);
      complete(4);
    }, codeTrouble).then(function () { st.checking = false; });
  }
  function resendCode() {
    if (!st.pc) return;
    st.pc.resend().then(function (ans) {
      startResend(Math.max(0, Math.round((Date.parse(ans.resend_at) - Date.now()) / 1000)));
      say('We’ve sent a new code to ' + phoneShow() + '.'); byId('bk-otp').focus();
    }, codeTrouble);
  }

  /* ---------- 9. Step 5: birth details, the occasion, the question ------------------------------------------------------------ */
  function birthGroup(prefix, optional) {
    var wrap = document.createElement('div');
    wrap.innerHTML = byId('bk-tpl-birth').innerHTML.replace(/__P__/g, prefix);
    var g = wrap.firstElementChild;
    if (optional) { g.setAttribute('data-optional', ''); $$('[required]', g).forEach(function (i) { i.removeAttribute('required'); }); $$('.bk-req', g).forEach(function (x) { x.remove(); }); }
    return g;
  }
  function setBday(prefix, own) {
    ['dd', 'mm', 'yy'].forEach(function (k, i) {
      var el = byId(prefix + '-' + k);
      if (el) el.setAttribute('autocomplete', own ? ['bday-day', 'bday-month', 'bday-year'][i] : 'off');
    });
  }
  function head5() {
    var v = variantOf(st.r);
    if (!BIRTH && (v === 'birth' || v === 'family' || v === 'match')) return 'Anything to add?';
    return { birth: 'Birth details', family: 'Birth details', match: 'Both people’s birth details', muhurat: 'About the occasion', question: 'Your question' }[v];
  }
  function mainLegend() {
    var who = whose(), name = val('bk-their-name');
    if (who === 'other') return name ? name + '’s birth details' : (isFamily() ? 'Your child’s birth details' : 'Their birth details');
    return 'Your birth details';
  }
  function renderStep5() {
    var v = variantOf(st.r), nb = !BIRTH;
    var show = { birth: !nb && (v === 'birth' || v === 'family'), family: !nb && v === 'family' && OTHERS, match: !nb && v === 'match',
      muhurat: v === 'muhurat', question: v === 'question', nobirth: nb && (v === 'birth' || v === 'family' || v === 'match') };
    $$('[data-variant]', steps[4]).forEach(function (el) { setHidden(el, !show[el.getAttribute('data-variant')]); });
    var more = $('[data-needs-birth]'); if (more) more.hidden = nb;
    var legend = $('[data-legend="main"]');
    legend.textContent = mainLegend();
    legend.classList.toggle('visually-hidden', v === 'birth' && whose() !== 'other');     // the step's own heading says it
    setBday('bk-main', whose() === 'self');
    $$('[data-oq-link]').forEach(function (el) { el.hidden = !readingOn('one-question') || (st.r && st.r.slug === 'one-question'); });
    var h = head5();
    $('[data-head="5"]').textContent = h;
    $('[data-head-copy="5"]').textContent = h.charAt(0).toLowerCase() + h.slice(1);
    updateFamilyBoxes();
  }
  function toggleRough(cb) {
    var box = cb.closest('.bk-tob'), rough = box.querySelector('.bk-rough'), parts = $$('[data-tob]', box);
    setHidden(rough, !cb.checked);
    parts.forEach(function (s) { s.disabled = cb.checked; if (cb.checked) s.value = ''; });
    if (cb.checked) paintClear(cb);
  }
  function tobOf(prefix) {     // the three choices as a 24-hour "HH:MM", or '' while any is missing
    var h = val(prefix + '-th'), m = val(prefix + '-tm'), p = val(prefix + '-tp');
    if (!h || !m || !p) return '';
    return pad((+h % 12) + (p === 'pm' ? 12 : 0)) + ':' + m;
  }
  function renumberMembers() {
    $$('.bk-member').forEach(function (m, i) { m.querySelector('.bk-person__h').textContent = 'Family member ' + (i + 1); });
    var add = $('[data-add-member]'); add.hidden = st.members >= 3;
  }
  function addMember() {
    if (st.members >= 3) return;
    var id = 'bk-m' + (++st.mseq), wrap = document.createElement('div');
    wrap.innerHTML = byId('bk-tpl-member').innerHTML.replace(/__P__/g, id);
    var m = wrap.firstElementChild;
    m.querySelector('[data-birth]').replaceWith(birthGroup(id + '-b'));
    byId('bk-members').appendChild(m);
    st.members++;
    renumberMembers(); updateFamilyBoxes();
    byId(id + '-name').focus();
  }
  function removeMember(m) {
    m.remove(); st.members--;
    renumberMembers(); updateFamilyBoxes();
    var add = $('[data-add-member]'); if (!add.hidden) add.focus(); else ($('.bk-member input') || add).focus();
    say('Family member removed.');
  }
  function updateFamilyBoxes() {
    var adult = false, minor = false;
    if (variantOf(st.r) === 'family' && BIRTH && OTHERS) {
      $$('.bk-member').forEach(function (m) { var v = (m.querySelector('[data-member-minor]:checked') || {}).value; if (v === 'no') adult = true; if (v === 'yes') minor = true; });
    }
    var covered = whose() === 'other' && checked('minor') === 'yes' && byId('bk-agree-child').checked;
    setBox(byId('bk-box-family'), adult);
    setBox(byId('bk-box-family-child'), minor && !covered);
  }
  function birthOf(prefix) {
    if (!byId(prefix + '-dob')) return null;
    var d = +val(prefix + '-dd'), m = +val(prefix + '-mm'), y = +val(prefix + '-yy');
    var unknown = byId(prefix + '-tobx').checked;
    return { has: !!(d && m && y), d: d, m: m, y: y, iso: (d && m && y) ? y + '-' + pad(m) + '-' + pad(d) : null,
      time: unknown ? '' : tobOf(prefix), unknown: unknown || !tobOf(prefix), rough: checked(prefix + '-rough'), place: val(prefix + '-pob') };
  }
  function timeBit(b) { return b.unknown ? 'time not known' + (b.rough && b.rough !== 'not known at all' ? ' (roughly: ' + b.rough + ')' : '') : clock24(b.time); }
  function birthBits(b) { return b ? [b.has ? dateText(b.y, b.m, b.d) : '', timeBit(b), b.place].filter(Boolean) : []; }
  function chartPrefix() {
    var v = variantOf(st.r);
    if (!BIRTH) return '';
    if (v === 'birth' || v === 'family') return 'bk-main';
    if (v === 'match') return 'bk-p1';
    if (v === 'muhurat') { var b = birthOf('bk-muh'); return b && (b.has || b.place) ? 'bk-muh' : ''; }
    return '';
  }

  /* ---------- 10. Checking a step ---------------------------------------------------------------------------------------------------- */
  function liveField(el) { return !!el && !el.closest('[hidden]') && !el.matches(':disabled'); }
  function errOf(el) { var box = el.closest('.bk-field, .bk-group'); return box ? box.querySelector(':scope > .bk-err') : null; }
  function result(box, ok, msg, inputs) { return { box: box, ok: ok, msg: msg, inputs: inputs, errEl: errOf(inputs[0]), focus: inputs.filter(liveField)[0] || inputs[0] }; }
  function todayIST() { var t = ist(Date.now()); return Date.UTC(t.y, t.mo, t.d); }
  // A birth date agrees with what was said about age: nobody under 18 books for themselves or is matched for marriage, and
  // the "under 18" answer decides which agreement is asked for. A few words when the two differ, else ''.
  function ageMsg(fs, y, m, d) {
    var t = ist(Date.now()), under = Date.UTC(y + 18, m - 1, d) > Date.UTC(t.y, t.mo, t.d);
    var member = fs.closest('.bk-member'), other = !member && whose() === 'other';
    if (fs.closest('[data-optional]')) return '';
    if (variantOf(st.r) === 'match') return under ? 'Marriage matching is for people aged 18 or over. Please check the date.' : '';
    if (!member && !other) return under ? 'You need to be 18 or older to book.' + (OTHERS ? ' A parent or guardian can book for you.' : '') : '';
    var said = member ? (member.querySelector('[data-member-minor]:checked') || {}).value : checked('minor');
    if (!said || (said === 'yes') === under) return '';
    return 'This date makes them ' + (under ? 'under 18' : '18 or over') + '. Please check it, or change your “under 18” answer' + (member ? '.' : ' in “Your details”.');
  }
  function checkDob(fs) {
    var ins = $$('input', fs), p = {};
    ins.forEach(function (i) { p[i.getAttribute('data-dob')] = i.value.trim(); });
    var optional = !!fs.closest('[data-optional]');
    if (optional && !p.d && !p.m && !p.y) return result(fs, true, '', ins);
    var d = +p.d, m = +p.m, y = +p.y, dt = new Date(Date.UTC(y, m - 1, d));
    var shape = /^\d{1,2}$/.test(p.d) && /^\d{1,2}$/.test(p.m) && /^\d{4}$/.test(p.y) && y >= 1900;
    var real = shape && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
    var msg = fs.getAttribute('data-err');
    if (shape && !real && m >= 1 && m <= 12 && d >= 1) msg = 'That date doesn’t exist. Please check the day and the month.';
    else if (real && dt.getTime() > todayIST()) msg = 'The date of birth can’t be later than today.';
    var past = real && dt.getTime() <= todayIST(), age = past ? ageMsg(fs, y, m, d) : '';
    return result(fs, past && !age, age || msg, ins);
  }
  function checkTob(box) {
    var parts = $$('[data-tob]', box), unknown = box.querySelector('[data-tob-unknown]').checked;
    var filled = parts.filter(function (s) { return s.value; }).length;
    var ok = unknown || filled === parts.length || (!filled && !!box.closest('[data-optional]'));
    return result(box, ok, box.getAttribute('data-err'), parts);
  }
  function checkRange(fs) {
    var a = byId('bk-from'), b = byId('bk-to'), ok = !!a.value && !!b.value, msg = fs.getAttribute('data-err');
    if (ok && b.value < a.value) { ok = false; msg = 'The “To” date needs to be after the “From” date.'; }
    return result(fs, ok, msg, [a, b]);
  }
  function checkRadios(g) {
    var rs = $$('input[type="radio"]', g).filter(liveField);
    return result(g, !rs.length || rs.some(function (r) { return r.checked; }), g.getAttribute('data-err'), rs.length ? rs : $$('input[type="radio"]', g));
  }
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function checkInput(el) {
    var v = String(el.value || '').trim(), kind = el.getAttribute('data-check'), ok = true;
    if (el.type === 'checkbox') ok = !el.required || el.checked;
    else if (kind === 'phone') ok = !!phoneNow();
    else if (kind === 'email') ok = v ? EMAIL.test(v) : !el.required;
    else if (kind === 'code') ok = /^\d{6}$/.test(v);
    else if (el.required) ok = v.length >= Math.max(1, +el.getAttribute('minlength') || 0);
    var msg = el.getAttribute('data-err');
    if (!ok && el.id === 'bk-question' && v) msg = 'Please write a little more (at least 10 characters).';
    if (!ok && kind === 'email' && !v) msg = 'Please enter your email.';
    if (kind === 'phone') { var tel = [byId('bk-phone')]; return result(el.closest('.bk-field'), ok, ok ? '' : phoneMsg(), tel); }
    return result(el.closest('.bk-field') || el, ok, msg, [el]);
  }
  function checkFor(el) {
    if (el.id === 'bk-cc') return checkInput(byId('bk-phone'));      // the code box is checked with its number
    var dob = el.closest('[data-check="dob"]'); if (dob) return checkDob(dob);
    var range = el.closest('#bk-range'); if (range) return checkRange(range);
    var tob = el.closest('[data-check="tob"]'); if (tob) return checkTob(tob);
    if (el.type === 'radio') { var g = el.closest('.bk-group[data-err]'); return g ? checkRadios(g) : null; }
    if (el.hasAttribute('data-err')) return checkInput(el);
    return null;
  }
  function checksIn(scope) {
    var seen = [], out = [];
    $$('input, select, textarea', scope).forEach(function (el) {
      if (!liveField(el)) return;
      var c = checkFor(el);
      if (!c || seen.indexOf(c.box) >= 0) return;
      seen.push(c.box); out.push(c);
    });
    return out;
  }
  function paint(c, showIt) {
    if (!c) return;
    var bad = !c.ok && showIt;
    c.inputs.forEach(function (i) { if (bad) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); });
    if (c.box.tagName === 'FIELDSET' && c.errEl) { if (bad) c.box.setAttribute('aria-describedby', ensureId(c.errEl)); else c.box.removeAttribute('aria-describedby'); }
    if (c.errEl) { c.errEl.hidden = !bad; c.errEl.innerHTML = bad ? ERR_ICON + '<span>' + esc(c.msg) + '</span>' : ''; }
  }
  function paintClear(el) { var c = checkFor(el); if (c) { c.ok = true; paint(c, false); } }
  function whoseField(c, many) {          // "First person: …", "Family member 2: …" when a step asks about several people
    var p = many && c.box.closest('.bk-person');
    if (!p) return '';
    var name = p.querySelector('.bk-person__h').textContent.replace(/’s birth details$/, '');
    return name + ': ';
  }
  // A failed Continue: each wrong field already shows its few words under its label; focus goes to the first, and its
  // error is read with it. A step's .bk-errors box is kept only for the booking system's "option" refusal.
  function summary(n, bad) {
    var box = steps[n - 1].querySelector('.bk-errors');
    box.hidden = true; box.innerHTML = '';
    if (!bad.length) return;
    var f = bad[0].focus, many = $$('.bk-person', steps[n - 1]).filter(function (p) { return !p.closest('[hidden]'); }).length > 1;
    say(bad.length > 1 ? 'Please check ' + bad.length + ' details. ' + whoseField(bad[0], many) + bad[0].msg : whoseField(bad[0], many) + bad[0].msg);
    f.focus({ preventScroll: true });
    bringIntoView(f.closest('.bk-field, .bk-group') || f);
  }
  function validateStep(n, showIt) {
    var cs = checksIn(steps[n - 1].querySelector('.bk-step__in'));
    var bad = cs.filter(function (c) { return !c.ok; });
    cs.forEach(function (c) { paint(c, showIt); });
    if (showIt) summary(n, bad);
    return !bad.length;
  }

  /* ---------- 11. Opening, folding and finishing steps ------------------------------------------------------------------------------- */
  function headText(n) { return $('[data-head="' + n + '"]').textContent; }
  function answer(n) {
    var r = st.r;
    if (n === 1) return r ? r.name + NB + '· ' + plain(FEES ? r.fee_length_short : r.length_short) : '';
    if (n === 2) return talkText();
    if (n === 3) return [st.slot ? whenShort(st.slot) + (AWAY ? ' (' + yourTime(st.slot) + ' your time)' : '') : '', JOINED ? langText() : ''].filter(Boolean).join(NB + '· ');
    if (n === 4) {
      var who = whose() === 'other' ? ' · for ' + val('bk-their-name') : '';
      return [val('bk-name'), phoneShow(val('bk-phone'))].filter(Boolean).join(NB + '· ') + who;
    }
    if (n === 5) {
      var v = variantOf(r), pre = chartPrefix();
      if (v === 'question') return val('bk-question').slice(0, 70) + (val('bk-question').length > 70 ? '…' : '');
      if (v === 'muhurat') return [val('bk-occasion'), val('bk-muh-city')].filter(Boolean).join(NB + '· ');
      if (v === 'match' && BIRTH) return [val('bk-p1-name'), val('bk-p2-name')].filter(Boolean).join(' and ');
      if (pre) return birthBits(birthOf(pre)).join(NB + '· ');
      return val('bk-notes') ? 'A note for Vinay' : 'Nothing to add';
    }
    return '';
  }
  function setAnswers() { ORDER.forEach(function (n) { if (n < 6) $('[data-ans="' + n + '"]').textContent = st.done[n] ? answer(n) : ''; }); }
  function prepare(n) {
    if (n === 2 || (n === 3 && JOINED)) renderFormats();
    if (n === 3) renderDays();
    if (n === 4) renderWhose();
    if (n === 5) renderStep5();
    if (n === 6) renderReview();
  }
  function openStep(n, opts) {
    opts = opts || {};
    if (n !== 4) closeCode(false);
    st.open = n;
    prepare(n);
    steps.forEach(function (sec, i) {
      if (!sec) return;
      var k = i + 1, state = k === n ? 'open' : (st.done[k] ? 'done' : 'todo');
      sec.setAttribute('data-state', state);
      sec.classList.toggle('is-done', !!st.done[k]);
      sec.querySelector('.bk-step__body').inert = state !== 'open';
      if (state !== 'open') { var a = sec.querySelector('.bk-alert'); if (a && !opts.keepAlert) a.hidden = true; }
    });
    setAnswers(); updateSeal(); updateStrip(); updateSummary();
    if (opts.focus) focusStep(n);
    if (opts.remember) remember({});
  }
  // The browser's history: one entry per step the visitor opens (and one for the code panel); the address never changes.
  // The code panel's entry is replaced (not added to) once the code is confirmed or asked again, so Back never lands on
  // a panel that is already finished.
  var depth = 0;
  function remember(extra) {
    if (!window.history || !history.pushState) return;
    var onCode = !!(history.state && history.state.code);
    var s = { bk: st.open, d: onCode ? depth : ++depth };
    if (extra && extra.code) s.code = 1;
    try { if (onCode) history.replaceState(s, ''); else history.pushState(s, ''); } catch (e) { if (!onCode) depth--; }
  }
  function firstTodo() { for (var k = 1; k <= 6; k++) if (!st.done[k]) return k; return 6; }
  window.addEventListener('popstate', function (e) {
    var s = e.state;
    if (!s || s.bk == null) return;
    if (st.confirmed) { if (history.go) history.go(-((s.d || 0) + 1)); return; }   // after the confirmation, Back leaves Book
    depth = s.d || 0;
    if (st.paying) return;
    var n = Math.min(+s.bk || 1, firstTodo()), toPhone = st.toPhone;
    st.toPhone = false;
    openStep(n, { focus: !toPhone });
    if (n === 4 && !s.code) closeCode(toPhone);
    if (n === 4 && s.code && !codeOpen() && st.verified !== phoneNow()) openCode(true);
  });
  function continueInView(n) {
    var b = $('[data-continue="' + n + '"]'); if (!b) return;
    var r = b.getBoundingClientRect(), over = r.bottom + 24 - window.innerHeight;
    if (over > 0) window.scrollBy({ top: over, behavior: mqReduce.matches ? 'auto' : 'smooth' });
  }
  function headerH() { var h = document.querySelector('.site-header'); return h ? h.offsetHeight : 84; }
  function bringIntoView(el) {
    var top = el.getBoundingClientRect().top, hh = headerH();
    if (top < hh + 12 || top > window.innerHeight * 0.55) window.scrollTo({ top: window.scrollY + top - hh - 24, behavior: mqReduce.matches ? 'auto' : 'smooth' });
  }
  function focusStep(n, target) {
    setTimeout(function () {
      var h = target || byId('bk-h-' + n);
      h.focus({ preventScroll: true });
      bringIntoView(target || steps[n - 1]);
    }, mqReduce.matches ? 0 : 300);
  }
  function nextOpen(n) {
    for (var k = n + 1; k <= 6; k++) if (!st.done[k]) return k;
    for (k = 1; k < n; k++) if (!st.done[k]) return k;
    return 6;
  }
  function glow(n) {
    $$('.bk-glow[data-n="' + place(n) + '"]').forEach(function (g) { g.classList.remove('is-on'); void g.getBoundingClientRect(); g.classList.add('is-on'); });
  }
  function complete(n) {
    st.done[n] = true;
    glow(n);
    var k = nextOpen(n);
    say('Step ' + place(n) + ' done. Step ' + place(k) + ': ' + headText(k) + '.');
    openStep(k, { focus: true, remember: true });
  }
  function next(n) {
    if (n === 1 && !st.r) { validateStep(1, true); return; }
    if (!validateStep(n, true)) return;
    if (n === 3) {
      if (!st.slot) { noTime(); return; }
      if (CHECK === 'taken' && !st.checkedTaken) { st.checkedTaken = true; timeTaken(); return; }
      checkDay();
      return;
    }
    if (n === 4 && CODE && st.verified !== phoneNow()) { openCode(); return; }
    if (n === 5) {
      var note = notesBlock();
      if (note.length > 4000) { var c = checkFor(byId('bk-notes')); c.ok = false; paint(c, true); summary(5, [c]); return; }
    }
    complete(n);
  }
  function noTime() {                                      // the part shown has no time to choose (a night that is too soon)
    var g = byId('bk-time'), shown = $('.bk-part[aria-pressed="true"]');
    var c = { box: g, ok: false, msg: g.getAttribute('data-err'), inputs: [], errEl: byId('bk-time-err'), focus: shown };
    paint(c, true); summary(3, [c]);
  }
  function timeTaken() {
    st.slot = 0; st.done[3] = false;
    openStep(3, { keepAlert: true });
    renderTimes(false);
    var a = $('[data-alert="taken"]'); a.hidden = false;
    focusStep(3, a);
  }

  /* ---------- 12. The seal, the strip and the summary ------------------------------------------------------------------------ */
  function updateSeal() {
    $$('.bk-pl').forEach(function (p) {
      var n = ORDER[+p.getAttribute('data-n') - 1], set = !!st.done[n] || st.confirmed;
      p.classList.toggle('is-set', set);
      p.classList.toggle('is-lifted', set && st.open === n && !st.confirmed);
    });
    $$('.bk-glow').forEach(function (g) { g.classList.toggle('is-here', +g.getAttribute('data-n') === place(st.open) && !st.done[st.open] && !st.confirmed); });
  }
  function updateStrip() {
    byId('bk-strip-text').textContent = st.confirmed ? 'Your reading is booked' : 'Step ' + place(st.open) + ' of ' + ORDER.length + NB + '· ' + headText(st.open);
  }
  function sumRow(key, text) { var row = $('[data-sum="' + key + '"]'); row.hidden = !text; row.querySelector('dd').textContent = text || ''; return !!text; }
  function updateSummary() {
    var any = false;
    any = sumRow('reading', st.r ? st.r.name_plain : '') || any;
    any = sumRow('talk', talkText()) || any;
    any = sumRow('when', st.slot ? whenShort(st.slot) : '') || any;
    any = sumRow('fee', FEES && st.r ? plain(st.r.fee) : '') || any;
    sumRow('ref', st.ref);
    $('.bk-sum').hidden = !any && !st.ref;
  }

  /* ---------- 13. Step 6: review, consent and Pay ---------------------------------------------------------------------------------------- */
  function whoseText() {
    var who = whose(), name = esc(val('bk-their-name')), minor = checked('minor') === 'yes';
    if (who === 'other') return isFamily() ? name + ' (your child)' : name + (minor ? ' (under 18)' : '');
    return isFamily() ? 'Yours and your family’s' : 'Yours';
  }
  function step5Rows() {
    var v = variantOf(st.r), rows = [];
    if (v === 'question') {
      rows.push(['Your question', esc(val('bk-question')) + (val('bk-q-city') ? '<span class="bk-sub">' + esc(val('bk-q-city')) + '</span>' : '')]);
    } else if (v === 'muhurat') {
      var dates = isoDateText(val('bk-from')) + ' to ' + isoDateText(val('bk-to'));
      rows.push(['The occasion', esc(val('bk-occasion')) + '<span class="bk-sub">' + dates + NB + '· ' + esc(val('bk-muh-city')) + '</span>']);
      var mb = BIRTH && birthOf('bk-muh');
      if (mb && (mb.has || mb.place)) rows.push(['Birth details', esc(birthBits(mb).join(NB + '· '))]);
    } else if (BIRTH && v === 'match') {
      rows.push(['First person', esc([val('bk-p1-name')].concat(birthBits(birthOf('bk-p1'))).join(NB + '· '))]);
      rows.push(['Second person', esc([val('bk-p2-name')].concat(birthBits(birthOf('bk-p2'))).join(NB + '· '))]);
    } else if (BIRTH) {
      var b = birthOf('bk-main'), line = birthBits(b);
      if (b && b.unknown) line[1] = 'Time not known' + (b.rough && b.rough !== 'not known at all' ? ' (roughly: ' + b.rough + ')' : '');
      rows.push(['Birth details', esc(line.join(NB + '· '))]);
      $$('.bk-member').forEach(function (m) {
        var id = m.id, minor = (m.querySelector('[data-member-minor]:checked') || {}).value === 'yes';
        rows.push(['Family member', esc([val(id + '-name'), minor ? 'under 18' : '18 or over'].concat(birthBits(birthOf(id + '-b'))).join(NB + '· '))]);
      });
    }
    if (val('bk-notes')) rows.push(['Notes', esc(val('bk-notes'))]);
    return rows;
  }
  function reviewRow(label, value, n, sr) {
    return '<div class="bk-review__row"><dt>' + label + '</dt><dd><span class="bk-review__v">' + value + '</span>' +
      (n ? '<button type="button" class="bk-change" data-change="' + n + '">Change<span class="visually-hidden"> ' + (sr || label.toLowerCase()) + '</span></button>' : '') + '</dd></div>';
  }
  function renderReview() {
    var r = st.r; if (!r) return;
    var rows = [];
    rows.push(reviewRow('Reading', r.name, 1));
    rows.push(reviewRow('Way to talk', esc(talkText()), JOINED ? 3 : 2));
    rows.push(reviewRow('Day and time', whenLong(st.slot, false) + (AWAY ? '<span class="bk-sub">' + yourTime(st.slot) + ' your time</span>' : ''), 3));
    rows.push(reviewRow('Length', r.length));
    if (whoseConf()) rows.push(reviewRow('Whose chart', whoseText(), 4));
    step5Rows().forEach(function (x) { rows.push(reviewRow(x[0], x[1], 5)); });
    var email = val('bk-email');
    rows.push(reviewRow('Your contact', esc(phoneShow()) + (email ? '<span class="bk-sub">' + esc(email) + '</span>' : ''), 4));
    byId('bk-review').innerHTML = rows.join('');
    $('[data-bk="total"]').textContent = plain(r.fee);
    $('[data-pay-label]').textContent = ONLINE ? 'Pay ' + plain(r.fee) : 'Confirm booking';
  }
  function setPaying(onOff) {
    var b = $('[data-pay]');
    st.paying = onOff;
    b.classList.toggle('is-loading', onOff);
    if (onOff) { b.setAttribute('aria-disabled', 'true'); b.setAttribute('aria-busy', 'true'); }
    else { b.removeAttribute('aria-disabled'); b.removeAttribute('aria-busy'); }
    $('[data-pay-label]').textContent = onOff ? (ONLINE ? 'Opening payment…' : 'Confirming your booking…') : (ONLINE ? 'Pay ' + plain(st.r.fee) : 'Confirm booking');
  }
  var REFUSAL = {
    promise_changed: 'The fee or the booking details changed while you were booking. Please check them again, then pay.',
    unavailable: 'We can’t take your booking at the moment. Please try again in a few minutes.',
    ratelimit: 'You’ve tried several times in a short while. Please wait a few minutes, then try again.',
    inprogress: 'This booking is already being paid in another window. Please finish it there, or try again in a few minutes.',
    payment: 'Your payment didn’t go through, and no money was taken. Please try again.'
  };
  function closedText() {
    return WA ? 'Online booking has just closed. Please message Vinay on WhatsApp and he’ll find a time for you.' : 'Online booking has just closed.' + (reachText() ? ' Please contact Vinay at ' + reachText() + '.' : '');
  }
  function refuse(kind) {
    var a = $('[data-alert="refusal"]'), text = a.querySelector('.bk-alert__text'), acts = a.querySelector('.bk-alert__actions');
    var pay = $('[data-pay]');
    acts.innerHTML = '';
    st.retried = true;
    if (kind === 'taken') { timeTaken(); return; }
    if (kind === 'option') {
      st.done[5] = false;
      openStep(5);
      var box = steps[4].querySelector('.bk-errors');
      box.innerHTML = '<p class="bk-errors__h">' + ERR_ICON + 'Something in this booking can no longer be chosen. Please check your details again.</p>';
      box.hidden = false; focusStep(5, box);
      return;
    }
    if (kind === 'code') { st.grant = ''; st.verified = ''; st.done[4] = false; openStep(4, { focus: true }); openCode(); return; }
    if (kind === 'closed') {
      text.textContent = closedText();
      if (WA) acts.innerHTML = '<a class="btn btn--ghost btn--sm" href="' + esc(waHref()) + '" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#i-whatsapp-logo"/></svg>Chat on WhatsApp</a>';
      pay.disabled = true;
    } else {
      text.textContent = REFUSAL[kind] || REFUSAL.unavailable;
      if (kind === 'unavailable' || kind === 'payment') acts.innerHTML = '<button type="button" class="btn btn--primary btn--sm" data-pay-again>Try again</button>';
      if (kind === 'promise_changed') { renderReview(); $('.bk-total__changed').hidden = false; }
      if (kind === 'ratelimit') { pay.disabled = true; setTimeout(function () { pay.disabled = false; }, 60000); }
    }
    a.hidden = false;
    focusStep(6, a);
  }
  // Pay (or, paid at the reading, Confirm booking): Cloudflare's check (or the mobile code's grant), then the booking
  // system's checkout. Its own module keeps the request until the outcome is known, so a lost answer is sent again as
  // the same booking, never as a second one.
  function proof(c) {
    if (CODE) return Promise.resolve({ phone_grant: st.grant });
    return c.turnstile($('[data-turnstile="book"]'), 'direct_booking').then(function (token) { return { turnstile_token: token }; });
  }
  function pay() {
    if (st.paying || st.confirmed || $('[data-pay]').disabled) return;
    $('[data-alert="refusal"]').hidden = true;
    if (!validateStep(6, true)) return;
    var form = buildRequest();
    if (form.notes.length > 4000) { openStep(5, { focus: true }); next(5); return; }
    setPaying(true);
    say(ONLINE ? 'Opening payment…' : 'Confirming your booking…');
    if (CHECK === 'paying') return;
    if (CHECK && !st.retried && CHECK !== 'nofree' && CHECK !== 'loading') { setTimeout(function () { setPaying(false); refuse(CHECK); }, 600); return; }
    var c0;
    client().then(function (c) { c0 = c; return c.booking.context(); }).then(function () { return proof(c0); }).then(function (p) {   // the checkout's cookie first
      return c0.booking.checkout(form, p);
    }).then(function (ans) {
      setPaying(false);
      if (ans.kind !== 'direct') { refuse('unavailable'); return; }
      c0.booking.settle(ans.credential);
      confirmBooking(ans.receipt);
    }, function (e) {
      setPaying(false);
      var kind = kindOf(e);
      if (kind === 'promise_changed' && e.promiseDigest) {
        TIMES.promise = e.promiseDigest;
        if (e.promise && typeof e.promise.amount_paise === 'number') st.r.fee = '₹' + groupIndian(e.promise.amount_paise / 100);
      }
      if (kind === 'inprogress' && c0) { recover(c0); return; }
      if (kind === 'taken') TIMES.slug = '';
      refuse(kind);
    });
  }
  // A booking already on its way from this browser (a reload, another tab): its outcome first.
  function recover(c) {
    var held = c.booking.inFlight();
    if (!held) { refuse('inprogress'); return; }
    c.booking.status(held).then(function (receipt) {
      if (receipt.appointment_state === 'confirmed') { c.booking.settle(held); confirmBooking(receipt); return; }
      if (receipt.appointment_state === 'cancelled' || receipt.appointment_state === 'expired') { c.booking.settle(held); refuse('unavailable'); return; }
      refuse('inprogress');
    }, function (e) {
      if (e && e.code === 'access_unavailable') { try { c.booking.settle(held); } catch (x) { /* another kept */ } refuse('unavailable'); return; }
      refuse('inprogress');
    });
  }
  function groupIndian(n) {
    var s = String(Math.round(n)), last = s.slice(-3), rest = s.slice(0, -3);
    return (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last;
  }

  /* ---------- 14. What the shared booking system 2.0 receives (format 3 checkout; built, never sent) ------------------------------------- */
  function notesBlock() {
    var blocks = [], v = variantOf(st.r), who = whose();
    blocks.push(['Way to talk: ' + (FORMAT_NAME[checked('format')] || ''), 'Language: ' + langText()]);
    var b1 = [], pre = chartPrefix(), chart = pre ? birthOf(pre) : null;
    if (who === 'other') {
      var minor = checked('minor') === 'yes';
      b1.push('Reading for: ' + val('bk-their-name') + ', ' + (minor ? 'under 18 (parent or guardian confirmed, 18 or older)' : '18 or over (they know and agree)'));
    }
    if (chart && chart.unknown) b1.push('Birth time: not known' + (chart.rough ? ' (roughly: ' + chart.rough + ')' : ''));
    blocks.push(b1);
    if (v === 'match' && BIRTH) {
      var b2 = [], p1 = val('bk-p1-name');
      if (p1 && p1.toLowerCase() !== val('bk-name').toLowerCase()) b2.push('First person: ' + p1);
      b2.push('Second person: ' + [val('bk-p2-name')].concat(birthBits(birthOf('bk-p2'))).join(' · '));
      b2.push('Agreement: the other person, or their family, shared these details for matching');
      blocks.push(b2);
    }
    if (v === 'family' && BIRTH && OTHERS) {
      var b3 = [], adult = false, kid = false;
      $$('.bk-member').forEach(function (m) {
        var minorM = (m.querySelector('[data-member-minor]:checked') || {}).value === 'yes';
        if (minorM) kid = true; else adult = true;
        b3.push('Family member: ' + [val(m.id + '-name'), minorM ? 'under 18' : '18 or over'].concat(birthBits(birthOf(m.id + '-b'))).join(' · '));
      });
      if (adult) b3.push('Agreement: these family members know and agree');
      if (kid) b3.push('Agreement: parent or guardian confirmed, 18 or older');
      blocks.push(b3);
    }
    if (v === 'muhurat') blocks.push(['Occasion: ' + val('bk-occasion'), 'Dates: ' + isoDateText(val('bk-from')) + ' to ' + isoDateText(val('bk-to')), 'City: ' + val('bk-muh-city')]);
    if (v === 'question') blocks.push(['Question: ' + val('bk-question')].concat(val('bk-q-city') ? ['City: ' + val('bk-q-city')] : []));
    if (val('bk-notes')) blocks.push(['Notes: ' + val('bk-notes')]);
    return blocks.filter(function (b) { return b.length; }).map(function (b) { return b.join('\n'); }).join('\n\n');
  }
  // The checkout form (the booking system's format 3): only the members that apply are sent; birth details only while
  // they are asked; the way to talk only for a reading the booking system offers in several ways.
  function buildRequest() {
    var who = whose(), pre = chartPrefix(), b = pre ? birthOf(pre) : null, email = val('bk-email');
    var slot = st.slot ? slotAt(st.slot) : null;
    var req = {
      full_name: val('bk-name'),
      phone: phoneNow(),
      email: email || null,
      service_id: st.r ? st.r.slug : '',
      starts_at: slot ? slot.at : (st.slot ? isoIST(st.slot) : ''),
      questions: 1,
      notes: notesBlock(),
      promise: TIMES.promise,
      booking_for: who || 'self',
      language: 'en'
    };
    if (BIRTH && b) {
      if (b.iso) req.birth_date = b.iso;
      if (!b.unknown && b.time) req.birth_time = b.time;
      if (b.place) req.birth_place = b.place.slice(0, 200);
    }
    if (req.booking_for === 'other') req.declaration = true;
    var f = checked('format');
    if (st.r && st.r.kinds > 1 && KIND[f]) req.meeting = KIND[f];
    return req;
  }
  window.GABook = { request: buildRequest };           // the checkout form as it would be sent now (for checks)

  /* ---------- 15. The confirmation --------------------------------------------------------------------------------------------------------- */
  var MEET = 'Vinay sends you the Google Meet link before the reading.';
  function talkRow(f, phone, email) {
    if (f === 'phone') return 'Phone call<span class="bk-sub">Vinay will call you on ' + esc(phone) + '.</span>';
    if (f === 'video') return 'Video call<span class="bk-sub">' + MEET + '</span>';
    var q = (S.office && S.office.mapsQuery) || office();
    return 'In person<span class="bk-sub">' + esc(office()) + '</span><span class="bk-sub"><a class="link" href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(q) + '" target="_blank" rel="noopener">Open in Google Maps<span class="visually-hidden"> (opens in a new tab)</span></a></span>';
  }
  /* Where the copy of the confirmation goes: the channels the booking system really sends it on (none: no line). */
  function sentLine(phone, email) {
    var to = [];
    if (CHANNELS.indexOf('email') >= 0 && email) to.push(email);
    if (CHANNELS.indexOf('whatsapp') >= 0) to.push(phone + ' on WhatsApp');
    else if (CHANNELS.indexOf('sms') >= 0) to.push(phone);
    return to.length ? 'A copy is on its way to ' + to.join(' and ') + '.' : '';
  }
  function printFooter(phone, email) {
    var t = ist(Date.now()), lines = [
      'Booked by: ' + val('bk-name') + ' · ' + phone.replace(/\u00a0/g, ' ') + (email ? ' · ' + email : ''),
      ONLINE ? 'Paid online on ' + t.d + ' ' + MON[t.mo] + ' ' + t.y + ' (UPI or card).' : 'To pay in advance, before the reading: ' + plain(st.r.fee) + '.',
      ['Genuine Astrologer', 'Vinay', office(), (on('call') || WA) ? phoneText() : '', on('email') ? (S.email || '') : ''].filter(Boolean).join(' · ')
    ];
    $('[data-bk="print"]').textContent = lines.join('\n');
  }
  function confirmBooking(receipt) {
    var r = st.r, phone = phoneShow(), email = val('bk-email'), first = val('bk-name').split(/\s+/)[0] || val('bk-name');
    st.receipt = receipt;
    st.ref = receipt.booking_number;
    if (receipt.starts_at) st.slot = Date.parse(receipt.starts_at);
    if (typeof receipt.amount_due_paise === 'number' && receipt.payment_method === 'direct') r.fee = '₹' + groupIndian(receipt.amount_due_paise / 100);
    st.done[6] = true; st.confirmed = true;
    $('[data-bk="first-name"]').textContent = first;
    $('[data-bk="ref"]').textContent = st.ref;
    var rows = [
      reviewRow('Reading', r.name), reviewRow('Day and time', whenLong(st.slot, true) + (AWAY ? '<span class="bk-sub">' + yourTime(st.slot) + ' your time</span>' : '')),
      reviewRow('Length', r.length), reviewRow('Way to talk', talkRow(checked('format'), phone, email)),
      reviewRow(ONLINE ? 'Paid' : 'Payment', ONLINE ? plain(r.fee) : plain(r.fee) + '<span class="bk-sub">You pay in advance. Vinay sends you the payment details.</span>')
    ];
    byId('bk-done-rows').innerHTML = rows.join('');
    $$('#bk-done-rows .bk-review__row').forEach(function (row, i) { row.style.setProperty('--i', i); });
    var sent = $('[data-sent]');
    sent.textContent = sentLine(phone, email); sent.hidden = !sent.textContent;
    printFooter(phone, email);
    var cardSeal = $('.bk-done__seal');                 // phones: the panel is hidden, so the card carries its own seal
    if (cardSeal && !cardSeal.firstChild) { cardSeal.appendChild($('.bk-seal__light').cloneNode(true)); cardSeal.appendChild($('.bk-seal__svg').cloneNode(true)); }
    form.hidden = true; done.hidden = false;
    void done.offsetWidth;                              // let the card's seal be drawn once before it closes (so it animates)
    done.classList.add('is-arriving');
    setTimeout(function () { done.classList.remove('is-arriving'); }, 1700);
    root.classList.add('is-confirmed', 'is-complete');
    glow(6);
    if (JOINED) $$('.bk-glow[data-n="6"]').forEach(function (g) { g.classList.add('is-on'); });     // the logo's last planet
    updateSeal(); updateStrip(); updateSummary();
    var h = byId('bk-done-h');
    h.focus({ preventScroll: true });
    window.scrollTo({ top: Math.max(0, root.getBoundingClientRect().top + window.scrollY - headerH()), behavior: mqReduce.matches ? 'auto' : 'smooth' });
  }
  function icsText() {
    var r = st.r, start = st.slot, end = start + r.minutes * 60000, f = checked('format');
    function z(ms) { return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
    function e(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
    function fold(line) { var out = []; while (line.length > 70) { out.push(line.slice(0, 70)); line = ' ' + line.slice(70); } out.push(line); return out.join('\r\n'); }
    var where = f === 'in-person' ? office() : f === 'video' ? 'Google Meet (Vinay sends you the link before the reading)' : 'Phone call: Vinay calls you';
    var desc = 'Way to talk: ' + FORMAT_NAME[f] + '\nBooking number: ' + st.ref + (reachText() ? '\nTo change or cancel, please contact Vinay at ' + reachText() + '.' : '');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Genuine Astrologer//Booking//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:' + st.ref + '@genuine-astrologer', 'DTSTAMP:' + z(Date.now()), 'DTSTART:' + z(start), 'DTEND:' + z(end),
      'SUMMARY:' + e('Reading with Vinay: ' + r.name_plain), 'DESCRIPTION:' + e(desc), 'LOCATION:' + e(where),
      'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:' + e('Reading with Vinay in one hour'), 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
  }
  function downloadIcs() {
    var blob = new Blob([icsText()], { type: 'text/calendar;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'reading-with-vinay.ics';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function copyRef(btn) {
    var label = btn.querySelector('[data-copy-label]');
    function ok() { btn.classList.add('is-copied'); label.textContent = 'Copied'; say('Booking number copied.'); setTimeout(function () { btn.classList.remove('is-copied'); label.textContent = 'Copy'; }, 2500); }
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = st.ref; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { if (document.execCommand('copy')) ok(); } catch (e) { /* nothing to copy with */ }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(st.ref).then(ok, fallback); else fallback();
  }

  /* ---------- 16. Events ---------------------------------------------------------------------------------------------------------------------- */
  root.addEventListener('click', function (e) {
    var t = e.target.closest('button, a');
    if (!t || !root.contains(t)) return;
    if (t.hasAttribute('data-continue')) next(+t.getAttribute('data-continue'));
    else if (t.hasAttribute('data-change')) openStep(+t.getAttribute('data-change'), { focus: true, remember: true });
    else if (t.hasAttribute('data-pay') || t.hasAttribute('data-pay-again')) pay();
    else if (t.hasAttribute('data-confirm-code')) confirmCode();
    else if (t.hasAttribute('data-resend')) {
      if (t.getAttribute('aria-disabled') === 'true') return;
      resendCode();
    }
    else if (t.hasAttribute('data-times-again')) { TIMES.slug = ''; renderDays(); }
    else if (t.hasAttribute('data-change-number')) {
      if (history.state && history.state.code) { st.toPhone = true; history.back(); } else closeCode(true);   // as Back does
    }
    else if (t.hasAttribute('data-add-member')) addMember();
    else if (t.hasAttribute('data-remove-member')) removeMember(t.closest('.bk-member'));
    else if (t.hasAttribute('data-choose-oq')) {
      var oq = byId('bk-r-one-question'); if (!oq) return;
      oq.checked = true; setReading(find('one-question'));
      openStep(1, { focus: true, remember: true });
    }
    else if (t.hasAttribute('data-part')) {
      st.part = t.getAttribute('data-part'); st.slot = 0;
      paint({ box: byId('bk-time'), ok: true, inputs: [], errEl: byId('bk-time-err') }, false);
      renderTimes(false); updateSummary();
      $('.bk-part[aria-pressed="true"]').focus({ preventScroll: true });
    }
    else if (t.hasAttribute('data-days')) {
      var box = byId('bk-days');
      box.scrollBy({ left: +t.getAttribute('data-days') * box.clientWidth * 0.8, behavior: mqReduce.matches ? 'auto' : 'smooth' });
    }
    else if (t.hasAttribute('data-to')) { e.preventDefault(); var f = byId(t.getAttribute('data-to')); if (f) { f.focus({ preventScroll: true }); bringIntoView(f.closest('.bk-field, .bk-group') || f); } }
    else if (t.hasAttribute('data-ics')) downloadIcs();
    else if (t.hasAttribute('data-receipt')) window.print();
    else if (t.hasAttribute('data-copy')) copyRef(t);
  });
  // The Book buttons elsewhere on the page go to the open step instead of reloading
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-book]');
    if (!a || root.contains(a) || a.closest('.action-bar')) return;
    e.preventDefault();
    if (st.confirmed) { byId('bk-done-h').focus({ preventScroll: true }); bringIntoView(done); }
    else focusStep(st.open);
  });
  function touched(e) {
    var t = e.target;
    if (!t.matches) return;
    if (!t.matches || !t.matches('input, select, textarea')) return;
    t.__bkTouched = true;
    if (t.hasAttribute('data-dob') || t.id === 'bk-otp' || t.id === 'bk-cc') { var d = t.value.replace(/\D/g, ''); if (d !== t.value) t.value = d; }
    if (t.id === 'bk-phone') tidyPhone(t);
    if (t.id === 'bk-question' && st.counted) countQuestion();
    var c = checkFor(t);
    if (c && c.errEl && !c.errEl.hidden) paint(c, true);       // a corrected field loses its error at once
    if (t.id === 'bk-otp' && e.type === 'input' && /^\d{6}$/.test(t.value)) confirmCode();   // the sixth digit confirms the code
  }
  // The number takes only digits, spaces, brackets, dashes and one leading "+"; "+91 …" or "0091 …" moves 91 into its box.
  function tidyPhone(t) {
    var v = t.value, keep = v.replace(/[^\d\s\-()+]/g, '').replace(/(?!^)\+/g, '');
    var m = /^\s*(?:\+|00)\s*91[\s\-]*([6-9][\d\s\-]*)$/.exec(keep);
    if (m && m[1].replace(/\D/g, '').length >= 10) { byId('bk-cc').value = '91'; keep = m[1].trim(); }
    if (keep !== v) t.value = keep;
  }
  form.addEventListener('input', touched);
  form.addEventListener('change', function (e) {
    touched(e);
    var t = e.target, n = t.name;
    if (n === 'reading') { setReading(find(t.value)); continueInView(1); }
    else if (n === 'format' || n === 'language') updateSummary();
    // Every day's free times came with the one read (loadTimes), so the chosen day's times are drawn at once; Continue asks again.
    else if (n === 'day') { st.day = t.value; st.slot = 0; keepInView(t.parentNode, true); renderTimes(false); updateSummary(); }
    else if (n === 'slot') { st.slot = +t.value; $('[data-alert="taken"]').hidden = true; updateSummary(); }
    else if (n === 'whose' || n === 'minor') {
      updateOther(); updateFamilyBoxes(); renderStep5();
      if (st.done[5] && !validateStep(5, false)) { st.done[5] = false; updateSeal(); }      // a birth date that no longer fits the answer is asked about again
      $$('[data-check="dob"]', form).forEach(function (fs) { if (!fs.closest('[hidden]') && !fs.querySelector('.bk-err').hidden) paint(checkDob(fs), true); });   // and its error goes once it fits
    }
    else if (t.hasAttribute('data-tob-unknown')) toggleRough(t);
    else if (t.hasAttribute('data-member-minor') || t.id === 'bk-agree-child') {
      updateFamilyBoxes();
      var born = t.closest('.bk-member') && t.closest('.bk-member').querySelector('[data-check="dob"]');
      if (born && !born.querySelector('.bk-err').hidden) paint(checkDob(born), true);
    }
    else if (t.id === 'bk-their-name') renderStep5();
  });
  // Leaving a used field shows its error. Not when focus goes to Continue, Pay or Confirm code (they check the whole step),
  // and a moment later otherwise, so nothing moves under a pointer that is pressing a button.
  form.addEventListener('focusout', function (e) {
    var t = e.target, to = e.relatedTarget;
    if (!t.matches || !t.matches('input, select, textarea')) return;
    if (t.id === 'bk-cc' && !t.value) t.value = '91';          // the country code is never left empty
    if (t.id === 'bk-question') countQuestion();
    if (!t.__bkTouched) return;
    if (to && to.closest && to.closest('[data-continue], [data-pay], [data-confirm-code]')) return;
    setTimeout(function () {
      var c = checkFor(t);
      if (!c || !liveField(t) || (document.activeElement && c.box.contains(document.activeElement))) return;   // still inside a date of birth, the dates or the number
      if (t.id === 'bk-cc' && !byId('bk-phone').__bkTouched) return;          // the code alone is not a wrong number
      paint(c, true);
    }, 160);
  });
  function countQuestion() { st.counted = true; byId('bk-question-count').textContent = byId('bk-question').value.length + ' of 400 characters'; }
  form.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;   // never while Hindi (or any IME) is being typed
    var t = e.target;
    if (t.type === 'radio') { e.preventDefault(); if (!t.checked && !t.disabled) { t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); } return; }
    if (t.type === 'checkbox') { e.preventDefault(); return; }
    if (t.matches('input, select')) {
      e.preventDefault();
      if (t.id === 'bk-otp') confirmCode();
      else { var sec = t.closest('.bk-step'); if (sec && +sec.getAttribute('data-step') === st.open && st.open < 6) next(st.open); }
    }
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); });
  byId('bk-days').addEventListener('scroll', function () { navState(); }, { passive: true });
  // Keyboard focus on a day chip brings it into view. Never on a tap: moving the strip under a finger would turn the tap
  // into a slide and the day would not be chosen (fit review round 2); a chosen day is brought fully into view instead.
  byId('bk-days').addEventListener('focusin', function (e) { if (e.target.name === 'day' && e.target.matches(':focus-visible')) keepInView(e.target.parentNode, true); });

  /* ---------- 17. Living layer: the waiting planets breathe ----------------------------------------------------------------------------------- */
  var started = false, seen = { seal: false, strip: false };
  function refreshLive() {
    var ok = started && document.visibilityState === 'visible' && !mqReduce.matches;
    seal.classList.toggle('is-live', ok && seen.seal);
    strip.classList.toggle('is-live', ok && seen.strip);
  }
  root.addEventListener('scene:done', function (e) { if (e.target === root) { started = true; refreshLive(); } });
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (x) { seen[x.target === seal ? 'seal' : 'strip'] = x.isIntersecting; });
      refreshLive();
    }, { threshold: 0 });
    io.observe(seal); io.observe(strip);
  } else { seen.seal = seen.strip = true; }
  document.addEventListener('visibilitychange', refreshLive);
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', refreshLive);

  /* ---------- 18. The opening (scene "book") ---------------------------------------------------------------------------------------------- */
  function flight(tl, p, i, from) {
    var cs = getComputedStyle(p), wait = 'translate(' + parseFloat(cs.getPropertyValue('--wx')) + 'px, ' + parseFloat(cs.getPropertyValue('--wy')) + 'px)';
    var at = 250 + i * 40;
    if (p.classList.contains('is-set')) {        // arriving with ?reading: out from the centre, then it sets
      tl.add(p, [{ transform: from, opacity: 0, offset: 0, easing: Scenes.ease.out }, { transform: wait, opacity: 1, offset: 0.63, easing: Scenes.ease.out }, { transform: 'none', opacity: 1, offset: 1 }], { at: at, dur: 950, ease: 'linear' });
    }
  }
  if (window.Scenes) {
    window.Scenes.define('book', function (el, tl, ctx) {
      var y = ctx.px(8);
      var words = [$('.bk-h1'), $('.bk-hindi'), $('.bk-lede'), strip, form, $('.bk-sum')].filter(function (x) { return x && x.getClientRects().length; });
      tl.add(words, { opacity: [0, 1], transform: ['translateY(' + y + 'px)', 'none'] }, { at: 0, dur: 400, ease: 'out', stagger: 25 });
      if ($('.bk-panel').getClientRects().length) {
        tl.add($('.bk-seal__frame'), { opacity: [0, 1], transform: ['scale(0.97)', 'none'] }, { at: 0, dur: 500, ease: 'out' });
        $$('.bk-seal .bk-pl').forEach(function (p, i) {
          flight(tl, p, i, 'translate(' + (-p.getAttribute('data-sx')) + 'px, ' + (-p.getAttribute('data-sy')) + 'px) scale(0.6)');
        });
      }
      if (strip.getClientRects().length) {
        $$('.bk-strip .bk-pl').forEach(function (p, i) { flight(tl, p, i, 'translate(0px, 4px) scale(0.6)'); });
      }
      if (st.done[1]) tl.call(function () { glow(1); }, 900);
    });
  }

  /* ---------- 19. Start ------------------------------------------------------------------------------------------------------------------------- */
  form.reset();                                               // a reload starts a new booking (some browsers refill fields)
  $$('[data-birth]', form).forEach(function (slot) { var p = slot.getAttribute('data-birth'); slot.replaceWith(birthGroup('bk-' + p, p === 'muh')); });
  $('[data-bk="office"]').textContent = office();
  var helpKey = (readingOn('birth-chart') ? 'bc ' : '') + (WA ? 'wa' : 'mail');
  $$('[data-help]').forEach(function (el) { el.hidden = el.getAttribute('data-help') !== helpKey; });
  $$('.bk-wa-on').forEach(function (el) { el.hidden = !WA; });
  $$('.bk-wa-off').forEach(function (el) { el.hidden = WA; });
  $$('.bk-paid-online').forEach(function (el) { el.hidden = !ONLINE; });
  $$('.bk-paid-later').forEach(function (el) { el.hidden = ONLINE; });
  if (!ONLINE) { $('[data-head="6"]').textContent = 'Review and confirm'; }
  if (!WA || CHANNELS.indexOf('email') >= 0) { byId('bk-email').required = true; $('[data-email-req]').hidden = false; }   // the booking messages go by email
  $$('a[data-book]', document).forEach(function (a) { if (!root.contains(a)) a.setAttribute('aria-current', 'page'); });   // this page (the header's loses its shine in css)
  renderReadings();
  var wanted = param('reading');
  if (wanted && find(wanted)) {
    byId('bk-r-' + wanted).checked = true;
    setReading(find(wanted));
    st.done[1] = true;
    st.open = ORDER[1];
  } else if (wanted && find(wanted, ALL)) {
    $('[data-note="reading-off"]').hidden = false;           // that reading is switched off: choose another
  }
  showPick(st.r);
  $('#bk-readings').addEventListener('pointerover', function (e) {      // pointing at a reading shows it, until one is chosen
    var l = !st.r && e.pointerType === 'mouse' && e.target.closest('.bk-rd');
    if (l) showPick(null, find(l.getAttribute('data-slug')));
  });
  openStep(st.open);
  try { history.replaceState({ bk: st.open, d: 0 }, ''); } catch (e) { /* no history */ }
  if (st.r) $$('.bk-pl[data-n="1"]').forEach(function (p) { p.classList.add('is-set'); });
})();
