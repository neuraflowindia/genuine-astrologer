/* Genuine Astrologer — Book (/book/): five steps, one planet of Vinay's logo each; the sixth planet sets with the
   confirmation. Step 1 asks how the visitor would like to talk, in which language, and which reading; while only one way to
   talk can be booked it says how the reading happens instead (BookWays.astro).
   Classic script, loaded after the shared scripts (settings → switches → … → finish); an IIFE.

   Wired to booking 2.0 through window.GABooking (src/scripts/book-client.ts: its format 3 browser module, and the page's
   own tested parts in src/lib/book-*.ts): the free times are its answer for the chosen reading's whole window; Continue on
   the day and time asks that day again; the booking number and the facts on the confirmation are its receipt. The booking
   is its checkout (made by src/lib/book-request.ts from answers(), section 13), sent with the mark of the terms this page
   shows (the reading's `promise`): when they changed meanwhile the system refuses, and the review is drawn again from the
   terms that count now. A reading paid online holds its time and opens Razorpay's window (src/lib/book-pay.ts); one paid to
   Vinay himself is guarded by Cloudflare's check (or by the mobile code by SMS while the booking system asks for one). The
   module keeps only the checkout's own credential in the browser's storage, never what the visitor typed; a page opened
   again with one asks first what became of that booking. Nothing goes into the address (only ?reading=<slug>).

   Validation: the form is novalidate; Continue checks only its own step (fields in hidden parts are skipped, so a hidden
   required field never blocks). Fields take only what can be valid (digits in the date, code and country-code boxes;
   digits, spaces, brackets, dashes and a leading + in the number), and are checked as they are typed: an error never shows
   before a field has been used, shows when a used field is left, and goes the moment it is put right. A failed Continue
   marks each wrong field in a few words under its label (aria-invalid in step) and moves focus to the first one; there is
   no separate list repeating them. The six digits of the code confirm it by themselves. Enter never submits while Hindi is
   being typed (IME composition).

   Back and forward: each step opened by the visitor (and the code panel) is one entry in the browser's history, with the
   same address, so the browser's Back button goes to the previous step with everything kept, instead of leaving the page.
   After the confirmation, Back leaves Book.

   Opening, scene "book" (1.2 s, every view; js/scene.js):
     W  0 → 400 ms   h1, Hindi line, strip, the steps and the summary: opacity 0 → 1, y 8 → 0 (fields usable by 400 ms)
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
  function on(k) { return F[k] !== false; }
  function readingOn(s) { return !F.readings || F.readings[s] !== false; }
  var WA = on('whatsapp'), OTHERS = on('bookingForSomeoneElse'), BIRTH = on('birthDetails'), FEES = on('fees');
  var CHANNELS = S.confirmationBy || [];             // how the booking system sends the confirmation (none: on screen only)
  // The booking's terms, as the booking system sent them with the page; changed ones come with a refusal (retake, section 13):
  // paid online or to Vinay, the mobile code (never with an online payment), the rule for cancelling, how a call can reach a number.
  var TERMS = { online: on('onlinePayment'), code: on('verifyCode'), cancellation: B.cancellation || null, contactRule: B.contactRule || null };
  var DATA = {};
  try { DATA = JSON.parse(document.getElementById('bk-data').textContent); } catch (e) { DATA = {}; }
  var ALL = DATA.items || [], WAYS = DATA.ways || [];
  var LIST = ALL.filter(function (r) { return readingOn(r.slug); });
  function find(slug, list) { var l = list || LIST; for (var i = 0; i < l.length; i++) if (l[i].slug === slug) return l[i]; return null; }

  /* ---------- 1b. The booking system (src/scripts/book-client.ts hands over window.GABooking) ------------------------- */
  var CLIENT = null;
  function client() {
    if (CLIENT || window.GABooking) { CLIENT = CLIENT || window.GABooking; return Promise.resolve(CLIENT); }
    return new Promise(function (res) { document.addEventListener('gabooking:ready', function () { CLIENT = window.GABooking; res(CLIENT); }, { once: true }); });
  }
  // The booking system's refusals, as the page words them (section 13).
  var CODES = {
    booking_disabled: 'closed', booking_unavailable: 'closed', page_unavailable: 'closed', service_unavailable: 'closed',
    intake_closed: 'closed', booking_activation_changed: 'closed', time_unavailable: 'taken', invalid_time: 'taken',
    promise_changed: 'promise_changed', please_wait: 'ratelimit', rate_limited: 'ratelimit', code_limit_reached: 'ratelimit',
    checkout_in_progress: 'inprogress', option_unavailable: 'option', preparation_required: 'option', meeting_required: 'option',
    meeting_unavailable: 'way', contact_unavailable: 'contact', invalid_details: 'details', invalid_request: 'details',
    phone_code_required: 'code', payment_unavailable: 'payment'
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
  function clock(h, mi) { return (h % 12 || 12) + ':' + pad(mi) + NB + (h < 12 ? 'am' : 'pm'); }
  function hourText(m) { return (Math.floor(m / 60) % 12 || 12) + (m % 60 ? ':' + pad(m % 60) : '') + NB + (m < 720 ? 'am' : 'pm'); }
  // The reading's time is Indian time everywhere; a device whose clock shows another one gets its own time beside it.
  var AWAY = new Date().getTimezoneOffset() !== -330, yourFmt = null;
  if (AWAY) { try { yourFmt = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, weekday: 'short' }); } catch (e) { AWAY = false; } }
  function yourTime(ms) {
    var p = {};
    yourFmt.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    var t = (+p.hour || 12) + ':' + p.minute + NB + String(p.dayPeriod || '').toLowerCase().replace(/\./g, '');
    return (WDS[ist(ms).wd] === p.weekday ? t : p.weekday + NB + t) + ' your time';
  }
  function whenShort(ms) { var t = ist(ms); return WDS[t.wd] + ' ' + t.d + ' ' + MONS[t.mo] + ', ' + clock(t.h, t.mi) + (AWAY ? ' (' + yourTime(ms) + ')' : ''); }
  function whenLong(ms, year) { var t = ist(ms); return WD[t.wd] + ' ' + t.d + NB + MON[t.mo] + (year ? ' ' + t.y : '') + ', ' + clock(t.h, t.mi); }
  function ownTime(ms) { return AWAY ? 'Indian time' + NB + '· ' + yourTime(ms) : ''; }
  function dayKey(ms) { var t = ist(ms); return t.y + '-' + pad(t.mo + 1) + '-' + pad(t.d); }

  /* ---------- 4. State ------------------------------------------------------------------------------------------------- */
  var steps = [1, 2, 3, 4, 5].map(function (n) { return byId('bk-step-' + n); }), LAST = 5;
  var seal = $('.bk-seal'), strip = $('.bk-strip'), done = byId('bk-done'), wait = byId('bk-paying');
  var st = { open: 1, done: {}, way: '', r: null, day: '', part: '', slot: 0, at: '', verified: '', members: 0, mseq: 0, confirmed: false, paying: false, freed: false, route: '', own: false, ref: '', hold: null };
  // An audio call is named by how it reaches the number, once the number is given: "Phone call", "WhatsApp call".
  function wayName(whole) {
    var w = wayOf(st.way);
    return w.key === 'phone' && CLIENT ? CLIENT.callName(st.done[3] ? numberField().channel : null) : whole ? w.full : w.name;
  }
  function wayOf(key) { for (var i = 0; i < WAYS.length; i++) if (WAYS[i].key === key) return WAYS[i]; return null; }
  function waysNow() { return WAYS.filter(function (w) { return w.on; }); }
  function langText() { var i = document.querySelector('[name="language"]:checked'); return i ? i.getAttribute('data-say') : ''; }
  var WHOSE = {     // the readings that ask "Whose chart should Vinay read?": [label, what 2.0 receives]
    'birth-chart': { a: ['Mine', 'self'], b: ['Someone else’s in my family', 'other'] },
    'career-and-money': { a: ['Mine', 'self'], b: ['Someone else’s in my family', 'other'] },
    'children-and-family': { a: ['My child’s', 'other'], b: ['Mine and my family’s', 'self'] }
  };
  var DOT = { ink: 'ink', charcoal: 'char', saffron: 'saff', sand: 'sand' };
  function dotOf(r) { return DOT[r && r.planet && r.planet.colour] || 'ink'; }
  function waHref() { return 'https://wa.me/' + (S.whatsapp || '') + (S.waText ? '?text=' + encodeURIComponent(S.waText) : ''); }
  // The ways to reach Vinay that are on: the public block leaves out a switched-off channel (the number while calls and
  // WhatsApp are both off, the email while email is off), so every line is worded from what is there.
  function phoneText() { return (S.phoneDisplay || '').replace(/\u00a0/g, ' '); }
  function reachText(short) {          // "message Vinay on WhatsApp at +91 …" (short: beside a button that does it), or by a call or an email while that is off
    return WA ? 'message Vinay on WhatsApp' + (short ? '' : ' at ' + phoneText()) : on('call') ? 'call Vinay on ' + phoneText() : on('email') && S.email ? 'write to Vinay at ' + S.email : 'contact Vinay';
  }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  /* ---------- 5. Step 1: how to talk, and the reading ------------------------------------------------------------------- */
  function src(base, kind) { return '/img/readings/' + base + kind; }
  function renderReadings() {
    $('#bk-readings').innerHTML = LIST.map(function (r) {
      var b = r.picture.base;
      return '<label class="bk-rd" data-slug="' + r.slug + '">' +
        '<input type="radio" name="reading" id="bk-r-' + r.slug + '" value="' + r.slug + '" required aria-describedby="bk-reading-err">' +
        '<picture class="bk-rd__thumb"><source type="image/avif" srcset="' + src(b, '-thumb-160w.avif') + '"><img src="' + src(b, '-thumb-160w.webp') + '" alt="" width="48" height="48" decoding="async"></picture>' +
        '<span class="bk-rd__text"><span class="bk-rd__name">' + r.name + '</span><span class="bk-rd__meta"></span><span class="bk-rd__lede">' + r.lede + '</span></span>' +
        '<span class="bk-pickring" aria-hidden="true"><span class="bk-ldot bk-ldot--' + dotOf(r) + '"></span></span></label>';
    }).join('');
    drawReadings();
  }
  function offers(r, way) { return !!r && r.formats.indexOf(way) >= 0; }
  function feeOf(r) { return (r.fees && r.fees[st.way]) || r.fee; }        // the fee of the way chosen; "from ₹…" before one is
  function feeLength(r) { return FEES ? feeOf(r) + NB + '· ' + r.length_short : r.length_short; }
  function onlyWays(r) {                                                   // "Audio call or video call only"
    var n = WAYS.filter(function (w) { return offers(r, w.key); }).map(function (w, i) { return i ? w.name.charAt(0).toLowerCase() + w.name.slice(1) : w.name; });
    return n.length ? (n.length > 1 ? n.slice(0, -1).join(', ') + ' or ' : '') + n[n.length - 1] + ' only' : 'Not available';
  }
  // Every reading follows the way chosen: its fee that way, or, when it cannot be had that way, the ways it has.
  function drawReadings() {
    $$('.bk-rd').forEach(function (el) {
      var r = find(el.getAttribute('data-slug')), ok = st.way ? offers(r, st.way) : r.formats.length > 0;
      el.classList.toggle('is-off', !ok);
      el.querySelector('input').disabled = !ok;
      el.querySelector('.bk-rd__meta').textContent = ok ? feeLength(r) : onlyWays(r);
    });
  }
  function startNote(text) {                                               // one line at the top of step 1
    var n = $('[data-note="start"]');
    n.lastElementChild.textContent = text; n.hidden = !text;
    if (text) say(text);
    return n;
  }
  // A new way keeps everything already given (the name, the number, the email, the birth details, the time): only a
  // reading that cannot be had that way has to be chosen again, and the number is asked again only if it no longer fits.
  function setWay(key) {
    var i = $('input[name="format"][value="' + key + '"]');
    if (i) i.checked = true;
    st.way = key;
    startNote('');
    if (st.r && key && !offers(st.r, key)) {
      var r = st.r, only = onlyWays(r);
      byId('bk-r-' + r.slug).checked = false;
      st.r = null; st.before = r; st.done[1] = false;
      showPick(null);
      startNote(r.name_plain + ': ' + only.charAt(0).toLowerCase() + only.slice(1) + '. Choose another reading.');
    }
    drawReadings(); renderNumber();
    if (st.done[3] && !validateStep(3, false)) st.done[3] = false;
    updateSeal(); updateSummary();
  }
  // The picture beside the list is the chosen reading's, with the sentence on it; on a phone that sentence opens in the
  // chosen row instead (css).
  function showPick(r) {
    var fig = $('.bk-pick'), pics = $('.bk-pick__pics');
    fig.hidden = !r;
    $('.bk-s1').classList.toggle('has-pick', !!r);
    if (!r) { pics.innerHTML = ''; return; }
    var cur = pics.querySelector('picture:not(.is-leaving)');
    if (cur && cur.getAttribute('data-slug') === r.slug) return;
    var b = r.picture.base, sizes = '240px';
    pics.insertAdjacentHTML('beforeend', '<picture data-slug="' + r.slug + '"><source type="image/avif" srcset="' + src(b, '-480w.avif') + ' 480w, ' + src(b, '-960w.avif') + ' 960w" sizes="' + sizes + '">' +
      '<img src="' + src(b, '-480w.webp') + '" srcset="' + src(b, '-480w.webp') + ' 480w, ' + src(b, '-960w.webp') + ' 960w" sizes="' + sizes + '" alt="' + esc(r.picture.alt) + '" width="480" height="600" decoding="async"></picture>');
    var nu = pics.lastElementChild;
    if (!mqReduce.matches) { nu.style.opacity = '0'; requestAnimationFrame(function () { requestAnimationFrame(function () { nu.style.opacity = ''; }); }); }
    if (cur) {
      cur.classList.add('is-leaving');
      setTimeout(function () { if (cur.parentNode) cur.remove(); }, mqReduce.matches ? 0 : 320);
    }
    $('.bk-pick__planet').className = 'bk-pick__planet bk-ldot bk-ldot--' + dotOf(r);
    $('.bk-pick__caption').innerHTML = r.planet.caption_html || esc(r.planet.caption);
    $('.bk-pick__lede').innerHTML = r.lede;
  }
  // Choosing a different reading clears only what no longer fits it
  function variantOf(r) { return r ? r.asks : 'birth'; }
  function setReading(r) {
    var old = st.r || st.before;
    st.r = r;
    showPick(r);
    if (old && old.slug !== r.slug) {
      if (WHOSE[old.slug] !== WHOSE[r.slug] && (OTHERS && (WHOSE[old.slug] || WHOSE[r.slug]))) {
        $$('input[name="whose"]').forEach(function (i) { i.checked = false; });
        if (WHOSE[r.slug]) st.done[3] = false;
      }
      if (variantOf(old) !== variantOf(r)) st.done[4] = false;
      st.done[2] = false;                                // each reading has its own free times; the time chosen stays if it is among them
    }
    startNote('');
    if (!st.way && r.formats.length === 1) setWay(r.formats[0]);      // one way for this reading: nothing to choose
    renderWhose(); renderBirth(); updateSummary();
  }

  /* ---------- 6. Step 2: days and times ----------------------------------------------------------------------------------
     The free times are the booking system's (its whole window for the chosen reading in one answer, kept for a minute):
     a day is "No readings" when Vinay is not reading that day, "No times left" when every time is taken or past. Each
     time chip is one of the answer's free starts, in Indian time. Continue asks that day again, so a time just taken is
     caught before the details.
     The booking system leaves out every time that needs a longer notice than is left (a night time, src/lib/book-times.ts);
     when that is why the hours shown have no time, one line says so and offers the next free one of them.
     A window long enough to be hard to scan is shown one part of the day at a time. */
  var TIMES = { slug: '', at: 0, loading: null, days: [], ahead: 0, error: '' };       // ahead: the system's clock less the visitor's
  function serverNow() { return Date.now() + TIMES.ahead; }
  function toSlot(s) { var ms = Date.parse(s.starts_at), t = ist(ms); return { ms: ms, h: t.h, mi: t.mi, at: s.starts_at }; }
  function toDay(d) {
    var p = d.date.split('-'), y = +p[0], mo = +p[1] - 1, dd = +p[2];
    return { y: y, mo: mo, d: dd, wd: new Date(Date.UTC(y, mo, dd)).getUTCDay(), key: d.date, works: d.day !== 'off', slots: d.slots.map(toSlot) };
  }
  var NIGHT = null;                                        // the hours that count as night, in minutes of the day: {from, to}
  function night() { NIGHT = NIGHT || CLIENT.nightHours(B.timing || null); return NIGHT; }
  function partAt(m) { return CLIENT.partOf(m, night()); }
  function partOf(s) { return partAt(s.h * 60 + s.mi); }
  // Why the hours shown (a part of the day, or all of it) have no time, when it is their longer notice: {words, next} or null
  function lateOn(day, part) {
    return CLIENT.lateNotice({ timing: B.timing || null, now: new Date(serverNow()).toISOString(), open: B.open, close: B.close, lasts: st.r.minutes,
      days: TIMES.days, key: day.key, shown: function (m) { return !part || partAt(m) === part; } });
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
        TIMES.at = Date.now(); TIMES.ahead = Date.parse(all[0].server_now) - TIMES.at;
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
    if (st.part && (slotsIn(day, st.part).length || lateOn(day, st.part))) return st.part;
    for (var i = 0; i < PARTS.length; i++) if (slotsIn(day, PARTS[i][0]).length) return PARTS[i][0];
    return 'night';
  }
  function slotAt(ms) {
    var hit = slotsOf(dayOf(dayKey(ms))).filter(function (s) { return s.ms === ms; });
    return hit.length ? hit[0] : null;
  }
  function stepError(n, kind) {
    var box = steps[n - 1].querySelector('.bk-errors');
    var text = kind === 'closed' ? closedText() : kind === 'ratelimit' ? REFUSAL.ratelimit : 'We can’t show the free times at the moment. Try again in a few minutes.';
    box.innerHTML = '<p class="bk-errors__h">' + ERR_ICON + esc(text) + '</p>' +
      (kind === 'closed' ? (WA ? '<p><a class="btn btn--ghost btn--sm" href="' + esc(waHref()) + '" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#i-whatsapp-logo"/></svg>Ask on WhatsApp</a></p>' : '')
        : '<p><button type="button" class="btn btn--primary btn--sm" data-times-again>Try again</button></p>');
    box.hidden = false;
    say(text);
  }
  function renderDays() {
    if (!st.r) return;
    var box = steps[1].querySelector('.bk-errors');
    box.hidden = true; box.innerHTML = '';
    if (!fresh()) {
      if (TIMES.error && TIMES.slug === st.r.slug && !TIMES.loading) {
        $('#bk-days').innerHTML = ''; byId('bk-times').innerHTML = ''; byId('bk-loading').hidden = true;
        byId('bk-nofree').hidden = true; $('.bk-when').hidden = true;
        $('[data-continue="2"]').closest('.bk-step__foot').hidden = true;
        stepError(2, TIMES.error);
        TIMES.slug = '';                                   // the next opening of this step asks again
        return;
      }
      $('.bk-when').hidden = false; byId('bk-nofree').hidden = true;
      $('#bk-days').innerHTML = '';
      renderTimes(true);
      loadTimes().then(function () { if (st.open === 2 && !st.confirmed) renderDays(); });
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
    $('[data-continue="2"]').closest('.bk-step__foot').hidden = !any;
    if (!any) { st.day = ''; st.slot = 0; updateSummary(); return; }
    var want = st.slot ? dayKey(st.slot) : st.day;
    var input = want && $('#bk-days input[value="' + want + '"]:not(:disabled)');
    if (!input) { input = $('#bk-days input:not(:disabled)'); st.slot = 0; }
    input.checked = true; st.day = input.value;
    keepInView(input.parentNode);
    renderTimes(false);
    byId('bk-tz').hidden = !AWAY;
    byId('bk-tz').textContent = 'Indian time, with your own time below';
    updateSummary();                                       // a time kept from another reading may not be free in this one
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
    box.classList.toggle('has-before', box.scrollLeft > 2); box.classList.toggle('has-after', box.scrollLeft < max);     // a day cut at an edge fades
    $$('[data-days]').forEach(function (b) { b.disabled = +b.getAttribute('data-days') < 0 ? box.scrollLeft <= 2 : box.scrollLeft >= max; });
  }
  function renderTimes(loading) {
    var box = byId('bk-times'), day = dayOf(st.day);
    if (loading) {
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
        var some = slotsIn(day, p[0]).length || lateOn(day, p[0]);
        return '<button type="button" class="chip bk-part" data-part="' + p[0] + '" aria-pressed="' + (p[0] === part) + '"' + (some ? '' : ' disabled') + '>' + p[1] + '</button>';
      }).join('');
    }
    var late = lateOn(day, part), offer = soon.querySelector('[data-next-time]'), nextMs = late && late.next ? Date.parse(late.next) : 0;
    soon.hidden = !late;
    soon.firstElementChild.textContent = late ? late.words : '';
    offer.hidden = !nextMs;
    offer.setAttribute('data-next-time', nextMs);
    offer.textContent = nextMs ? 'Choose ' + whenShort(nextMs) : '';
    // A night belongs to two dates: its early hours and its late hours are named apart, each with the day it falls on.
    var early = list.filter(function (s) { return s.h * 60 + s.mi < night().to; }).length, headed = part === 'night';
    function head(i) {
      if (!headed || (i !== 0 && i !== early)) return '';
      return '<p class="bk-times__h">' + (i < early ? 'Early ' + WD[day.wd] + ', before ' + hourText(night().to) : 'Late ' + WD[day.wd] + ', from ' + hourText(night().from)) + '</p>';
    }
    box.innerHTML = list.map(function (s, i) {
      var sub = AWAY ? yourTime(s.ms).replace(' your time', '<span class="visually-hidden"> your time</span>') : '';
      return head(i) + '<label class="bk-time"><input type="radio" name="slot" id="bk-t-' + s.ms + '" value="' + s.ms + '" required aria-describedby="bk-time-err"' +
        (s.ms === st.slot ? ' checked' : '') + '><span class="bk-time__face"><span class="bk-time__t">' + clock(s.h, s.mi) + '</span>' +
        (sub ? '<span class="bk-time__s">' + sub + '</span>' : '') + '</span></label>';
    }).join('');
  }
  function setTime(ms) {
    var hit = slotAt(ms);
    st.slot = hit ? ms : 0; st.at = hit ? hit.at : '';
    $('[data-alert="time"]').hidden = true;
    updateSummary();
  }
  // "Choose Sat 26 Dec, 10:00 pm": the day, the part and the time at once
  function takeNext(ms) {
    st.day = dayKey(ms);
    setTime(ms);
    var input = $('#bk-days input[value="' + st.day + '"]');
    if (input) { input.checked = true; keepInView(input.parentNode, true); }
    paint({ box: byId('bk-time'), ok: true, inputs: [], errEl: byId('bk-time-err') }, false);
    renderTimes(false);
    say(whenShort(ms) + ' chosen.');
    var t = byId('bk-t-' + ms); if (t) { t.focus({ preventScroll: true }); bringIntoView(byId('bk-time')); }
  }
  // Continue on step 2: the chosen day is asked again; a time taken meanwhile is caught here. If the question itself
  // cannot be answered, the visitor goes on (the booking is checked again when it is made).
  function checkDay() {
    var b = $('[data-continue="2"]'), slug = st.r.slug, key = st.day, ms = st.slot;
    b.setAttribute('aria-busy', 'true'); b.classList.add('is-loading');
    client().then(function (c) { return c.booking.day({ service_id: slug, day: key }); }).then(function (ans) {
      var day = dayOf(key);
      if (day) day.slots = ans.slots.map(toSlot);
      if (!slotAt(ms)) { timeAgain(TAKEN); return; }
      complete(2);
    }, function (e) {
      var kind = kindOf(e);
      if (kind === 'closed') { stepError(2, kind); return; }
      complete(2);
    }).then(function () { b.removeAttribute('aria-busy'); b.classList.remove('is-loading'); });
  }

  /* ---------- 7. Step 3: your details, the number its way needs, and the mobile code ------------------------------------------- */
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
  function phoneShow() {               // "+91 98123 45678"; from another country as the visitor typed it, with its code
    var v = val('bk-phone');
    return (CLIENT ? CLIENT.numberText(v, ccNow(), phoneNow()) : v).replace(/\s+/g, NB);
  }
  // What the number's box asks and offers, by the way chosen and the number's own country (src/lib/book-number.ts): its label,
  // and for a call that can be made in two ways two small choices, the first already chosen.
  function numberField() {
    var w = wayOf(st.way);
    return CLIENT.numberField(TERMS.contactRule, w ? w.kind : '', CLIENT.numberSoFar(val('bk-phone'), ccNow()), checked('channel'), WA);
  }
  function renderNumber() {
    if (!CLIENT || !st.way) return;
    var f = numberField(), box = byId('bk-reach'), key = f.choices.map(function (c) { return c.value; }).join(' ');
    $('[data-number-label]').textContent = f.label;
    setHidden(box, !key);
    if (!key || box.getAttribute('data-choices') === key) return;
    box.setAttribute('data-choices', key);
    box.querySelector('.bk-chips').innerHTML = f.choices.map(function (c, i) {
      return '<label class="bk-chip"><input type="radio" name="channel" value="' + c.value + '"' + (i ? '' : ' checked') + '><span class="chip">' + c.label + '</span></label>';
    }).join('');
  }
  function phoneOk() { return !!phoneNow() && (!CLIENT || numberField().reachable); }
  function phoneMsg() {
    var v = val('bk-phone'), d = v.replace(/\D/g, ''), label = $('[data-number-label]').textContent;
    if (!v) return 'Enter your ' + (/^WhatsApp/.test(label) ? label : label.toLowerCase()) + '.';
    if (phoneNow()) return cantCall();
    if (ccNow() === '91' && v.charAt(0) !== '+' && !/^00/.test(d)) return 'Enter a 10-digit mobile number, for example 98765 43210.';
    return 'Check the number.';
  }
  function cantCall() { return 'Vinay can’t call this number. Enter an Indian number' + (st.r && st.r.formats.length > 1 ? ', or choose another way to talk.' : '.'); }
  function codeNeeded() { return TERMS.code && !TERMS.online; }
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
    code_wrong: 'That code isn’t right. Check it and try again.',
    code_expired: 'That code has expired. Ask for a new one.',
    code_tries_used: 'Too many tries. Ask for a new code in a few minutes.',
    code_sends_used: 'We’ve sent several codes already. Try again in a few minutes.',
    code_wait: 'Wait a moment before asking for a new code.',
    code_unavailable: 'We couldn’t send the code just now. Try again in a few minutes.'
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
    var shown = phoneShow(), b = $('[data-continue="3"]');
    b.classList.add('is-loading'); b.setAttribute('aria-busy', 'true');
    sendCode().then(function (ans) {
      $('[data-bk="phone-show"]').textContent = shown;
      byId('bk-otp').value = '';
      paintClear(byId('bk-otp'));
      byId('bk-code').hidden = false;
      $('[data-foot="3"]').hidden = true;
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
      paint(c, true); summary(3, [c]);
    }).then(function () { b.classList.remove('is-loading'); b.removeAttribute('aria-busy'); });
  }
  function codeOpen() { return !byId('bk-code').hidden; }
  function closeCode(toPhone) {
    if (!codeOpen()) return;
    clearInterval(resendT);
    byId('bk-code').hidden = true;
    $('[data-foot="3"]').hidden = false;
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
      complete(3);
    }, codeTrouble).then(function () { st.checking = false; });
  }
  function resendCode() {
    if (!st.pc) return;
    st.pc.resend().then(function (ans) {
      startResend(Math.max(0, Math.round((Date.parse(ans.resend_at) - Date.now()) / 1000)));
      say('We’ve sent a new code to ' + phoneShow() + '.'); byId('bk-otp').focus();
    }, codeTrouble);
  }

  /* ---------- 8. Step 4: birth details, the occasion, the question ------------------------------------------------------------ */
  function birthGroup(prefix, optional) {
    var wrap = document.createElement('div');
    wrap.innerHTML = byId('bk-tpl-birth').innerHTML.replace(/__P__/g, prefix);
    var g = wrap.firstElementChild;
    if (optional) { g.setAttribute('data-optional', ''); $$('[required]', g).forEach(function (i) { i.removeAttribute('required'); }); $$('.bk-req', g).forEach(function (x) { x.remove(); }); }
    return g;
  }
  /* The birth date entered under Home's sky wheel (src/scripts/home-sky.ts keeps it for this tab) is already in the
     visitor's own birth details, there to be changed like anything else; a booking for someone else starts empty. */
  function fillFromSky(own) {
    var kept = null;
    try { kept = /^(\d{4})-(\d\d)-(\d\d)$/.exec(sessionStorage.getItem('ga:birth-date') || ''); } catch (e) { /* no storage */ }
    if (!kept) return;
    var boxes = [byId('bk-main-dd'), byId('bk-main-mm'), byId('bk-main-yy')], date = [kept[3], kept[2], kept[1]];
    var holds = boxes.map(function (b) { return b.value; }).join('-');
    if (own ? holds === '--' && !st.fromSky : holds === date.join('-')) boxes.forEach(function (b, i) { b.value = own ? date[i] : ''; });
    st.fromSky = own;       // once: a visitor who clears it is not given it back
  }
  function setBday(prefix, own) {
    ['dd', 'mm', 'yy'].forEach(function (k, i) {
      var el = byId(prefix + '-' + k);
      if (el) el.setAttribute('autocomplete', own ? ['bday-day', 'bday-month', 'bday-year'][i] : 'off');
    });
  }
  function birthHead() {
    var v = variantOf(st.r), one = v === 'birth' || v === 'family';
    if (!BIRTH && (one || v === 'match')) return 'Anything to add?';
    if (one && !st.members && (v === 'family' || whose() === 'other')) return mainLegend();
    return { birth: 'Birth details', family: 'Birth details', match: 'Both people’s birth details', muhurat: 'About the occasion', question: 'Your question' }[v];
  }
  function mainLegend() {
    var who = whose(), name = val('bk-their-name');
    if (who === 'other') return name ? name + '’s birth details' : (isFamily() ? 'Your child’s birth details' : 'Their birth details');
    return 'Your birth details';
  }
  function renderBirth() {
    var v = variantOf(st.r), nb = !BIRTH;
    var show = { birth: !nb && (v === 'birth' || v === 'family'), family: !nb && v === 'family' && OTHERS, match: !nb && v === 'match',
      muhurat: v === 'muhurat', question: v === 'question', nobirth: nb && (v === 'birth' || v === 'family' || v === 'match') };
    $$('[data-variant]', steps[3]).forEach(function (el) { setHidden(el, !show[el.getAttribute('data-variant')]); });
    var more = $('[data-needs-birth]'); if (more) more.hidden = nb;
    // One person: the step's own heading says whose details these are, and there is no box inside the step (css).
    var legend = $('[data-legend="main"]');
    legend.textContent = mainLegend();
    legend.classList.toggle('visually-hidden', !st.members);
    legend.parentNode.classList.toggle('is-alone', !st.members);
    setBday('bk-main', whose() === 'self');
    fillFromSky(whose() === 'self');
    $$('[data-oq-link]').forEach(function (el) { el.hidden = !offers(find('one-question'), st.way) || (st.r && st.r.slug === 'one-question'); });
    var h = birthHead();
    $('[data-head="4"]').textContent = h;
    $('[data-head-copy="4"]').textContent = whose() === 'other' && val('bk-their-name') ? h : h.charAt(0).toLowerCase() + h.slice(1);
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
    renumberMembers(); renderBirth();
    byId(id + '-name').focus();
  }
  function removeMember(m) {
    m.remove(); st.members--;
    renumberMembers(); renderBirth();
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
  function birthOf(prefix) {           // one person's birth details, as src/lib/book-request.ts reads them
    var d = +val(prefix + '-dd'), m = +val(prefix + '-mm'), y = +val(prefix + '-yy'), unknown = byId(prefix + '-tobx').checked;
    return { date: d && m && y ? y + '-' + pad(m) + '-' + pad(d) : '', time: unknown ? '' : tobOf(prefix), rough: unknown ? checked(prefix + '-rough') : '', place: val(prefix + '-pob') };
  }
  function personOf(prefix, name) { return Object.assign({ name: val(name) }, birthOf(prefix)); }

  /* ---------- 9. Checking a step ---------------------------------------------------------------------------------------------------- */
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
    if (variantOf(st.r) === 'match') return under ? 'Marriage matching is for people aged 18 or over. Check the date.' : '';
    if (!member && !other) return under ? 'You need to be 18 or older to book.' + (OTHERS ? ' A parent or guardian can book for you.' : '') : '';
    var said = member ? (member.querySelector('[data-member-minor]:checked') || {}).value : checked('minor');
    if (!said || (said === 'yes') === under) return '';
    return 'This date makes them ' + (under ? 'under 18' : '18 or over') + '. Check it, or change your “under 18” answer' + (member ? '.' : ' in “Your details”.');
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
    if (shape && !real && m >= 1 && m <= 12 && d >= 1) msg = 'That date doesn’t exist. Check the day and the month.';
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
    else if (kind === 'phone') ok = phoneOk();
    else if (kind === 'email') ok = v ? EMAIL.test(v) : !el.required;
    else if (kind === 'code') ok = /^\d{6}$/.test(v);
    else if (el.required) ok = v.length >= Math.max(1, +el.getAttribute('minlength') || 0);
    var msg = el.getAttribute('data-err');
    if (!ok && el.id === 'bk-question' && v) msg = 'Write a little more (at least 10 characters).';
    if (!ok && kind === 'email' && !v) msg = 'Enter your email.';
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
  // error is read with it. A step's .bk-errors box is kept only for the booking system's own answers.
  function summary(n, bad) {
    var box = steps[n - 1].querySelector('.bk-errors');
    box.hidden = true; box.innerHTML = '';
    if (!bad.length) return;
    var f = bad[0].focus, many = $$('.bk-person', steps[n - 1]).filter(function (p) { return !p.closest('[hidden]'); }).length > 1;
    say(bad.length > 1 ? 'Check ' + bad.length + ' details. ' + whoseField(bad[0], many) + bad[0].msg : whoseField(bad[0], many) + bad[0].msg);
    f.focus({ preventScroll: true });
    bringIntoView(f.closest('.bk-field, .bk-group') || f);
  }
  function validateStep(n, showIt) {
    var cs = checksIn(steps[n - 1].querySelector('.bk-step__in'));
    if (n === 2 && !st.slot && !$('#bk-times input')) cs.unshift(noTime());
    var bad = cs.filter(function (c) { return !c.ok; });
    cs.forEach(function (c) { paint(c, showIt); });
    if (showIt) summary(n, bad);
    return !bad.length;
  }

  /* ---------- 10. Opening, folding and finishing steps ------------------------------------------------------------------------------- */
  function headText(n) { return $('[data-head="' + n + '"]').textContent; }
  function talkText() { return [waysNow().length > 1 ? wayName() : '', langText()].filter(Boolean).join(', '); }     // "Video call, English"
  function answer(n) {
    var r = st.r, dot = NB + '· ';
    if (n === 1) return r ? [talkText(), r.name_plain, feeLength(r)].filter(Boolean).join(dot) : '';
    if (n === 2) return st.slot ? whenShort(st.slot) : '';
    if (n === 3) return [val('bk-name'), phoneShow()].filter(Boolean).join(dot) + (whose() === 'other' ? dot + 'for ' + val('bk-their-name') : '');
    if (n === 4) {
      var a = answers(), q = a.question && a.question.text;
      if (q) return q.slice(0, 70) + (q.length > 70 ? '…' : '');
      if (a.occasion) return [a.occasion.what, a.occasion.city].filter(Boolean).join(dot);
      if (a.pair) return a.pair[0].name + ' and ' + a.pair[1].name;
      if (a.birth) return CLIENT.birthText(a.birth);
      return a.notes ? 'A note for Vinay' : 'Nothing to add';
    }
    return '';
  }
  function setAnswers() { for (var n = 1; n < LAST; n++) $('[data-ans="' + n + '"]').textContent = st.done[n] ? answer(n) : ''; }
  function prepare(n) {
    if (n === 1) drawReadings();
    if (n === 2) renderDays();
    if (n === 3) { renderWhose(); renderNumber(); }
    if (n === 4) renderBirth();
    if (n === 5) renderReview();
  }
  function openStep(n, opts) {
    opts = opts || {};
    if (n !== 3) closeCode(false);
    st.open = n;
    prepare(n);
    steps.forEach(function (sec, i) {
      var k = i + 1, state = k === n ? 'open' : (st.done[k] ? 'done' : 'todo');
      sec.setAttribute('data-state', state);
      sec.classList.toggle('is-done', !!st.done[k]);
      sec.querySelector('.bk-step__body').inert = state !== 'open';
      if (state !== 'open') { var a = sec.querySelector('.bk-alert'); if (a && !opts.keepAlert) a.hidden = true; }
    });
    form.classList.toggle('is-review', n === LAST);        // the review says every answer, each with its own Change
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
  function firstTodo() { for (var k = 1; k <= LAST; k++) if (!st.done[k]) return k; return LAST; }
  window.addEventListener('popstate', function (e) {
    var s = e.state;
    if (!s || s.bk == null) return;
    if (st.confirmed) { if (history.go) history.go(-((s.d || 0) + 1)); return; }   // after the confirmation, Back leaves Book
    depth = s.d || 0;
    if (st.paying) return;
    var n = Math.min(+s.bk || 1, firstTodo()), toPhone = st.toPhone;
    st.toPhone = false;
    openStep(n, { focus: !toPhone });
    if (n === 3 && !s.code) closeCode(toPhone);
    if (n === 3 && s.code && !codeOpen() && st.verified !== phoneNow()) openCode(true);
  });
  // Once step 1 is answered, its Continue is brought into view if the readings push it below the screen.
  function firstDone() {
    if (!st.way || !st.r || !langText()) return;
    var over = $('[data-continue="1"]').getBoundingClientRect().bottom + 24 - window.innerHeight;
    if (over > 0) window.scrollBy({ top: over, behavior: mqReduce.matches ? 'auto' : 'smooth' });
  }
  function gap() { return 1.5 * parseFloat(getComputedStyle(document.documentElement).fontSize); }     // 1.5rem, as the panel's and the steps' own (css)
  function headerH() { var h = document.querySelector('.site-header'); return h ? h.offsetHeight : 84; }
  function bringIntoView(el) {
    var top = el.getBoundingClientRect().top, hh = headerH();
    if (top < hh + 12 || top > window.innerHeight * 0.55) window.scrollTo({ top: window.scrollY + top - hh - 24, behavior: mqReduce.matches ? 'auto' : 'smooth' });
  }
  // The steps open and fold in 280 ms (css): the page moves once they stand still, so that a step's card always stops the
  // same small distance below the header. Focus goes to its heading, or to the line in it that says what happened.
  var moves = 0;
  function whenStill(then) {
    var folds = form.getAnimations ? form.getAnimations({ subtree: true }).filter(function (a) { return a.transitionProperty === 'grid-template-rows'; }) : [];
    Promise.race([Promise.all(folds.map(function (a) { return a.finished.catch(function () { /* replaced by another */ }); })), new Promise(function (r) { setTimeout(r, 600); })]).then(then);
  }
  function focusStep(n, target) {
    var mine = ++moves;
    whenStill(function () {
      if (mine !== moves) return;
      (target || byId('bk-h-' + n)).focus({ preventScroll: true });
      window.scrollTo({ top: window.scrollY + steps[n - 1].getBoundingClientRect().top - headerH() - gap(), behavior: mqReduce.matches ? 'auto' : 'smooth' });
    });
  }
  function nextOpen(n) {
    for (var k = n + 1; k <= LAST; k++) if (!st.done[k]) return k;
    for (k = 1; k < n; k++) if (!st.done[k]) return k;
    return LAST;
  }
  function glow(n) {
    $$('.bk-glow[data-n="' + n + '"]').forEach(function (g) { g.classList.remove('is-on'); void g.getBoundingClientRect(); g.classList.add('is-on'); });
  }
  function complete(n) {
    st.done[n] = true;
    glow(n);
    var k = nextOpen(n);
    say('Step ' + n + ' done. Step ' + k + ': ' + headText(k) + '.');
    openStep(k, { focus: true, remember: true });
  }
  function next(n) {
    if (!validateStep(n, true)) return;
    if (n === 1 && st.slot && !st.done[2]) { keepTime(); return; }
    if (n === 2) { checkDay(); return; }
    if (n === 3 && codeNeeded() && st.verified !== phoneNow()) { openCode(); return; }
    if (n === 4) {
      if (CLIENT.notesOf(answers()).length > 4000) { var c = checkFor(byId('bk-notes')); c.ok = false; paint(c, true); summary(4, [c]); return; }
    }
    complete(n);
  }
  function noTime() {                                      // the part shown has no time to choose (a night that is too soon)
    var g = byId('bk-time');
    return { box: g, ok: false, msg: g.getAttribute('data-err'), inputs: [], errEl: byId('bk-time-err'), focus: $('.bk-part[aria-pressed="true"]') || byId('bk-h-2') };
  }
  // Another reading with a time already chosen: when that time is free for it too, the day and time are not asked again.
  function keepTime() {
    var b = $('[data-continue="1"]');
    b.classList.add('is-loading'); b.setAttribute('aria-busy', 'true');
    (fresh() ? Promise.resolve() : loadTimes()).then(function () {
      b.classList.remove('is-loading'); b.removeAttribute('aria-busy');
      if (st.open !== 1) return;
      var hit = slotAt(st.slot);
      if (hit) { st.at = hit.at; st.done[2] = true; }
      complete(1);
    });
  }
  var TAKEN = 'That time was just booked by someone else. Choose another time.';
  var ENDED = 'The time we kept for you has run out, and nothing was paid. ';
  // Back to the times, with why; a time that is still free stays chosen.
  function timeAgain(why) {
    if (why === TAKEN) st.slot = 0;
    st.done[2] = false;
    openStep(2, { keepAlert: true });
    if (fresh()) renderTimes(false);
    var a = $('[data-alert="time"]'); a.querySelector('p').textContent = why; a.hidden = false;
    focusStep(2, a);
  }

  /* ---------- 11. The seal, the strip and the summary ------------------------------------------------------------------------ */
  // Steps 1 to 5 each have their planet; the sixth belongs to the booking itself, so its socket lights with the last step's.
  // While a payment is open the visitor is on the last step, also after the page was opened again.
  function here() { return wait.hidden ? st.open : LAST; }
  function updateSeal() {
    var at = here();
    $$('.bk-pl').forEach(function (p) {
      var n = +p.getAttribute('data-n'), set = !!st.done[n] || st.confirmed || (!wait.hidden && n < LAST);
      p.classList.toggle('is-set', set);
      p.classList.toggle('is-lifted', set && at === n && !st.confirmed);
    });
    $$('.bk-glow').forEach(function (g) {
      var n = +g.getAttribute('data-n');
      g.classList.toggle('is-here', !st.confirmed && (n === at ? !st.done[at] : n > LAST && at === LAST));
    });
  }
  function updateStrip() { $$('[data-step-text]').forEach(function (el) { el.textContent = 'Step ' + here() + ' of ' + LAST; }); }
  function sumRow(key, text) { var row = $('[data-sum="' + key + '"]'); row.hidden = !text; row.querySelector('dd').textContent = text || ''; return !!text; }
  function updateSummary() {           // not beside the review or the confirmation, which say the same
    var any = [
      sumRow('reading', st.r ? st.r.name_plain : ''),
      sumRow('talk', st.way ? [wayName(), langText()].filter(Boolean).join(', ') : ''),
      sumRow('when', st.slot ? whenShort(st.slot) : ''),
      sumRow('fee', FEES && st.r ? feeOf(st.r) : '')
    ].some(Boolean);
    $('.bk-sum').hidden = !any || st.confirmed || (st.open === LAST && wait.hidden);
  }

  /* ---------- 12. Step 5: review, consent and the last button ------------------------------------------------------------------------------ */
  function renderReview() {
    var r = st.r; if (!r) return;
    var rows = CLIENT.reviewRows(answers(), { reading: r.name_plain, length: r.length, way: wayName(true), when: whenLong(st.slot, false), own: ownTime(st.slot), phone: phoneShow() });
    byId('bk-review').innerHTML = rows.map(function (x) {
      return '<div class="bk-review__row"><dt class="visually-hidden">' + x.label + '</dt><dd><span class="bk-review__v">' + x.lines.map(function (l) {
        return '<span class="bk-review__line">' + (l.lead ? '<strong>' + esc(l.lead) + '</strong>' + (l.rest ? ', ' : '') : '') + esc(l.rest) + '</span>';
      }).join('') + '</span><button type="button" class="bk-change" data-change="' + x.step + '">Change<span class="visually-hidden"> ' + x.label.charAt(0).toLowerCase() + x.label.slice(1) + '</span></button></dd></div>';
    }).join('');
    $('[data-bk="total"]').textContent = feeOf(r);
    var line = $('[data-total-line]');                     // what cancelling costs, or how the fee reaches Vinay
    line.textContent = TERMS.online ? CLIENT.cancelLine(TERMS.cancellation, st.slot, serverNow()) : CLIENT.PAID_TO_VINAY;
    line.hidden = !line.textContent;
    $('[data-pay-label]').textContent = payLabel();
  }
  function payLabel() { return TERMS.online ? 'Pay ' + feeOf(st.r) : 'Confirm booking'; }
  function renderRoute() {             // the words that differ between a reading paid online and one paid to Vinay
    $$('.bk-paid-online').forEach(function (el) { el.hidden = !TERMS.online; });
    $$('.bk-paid-later').forEach(function (el) { el.hidden = TERMS.online; });
    $('[data-head="5"]').textContent = TERMS.online ? 'Review and pay' : 'Review and confirm';
  }
  function busy(b, onOff) {
    b.classList.toggle('is-loading', onOff);
    if (onOff) { b.setAttribute('aria-disabled', 'true'); b.setAttribute('aria-busy', 'true'); }
    else { b.removeAttribute('aria-disabled'); b.removeAttribute('aria-busy'); }
  }
  function setPaying(onOff) {
    st.paying = onOff;
    busy($('[data-pay]'), onOff);
    $('[data-pay-label]').textContent = onOff ? (TERMS.online ? 'Opening payment…' : 'Confirming your booking…') : payLabel();
  }
  var REFUSAL = {
    unavailable: 'We can’t take your booking at the moment. Try again in a few minutes.',
    ratelimit: 'You’ve tried several times in a short while. Wait a few minutes, then try again.',
    inprogress: 'We’re still checking an earlier booking of yours. Try again in a minute.',
    payment: 'The payment window didn’t open. Try again.'
  };
  function closedText() { return 'Online booking has just closed. ' + cap(reachText(true)) + ' and he’ll find a time for you.'; }
  // A refusal that is about one field: that field, with one short sentence.
  function refuseField(n, id, msg) {
    st.done[n] = false;
    openStep(n);
    var c = checkFor(byId(id)); c.ok = false; c.msg = msg;
    setTimeout(function () { paint(c, true); summary(n, [c]); }, mqReduce.matches ? 0 : 300);
  }
  // One about a whole step: its box.
  function refuseStep(n, text) {
    st.done[n] = false;
    openStep(n);
    var box = steps[n - 1].querySelector('.bk-errors');
    box.innerHTML = '<p class="bk-errors__h">' + ERR_ICON + esc(text) + '</p>';
    box.hidden = false; focusStep(n, box);
  }
  function refuseDetails(e) {
    var fields = (e && e.fields) || [];
    function is(name) { return fields.indexOf(name) >= 0; }
    if (is('email')) {
      requireEmail();
      refuseField(3, 'bk-email', val('bk-email') ? byId('bk-email').getAttribute('data-err') : 'Enter your email.');
    } else if (is('phone')) refuseField(3, 'bk-phone', 'Check the number.');
    else if (is('full_name') && whose() === 'other') refuseField(3, 'bk-their-name', 'Check their name.');
    else if (is('full_name') || is('booker_name')) refuseField(3, 'bk-name', 'Check your name.');
    else if (e && e.code === 'invalid_request') refuseStep(3, 'Check your number and your email.');     // the system names no field for a number or an address that does not exist
    else refuse('option');
  }
  function requireEmail() { byId('bk-email').required = true; $('[data-email-req]').hidden = false; }
  // The way chosen can no longer be booked: it goes, everything else given stays.
  function wayGone() {
    var gone = st.way;
    ALL.forEach(function (r) { r.formats = r.formats.filter(function (f) { return f !== gone; }); });
    wayOf(gone).on = false;
    if (!waysNow().length) { refuse('closed'); return; }
    var card = $('.bk-card[data-format="' + gone + '"]');
    card.hidden = true; card.querySelector('input').disabled = true; card.querySelector('input').checked = false;
    st.done[1] = false;
    setWay('');
    openStep(1);
    var n = startNote('The way you chose can’t be booked at the moment. Choose another.');
    n.tabIndex = -1; focusStep(1, n);
  }
  // The terms changed while the visitor was booking: the ones that count now take their place, and the visitor looks again.
  function retake(e) {
    if (!e.promise) { refuse('unavailable'); return; }
    var r = st.r, fee = feeOf(r), c = CLIENT.changedTerms(e.promise, e.promiseDigest, WAYS);
    Object.assign(TERMS, c.terms);
    Object.assign(r, c.reading);
    if (c.formats) r.formats = r.formats.filter(function (f) { return c.formats.indexOf(f) >= 0; });
    TIMES.slug = '';                                       // the free times were made under the old terms
    renderRoute(); renderNumber(); updateSummary();
    if (!offers(r, st.way)) { wayGone(); return; }
    if (!phoneOk()) { refuseField(3, 'bk-phone', cantCall()); return; }
    st.feeChanged = feeOf(r) !== fee;
    refuse('promise_changed');
  }
  function refuse(kind, e) {
    var a = $('[data-alert="refusal"]'), text = a.querySelector('.bk-alert__text'), acts = a.querySelector('.bk-alert__actions');
    var pay = $('[data-pay]');
    acts.innerHTML = '';
    st.route = '';
    if (st.hold) { clearTimeout(st.hold); st.hold = null; pay.disabled = false; }
    if (kind === 'taken') { timeAgain(TAKEN); return; }
    if (kind === 'way') { wayGone(); return; }
    if (kind === 'contact') { refuseField(3, 'bk-phone', cantCall()); return; }
    if (kind === 'details') { refuseDetails(e); return; }
    if (kind === 'option') { refuseStep(4, 'Something in this booking can no longer be chosen. Check your details again.'); return; }
    if (kind === 'code') { TERMS.code = true; st.grant = ''; st.verified = ''; st.done[3] = false; openStep(3, { focus: true }); openCode(); return; }
    if (kind === 'closed' && st.open !== LAST) { stepError(st.open, kind); return; }
    if (kind === 'closed') {
      text.textContent = closedText();
      if (WA) acts.innerHTML = '<a class="btn btn--ghost btn--sm" href="' + esc(waHref()) + '" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#i-whatsapp-logo"/></svg>Ask on WhatsApp</a>';
      pay.disabled = true;
    } else if (kind === 'promise_changed') {
      text.textContent = 'The ' + (st.feeChanged ? 'fee' : 'booking details') + ' changed while you were booking. Check, then ' + (TERMS.online ? 'pay' : 'confirm') + '.';
      renderReview(); $('.bk-total__changed').hidden = !st.feeChanged;
    } else {
      text.textContent = REFUSAL[kind] || REFUSAL.unavailable;
      if (kind === 'unavailable' || kind === 'payment') acts.innerHTML = '<button type="button" class="btn btn--primary btn--sm" data-pay-again>Try again</button>';
      if (kind === 'ratelimit') { pay.disabled = true; st.hold = setTimeout(function () { st.hold = null; pay.disabled = false; }, 60000); }
    }
    a.hidden = false;
    focusStep(5, a);
  }
  // The last button. Confirm booking: Cloudflare's check (or the mobile code's grant), then the booking system's checkout.
  // Pay: Razorpay is reached first, so that no time is held in vain; then the checkout, which holds the time, and Razorpay's
  // window. The module keeps the request until the outcome is known, so a lost answer is sent again as the same booking,
  // never as a second one.
  function proof(c) {
    if (TERMS.online) return Promise.resolve({});
    if (codeNeeded()) return Promise.resolve({ phone_grant: st.grant });
    return c.turnstile($('[data-turnstile="book"]'), 'direct_booking').then(function (token) { return { turnstile_token: token }; });
  }
  function pay() {
    if (st.paying || st.confirmed || $('[data-pay]').disabled) return;
    $('[data-alert="refusal"]').hidden = true;
    if (!validateStep(5, true)) return;
    if (codeNeeded() && st.verified !== phoneNow()) { refuse('code'); return; }
    var form = CLIENT.checkoutForm(answers(), TERMS.contactRule);
    if (form.notes.length > 4000) { openStep(4, { focus: true }); next(4); return; }
    setPaying(true);
    say($('[data-pay-label]').textContent);
    var c0;
    client().then(function (c) {
      c0 = c;
      return TERMS.online ? payment().ready(st.r.name_plain) : null;
    }).then(function () { return c0.booking.context(); }).then(function () { return proof(c0); }).then(function (p) {   // the checkout's cookie first
      return c0.booking.checkout(form, p);
    }).then(function (ans) {
      if (ans.kind === 'online') { st.own = true; payment().start(ans, { phone: form.phone, email: form.email || '' }); return; }
      setPaying(false);
      c0.booking.settle(ans.credential);
      if (ans.receipt.appointment_state === 'confirmed') confirmBooking(ans.receipt, true); else refuse('unavailable');
    }).catch(function (e) {
      setPaying(false);
      // both ways of paying are open in the booking system: it wants the one this page shows named
      if (e && e.code === 'payment_choice_required' && !st.route) { st.route = TERMS.online ? 'online' : 'direct'; pay(); return; }
      var kind = kindOf(e);
      if (kind === 'promise_changed') { retake(e); return; }
      if (kind === 'inprogress' && c0) { recover(c0); return; }
      if (kind === 'taken') TIMES.slug = '';
      refuse(kind, e);
    });
  }
  // A booking already on its way from this browser (a reload, another tab): its outcome first. When nothing stands under
  // it any more, the visitor's own booking goes ahead.
  function recover(c) {
    var held = c.booking.inFlight();
    if (!held) { refuse('inprogress'); return; }
    setPaying(true);
    st.own = false;
    payment().pick(held).then(function (found) {
      if (found === 'taken') return;
      setPaying(false);
      if (found === 'free' && !st.freed) { st.freed = true; pay(); return; }
      refuse('inprogress');
    });
  }

  /* ---------- 12b. While a payment's outcome is open (src/lib/book-pay.ts says what stands; this draws it) ---------------------- */
  var PAY = null;
  function payment() { return (PAY = PAY || CLIENT.payment(showPayment)); }
  function showPayment(p) {
    var on2 = $('[data-pay-on]');
    if (p.at === 'opening' || p.at === 'open') { busy(on2, true); return; }      // the steps' own button is busy already
    busy(on2, false);
    if (p.at === 'booked') { st.paying = false; wait.hidden = true; confirmBooking(p.receipt, st.own); return; }
    if (p.at === 'ended') {
      wait.hidden = true; form.hidden = false;
      TIMES.slug = '';
      var why = p.paid ? 'This booking was cancelled. ' + cap(reachText()) + ' about your payment.' : ENDED + (st.r ? 'Choose your time again.' : 'You can book again.');
      if (st.r) { setPaying(false); timeAgain(why); return; }
      st.paying = false;
      openStep(1);
      var n = startNote(why); n.tabIndex = -1; focusStep(1, n);
      return;
    }
    var first = wait.hidden, unpaid = p.at === 'unpaid', h = byId('bk-paying-h');
    var late = p.at === 'late', mail = CHANNELS.indexOf('email') >= 0;
    var kept = p.minutes ? 'We’re keeping your time for ' + p.minutes + ' more minute' + (p.minutes > 1 ? 's' : '') + '.' : '';
    st.paying = true; form.hidden = true; wait.hidden = false;
    h.textContent = unpaid ? 'Your reading isn’t paid yet' : 'We’re checking your payment';
    $('[data-paying-line]').textContent = unpaid ? kept : kept ? 'Not paid yet? ' + kept
      : late ? 'The time we kept for you has run out. If you’ve paid, ' + (mail ? 'we’ll email you as soon as it’s confirmed' : 'give it a few minutes') + '. If you haven’t, ' +
        (p.long ? reachText(true) + ' and he’ll find a time for you.' : 'you can choose a time again here in a minute.')
      : (mail ? 'We’ll email you as soon as it’s confirmed.' : 'This can take a few minutes.') + ' Please don’t pay again.';
    $('[data-paying-ref]').textContent = CLIENT.bookingNumber(p.number);
    on2.hidden = !p.minutes;
    $('[data-pay-reach]').hidden = !p.long || !WA;
    $('[data-paying-actions]').hidden = !p.minutes && !(p.long && WA);
    if (WA) $('[data-pay-reach]').href = waHref();
    updateSeal(); updateStrip(); updateSummary();
    if (!first) return;
    h.focus({ preventScroll: true });
    bringIntoView(wait);
  }

  /* ---------- 13. The answers, read off the form ---------------------------------------------------------------------------------------------------
     What becomes of them (the checkout form, the note Vinay reads, the review) is in src/lib/book-request.ts and book-review.ts. */
  function answers() {
    var r = st.r, v = variantOf(r), way = wayOf(st.way), birth = null;
    if (BIRTH && (v === 'birth' || v === 'family')) birth = birthOf('bk-main');
    if (BIRTH && v === 'muhurat') { birth = birthOf('bk-muh'); if (!birth.date && !birth.place) birth = null; }
    return {
      reading: r && { slug: r.slug, asks: v, kinds: r.kinds, promise: r.promise },
      way: way ? way.kind : '',
      at: st.at,
      language: langText(),
      name: val('bk-name'),
      phone: phoneNow(),
      email: val('bk-email'),
      channel: checked('channel'),
      other: whose() === 'other' ? { name: val('bk-their-name'), minor: checked('minor') === 'yes' } : null,
      birth: birth,
      pair: BIRTH && v === 'match' ? [personOf('bk-p1', 'bk-p1-name'), personOf('bk-p2', 'bk-p2-name')] : null,
      family: !BIRTH || !OTHERS || v !== 'family' ? [] : $$('.bk-member').map(function (m) {
        return Object.assign(personOf(m.id + '-b', m.id + '-name'), { minor: checked(m.id + '-minor') === 'yes' });
      }),
      occasion: v === 'muhurat' ? { what: val('bk-occasion'), from: val('bk-from'), to: val('bk-to'), city: val('bk-muh-city') } : null,
      question: v === 'question' ? { text: val('bk-question'), city: val('bk-q-city') } : null,
      notes: val('bk-notes'),
      payment: st.route
    };
  }

  /* ---------- 14. The confirmation (drawn from the booking system's receipt) ------------------------------------------------------------------ */
  function wayOfKind(kind) { return WAYS.filter(function (w) { return w.kind === kind; })[0] || null; }
  function link(href, text) { return '<a class="link" href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(text) + '<span class="visually-hidden"> (opens in a new tab)</span></a>'; }
  function doneRow(label, html, subs) {
    return '<div class="bk-review__row"><dt>' + label + '</dt><dd><span class="bk-review__v">' + html + [].concat(subs || []).map(function (x) { return '<span class="bk-sub">' + x + '</span>'; }).join('') + '</span></dd></div>';
  }
  function talkRow(rc, w) {            // "WhatsApp call"; "Video call on Google Meet", with the link once it stands; the place
    var subs = rc.meet_url ? link(rc.meet_url, 'Join on Google Meet') : rc.location ? [esc(rc.location.name + ', ' + rc.location.address), link(rc.location.maps_url, 'Open in Google Maps')] : '';
    return w ? doneRow('Way to talk', w.key === 'phone' ? CLIENT.callName(rc.contact_channel) : w.full, subs) : '';
  }
  function printFooter(rc, b) {
    var paid = rc.paid_at ? ist(Date.parse(rc.paid_at)) : null, lines = [
      b.phone ? 'Booked by: ' + [val('bk-name'), b.phone, b.email].filter(Boolean).join(' · ') : '',
      rc.meet_url ? 'Google Meet: ' + rc.meet_url : '',
      paid ? (rc.receipt_number ? 'Receipt ' + rc.receipt_number + ' · ' : '') + 'Paid online on ' + paid.d + ' ' + MON[paid.mo] + ' ' + paid.y + '.' : '',
      ['Genuine Astrologer', 'Vinay', (on('call') || WA) ? phoneText() : '', on('email') ? (S.email || '') : ''].filter(Boolean).join(' · ')
    ];
    $('[data-bk="print"]').textContent = lines.filter(Boolean).join('\n');
    $('.bk-done__card', done).setAttribute('data-print', paid ? 'Receipt' : 'Booking');
  }
  // `own`: booked from this page just now, so what was typed belongs to it (a page opened again shows the receipt alone).
  function confirmBooking(rc, own) {
    var r = find(rc.service_id, ALL), w = wayOfKind(rc.meeting_mode), mail = CHANNELS.indexOf('email') >= 0;
    var b = { rc: rc, name: r ? r.name_plain : rc.service_name, starts: Date.parse(rc.starts_at), ends: Date.parse(rc.ends_at), phone: own ? phoneShow() : '', email: own ? val('bk-email') : '' };
    b.next = CLIENT.nextLine(rc.meeting_mode, rc.contact_channel || null, b, { mail: mail, link: !!rc.meet_url });
    st.booked = b;
    st.ref = rc.booking_number;
    st.done[LAST] = true; st.confirmed = true;
    $('[data-next]').textContent = b.next;
    $('[data-bk="ref"]').textContent = CLIENT.bookingNumber(st.ref);
    byId('bk-done-rows').innerHTML = [
      doneRow('Reading', esc(b.name), Math.round((b.ends - b.starts) / 60000) + NB + 'minutes' + (own && whose() === 'other' ? ', for ' + esc(val('bk-their-name')) : '')),
      doneRow('Day and time', whenLong(b.starts, true), ownTime(b.starts)),
      talkRow(rc, w),
      mail && b.email && rc.meeting_mode !== 'google_meet' ? doneRow('Email', esc(b.email)) : '',
      doneRow(rc.paid_at ? 'Paid' : 'Fee', CLIENT.rupees(rc.amount_paise / 100), rc.payment_method === 'direct' && !TERMS.online ? CLIENT.PAID_TO_VINAY : '')
    ].join('');
    $$('#bk-done-rows .bk-review__row').forEach(function (row, i) { row.style.setProperty('--i', i); });
    printFooter(rc, b);
    var cardSeal = $('.bk-done__seal');                 // phones: the panel is hidden, so the card carries its own seal
    if (cardSeal && !cardSeal.firstChild) { cardSeal.appendChild($('.bk-seal__light').cloneNode(true)); cardSeal.appendChild($('.bk-seal__svg').cloneNode(true)); }
    form.hidden = wait.hidden = true; done.hidden = false;
    void done.offsetWidth;                              // let the card's seal be drawn once before it closes (so it animates)
    done.classList.add('is-arriving');
    setTimeout(function () { done.classList.remove('is-arriving'); }, 1700);
    root.classList.add('is-confirmed', 'is-complete');
    glow(LAST); glow(6);                                // the last step's planet, and the logo's sixth
    updateSeal(); updateStrip(); updateSummary();
    var h = byId('bk-done-h');
    h.focus({ preventScroll: true });
    window.scrollTo({ top: Math.max(0, root.getBoundingClientRect().top + window.scrollY - headerH()), behavior: mqReduce.matches ? 'auto' : 'smooth' });
  }
  function icsText() {
    var b = st.booked, rc = b.rc, place = rc.location ? rc.location.name + ', ' + rc.location.address : '';
    var where = rc.meet_url || place || (rc.meeting_mode === 'chat' ? 'WhatsApp' : rc.meeting_mode === 'google_meet' ? 'Google Meet' : CLIENT.callName(rc.contact_channel));
    return CLIENT.calendarFile({ number: st.ref, name: b.name, startsAt: b.starts, endsAt: b.ends, where: where, now: Date.now(), notes: [
      rc.meet_url ? 'Join on Google Meet: ' + rc.meet_url : place ? 'You meet Vinay at ' + place + '.' : b.next,
      'Booking number: ' + CLIENT.bookingNumber(st.ref),
      B.selfCancel ? 'Cancel or move it: ' + location.origin + '/my-booking/' : 'To change something, ' + reachText() + '.'
    ] });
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

  /* ---------- 15. Events ---------------------------------------------------------------------------------------------------------------------- */
  root.addEventListener('click', function (e) {
    var t = e.target.closest('button, a');
    if (!t || !root.contains(t)) return;
    if (t.hasAttribute('data-continue')) next(+t.getAttribute('data-continue'));
    else if (t.hasAttribute('data-change')) openStep(+t.getAttribute('data-change'), { focus: true, remember: true });
    else if (t.hasAttribute('data-pay') || t.hasAttribute('data-pay-again')) pay();
    else if (t.hasAttribute('data-pay-on')) { if (t.getAttribute('aria-disabled') !== 'true') payment().again(); }
    else if (t.hasAttribute('data-next-time')) takeNext(+t.getAttribute('data-next-time'));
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
    if (!t.matches || !t.matches('input, select, textarea')) return;
    t.__bkTouched = true;
    if (t.hasAttribute('data-dob') || t.id === 'bk-otp' || t.id === 'bk-cc') { var d = t.value.replace(/\D/g, ''); if (d !== t.value) t.value = d; }
    if (t.id === 'bk-phone') tidyPhone(t);
    if (t.id === 'bk-phone' || t.id === 'bk-cc') renderNumber();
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
    if (n === 'reading') { setReading(find(t.value)); firstDone(); }
    else if (n === 'format') { setWay(t.value); firstDone(); }
    else if (n === 'language') { updateSummary(); firstDone(); }
    // Every day's free times came with the one read (loadTimes), so the chosen day's times are drawn at once; Continue asks again.
    else if (n === 'day') { st.day = t.value; st.slot = 0; keepInView(t.parentNode, true); renderTimes(false); updateSummary(); }
    else if (n === 'slot') setTime(+t.value);
    else if (n === 'whose' || n === 'minor') {
      updateOther(); updateFamilyBoxes(); renderBirth();
      if (st.done[4] && !validateStep(4, false)) { st.done[4] = false; updateSeal(); }      // a birth date that no longer fits the answer is asked about again
      $$('[data-check="dob"]', form).forEach(function (fs) { if (!fs.closest('[hidden]') && !fs.querySelector('.bk-err').hidden) paint(checkDob(fs), true); });   // and its error goes once it fits
    }
    else if (t.hasAttribute('data-tob-unknown')) toggleRough(t);
    else if (t.hasAttribute('data-member-minor') || t.id === 'bk-agree-child') {
      updateFamilyBoxes();
      var born = t.closest('.bk-member') && t.closest('.bk-member').querySelector('[data-check="dob"]');
      if (born && !born.querySelector('.bk-err').hidden) paint(checkDob(born), true);
    }
    else if (t.id === 'bk-their-name') renderBirth();
  });
  // Leaving a used field shows its error. Not when focus goes to Continue, the last button or Confirm code (they check the whole step),
  // and a moment later otherwise, so nothing moves under a pointer that is pressing a button.
  form.addEventListener('focusout', function (e) {
    var t = e.target, to = e.relatedTarget;
    if (!t.matches || !t.matches('input, select, textarea')) return;
    if (t.id === 'bk-cc' && !t.value) { t.value = '91'; renderNumber(); }          // the country code is never left empty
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
      else { var sec = t.closest('.bk-step'); if (sec && +sec.getAttribute('data-step') === st.open && st.open < LAST) next(st.open); }
    }
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); });
  byId('bk-cc').addEventListener('focus', function () { this.select(); });      // another code is typed over the 91
  byId('bk-days').addEventListener('scroll', function () { navState(); }, { passive: true });
  // Keyboard focus on a day chip brings it into view. Never on a tap: moving the strip under a finger would turn the tap
  // into a slide and the day would not be chosen; a chosen day is brought fully into view instead.
  byId('bk-days').addEventListener('focusin', function (e) { if (e.target.name === 'day' && e.target.matches(':focus-visible')) keepInView(e.target.parentNode, true); });

  /* ---------- 16. Living layer: the waiting planets breathe ----------------------------------------------------------------------------------- */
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

  /* ---------- 17. The opening (scene "book") ---------------------------------------------------------------------------------------------- */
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
      var words = [$('.bk-h1'), $('.bk-hindi'), strip, form, $('.bk-panel__step'), $('.bk-sum')].filter(function (x) { return x && x.getClientRects().length; });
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

  /* ---------- 18. Start ------------------------------------------------------------------------------------------------------------------------- */
  form.reset();                                               // a reload starts a new booking (some browsers refill fields)
  $$('[data-birth]', form).forEach(function (slot) { var p = slot.getAttribute('data-birth'); slot.replaceWith(birthGroup('bk-' + p, p === 'muh')); });
  var helpKey = (readingOn('birth-chart') ? 'bc ' : '') + (WA ? 'wa' : 'mail');
  $$('[data-help]').forEach(function (el) { el.hidden = el.getAttribute('data-help') !== helpKey; });
  $$('.bk-wa-on').forEach(function (el) { el.hidden = !WA; });
  $$('.bk-wa-off').forEach(function (el) { el.hidden = WA; });
  renderRoute();
  if (B.emailRequired || !WA || CHANNELS.indexOf('email') >= 0) requireEmail();      // the system asks for it, or the booking messages go by it
  $$('a[data-book]', document).forEach(function (a) { if (!root.contains(a)) a.setAttribute('aria-current', 'page'); });   // this page (the header's loses its shine in css)
  if (waysNow().length === 1) st.way = waysNow()[0].key;       // one way: nothing to choose
  if (AWAY) waysNow().forEach(function (w) { var line = $('.bk-card[data-format="' + w.key + '"] .bk-card__line'); if (line) line.textContent = w.away; });
  renderReadings();
  var wanted = param('reading');
  if (wanted && find(wanted) && find(wanted).formats.length) {
    byId('bk-r-' + wanted).checked = true;
    setReading(find(wanted));
    if (st.way && langText()) { st.done[1] = true; st.open = 2; }      // otherwise how to talk is left to choose
  } else if (wanted && find(wanted, ALL)) {
    startNote('That reading isn’t available at the moment. Choose another.');
  }
  openStep(st.open);
  try { history.replaceState({ bk: st.open, d: 0 }, ''); } catch (e) { /* no history */ }
  if (st.done[1]) $$('.bk-pl[data-n="1"]').forEach(function (p) { p.classList.add('is-set'); });
  // A booking of this browser whose outcome is not known yet (the page was closed or loaded again while paying, or an answer
  // was lost): what became of it comes before a new one.
  client().then(function (c) {
    var held = null;
    try { held = c.booking.inFlight(); } catch (e) { held = null; }
    if (held && !st.paying) { st.own = false; payment().pick(held); }
  });
})();
