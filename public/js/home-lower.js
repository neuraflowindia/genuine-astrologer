/* Genuine Astrologer — Home, lower sections (see BUILD-CONTRACT.md §2b: the sky belongs to the Sky-and-How helper,
   session 3; Before you book and the closing invitation to builder 3).
   1. The sky on the day you were born (#sky): the round sky wheel's opening (the rim draws, the wheel turns about 20°
      into place as the stars come up, the planets settle on their ring one after another, then the list arrives with
      the saffron arc of the period you are in and the dotted months ahead), and the planets' bilingual tooltips
      (focus, hover or tap; arrow keys move between planets; Escape closes).
   2. Before you book (#questions): the kolam photograph appears from its centre (a soft round mask opening outward);
      the drawn kolam on stone stands in until the photograph has loaded.
   3. The closing invitation (#closing): the lamp is lit (spark, flame, pool of light), the stars appear one by one.
   4. Loop guard for these sections' living layers (the sky's turning starfield and rare glints, the closing's
      twinkling stars, flame and smoke): they run only while their host is on screen, the tab is visible, the scene has
      started and the device does not ask for reduced motion (css/base.css pauses every [data-loop] without .is-live).
   Uses: js/scene.js (Scenes.define), js/night-window.js (the closing panel's sky), js/diya.js (the lamp's parts).
   Classic script, no globals. */
