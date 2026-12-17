/* Genuine Astrologer — the "page not found" page (05-other-pages.md §9; critique 10, must-fix 7). Owner: page builder A.
   Classic script, loaded after js/night-window.js (which draws the live sky in the frame); no globals.
   Opening, scene "notfound" (about 1.1 s; the first view of that address in a visit, js/scene.js):
     words  h1 0 → 450 ms, Hindi line 100 → 500 ms, line 180 → 600 ms (rise 12 px, ease-out); button and links
            fade in 300 → 700 ms (usable by 1 s)
     1      the night gathers in its frame: the frame fades in 0 → 700 ms while the sky's ink settles from 103.5 % scale
            0 → 1,200 ms (soft); the stars come out 400 → 1,100 ms (opacity only; no blur anywhere). This page does it
            itself rather than with js/night-window.js's data-nw-gather, so it plays once per visit like every opening.
     2      the Moon appears at the sky's left: opacity 0 → 1, 700 → 1,100 ms
   Living layer (css/page-notfound.css): the Moon crosses the sky inside the frame (10 % → 90 % of its width, a gentle arc,
   48 s), fades out, and sets out again from the left 6 s later. It runs only after the opening, while the frame is on
   screen and the tab is visible (.is-live on the [data-loop] frame); under reduced motion it rests a third of the way
   across. No motion controls (rule 10.9). */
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
      tl.add(frame, { opacity: [0, 1] }, { at: 0, dur: 700, ease: 'soft' });
      tl.add(frame.querySelector('.nw-ink'), { transform: ['scale(1.035)', 'none'] }, { at: 0, dur: 1200, ease: 'soft' });
      tl.add(frame.querySelector('.nw-stars'), { opacity: [0, 1] }, { at: 400, dur: 700, ease: 'out' });
      tl.add(el.querySelector('.nf-moon'), { opacity: [0, 1] }, { at: 700, dur: 400, ease: 'out' });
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
