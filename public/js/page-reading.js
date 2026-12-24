/* Genuine Astrologer — a reading page (/readings/<slug>/). Scenes (js/scene.js), all small, words first:
   "rp-top" (first view of the address in a visit): the visitor's question is written on the paper by the niche;
   "rp-covers": the light comes round the reading's planet (the Sun itself rises);
   "rp-review": the letters are let down; "rp-closing": the planet comes up over the corner of the panel.
   Living layers ([data-loop], css): the branch's shadow, the planets' slow drift; only while on screen, on a visible tab
   and where the device allows motion. Classic script, no globals. */
(function () {
  'use strict';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function one(s, r) { return r.querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call(r.querySelectorAll(s)); }

  if (window.Scenes && window.Scenes.define) {
    var S = window.Scenes;
    S.define('rp-top', function (el, tl, ctx) {
      tl.add(all('.rp-h1, .rp-twin, .rp-lede, .rp-facts, .rp-actions', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(10) + 'px)', 'none'] }, { at: 0, dur: 520, stagger: 60 });
      tl.add(one('.rp-ask span', el), { opacity: [0, 1], clipPath: ['inset(0 0 100% 0)', 'inset(0 0 -10% 0)'] }, { at: 450, dur: 1300, ease: 'soft' });
    });
    S.define('rp-covers', function (el, tl) {
      var night = one('.rp-planet__night i', el), away = el.classList.contains('rp-night--mirror') ? 1 : -1;
      if (night) tl.add(night, { transform: ['none', 'translateX(' + away * 100 + '%)'] }, { at: 0, dur: 2200, ease: 'inout' });
      else tl.add(one('.rp-planet img', el), { opacity: [0.25, 1], transform: ['translateY(9%) scale(0.97)', 'none'] }, { at: 0, dur: 1800, ease: 'soft' });
    });
    S.define('rp-review', function (el, tl, ctx) {
      all('.rp-letter', el).forEach(function (l, i) { tl.add(l, { transform: ['translateY(' + ctx.px(-20) + 'px) rotate(-1.4deg)', 'none'] }, { at: i * 160, dur: 900, ease: 'soft' }); });
    });
    S.define('rp-closing', function (el, tl) {
      tl.add(one('.rp-close__planet', el), { transform: ['translate(9%, 34%)', 'none'], opacity: [0.3, 1] }, { at: 100, dur: 1900, ease: 'soft' });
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
