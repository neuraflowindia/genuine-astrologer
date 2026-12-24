/* Genuine Astrologer — About Vinay (/about/): a day with him, four scenes (js/scene.js), words first in each:
   "ab-top" (first view in a visit): the window's light comes up the wall; "ab-letter": the sheet is laid on the linen, then he
   signs it; "ab-shelf": his things are set down one after another and the lamp is lit last; "ab-close": the moon comes up.
   Living layers ([data-loop], css): only on screen, on a visible tab and where the device allows motion. Every keyframe
   list ends at the element's natural state. Classic script, no globals. */
(function () {
  'use strict';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function one(s, r) { return r.querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call(r.querySelectorAll(s)); }

  if (window.Scenes && window.Scenes.define) {
    var S = window.Scenes;
    S.define('ab-top', function (el, tl, ctx) {
      tl.add(all('.ab-h1, .ab-top__twin, .ab-top__lede, .ab-top__actions', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(10) + 'px)', 'none'] }, { at: 0, dur: 520, stagger: 60 });
      var sun = one('.ab-morning__sun', el), frame = one('.ab-frame', el);
      if (sun) tl.add(sun, { opacity: [0, 1], transform: ['translate(-2.4%, -3.6%)', 'none'] }, { at: 150, dur: 1900, ease: 'soft' });
      if (frame) tl.add(frame, { opacity: [0, 1], transform: ['translateY(' + ctx.px(16) + 'px)', 'none'] }, { at: 100, dur: 700 });
    });
    S.define('ab-letter', function (el, tl, ctx) {
      tl.add(one('.ab-sheet', el), { opacity: [0, 1, 1], transform: ['translate(' + ctx.px(26) + 'px, ' + ctx.px(34) + 'px) rotate(1.8deg)', 'none'] }, { at: 0, dur: 900, ease: 'soft' });
      tl.add(one('.ab-ink', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(-14) + 'px) scale(1.03)', 'none'] }, { at: 350, dur: 700, ease: 'soft' });
      tl.add(one('.ab-sign__hand', el), { clipPath: ['inset(-10% 100% -10% -5%)', 'inset(-10% -5% -10% -5%)'] }, { at: 800, dur: 1300, ease: 'inout' });
    });
    S.define('ab-shelf', function (el, tl, ctx) {
      all('.ab-thing', el).forEach(function (t, i) {
        tl.add(t, { opacity: [0, 1], transform: ['translateY(' + ctx.px(-16) + 'px)', 'none'] }, { at: 100 + i * 160, dur: 620, ease: 'soft' });
      });
      tl.add(one('.ab-lamp__flame', el), { opacity: [0, 1], transform: ['scale(0.3)', 'none'] }, { at: 1000, dur: 520 });
      tl.add(one('.ab-lamp__glow', el), { opacity: [0, 1], transform: ['scale(0.35)', 'none'] }, { at: 1050, dur: 1400, ease: 'soft' });
    });
    S.define('ab-close', function (el, tl) {
      tl.add(one('.ab-moon', el), { opacity: [0.25, 1], transform: ['translate(-4%, 17%)', 'none'] }, { at: 0, dur: 2000, ease: 'soft' });
    });
  }

  var hosts = all('main [data-loop]', document), seen = new Map();
  function sync() { hosts.forEach(function (h) { h.classList.toggle('is-live', !!seen.get(h) && !mqReduce.matches && document.visibilityState === 'visible'); }); }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { seen.set(e.target, e.isIntersecting); }); sync(); }, { rootMargin: '80px 0px' });
    hosts.forEach(function (h) { io.observe(h); });
  }
  document.addEventListener('visibilitychange', sync);
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', sync);
  sync();
})();
