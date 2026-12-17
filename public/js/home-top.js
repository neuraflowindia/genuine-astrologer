/* Genuine Astrologer — Home, top sections (owners: the hero helper for §1 from session 3; builder 1; BUILD-CONTRACT.md).
   1. The first screen's opening (scene "hero", ../00003-website-ideation/04-home-page.md §2; session 3: the tulsi is
      sharp, no focus pull; the opening ends with the sun, the branch's shadows and the first planets), its living
      layer (the niche's stars and sparkles, an occasional shooting star, planets that come and go in the kundli's
      houses, motes in the beam; the CSS breeze), and on phones the measured end of the words.
   2. The readings chooser (scene "readings", §3): a real tab list on laptops (click, tap, arrow keys, Home, End;
      hover only highlights), rows that open their card in place on phones (one at a time); the card folds up and
      unfolds again from the chosen row; the pictures fade in when they have loaded.
   Classic script, loaded with defer after js/scene.js; exposes nothing. */
(function () {
  'use strict';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqPortrait = window.matchMedia('(max-aspect-ratio: 4/5)');
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function rise(px) { return ['translateY(' + px + 'px)', 'none']; }

  /* ------------------------------------------------------------------------------------------------------
     1. First screen
     ------------------------------------------------------------------------------------------------------ */
  var hero = document.querySelector('.hero');

  // Phones: the objects start below the words (the measured end of the words + air, never above 55 % of the screen)
  function measureWords() {
    if (!hero) return;
    if (!mqPortrait.matches) { hero.style.removeProperty('--words-end'); return; }
    var text = hero.querySelector('.hero__text');
    if (!text) return;
    var hr = hero.getBoundingClientRect(), tr = text.getBoundingClientRect();
    var end = Math.round(tr.bottom - hr.top + Math.max(28, hr.height * 0.045));
    hero.style.setProperty('--words-end', 'max(55cqh, ' + end + 'px)');
  }
  if (hero) {
    measureWords();
    var rq = 0;
    window.addEventListener('resize', function () { if (rq) return; rq = requestAnimationFrame(function () { rq = 0; measureWords(); }); }, { passive: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureWords);
    if (mqPortrait.addEventListener) mqPortrait.addEventListener('change', measureWords);
    document.addEventListener('switches:applied', measureWords);
  }

  // The living layer runs only while the first screen is on screen and the tab is visible
  var liveHooks = [];
  function liveWhileSeen(host) {
    if (!host) return;
    var seen = false, was = null;
    function apply() {
      var on = seen && document.visibilityState === 'visible' && !mqReduce.matches;
      host.classList.toggle('is-live', on);
      if (on !== was) { was = on; liveHooks.forEach(function (f) { f(on); }); }
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; apply(); }, { threshold: 0 }).observe(host);
    } else { seen = true; }
    document.addEventListener('visibilitychange', apply);
    if (mqReduce.addEventListener) mqReduce.addEventListener('change', apply);
    apply();
  }
  var heroScene = hero && hero.querySelector('.hero__scene');

  // The branch's shadow is not needed until the morning opens (about 3 s): its picture is made here once the page has
  // loaded, and fades in whenever it arrives, so the first view stays light and the markup holds no empty image
  var SHADE = 'img/hero/hero-leaf-shadow-';
  function loadLeafShade() {
    if (!hero) return;
    Array.prototype.forEach.call(hero.querySelectorAll('.hero__leafshade-pic'), function (holder) {
      if (holder.querySelector('img')) return;
      var pic = document.createElement('picture');
      [['(max-aspect-ratio: 4/5)', 'image/avif', SHADE + '768w.avif', ''],
       ['(max-aspect-ratio: 4/5)', 'image/webp', SHADE + '768w.webp', ''],
       ['', 'image/avif', SHADE + '1024w.avif 1024w, ' + SHADE + '1600w.avif 1600w', '80vw']].forEach(function (d) {
        var so = document.createElement('source');
        if (d[0]) so.media = d[0];
        so.type = d[1]; so.srcset = d[2]; if (d[3]) so.sizes = d[3];
        pic.appendChild(so);
      });
      var img = document.createElement('img');
      img.alt = ''; img.width = 1600; img.height = 1067; img.decoding = 'async';
      img.addEventListener('load', function () { img.classList.add('is-loaded'); }, { once: true });
      img.sizes = '80vw';
      img.srcset = SHADE + '1024w.webp 1024w, ' + SHADE + '1600w.webp 1600w';
      img.src = SHADE + '1600w.webp';
      pic.appendChild(img);
      holder.appendChild(pic);
      if (img.complete && img.naturalWidth) img.classList.add('is-loaded');
    });
  }
  if (document.readyState === 'complete') loadLeafShade(); else window.addEventListener('load', loadLeafShade, { once: true });

  /* The living pieces drawn by script: each runs on its own gentle clock, only while the first screen is live and
     after its opening has settled; nothing new starts off-screen, on a hidden tab or under reduced motion. */
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  var NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function settled() { return hero && hero.classList.contains('sc-done'); }
  function isLive() { return heroScene && heroScene.classList.contains('is-live'); }
  // A clock that ticks at random intervals while live; paused (no timer) otherwise
  function clock(minMs, maxMs, fn) {
    var t = 0;
    function arm() { clearTimeout(t); t = setTimeout(function () { t = 0; if (isLive() && settled()) fn(); if (isLive()) arm(); }, rand(minMs, maxMs)); }
    liveHooks.push(function (on) { if (on && settled()) arm(); else { clearTimeout(t); t = 0; } });
    if (hero) hero.addEventListener('scene:done', function () { if (isLive()) arm(); });
  }

  /* — The kundli's planets — */
  var PLANET_COLOURS = [
    { k: 'ink', c: '#1E1A17', hi: '#5A514B', sh: '#0B0908' },
    { k: 'saffron', c: '#E2965B', hi: '#F7C996', sh: '#A8612F' },
    { k: 'sand', c: '#EAD2B2', hi: '#FFF6E8', sh: '#B89C77' },
    { k: 'charcoal', c: '#594E49', hi: '#93867E', sh: '#2E2724' },
    { k: 'tan', c: '#BA9C76', hi: '#E8D3B4', sh: '#7F6446' }
  ];
  // the twelve houses of a North Indian chart, in the unit square of its outer frame (kites at their centres, the
  // triangles at their incentres), house 1 at the top
  var HOUSES = [[0.5, 0.25], [0.25, 0.1036], [0.1036, 0.25], [0.25, 0.5], [0.1036, 0.75], [0.25, 0.8964],
                [0.5, 0.75], [0.75, 0.8964], [0.8964, 0.75], [0.75, 0.5], [0.8964, 0.25], [0.75, 0.1036]];
  var charts = [], planets = [], occupied = {}, onOrder = [];
  function buildChart(svg, idx) {
    var c = (svg.getAttribute('data-corners') || '').split(' ').map(function (p) { return p.split(',').map(Number); });
    if (c.length !== 4) return null;
    var r = parseFloat(svg.getAttribute('data-r')) || 8;
    function at(u, v) {      // bilinear inside the chart's four corners (tl, tr, br, bl), in the photograph's pixels
      return [(1 - u) * (1 - v) * c[0][0] + u * (1 - v) * c[1][0] + u * v * c[2][0] + (1 - u) * v * c[3][0],
              (1 - u) * (1 - v) * c[0][1] + u * (1 - v) * c[1][1] + u * v * c[2][1] + (1 - u) * v * c[3][1]];
    }
    var defs = svgEl('defs', {}, svg);
    PLANET_COLOURS.forEach(function (p) {
      var g = svgEl('radialGradient', { id: 'hp-' + p.k + '-' + idx, cx: '0.62', cy: '0.36', r: '0.78', fx: '0.7', fy: '0.28' }, defs);
      svgEl('stop', { offset: '0', 'stop-color': p.hi }, g);
      svgEl('stop', { offset: '0.42', 'stop-color': p.c }, g);
      svgEl('stop', { offset: '1', 'stop-color': p.sh }, g);
    });
    var cs = svgEl('radialGradient', { id: 'hp-shadow-' + idx }, defs);
    svgEl('stop', { offset: '0', 'stop-color': '#3B2A1A', 'stop-opacity': '0.42' }, cs);
    svgEl('stop', { offset: '1', 'stop-color': '#3B2A1A', 'stop-opacity': '0' }, cs);
    var gl = svgEl('radialGradient', { id: 'hp-gloss-' + idx }, defs);
    svgEl('stop', { offset: '0', 'stop-color': '#FFFFFF', 'stop-opacity': '0.95' }, gl);
    svgEl('stop', { offset: '1', 'stop-color': '#FFFFFF', 'stop-opacity': '0' }, gl);
    var layer = svgEl('g', { class: 'hp-layer' }, svg);
    var nodes = PLANET_COLOURS.map(function (p, i) {
      var pr = r * (p.k === 'tan' ? 1.08 : p.k === 'ink' ? 0.96 : 1);
      var g = svgEl('g', { class: 'hp hp--' + p.k }, layer);
      var inner = svgEl('g', { class: 'hp__in' }, g);
      svgEl('ellipse', { cx: (-0.42 * pr).toFixed(2), cy: (0.62 * pr).toFixed(2), rx: (1.1 * pr).toFixed(2), ry: (0.5 * pr).toFixed(2), fill: 'url(#hp-shadow-' + idx + ')' }, inner);
      svgEl('circle', { r: pr.toFixed(2), fill: 'url(#hp-' + p.k + '-' + idx + ')' }, inner);
      svgEl('ellipse', { cx: (0.34 * pr).toFixed(2), cy: (-0.4 * pr).toFixed(2), rx: (0.26 * pr).toFixed(2), ry: (0.18 * pr).toFixed(2), fill: 'url(#hp-gloss-' + idx + ')', transform: 'rotate(35 ' + (0.34 * pr).toFixed(2) + ' ' + (-0.4 * pr).toFixed(2) + ')' }, inner);
      var ring = svgEl('circle', { class: 'hp__ring', r: (pr * 1.15).toFixed(2) }, g);
      return { g: g, ring: ring };
    });
    var hidden = (svg.getAttribute('data-hidden') || '').split(/[\s,]+/).filter(Boolean).map(Number);
    return { svg: svg, at: at, nodes: nodes, hidden: hidden };
  }
  function placePlanet(i, house) {
    charts.forEach(function (ch) {
      var h = HOUSES[house - 1], pt = ch.at(h[0], h[1]);
      ch.nodes[i].g.setAttribute('transform', 'translate(' + pt[0].toFixed(1) + ' ' + pt[1].toFixed(1) + ')');
    });
  }
  function setPlanet(i, on, withRing) {
    var p = planets[i];
    if (on) {
      occupied[p.house] = i; onOrder.push(i);
      charts.forEach(function (ch) {
        ch.nodes[i].g.classList.add('is-on');
        if (withRing && ch.svg.getClientRects().length && typeof ch.nodes[i].ring.animate === 'function') {
          ch.nodes[i].ring.animate({ transform: ['scale(0.7)', 'scale(2.3)'], opacity: [0, 0.75, 0] },
            { duration: 1300, delay: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
        }
      });
    } else {
      if (occupied[p.house] === i) delete occupied[p.house];
      onOrder = onOrder.filter(function (k) { return k !== i; });
      charts.forEach(function (ch) { ch.nodes[i].g.classList.remove('is-on'); });
    }
    p.on = on;
  }
  function freeHouse(avoid) {
    var hiddenAll = {};
    charts.forEach(function (ch) { ch.hidden.forEach(function (h) { hiddenAll[h] = 1; }); });
    var opts = [];
    for (var h = 1; h <= 12; h++) if (occupied[h] === undefined && !hiddenAll[h] && h !== avoid) opts.push(h);
    return opts.length ? pick(opts) : 0;
  }
  function arrive(withRing) {
    var off = planets.map(function (p, k) { return k; }).filter(function (k) { return !planets[k].on && !planets[k].busy; });
    if (!off.length) return -1;
    var i = pick(off), house = freeHouse(planets[i].house);
    if (!house) return -1;
    planets[i].house = house;
    placePlanet(i, house);
    setPlanet(i, true, withRing);
    return i;
  }
  function leave() {
    var i = onOrder[0];
    if (i === undefined) return;
    planets[i].busy = true;
    setPlanet(i, false);
    setTimeout(function () { planets[i].busy = false; }, 1200);   // the fade completes before it can return elsewhere
  }
  if (hero) {
    Array.prototype.forEach.call(hero.querySelectorAll('.hero__chart'), function (svg, idx) {
      var ch = buildChart(svg, idx); if (ch) charts.push(ch);
    });
    if (charts.length) {
      planets = PLANET_COLOURS.map(function () { return { on: false, house: 0, busy: false }; });
      // the opening's two planets (and, under reduced motion, a third for the still frame)
      var first = [arrive(false), arrive(false)];
      if (mqReduce.matches) arrive(false);
      hero.__firstPlanets = first.filter(function (k) { return k >= 0; });
      // one change every 2–3 s: a third arrives, then the oldest leaves, then another arrives … (two or three at once)
      clock(2100, 3000, function () { if (onOrder.length >= 3) leave(); else arrive(true); });
    }
  }

  /* — Sparkles over the niche's painted stars — */
  var glintSets = [];
  if (hero) Array.prototype.forEach.call(hero.querySelectorAll('.hero__glints'), function (svg) {
    var pts = (svg.getAttribute('data-stars') || '').split(' ').map(function (p) { return p.split(',').map(Number); }).filter(function (p) { return p.length === 2; });
    var sz = parseFloat(svg.getAttribute('data-size')) || 9;
    var shapes = [0, 1].map(function () {
      var d = 'M0 ' + (-sz) + 'C' + (0.12 * sz) + ' ' + (-0.28 * sz) + ' ' + (0.28 * sz) + ' ' + (-0.12 * sz) + ' ' + sz + ' 0C' + (0.28 * sz) + ' ' + (0.12 * sz) + ' ' + (0.12 * sz) + ' ' + (0.28 * sz) + ' 0 ' + sz +
              'C' + (-0.12 * sz) + ' ' + (0.28 * sz) + ' ' + (-0.28 * sz) + ' ' + (0.12 * sz) + ' ' + (-sz) + ' 0C' + (-0.28 * sz) + ' ' + (-0.12 * sz) + ' ' + (-0.12 * sz) + ' ' + (-0.28 * sz) + ' 0 ' + (-sz) + 'Z';
      var g = svgEl('g', {}, svg);
      return { g: g, path: svgEl('path', { class: 'gl', d: d }, g) };
    });
    glintSets.push({ svg: svg, pts: pts, shapes: shapes, next: 0 });
  });
  function glint() {
    glintSets.forEach(function (set) {
      if (!set.svg.getClientRects().length || !set.pts.length) return;
      var sh = set.shapes[set.next++ % set.shapes.length], pt = pick(set.pts), big = Math.random() < 0.3;
      sh.g.setAttribute('transform', 'translate(' + pt[0] + ' ' + pt[1] + ')');
      sh.path.animate({ opacity: [0, 0.95, 0], transform: ['scale(0.2) rotate(0deg)', 'scale(' + (big ? 1.25 : 0.9) + ') rotate(22deg)', 'scale(0.3) rotate(45deg)'] },
        { duration: big ? 1500 : 1200, easing: 'ease-in-out' });
    });
  }
  clock(1800, 3400, glint);

  /* — An occasional shooting star across the niche — */
  var meteorBox = hero && hero.querySelector('.hero__meteors'), meteor = meteorBox && meteorBox.querySelector('.hero__meteor');
  function shootingStar() {
    if (!meteor || typeof meteor.animate !== 'function') return;
    var b = meteorBox.getBoundingClientRect();
    if (!b.width) return;
    var port = mqPortrait.matches;
    // the niche's night, in fractions of the photograph (points.json nicheNight)
    var n = port ? [0.499, 0.515, 0.8018, 0.7949] : [0.6615, 0.2324, 0.8789, 0.7012];
    var left = Math.random() < 0.5, ang = rand(22, 34) * Math.PI / 180;
    var len = b.width * (port ? 0.2 : 0.12);
    var x0 = b.width * rand(left ? n[0] + 0.45 * (n[2] - n[0]) : n[0] + 0.05 * (n[2] - n[0]), left ? n[2] - 0.03 * (n[2] - n[0]) : n[0] + 0.55 * (n[2] - n[0]));
    var y0 = b.height * rand(n[1] + 0.08 * (n[3] - n[1]), n[1] + 0.42 * (n[3] - n[1]));
    var dx = (left ? -1 : 1) * Math.cos(ang) * len, dy = Math.sin(ang) * len;
    var deg = (left ? 180 - ang * 180 / Math.PI : ang * 180 / Math.PI);
    var mw = meteor.offsetWidth;
    // the streak's head (its right end) travels from (x0, y0) to (x0 + dx, y0 + dy)
    function tf(x, y) { return 'translate(' + (x - mw).toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + deg.toFixed(1) + 'deg)'; }
    meteor.animate([
      { transform: tf(x0, y0) + ' scaleX(0.2)', opacity: 0 },
      { opacity: 1, offset: 0.2 },
      { transform: tf(x0 + dx * 0.75, y0 + dy * 0.75) + ' scaleX(1)', opacity: 0.85, offset: 0.75 },
      { transform: tf(x0 + dx, y0 + dy) + ' scaleX(0.6)', opacity: 0 }
    ], { duration: rand(720, 900), easing: 'cubic-bezier(0.4, 0, 0.6, 1)' });
  }
  clock(12000, 20000, shootingStar);

  /* — Motes in the beam: a few dozen at most, drifting slowly down and across. Plain numbers in their keyframes, so they
     run on the compositor; paused with the rest of the living layer (off-screen, hidden tab), none under reduced motion — */
  var motes = hero && hero.querySelector('.hero__motes'), moteAnims = [];
  if (motes && !mqReduce.matches && typeof motes.animate === 'function') {
    var phone = mqPortrait.matches, count = phone ? 14 : 24, frag = document.createDocumentFragment();
    for (var m = 0; m < count; m++) {
      var t = Math.random(), across = rand(-1, 1);
      // along the beam: from the upper left (t = 0) down and to the right (t = 1), within its width
      var bx = phone ? 6 + t * 58 + across * 9 : 6 + t * 34 + across * 6.5;
      var by = phone ? 4 + t * 50 : 4 + t * 62;
      var sp = document.createElement('span');
      sp.className = 'mote';
      sp.style.cssText = '--mx:' + bx.toFixed(1) + '%;--my:' + by.toFixed(1) + '%;--ms:' + rand(2, 3.6).toFixed(1) + 'px';
      frag.appendChild(sp);
      var o = +rand(0.35, 0.8).toFixed(2), dx = rand(14, 46), dy = rand(30, 80), wob = rand(-14, 14), dur = rand(16000, 26000);
      moteAnims.push({ el: sp, kf: [
        { opacity: 0, transform: 'translate(0px, 0px)' },
        { opacity: o, offset: 0.18 },
        { transform: 'translate(' + (dx * 0.5 + wob).toFixed(1) + 'px, ' + (dy * 0.5).toFixed(1) + 'px)', offset: 0.5 },
        { opacity: o, offset: 0.82 },
        { opacity: 0, transform: 'translate(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px)' }
      ], dur: dur, start: rand(0, dur) });
    }
    motes.appendChild(frag);
    var motesOn = false;
    function runMotes(on) {
      if (on && !motesOn && settled()) {
        motesOn = true;
        moteAnims.forEach(function (ma) {
          if (!ma.a) { ma.a = ma.el.animate(ma.kf, { duration: ma.dur, iterations: Infinity, easing: 'linear' }); ma.a.currentTime = ma.start; }
          else ma.a.play();
        });
      } else if (!on && motesOn) {
        motesOn = false;
        moteAnims.forEach(function (ma) { if (ma.a) ma.a.pause(); });
      }
    }
    liveHooks.push(runMotes);
    hero.addEventListener('scene:done', function () { runMotes(isLive()); });
  }

  liveWhileSeen(heroScene);

  if (window.Scenes) Scenes.define('hero', function (el, tl, ctx) {
    var header = document.querySelector('.site-header');
    var words = all('.hero__w > span', el);
    var stars = all(mqPortrait.matches ? '.hero__stars--port .st' : '.hero__stars--land .st', el);
    var veil = el.querySelector('.hero__veil');

    // W — the words: the header, the headline word by word, then the Hindi line, the line, the buttons, the meta line
    if (header) tl.add(header, { opacity: [0, 1] }, { at: 0, dur: 700, ease: 'out' });
    tl.add(words, { transform: ['translateY(110%)', 'none'], opacity: [0, 1] }, { at: 120, dur: 760, ease: 'out', stagger: 110 });
    tl.add(el.querySelector('.hero__twin'), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 200, dur: 450, ease: 'out' });
    tl.add(el.querySelector('.hero__lede'), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 240, dur: 420, ease: 'out' });
    tl.add(el.querySelector('.hero__actions'), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 300, dur: 400, ease: 'out' });   // usable by 1 s after first paint (craft review 16)
    tl.add(el.querySelector('.hero__meta'), { opacity: [0, 1], transform: rise(ctx.px(10)) }, { at: 340, dur: 420, ease: 'out' });

    // 1 — night in the paper: the niche's stars come out one by one
    tl.add(stars, { opacity: [0, 1], transform: ['scale(0.4)', 'none'] }, { at: 150, dur: 620, ease: 'out', stagger: 60 });
    tl.add(el.querySelector('.hero__deep'), { opacity: [0, 1] }, { at: 500, dur: 1400, ease: 'soft' });   // the further stars, slowly
    // 2 — first light: a soft band of warm morning light passes across the paper around the niche, from the right
    var light = el.querySelector('.hero__light');
    if (light) tl.add(light, [
      { opacity: 0, transform: 'translateX(' + ctx.px(26) + '%)', offset: 0 },
      { opacity: 1, offset: 0.45 },
      { opacity: 0, transform: 'translateX(' + ctx.px(-22) + '%)', offset: 1 }
    ], { at: 700, dur: 1100, ease: 'inout' });
    // 3 — morning opens around it: the veil's opening grows about 2.5× around the niche while the paper dissolves
    if (veil) tl.add(veil, [
      { transform: 'scale(1)', opacity: 1, offset: 0 },
      { opacity: 1, offset: 0.18 },
      { transform: 'scale(2.5)', opacity: 0, offset: 1 }
    ], { at: 1500, dur: 2500, ease: 'inout' });
    // 4 — the tulsi: absent from the window of night, it stands up into the morning as the paper opens, sharp
    //     throughout (no blur, no focus pull): a soft fade with a tiny settle from its base
    tl.add(el.querySelector('.hero__plant'), { opacity: [0, 1], transform: ['scale(0.975)', 'none'] }, { at: 2000, dur: 900, ease: 'soft' });
    // 5 — the sun arrives on the left of the wall: the warm pool and the beam, then the neem branch's shadows ease in
    //     from a little up and to the left, as if the sun had just cleared the branch
    var sun = el.querySelector('.hero__sun'), beam = el.querySelector('.hero__beam');
    if (sun) tl.add(sun, { opacity: [0, parseFloat(getComputedStyle(sun).opacity) || 0.55] }, { at: 2600, dur: 1300, ease: 'soft' });
    if (beam) tl.add(beam, { opacity: [0, parseFloat(getComputedStyle(beam).opacity) || 0.26] }, { at: 2800, dur: 1200, ease: 'soft' });
    tl.add(all('.hero__leafshade-pic', el), { opacity: [0, 1], transform: ['translate(-1.4%, -1%) rotate(-0.6deg)', 'none'] }, { at: 2950, dur: 1150, ease: 'soft' });
    // 6 — the first planets arrive in the kundli's houses, one after the other
    var firsts = (el.__firstPlanets || []).map(function (k) { return all('.hero__chart:not([hidden]) .hp', el).filter(function (g) { return g.classList.contains('hp--' + PLANET_COLOURS[k].k); }); });
    firsts.forEach(function (gs, n) {
      gs.forEach(function (g) {
        var inner = g.querySelector('.hp__in');
        if (inner) tl.add(inner, { opacity: [0, 1], transform: ['translateY(-3px) scale(0.42)', 'none'] }, { at: 3550 + n * 300, dur: 650, ease: 'out' });
      });
    });
    // 3b — the photograph settles back
    tl.add(el.querySelector('.hero__photo'), { transform: ['scale(1.04)', 'none'] }, { at: 0, dur: 4200, ease: 'soft' });
  });

  /* ------------------------------------------------------------------------------------------------------
     2. Readings chooser
     ------------------------------------------------------------------------------------------------------ */
  var sec = document.querySelector('.readings');
  if (!sec) return;
  var list = sec.querySelector('.rd-list');
  var stage = sec.querySelector('.rd-stage');
  var rows = all('.rd-row', sec);
  var panels = rows.map(function (r) { return document.getElementById(r.getAttribute('aria-controls')); });
  var mqPhone = window.matchMedia('(max-width: 899.98px)');
  var mode = '';          // 'tabs' (laptop) or 'rows' (phone)
  var current = -1;       // the chosen (laptop) or open (phone) reading
  var played = false;     // the section's scene has run (or was skipped)
  var F = function () { return window.SITE_FEATURES || (window.SITE && window.SITE.features) || {}; };

  function visible(i) { var it = rows[i] && rows[i].closest('.rd-item'); return !!it && !it.hidden && !rows[i].hidden; }
  function firstVisible() { for (var i = 0; i < rows.length; i++) if (visible(i)) return i; return -1; }

  // Names that read well: "Birth chart reading, ₹1,500, 45 minutes" (fees off: "Birth chart reading, 45 minutes")
  function names() {
    var fees = F().fees !== false;
    rows.forEach(function (r) {
      var n = r.getAttribute('data-name'), fee = r.getAttribute('data-fee'), mins = r.getAttribute('data-mins');
      r.setAttribute('aria-label', n + (fees && fee ? ', ' + fee : '') + (mins ? ', ' + mins + ' minutes' : ''));
    });
  }

  // Pictures: fade in once loaded; a picture that is not there leaves its designed ground showing
  all('.rd-frame__pic img, .rd-thumb img', sec).forEach(function (img) {
    function ok() { if (img.naturalWidth > 0) img.classList.add('is-loaded'); }
    if (img.complete) ok(); else img.addEventListener('load', ok, { once: true });
  });

  // Two layouts, one set of parts: on laptops the panels live in the stage beside the tab list; on phones each
  // panel moves under its own row and the rows become buttons that open and close it.
  function setMode() {
    var want = mqPhone.matches ? 'rows' : 'tabs';
    if (want === mode) return;
    mode = want;
    sec.setAttribute('data-mode', mode);
    if (mode === 'tabs') {
      list.setAttribute('role', 'tablist');
      list.setAttribute('aria-orientation', 'vertical');
      panels.forEach(function (p) { if (p) stage.appendChild(p); });
      rows.forEach(function (r, i) {
        r.setAttribute('role', 'tab');
        r.removeAttribute('aria-expanded');
        if (panels[i]) { panels[i].setAttribute('role', 'tabpanel'); panels[i].setAttribute('aria-labelledby', r.id); panels[i].removeAttribute('aria-label'); }
      });
      var c = visible(current) ? current : firstVisible();
      current = -1;
      choose(c, { instant: true, focus: false });
    } else {
      list.removeAttribute('role');
      list.removeAttribute('aria-orientation');
      rows.forEach(function (r, i) {
        r.removeAttribute('role');
        r.removeAttribute('aria-selected');
        r.removeAttribute('tabindex');
        var item = r.closest('.rd-item');
        if (panels[i] && item) item.appendChild(panels[i]);
        if (panels[i]) { panels[i].setAttribute('role', 'region'); }
      });
      var o = visible(current) ? current : firstVisible();
      current = -1;
      rows.forEach(function (r, i) { setOpen(i, false, true); });
      if (o >= 0) setOpen(o, true, true);
    }
  }

  /* Laptop: choose a reading */
  var swapTimer = 0;
  function choose(i, o) {
    o = o || {};
    if (i < 0 || !visible(i)) return;
    var prev = current;
    current = i;
    rows.forEach(function (r, k) {
      var on = k === i;
      r.setAttribute('aria-selected', on ? 'true' : 'false');
      r.setAttribute('tabindex', on ? '0' : '-1');
      r.classList.toggle('is-current', on);
    });
    if (o.focus) rows[i].focus();
    var instant = o.instant || mqReduce.matches || prev < 0 || prev === i || !played;
    clearTimeout(swapTimer);
    if (instant) {
      panels.forEach(function (p, k) { if (p) { p.hidden = k !== i; p.classList.remove('is-leaving'); } });
      return;
    }
    var from = panels[prev], to = panels[i];
    // the picture crossfades (450 ms) while the card folds up (260 ms) and unfolds again from the new row (260 ms)
    panels.forEach(function (p, k) { if (p && k !== prev && k !== i) { p.hidden = true; p.classList.remove('is-leaving'); } });
    if (from) {
      from.classList.add('is-leaving');
      var fp = from.querySelector('.rd-frame'), fc = from.querySelector('.rd-card__body'), fs = from.querySelector('.rd-card__shadow');
      if (fp) fp.animate({ opacity: [1, 0] }, { duration: 450, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' });
      if (fc) fc.animate({ clipPath: ['inset(0 0 0 0 round 20px)', 'inset(0 0 100% 0 round 20px)'], transform: ['none', 'translateY(-6px)'] },
                         { duration: 260, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
      if (fs) fs.animate({ opacity: [1, 0] }, { duration: 220, easing: 'linear', fill: 'forwards' });
    }
    to.hidden = false;
    var tp = to.querySelector('.rd-frame'), tc = to.querySelector('.rd-card__body'), ts = to.querySelector('.rd-card__shadow');
    if (tp) tp.animate({ opacity: [0, 1], transform: ['scale(1.015)', 'none'] }, { duration: 450, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'backwards' });
    if (tc) tc.animate({ clipPath: ['inset(0 0 100% 0 round 20px)', 'inset(0 0 0 0 round 20px)'], transform: ['translateY(16px)', 'none'] },
                       { duration: 300, delay: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' });
    if (ts) ts.animate({ opacity: [0, 1] }, { duration: 300, delay: 300, easing: 'linear', fill: 'backwards' });
    swapTimer = setTimeout(function () {
      if (from && from !== panels[current]) { from.hidden = true; from.classList.remove('is-leaving'); from.getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); }); }
    }, 470);
  }

  /* Phone: open or close a row's card in place (one at a time) */
  function setOpen(i, open, instant) {
    var r = rows[i], p = panels[i];
    if (!r || !p) return;
    r.setAttribute('aria-expanded', open ? 'true' : 'false');
    r.classList.toggle('is-current', open);
    if (open) current = i; else if (current === i) current = -1;
    if (instant || mqReduce.matches) { p.hidden = !open; p.classList.toggle('is-open', open); return; }
    if (open) {
      p.hidden = false;
      p.classList.remove('is-open');
      void p.offsetHeight;
      p.classList.add('is-open');
      var c = p.querySelector('.rd-card-in');
      if (c) c.animate({ clipPath: ['inset(0 0 100% 0)', 'inset(0 0 0 0)'], transform: ['translateY(12px)', 'none'], opacity: [0.4, 1] },
                       { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    } else {
      p.classList.remove('is-open');
      var done = false;
      var fin = function () { if (done) return; done = true; if (!p.classList.contains('is-open')) p.hidden = true; };
      p.addEventListener('transitionend', function te(e) { if (e.target === p) { p.removeEventListener('transitionend', te); fin(); } });
      setTimeout(fin, 420);
    }
  }

  rows.forEach(function (r, i) {
    r.addEventListener('click', function () {
      if (mode === 'tabs') choose(i, { focus: false });
      else {
        var willOpen = r.getAttribute('aria-expanded') !== 'true';
        rows.forEach(function (o, k) { if (k !== i && o.getAttribute('aria-expanded') === 'true') setOpen(k, false); });
        setOpen(i, willOpen);
      }
    });
    r.addEventListener('keydown', function (e) {
      if (mode !== 'tabs') return;
      var vis = rows.map(function (x, k) { return k; }).filter(visible);
      var at = vis.indexOf(i), next = -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = vis[(at + 1) % vis.length];
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = vis[(at - 1 + vis.length) % vis.length];
      else if (e.key === 'Home') next = vis[0];
      else if (e.key === 'End') next = vis[vis.length - 1];
      if (next < 0 || next === undefined) return;
      e.preventDefault();
      choose(next, { focus: true });
    });
  });

  // WhatsApp switched off: "Book this reading" leads to the contact details instead (chunk 03 points it to the Book page)
  function noWhatsApp() {
    if (F().whatsapp !== false) return;
    all('.rd-book', sec).forEach(function (b) {
      if (F().booking === false) return;
      b.setAttribute('href', '#contact'); b.removeAttribute('target'); b.removeAttribute('rel');
      var ic = b.querySelector('.icon'); if (ic) ic.remove();
    });
  }

  function init() {
    names();
    noWhatsApp();
    setMode();
    if (mqPhone.addEventListener) mqPhone.addEventListener('change', setMode);
  }
  if (document.documentElement.getAttribute('data-switches') === 'ready') init();
  else document.addEventListener('switches:applied', init, { once: true });
  sec.addEventListener('scene:done', function () { played = true; });

  if (window.Scenes) Scenes.define('readings', function (el, tl, ctx) {
    played = false;
    var phone = mode === 'rows';
    var head = all('.readings__head > *', el);
    var shownRows = rows.filter(function (r, k) { return visible(k); });
    var p = panels[current] && !panels[current].hidden ? panels[current] : null;
    tl.add(head, { opacity: [0, 1], transform: rise(ctx.px(14)) }, { at: 0, dur: 550, ease: 'out', stagger: 90 });
    tl.add(shownRows, { opacity: [0, 1] }, { at: 160, dur: 400, ease: 'out', stagger: 60 });
    if (p && !phone) {
      tl.add(p.querySelector('.rd-frame'), { opacity: [0, 1], transform: ['scale(1.03)', 'none'] }, { at: 300, dur: 950, ease: 'soft' });
      tl.add(p.querySelector('.rd-card__body'), { clipPath: ['inset(0 0 100% 0 round 20px)', 'inset(0 0 0 0 round 20px)'], transform: rise(ctx.px(16)) }, { at: 420, dur: 580, ease: 'out' });
      tl.add(p.querySelector('.rd-card__shadow'), { opacity: [0, 1] }, { at: 600, dur: 400, ease: 'out' });
    } else if (p && phone) {
      tl.add(p.querySelector('.rd-card-in'), { clipPath: ['inset(0 0 100% 0)', 'inset(0 0 0 0)'], transform: rise(ctx.px(16)) }, { at: 420, dur: 580, ease: 'out' });
    }
  });
})();
