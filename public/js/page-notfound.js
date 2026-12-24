/* Genuine Astrologer — the "page not found" page. Classic script; no globals.
   Opening, scene "notfound", first view in a visit, about 2.7 s: a written page hangs whole between its pegs; at 500 ms it tears
   across from the left, then swings down on its right end and comes to rest. The card with the message hangs there from the start.
   Afterwards the page sways a little and the light drifts (.is-live): only on screen, on a visible tab, never under reduced motion. */
(function () {
  'use strict';
  var section = document.querySelector('.nf');
  if (!section) return;
  var still = window.matchMedia('(prefers-reduced-motion: reduce)');

  if (window.Scenes) window.Scenes.define('notfound', function (el, tl) {
    var hang = parseFloat(getComputedStyle(el.querySelector('.nf-place')).getPropertyValue('--hang')) || -20;
    var turn = function (share) { return (hang * share).toFixed(2) + 'deg'; };
    var swing = 'cubic-bezier(0.4, 0, 0.6, 1)';
    tl.add(el.querySelector('.nf-sheet'), { opacity: [1, 1], clipPath: ['inset(0 0 0 0)', 'inset(0 0 0 100%)'] }, { at: 500, dur: 420, ease: 'cubic-bezier(0.5, 0, 0.8, 0.7)' });
    tl.add(el.querySelector('.nf-page'), {
      rotate: ['0deg', turn(0.13), turn(1.42), turn(0.7), turn(1.17), turn(0.92), turn(1)],
      offset: [0, 0.2, 0.42, 0.6, 0.76, 0.89, 1],
      easing: ['cubic-bezier(0.5, 0, 1, 0.6)', 'cubic-bezier(0.45, 0.1, 0.5, 1)', swing, swing, swing, swing, 'linear']
    }, { at: 500, dur: 2200, ease: 'linear' });
  });

  var started = false, seen = !('IntersectionObserver' in window);
  function set() { section.classList.toggle('is-live', started && seen && document.visibilityState === 'visible' && !still.matches); }
  section.addEventListener('scene:done', function () { started = true; set(); }, { once: true });
  if (!seen) new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); set(); }).observe(section);
  document.addEventListener('visibilitychange', set);
  if (still.addEventListener) still.addEventListener('change', set);
})();