(function () {
  'use strict';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqPhone = window.matchMedia('(max-width: 899.98px)');

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function hide(els) { els.forEach(function (e) { if (e) e.setAttribute('data-sc-hide', ''); }); }
  function notPlayed(sec) { return sec && !sec.classList.contains('sc-done') && !sec.classList.contains('sc-playing'); }

  /* ---------------------------------------------------------------------------------------------------------
     4. Loop guard (used by 1 and 3)
     --------------------------------------------------------------------------------------------------------- */
  function loopGuard(section) {
    var hosts = $$('[data-loop]', section);
    if (section.hasAttribute('data-loop')) hosts.unshift(section);
    if (!hosts.length) return;
    var seen = new Map();
    function sync() {
      var started = section.classList.contains('sc-playing') || section.classList.contains('sc-done');
      hosts.forEach(function (h) {
        h.classList.toggle('is-live', started && !!seen.get(h) && !mqReduce.matches && document.visibilityState === 'visible');
      });
    }
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { seen.set(e.target, e.isIntersecting); });
        sync();
      }, { rootMargin: '80px 0px 80px 0px' });
      hosts.forEach(function (h) { io.observe(h); });
    } else hosts.forEach(function (h) { seen.set(h, true); });
    section.addEventListener('scene:start', sync);
    section.addEventListener('scene:done', sync);
    document.addEventListener('visibilitychange', sync);
    if (mqReduce.addEventListener) mqReduce.addEventListener('change', sync);
    sync();
  }

  /* ---------------------------------------------------------------------------------------------------------
     1. The sky on the day you were born
     --------------------------------------------------------------------------------------------------------- */
  function initSky(sky) {
    var stage = $('.sky__stage', sky), orb = $('.sky__orb', sky);
    var btns = $$('.sky__planet', sky), bar = $('.sky__planets', sky);
    if (!stage || !orb) return null;

    /* Tooltips */
    var cur = null, hideT = 0;
    function tipOf(b) { return document.getElementById(b.getAttribute('aria-describedby')); }
    function place(b, tip) {
      var s = stage.getBoundingClientRect(), r = b.getBoundingClientRect();
      var tw = tip.offsetWidth, th = tip.offsetHeight, vw = document.documentElement.clientWidth;
      var head = num(getComputedStyle(document.documentElement).getPropertyValue('--header-h'), 84);
      var ring = num(getComputedStyle(b, '::before').width, 30) / 2 + 6;
      var x = r.left + r.width / 2 - tw / 2;
      x = Math.max(16, Math.min(vw - 16 - tw, x));
      var cyv = r.top + r.height / 2, y = cyv - ring - 8 - th;
      if (y < head + 8) y = cyv + ring + 8;
      tip.style.left = (x - s.left).toFixed(1) + 'px'; tip.style.top = (y - s.top).toFixed(1) + 'px';
    }
    function show(b) {
      clearTimeout(hideT);
      var tip = tipOf(b); if (!tip) return;
      if (cur && cur.b !== b) close();
      tip.hidden = false; b.classList.add('is-tipped'); place(b, tip);
      cur = { b: b, tip: tip };
    }
    function close() {
      clearTimeout(hideT);
      if (!cur) return;
      cur.tip.hidden = true; cur.b.classList.remove('is-tipped'); cur = null;
    }
    function closeSoon() { clearTimeout(hideT); hideT = setTimeout(close, 220); }
    btns.forEach(function (b) {
      var tip = tipOf(b);
      b.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') show(b); });
      b.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && document.activeElement !== b) closeSoon(); });
      b.addEventListener('focus', function () { show(b); });
      b.addEventListener('blur', function () { if (cur && cur.b === b) closeSoon(); });
      b.addEventListener('click', function () { show(b); });
      if (tip) {     // hoverable (WCAG 1.4.13)
        tip.addEventListener('pointerenter', function () { clearTimeout(hideT); });
        tip.addEventListener('pointerleave', function () { if (!cur || document.activeElement !== cur.b) closeSoon(); });
      }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && cur) close(); });
    document.addEventListener('pointerdown', function (e) {
      if (cur && !e.target.closest('.sky__planet, .sky__tip')) close();
    });
    window.addEventListener('scroll', function () { if (cur) place(cur.b, cur.tip); }, { passive: true });
    window.addEventListener('resize', function () { if (cur) place(cur.b, cur.tip); });

    /* One tab stop for the planets; the arrow keys, Home and End move between them */
    if (bar) bar.addEventListener('keydown', function (e) {
      var i = btns.indexOf(document.activeElement); if (i < 0) return;
      var n = btns.length, j = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % n;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + n) % n;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = n - 1;
      if (j < 0) return;
      e.preventDefault();
      btns.forEach(function (b, x) { b.tabIndex = x === j ? 0 : -1; });
      btns[j].focus();
    });

    return { wheel: $('.wheel', sky) };
  }

  /* Where each planet sits (from its own transform in the 1000-unit wheel): the angle round the centre and the radius */
  function planetPlace(g) {
    var m = (g.getAttribute('transform') || '').match(/translate\(\s*([-\d.]+)[ ,]+([-\d.]+)/);
    var x = m ? parseFloat(m[1]) - 500 : 0, y = m ? parseFloat(m[2]) - 500 : 0;
    return { a: Math.atan2(y, x), r: Math.hypot(x, y) };
  }

  function defineSky(api) {
    window.Scenes.define('sky', function (el, tl, ctx) {
      var up = function (n) { return 'translateY(' + ctx.px(n) + 'px)'; };
      var w = api.wheel;

      // Words first: the heading and its line by 600 ms, the button by 1,000 ms
      tl.add($('.sky__title', el), { opacity: [0, 1], transform: [up(14), 'none'] }, { at: 0, dur: 620 });
      tl.add($('.sky__line', el), { opacity: [0, 1], transform: [up(10), 'none'] }, { at: 110, dur: 600 });
      tl.add($('.sky__actions', el), { opacity: [0, 1], transform: [up(8), 'none'] }, { at: 380, dur: 560 });
      if (!w) return;

      // 1. The object arrives on the paper and its polished rim draws round it, from the top
      tl.add($('.wheel__shadow', w), { opacity: [0, 1] }, { at: 420, dur: 800, ease: 'soft' });
      tl.add($('.wheel__ground', w), [{ clipPath: 'circle(6% at 50% 50%)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { clipPath: 'circle(50% at 50% 50%)', opacity: 1 }], { at: 60, dur: 900, ease: 'soft' });
      $$('.wheel__rim .rim-band, .wheel__rim .rim-edge', w).forEach(function (c, i) {
        tl.add(c, { strokeDashoffset: ['1', '0'] }, { at: 120 + (i ? 60 : 0), dur: 1000, ease: 'inout' });
      });
      tl.add($$('.wheel__rim .rim-shine', w), [{ opacity: 0 }, {}], { at: 980, dur: 520, ease: 'soft' });

      // 2. The wheel turns about 20° into place as its stars come up
      tl.add($('.wheel__turn', w), { opacity: [0, 1], transform: ['rotate(-20deg)', 'none'] }, { at: 260, dur: 1400, ease: 'soft' });
      tl.add($('.wheel__stars', w), { opacity: [0, 1] }, { at: 440, dur: 1100, ease: 'soft' });

      // 3. The planets settle on their ring one after another (clockwise from the top), each gliding the last few
      //    degrees of its orbit; the logo's tan centre first
      tl.add($('.sk-ring', w), { opacity: [0, 1] }, { at: 860, dur: 640, ease: 'soft' });
      tl.add($('.sk-centre .sk-pin', w), { opacity: [0, 1], transform: ['scale(0.55)', 'none'] }, { at: 900, dur: 560, ease: 'out' });
      tl.add($('.sk-centre-ring', w), { opacity: [0, 1], transform: ['scale(0.8)', 'none'] }, { at: 1020, dur: 600, ease: 'soft' });
      var ps = $$('.sk-planet', w).map(function (g) { return { g: g, p: planetPlace(g) }; });
      ps.sort(function (A, B) { return ((A.p.a + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)) - ((B.p.a + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)); });
      ps.forEach(function (o, i) {
        var a0 = o.p.a - 16 * Math.PI / 180, r0 = o.p.r + 26;
        var dx = r0 * Math.cos(a0) - o.p.r * Math.cos(o.p.a), dy = r0 * Math.sin(a0) - o.p.r * Math.sin(o.p.a);
        tl.add($('.sk-pin', o.g), [
          { opacity: 0, transform: 'translate(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px) scale(0.6)' },
          { opacity: 1, offset: 0.45 },
          { opacity: 1, transform: 'none' }
        ], { at: 1060 + i * 150, dur: 620, ease: 'soft' });
      });

      // 4. The period you are in lights along the ring, its point settles, the months ahead follow in dots
      tl.add($('.sk-period', w), { strokeDashoffset: ['1', '0'] }, { at: 1880, dur: 520, ease: 'inout' });
      tl.add($('.sk-now', w), { opacity: [0, 1], transform: ['scale(0.3)', 'none'] }, { at: 2260, dur: 380, ease: 'out' });
      tl.add($('.sk-ahead', w), { opacity: [0, 1] }, { at: 2180, dur: 520, ease: 'soft' });

      // 5. The list: readable from about 600 ms, each point coming fully in with its part of the wheel
      var FULL = [1840, 2260, 2480];
      $$('.sky__item', el).forEach(function (li, j) {
        var start = 240 + j * 60, full = FULL[j] || 2480, end = full + 460, len = end - start;
        var from = mqPhone.matches ? up(8) : 'translateX(' + ctx.px(-8) + 'px)';
        tl.add(li, [
          { opacity: 0, transform: from, offset: 0, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
          { opacity: 0.55, transform: from, offset: Math.min(0.9, 360 / len) },
          { opacity: 0.55, transform: from, offset: Math.min(0.95, (full - start) / len), easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
          { opacity: 1, transform: 'none', offset: 1 }
        ], { at: start, dur: len, ease: 'linear' });
      });
    });
  }

  /* ---------------------------------------------------------------------------------------------------------
     2. Before you book
     --------------------------------------------------------------------------------------------------------- */
  function initQuestions(sec) {
    // The photograph shows once it has really loaded; until then (or if it fails) the drawn kolam on stone stays.
    var frame = $('.questions__frame', sec), img = frame && $('.questions__photo img', frame);
    if (!img) return;
    function ok() { if (img.naturalWidth > 0) frame.classList.add('has-photo'); }
    if (img.complete) ok();
    img.addEventListener('load', ok);
    img.addEventListener('error', function () { frame.classList.remove('has-photo'); });
  }
  function defineQuestions() {
    window.Scenes.define('questions', function (el, tl, ctx) {
      var up = function (n) { return 'translateY(' + ctx.px(n) + 'px)'; };
      // The kolam appears from its centre: a soft round mask opens outward while the picture settles back
      var mask = 'radial-gradient(closest-side, #000 60%, rgba(0, 0, 0, 0) 100%)';
      tl.add($('.questions__media', el), [
        { maskImage: mask, maskSize: '0% 0%', maskPosition: '50% 52%', maskRepeat: 'no-repeat', transform: 'scale(1.06)' },
        { maskImage: mask, maskSize: '280% 280%', maskPosition: '50% 52%', maskRepeat: 'no-repeat', transform: 'none' }
      ], { at: 0, dur: 1100, ease: 'cubic-bezier(0.42, 0, 0.2, 1)' });
      tl.add($('.questions__shade', el), { opacity: [0, 1] }, { at: 450, dur: 800 });
      tl.add($('.questions__edge', el), { opacity: [0, 1] }, { at: 600, dur: 800 });
      // Words first: the heading and its line by 600 ms; the rows fade in, 60 ms apart (no line drawing)
      tl.add($('#questions-title', el), { opacity: [0, 1], transform: [up(14), 'none'] }, { at: 0, dur: 560 });
      tl.add($('.questions__line', el), { opacity: [0, 1], transform: [up(10), 'none'] }, { at: 90, dur: 520 });
      tl.add($$('details.qa', el).filter(function (d) { return !d.hidden; }), { opacity: [0, 1], transform: [up(8), 'none'] }, { at: 200, dur: 500, stagger: 60 });
      tl.add($('.questions__more', el), { opacity: [0, 1] }, { at: 620, dur: 520 });
    });
  }

  /* ---------------------------------------------------------------------------------------------------------
     3. The closing invitation
     --------------------------------------------------------------------------------------------------------- */
  function initClosing(sec) {
    var diya = $('.closing__diya', sec), panel = $('.closing__panel', sec);
    if (notPlayed(sec) && !mqReduce.matches) {
      hide([$('.nw-stars', panel)]);
      if (diya) hide($$('.d-flame, .d-glow, .d-smoke-sway', diya));
    }
  }
  function shuffle(a, seed) {
    var s = seed || 7;
    function r() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function defineClosing() {
    window.Scenes.define('closing', function (el, tl, ctx) {
      var up = function (n) { return 'translateY(' + ctx.px(n) + 'px)'; };
      // Words visible by 500 ms, buttons usable by 900 ms
      tl.add($('.closing__title', el), { opacity: [0, 1], transform: [up(12), 'none'] }, { at: 0, dur: 520 });
      tl.add($('.closing__hindi', el), { opacity: [0, 1], transform: [up(8), 'none'] }, { at: 90, dur: 520 });
      tl.add($('.closing__actions', el), { opacity: [0, 1], transform: [up(8), 'none'] }, { at: 220, dur: 540 });
      tl.add($('.closing__timings', el), { opacity: [0, 1] }, { at: 320, dur: 540 });

      // The lamp is lit: a spark at the wick, the flame grows from it, the light spreads on the sky beneath
      var diya = $('.closing__diya', el);
      tl.add($('.closing__spark', el), [
        { opacity: 0, transform: 'scale(0.2)' },
        { opacity: 1, transform: 'scale(1.25)', offset: 0.32 },
        { opacity: 0.95, transform: 'scale(1)', offset: 0.55 },
        { opacity: 0, transform: 'none' }
      ], { at: 400, dur: 760, ease: 'inout' });
      if (diya) {
        tl.add($('.d-flame', diya), [{ opacity: 0, scale: '0.06', offset: 0 }, { opacity: 1, scale: '0.45', offset: 0.3 }], { at: 700, dur: 620, ease: 'soft' });
        tl.add($$('.d-glow', diya), [{ opacity: 0, offset: 0 }], { at: 760, dur: 900 });
        tl.add($('.d-smoke-sway', diya), [{ opacity: 0, offset: 0 }], { at: 1300, dur: 1000 });
      }
      tl.add($('.closing__pool', el), [{ opacity: 0, transform: 'scale(0.5)', offset: 0 }], { at: 1000, dur: 1000, ease: 'soft' });

      // The stars appear one by one
      var stars = $('.closing__panel > .nw-stars', el) || $('.nw-stars', el);
      if (stars) {
        var kids = shuffle(Array.prototype.slice.call(stars.children), 11), step = kids.length ? Math.min(70, 900 / kids.length) : 0;
        tl.add(stars, { opacity: [0, 1] }, { at: 0, dur: 10 });
        kids.forEach(function (s, i) { tl.add(s, [{ opacity: 0, offset: 0 }], { at: Math.round(1200 + i * step), dur: 520 }); });
      }
    });
  }

  /* ---------------------------------------------------------------------------------------------------------
     Start
     --------------------------------------------------------------------------------------------------------- */
  function init() {
    var sky = document.getElementById('sky'), questions = document.getElementById('questions'), closing = document.getElementById('closing');
    var hasScenes = !!(window.Scenes && window.Scenes.define);
    if (sky && !sky.hidden) {
      var api = initSky(sky);
      if (api && hasScenes) defineSky(api);
      loopGuard(sky);
    }
    if (questions && !questions.hidden) { initQuestions(questions); if (hasScenes) defineQuestions(); }
    if (closing) { initClosing(closing); if (hasScenes) defineClosing(); loopGuard(closing); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
/* end of home-lower.js */
