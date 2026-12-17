/* Genuine Astrologer — the Readings page (/readings/), 05-other-pages.md §2 (owner: page builder B, session 3).
   - The frames' brass hairlines: SVG paths drawn to each frame's size (two halves from the top centre, so they can draw
     "both ways round"); the planet rests on the hairline at a corner.
   - Scenes (js/scene.js): "rg-intro" (the first screen, once per visit: the words, then the tiles in the first view);
     "rg-tile" (every other tile as it comes into view, the same story, shorter); "rg-answers"; "rg-closing".
   - Living layers: now and then one planet (on the tile most in view) slides round its frame to the next corner; in the
     closing, one of the six lights brightens at a time. Both stop off-screen and on a hidden tab; none under reduced
     motion.
   - Switch wording the shared switches cannot do alone: the note's links, the answers' variants, the tiles' ways to
     talk, "Ask on WhatsApp" for "Book this reading".
   Classic script, no globals; loads after js/scene.js and js/switches.js (defer). */
(function () {
  'use strict';
  var root = document.documentElement;
  var page = document.querySelector('.rg');
  if (!page || !window.Scenes) return;
  root.classList.add('rg-js');
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var F = window.SITE_FEATURES || {};
  function on(k) { return F[k] !== false; }
  function all(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function visible(el) { return el && !el.hidden && el.offsetParent !== null; }

  /* ---------- 1. Switch wording ---------- */
  var wa = on('whatsapp'), book = on('booking');
  var readingsOn = F.readings || {};
  var note = page.querySelector('.rg-note');
  if (note) {
    var bcOff = readingsOn['birth-chart'] === false;
    if (bcOff) note.innerHTML = 'Not sure which to choose? ' + (wa ? '<a class="link" data-rg-ask>Ask Vinay on WhatsApp</a> first.' : '<a class="link" href="/contact/">Contact Vinay</a> first.');
    var ask = note.querySelector('[data-rg-ask]');
    if (ask && !wa) { ask.textContent = 'contact Vinay'; ask.href = '/contact/'; ask.removeAttribute('target'); ask.removeAttribute('rel'); ask.removeAttribute('data-wa'); }
    else if (ask && bcOff) { var src = document.querySelector('[data-wa]'); ask.href = src ? src.href : '/contact/'; ask.target = '_blank'; ask.rel = 'noopener'; }
  }
  all('.rg-qa').forEach(function (d) {
    var hide = (d.getAttribute('data-hide-when') || '').split(' ').filter(Boolean).some(function (k) {
      return F[k.replace(/_([a-z])/g, function (m, c) { return c.toUpperCase(); })] === false;
    });
    if (hide) { d.hidden = true; return; }
    var p = d.querySelector('[data-wa-off]');
    if (!p) return;
    var oq = p.getAttribute('data-oq-off'), wo = p.getAttribute('data-wa-off'), wq = p.getAttribute('data-wq-off');
    var oqOff = readingsOn['one-question'] === false;
    if (wq && oqOff && !wa) p.innerHTML = wq;          // WhatsApp and One question both off
    else if (oq && oqOff) p.innerHTML = oq;
    else if (wo && !wa) p.innerHTML = wo;
  });
  var FMT = { phone: 'phone', video: 'video', 'in-person': 'in person' };
  var fmtOn = F.formats || {};
  all('[data-formats]').forEach(function (el) {
    var list = el.getAttribute('data-formats').split(' ').filter(function (f) { return fmtOn[f] !== false; });
    if (list.length === el.getAttribute('data-formats').split(' ').length) return;
    if (!list.length) { el.hidden = true; return; }
    var words = list.map(function (f) { return FMT[f] || f; });
    var text = words.length > 1 ? words.slice(0, -1).join(', ') + ' or ' + words[words.length - 1] : words[0];
    el.textContent = text.charAt(0).toUpperCase() + text.slice(1);
  });
  if (!book && wa) all('.rg-book .btn__label').forEach(function (l) { l.textContent = 'Ask on WhatsApp'; });

  /* ---------- 2. The frames' hairlines and the planets' corners ---------- */
  var tiles = all('.rg-tile').filter(function (t) { return !t.hidden; });
  var CORNERS = 4;
  function geom(t) {
    var f = t.querySelector('.rg-frame'), cs = getComputedStyle(f);
    var w = f.clientWidth, h = f.clientHeight, hl = parseFloat(cs.getPropertyValue('--hl')) || 8, fr = parseFloat(cs.getPropertyValue('--fr')) || 24;
    return { w: w, h: h, hl: hl, W: w + 2 * hl, H: h + 2 * hl, R: fr + hl };
  }
  // a point at distance s along the hairline, clockwise from its top centre (SVG box coordinates)
  function perim(g, s) {
    var W = g.W, H = g.H, R = g.R, q = Math.PI * R / 2;
    var seg = [W / 2 - R, q, H - 2 * R, q, W - 2 * R, q, H - 2 * R, q, W / 2 - R], P = 0, i;
    for (i = 0; i < seg.length; i++) P += seg[i];
    s = ((s % P) + P) % P;
    for (i = 0; i < seg.length; i++) { if (s <= seg[i]) break; s -= seg[i]; }
    var a;
    switch (i) {
      case 0: return [W / 2 + s, 0];
      case 1: a = s / R; return [W - R + R * Math.sin(a), R - R * Math.cos(a)];
      case 2: return [W, R + s];
      case 3: a = s / R; return [W - R + R * Math.cos(a), H - R + R * Math.sin(a)];
      case 4: return [W - R - s, H];
      case 5: a = s / R; return [R - R * Math.sin(a), H - R + R * Math.cos(a)];
      case 6: return [0, H - R - s];
      case 7: a = s / R; return [R - R * Math.cos(a), R - R * Math.sin(a)];
      default: return [R + s, 0];
    }
  }
  function perimLength(g) { return 2 * (g.W - 2 * g.R) + 2 * (g.H - 2 * g.R) + 2 * Math.PI * g.R; }
  function cornerS(g, k) {      // the middle of corner k (0 top right, 1 bottom right, 2 bottom left, 3 top left)
    var q = Math.PI * g.R / 2;
    var s0 = g.W / 2 - g.R + q / 2;
    var steps = [0, q / 2 + (g.H - 2 * g.R) + q / 2, q / 2 + (g.W - 2 * g.R) + q / 2, q / 2 + (g.H - 2 * g.R) + q / 2];
    var s = s0;
    for (var i = 1; i <= k; i++) s += steps[i];
    return s;
  }
  function f1(n) { return Math.round(n * 10) / 10; }
  function halfPath(g, right) {
    var W = g.W, H = g.H, R = g.R, o = 0.5;          // half a pixel in, so the 1 px line is crisp
    var x0 = o, x1 = W - o, y0 = o, y1 = H - o, r = R - o;
    if (right) return 'M' + f1(W / 2) + ' ' + y0 + 'H' + f1(x1 - r) + 'A' + f1(r) + ' ' + f1(r) + ' 0 0 1 ' + f1(x1) + ' ' + f1(y0 + r) +
      'V' + f1(y1 - r) + 'A' + f1(r) + ' ' + f1(r) + ' 0 0 1 ' + f1(x1 - r) + ' ' + f1(y1) + 'H' + f1(W / 2);
    return 'M' + f1(W / 2) + ' ' + y0 + 'H' + f1(x0 + r) + 'A' + f1(r) + ' ' + f1(r) + ' 0 0 0 ' + f1(x0) + ' ' + f1(y0 + r) +
      'V' + f1(y1 - r) + 'A' + f1(r) + ' ' + f1(r) + ' 0 0 0 ' + f1(x0 + r) + ' ' + f1(y1) + 'H' + f1(W / 2);
  }
  function layout(t) {
    var g = geom(t);
    if (!g.w || !g.h) return;
    t._g = g;
    var svg = t.querySelector('.rg-line');
    svg.setAttribute('viewBox', '0 0 ' + f1(g.W) + ' ' + f1(g.H));
    var a = svg.querySelector('.rg-line__a'), b = svg.querySelector('.rg-line__b');
    a.setAttribute('d', halfPath(g, true)); b.setAttribute('d', halfPath(g, false));
    [a, b].forEach(function (p) { p.setAttribute('pathLength', '1'); p.setAttribute('stroke-dasharray', '1 1'); });
    placePlanet(t, t._corner || 0);
  }
  function placePlanet(t, k) {
    var g = t._g; if (!g) return;
    t._corner = k;
    var pt = perim(g, cornerS(g, k)), pl = t.querySelector('.rg-planet');
    if (t._move) { try { t._move.cancel(); } catch (e) {} t._move = null; }
    pl.style.setProperty('--px', f1(pt[0] - g.hl) + 'px');
    pl.style.setProperty('--py', f1(pt[1] - g.hl) + 'px');
  }
  tiles.forEach(layout);
  if ('ResizeObserver' in window) {
    var ro = new ResizeObserver(function (es) { es.forEach(function (e) { var t = e.target.closest('.rg-tile'); if (t) layout(t); }); });
    tiles.forEach(function (t) { ro.observe(t.querySelector('.rg-frame')); });
  } else window.addEventListener('resize', function () { tiles.forEach(layout); });

  /* ---------- 3. Which tiles open with the first screen; the others play as they come into view ---------- */
  var vh = window.innerHeight || 800;
  var firstTiles = tiles.filter(function (t) {
    var r = t.querySelector('.rg-frame').getBoundingClientRect();
    var seen = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    return r.height > 0 && seen / r.height >= 0.5;
  });
  tiles.forEach(function (t) { if (firstTiles.indexOf(t) < 0) t.setAttribute('data-scene', 'rg-tile'); });
  function colOf(t) {      // 1 for the right-hand (lower) column on laptops
    if (window.innerWidth < 600) return 0;
    var vis = tiles.filter(function (x) { return !x.hidden; });
    return vis.indexOf(t) % 2;
  }

  function tileStory(tl, t, ctx, o) {
    // o: { words, line, fill, planet } start times; o.k scales durations
    var k = o.k || 1;
    var paths = all('.rg-line path', t), pic = t.querySelector('.rg-pic'), img = pic.querySelector('img');
    var fr = (t._g && t._g.R - t._g.hl) || 24;
    tl.add(all('.rg-words [data-sc-hide]', t), { opacity: [0, 1], transform: ['translateY(' + ctx.px(8) + 'px)', 'none'] }, { at: o.words, dur: 400, ease: 'out', stagger: 40 });
    tl.add(t.querySelector('.rg-line'), { opacity: [1, 1] }, { at: o.line, dur: Math.round(800 * k), ease: 'linear' });
    tl.add(paths, { strokeDashoffset: [1, 0] }, { at: o.line, dur: Math.round(800 * k), ease: 'inout' });
    tl.add(pic, { opacity: [1, 1], clipPath: ['inset(100% 0 0 0 round ' + fr + 'px)', 'inset(0 0 0 0 round ' + fr + 'px)'] }, { at: o.fill, dur: Math.round(700 * k), ease: 'out' });
    if (img) tl.add(img, { transform: ['scale(1.03)', 'none'] }, { at: o.fill, dur: Math.round(700 * k), ease: 'out' });
    tl.add(t.querySelector('.rg-planet .orb'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(-28) + 'px) scale(0.8)', 'none'] }, { at: o.planet, dur: Math.round(600 * k), ease: 'out' });
  }
  // the hairline svg is hidden until its scene plays (no flash of a drawn line before it draws itself)
  tiles.forEach(function (t) { t.querySelector('.rg-line').setAttribute('data-sc-hide', ''); });

  Scenes.define('rg-intro', function (el, tl, ctx) {
    var W = [['.rg-h1', 0, 450, 12], ['.rg-twin', 100, 400, 12], ['.rg-lede', 180, 420, 12]];
    W.forEach(function (w) { tl.add(el.querySelector(w[0]), { opacity: [0, 1], transform: ['translateY(' + ctx.px(w[3]) + 'px)', 'none'] }, { at: w[1], dur: w[2], ease: 'out' }); });
    tl.add(el.querySelectorAll('.rg-note, .rg-actions'), { opacity: [0, 1] }, { at: 300, dur: 400, ease: 'out' });
    tl.add(el.querySelector('.rg-window'), { opacity: [0, 1] }, { at: 0, dur: 1600, ease: 'out' });
    firstTiles.forEach(function (t, j) {
      tileStory(tl, t, ctx, { words: 150 + 110 * j, line: 150 + 180 * j, fill: 700 + 180 * j, planet: 1450 + 150 * j });
    });
  });
  Scenes.define('rg-tile', function (el, tl, ctx) {
    var d = colOf(el) * 180;
    tileStory(tl, el, ctx, { words: 60 + d, line: d, fill: 420 + d, planet: 950 + d, k: 0.85 });
  });

  Scenes.define('rg-answers', function (el, tl, ctx) {
    tl.add(el.querySelectorAll('.rg-answers__head [data-sc-hide]'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(12) + 'px)', 'none'] }, { at: 0, dur: 550, ease: 'out', stagger: 90 });
    tl.add(all('.rg-qa', el).filter(function (d) { return !d.hidden; }), { opacity: [0, 1], transform: ['translateX(' + ctx.px(-32) + 'px)', 'none'] }, { at: 200, dur: 560, ease: 'out', stagger: 80 });
  });

  Scenes.define('rg-closing', function (el, tl, ctx) {
    tl.add(el.querySelector('.close-panel__title'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(12) + 'px)', 'none'] }, { at: 0, dur: 450, ease: 'out' });
    tl.add(el.querySelector('.close-panel__line'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(10) + 'px)', 'none'] }, { at: 100, dur: 400, ease: 'out' });
    tl.add(el.querySelectorAll('.close-panel__actions, .close-panel__meta'), { opacity: [0, 1] }, { at: 300, dur: 450, ease: 'out', stagger: 100 });
    var shoot = el.querySelector('.rg-shoot');
    if (shoot) tl.add(shoot, [
      { opacity: 0, transform: 'translateX(0)' }, { opacity: 1, offset: 0.2 }, { opacity: 0.9, offset: 0.7 },
      { opacity: 0, transform: 'translateX(' + ctx.px(240) + 'px)' }], { at: 300, dur: 900, ease: 'out' });
    tl.add(el.querySelectorAll('.rg-light'), { opacity: [0, 1], transform: ['scale(0.6)', 'none'] }, { at: 800, dur: 300, ease: 'out', stagger: 200 });
  });
  // the lights are hidden until the closing plays (they are decoration; the words never wait for them)
  all('.rg-light').forEach(function (l) { l.setAttribute('data-sc-hide', ''); });

  /* ---------- 4. Living layers ---------- */
  function liveOK() { return !mqReduce.matches && document.visibilityState === 'visible'; }
  var ratios = new Map();
  if ('IntersectionObserver' in window) {
    var tio = new IntersectionObserver(function (es) { es.forEach(function (e) { ratios.set(e.target, e.intersectionRatio); }); }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    tiles.forEach(function (t) { tio.observe(t.querySelector('.rg-frame')); });
  }
  function settled(t) {
    var s = t.closest('[data-scene]');
    return !s || s.classList.contains('sc-done');
  }
  function moveOne() {
    if (!liveOK()) return;
    var best = null, br = 0.5;
    tiles.forEach(function (t) { var r = ratios.get(t.querySelector('.rg-frame')) || 0; if (r >= br && settled(t) && !t._move) { best = t; br = r; } });
    if (!best || !best._g) return;
    var g = best._g, from = cornerS(g, best._corner || 0), next = ((best._corner || 0) + 1) % CORNERS;
    var to = cornerS(g, next), P = perimLength(g);
    if (to <= from) to += P;
    var p0 = perim(g, from), frames = [], N = 28;
    for (var i = 0; i <= N; i++) {
      var p = perim(g, from + (to - from) * i / N);
      frames.push({ transform: 'translate(' + f1(p[0] - p0[0]) + 'px, ' + f1(p[1] - p0[1]) + 'px)' });
    }
    var pl = best.querySelector('.rg-planet');
    var anim = pl.animate(frames, { duration: 2400, easing: Scenes.ease.inout, fill: 'forwards' });
    best._move = anim;
    anim.onfinish = function () { if (best._move === anim) { best._move = null; placePlanet(best, next); anim.cancel(); } };
  }
  var moveTimer = 0;
  function armMoves() {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(function () { moveOne(); armMoves(); }, 9000 + Math.random() * 3000);
  }
  // the window light drifts only while the first screen is on screen, after its opening, on a visible tab
  var pageSeen = false;
  function pageLive() { page.classList.toggle('is-live', pageSeen && liveOK() && page.classList.contains('sc-done')); }
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { pageSeen = es[0].isIntersecting; pageLive(); }, { rootMargin: '-10% 0px -10% 0px' }).observe(page.querySelector('.rg-window'));
  page.addEventListener('scene:done', function (e) { if (e.target === page) { armMoves(); pageLive(); } });
  if (mqReduce.matches) clearTimeout(moveTimer);

  // the closing: one light at a time brightens
  var close = document.querySelector('.rg-close');
  var lights = all('.rg-light'), lightTimer = 0, lightOn = false, lastLight = -1;
  function lightStep() {
    lights.forEach(function (l) { l.classList.remove('is-bright'); });
    if (!lightOn || !liveOK() || !lights.length) return;
    var i;
    do { i = Math.floor(Math.random() * lights.length); } while (lights.length > 1 && i === lastLight);
    lastLight = i;
    void lights[i].offsetWidth;
    lights[i].classList.add('is-bright');
    lightTimer = setTimeout(lightStep, 3000);
  }
  var closePanel = close && close.querySelector('.close-panel');
  function lightLive(onScreen) {
    // the night panel's twinkling stars (css/base.css pauses every [data-loop] without .is-live)
    var started = close && (close.classList.contains('sc-playing') || close.classList.contains('sc-done'));
    if (closePanel) closePanel.classList.toggle('is-live', !!started && onScreen && liveOK());
    var want = onScreen && close && close.classList.contains('sc-done') && liveOK();
    if (want === lightOn) return;
    lightOn = want; clearTimeout(lightTimer);
    if (want) lightTimer = setTimeout(lightStep, 600); else lights.forEach(function (l) { l.classList.remove('is-bright'); });
  }
  var closeSeen = false;
  if (close && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { closeSeen = es[0].isIntersecting; lightLive(closeSeen); }, { threshold: 0 }).observe(close.querySelector('.close-panel') || close);
    close.addEventListener('scene:done', function () { lightLive(closeSeen); });
    close.addEventListener('scene:start', function () { lightLive(closeSeen); });
  }
  document.addEventListener('visibilitychange', function () { pageLive(); lightLive(closeSeen); if (document.visibilityState !== 'visible') clearTimeout(moveTimer); else if (page.classList.contains('sc-done')) armMoves(); });
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', function () { pageLive(); lightLive(closeSeen); });
})();
