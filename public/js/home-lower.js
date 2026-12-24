/* Genuine Astrologer — Home, lower sections.
   1. The sky on the day you were born (#sky): the sky wheel's opening (the disc opens and its rim draws, the ring of
      rashis turns about 20° into place as the stars come up, the nine grahas appear from the Moon outward). The birth
      date and the grahas' travels are src/scripts/home-sky.ts.
   2. Before you book (#questions): the words stand from the start; the branch's shadow falls on the stone.
   3. The closing invitation (#closing): the lamp is lit (spark, flame, its light over the arch).
   4. Loop guard for these sections' living layers (the sky's turning starfield, the closing's
      twinkling stars, flame and smoke): they run only while their host is on screen, the tab is visible, the scene has
      started and the device does not ask for reduced motion (css/base.css pauses every [data-loop] without .is-live).
   Uses: js/scene.js (Scenes.define), js/night-window.js (the turning sky).
   Classic script, no globals. */
(function () {
  'use strict';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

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
  function defineSky() {
    window.Scenes.define('sky', function (el, tl, ctx) {
      var up = function (n) { return 'translateY(' + ctx.px(n) + 'px)'; };
      // Words first: the heading, its line, the date field and the words under the wheel are there within a second
      tl.add($('#sky-title', el), { opacity: [0, 1], transform: [up(14), 'none'] }, { at: 0, dur: 620 });
      tl.add($('.sky__line', el), { opacity: [0, 1], transform: [up(10), 'none'] }, { at: 110, dur: 600 });
      tl.add($('.sky__form', el), { opacity: [0, 1], transform: [up(8), 'none'] }, { at: 180, dur: 520 });
      tl.add($('.sky__answer', el), { opacity: [0, 1] }, { at: 320, dur: 520 });
      // 1. The disc opens from its centre and its polished rim draws round it, from the top
      tl.add($('.wheel__ground', el), [{ clipPath: 'circle(6% at 50% 50%)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { clipPath: 'circle(50% at 50% 50%)', opacity: 1 }], { at: 60, dur: 900, ease: 'soft' });
      tl.add($('.wheel__glow', el), { opacity: [0, 1] }, { at: 520, dur: 1200, ease: 'soft' });
      $$('.wheel__rim .rim-band, .wheel__rim .rim-edge', el).forEach(function (c, i) {
        tl.add(c, { strokeDashoffset: ['1', '0'] }, { at: 120 + (i ? 60 : 0), dur: 1000, ease: 'inout' });
      });
      tl.add($('.wheel__rim .rim-shine', el), [{ opacity: 0 }, {}], { at: 980, dur: 520, ease: 'soft' });
      // 2. The ring of the twelve rashis turns about 20 degrees into place as the stars come up
      tl.add($('.wheel__signs', el), { opacity: [0, 1], transform: ['rotate(-20deg)', 'none'] }, { at: 260, dur: 1400, ease: 'soft' });
      tl.add($('.wheel__stars', el), { opacity: [0, 1] }, { at: 440, dur: 1100, ease: 'soft' });
      tl.add($('.wheel__orbits', el), { opacity: [0, 1] }, { at: 700, dur: 800, ease: 'soft' });
      // 3. The Earth in the middle, then the grahas in their places, from the Moon outward
      tl.add($('.sky__earth', el), { opacity: [0, 1], scale: ['0.6', '1'] }, { at: 620, dur: 620, ease: 'soft' });
      ['moon', 'mercury', 'venus', 'sun', 'mars', 'jupiter', 'saturn', 'rahu', 'ketu'].forEach(function (name, i) {
        tl.add($('.graha--' + name + ' .graha__ball', el), { opacity: [0, 1], scale: ['0.4', '1'] }, { at: 900 + i * 90, dur: 620, ease: 'soft' });
      });
    });
  }

  /* ---------------------------------------------------------------------------------------------------------
     2. Before you book
     --------------------------------------------------------------------------------------------------------- */
  function defineQuestions() {
    window.Scenes.define('questions', function (el, tl) {
      // The words are never hidden; the branch's shadow falls on the stone under them.
      tl.add($('.questions__shade', el), { opacity: [0, 0.42] }, { at: 0, dur: 1100, ease: 'soft' });
    });
  }

  /* ---------------------------------------------------------------------------------------------------------
     3. The closing invitation
     --------------------------------------------------------------------------------------------------------- */
  function defineClosing() {
    window.Scenes.define('closing', function (el, tl, ctx) {
      var up = function (n) { return 'translateY(' + ctx.px(n) + 'px)'; };
      // Words visible by 500 ms, buttons usable by 900 ms
      tl.add($('.closing__title', el), { opacity: [0, 1], transform: [up(12), 'none'] }, { at: 0, dur: 520 });
      tl.add($('.closing__hindi', el), { opacity: [0, 1], transform: [up(8), 'none'] }, { at: 90, dur: 520 });
      tl.add($('.closing__actions', el), { opacity: [0, 1], transform: [up(8), 'none'] }, { at: 220, dur: 540 });
      tl.add($('.closing__timings', el), { opacity: [0, 1] }, { at: 320, dur: 540 });

      // The lamp is lit: a spark at the wick, the flame rises from it, its light spreads over the arch
      tl.add($('.closing__spark', el), [
        { opacity: 0, transform: 'scale(0.2)' },
        { opacity: 1, transform: 'scale(1.25)', offset: 0.32 },
        { opacity: 0.95, transform: 'scale(1)', offset: 0.55 },
        { opacity: 0, transform: 'none' }
      ], { at: 500, dur: 760, ease: 'inout' });
      tl.add($('.closing__flame', el), [{ opacity: 0, transform: 'scale(0.3, 0.06)', offset: 0 }, { opacity: 1, transform: 'scale(0.6, 0.45)', offset: 0.3 }, { opacity: 1, transform: 'scale(1.03, 1.12)', offset: 0.72 }, { opacity: 1, transform: 'none' }], { at: 800, dur: 900, ease: 'soft' });
      tl.add($('.closing__pic--lit', el), { opacity: [0, 1] }, { at: 860, dur: 1300, ease: 'soft' });
    });
  }

  /* ---------------------------------------------------------------------------------------------------------
     Start
     --------------------------------------------------------------------------------------------------------- */
  function init() {
    var sky = document.getElementById('sky'), questions = document.getElementById('questions'), closing = document.getElementById('closing');
    var hasScenes = !!(window.Scenes && window.Scenes.define);
    if (sky && !sky.hidden) {
      if (hasScenes) defineSky();
      loopGuard(sky);
    }
    if (questions && !questions.hidden) { if (hasScenes) defineQuestions(); loopGuard(questions); }
    if (closing) { if (hasScenes) defineClosing(); loopGuard(closing); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
/* end of home-lower.js */
