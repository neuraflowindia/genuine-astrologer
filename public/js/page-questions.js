/* Genuine Astrologer — Questions (05-other-pages.md §6). Owner: page builder A. Classic script, loaded last (defer), after
   js/switches.js has applied the switches; no globals.
   1. Switches (the bank's own rules, written into the rows by notes/questions-list-gen.py):
        <template data-q-variant="whatsapp_off|one_question_off|in_person_off|online_payment_off|fees_off|…">  the full
        answer to show when that switch is off ("whatsapp_one_question_off": both off, which wins over the single
        ones); data-q-hide="KEY" on a row: the row goes when that switch is off.
        The index counts follow; data-q-when-off="whatsapp": shown only when WhatsApp is off ("Email Vinay").
   2. Scenes (js/scene.js; one easing family; words readable by 600 ms, links usable by 1 s):
        "questions" (first screen, about 1.4 s, the first view in a visit):
          words   h1 0 → 450 ms, Hindi 100 → 500, lede 180 → 600 (rise 12 px); the ask link fades 300 → 700
          1       the pothi is drawn: its lines (stroke-dashoffset, 20 ms apart) 100 → about 960 ms, ease-in-out; its
                  fills (opacity) 550 → 1,000 ms
          2       the index rows arrive (opacity, y 8 → 0) 150 ms on, 80 ms apart; their points light in turn
                  (saffron over stone, scale 0.8 → 1) 330 ms on
          3       the Saptarishi arrive after scene:done (js/finish.js)
        "qgroup" (each group, once per page view, as it comes into view): heading 0 → 450 ms, line 100 → 520 ms; the
          margin line draws down 0 → 700 ms (ease-in-out); the rows arrive 150 ms on, 60 ms apart, each point lighting
          as its row lands
        "qclose": heading and line rise; the middle way (Book) first 0 → 400 ms, the two beside it 200 → 700 ms
   3. Living layer: the Saptarishi twinkle (the kit's loop); every 12–16 s the pothi's top leaf lifts about its bound end
      (rotate 0 → −6° → 0, 1.6 s, ease-in-out) and settles: only after the opening, on screen, on a visible tab, never
      under reduced motion.
   4. Deep links: #q-… opens that answer on load and when the address changes.
   5. The companion (laptops, fix round 1): .qp-side (the group index and the invitation to ask) is sticky beside the
      questions; .is-stuck once it is pinned (the orbits motif joins it), and the group being read is marked
      (aria-current="true", its point's ring, --primary). */
