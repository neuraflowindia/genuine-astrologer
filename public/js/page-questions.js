/* Genuine Astrologer — Questions (05-other-pages.md §6; photograph and night panel: chunk 06). Owner: page builder A. Classic script, loaded last (defer);
   no globals. The questions, their answers and the counts are drawn by the server.
   1. Scenes (js/scene.js; one easing family; words readable by 600 ms, links usable by 1 s):
        "questions" (first screen, about 1.4 s, the first view in a visit):
          words   h1 0 → 450 ms, Hindi 100 → 500, lede 180 → 600 (rise 12 px); the ask link fades 300 → 700
          1       the photograph fades in (0 → 450 ms) and settles in its frame (scale 1.05 → 1, 0 → 1,400 ms)
          2       the index rows arrive (opacity, y 8 → 0) 150 ms on, 80 ms apart; their points light in turn
                  (saffron over stone, scale 0.8 → 1) 330 ms on
        "qgroup" (each group, once per page view, as it comes into view): heading 0 → 450 ms, line 100 → 520 ms; the
          margin line draws down 0 → 700 ms (ease-in-out); the rows arrive 150 ms on, 60 ms apart, each point lighting
          as its row lands
        "qclose": heading and line rise; the middle way (Book) first 0 → 400 ms, the two beside it 200 → 700 ms
   2. Living layer: soft light drifts over the photograph, only on screen, on a visible tab, never under reduced motion;
      the closing panel's sky and moon ring (js/night-window.js, js/finish.js).
   3. Deep links: #q-… opens that answer on load and when the address changes.
   4. The companion (laptops, fix round 1): .qp-side (the group index and the invitation to ask) is sticky beside the
      questions; .is-stuck once it is pinned (a framed still life joins it, the one for that group), and the group being read is marked
      (aria-current="true", its point's ring, --primary). */
(function () {
  'use strict';
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* 1. Scenes ---------------------------------------------------------------------------------------------------- */
  if (window.Scenes) {
    var S = window.Scenes;
    var rise = function (tl, t, at, dur, y) { if (t) tl.add(t, { opacity: [0, 1], transform: ['translateY(' + y + 'px)', 'none'] }, { at: at, dur: dur, ease: 'out' }); };
    S.define('questions', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.qp-h1'), 0, 450, y);
      rise(tl, el.querySelector('.qp-hindi'), 100, 400, y);
      rise(tl, el.querySelector('.qp-lede'), 180, 420, y);
      tl.add(el.querySelector('.qp-ask'), { opacity: [0, 1] }, { at: 300, dur: 400, ease: 'out' });
      tl.add(el.querySelector('.qp-photo'), { opacity: [0, 1] }, { at: 0, dur: 450, ease: 'out' });
      tl.add(el.querySelector('.qp-photo__media img'), { transform: ['scale(1.05)', 'none'] }, { at: 0, dur: 1400, ease: 'soft' });
      var rows = all('.qp-index__row', el).filter(function (r) { return !r.hidden; });
      tl.add(rows, { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 150, dur: 420, ease: 'out', stagger: 80 });
      tl.add(rows.map(function (r) { return r.querySelector('.qq-pt__lit'); }), { opacity: [0, 1], transform: ['scale(0.8)', 'none'] }, { at: 330, dur: 300, ease: 'out', stagger: 80 });
    });
    S.define('qgroup', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.qg__h'), 0, 450, y);
      rise(tl, el.querySelector('.qg__line'), 100, 420, y);
      tl.add(el.querySelector('.qg__rail'), { transform: ['scaleY(0)', 'none'] }, { at: 0, dur: 700, ease: 'inout' });
      var rows = all('.qq', el).filter(function (r) { return !r.hidden; });
      tl.add(rows, { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 150, dur: 420, ease: 'out', stagger: 60 });
      tl.add(rows.map(function (r) { return r.querySelector('.qq-pt__lit'); }), { opacity: [0, 1], transform: ['scale(0.8)', 'none'] }, { at: 330, dur: 300, ease: 'out', stagger: 60 });
    });
    S.define('qclose', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.qp-close__h'), 0, 450, y);
      rise(tl, el.querySelector('.qp-close__line'), 100, 420, y);
      tl.add(el.querySelector('.qp-close__mid'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 0, dur: 400, ease: 'out' });
      tl.add(el.querySelectorAll('.qp-close__side'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 200, dur: 500, ease: 'out' });
    });
  }

  /* 2. The light over the photograph: runs only on screen, on a visible tab ------------------------------------------- */
  var photo = document.querySelector('.qp-photo');
  if (photo && 'IntersectionObserver' in window) {
    var seen = false;
    var lit = function () { photo.classList.toggle('is-live', seen && document.visibilityState === 'visible' && !mq.matches); };
    new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); lit(); }).observe(photo);
    document.addEventListener('visibilitychange', lit);
    if (mq.addEventListener) mq.addEventListener('change', lit);
  }

  /* 3. Deep links ------------------------------------------------------------------------------------------------------ */
  function openFromHash() {
    var id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return; }
    var row = id && document.getElementById(id);
    if (row && row.matches('details.qq') && !row.hidden) {
      row.open = true;
      requestAnimationFrame(function () { row.scrollIntoView({ block: 'start' }); });
    }
  }
  openFromHash();
  window.addEventListener('hashchange', openFromHash);

  /* 4. The companion ------------------------------------------------------------------------------------------------- */
  var side = document.querySelector('.qp-side');
  var index = document.querySelector('.qp-index');
  var groups = all('.qg').filter(function (g) { return !g.hidden; });
  var links = groups.map(function (g) { return index && index.querySelector('a[href="#' + g.id + '"]'); });
  var stills = all('.qp-side__still .still__pic');
  var mqLaptop = window.matchMedia('(min-width: 1024px)');
  if (side && index && groups.length) {
    var current = null, rq = 0;
    var sync = function () {
      rq = 0;
      var stickTop = parseFloat(getComputedStyle(side).top) || 0;
      side.classList.toggle('is-stuck', mqLaptop.matches && window.scrollY > 0 && side.getBoundingClientRect().top <= stickTop + 1);
      var head = (document.querySelector('.site-header') || { offsetHeight: 84 }).offsetHeight;
      var line = head + window.innerHeight * 0.35, cur = null;
      groups.forEach(function (g, i) { if (g.getBoundingClientRect().top <= line && g.getBoundingClientRect().bottom > head) cur = links[i]; });
      if (cur === current) return;
      current = cur;
      links.forEach(function (a) {
        if (!a) return;
        a.classList.toggle('is-current', a === cur);
        if (a === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
      if (cur) stills.forEach(function (p, i) { p.classList.toggle('is-on', i === links.indexOf(cur)); });
    };
    var onScroll = function () { if (!rq) rq = requestAnimationFrame(sync); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    if (mqLaptop.addEventListener) mqLaptop.addEventListener('change', onScroll);
    sync();
  }
})();
