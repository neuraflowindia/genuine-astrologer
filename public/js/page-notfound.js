/* Genuine Astrologer — the "page not found" page. Classic script; no globals.
   Opening, scene "notfound" (about 1.6 s; the first view of that address in a visit, js/scene.js): the words rise (h1 0 to
   450 ms, the Hindi line and the line by 600 ms, the button and links by 700 ms); behind them the wall eases back, and the
   Moon comes up over the arch's sill.
   Living layer (css/page-notfound.css): the Moon crosses the opening (48 s), sets, and rises again. It runs only after the
   opening, while the frame is on screen and the tab is visible (.is-live on the [data-loop] frame); under reduced motion it
   rests high in the opening. No motion controls (rule 10.9). */
(function () {
  'use strict';
  var section = document.querySelector('.nf');
  var frame = document.querySelector('.nf-frame');
  if (!section || !frame) return;
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');

  if (window.Scenes) {
    window.Scenes.define('notfound', function (el, tl, ctx) {
      var y = ctx.px(12);
      function rise(t, at, dur) { if (t) tl.add(t, { opacity: [0, 1], transform: ['translateY(' + y + 'px)', 'none'] }, { at: at, dur: dur, ease: 'out' }); }
      rise(el.querySelector('.nf__h1'), 0, 450);
      rise(el.querySelector('.nf__hindi'), 100, 400);
      rise(el.querySelector('.nf__line'), 180, 420);
      tl.add(el.querySelectorAll('.nf__actions, .nf__links'), { opacity: [0, 1] }, { at: 300, dur: 400, ease: 'out' });
      tl.add(frame, { opacity: [0, 1] }, { at: 0, dur: 600, ease: 'soft' });
      tl.add(frame.querySelector('picture'), { transform: ['scale(1.05)', 'none'] }, { at: 0, dur: 1600, ease: 'soft' });
      tl.add(el.querySelector('.nf-moon'), { transform: ['translateY(150%)', 'none'] }, { at: 200, dur: 1400, ease: 'out' });
    });
  }

  var started = false, visible = false;
  function refresh() { frame.classList.toggle('is-live', started && visible && document.visibilityState === 'visible' && !mq.matches); }
  section.addEventListener('scene:done', function () { started = true; refresh(); }, { once: true });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { es.forEach(function (e) { visible = e.isIntersecting; }); refresh(); }, { threshold: 0 }).observe(frame);
  } else { visible = true; }
  document.addEventListener('visibilitychange', refresh);
  if (mq.addEventListener) mq.addEventListener('change', refresh);
})();
