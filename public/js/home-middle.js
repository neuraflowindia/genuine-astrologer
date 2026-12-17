/* Genuine Astrologer — Home, middle sections: Meet Vinay (#about), Kind words (#reviews), How a reading works (#how).
   Owners (BUILD-CONTRACT.md §2b): builder 2 (Meet Vinay, Kind words); the Sky-and-How helper (How a reading works). Specification: ../00003-website-ideation/04-home-page.md §4–§6.
   - Scenes (js/scene.js): 'about' (morning light crosses the portrait; "Vinay" is written once in indigo ink),
     'reviews' (the letters arrive as a stack and settle), 'how' (the night band, session 3: a pale-brass thread is
     drawn out between four pins, the travelling planet glides along it and rests on each pin as its step comes
     forward, then becomes the letter's seal; on phones each step comes forward as it scrolls into view and the planet
     makes only the last leg). The How band's star-thread edges draw in from the centre as each comes into view.
   - Kind words: one letter at a time, chosen with the initials tabs (arrow keys, Home, End), Previous / Next or a
     swipe; hidden letters are inert; nothing turns by itself; instant under reduced motion.
   - Living layer: Meet Vinay's window glow drifts only after its scene, while on screen and while the tab is visible.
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
      tl.add([$('.about__title', el), $('.about__quote', el)], { opacity: [0, 1], transform: [rise, 'none'] }, { at: 0, dur: 550, ease: 'out', stagger: 70 });
      // the panel settles back a breath while the light arrives on it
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
      // his name is written once in indigo ink, which darkens a little as it dries
      var ink = $('.about__ink', el);
      tl.add(ink, { maskPosition: ['100% 0', '0% 0'], webkitMaskPosition: ['100% 0', '0% 0'] }, { at: 1000, dur: 1000, ease: 'cubic-bezier(0.38, 0.12, 0.42, 1)' });
      tl.add(ink, { opacity: [0.74, 1] }, { at: 1000, dur: 1300, ease: 'soft' });
    });
    // The living layer: the glow drifts only once the scene has played, while on screen and the tab is visible.
    loop(about, $('.portrait__glow', about));
    // The reading-room photograph shows over the designed ground once its file exists and has loaded.
    photoOverGround($('.portrait__photo', about));
  }

  /* A photograph over a finished drawn ground: it fades in once loaded; a missing file leaves the drawn ground. */
  function photoOverGround(pic) {
    var img = pic && $('img', pic);
    if (!img) return;
    var ok = function () { pic.classList.add('is-loaded'); }, bad = function () { pic.classList.add('is-missing'); };
    img.addEventListener('load', ok); img.addEventListener('error', bad);
    if (img.complete) { if (img.naturalWidth > 0) ok(); else if (img.currentSrc) bad(); }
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
    var stack = $('.kind__stack', kind);
    var letters = $$('.letter', stack);
    var tabs = $$('[role="tab"]', kind);
    var live = $('[data-kind-live]', kind);
    var current = 0, running = [];
    var n = letters.length;
    photoOverGround($('.kind__pic', kind));

    if (S) S.define('reviews', function (el, tl, ctx) {
      var rise = 'translateY(' + ctx.px(12) + 'px)';
      tl.add([$('h2', el), $('.kind__line', el)], { opacity: [0, 1], transform: [rise, 'none'] }, { at: 0, dur: 550, ease: 'out', stagger: 70 });
      tl.add($('.kind__mark', el), { opacity: [0, 1] }, { at: 150, dur: 750, ease: 'soft' });
      // the letters photograph settles back a breath under the heading (a quiet first stage) …
      tl.add($('.kind__photo', el), { opacity: [0, 1], transform: ['scale(1.025)', 'none'] }, { at: 80, dur: 900, ease: 'soft' });
      tl.add(stack, { opacity: [0, 1] }, { at: 200, dur: 500, ease: 'out' });
      // the letters arrive from the right as a stack, the back ones a breath earlier …
      var byPos = letters.slice().sort(function (a, b) { return +b.getAttribute('data-pos') - +a.getAttribute('data-pos'); });
      byPos.forEach(function (l, i) {
        var dx = ctx.phone ? 16 + (2 - i) * 4 : 48 + (2 - i) * 10;      // phones: short enough to stay inside the gutter
        tl.add(l, { translate: [dx + 'px 0', '0 0'] }, { at: 200 + i * 60, dur: 900 - i * 60, ease: 'soft' });
      });
      // … and the top letter straightens as it settles
      tl.add(letters[current], { rotate: ['4deg', '0deg'] }, { at: 200, dur: 1300, ease: 'cubic-bezier(0.5, 0, 0.3, 1)' });
      tl.add($('.kind__wisp', el), { opacity: [0, 1] }, { at: 600, dur: 900, ease: 'soft' });
      tl.add($('.kind__controls', el), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: 550, dur: 450, ease: 'out' });
    });

    function pos(i, k) { return (i - k + n) % n; }
    function setState(k) {
      letters.forEach(function (l, i) {
        var p = pos(i, k);
        l.setAttribute('data-pos', String(p));
        l.classList.toggle('is-top', p === 0);
        if (p === 0) l.removeAttribute('inert'); else l.setAttribute('inert', '');
      });
      tabs.forEach(function (t, i) {
        t.setAttribute('aria-selected', i === k ? 'true' : 'false');
        t.tabIndex = i === k ? 0 : -1;
      });
      current = k;
    }
    function finishRunning() { running.forEach(function (a) { try { a.finish(); } catch (e) {} }); running = []; }

    function go(k, opts) {
      opts = opts || {};
      finishRunning();
      k = ((k % n) + n) % n;
      if (k === current) return;
      var dir = pos(k, current) === 1 ? 1 : -1;          // 1: the next letter comes up; -1: the back letter comes out
      if (reduced() || typeof stack.animate !== 'function') { setState(k); announce(k, opts); return; }
      // where each letter stands now (the CSS positions), before the change
      var from = letters.map(function (l) { return getComputedStyle(l).transform; });
      var byPosNow = []; letters.forEach(function (l, i) { byPosNow[pos(i, current)] = i; });
      var T = []; byPosNow.forEach(function (i, p) { T[p] = from[i]; });
      var lift = window.innerWidth < 900 ? 8 : 12;
      var ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
      var DUR = 600;
      letters.forEach(function (l, i) {
        var p0 = pos(i, current), p1 = pos(i, k), kf;
        if (dir === 1 && p0 === 0) {          // the top letter lifts up and away, then settles at the back
          kf = [{ transform: T[0], easing: 'cubic-bezier(0.3, 0, 0.4, 1)' }, { transform: 'translate(10px, ' + -lift + 'px) rotate(3deg)', offset: 0.42, easing: ease }, { transform: T[2] }];
        } else if (dir === -1 && p0 === 2) { // the back letter rises out from behind and settles on top
          kf = [{ transform: T[2], easing: 'cubic-bezier(0.3, 0, 0.4, 1)' }, { transform: 'translate(-12px, ' + -lift + 'px) rotate(-3deg)', offset: 0.42, easing: ease }, { transform: T[0] }];
        } else {
          kf = [{ transform: T[p0] }, { transform: T[p1] }];
        }
        var a = l.animate(kf, { duration: DUR, easing: kf.length === 2 ? ease : 'linear' });
        running.push(a);
      });
      // the letters change places in depth halfway, while the lifted one is clear of the stack
      var swap = setTimeout(function () { setState(k); }, DUR * 0.42);
      running.push({ finish: function () { clearTimeout(swap); setState(k); } });
      announce(k, opts);
    }
    function by(delta, opts) { finishRunning(); go(current + delta, opts); }   // counted from where the stack really is
    function announce(k, opts) {
      if (!opts.announce || !live) return;
      var who = $('.letter__name', letters[k]);
      live.textContent = 'Review ' + (k + 1) + ' of ' + n + (who ? ', ' + who.textContent.replace(/^—\s*/, '') : '');
    }

    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { go(i); });
      t.addEventListener('keydown', function (e) {
        var k = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') k = (i + 1) % n;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') k = (i - 1 + n) % n;
        else if (e.key === 'Home') k = 0;
        else if (e.key === 'End') k = n - 1;
        if (k === null) return;
        e.preventDefault(); go(k); tabs[k].focus();
      });
    });
    $$('[data-kind]', kind).forEach(function (b) {
      b.addEventListener('click', function () { by(b.getAttribute('data-kind') === 'next' ? 1 : -1, { announce: true }); });
    });
    // a sideways swipe on the stack (phones and pens; vertical scrolling stays free)
    var sx = null, sy = 0, sid = null;
    stack.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse') return; sx = e.clientX; sy = e.clientY; sid = e.pointerId; });
    stack.addEventListener('pointerup', function (e) {
      if (sx === null || e.pointerId !== sid) return;
      var dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4) by(dx < 0 ? 1 : -1, { announce: true });
    });
    stack.addEventListener('pointercancel', function () { sx = null; });
    setState(0);
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* How a reading works (session 3: the Sky-and-How helper)                                                     */
  /* ---------------------------------------------------------------------------------------------------------- */
  var how = document.getElementById('how');
  if (how) {
    var steps = $$('.step', how);
    var planet = $('.how__planet', how);
    var ringed = $$('.how__ringed', how);
    var glow = $('.how__glow', how);

    function centre(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    function sealOffset() {
      var cs = getComputedStyle(planet), t = (cs.translate || '0 0').split(' ');
      return { x: parseFloat(t[0]) || 0, y: parseFloat(t[1]) || 0 };
    }
    function tr(p) { return p.x.toFixed(2) + 'px ' + p.y.toFixed(2) + 'px'; }

    /* Laptop: the planet's way along the thread, as translate keyframes relative to the fourth drawing's centre (where
       it rests, settled, as the seal). Each leg glides with a soft in-out and ends on the thread at the next pin. */
    function threadKeyframes(t0, legs, sealAt, sealEnd) {
      var svg = $('.how__thread', how), path = $('path', svg), vb = svg.viewBox.baseVal;
      var sr = svg.getBoundingClientRect(), L = path.getTotalLength(), N = 480, pts = [], acc = [0];
      for (var i = 0; i <= N; i++) {
        var q = path.getPointAtLength(L * i / N);
        pts.push({ x: sr.left + q.x / vb.width * sr.width, y: sr.top + q.y / vb.height * sr.height });
        if (i) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
      }
      var pins = steps.map(function (s) { return centre($('.step__pin', s)); });
      var origin = centre($('.step__mark', steps[steps.length - 1]));
      function rel(p) { return { x: p.x - origin.x, y: p.y - origin.y }; }
      // the point on the thread nearest to each pin
      var rest = pins.map(function (m) {
        var best = 0, bd = Infinity;
        pts.forEach(function (p, j) { var d = Math.hypot(p.x - m.x, p.y - m.y); if (d < bd) { bd = d; best = j; } });
        return best;
      });
      var start = 0; while (start < N && acc[start] < 18) start++;
      var idx = [start].concat(rest);
      var total = sealEnd - t0, kf = [];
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
      // the last leg: a gentle curve down from the fourth pin into the envelope's seal
      var P = rel(pts[idx[idx.length - 1]]), Sx = sealOffset(), C = { x: (P.x + Sx.x) / 2 + 26, y: (P.y + Sx.y) / 2 - 4 };
      push(pts[idx[idx.length - 1]], sealAt);
      for (var s2 = 1; s2 <= 20; s2++) {
        var u = smooth(s2 / 20), v = 1 - u;
        kf.push({ translate: tr({ x: v * v * P.x + 2 * v * u * C.x + u * u * Sx.x, y: v * v * P.y + 2 * v * u * C.y + u * u * Sx.y }), offset: (sealAt - t0 + (sealEnd - sealAt) * s2 / 20) / total });
      }
      kf[kf.length - 1].offset = 1;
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
      // 2. the four drawings wait, quiet, until the planet reaches their pin; the words are readable early (55 % by
      //    600 ms) and come to full with their drawing
      var ARRIVE = [1000, 1450, 1900, 2350];
      steps.forEach(function (s, i) {
        var a = ARRIVE[i], end = a + 450, dur = end - 250;
        tl.add($('.step__art', s), [
          { opacity: 0, transform: 'translateY(' + ctx.px(6) + 'px) scale(0.94)', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { opacity: 0.42, transform: 'translateY(' + ctx.px(6) + 'px) scale(0.94)', offset: 400 / dur },
          { opacity: 0.42, transform: 'translateY(' + ctx.px(6) + 'px) scale(0.94)', offset: (a - 250) / dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { opacity: 1, transform: 'none' }
        ], { at: 250, dur: dur, ease: 'linear' });
        var tdur = a + 400 - 250;
        tl.add($('.step__text', s), [
          { opacity: 0, transform: 'translateY(' + ctx.px(6) + 'px)', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { opacity: 0.55, transform: 'none', offset: 350 / tdur },
          { opacity: 0.55, transform: 'none', offset: (a - 250) / tdur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { opacity: 1, transform: 'none' }
        ], { at: 250, dur: tdur, ease: 'linear' });
      });
      // 3. the travelling planet: it appears at the thread's foot and glides along it, resting on each pin
      var kf;
      try { kf = threadKeyframes(520, [[620, 1000], [1030, 1450], [1480, 1900], [1930, 2350]], 2470, 2850); } catch (e) { kf = null; }
      if (!kf) return;
      tl.add(planet, { opacity: [0, 1] }, { at: 480, dur: 380, ease: 'soft' });
      tl.add(planet, kf, { at: 520, dur: 2850 - 520, ease: 'linear' });
      var seal = parseFloat(getComputedStyle(how).getPropertyValue('--seal-scale')) || 0.6;
      tl.add(planet, [
        { scale: 0.7, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }, { scale: 1, offset: 380 / 2370 },
        { scale: 1, offset: 1990 / 2370, easing: 'cubic-bezier(0.45, 0, 0.55, 1)' }, { scale: seal }
      ], { at: 480, dur: 2370, ease: 'linear' });
      // 4. at the fourth it becomes the seal: its ring and level line fade, it comes down onto the letter …
      tl.add(ringed, { opacity: [1, 0] }, { at: 2380, dur: 220, ease: 'soft' });
      // … and a soft saffron glow breathes once
      tl.add(glow, [{ opacity: 0 }, { opacity: 0.95, offset: 0.4 }, { opacity: 0 }], { at: 2800, dur: 550, ease: 'inout' });
    });

    /* Phones: each step comes forward as it scrolls into view; the planet makes only the last leg. */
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
      window.addEventListener('beforeprint', function () { steps.forEach(function (s) { s.classList.add('is-in'); }); planet.classList.add('is-shown'); });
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
      $('.step__art', s).animate([{ opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1 }], { duration: 600, easing: e, fill: 'backwards' });
      $('.step__text', s).animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 90, easing: e, fill: 'backwards' });
      if (s.classList.contains('step--seal')) lastLeg(s);
    }
    function lastLeg(s) {
      var R = $('.step__art', s).getBoundingClientRect().height / 2 + 26;     // on the dotted thread above the letter
      var Sx = sealOffset(), seal = parseFloat(getComputedStyle(how).getPropertyValue('--seal-scale')) || 0.42;
      var D = 1500, from = { x: 0, y: -R };
      planet.classList.add('is-shown');
      var kf = [{ translate: tr(from), scale: 0.7, opacity: 0, offset: 0 }, { translate: tr(from), scale: 1, opacity: 1, offset: 0.3 }, { translate: tr(from), scale: 1, opacity: 1, offset: 0.6 }];
      for (var i = 1; i <= 12; i++) {
        var u = smooth(i / 12);
        kf.push({ translate: tr({ x: from.x + (Sx.x - from.x) * u, y: from.y + (Sx.y - from.y) * u }), scale: 1 + (seal - 1) * u, opacity: 1, offset: 0.6 + 0.4 * i / 12 });
      }
      planet.animate(kf, { duration: D, delay: 250, easing: 'linear', fill: 'backwards' });
      ringed.forEach(function (g) { g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 250 + D * 0.56, easing: 'ease-out', fill: 'backwards' }); });
      glow.animate([{ opacity: 0 }, { opacity: 0.95, offset: 0.4 }, { opacity: 0 }], { duration: 550, delay: 250 + D - 60, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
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