(function () {
  'use strict';
  var F = window.SITE_FEATURES || (window.SITE && window.SITE.features) || {};
  var SITE = window.SITE || {};
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  function on(k) { return F[k] !== false; }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* 1. Switches ------------------------------------------------------------------------------------------------ */
  var off = {
    whatsapp_off: !on('whatsapp'),
    one_question_off: !!(F.readings && F.readings['one-question'] === false),
    in_person_off: !!(F.formats && F.formats['in-person'] === false),
    online_payment_off: !on('onlinePayment'),
    fees_off: !on('fees'),
    booking_for_someone_else_off: !on('bookingForSomeoneElse')
  };
  off.whatsapp_one_question_off = off.whatsapp_off && off.one_question_off;
  var ORDER = ['whatsapp_one_question_off'];          // combined variants first, then each row's own order
  function fill(root) {      // contact links inside a swapped answer (js/switches.js has already run)
    all('[data-tel]', root).forEach(function (a) { a.href = 'tel:' + SITE.phone; });
    all('[data-mail]', root).forEach(function (a) { a.href = 'mailto:' + SITE.email; });
    all('[data-setting]', root).forEach(function (el) { var v = SITE[el.getAttribute('data-setting')]; if (typeof v === 'string') el.textContent = v; });
  }
  all('.qq').forEach(function (row) {
    var hide = (row.getAttribute('data-q-hide') || '').split(/\s+/).some(function (k) { return k && off[k]; });
    if (hide) { row.hidden = true; return; }
    var tpls = all('template[data-q-variant]', row).filter(function (t) { return off[t.getAttribute('data-q-variant')]; });
    tpls.sort(function (a, b) { return (ORDER.indexOf(b.getAttribute('data-q-variant')) > -1) - (ORDER.indexOf(a.getAttribute('data-q-variant')) > -1); });
    var tpl = tpls[0];
    if (tpl) { var a = row.querySelector('.qq__a'); a.innerHTML = tpl.innerHTML; fill(a); }
  });
  all('[data-q-count]').forEach(function (c) {
    var g = document.querySelector('.qg[data-q-group="' + c.getAttribute('data-q-count') + '"]');
    var n = g ? all('.qq', g).filter(function (r) { return !r.hidden; }).length : 0;
    c.textContent = n + (n === 1 ? ' question' : ' questions');
    if (!n) { c.closest('li').hidden = true; if (g) g.hidden = true; }
  });
  all('[data-q-when-off]').forEach(function (el) { el.hidden = on(el.getAttribute('data-q-when-off')); });

  /* 2. Scenes ---------------------------------------------------------------------------------------------------- */
  if (window.Scenes) {
    var S = window.Scenes;
    var rise = function (tl, t, at, dur, y) { if (t) tl.add(t, { opacity: [0, 1], transform: ['translateY(' + y + 'px)', 'none'] }, { at: at, dur: dur, ease: 'out' }); };
    S.define('questions', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.qp-h1'), 0, 450, y);
      rise(tl, el.querySelector('.qp-hindi'), 100, 400, y);
      rise(tl, el.querySelector('.qp-lede'), 180, 420, y);
      tl.add(el.querySelector('.qp-ask'), { opacity: [0, 1] }, { at: 300, dur: 400, ease: 'out' });
      tl.add(el.querySelector('.qp-pothi'), { opacity: [1, 1] }, { at: 0, dur: 100 });
      tl.add(el.querySelectorAll('.qp-pothi .pt-line'), { strokeDashoffset: [1.02, 0] }, { at: 100, dur: 500, ease: 'inout', stagger: 20 });
      tl.add(el.querySelectorAll('.qp-pothi .pt-fill'), { opacity: [0, 1] }, { at: 550, dur: 450, ease: 'out' });
      var rows = all('.qp-index__row', el).filter(function (r) { return !r.hidden; });
      tl.add(rows, { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 150, dur: 420, ease: 'out', stagger: 80 });
      tl.add(rows.map(function (r) { return r.querySelector('.qq-pt__lit'); }), { opacity: [0, 1], transform: ['scale(0.8)', 'none'] }, { at: 330, dur: 300, ease: 'out', stagger: 80 });
    });
    S.define('qgroup', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.qg__h'), 0, 450, y);
      rise(tl, el.querySelector('.qg__line'), 100, 420, y);
      tl.add(el.querySelector('.qg__rail'), { transform: ['scaleY(0)', 'none'] }, { at: 0, dur: 700, ease: 'inout' });
      var rows = all('.qq', el).filter(function (r) { return !r.hidden; });
      tl.add(rows, { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 150, dur: 420, ease: 'out', stagger: 60 });
      tl.add(rows.map(function (r) { return r.querySelector('.qq-pt__lit'); }), { opacity: [0, 1], transform: ['scale(0.8)', 'none'] }, { at: 330, dur: 300, ease: 'out', stagger: 60 });
    });
    S.define('qclose', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.qp-close__h'), 0, 450, y);
      rise(tl, el.querySelector('.qp-close__line'), 100, 420, y);
      tl.add(el.querySelector('.qp-close__mid'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 0, dur: 400, ease: 'out' });
      tl.add(el.querySelectorAll('.qp-close__side'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 200, dur: 500, ease: 'out' });
    });
  }

  /* 3. The pothi's leaf ------------------------------------------------------------------------------------------- */
  var section = document.querySelector('.qp');
  var pothi = document.querySelector('.qp-pothi');
  var leaf = pothi && pothi.querySelector('.pt-top');
  if (section && pothi && leaf && typeof leaf.animate === 'function') {
    var started = false, visible = false, timer = 0;
    var live = function () { return started && visible && document.visibilityState === 'visible' && !mq.matches; };
    var lift = function () {
      if (!live()) return;
      leaf.animate([{ transform: 'none' }, { transform: 'rotate(-6deg)', offset: 0.45 }, { transform: 'none' }],
        { duration: 1600, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
      schedule();
    };
    var schedule = function () { clearTimeout(timer); if (live()) timer = setTimeout(lift, 12000 + Math.random() * 4000); };
    var refresh = function () { pothi.classList.toggle('is-live', live()); schedule(); };
    section.addEventListener('scene:done', function (e) { if (e.target === section && !started) { started = true; refresh(); } });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { es.forEach(function (e) { visible = e.isIntersecting; }); refresh(); }, { threshold: 0.2 }).observe(pothi);
    } else { visible = true; }
    document.addEventListener('visibilitychange', refresh);
    if (mq.addEventListener) mq.addEventListener('change', refresh);
  }

  /* 4. Deep links ------------------------------------------------------------------------------------------------------ */
  function openFromHash() {
    var id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return; }
    var row = id && document.getElementById(id);
    if (row && row.matches('details.qq') && !row.hidden) {
      row.open = true;
      requestAnimationFrame(function () { row.scrollIntoView({ block: 'start' }); });
    }
  }
  openFromHash();
  window.addEventListener('hashchange', openFromHash);

  /* 5. The companion ------------------------------------------------------------------------------------------------- */
  var side = document.querySelector('.qp-side');
  var index = document.querySelector('.qp-index');
  var groups = all('.qg').filter(function (g) { return !g.hidden; });
  var links = groups.map(function (g) { return index && index.querySelector('a[href="#' + g.id + '"]'); });
  var mqLaptop = window.matchMedia('(min-width: 1024px)');
  if (side && index && groups.length) {
    var current = null, rq = 0;
    var sync = function () {
      rq = 0;
      var stickTop = parseFloat(getComputedStyle(side).top) || 0;
      side.classList.toggle('is-stuck', mqLaptop.matches && window.scrollY > 0 && side.getBoundingClientRect().top <= stickTop + 1);
      var head = (document.querySelector('.site-header') || { offsetHeight: 84 }).offsetHeight;
      var line = head + window.innerHeight * 0.35, cur = null;
      groups.forEach(function (g, i) { if (g.getBoundingClientRect().top <= line && g.getBoundingClientRect().bottom > head) cur = links[i]; });
      if (cur === current) return;
      current = cur;
      links.forEach(function (a) {
        if (!a) return;
        a.classList.toggle('is-current', a === cur);
        if (a === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    };
    var onScroll = function () { if (!rq) rq = requestAnimationFrame(sync); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    if (mqLaptop.addEventListener) mqLaptop.addEventListener('change', onScroll);
    sync();
  }
})();
