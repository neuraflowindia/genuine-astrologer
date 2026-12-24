/* Genuine Astrologer — Home, middle sections: Meet Vinay (#about), Kind words (#reviews), How a reading works (#how).
   - Scenes (js/scene.js): 'about' (the window's light crosses his wall, or his picture in its frame),
     'reviews' (three letters are laid down one after another), 'how' (the night band: a pale-brass thread is
     drawn out between four pins, the travelling planet glides along it and rests on each pin as its step comes
     forward, then becomes the letter's seal; on phones each step comes forward as it scrolls into view and the planet
     makes only the last leg). The How band's star-thread edges draw in from the centre as each comes into view.
   - Kind words: three letters side by side (one on phones); the arrows, or a swipe, lay the next ones; letters out of
     sight are inert; nothing turns by itself; instant under reduced motion.
   - Living layer: Meet Vinay's light drifts only after its scene, while on screen and while the tab is visible.
   Every keyframe list ends at the element's natural CSS state (the page rests on plain CSS).
   Classic script, loaded with <script defer> after js/scene.js; no globals. */
(function () {
  'use strict';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function reduced() { return mqReduce.matches; }
  function smooth(t) { return t * t * (3 - 2 * t); }                  // the site's soft in-out for travel
  var S = window.Scenes;

  /* Keyboard focus arriving before a section's scene has started (tabbing ahead of the scroll) settles it at once,
     so a focused button is never invisible. (js/scene.js settles scenes that are already playing.) */
  function settleOnFocus(sec) {
    if (!sec) return;
    sec.addEventListener('focusin', function () {
      if (sec.classList.contains('sc-done')) return;
      if (!sec.classList.contains('sc-playing') && S && S.play) S.play(sec);
      document.getAnimations().forEach(function (a) {
        var t = a.effect && a.effect.target;
        if (!t || !sec.contains(t) || a.timeline !== document.timeline) return;
        if (window.CSSAnimation && a instanceof window.CSSAnimation) return;
        if (window.CSSTransition && a instanceof window.CSSTransition) return;
        try { a.finish(); } catch (e) { /* already done */ }
      });
    });
  }
  ['about', 'reviews', 'how'].forEach(function (id) { settleOnFocus(document.getElementById(id)); });

  /* ---------------------------------------------------------------------------------------------------------- */
  /* Meet Vinay                                                                                                  */
  /* ---------------------------------------------------------------------------------------------------------- */
  var about = document.getElementById('about');
  if (about && S) {
    S.define('about', function (el, tl, ctx) {
      var rise = 'translateY(' + ctx.px(12) + 'px)';
      var beam = $('.about__beam', el);
      tl.add([$('.about__title', el), $('.about__quote', el)], { opacity: [0, 1], transform: [rise, 'none'] }, { at: 0, dur: 550, ease: 'out', stagger: 70 });
      if (beam) {           // his own wall: the window's light crosses it once, then rests on it around the words
        tl.add($('.about__facts', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 450, dur: 400, ease: 'out' });
        tl.add($('.about__actions', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 500, dur: 400, ease: 'out' });
        tl.add(beam, [
          { transform: 'translateX(-60%) skewX(-16deg)', opacity: 0 },
          { opacity: 0.9, offset: 0.25 },
          { opacity: 0.7, offset: 0.7 },
          { transform: 'translateX(200%) skewX(-16deg)', opacity: 0 }
        ], { at: 100, dur: 1700, ease: 'inout' });
        tl.add($('.about__window', el), { opacity: [0, 1], transform: ['translateX(-' + ctx.px(60) + 'px)', 'none'] }, { at: 500, dur: 1300, ease: 'soft' });
        return;
      }
      // framed: the panel settles back a breath while the light arrives on it
      tl.add($('.about__portrait', el), { opacity: [0, 1], transform: ['scale(1.025)', 'none'] }, { at: 100, dur: 900, ease: 'soft' });
      tl.add([$('.about__facts', el), $('.about__actions', el)], { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 550, dur: 400, ease: 'out', stagger: 40 });
      // morning light crosses the portrait from left to right …
      tl.add($('.portrait__light', el), [
        { transform: 'translateX(-125%) skewX(-14deg)', opacity: 0 },
        { opacity: 0.95, offset: 0.22 },
        { opacity: 0.85, offset: 0.68 },
        { transform: 'translateX(170%) skewX(-14deg)', opacity: 0 }
      ], { at: 300, dur: 1700, ease: 'inout' });
      // … and settles as a gentle glow on its upper right
      tl.add($('.portrait__glow', el), { opacity: [0, 1], transform: ['scale(1.06)', 'none'] }, { at: 1250, dur: 1000, ease: 'soft' });
    });
    // The living layer: the light drifts only once the scene has played, while on screen and the tab is visible.
    loop(about, $('.portrait__glow, .about__window', about));
  }

  function loop(section, host) {
    if (!host) return;
    var started = false, onScreen = false;
    function sync() { host.classList.toggle('is-live', started && onScreen && document.visibilityState === 'visible' && !reduced()); }
    section.addEventListener('scene:done', function () { started = true; sync(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { onScreen = es[es.length - 1].isIntersecting; sync(); }).observe(section);
    } else { onScreen = true; }
    document.addEventListener('visibilitychange', sync);
    if (mqReduce.addEventListener) mqReduce.addEventListener('change', sync);
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* Kind words                                                                                                  */
  /* ---------------------------------------------------------------------------------------------------------- */
  var kind = document.getElementById('reviews');
  if (kind) {
    var table = $('.kind__letters', kind);
    var letters = $$('.letter', table);
    var live = $('[data-kind-live]', kind);
    var now = $('[data-kind-now]', kind);
    var mqOne = window.matchMedia('(max-width: 899.98px)');
    var n = letters.length, first = 0, running = [];
    var LAY = 'cubic-bezier(0.16, 1, 0.3, 1)';

    function room() { return Math.min(mqOne.matches ? 1 : 3, n); }      // how many letters lie side by side
    function shown() { return letters.filter(function (l) { return l.hasAttribute('data-slot') && !l.hasAttribute('inert'); }); }
    function lay() {
      letters.forEach(function (l, i) {
        var slot = i - first, on = slot >= 0 && slot < room();
        if (on) { l.setAttribute('data-slot', String(slot)); l.removeAttribute('inert'); }
        else { l.removeAttribute('data-slot'); l.setAttribute('inert', ''); }
      });
      if (now) now.textContent = String(first + 1);
    }
    /* The next letters (or the ones before): the ones on the table are taken up, the new ones are laid down one after
       another from a little above. The last page is always a full one. */
    function go(dir) {
      var size = room(), last = n - size;
      if (last <= 0) return;
      first = dir > 0 ? (first >= last ? 0 : Math.min(first + size, last)) : (first <= 0 ? last : Math.max(first - size, 0));
      running.forEach(function (a) { try { a.cancel(); } catch (e) { /* already done */ } });
      running = [];
      if (reduced() || typeof table.animate !== 'function') { lay(); announce(); return; }
      var up = table.animate({ opacity: [1, 0], transform: ['none', 'translateY(-14px)'] }, { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
      running.push(up);
      up.onfinish = function () {
        lay();
        up.cancel();
        shown().forEach(function (l, i) {
          running.push(l.animate({ opacity: [0, 1], transform: ['translateY(-40px) rotate(' + (i % 2 ? 2.4 : -2.4) + 'deg)', 'none'] }, { duration: 520, delay: i * 90, easing: LAY, fill: 'backwards' }));
        });
        announce();
      };
    }
    function announce() {
      if (!live) return;
      var to = first + room();
      live.textContent = room() > 1 ? 'Reviews ' + (first + 1) + ' to ' + to + ' of ' + n : 'Review ' + to + ' of ' + n;
    }
    $$('[data-kind]', kind).forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-kind') === 'next' ? 1 : -1); });
    });
    // a sideways swipe on the letters (phones and pens; vertical scrolling stays free)
    var sx = null, sy = 0, sid = null;
    table.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse') return; sx = e.clientX; sy = e.clientY; sid = e.pointerId; });
    table.addEventListener('pointerup', function (e) {
      if (sx === null || e.pointerId !== sid) return;
      var dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
    });
    table.addEventListener('pointercancel', function () { sx = null; });
    function fit() { first = Math.min(first, n - room()); lay(); }      // the screen turned or resized
    if (mqOne.addEventListener) mqOne.addEventListener('change', fit);
    lay();

    if (S) S.define('reviews', function (el, tl, ctx) {
      // The words are never hidden: the heading stands, and the letters, held just over the table until now (home-middle.css),
      // are let down onto it one after another.
      shown().forEach(function (l, i) {
        tl.add(l, { transform: ['translateY(-1.25rem) rotate(' + (i % 2 ? 1.6 : -1.6) + 'deg)', 'none'] }, { at: i * 110, dur: 720, ease: 'out' });
      });
    });
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* How a reading works                                                                              */
  /* ---------------------------------------------------------------------------------------------------------- */
  var how = document.getElementById('how');
  if (how) {
    var steps = $$('.step', how);
    var planet = $('.how__planet', how);

    function centre(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    function tr(p) { return p.x.toFixed(2) + 'px ' + p.y.toFixed(2) + 'px'; }

    /* Laptop: the planet's way along the thread, as translate keyframes relative to the fourth pin (where it
       comes to rest). Each leg glides with a soft in-out and ends on the thread at the next pin. */
    function threadKeyframes(t0, legs) {
      var svg = $('.how__thread', how), path = $('path', svg), vb = svg.viewBox.baseVal;
      var sr = svg.getBoundingClientRect(), L = path.getTotalLength(), N = 480, pts = [], acc = [0];
      for (var i = 0; i <= N; i++) {
        var q = path.getPointAtLength(L * i / N);
        pts.push({ x: sr.left + q.x / vb.width * sr.width, y: sr.top + q.y / vb.height * sr.height });
        if (i) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
      }
      var pins = steps.map(function (s) { return centre($('.step__pin', s)); });
      var origin = pins[pins.length - 1];
      function rel(p) { return { x: p.x - origin.x, y: p.y - origin.y }; }
      // the point on the thread nearest to each pin
      var rest = pins.map(function (m) {
        var best = 0, bd = Infinity;
        pts.forEach(function (p, j) { var d = Math.hypot(p.x - m.x, p.y - m.y); if (d < bd) { bd = d; best = j; } });
        return best;
      });
      var start = 0; while (start < N && acc[start] < 18) start++;
      var idx = [start].concat(rest);
      var total = legs[legs.length - 1][1] - t0, kf = [];
      function push(p, t) { kf.push({ translate: tr(rel(p)), offset: Math.min(1, Math.max(0, (t - t0) / total)) }); }
      push(pts[start], t0);
      legs.forEach(function (leg, li) {
        var a = acc[idx[li]], b = acc[idx[li + 1]], STEPS = 22;
        push(pts[idx[li]], leg[0]);
        for (var s = 1; s <= STEPS; s++) {
          var target = a + (b - a) * smooth(s / STEPS), j = idx[li];
          while (j < N && acc[j] < target) j++;
          push(pts[j], leg[0] + (leg[1] - leg[0]) * s / STEPS);
        }
      });
      kf.push({ translate: 'none', offset: 1 });
      // keep offsets strictly increasing for every browser
      for (var k = 1; k < kf.length; k++) if (kf[k].offset < kf[k - 1].offset) kf[k].offset = kf[k - 1].offset;
      return kf;
    }

    if (S) S.define('how', function (el, tl, ctx) {
      var rise = 'translateY(' + ctx.px(12) + 'px)';
      tl.add([$('h2', el), $('.how__line', el)], { opacity: [0, 1], transform: [rise, 'none'] }, { at: 0, dur: 550, ease: 'out', stagger: 70 });
      if (ctx.phone) return;                        // phones: the steps come forward one by one as they are seen
      // 1. the thread is drawn out from the left, and each pin catches it as it passes
      tl.add($('.how__thread', el), { clipPath: ['inset(-20px 100% -20px 0)', 'inset(-20px 0% -20px 0)'] }, { at: 200, dur: 1000, ease: 'inout' });
      steps.forEach(function (s, i) {
        tl.add($('.step__pin', s), { opacity: [0, 1], transform: ['scale(0.4)', 'none'] }, { at: 300 + i * 230, dur: 380, ease: 'out' });
      });
      // 2. the words are there within half a second; the four photographs rise, one just after the other
      steps.forEach(function (s, i) {
        tl.add($('.step__text', s), { opacity: [0, 1], transform: ['translateY(' + ctx.px(6) + 'px)', 'none'] }, { at: 60 * i, dur: 420, ease: 'out' });
        tl.add($('.step__mark', s), { opacity: [0, 1], transform: ['translateY(' + ctx.px(26) + 'px)', 'none'] }, { at: 100 * i, dur: 900, ease: 'soft' });
      });
      // 3. the travelling planet glides along the thread; as it rests on each pin, that step's arch is drawn in light
      var kf, legs = [[620, 1000], [1060, 1500], [1560, 2000], [2060, 2500]];
      try { kf = threadKeyframes(520, legs); } catch (e) { kf = null; }
      if (!kf) return;
      tl.add(planet, { opacity: [0, 1] }, { at: 480, dur: 380, ease: 'soft' });
      tl.add(planet, kf, { at: 520, dur: legs[3][1] - 520, ease: 'linear' });
      steps.forEach(function (s, i) {
        tl.add($('.step__arch-lit', s), [
          { opacity: 1, strokeDasharray: '0 1' }, { opacity: 1, strokeDasharray: '1 1', offset: 0.62 }, { opacity: 0, strokeDasharray: '1 1' }
        ], { at: legs[i][1] - 120, dur: 1300, ease: 'inout' });
      });
    });

    /* Phones: each step comes forward as it scrolls into view. */
    var phoneMode = window.innerWidth < 900 && !reduced() && 'IntersectionObserver' in window && typeof how.animate === 'function';
    if (phoneMode) {
      how.classList.add('how--stepwise');
      var sceneStarted = false, waiting = [];
      how.addEventListener('scene:start', function () { sceneStarted = true; setTimeout(function () { waiting.splice(0).forEach(reveal); }, 350); });
      how.addEventListener('scene:done', function () { if (!sceneStarted) { sceneStarted = true; waiting.splice(0).forEach(reveal); } });
      var sio = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (!e.isIntersecting) return;
          sio.unobserve(e.target);
          if (sceneStarted) reveal(e.target); else waiting.push(e.target);
        });
      }, { threshold: 0.6, rootMargin: '0px 0px -8% 0px' });
      steps.forEach(function (s) { sio.observe(s); });
      // never leave a step hidden if the page is printed or something goes wrong
      window.addEventListener('beforeprint', function () { steps.forEach(function (s) { s.classList.add('is-in'); }); });
    }
    // steps seen together come forward one after another, about a quarter of a second apart
    var nextFree = 0;
    function reveal(s) {
      if (s.__queued || s.classList.contains('is-in')) return;
      s.__queued = true;
      var now = performance.now(), wait = Math.max(0, nextFree - now);
      nextFree = Math.max(now, nextFree) + 260;
      if (wait) setTimeout(function () { show(s); }, wait); else show(s);
    }
    function show(s) {
      s.classList.add('is-in');
      var e = 'cubic-bezier(0.22, 1, 0.36, 1)';
      $('.step__mark', s).animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 600, easing: e, fill: 'backwards' });
      $('.step__text', s).animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: e, fill: 'backwards' });
    }

    /* The band's own edges: a pale-brass star thread at its top and bottom draws in once from the centre (about 1 s)
       when it comes fully into view; its stars open as the line reaches them. Shown at once under reduced motion. */
    var edges = $$('.how__edge', how);
    if (edges.length && !reduced() && 'IntersectionObserver' in window) {
      edges.forEach(function (e) {
        $$('.how__edge-star, .how__edge-dot', e).forEach(function (s) {
          var at = parseFloat(s.style.getPropertyValue('--at'));
          s.style.setProperty('--d', String(Math.round(Math.abs((isFinite(at) ? at : 50) - 50) / 50 * 860 + 60)));
        });
      });
      how.classList.add('how--edges');
      var eio = new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-drawn'); eio.unobserve(en.target); } });
      }, { threshold: 1, rootMargin: '0px 0px -4% 0px' });
      edges.forEach(function (e) { eio.observe(e); });
      window.addEventListener('beforeprint', function () { edges.forEach(function (e) { e.classList.add('is-drawn'); }); });
    }
  }
})();
/* end of home-middle.js */
