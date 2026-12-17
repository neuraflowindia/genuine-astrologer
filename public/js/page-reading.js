/* Genuine Astrologer — a reading page (/readings/<slug>/), 05-other-pages.md §3 (owner: page builder B, session 3;
   fix round 1 after reviews 13 and 14).
   "The planet makes its round", in the first screen's composition (<section data-layout>, ReadingTop.astro):
     orbit — a flat ring (an ellipse turned −8°) passes through the picture's space. Its back half is drawn in an SVG
             under the photograph's frame, its front half in an SVG over it; the planet travels the ring, passes behind
             the picture and comes to rest on the front arc beyond the frame's right edge (scene "rp-top");
     band  — the picture is a wide band with the title on its open sky or wall; the planet crosses the band once along
             a long, low arc that starts clear of the title, draws its path behind it, and rests on it (muhurat: the arc
             passes through the photograph's own half moon) (scene "rp-top-band");
     half  — the picture on the left; a half-ring under it, from tip to tip; the planet rides it from the left tip,
             under the picture, and rises at the right tip, beside the words (scene "rp-top-half").
   Each reading has its own touch, on the first screen and again in the closing (keyed on <body data-page-reading>):
     birth chart — the Sun's soft rays · marriage matching — a second ring and a second planet that comes to meet it ·
     career and money — Saturn's own steady ring · children and family — a small moon circling Jupiter ·
     muhurat — a faint row of moon phases on the ring · one question — a single bright star on the ring.
   - Geometry from the frame's real size (orbit: rx = w/2 + 96 on laptops, + 72 on small laptops, + 40 on phones (CSS
     --ring-x); ry = 0.26 h; centre at 56 % of the height; half: rx = w/2 + --ring-x, ry = 0.14 h, centre at 96 %;
     band: see BAND); redrawn on resize. Without scripts the orbit's laptop-sized ring is in the markup; band and half
     show their picture and words, without ring or planet.
   - Scenes (js/scene.js): "rp-top", "rp-top-band" or "rp-top-half" (first view of the address in a visit),
     "rp-covers", "rp-review", "rp-questions", "rp-closing".
   - Living layers (first screen): the window light drifts, the planet sways ±6° along its ring, and one small event at a
     time every 6–12 s (a glint on the ring, a sparkle by the planet, or the reading's own touch). Closing: the halo
     breathes, the touch lives. All stop off-screen and on a hidden tab; none under reduced motion.
   - Switch wording the shared switches cannot do alone: answers' variants, ways to talk in the closing line, the child
     list item, "Ask on WhatsApp" for "Book this reading".
   Classic script, no globals; loads after js/scene.js and js/switches.js (defer). */
