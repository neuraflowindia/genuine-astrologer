/* Genuine Astrologer — Readings (/readings/). Scenes (js/scene.js): "rg-wall" (once per visit): the words are there at
   once and the light reaches the niches one after another; "rg-help": the words settle on the wall. Living layer: the
   branch's shadow (css), only while the wall is on screen, the tab is visible and the device allows motion.
   Classic script, no globals. */
(function () {
  'use strict';
  var wall = document.querySelector('.rg');
  if (!wall) return;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  if (window.Scenes && window.Scenes.define) {
    window.Scenes.define('rg-wall', function (el, tl, ctx) {
      tl.add(all('.rg-h1, .rg-twin, .rg-note', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(10) + 'px)', 'none'] }, { at: 0, dur: 520, stagger: 60 });
      all('.rg-arch__in', el).forEach(function (niche, i) {
        tl.add(niche, { opacity: [0, 1] }, { at: 160 + i * 120, dur: 900, ease: 'soft' });
      });
    });
    window.Scenes.define('rg-help', function (el, tl, ctx) {
      tl.add(all('.rg-help__title, .rg-help__line, .rg-help__actions', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(12) + 'px)', 'none'] }, { at: 0, dur: 520, stagger: 80 });
    });
  }

  var loop = wall.querySelector('[data-loop]'), seen = true;
  function sync() { if (loop) loop.classList.toggle('is-live', seen && !mqReduce.matches && document.visibilityState === 'visible'); }
  if (loop && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); sync(); }, { rootMargin: '80px' }).observe(loop);
  }
  document.addEventListener('visibilitychange', sync);
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', sync);
  sync();
})();
