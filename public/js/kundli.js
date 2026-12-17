/* Neelambar — the North Indian kundli with the planets of Vinay's logo.
   Two modes:
     <div class="kundli" data-kundli="window"></div>   inside a .nw--circle host: two-tone lines (pale gold
        over the ink, ink colour over the paper), the signature sequence on load: the six planets and the
        ringed centre appear in the logo's own formation, then glide into their houses while the lines draw
        (about 2.4 s), then drift very slowly.
     <div class="kundli kundli--static" data-kundli="paper"></div>   ink lines on paper; draws itself once
        when it comes into view, then the planets light in their houses.
   Options: data-kundli-play="load|view|none" (window: load; paper: view)
            data-kundli-houses="12 11 9 8 3 2" (houses for the logo's planets, in logo order:
            top ink, upper-right charcoal, lower-right saffron, bottom charcoal, lower-left ink, upper-left sand)
   API: Neelambar.kundli.replay(el) plays the sequence again (Effects tab).
   v2.1 (fix round 1): in a window the square is inscribed in the inner rim (its corners touch the ring, never past
   it); lines draw in screen pixels, so a chart takes the same time at every size; paper charts rest off-screen.
   Owner: the lead builder. Classic script; load with <script defer>. */
(function () {
  'use strict';
  var NS = (window.Neelambar = window.Neelambar || {});
  var SVGNS = 'http://www.w3.org/2000/svg';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var uid = 0;

  // House centroids of the North Indian chart on a 400-unit square
  var HOUSES = { 1: [200, 100], 2: [100, 33.3], 3: [33.3, 100], 4: [100, 200], 5: [33.3, 300], 6: [100, 366.7],
    7: [200, 300], 8: [300, 366.7], 9: [366.7, 300], 10: [300, 200], 11: [366.7, 100], 12: [300, 33.3] };
  // The logo's six planets, in its own order (from the refined logo master, r = 38.02)
  var PLANETS = [
    { c: 'ink', dots: [[-18.56, -1.63, 1.95], [-3.96, -7.57, 1.95], [10.63, 19.45, 1.3]] },
    { c: 'charcoal', dots: [[-19.09, -18.2, 2.67], [-19.46, 0.63, 1.95], [4.69, 23.61, 1.3], [17.75, -18.11, 1.95], [21, 0.81, 2.67]] },
    { c: 'saffron', dots: [[-18.91, -19.46, 2.67], [-5.49, -4.15, 1.95], [5.59, 21.17, 1.3]] },
    { c: 'charcoal', dots: [[-22.88, -25.76, 1.95], [-22.88, -7.56, 1.95], [-6.58, -2.88, 2.67], [6.67, 22.53, 1.3]] },
    { c: 'ink', dots: [[-18.92, -19.46, 2.67], [-5.5, -4.15, 1.95], [5.58, 21.17, 1.3]] },
    { c: 'sand', dots: [[-19.1, -18.2, 2.67], [-19.46, 0.63, 1.95], [4.68, 23.61, 1.3], [17.74, -18.11, 1.95], [20.99, 0.81, 2.67]] }
  ];
  var CENTRE_DOTS = [[-30.45, -24.32, 2.67], [0.18, -21.8, 1.95], [1.98, 32.07, 1.3]];

  function f(n) { return Math.round(n * 100) / 100; }
  function crescent(r) { return 'M0 ' + f(-r) + 'A' + f(r) + ' ' + f(r) + ' 0 0 1 0 ' + f(r) + 'A' + f(0.82 * r) + ' ' + f(r) + ' 0 0 0 0 ' + f(-r) + 'Z'; }

  function planetMarkup(p, r, rim, idx) {
    var k = r / 38.02, s = '';
    s += '<circle r="' + f(r) + '" fill="var(--planet-' + p.c + ')"/>';
    s += '<path d="' + crescent(r) + '" transform="rotate(45)" fill="var(--planet-' + p.c + '-shade)"/>';
    p.dots.forEach(function (d) { s += '<circle cx="' + f(d[0] * k) + '" cy="' + f(d[1] * k) + '" r="' + f(Math.max(d[2] * k, 1.1)) + '" fill="var(--star)"/>'; });
    if (rim && (p.c === 'ink' || p.c === 'charcoal')) s += '<circle class="k-rim" r="' + f(r) + '"/>';
    var dur = (11 + (idx * 1.7) % 4).toFixed(1), kx = ((idx % 2 ? -1 : 1) * (2 + idx % 3)).toFixed(1), ky = ((idx % 3 ? 1 : -1) * (3 + idx % 2)).toFixed(1);
    return '<g class="k-drift" style="--kd:' + dur + 's;--kd-d:' + (-idx * 1.3).toFixed(1) + 's;--kx:' + kx + 'px;--ky:' + ky + 'px">' + s + '</g>';
  }

  function build(el) {
    if (el.__kundli) return el.__kundli;
    var mode = el.getAttribute('data-kundli') === 'window' ? 'window' : 'paper';
    var host = el.closest('.nw');
    var R = 385, gapU = 16.5, rInk = 365, feU = 40;
    if (mode === 'window' && host) {
      var cs = getComputedStyle(host), rr = parseFloat(cs.getPropertyValue('--nw-r')), gg = parseFloat(cs.getPropertyValue('--nw-rim-gap'));
      if (isFinite(rr)) R = rr * 1000;
      if (isFinite(gg)) gapU = gg * 1000;
      rInk = R - gapU - 3.5;
      var box = host.offsetWidth || 600, phone = window.matchMedia('(max-width: 899.98px), (pointer: coarse)').matches;
      var fpx = parseFloat(host.getAttribute('data-nw-feather')); if (!isFinite(fpx)) fpx = phone ? 16 : 21;
      feU = fpx / box * 1000;
    }
    var rIn = R - gapU;                  // the inner ring
    var S = mode === 'window' ? rIn / Math.SQRT2 : 492;
    var pr = mode === 'window' ? 0.064 * R : 0.0826 * S;   // planet radius (window: about 24.5 of 1000)
    var rho = pr * 135 / 38.02;          // the logo's orbit
    var rc = pr * 50.99 / 38.02;         // centre planet
    var ring = pr * 81.17 / 38.02;
    var lineIn = pr * 35 / 38.02, lineOut = pr * 128.65 / 38.02, bead = pr * 2.79 / 38.02;
    var houses = (el.getAttribute('data-kundli-houses') || '12 11 9 8 3 2').split(/\s+/).map(Number);
    var id = 'k' + (++uid);
    var a = 500 - S, b = 500 + S;

    var lines =
      '<path class="k-l k-sq" d="M' + f(a) + ' ' + f(a) + 'H' + f(b) + 'V' + f(b) + 'H' + f(a) + 'Z"/>' +
      '<path class="k-l k-dg" d="M' + f(a) + ' ' + f(a) + 'L' + f(b) + ' ' + f(b) + '"/>' +
      '<path class="k-l k-dg" d="M' + f(b) + ' ' + f(a) + 'L' + f(a) + ' ' + f(b) + '"/>' +
      '<path class="k-l k-dm" d="M500 ' + f(a) + 'L' + f(b) + ' 500L500 ' + f(b) + 'L' + f(a) + ' 500Z"/>';
    var centreLines =
      '<circle class="k-l k-ring" cx="500" cy="500" r="' + f(ring) + '" transform="rotate(-90 500 500)"/>' +
      '<path class="k-l k-axis" d="M' + f(500 - lineOut) + ' 500H' + f(500 - lineIn) + 'M' + f(500 + lineIn) + ' 500H' + f(500 + lineOut) + '"/>';

    var svg = '<svg viewBox="0 0 1000 1000" aria-hidden="true" focusable="false">';
    if (mode === 'window') {
      // lines turn from pale gold to ink colour across the feathered edge of the ink (inside the inner ring)
      var ro = rInk - feU * 0.1, stop = Math.max(0, (rInk - feU * 0.95) / ro);
      svg += '<defs>' +
        '<radialGradient id="' + id + 'gi" gradientUnits="userSpaceOnUse" cx="500" cy="500" r="' + f(ro) + '"><stop offset="' + stop.toFixed(4) + '" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>' +
        '<radialGradient id="' + id + 'go" gradientUnits="userSpaceOnUse" cx="500" cy="500" r="' + f(ro) + '"><stop offset="' + stop.toFixed(4) + '" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient>' +
        '<mask id="' + id + 'mi" maskUnits="userSpaceOnUse" x="-200" y="-200" width="1400" height="1400"><rect x="-200" y="-200" width="1400" height="1400" fill="url(#' + id + 'gi)"/></mask>' +
        '<mask id="' + id + 'mo" maskUnits="userSpaceOnUse" x="-200" y="-200" width="1400" height="1400"><rect x="-200" y="-200" width="1400" height="1400" fill="url(#' + id + 'go)"/></mask>' +
        '</defs>';
      svg += '<g class="k-lines k-line k-line--paper" mask="url(#' + id + 'mo)">' + lines + '</g>';
      svg += '<g class="k-lines k-line k-line--ink" mask="url(#' + id + 'mi)">' + lines + centreLines + '</g>';
    } else {
      svg += '<g class="k-lines k-line k-line--paper">' + lines + centreLines + '</g>';
    }
    // centre: the ringed tan planet
    var cdots = CENTRE_DOTS.map(function (d) { var k = rc / 50.99; return '<circle cx="' + f(500 + d[0] * k) + '" cy="' + f(500 + d[1] * k) + '" r="' + f(Math.max(d[2] * k, 1.1)) + '" fill="var(--star)"/>'; }).join('');
    svg += '<g class="k-centre" style="transform-origin:500px 500px">' +
      '<circle cx="500" cy="500" r="' + f(rc) + '" fill="var(--planet-tan)"/>' +
      '<path d="' + crescent(rc) + '" transform="translate(500 500) rotate(45)" fill="var(--planet-tan-shade)"/>' + cdots +
      '<circle cx="' + f(500 - lineIn) + '" cy="500" r="' + f(bead) + '" fill="var(--star)"/><circle cx="' + f(500 + lineIn) + '" cy="500" r="' + f(bead) + '" fill="var(--star)"/>' +
      '</g>';
    // the six planets: positioned by CSS transform (formation or house)
    var pos = [];
    PLANETS.forEach(function (p, i) {
      var ang = (-90 + 60 * i) * Math.PI / 180;
      var fx = 500 + Math.cos(ang) * rho, fy = 500 + Math.sin(ang) * rho;
      var hh = HOUSES[houses[i]] || HOUSES[1 + i];
      var hx = 500 + (hh[0] / 200 - 1) * S, hy = 500 + (hh[1] / 200 - 1) * S;
      pos.push({ fx: fx, fy: fy, hx: hx, hy: hy });
      svg += '<g class="k-planet" style="transform:translate(' + f(hx) + 'px,' + f(hy) + 'px)">' + planetMarkup(p, pr, mode === 'window', i) + '</g>';
    });
    svg += '</svg>';
    el.innerHTML = svg;

    var k = { el: el, mode: mode, pos: pos, svg: el.querySelector('svg'), played: false };
    el.__kundli = k;
    if (mode === 'paper' && !el.closest('[data-loop]')) { el.setAttribute('data-loop', ''); if (NS.loops) NS.loops.watch(el.parentNode || document); }
    var play = el.getAttribute('data-kundli-play') || (mode === 'window' ? 'load' : 'view');
    if (mqReduce.matches || play === 'none') { settle(k); return k; }
    if (play === 'load') sequence(k);
    else { prime(k); watch(k); }
    return k;
  }

  function q(k, sel) { return Array.prototype.slice.call(k.svg.querySelectorAll(sel)); }
  function settle(k) { k.el.classList.add('is-settled'); }

  /* The lines keep a 1 px stroke at any size (non-scaling), so Chrome lays their dashes out in screen pixels:
     each dash is the path's length times the chart's scale, so the draw takes the same time at every size. */
  function lenPx(k, p) { var sc = (k.el.offsetWidth || k.svg.getBoundingClientRect().width || 1000) / 1000; return Math.max(1, p.getTotalLength() * sc + 2); }
  function prime(k) {   // hidden starting state for a chart that draws when it comes into view
    q(k, '.k-l').forEach(function (p) { var L = lenPx(k, p); p.style.strokeDasharray = L + ' ' + (L * 1.5); p.style.strokeDashoffset = String(L + 2); });
    q(k, '.k-planet, .k-centre').forEach(function (g) { g.style.opacity = '0'; });
  }
  function clearInline(k) {
    q(k, '.k-l').forEach(function (p) { p.style.strokeDasharray = ''; p.style.strokeDashoffset = ''; });
    q(k, '.k-planet, .k-centre').forEach(function (g) { g.style.opacity = ''; });
  }

  var curK = null;
  function drawLine(p, delay, dur) {   // fill 'backwards': once drawn, the line is plain again (right after any resize)
    // the gap is longer than the line and the start sits 2 px past it, so no cap shows before the line draws
    var L = lenPx(curK, p), da = L + ' ' + (L * 1.5);
    return p.animate([{ strokeDasharray: da, strokeDashoffset: String(L + 2) }, { strokeDasharray: da, strokeDashoffset: '0' }],
      { duration: dur, delay: delay, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'backwards' });
  }

  function sequence(k) {
    k.el.classList.remove('is-settled');
    clearInline(k);
    curK = k;
    var ease = 'cubic-bezier(0.16, 1, 0.3, 1)', glide = 'cubic-bezier(0.65, 0, 0.35, 1)';
    if (k.mode === 'window') {
      q(k, '.k-sq').forEach(function (p) { drawLine(p, 700, 800); });
      q(k, '.k-dg').forEach(function (p, i) { drawLine(p, 950 + (i % 2) * 60, 800); });
      q(k, '.k-dm').forEach(function (p) { drawLine(p, 1200, 700); });
      q(k, '.k-ring').forEach(function (p) { drawLine(p, 250, 700); });
      q(k, '.k-axis').forEach(function (p) { drawLine(p, 450, 600); });
      q(k, '.k-centre').forEach(function (g) {
        g.animate([{ opacity: 0, transform: 'scale(0.9)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 600, delay: 150, easing: ease, fill: 'both' });
      });
      q(k, '.k-planet').forEach(function (g, i) {
        var p = k.pos[i];
        var from = 'translate(' + f(p.fx) + 'px,' + f(p.fy) + 'px)', to = 'translate(' + f(p.hx) + 'px,' + f(p.hy) + 'px)';
        g.animate([{ opacity: 0, transform: from + ' scale(0.85)' }, { opacity: 1, transform: from + ' scale(1)' }], { duration: 520, delay: 200 + i * 30, easing: ease, fill: 'backwards' });
        g.animate([{ transform: from }, { transform: to }], { duration: 1200, delay: 950 + i * 40, easing: glide, fill: 'both' });
      });
      setTimeout(function () { settle(k); }, 2400);
    } else {
      q(k, '.k-sq').forEach(function (p) { drawLine(p, 0, 700); });
      q(k, '.k-dg').forEach(function (p, i) { drawLine(p, 250 + i * 60, 700); });
      q(k, '.k-dm').forEach(function (p) { drawLine(p, 500, 650); });
      q(k, '.k-ring, .k-axis').forEach(function (p) { drawLine(p, 700, 500); });
      q(k, '.k-centre').forEach(function (g) { g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 650, easing: ease, fill: 'both' }); });
      q(k, '.k-planet').forEach(function (g, i) {
        var p = k.pos[i], at = 'translate(' + f(p.hx) + 'px,' + f(p.hy) + 'px)';
        g.animate([{ opacity: 0, transform: at + ' scale(0.6)' }, { opacity: 1, transform: at + ' scale(1)' }], { duration: 500, delay: 900 + i * 70, easing: ease, fill: 'both' });
      });
      setTimeout(function () { settle(k); }, 1500);
    }
    k.played = true;
  }

  function watch(k) {
    if (!('IntersectionObserver' in window)) { clearInline(k); settle(k); return; }
    var io = new IntersectionObserver(function (es) {
      if (es[0].isIntersecting && es[0].intersectionRatio >= 0.35) { io.disconnect(); sequence(k); }
    }, { threshold: [0, 0.35, 0.6] });
    io.observe(k.el);
  }

  function replay(el) {
    var k = el && (el.__kundli || build(el)); if (!k || mqReduce.matches) return;
    k.svg.getAnimations ? k.svg.getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); }) : null;
    if (k.mode === 'paper') prime(k);
    sequence(k);
  }

  function initAll() {
    var els = document.querySelectorAll('[data-kundli]');
    for (var i = 0; i < els.length; i++) build(els[i]);
  }
  NS.kundli = { build: build, replay: replay };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll); else initAll();
})();
/* end of kundli.js */