(function () {
  'use strict';
  var top = document.querySelector('.rp-top');
  if (!top || !window.Scenes) return;
  var root = document.documentElement;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var F = window.SITE_FEATURES || {};
  var SLUG = document.body.getAttribute('data-page-reading') || '';
  var LAYOUT = top.getAttribute('data-layout') || 'orbit';
  var MIRROR = top.hasAttribute('data-mirror');     // the picture on the composition's other side: the ring drawn mirrored
  var SVGNS = 'http://www.w3.org/2000/svg';
  function on(k) { return F[k] !== false; }
  function all(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function f1(n) { return Math.round(n * 10) / 10; }
  function sv(tag, attrs, parent) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function html(tag, cls, parent) { var e = document.createElement(tag); e.className = cls; if (parent) parent.appendChild(e); return e; }
  var RAD = Math.PI / 180;

  /* ---------- 1. Switch wording ---------- */
  var wa = on('whatsapp'), book = on('booking'), readingsOn = F.readings || {};
  all('.rp-qa').forEach(function (d) {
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
  if (!on('bookingForSomeoneElse')) all('[data-off-someone-else]').forEach(function (s) { s.textContent = s.getAttribute('data-off-someone-else'); });
  var FMT = { phone: 'phone', video: 'video', 'in-person': 'in person' }, fmtOn = F.formats || {};
  all('[data-formats]').forEach(function (el) {
    var keys = el.getAttribute('data-formats').split(' '), list = keys.filter(function (f) { return fmtOn[f] !== false; });
    if (list.length === keys.length) return;
    if (!list.length) { el.hidden = true; return; }
    var words = list.map(function (f) { return FMT[f] || f; });
    var text = words.length > 1 ? words.slice(0, -1).join(', ') + ' or ' + words[words.length - 1] : words[0];
    el.textContent = text.charAt(0).toUpperCase() + text.slice(1);
  });
  if (!book && wa) all('.rp-actions [data-book] .btn__label, .close-panel__actions [data-book] .btn__label').forEach(function (l) { l.textContent = 'Ask on WhatsApp'; });

  /* ---------- 2. Ring geometry ---------- */
  function pt(r, phi) {     // a point on ring r at angle phi (degrees; 0–180 the front, lower arc; 180–360 the back)
    var p = phi * RAD, x = r.rx * Math.cos(p), y = r.ry * Math.sin(p), t = r.tilt * RAD;
    var X = r.cx + x * Math.cos(t) - y * Math.sin(t);
    return [r.mirror ? 2 * r.cx - X : X, r.cy + x * Math.sin(t) + y * Math.cos(t)];     // mirrored: reflected about cx
  }
  function arc(r, a, b) {
    var s = pt(r, a), e = pt(r, b), sweep = (b > a) !== !!r.mirror;
    return 'M' + f1(s[0]) + ' ' + f1(s[1]) + 'A' + f1(r.rx) + ' ' + f1(r.ry) + ' ' + (r.mirror ? -r.tilt : r.tilt) + ' ' + (Math.abs(b - a) > 180 ? 1 : 0) + ' ' + (sweep ? 1 : 0) + ' ' + f1(e[0]) + ' ' + f1(e[1]);
  }
  function depth(phi) { return 0.86 + 0.14 * (1 + Math.sin(phi * RAD)) / 2; }   // a little smaller on the far side
  // a second ring that passes through point q (tilted the other way, as round as needed to stay within the first)
  function ringThrough(main, q) {
    var tilt = 12, t = tilt * RAD, dx = q[0] - main.cx, dy = q[1] - main.cy;
    var u = dx * Math.cos(t) + dy * Math.sin(t), v = -dx * Math.sin(t) + dy * Math.cos(t);
    for (var k = 0.5; k < 0.95; k += 0.03) {
      var rx = Math.sqrt(u * u + (v / k) * (v / k));
      if (rx <= main.rx * 1.01 || k > 0.9) {
        var phi = Math.atan2(v / (k * rx), u / rx) / RAD; if (phi < 0) phi += 360;
        return { cx: main.cx, cy: main.cy, rx: rx, ry: k * rx, tilt: tilt, rest: phi };
      }
    }
  }
  function starD(r) { var t = r * 0.22; return 'M0 ' + -r + 'L' + t + ' ' + -t + 'L' + r + ' 0L' + t + ' ' + t + 'L0 ' + r + 'L' + -t + ' ' + t + 'L' + -r + ' 0L' + -t + ' ' + -t + 'Z'; }
  function moonD(f, r) {    // the lit part of a moon at phase f (0 new, 0.5 full)
    var k = Math.cos(2 * Math.PI * f), waxing = f < 0.5, rx = f1(Math.abs(k) * r);
    return 'M0 ' + -r + 'A' + r + ' ' + r + ' 0 0 ' + (waxing ? 1 : 0) + ' 0 ' + r + 'A' + rx + ' ' + r + ' 0 0 ' + ((k > 0) === waxing ? 0 : 1) + ' 0 ' + -r + 'Z';
  }

  /* ---------- 3. Each reading's touch: on a planet (rays, Saturn's ring, a small moon) and on a ring (second ring,
     moon phases, a bright star) ---------- */
  function planetTouch(host) {
    if (!host) return null;
    if (SLUG === 'birth-chart') {
      var s = sv('svg', { class: 'rp-rays', viewBox: '-50 -50 100 100', 'aria-hidden': 'true', focusable: 'false' });
      for (var i = 0; i < 16; i++) {
        var a = i * 22.5 * RAD, r0 = 22, r1 = i % 2 ? 28.5 : 32;
        sv('line', { x1: f1(r0 * Math.cos(a)), y1: f1(r0 * Math.sin(a)), x2: f1(r1 * Math.cos(a)), y2: f1(r1 * Math.sin(a)) }, s);
      }
      host.insertBefore(s, host.firstChild);
      return s;
    }
    if (SLUG === 'career-and-money') {
      var back = html('span', 'rp-sat rp-sat--back'), front = html('span', 'rp-sat rp-sat--front');
      host.insertBefore(back, host.firstChild); host.appendChild(front);
      return [back, front];
    }
    if (SLUG === 'children-and-family') {
      var m = html('span', 'rp-moon', host); html('span', 'orb orb--sand', m);
      return m;
    }
    return null;
  }
  // a small moon circling its planet (children and family): an ellipse round the planet, behind it on the far side
  function moonFrames(size) {
    var out = [], rx = size * 0.98, ry = size * 0.34, t = -16 * RAD;
    for (var i = 0; i <= 36; i++) {
      var p = (i / 36) * 2 * Math.PI, x = rx * Math.cos(p), y = ry * Math.sin(p);
      out.push({ transform: 'translate(' + f1(x * Math.cos(t) - y * Math.sin(t)) + 'px, ' + f1(x * Math.sin(t) + y * Math.cos(t)) + 'px)', zIndex: Math.sin(p) >= 0 ? 2 : -1 });
    }
    return out;
  }
  var moonAnims = [];
  function startMoon(host, size) {
    var m = host && host.querySelector('.rp-moon'); if (!m) return;
    var a = m.animate(moonFrames(size), { duration: 18000, iterations: Infinity, easing: 'linear' });
    a.currentTime = 4500;      // at rest it sits in front, lower left of its planet
    a.pause();
    moonAnims.push({ a: a, host: host });
  }
  // touches drawn on a ring: the second ring (marriage matching), the moon phases (muhurat), the bright star (one question)
  var PHASES = [150, 162.5, 175, 187.5, 200, 212.5];
  function ringTouch(ring, layers, opts) {    // layers: { back: <g>, front: <g> } (the same group twice in the closing)
    var made = {};
    if (SLUG === 'muhurat') {
      // on the orbit: waxing crescent towards full; on the band's arc: waxing towards the photograph's own half moon
      made.phases = (ring.phases || PHASES).map(function (phi, i) {
        var p = pt(ring, phi), r = opts.phaseR, f = ring.phases ? 0.05 + i * 0.034 : 0.12 + i * 0.076;
        var g = sv('g', { class: 'rp-phase', transform: 'translate(' + f1(p[0]) + ' ' + f1(p[1]) + ')' }, phi < 180 || ring.phases ? layers.front : layers.back);
        sv('circle', { class: 'rp-phase__glow', r: f1(r * 2.4) }, g);
        sv('circle', { class: 'rp-phase__dark', r: r }, g);
        sv('path', { class: 'rp-phase__lit', d: moonD(f, r) }, g);
        sv('circle', { class: 'rp-phase__rim', r: r }, g);
        return g;
      });
    }
    if (SLUG === 'one-question') {
      var p = pt(ring, 196);
      var g = sv('g', { class: 'rp-qstar', transform: 'translate(' + f1(p[0]) + ' ' + f1(p[1]) + ')' }, layers.front);
      sv('circle', { class: 'rp-qstar__glow', r: f1(opts.starR * 2.6) }, g);
      var inner = sv('g', { class: 'rp-qstar__in' }, g);
      sv('path', { class: 'rp-qstar__ray', d: starD(opts.starR) }, inner);
      sv('path', { class: 'rp-qstar__ray rp-qstar__ray--x', d: starD(opts.starR * 0.55), transform: 'rotate(45)' }, inner);
      made.star = inner;
    }
    return made;
  }

  /* ---------- 4. The first screen's ring ---------- */
  var stage = top.querySelector('.rp-stage');
  var svgBack = stage.querySelector('.rp-ring--back'), svgFront = stage.querySelector('.rp-ring--front');
  var P = { f1: svgFront.querySelector('.rp-ring__f1'), f2: svgFront.querySelector('.rp-ring__f2'), b1: svgBack.querySelector('.rp-ring__b1'), b2: svgBack.querySelector('.rp-ring__b2') };
  var planet = stage.querySelector('.rp-planet'), planetIn = planet.querySelector('.rp-planet__in'), glints = svgFront.querySelector('.rp-glints');
  var tBack = sv('g', { class: 'rp-touch-g' }, svgBack), tFront = sv('g', { class: 'rp-touch-g' }, svgFront);
  var touch = planetTouch(planetIn), ringMade = {};
  var planetB = null, PB = null, G = null, GB = null, REST = 25;
  if (SLUG === 'marriage-matching') {
    planetB = html('span', 'rp-planet rp-planet--b', stage); planetB.setAttribute('aria-hidden', 'true');
    var inB = html('span', 'rp-planet__in', planetB); html('span', 'orb orb--sand', inB); inB.setAttribute('data-sc-hide', '');
    PB = { f: sv('path', { class: 'rp-ring__g2' }, svgFront), b: sv('path', { class: 'rp-ring__g2' }, svgBack) };
  }
  // The band's arc: an ellipse wider than the band, its centre below it (fractions of the band's width and height). The
  // planet rests where the arc reaches REST of the width. Muhurat's arc passes through the photograph's own half moon
  // (MOON: its centre in the band file, 0–1; the moon was placed there in the picture, image-log "Session 4, round 3"; measured in reading-muhurat-v3-band).
  var BAND = { cx: 0.47, cy: 1.45, rx: 0.6, ry: 1.15, rest: SLUG === 'muhurat' ? 0.92 : 0.78 };
  var MOON = SLUG === 'muhurat' ? [0.7414, 0.3834] : null;
  var bandImg = LAYOUT === 'band' ? stage.querySelector('.rp-frame img') : null;
  function upperPhi(g, x) { return 360 - Math.acos(Math.max(-1, Math.min(1, (x - g.cx) / g.rx))) / RAD; }  // the arc's top half, tilt 0
  function textRight(el, left) {      // where an element's words end, from the band's left edge (0 if none)
    if (!el) return 0;
    var rg = document.createRange(); rg.selectNodeContents(el);
    return rg.getBoundingClientRect().right - left;
  }
  function bandGeom(g) {
    var w = g.w, h = g.h;
    g.cx = BAND.cx * w; g.cy = BAND.cy * h; g.rx = BAND.rx * w; g.ry = BAND.ry * h; g.tilt = 0;
    if (MOON && bandImg) {      // the picture is drawn with object-fit: cover at its object-position
      var iw = bandImg.naturalWidth || 1536, ih = bandImg.naturalHeight || 860, k = Math.max(w / iw, h / ih);
      var op = getComputedStyle(bandImg).objectPosition.split(' ');
      var mx = (w - iw * k) * (parseFloat(op[0]) / 100) + MOON[0] * iw * k, my = (h - ih * k) * (parseFloat(op[1] || '50') / 100) + MOON[1] * ih * k;
      var c = (mx - g.cx) / g.rx;
      if (Math.abs(c) < 0.95) { g.ry = (g.cy - my) / Math.sqrt(1 - c * c); g.moon = [mx, my]; }
    }
    // the title sits on the band on laptops: the planet starts clear of its words
    var sb = stage.getBoundingClientRect(), tb = top.querySelector('.rp-top__title').getBoundingClientRect();
    var over = tb.bottom > sb.top + 4 && tb.top < sb.bottom;
    var tx = over ? Math.max(textRight(top.querySelector('.rp-h1'), sb.left), textRight(top.querySelector('.rp-twin'), sb.left)) : 0;
    var phi = 200, p;
    for (; phi < 300; phi += 0.5) { p = pt(g, phi); if (p[0] >= (over ? tx + g.orb : g.orb * 0.6) && p[1] <= h - g.orb * 0.6) break; }
    g.from = phi; g.startX = pt(g, phi)[0];
    // on the phone's 3:2 crop muhurat's bowl reaches up into the arc's end: the planet rests earlier, on the wall above it
    var restX = (MOON && h / w > 0.55 ? 0.84 : BAND.rest) * w;
    g.rest = upperPhi(g, restX);
    g.glintFrom = upperPhi(g, Math.min(g.startX + 0.2 * w, restX - 40));
    if (g.moon) {               // six phases waxing along the arc towards the photograph's half moon
      var a = upperPhi(g, g.startX + 0.05 * w), b = upperPhi(g, g.moon[0] - Math.max(34, 0.06 * w));
      g.phases = b > a ? [0, 1, 2, 3, 4, 5].map(function (i) { return a + (b - a) * i / 5; }) : null;
    }
    return g;
  }
  function geom() {
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return null;
    var cs = getComputedStyle(stage);
    var extra = parseFloat(cs.getPropertyValue('--ring-x')) || 96;
    var clear = parseFloat(cs.getPropertyValue('--clear')) || 30;
    var orb = parseFloat(cs.getPropertyValue('--orb')) || 36;
    var g = { w: w, h: h, clear: clear, orb: orb, layout: LAYOUT, mirror: MIRROR };
    if (LAYOUT === 'band') return bandGeom(g);
    if (LAYOUT === 'half') {    // a half-ring under the picture, its tips a little past the frame's sides; rest at the right tip
      g.rx = w / 2 + extra; g.ry = 0.14 * h; g.cx = w / 2; g.cy = 0.96 * h; g.tilt = -4; g.from = 188; g.rest = -6; g.glintFrom = 188;
      return g;
    }
    g.rx = w / 2 + extra; g.ry = 0.26 * h; g.cx = w / 2; g.cy = 0.56 * h; g.tilt = -8;
    return g;
  }
  function restPhi(g) {     // about 25°, but its centre always clears the frame's side (≥ w/2 + 30 px from the centre)
    var phi = REST;
    while (phi > 2 && Math.abs(pt(g, phi)[0] - g.cx) < g.w / 2 + g.clear) phi -= 1;
    return phi;
  }
  function place(el, p) { el.style.setProperty('--px', f1(p[0]) + 'px'); el.style.setProperty('--py', f1(p[1]) + 'px'); }
  var bandGrad = null, frontMask = null;
  function maskFront(g) {   // the orbit's front arcs stop at the photograph's edge, so the ring passes behind the card
    if (!frontMask) {
      var defs = sv('defs', {}, svgFront), m = sv('mask', { id: 'rp-front-mask', maskUnits: 'userSpaceOnUse' }, defs);
      frontMask = { m: m, all: sv('rect', { fill: '#fff' }, m), hole: sv('rect', { fill: '#000' }, m) };
      [P.f1, P.f2, glints].concat(PB ? [PB.f] : []).forEach(function (e) { e.setAttribute('mask', 'url(#rp-front-mask)'); });
    }
    var r = frameRadius();
    [['x', -g.w], ['y', -g.h], ['width', 3 * g.w], ['height', 3 * g.h]].forEach(function (a) { frontMask.m.setAttribute(a[0], f1(a[1])); frontMask.all.setAttribute(a[0], f1(a[1])); });
    [['x', 0], ['y', 0], ['width', g.w], ['height', g.h], ['rx', r], ['ry', r]].forEach(function (a) { frontMask.hole.setAttribute(a[0], f1(a[1])); });
  }
  function overCard(p, pad) { return G && p[0] > -pad && p[0] < G.w + pad && p[1] > -pad && p[1] < G.h + pad; }
  function layout() {
    var g = geom(); if (!g) return;
    G = g;
    [svgBack, svgFront].forEach(function (s) { s.setAttribute('viewBox', '0 0 ' + f1(g.w) + ' ' + f1(g.h)); });
    if (LAYOUT === 'orbit') {
      g.rest = restPhi(g);
      P.f1.setAttribute('d', arc(g, g.rest, 0)); P.f2.setAttribute('d', arc(g, g.rest, 180));
      P.b1.setAttribute('d', arc(g, 360, g.rest + 180)); P.b2.setAttribute('d', arc(g, 180, g.rest + 180));
      maskFront(g);
    } else {                  // band and half: one path, drawn from where the planet sets out to where it rests
      P.f2.setAttribute('d', arc(g, g.from, g.rest));
      ['f1', 'b1', 'b2'].forEach(function (k) { P[k].removeAttribute('d'); });
    }
    if (LAYOUT === 'band') {  // the path fades in from where it leaves the title, full by a fifth of the band later
      if (!bandGrad) {
        var defs = sv('defs', {}, svgFront);
        bandGrad = sv('linearGradient', { id: 'rp-band-grad', gradientUnits: 'userSpaceOnUse' }, defs);
        sv('stop', { offset: '0', style: 'stop-color: var(--brass-2); stop-opacity: 0' }, bandGrad);
        sv('stop', { offset: '1', style: 'stop-color: var(--brass-2); stop-opacity: 1' }, bandGrad);
        P.f2.style.stroke = 'url(#rp-band-grad)';
      }
      ['x1', 'x2'].forEach(function (k, i) { bandGrad.setAttribute(k, f1(g.startX + i * 0.2 * g.w)); });
      bandGrad.setAttribute('y1', '0'); bandGrad.setAttribute('y2', '0');
    }
    Object.keys(P).forEach(function (k) { P[k].setAttribute('pathLength', '1'); P[k].setAttribute('stroke-dasharray', '1 1'); });
    place(planet, pt(g, g.rest));
    if (planetB) {        // the second planet meets the first just above it, on its own ring
      var a = pt(g, g.rest), gap = g.orb / 2 + g.orb * 0.36 + Math.max(10, 0.035 * g.h);
      GB = ringThrough(g, [a[0] - 6, a[1] - gap]);
      PB.f.setAttribute('d', arc(GB, 0, 180)); PB.b.setAttribute('d', arc(GB, 180, 360));
      [PB.f, PB.b].forEach(function (p) { p.setAttribute('pathLength', '1'); p.setAttribute('stroke-dasharray', '1 1'); });
      place(planetB, pt(GB, GB.rest));
    }
    while (tBack.firstChild) tBack.removeChild(tBack.firstChild);
    while (tFront.firstChild) tFront.removeChild(tFront.firstChild);
    ringMade = ringTouch(g, { back: tBack, front: tFront }, { phaseR: g.w > 300 ? 6 : 4.2, starR: g.w > 300 ? 11 : 7.5 });
    if (sway) { stopSway(); startSway(); }
  }
  // keyframes that carry a planet along a ring from phi a to b, relative to its resting place
  function travel(r, rest, a, b, n, extra) {
    var r0 = pt(r, rest), s0 = depth(rest), out = [];
    for (var i = 0; i <= n; i++) {
      var phi = a + (b - a) * i / n, p = pt(r, phi), k = { transform: 'translate(' + f1(p[0] - r0[0]) + 'px, ' + f1(p[1] - r0[1]) + 'px) scale(' + (Math.round(depth(phi) / s0 * 1000) / 1000) + ')' };
      if (extra) extra(k, phi, p);
      out.push(k);
    }
    return out;
  }
  function zByPhi(k, phi, p) { var m = ((phi % 360) + 360) % 360; k.zIndex = m >= 180 || (p && overCard(p, 0)) ? 1 : 4; }   // behind the card over the photograph

  /* ---------- 5. Scenes ---------- */
  function W(tl, el, ctx, sels, axis) {    // words: [selector, at, dur, travel px]; axis 'x' = from the right, '-x' from the left
    sels.forEach(function (w) {
      var t = el.querySelectorAll(w[0]); if (!t.length) return;
      var kf = w[3] ? { opacity: [0, 1], transform: [(axis === 'y' || !axis ? 'translateY(' : 'translateX(') + (axis === '-x' ? -1 : 1) * ctx.px(w[3]) + 'px)', 'none'] } : { opacity: [0, 1] };
      tl.add(t, kf, { at: w[1], dur: w[2], ease: 'out' });
    });
  }
  function touchArrives(tl, made, extra, at) {    // the reading's touch arrives after the planet has come to rest
    if (extra) {
      var list = extra.length ? extra : [extra];
      tl.add(list.filter(function (e) { return !e.classList || !e.classList.contains('rp-moon'); }), { opacity: [0, 1], transform: ['scale(0.7)', 'none'] }, { at: at, dur: 700, ease: 'out' });
      list.forEach(function (e) { if (e.classList && e.classList.contains('rp-moon')) tl.add(e.querySelector('.orb'), { opacity: [0, 1], transform: ['scale(0.4)', 'none'] }, { at: at, dur: 600, ease: 'out' }); });
    }
    if (made.phases) tl.add(made.phases, { opacity: [0, 1] }, { at: at - 300, dur: 420, ease: 'out', stagger: 90 });
    if (made.star) tl.add(made.star, { opacity: [0, 1], transform: ['scale(0.3) rotate(-45deg)', 'none'] }, { at: at - 200, dur: 800, ease: 'out' });
  }
  Scenes.define('rp-top', function (el, tl, ctx) {
    var k = ctx.phone ? 0.85 : 1;
    function d(ms) { return Math.round(ms * k); }
    W(tl, el, ctx, [['.rp-crumbs', 0, 450, 0], ['.rp-h1', 0, 450, 12], ['.rp-twin', 100, 400, 12], ['.rp-lede', 180, 420, 12], ['.rp-facts, .rp-actions', 300, 400, 0]]);
    tl.add(el.querySelector('.rp-frame'), { opacity: [0, 1], transform: ['scale(1.03)', 'none'] }, { at: d(100), dur: d(1200), ease: 'soft' });
    tl.add(el.querySelector('.rp-window'), { opacity: [0, 1] }, { at: 0, dur: d(1600), ease: 'out' });
    var g = G;
    if (!g) return;
    // the ring draws from the planet's resting place both ways round (front then back, as one stroke each way)
    var la = P.f1.getTotalLength(), lb = P.b1.getTotalLength(), lc = P.f2.getTotalLength(), ld = P.b2.getTotalLength();
    var a = la / (la + lb), c = lc / (lc + ld);
    var o = { at: d(500), dur: d(1200), ease: 'inout' };
    tl.add([svgBack, svgFront], { opacity: [1, 1] }, { at: d(500), dur: d(1200), ease: 'linear' });
    tl.add(P.f1, [{ strokeDashoffset: 1, offset: 0 }, { strokeDashoffset: 0, offset: a }, { strokeDashoffset: 0, offset: 1 }], o);
    tl.add(P.b1, [{ strokeDashoffset: 1, offset: 0 }, { strokeDashoffset: 1, offset: a }, { strokeDashoffset: 0, offset: 1 }], o);
    tl.add(P.f2, [{ strokeDashoffset: 1, offset: 0 }, { strokeDashoffset: 0, offset: c }, { strokeDashoffset: 0, offset: 1 }], o);
    tl.add(P.b2, [{ strokeDashoffset: 1, offset: 0 }, { strokeDashoffset: 1, offset: c }, { strokeDashoffset: 0, offset: 1 }], o);
    // the planet travels: from the back-left arc, behind the picture, out beyond its right edge, to rest on the front
    tl.add(planet, travel(g, g.rest, g.rest + 175, 360 + g.rest, 72, zByPhi), { at: d(900), dur: d(1500), ease: 'out' });
    tl.add(planetIn, { opacity: [0, 1] }, { at: d(900), dur: 200, ease: 'linear' });
    if (planetB && GB) {   // marriage matching: the second ring draws, and its planet comes round to meet the first
      tl.add([PB.f, PB.b], { strokeDashoffset: [1, 0] }, { at: d(800), dur: d(1200), ease: 'inout' });
      tl.add(planetB, travel(GB, GB.rest, GB.rest - 200, GB.rest, 72, zByPhi), { at: d(1000), dur: d(1500), ease: 'out' });
      tl.add(planetB.querySelector('.rp-planet__in'), { opacity: [0, 1] }, { at: d(1000), dur: 240, ease: 'linear' });
    }
    touchArrives(tl, ringMade, touch, d(2050));
    tl.add(el.querySelector('.rp-caption'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(6) + 'px)', 'none'] }, { at: d(700), dur: 400, ease: 'out' });
  });

  // band and half: the path draws ahead of the planet, the planet follows it to its resting place
  function ride(tl, d, at) {
    var g = G; if (!g) return;
    tl.add(svgFront, { opacity: [1, 1] }, { at: d(at), dur: d(1200), ease: 'linear' });
    tl.add(P.f2, { strokeDashoffset: [1, 0] }, { at: d(at), dur: d(1200), ease: 'out' });
    tl.add(planet, travel(g, g.rest, g.from, g.rest, 72), { at: d(at + 260), dur: d(1500), ease: 'out' });
    tl.add(planetIn, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1 }], { at: d(at + 260), dur: d(1500), ease: 'linear' });
  }
  function frameRadius() { return window.innerWidth < 600 ? 20 : 24; }
  // band (career and money, muhurat): 1. the band opens from its middle like a window, the view behind it easing back
  // (0–1.1 s); 2. the title on its sky or wall, then the words below (0.1–0.85 s); 3. the planet crosses once, its
  // path drawing ahead of it (0.75–2.45 s); 4. the reading's touch and the caption (from 2.2 s).
  Scenes.define('rp-top-band', function (el, tl, ctx) {
    var k = ctx.phone ? 0.85 : 1;
    function d(ms) { return Math.round(ms * k); }
    var rad = frameRadius(), frame = el.querySelector('.rp-frame');
    W(tl, el, ctx, [['.rp-crumbs', 0, 450, 0], ['.rp-h1', 100, 480, 12], ['.rp-twin', 200, 440, 12], ['.rp-lede', 280, 440, 10], ['.rp-facts, .rp-actions', 400, 440, 0]]);
    tl.add(frame, { opacity: [0, 1, 1], clipPath: ['inset(0% 50% 0% 50% round ' + rad + 'px)', 'inset(0% 0% 0% 0% round ' + rad + 'px)'] }, { at: 0, dur: d(1100), ease: 'inout' });
    tl.add(frame.querySelector('img'), { transform: ['scale(1.06)', 'none'] }, { at: 0, dur: d(1800), ease: 'soft' });
    tl.add(el.querySelector('.rp-window'), { opacity: [0, 1] }, { at: 0, dur: d(1600), ease: 'out' });
    ride(tl, d, 750);
    touchArrives(tl, ringMade, touch, d(2250));
    tl.add(el.querySelector('.rp-caption'), { opacity: [0, 1], transform: ['translateX(' + ctx.px(-8) + 'px)', 'none'] }, { at: d(1400), dur: 450, ease: 'out' });
  });
  // half (birth chart, children and family): 1. dawn: the picture rises into its frame from below, the morning light
  // arriving from the left (0–1.1 s); 2. the words settle in from the right (0–0.85 s); 3. the half-ring draws from its
  // left tip, under the picture, and the planet rides it and rises at the right tip (0.6–2.3 s); 4. the touch, the caption.
  Scenes.define('rp-top-half', function (el, tl, ctx) {
    var k = ctx.phone ? 0.85 : 1;
    function d(ms) { return Math.round(ms * k); }
    var rad = frameRadius(), frame = el.querySelector('.rp-frame');
    W(tl, el, ctx, [['.rp-crumbs', 0, 450, 0], ['.rp-h1', 0, 480, 14], ['.rp-twin', 100, 440, 14], ['.rp-lede', 200, 440, 12], ['.rp-facts, .rp-actions', 340, 440, 0]], window.innerWidth < 1024 ? 'y' : MIRROR ? '-x' : 'x');
    tl.add(frame, { opacity: [0, 1, 1], clipPath: ['inset(100% 0% 0% 0% round ' + rad + 'px)', 'inset(0% 0% 0% 0% round ' + rad + 'px)'] }, { at: 0, dur: d(1100), ease: 'inout' });
    tl.add(frame.querySelector('img'), { transform: ['translateY(5%) scale(1.05)', 'none'] }, { at: 0, dur: d(1700), ease: 'soft' });
    tl.add(el.querySelector('.rp-window'), { opacity: [0, 1] }, { at: d(150), dur: d(1700), ease: 'out' });
    ride(tl, d, 600);
    touchArrives(tl, ringMade, touch, d(2150));
    tl.add(el.querySelector('.rp-caption'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(6) + 'px)', 'none'] }, { at: d(1300), dur: 450, ease: 'out' });
  });

  Scenes.define('rp-covers', function (el, tl, ctx) {
    tl.add(el.querySelector('.rp-covers__main .t-h2'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(12) + 'px)', 'none'] }, { at: 0, dur: 550, ease: 'out' });
    tl.add(el.querySelector('.rp-sheet'), { opacity: [0, 1] }, { at: 0, dur: 550, ease: 'out' });
    var points = all('.rp-point', el);
    // the light crosses the sheet once; each point warms as it passes (words 88 % → 100 %, the star ink → saffron)
    var light = el.querySelector('.rp-sheet__light');
    if (light) tl.add(light, { transform: ['translateX(-100%)', 'translateX(300%)'] }, { at: 200, dur: 1600, ease: 'inout' });
    var cols = window.innerWidth >= 600 ? 2 : 1;
    var order = points.map(function (p, i) { return { p: p, i: i, key: cols === 2 ? (i % 2) * 10 + Math.floor(i / 2) : i }; }).sort(function (x, y) { return x.key - y.key; });
    order.forEach(function (o, j) {
      var at = 450 + 220 * j;
      tl.add(o.p.querySelector('p'), { opacity: [0.88, 1] }, { at: at, dur: 400, ease: 'out' });
      tl.add(o.p.querySelector('.rp-point__s--lit'), { opacity: [0, 1], transform: ['scale(0.9)', 'none'] }, { at: at, dur: 400, ease: 'out' });
    });
    tl.add(el.querySelector('.rp-looks'), { opacity: [0.88, 1] }, { at: 1300, dur: 400, ease: 'out' });
    tl.add(el.querySelector('.rp-send__h'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(10) + 'px)', 'none'] }, { at: 600, dur: 500, ease: 'out' });
    // the list gathers: each line settles in from a little to the side, its drawn mark first
    all('.rp-send__item', el).forEach(function (s, i) {
      tl.add(s, { opacity: [0, 1], transform: ['translateX(' + ctx.px(i % 2 ? 14 : -14) + 'px)', 'none'] }, { at: 900 + 90 * i, dur: 650, ease: 'out' });
      tl.add(s.querySelector('.rp-send__icon'), { transform: ['scale(0.6) rotate(-12deg)', 'none'] }, { at: 900 + 90 * i, dur: 700, ease: 'out' });
    });
    tl.add(el.querySelector('.rp-send__note'), { opacity: [0, 1] }, { at: 1650, dur: 400, ease: 'out' });
  });
  // the points start readable (88 %), never hidden; only their stars wait for the light
  all('.rp-point, .rp-looks').forEach(function (p) { p.removeAttribute('data-sc-hide'); });

  Scenes.define('rp-review', function (el, tl, ctx) {
    tl.add(el.querySelector('.rp-review__h'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(12) + 'px)', 'none'] }, { at: 0, dur: 450, ease: 'out' });
    tl.add(el.querySelector('.rp-letter'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(24) + 'px) rotate(2deg)', 'none'] }, { at: 100, dur: 800, ease: 'soft' });
    tl.add(el.querySelector('.rp-disc'), { opacity: [0, 1], transform: ['scale(0.8)', 'none'] }, { at: 700, dur: 400, ease: 'out' });
    tl.add(el.querySelector('.rp-letter__who'), { opacity: [0, 1], transform: ['translateX(' + ctx.px(-8) + 'px)', 'none'] }, { at: 820, dur: 400, ease: 'out' });
    illDraw(tl, illDay, 250, 1800);
  });
  Scenes.define('rp-questions', function (el, tl, ctx) {
    tl.add(el.querySelectorAll('.rp-qs__head [data-sc-hide]'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(12) + 'px)', 'none'] }, { at: 0, dur: 550, ease: 'out', stagger: 90 });
    tl.add(all('.rp-qa', el).filter(function (d) { return !d.hidden; }), { opacity: [0, 1], transform: ['translateX(' + ctx.px(-32) + 'px)', 'none'] }, { at: 200, dur: 560, ease: 'out', stagger: 80 });
  });

  /* ---------- 6. Each reading's own drawing (fine line art in the site's drawing style; never a kundli, no devotional
     object, no people): in "What people say" in brass and indigo, and in the closing's night in pearl. 320 × 240.
       birth chart — the Sun rising over a horizon, with the hour marks of a day
       marriage matching — two orbits linked like two rings, their planets meeting
       career and money — steps rising, with Saturn and its ring above
       children and family — a young tree, with a small moon circling Jupiter
       muhurat — a calendar leaf with one day marked, the moon's phases above it
       one question — a folded slip of paper, a single bright star above it
     Strokes marked .ill-d draw themselves in once (stroke-dashoffset); .ill-f parts fade in after. ---------- */
  var PSTOPS = { ink: ['#463E39', '#1E1A17', '#0A0807', '#3C3430'], charcoal: ['#8F817A', '#594E49', '#2C2522', '#6C5F58'],
    sand: ['#F8EDDC', '#EAD2B2', '#BA9A73', '#DCC4A2'], saffron: ['#F7BE88', '#E2965B', '#A4572A', '#D98B53'] };
  var illN = 0;
  function illustrate(svg) {
    if (!svg) return null;
    var night = svg.classList.contains('ill--night'), id = 'ill' + (illN++), defs = sv('defs', {}, svg), live = {};
    function gpl(colour) {
      var gid = id + '-' + colour;
      if (!svg.querySelector('#' + gid)) {
        var g = sv('radialGradient', { id: gid, cx: '0.42', cy: '0.39', r: '0.68', fx: '0.31', fy: '0.28' }, defs), s = PSTOPS[colour];
        [[0, s[0]], [0.52, s[1]], [0.84, s[2]], [1, s[3]]].forEach(function (o) { sv('stop', { offset: o[0], 'stop-color': o[1] }, g); });
      }
      return 'url(#' + gid + ')';
    }
    function D(d, cls, parent) { var p = sv('path', { d: d, class: cls }, parent || svg); if (/ill-d/.test(cls)) { p.setAttribute('pathLength', '1'); p.setAttribute('stroke-dasharray', '1 1'); } return p; }
    function C(cx, cy, r, cls, parent) { return sv('circle', { cx: f1(cx), cy: f1(cy), r: r, class: cls }, parent || svg); }
    function planetAt(cx, cy, r, colour, parent) {
      var g = sv('g', { class: 'ill-f ill-planet', transform: 'translate(' + f1(cx) + ' ' + f1(cy) + ')' }, parent || svg);
      sv('ellipse', { cx: f1(r * 0.25), cy: f1(r * 0.35), rx: f1(r * 1.05), ry: f1(r * 0.9), class: 'ill-shadow' }, g);
      sv('circle', { r: r, fill: gpl(colour), class: 'ill-sphere' }, g);
      sv('ellipse', { cx: f1(-r * 0.36), cy: f1(-r * 0.42), rx: f1(r * 0.32), ry: f1(r * 0.2), transform: 'rotate(-32 ' + f1(-r * 0.36) + ' ' + f1(-r * 0.42) + ')', class: 'ill-hi' }, g);
      return g;
    }
    function star(cx, cy, r, parent) {
      var g = sv('g', { class: 'ill-f ill-star', transform: 'translate(' + f1(cx) + ' ' + f1(cy) + ')' }, parent || svg);
      var inner = sv('g', { class: 'ill-star__in' }, g);
      sv('circle', { r: f1(r * 1.8), class: 'ill-star__glow' }, inner);
      sv('path', { d: starD(r), class: 'ill-star__ray' }, inner);
      sv('path', { d: starD(r * 0.5), transform: 'rotate(45)', class: 'ill-star__x' }, inner);
      return inner;
    }
    function moonAt(cx, cy, r, f, parent) {
      var g = sv('g', { class: 'ill-f ill-moon', transform: 'translate(' + f1(cx) + ' ' + f1(cy) + ')' }, parent || svg);
      sv('circle', { r: f1(r * 2), class: 'ill-moon__glow' }, g);
      sv('circle', { r: r, class: 'ill-moon__dark' }, g);
      sv('path', { d: moonD(f, r), class: 'ill-moon__lit' }, g);
      sv('circle', { r: r, class: 'ill-moon__rim' }, g);
      return g;
    }
    function ellPt(cx, cy, rx, ry, tilt, a) {
      var t = tilt * RAD, x = rx * Math.cos(a * RAD), y = ry * Math.sin(a * RAD);
      return [cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t)];
    }
    var slug = svg.getAttribute('data-ill');
    if (slug === 'birth-chart') {
      D('M40 170A120 120 0 0 1 280 170', 'ill-dot');
      var ticks = sv('g', { class: 'ill-ticks' }, svg);
      for (var h = 0; h <= 12; h++) {
        var a = (180 + h * 15) * RAD, r0 = 124, r1 = h === 6 ? 140 : (h % 3 ? 130 : 134);
        var tk = D('M' + f1(160 + r0 * Math.cos(a)) + ' ' + f1(170 + r0 * Math.sin(a)) + 'L' + f1(160 + r1 * Math.cos(a)) + ' ' + f1(170 + r1 * Math.sin(a)), 'ill-d ln ill-tick', ticks);
        tk.style.setProperty('--i', h);
      }
      var clip = sv('clipPath', { id: id + '-sky' }, defs); sv('rect', { x: 0, y: 0, width: 320, height: 169.4 }, clip);
      var sun = sv('g', { 'clip-path': 'url(#' + id + '-sky)' }, svg);
      C(160, 170, 33, 'ill-f ill-sun', sun);
      D('M127 170A33 33 0 0 1 193 170', 'ill-d ac', sun);
      var rays = sv('g', { class: 'ill-rays' }, svg);
      for (var k = 0; k < 11; k++) {
        var b = (192 + k * 15.6) * RAD, q0 = 43, q1 = k % 2 ? 53 : 59;
        D('M' + f1(160 + q0 * Math.cos(b)) + ' ' + f1(170 + q0 * Math.sin(b)) + 'L' + f1(160 + q1 * Math.cos(b)) + ' ' + f1(170 + q1 * Math.sin(b)), 'ill-d ac', rays);
      }
      live.rays = rays;
      D('M22 170H298', 'ill-d br');
      D('M70 184H250', 'ill-d ln ln--faint'); D('M118 197H202', 'ill-d ln ln--faint');
    } else if (slug === 'marriage-matching') {
      var A = [124, 126, 92, 50, -12], B = [196, 126, 92, 50, 12];
      function ellD(e) { var s = '', i; for (i = 0; i <= 72; i++) { var p = ellPt(e[0], e[1], e[2], e[3], e[4], i * 5); s += (i ? 'L' : 'M') + f1(p[0]) + ' ' + f1(p[1]); } return s + 'Z'; }
      // where the two rings cross (upper and lower), found along ring A
      var cross = [], prev = null;
      for (var j = 0; j <= 720; j++) {
        var pa = ellPt(A[0], A[1], A[2], A[3], A[4], j / 2), t = B[4] * RAD, dx = pa[0] - B[0], dy = pa[1] - B[1];
        var u = dx * Math.cos(t) + dy * Math.sin(t), v = -dx * Math.sin(t) + dy * Math.cos(t), val = (u / B[2]) * (u / B[2]) + (v / B[3]) * (v / B[3]) - 1;
        if (prev !== null && (prev < 0) !== (val < 0)) cross.push(pa);
        prev = val;
      }
      cross.sort(function (p, q) { return p[1] - q[1]; });
      D(ellD(A), 'ill-d br');
      if (!night && cross[0]) C(cross[0][0], cross[0][1], 3.4, 'ill-gap');        // ring B passes over ring A here …
      D(ellD(B), 'ill-d br');
      if (!night && cross[1]) {                                                      // … and under it here
        C(cross[1][0], cross[1][1], 3.4, 'ill-gap');
        var a0 = ellPt(A[0], A[1], A[2], A[3], A[4], 0), segS = '', best = 0, bd = 1e9;
        for (var m = 0; m < 360; m += 1) { var pm = ellPt(A[0], A[1], A[2], A[3], A[4], m), dd = Math.hypot(pm[0] - cross[1][0], pm[1] - cross[1][1]); if (dd < bd) { bd = dd; best = m; } }
        for (var n = best - 8; n <= best + 8; n += 2) { var pn = ellPt(A[0], A[1], A[2], A[3], A[4], n); segS += (n === best - 8 ? 'M' : 'L') + f1(pn[0]) + ' ' + f1(pn[1]); }
        D(segS, 'br ill-f');
      }
      var top = cross[0] || [160, 80];
      live.a = planetAt(top[0] - 17, top[1] - 6, 11, 'ink');
      live.b = planetAt(top[0] + 16, top[1] - 4, 9, 'sand');
      live.star = star(top[0], top[1] - 34, 5.5);
      C(A[0], A[1], 1.8, 'ill-f fill-br'); C(B[0], B[1], 1.8, 'ill-f fill-br');
    } else if (slug === 'career-and-money') {
      D('M20 206H262', 'ill-d ln ln--faint');
      D('M34 206V184H78V160H122V136H166V112H210V88H244', 'ill-d ln');
      D('M78 184l-6 22M122 160l-6 22M166 136l-6 22M210 112l-6 22', 'ill-d ln ln--faint');
      var stepPts = [[56, 178], [100, 154], [144, 130], [188, 106], [228, 82]];
      stepPts.forEach(function (p) { C(p[0], p[1], 1.7, 'ill-f fill-br'); });
      live.steps = stepPts;
      live.climber = C(stepPts[0][0], stepPts[0][1], 3.2, 'ill-f ill-climber');
      // Saturn and its ring, above the top step
      var sx = 262, sy = 52;
      D('M' + (sx - 30) + ' ' + (sy + 2) + 'A30 9 -16 0 1 ' + (sx + 30) + ' ' + (sy - 2), 'ill-d br');
      planetAt(sx, sy, 13, 'ink');
      live.ring = D('M' + (sx - 30) + ' ' + (sy + 2) + 'A30 9 -16 0 0 ' + (sx + 30) + ' ' + (sy - 2), 'ill-d br ill-front');
      C(214, 40, 1.4, 'ill-f fill-br'); C(296, 92, 1.2, 'ill-f fill-br'); C(236, 18, 1, 'ill-f fill-br');
    } else if (slug === 'children-and-family') {
      D('M104 214H200', 'ill-d ln ln--faint');
      var tree = sv('g', { class: 'ill-tree' }, svg);
      D('M152 214C150 190 153 162 150 128', 'ill-d ln', tree);
      D('M152 214C146 220 138 222 128 223M152 214C158 220 166 222 176 223', 'ill-d ln ln--faint', tree);
      D('M151 176C140 166 126 160 112 158M150 156C162 144 176 138 192 136M150 140C142 128 136 116 134 104', 'ill-d ln', tree);
      var leaf = 'M0 0C4-6 12-6 16 0C12 6 4 6 0 0Z';
      [[112, 158, 196, 0], [120, 162, 150, 0], [192, 136, -14, 0], [180, 140, 32, 1], [134, 104, 248, 0], [138, 118, 200, 1], [150, 128, 268, 0], [128, 166, 170, 0], [170, 146, -40, 0]]
        .forEach(function (l) { D(leaf, 'ill-d ' + (l[3] ? 'ac' : 'ln') + ' ill-leaf', tree).setAttribute('transform', 'translate(' + l[0] + ' ' + l[1] + ') rotate(' + l[2] + ') scale(0.95)'); });
      live.tree = tree;
      var jx = 236, jy = 70;
      D('M' + (jx - 32) + ' ' + jy + 'A32 11 -14 1 1 ' + (jx + 32) + ' ' + (jy - 0.1) + 'A32 11 -14 1 1 ' + (jx - 32) + ' ' + jy, 'ill-dot');
      planetAt(jx, jy, 13, 'charcoal');
      live.moon = sv('g', { class: 'ill-f ill-moonling' }, svg);
      sv('circle', { r: 4, fill: gpl('sand'), class: 'ill-sphere' }, live.moon);
      live.moonC = [jx, jy];
      live.moon.setAttribute('transform', 'translate(' + (jx - 26) + ' ' + (jy + 8) + ')');
    } else if (slug === 'muhurat') {
      D('M100 96H220A8 8 0 0 1 228 104V206A8 8 0 0 1 220 214H100A8 8 0 0 1 92 206V104A8 8 0 0 1 100 96Z', 'ill-d ln');
      D('M92 120H228', 'ill-d ln ln--faint');
      D('M122 86V104M198 86V104', 'ill-d ln');
      var marked = null;
      for (var row = 0; row < 5; row++) for (var col = 0; col < 7; col++) {
        if (row === 4 && col > 2) continue;
        var x = 108 + col * 17.3, y = 136 + row * 16;
        if (row === 2 && col === 4) marked = [x, y];
        C(x, y, 1.5, 'ill-f ' + (row === 2 && col === 4 ? 'fill-ac' : 'fill-ln'));
      }
      live.mark = D('M' + (marked[0] - 8) + ' ' + marked[1] + 'A8 8 0 1 1 ' + (marked[0] + 8) + ' ' + marked[1] + 'A8 8 0 1 1 ' + (marked[0] - 8) + ' ' + marked[1], 'ill-d ac ill-mark');
      D('M58 66Q160 22 262 66', 'ill-dot');
      var phases = [];
      for (var i = 0; i < 7; i++) {
        var tx = 58 + i * 34, ty = 66 - 44 * (1 - Math.pow((i - 3) / 3, 2)) * 0.5 - (i === 3 ? 0 : 0);
        var f = [0.1, 0.2, 0.33, 0.5, 0.67, 0.8, 0.9][i];
        var mg = moonAt(tx, ty, i === 3 ? 8.5 : 6.5, f);
        mg.style.setProperty('--i', i);
        phases.push(mg);
      }
      live.phases = phases;
      D('M' + marked[0] + ' ' + (marked[1] - 10) + 'Q' + (marked[0] - 6) + ' 86 160 54', 'ill-dot ill-thread');
    } else if (slug === 'one-question') {
      D('M84 194L204 164L248 200L128 230Z', 'ill-d ln ill-paper');
      D('M144 179L188 215', 'ill-d ln ln--faint');
      D('M106 196L132 190M112 204L140 197M118 212L134 208', 'ill-d ln ln--faint');
      D('M166 196C164 160 170 120 176 84', 'ill-dot ill-thread');
      live.star = star(176, 60, 15);
      C(122, 70, 1.4, 'ill-f fill-br'); C(232, 92, 1.2, 'ill-f fill-br'); C(210, 36, 1, 'ill-f fill-br'); C(140, 40, 1, 'ill-f fill-br');
    }
    return { svg: svg, live: live };
  }
  // draw it in once: the lines first (one after another, from first to last), then the planets, stars and dots
  function illDraw(tl, ill, at, dur) {
    if (!ill) return;
    var lines = all('.ill-d', ill.svg), parts = all('.ill-f, .ill-dot', ill.svg), step = Math.min(90, 900 / Math.max(1, lines.length));
    tl.add(ill.svg, { opacity: [1, 1] }, { at: at, dur: dur, ease: 'linear' });
    lines.forEach(function (p, i) { tl.add(p, { strokeDashoffset: [1, 0] }, { at: at + i * step, dur: 700, ease: 'inout' }); });
    tl.add(parts, { opacity: [0, 1] }, { at: at + Math.min(900, lines.length * step) * 0.6, dur: 500, ease: 'out', stagger: 40 });
  }
  var ills = all('svg.ill').map(illustrate);
  var illDay = ills[0], illNight = ills[1];
  // living: each drawing has one gentle loop of its own (Web Animations, paused off-screen and on a hidden tab)
  var illLoops = [];
  function illLoop(ill) {
    if (!ill) return;
    var L = ill.live, list = [];
    if (L.moon) {          // the little moon circles Jupiter
      var fr = [];
      for (var i = 0; i <= 36; i++) { var a = i / 36 * 2 * Math.PI, x = 32 * Math.cos(a), y = 11 * Math.sin(a), t = -14 * RAD;
        fr.push({ transform: 'translate(' + f1(L.moonC[0] + x * Math.cos(t) - y * Math.sin(t)) + 'px, ' + f1(L.moonC[1] + x * Math.sin(t) + y * Math.cos(t)) + 'px)', opacity: Math.sin(a) < -0.35 ? 0.35 : 1 }); }
      L.moon.removeAttribute('transform');
      list.push(L.moon.animate(fr, { duration: 16000, iterations: Infinity }));
    }
    if (L.tree) list.push(L.tree.animate([{ transform: 'rotate(-1.2deg)' }, { transform: 'rotate(1.2deg)' }], { duration: 7000, iterations: Infinity, direction: 'alternate', easing: Scenes.ease.inout }));
    if (L.climber) {       // a small light climbs the steps, rests at the top, and begins again
      var s = L.steps, kf = [];
      s.forEach(function (p, k) { kf.push({ transform: 'translate(' + (p[0] - s[0][0]) + 'px, ' + (p[1] - s[0][1]) + 'px)', opacity: k ? 1 : 0, offset: k / (s.length + 1) }); });
      kf.push({ transform: 'translate(' + (s[s.length - 1][0] - s[0][0]) + 'px, ' + (s[s.length - 1][1] - s[0][1]) + 'px)', opacity: 0, offset: 1 });
      list.push(L.climber.animate(kf, { duration: 9000, iterations: Infinity, easing: 'linear' }));
    }
    if (L.a && L.b) {      // the two planets lean towards each other and back
      list.push(L.a.animate([{ transform: 'translate(0, 0)' }, { transform: 'translate(3px, 1px)' }], { duration: 5000, iterations: Infinity, direction: 'alternate', easing: Scenes.ease.inout, composite: 'add' }));
      list.push(L.b.animate([{ transform: 'translate(0, 0)' }, { transform: 'translate(-3px, 1px)' }], { duration: 5000, iterations: Infinity, direction: 'alternate', easing: Scenes.ease.inout, composite: 'add' }));
    }
    list.forEach(function (a) { a.pause(); });
    illLoops.push({ ill: ill, list: list });
  }
  illLoop(illDay); illLoop(illNight);
  function illLive(ill, on) {
    illLoops.forEach(function (l) { if (l.ill === ill) l.list.forEach(function (a) { if (on) a.play(); else a.pause(); }); });
    if (ill) ill.svg.classList.toggle('is-live', !!on);
  }

  Scenes.define('rp-closing', function (el, tl, ctx) {
    W(tl, el, ctx, [['.close-panel__title', 0, 450, 12], ['.close-panel__line', 100, 400, 10], ['.close-panel__actions', 250, 450, 0], ['.close-panel__meta', 350, 400, 0]]);
    illDraw(tl, illNight, 300, 1700);
    var stars = el.querySelector('.close-panel > .nw-stars');
    if (stars) tl.add(stars, { opacity: [0, 1] }, { at: 1000, dur: 1000, ease: 'out' });
  });

  /* ---------- 7. Living layers ---------- */
  var sway = null, swayB = null, evTimer = 0, topSeen = false, closeSeen = false, phaseI = 0;
  function liveOK() { return !mqReduce.matches && document.visibilityState === 'visible'; }
  function swayAnim(el, r, rest, span) {
    var lo = rest - span, hi = rest + span, t0;
    if (r === G && LAYOUT === 'orbit') while (hi > rest && Math.abs(pt(G, hi)[0] - G.cx) < G.w / 2 + G.clear) hi -= 0.5;
    if (r === G && LAYOUT !== 'orbit') {    // band and half: the planet sways back along its own path only, and returns
      if (G.from < G.rest) { hi = rest; t0 = 10000; } else { lo = rest; t0 = 0; }
    }
    var a = el.animate(travel(r, rest, lo, hi, 24), { duration: 10000, iterations: Infinity, direction: 'alternate', easing: Scenes.ease.inout });
    a.currentTime = t0 != null ? t0 : 10000 * ((rest - lo) / (hi - lo) * 0.5 + 0.25);      // begin at the resting point
    if (!(topSeen && liveOK())) a.pause();
    return a;
  }
  function startSway() {
    if (!G || sway) return;
    sway = swayAnim(planet, G, G.rest, 6);
    if (planetB && GB) { swayB = swayAnim(planetB, GB, GB.rest, 4); swayB.currentTime = (swayB.currentTime + 10000) % 20000; }
  }
  function stopSway() { [sway, swayB].forEach(function (a) { if (a) { try { a.cancel(); } catch (e) {} } }); sway = swayB = null; }
  function sparkleAt(x, y, r, cls) {
    var g = sv('g', { transform: 'translate(' + f1(x) + ' ' + f1(y) + ')' }, glints);
    var star = sv('path', { class: cls || 'rp-glint', d: starD(r) }, g);
    var an = star.animate([{ opacity: 0, transform: 'scale(0.2) rotate(0deg)' }, { opacity: 1, transform: 'scale(1) rotate(45deg)', offset: 0.45 }, { opacity: 0, transform: 'scale(0.3) rotate(90deg)' }], { duration: 1000, easing: Scenes.ease.inout });
    an.onfinish = function () { g.remove(); };
  }
  function ringGlint() {
    var phi, p, tries = 0;
    if (LAYOUT !== 'orbit') {     // on the drawn path, where it shows in full, never by the planet
      do { phi = G.glintFrom + Math.random() * (G.rest - G.glintFrom); tries++; } while (tries < 30 && Math.abs(phi - G.rest) < 12);
      p = pt(G, phi); sparkleAt(p[0], p[1], 4.2); return;
    }
    do { phi = Math.random() * 360; p = pt(G, phi); tries++; }
    while (tries < 40 && (overCard(p, 8) || Math.abs(((phi - G.rest + 540) % 360) - 180) < 30));
    sparkleAt(p[0], p[1], 4.2);
  }
  function planetSparkle() {     // a small sparkle in the air near the planet, never over the picture
    var c = pt(G, G.rest), a, d, x, y, tries = 0;
    do { a = Math.random() * 2 * Math.PI; d = G.orb * (0.95 + Math.random() * 0.6); x = c[0] + d * Math.cos(a); y = c[1] + d * Math.sin(a); tries++; }
    while (tries < 30 && (LAYOUT === 'band' ? (y < G.orb * 0.5 || y > G.h - 8 || x > G.w - 8) : MIRROR ? x > -10 : x < G.w + 10));
    sparkleAt(x, y, 3.4, 'rp-glint rp-glint--pearl');
  }
  function touchEvent() {
    if (ringMade.phases) {       // muhurat: one phase on the ring glows, in turn
      var ph = ringMade.phases[phaseI++ % ringMade.phases.length];
      ph.querySelector('.rp-phase__glow').animate([{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], { duration: 2400, easing: Scenes.ease.inout });
      return true;
    }
    if (ringMade.star) {         // one question: the bright star flares once
      ringMade.star.animate([{ transform: 'none' }, { transform: 'scale(1.45) rotate(45deg)', offset: 0.45 }, { transform: 'none' }], { duration: 1600, easing: Scenes.ease.inout });
      return true;
    }
    if (SLUG === 'birth-chart' && touch) { touch.animate([{ opacity: 1 }, { opacity: 0.45, offset: 0.5 }, { opacity: 1 }], { duration: 2600, easing: Scenes.ease.inout }); return true; }
    if (SLUG === 'career-and-money' && touch) {   // a light runs once round Saturn's ring
      touch.forEach(function (t) { t.animate([{ opacity: 1 }, { opacity: 0.35, offset: 0.5 }, { opacity: 1 }], { duration: 2200, easing: Scenes.ease.inout }); });
      return true;
    }
    if (planetB) { var c = pt(G, G.rest), q = pt(GB, GB.rest); sparkleAt((c[0] + q[0]) / 2 + 14, (c[1] + q[1]) / 2, 3.6, 'rp-glint rp-glint--pearl'); return true; }
    return false;
  }
  var evN = 0;
  function oneEvent() {
    if (!G || !(topSeen && liveOK())) return;
    var k = evN++ % 3;
    if (k === 0) ringGlint();
    else if (k === 1) planetSparkle();
    else if (!touchEvent()) ringGlint();
  }
  function armEvents() {
    clearTimeout(evTimer);
    evTimer = setTimeout(function () { oneEvent(); if (topSeen && liveOK()) armEvents(); }, 6000 + Math.random() * 6000);
  }
  function refreshTop() {
    var live = top.classList.contains('sc-done') && topSeen && liveOK();
    top.classList.toggle('is-live', live);
    moonAnims.forEach(function (m) { if (m.host === planetIn) { if (live) m.a.play(); else m.a.pause(); } });
    if (!top.classList.contains('sc-done') || mqReduce.matches) { stopEventsAndSway(); return; }
    if (!sway) startSway();
    if (live) { [sway, swayB].forEach(function (a) { if (a) a.play(); }); armEvents(); }
    else stopEventsAndSway(true);
  }
  function stopEventsAndSway(keep) { [sway, swayB].forEach(function (a) { if (a) a.pause(); }); clearTimeout(evTimer); }
  var close = document.querySelector('.rp-close');
  var closePanel = close && close.querySelector('.close-panel');
  function refreshClose() {
    // the night panel's twinkling stars (css/base.css pauses every [data-loop] without .is-live), the halo's breath, the touch
    var started = close && (close.classList.contains('sc-playing') || close.classList.contains('sc-done'));
    var live = !!started && closeSeen && liveOK();
    if (closePanel) closePanel.classList.toggle('is-live', live);
    illLive(illNight, live && close.classList.contains('sc-done'));
  }
  var review = document.querySelector('.rp-review'), reviewSeen = false;
  function refreshReview() { if (review) illLive(illDay, reviewSeen && liveOK() && review.classList.contains('sc-done')); }
  if (review) review.addEventListener('scene:done', refreshReview);
  if ('IntersectionObserver' in window) {
    if (review && illDay) new IntersectionObserver(function (es) { reviewSeen = es[0].isIntersecting; refreshReview(); }, { threshold: 0 }).observe(illDay.svg);
    new IntersectionObserver(function (es) { topSeen = es[0].isIntersecting; refreshTop(); }, { threshold: 0.2 }).observe(stage);
    // the panel lives while its art is on screen (on phones the stars and the art share the panel's lower part)
    if (closePanel) new IntersectionObserver(function (es) { closeSeen = es[0].isIntersecting; refreshClose(); }, { threshold: 0 }).observe(closePanel.querySelector('.rp-night-art') || closePanel);
  }
  top.addEventListener('scene:done', function (e) { if (e.target === top) refreshTop(); });
  if (close) { close.addEventListener('scene:done', refreshClose); close.addEventListener('scene:start', refreshClose); }
  document.addEventListener('visibilitychange', function () { refreshTop(); refreshClose(); refreshReview(); });
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', function () { refreshTop(); refreshClose(); refreshReview(); });
  // with fees switched off, the page's structured data carries no price either (craft review 16, finding 8)
  if (!on('fees')) all('script[type="application/ld+json"]').forEach(function (sc) {
    try {
      var j = JSON.parse(sc.textContent), list = j['@graph'] || [j];
      list.forEach(function (n) { if (n && n['@type'] === 'Service') delete n.offers; });
      sc.textContent = JSON.stringify(j);
    } catch (e) { /* leave it as it is */ }
  });

  layout();
  // the band's start follows the title's words, which reflow once the display font has loaded
  if (LAYOUT === 'band' && document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (!top.classList.contains('sc-playing')) layout(); });
  if (LAYOUT === 'band' && bandImg && !bandImg.complete) bandImg.addEventListener('load', function () { if (!top.classList.contains('sc-playing')) layout(); }, { once: true });
  if (SLUG === 'children-and-family') { startMoon(planetIn, G ? G.orb : 36); }
  if ('ResizeObserver' in window) {
    var lastW = stage.clientWidth, lastH = stage.clientHeight;     // laid out just above: only a real resize redraws (a redraw would drop the touches' entrance)
    new ResizeObserver(function () {
      if (stage.clientWidth === lastW && stage.clientHeight === lastH) return;
      lastW = stage.clientWidth; lastH = stage.clientHeight; layout();
    }).observe(stage);
  } else window.addEventListener('resize', layout);
  root.classList.add('rp-js');
})();
