/* Genuine Astrologer — the wall and the window of Book and My booking (src/components/book/BookingWindow.astro): the leaf
   shadow and the stars move only on screen, on a visible tab and after the opening (.is-live; css/base.css pauses every
   [data-loop] without it), and never when the device asks for reduced motion. */
(function () {
  'use strict';
  var section = document.querySelector('.bk'), mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!section) return;
  var hosts = Array.prototype.slice.call(section.querySelectorAll('.bk-wall [data-loop], .bk-win[data-loop]')), seen = hosts.map(function () { return !window.IntersectionObserver; });
  var started = !section.hasAttribute('data-scene');
  function refresh() {
    hosts.forEach(function (h, i) { h.classList.toggle('is-live', started && seen[i] && !mq.matches && document.visibilityState === 'visible'); });
  }
  section.addEventListener('scene:done', function (e) { if (e.target === section) { started = true; refresh(); } });
  if (window.IntersectionObserver) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { seen[hosts.indexOf(e.target)] = e.isIntersecting; }); refresh(); });
    hosts.forEach(function (h) { io.observe(h); });
  }
  document.addEventListener('visibilitychange', refresh);
  if (mq.addEventListener) mq.addEventListener('change', refresh);
  refresh();
})();
