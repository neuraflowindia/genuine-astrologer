/* Genuine Astrologer — About Vinay (/about/): the page's five scenes and its living layers (05-other-pages.md §5).
   Owner: page builder D. Markup pages/about/; styles css/page-about.css. Uses window.Scenes (js/scene.js): every keyframe
   list ends at the element's natural CSS state; transform, opacity and clip-path only; words readable by 600 ms, buttons
   usable by 1,000 ms (opacity only; pointer events are never switched off). Living layers run only on screen, on a
   visible tab and after their section's scene (.is-live); never under reduced motion (a still frame). No motion controls.
   Classic script, no globals. */
(function () {
  'use strict';
  var Sc = window.Scenes;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function q(el, s) { return el.querySelector(s); }
  function qa(el, s) { return Array.prototype.slice.call(el.querySelectorAll(s)); }
  function shown(list) { return list.filter(function (n) { return n && !n.closest('[hidden]'); }); }
  function rise(px) { return ['translateY(' + px + 'px)', 'none']; }

  /* A living layer: .is-live while its section's scene is done, the host is on screen and the tab is visible. */
  function living(host) {
    if (!host) return;
    var section = host.closest('[data-scene]'), started = false, seen = false;
    function upd() { host.classList.toggle('is-live', started && seen && document.visibilityState === 'visible' && !reduce.matches); }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); upd(); }, { rootMargin: '40px 0px' }).observe(host);
    } else { seen = true; }
    document.addEventListener('visibilitychange', upd);
    if (reduce.addEventListener) reduce.addEventListener('change', upd);
    if (section) {
      section.addEventListener('scene:done', function () { started = true; upd(); });
      if (section.classList.contains('sc-done')) { started = true; }
    } else { started = true; }
    upd();
  }

  if (Sc) {
    /* 1. First screen (about 2.6 s): W the words · 1 the jharokha appears, shutters closed · 2 the shutters part about
       their outer hinges, the turning panels darken · 3 morning light arrives: the veil lifts, the light band slides in. */
    Sc.define('ab-top', function (el, tl, ctx) {
      tl.add(q(el, '.ab-h1'), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 0, dur: 450 });
      tl.add(q(el, '.ab-top__twin'), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 100, dur: 400 });
      tl.add(q(el, '.ab-top__lede'), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 180, dur: 420 });
      tl.add([q(el, '.ab-top__actions'), q(el, '.ab-facts')], { opacity: [0, 1] }, { at: 300, dur: 400, stagger: 60 });
      tl.add(q(el, '.ab-jk'), { opacity: [0, 1], transform: ['scale(0.98)', 'none'] }, { at: 100, dur: 600 });
      tl.add(qa(el, '.ab-jk__shutter'), { transform: ['scaleX(1)', 'scaleX(0.13)'] }, { at: 650, dur: 1250, ease: 'inout' });
      tl.add(qa(el, '.ab-jk__shade'), { opacity: [0, 0.35] }, { at: 650, dur: 1250, ease: 'inout' });
      tl.add(q(el, '.ab-jk__veil'), { opacity: [0.18, 0] }, { at: 1200, dur: 1300 });
      tl.add(q(el, '.ab-jk__band'), { opacity: [0, 1], transform: ['translate(-7.6%, -6.5%)', 'none'] }, { at: 1200, dur: 1300 });
    });

    /* 2. "The way I read" (about 1.3 s): the words fade · 1 the mat is laid · 2 the panel settles into it · 3 the seal. */
    Sc.define('ab-way', function (el, tl, ctx) {
      tl.add([q(el, '.ab-way__text h2'), q(el, '.ab-way__body'), q(el, '.ab-way__more')], { opacity: [0, 1] }, { at: 0, dur: 500, stagger: 60 });
      tl.add(q(el, '.ab-mat'), { opacity: [0, 1], transform: rise(ctx.px(24)) }, { at: 0, dur: 700 });
      tl.add(q(el, '.ab-panel'), { opacity: [0, 1], transform: ['scale(1.03)', 'none'] }, { at: 400, dur: 800, ease: 'soft' });
      tl.add(q(el, '.ab-panel__seal'), { opacity: [0, 1], transform: ['scale(0.9)', 'none'] }, { at: 900, dur: 400 });
    });

    /* 3. The promise (about 1.4 s): the heading · 1 the two lists arrive from either side · 2 the beam levels. */
    Sc.define('ab-promise', function (el, tl, ctx) {
      var phone = ctx.phone;
      tl.add(q(el, '.ab-promise__title'), { opacity: [0, 1] }, { at: 0, dur: 450 });
      tl.add(q(el, '.ab-list--yes'), { opacity: [0, 1], transform: [phone ? 'translateY(' + ctx.px(16) + 'px)' : 'translateX(-24px)', 'none'] }, { at: 0, dur: 700 });
      tl.add(q(el, '.ab-list--no'), { opacity: [0, 1], transform: [phone ? 'translateY(' + ctx.px(16) + 'px)' : 'translateX(24px)', 'none'] }, { at: phone ? 160 : 0, dur: 700 });
      tl.add(q(el, '.ab-balance__beam'), { transform: ['rotate(4deg)', 'none'] }, { at: 600, dur: 800, ease: 'inout' });
      tl.add(q(el, '.ab-balance__pan--l'), { transform: ['translateY(-3.9px)', 'none'] }, { at: 600, dur: 800, ease: 'inout' });
      tl.add(q(el, '.ab-balance__pan--r'), { transform: ['translateY(3.9px)', 'none'] }, { at: 600, dur: 800, ease: 'inout' });
    });

    /* 4. Readings with Vinay (about 1.2 s): the rows are readable at once (88 %); each row's planet lights in turn,
       120 ms apart, and its row comes to full strength with it. */
    Sc.define('ab-readings', function (el, tl) {
      tl.add(shown([q(el, '.ab-readings__head h2'), q(el, '.ab-readings__line'), q(el, '.ab-readings__more--top'), q(el, '.ab-readings__more--end')]), { opacity: [0, 1] }, { at: 0, dur: 450, stagger: 60 });
      shown(qa(el, '.ab-row')).forEach(function (row, i) {
        var at = 300 + i * 120, li = row.closest('[data-reading]');
        tl.add(q(row, '.ab-orb'), { opacity: [0.35, 1], transform: ['scale(0.86)', 'none'] }, { at: at, dur: 420 });
        tl.add(row, { opacity: [0.88, 1] }, { at: at, dur: 420 });
        if (li) tl.add(q(el, '.ab-sky__p[data-for="' + li.getAttribute('data-reading') + '"]'), { opacity: [0.35, 1] }, { at: at, dur: 420 });
      });
    });

    /* 5. Closing (about 2.1 s): words by 500 ms, buttons by 900 ms · 1 the window's outline · 2 the moon rises from the
       sill inside the opening · 3 its halo blooms · 4 the stars come out. */
    Sc.define('ab-close', function (el, tl, ctx) {
      tl.add([q(el, '.ab-close__title'), q(el, '.ab-close__line')], { opacity: [0, 1], transform: rise(ctx.px(10)) }, { at: 0, dur: 450, stagger: 60 });
      tl.add([q(el, '.ab-close__actions'), q(el, '.ab-close__timings')], { opacity: [0, 1] }, { at: 300, dur: 450, stagger: 80 });
      tl.add(q(el, '.ab-mw__outline'), { opacity: [0, 1] }, { at: 0, dur: 500 });
      var moon = q(el, '.ab-mw__rise');
      tl.add(moon, { opacity: [0, 1] }, { at: 300, dur: 240 });
      tl.add(moon, { transform: ['translateY(190px)', 'none'] }, { at: 300, dur: 1300, ease: 'out' });
      tl.add(q(el, '.ab-mw__halo'), { opacity: [0, 1], transform: ['scale(0.8)', 'none'] }, { at: 1100, dur: 800 });
      tl.add(q(el, '.ab-mw__stars'), { opacity: [0, 1] }, { at: 1200, dur: 200 });
      tl.add(qa(el, '.ab-mw__stars > *'), { opacity: [0, 1], transform: ['scale(0.4)', 'none'] }, { at: 1200, dur: 500, stagger: 70 });
    });
  }

  function init() {
    living(document.querySelector('.ab-jk'));
    living(document.querySelector('.ab-close__art'));
    living(document.querySelector('.ab-sky'));
    // a reading that is switched off: its planet on the ring stays faint, so the ring never points at a missing row
    var F = window.SITE_FEATURES || {};
    Array.prototype.forEach.call(document.querySelectorAll('.ab-sky__p[data-for]'), function (p) {
      if (F.readings && F.readings[p.getAttribute('data-for')] === false) p.classList.add('is-off');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
