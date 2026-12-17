/* Genuine Astrologer — finish kit script (session 3). Owner: the finish-kit helper. Guide: notes/finish-kit.md.
   [data-fk-draw] dividers draw in once when a third is in view (drawn as-is without scripts or under reduced motion).
   [data-fk-motif] motifs are drawn here in a page-specific variant (section 3), arrive after their section's
   'scene:done' (or soon after first view) and loop only on screen on a visible tab (.is-live); a still frame under
   reduced motion. Classic script, no globals. The star-line (v.) replaced the breeze on the Readings page and the
   Marriage matching and Children and family pages (17 Dec 2026). */
(function () {
  'use strict';
  var root = document.documentElement;
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  var hasIO = 'IntersectionObserver' in window;
  var uid = 0;
  function r2(n) { return Math.round(n * 100) / 100; }
  function svg(vb, cls, body) { return '<svg class="fk-m ' + cls + '" viewBox="' + vb + '" focusable="false" aria-hidden="true">' + body + '</svg>'; }

  /* 1. Dividers. A rule marked .fk-acc--crescent|petal|planet|star gets that centre (inner pages; the notes' markup has it) */
  var RING = '<circle class="fk-o-ring" r="9.4"/><circle class="fk-o-ring2" r="7.9"/>';
  var PETAL = 'M8 0c.6 3.7 1.6 5.6 3 6.4C12.2 7.1 14 7.6 16 8c-2 .4-3.8.9-5 1.6-1.4.8-2.4 2.7-3 6.4-.6-3.7-1.6-5.6-3-6.4C3.8 8.9 2 8.4 0 8c2-.4 3.8-.9 5-1.6C6.4 5.6 7.4 3.7 8 0z';
  var ACC = {
    star: RING + '<path class="fk-o-lit" d="M0 0L-.84-2.03L0-6ZM0 0L.84-2.03L3.25-3.25ZM0 0L2.03-.84L6 0ZM0 0L2.03.84L3.25 3.25ZM0 0L.84 2.03L0 6ZM0 0L-.84 2.03L-3.25 3.25ZM0 0L-2.03.84L-6 0ZM0 0L-2.03-.84L-3.25-3.25Z"/>' +
      '<path class="fk-o-shade" d="M0 0L0-6L.84-2.03ZM0 0L3.25-3.25L2.03-.84ZM0 0L6 0L2.03.84ZM0 0L3.25 3.25L.84 2.03ZM0 0L0 6L-.84 2.03ZM0 0L-3.25 3.25L-2.03.84ZM0 0L-6 0L-2.03-.84ZM0 0L-3.25-3.25L-.84-2.03Z"/><circle class="fk-o-sun" r="1.05"/>',
    crescent: RING + '<path class="fk-o-cres" transform="scale(1.1)" d="M-1.73-4.69A5 5 0 1 0 4.69 1.73A4.6 4.6 0 0 1-1.73-4.69Z"/><circle class="fk-o-sun" cx="3.2" cy="-3.2" r="1"/>',
    petal: '<circle class="fk-o-ring fk-o-medal" r="9.4"/><circle class="fk-o-ring2" r="7.9"/><path class="fk-o-sun" transform="translate(-5.6 -5.6) scale(.7)" d="' + PETAL + '"/>',
    planet: '<circle class="fk-o-ring fk-o-medal" r="9.4"/><circle class="fk-o-ring2" r="7.9"/><circle class="fk-o-pl" r="5"/>' +
      '<path class="fk-o-pl-shade" d="M3.54-3.54A5 5 0 0 1-3.54 3.54A6 6 0 0 0 3.54-3.54Z"/><ellipse class="fk-o-pl-hi" cx="-1.8" cy="-2" rx="1.5" ry="1" transform="rotate(-35 -1.8 -2)"/>'
  };
  Array.prototype.forEach.call(document.querySelectorAll('.fk-seam--rule[class*="fk-acc--"]'), function (r) {
    var m = r.className.match(/fk-acc--(\w+)/), core = r.querySelector('.fk-o-core');
    if (m && ACC[m[1]] && core && core.getAttribute('data-acc') !== m[1]) { core.innerHTML = ACC[m[1]]; core.setAttribute('data-acc', m[1]); }
  });
  var draws = Array.prototype.slice.call(document.querySelectorAll('[data-fk-draw]'));
  if (draws.length && hasIO && !mq.matches) {
    root.classList.add('fk-draw-js');
    var dio = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-drawn'); dio.unobserve(e.target); } });
    }, { threshold: 0.33, rootMargin: '0px 0px -8% 0px' });
    draws.forEach(function (d) { dio.observe(d); });
  }

  /* 2. Motif drawings. Each kind keeps one box (so a page's placement fits every variant); the variant is chosen per
     page (section 3) or by data-fk-variant. */
  function r1(n) { return Math.round(n * 10) / 10; }
  function sparkle(r) {     // a slim four-point star at the origin
    var t = r2(r * 0.2); r = r2(r);
    return 'M0 ' + -r + 'L' + t + ' ' + -t + 'L' + r + ' 0L' + t + ' ' + t + 'L0 ' + r + 'L' + -t + ' ' + t + 'L' + -r + ' 0L' + -t + ' ' + -t + 'Z';
  }
  function dots(list, cls) { return list.map(function (d) { return '<circle class="' + cls + '" cx="' + d[0] + '" cy="' + d[1] + '" r="' + (d[2] || 0.9) + '"/>'; }).join(''); }
  function seeded(s) { var h = 7; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 2147483647; return function () { h = (h * 16807) % 2147483647; return h / 2147483647; }; }
  // lit part of a moon, phase f (0 new, 0.5 full), as in js/home-frame.js
  function moonLit(f, r) {
    var k = Math.cos(2 * Math.PI * f), waxing = f < 0.5, rx = r2(Math.abs(k) * r);
    var limb = waxing ? 1 : 0, term = (k > 0) === waxing ? 0 : 1;
    return 'M0 ' + -r + 'A' + r + ' ' + r + ' 0 0 ' + limb + ' 0 ' + r + 'A' + rx + ' ' + r + ' 0 0 ' + term + ' 0 ' + -r + 'Z';
  }
  // a glossy sphere of the logo's family
  function sphere(id, tone) {
    return '<radialGradient id="' + id + '" cx="0.36" cy="0.32" r="0.78"><stop offset="0" stop-color="' + tone[0] + '"/><stop offset="0.48" stop-color="' + tone[1] + '"/><stop offset="1" stop-color="' + tone[2] + '"/></radialGradient>';
  }
  var TONES = {
    ink: ['#6A615A', '#1E1A17', '#0B0908'], charcoal: ['#8F847D', '#594E49', '#2E2724'], sand: ['#FFF8EC', '#EAD2B2', '#BCA27C'],
    tan: ['#E4CFB0', '#BA9C76', '#7C6344'], saffron: ['#F8D1A6', '#E2965B', '#B5703C']
  };

  // i. Constellations, drawn from real positions (RA°, Dec°, magnitude; east to the left), fitted into 248 × 118
  var SKY = {
    saptarishi: { box: [[14, 62, 1.9], [62, 34, 2.2], [104, 30, 1.8], [144, 42, 3.3], [152, 86, 2.4], [222, 94, 2.4], [232, 46, 1.8], [70, 25, 4.0]], l: [[0, 1, 2, 3, 6, 5, 4, 3]] },
    krittika: { s: [[56.87, 24.11, 2.9], [57.29, 24.05, 3.6], [57.3, 24.14, 5.1], [56.22, 24.11, 3.7], [56.46, 24.37, 3.9], [56.58, 23.95, 4.2], [56.3, 24.47, 4.3], [56.2, 24.29, 5.4], [56.48, 24.56, 5.8]], l: [[1, 0, 5, 3, 7, 6, 4, 0]], dim: 4.6, fit: 0.72 },
    mrigashira: { s: [[88.79, 7.41, 0.5], [81.28, 6.35, 1.6], [83.78, 9.93, 3.4], [85.19, -1.94, 1.8], [84.05, -1.2, 1.7], [83.0, -0.3, 2.2], [83.71, 9.49, 4.4], [84.23, 9.29, 4.1]], l: [[0, 2, 1], [0, 3, 4, 5, 1]] },
    vrishchika: { s: [[241.36, -19.81, 2.6], [240.08, -22.62, 2.3], [239.71, -26.11, 2.9], [245.3, -25.59, 2.9], [247.35, -26.43, 1.0], [248.97, -28.22, 2.8], [252.54, -34.29, 2.3], [253.08, -38.05, 3.0], [253.65, -42.36, 3.6], [258.04, -43.24, 3.3], [264.33, -43.0, 1.9], [265.62, -39.03, 2.4], [263.4, -37.1, 1.6], [262.69, -37.3, 2.7]], l: [[0, 1, 2], [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]] },
    simha: { s: [[152.09, 11.97, 1.4], [151.83, 16.76, 3.5], [155.0, 19.84, 2.0], [154.17, 23.42, 3.4], [148.19, 26.01, 3.9], [146.46, 23.77, 3.0], [168.53, 20.52, 2.6], [168.56, 15.43, 3.3], [177.26, 14.57, 2.1]], l: [[5, 4, 3, 2, 1, 0], [2, 6, 8, 7, 0], [6, 7]] },
    hasta: { s: [[183.95, -17.54, 2.6], [187.47, -16.52, 2.9], [188.6, -23.4, 2.7], [182.53, -22.62, 3.0], [182.1, -24.73, 4.0]], l: [[0, 1, 2, 3, 0], [3, 4]] },
    rohini: { s: [[68.98, 16.51, 0.9], [67.17, 15.87, 3.4], [64.95, 15.63, 3.65], [65.73, 17.54, 3.75], [67.15, 19.18, 3.5], [84.41, 21.14, 3.0], [81.57, 28.61, 1.65]], l: [[0, 1, 2, 3, 4, 6], [0, 5]], dim: 3.8 },
    punarvasu: { s: [[113.65, 31.89, 1.6], [116.33, 28.03, 1.1], [100.98, 25.13, 3.0], [95.74, 22.51, 2.9], [99.43, 16.4, 1.9], [110.03, 21.98, 3.5], [107.78, 30.25, 4.4]], l: [[0, 6, 2, 3], [1, 5, 4], [0, 1]], dim: 3.6 },
    shravana: { s: [[297.7, 8.87, 0.8], [296.56, 10.61, 2.7], [298.83, 6.41, 3.7], [291.37, 3.11, 3.4], [286.35, 13.86, 3.0], [302.83, -0.82, 3.2], [286.56, -4.88, 3.4]], l: [[4, 1, 0, 2, 5], [0, 3, 6]], dim: 3.5 }
  };
  function sky(v) {
    var c = SKY[v] || SKY.saptarishi, W = 248, H = 118, P, gid = 'fk-sg-' + (++uid);
    if (c.box) P = c.box;
    else {
      var dec0 = c.s.reduce(function (a, s) { return a + s[1]; }, 0) / c.s.length, k = Math.cos(dec0 * Math.PI / 180);
      var raw = c.s.map(function (s) { return [-s[0] * k, -s[1], s[2]]; });
      var xs = raw.map(function (p) { return p[0]; }), ys = raw.map(function (p) { return p[1]; });
      var x0 = Math.min.apply(0, xs), y0 = Math.min.apply(0, ys), bw = Math.max.apply(0, xs) - x0 || 1, bh = Math.max.apply(0, ys) - y0 || 1;
      var sc = Math.min((W - 40) / bw, (H - 26) / bh) * (c.fit || 1), ox = (W - bw * sc) / 2, oy = (H - bh * sc) / 2;
      P = raw.map(function (p) { return [r1(ox + (p[0] - x0) * sc), r1(oy + (p[1] - y0) * sc), p[2]]; });
    }
    var lines = c.l.map(function (ch) { return 'M' + ch.map(function (i) { return P[i][0] + ' ' + P[i][1]; }).join('L'); }).join('');
    var rank = P.map(function (p, i) { return i; }).sort(function (a, b) { return P[a][2] - P[b][2]; }).slice(0, 7);
    var stars = P.map(function (p, i) {
      var t = rank.indexOf(i), at = '<g transform="translate(' + p[0] + ' ' + p[1] + ')">';
      if (p[2] > (c.dim || 3.3)) return '<circle class="fk-sr__dim" cx="' + p[0] + '" cy="' + p[1] + '" r="' + r2(Math.max(0.9, 2.3 - (p[2] - 3.3) * 0.5)) + '"/>';
      var r = Math.max(2.8, 8.6 - p[2] * 1.55);
      return (t > -1 ? '<g class="fk-sr__halo" style="--i:' + ((t * 3) % 7) + '">' + at + '<circle r="' + r1(r * 2.4) + '" fill="url(#' + gid + ')"/></g></g>' : '') +
        '<g class="fk-sr__star' + (t > -1 ? ' fk-sr__tw" style="--i:' + ((t * 3) % 7) + '"' : '"') + '>' + at + '<path d="' + sparkle(r) + '"/><circle r="' + r2(r * 0.26) + '"/></g></g>';
    }).join('');
    var rnd = seeded(v), dust = [];
    for (var n = 0; dust.length < 8 && n < 60; n++) {
      var d = [r1(8 + rnd() * (W - 16)), r1(6 + rnd() * (H - 12)), r2(0.6 + rnd() * 0.4)];
      if (P.every(function (p) { return Math.abs(p[0] - d[0]) + Math.abs(p[1] - d[1]) > 16; })) dust.push(d);
    }
    return svg('0 0 248 118', 'fk-sr-svg', '<defs>' + '<radialGradient id="' + gid + '"><stop offset="0" stop-color="#FFF1D6" stop-opacity="0.95"/><stop offset="0.45" stop-color="#E6D2A4" stop-opacity="0.5"/><stop offset="1" stop-color="#E6D2A4" stop-opacity="0"/></radialGradient>' + '</defs><g class="fk-sr"><path class="fk-sr__line" d="' + lines + '"/>' + stars + dots(dust, 'fk-sr__dust') + '</g>');
  }

  // ii. Moon phases in 300 × 104: [x, y, phase] per moon, a dotted guide, a radius
  function moons(v) {
    var M, R = 9, guide = '', i;
    if (v === 'row') { M = [[62, 52, 0.18], [106, 52, 0.3], [150, 52, 0.5], [194, 52, 0.7], [238, 52, 0.82]]; guide = 'M36 52H264'; }
    else if (v === 'halfarc') { R = 8.5; M = [180, 135, 90, 45, 0].map(function (a, k) { a *= Math.PI / 180; return [r1(150 + 68 * Math.cos(a)), r1(90 - 68 * Math.sin(a)), [0.15, 0.3, 0.5, 0.7, 0.85][k]]; }); guide = 'M82 90A68 68 0 0 1 218 90'; }
    else if (v === 'ring') { R = 6.5; M = []; for (i = 0; i < 8; i++) { var a = (-90 + i * 45) * Math.PI / 180; M.push([r1(150 + 36 * Math.cos(a)), r1(52 + 36 * Math.sin(a)), (0.5 + i / 8) % 1]); } guide = 'M150 16A36 36 0 1 1 149.9 16'; }
    else if (v === 'column') { R = 8; M = [[141, 16, 0.15], [159, 40, 0.3], [141, 64, 0.42], [159, 88, 0.5]]; guide = 'M141 16L159 40L141 64L159 88'; }
    else if (v === 'cascade') { R = 8.5; M = [0, 1, 2, 3, 4].map(function (k) { return [48 + 51 * k, r1(24 + 58 * Math.pow(k / 4, 1.3)), [0.12, 0.25, 0.37, 0.45, 0.5][k]]; }); guide = 'M' + M.map(function (m) { return m[0] + ' ' + m[1]; }).join('L'); }
    else if (v === 'scatter') { M = [[96, 50, 0.2, 13], [176, 34, 0.5, 9], [228, 68, 0.75, 6.5]]; guide = 'M96 50Q150 14 228 68'; }
    else { M = [0.13, 0.25, 0.37, 0.5, 0.63, 0.75, 0.87].map(function (f, k) { var a = (k - 3) * 10 * Math.PI / 180; return [r2(150 + 255 * Math.sin(a)), r2(300 - 255 * Math.cos(a)), f]; }); var a0 = -33 * Math.PI / 180; guide = 'M' + r2(150 + 255 * Math.sin(a0)) + ' ' + r2(300 - 255 * Math.cos(a0)) + 'A255 255 0 0 1 ' + r2(150 - 255 * Math.sin(a0)) + ' ' + r2(300 - 255 * Math.cos(a0)); }
    var id = 'fk-mg-' + (++uid), full = 0;
    M.forEach(function (m, k) { if (Math.abs(m[2] - 0.5) < Math.abs(M[full][2] - 0.5)) full = k; });
    var out = M.map(function (m, k) {
      return '<g transform="translate(' + m[0] + ' ' + m[1] + ')"><circle class="fk-mo__glow' + (k === full ? ' fk-mo__glow--still' : '') + '" style="--i:' + k + '" r="' + r1((m[3] || R) * 2.4) + '" fill="url(#' + id + ')"/>' +
        '<circle class="fk-mo__dark" r="' + (m[3] || R) + '"/><path class="fk-mo__lit" d="' + moonLit(m[2], m[3] || R) + '"/><circle class="fk-mo__rim" r="' + (m[3] || R) + '"/></g>';
    }).join('');
    var rnd = seeded(v + 'm'), dust = [];
    for (i = 0; dust.length < 5 && i < 40; i++) { var d = [r1(14 + rnd() * 272), r1(8 + rnd() * 88), 0.8]; if (M.every(function (m) { return Math.abs(m[0] - d[0]) + Math.abs(m[1] - d[1]) > 24; })) dust.push(d); }
    return svg('0 0 300 104', 'fk-mo-svg', '<defs><radialGradient id="' + id + '"><stop offset="0" stop-color="#FFF1D6" stop-opacity="0.95"/>' +
      '<stop offset="0.45" stop-color="#E6D2A4" stop-opacity="0.5"/><stop offset="1" stop-color="#E6D2A4" stop-opacity="0"/></radialGradient></defs>' +
      '<g class="fk-mo" style="--n:' + M.length + '"><path class="fk-mo__arc" d="' + guide + '"/>' + out + dots(dust, 'fk-mo__dust') + '</g>' +
      (v === 'ring' ? '<circle class="fk-or__core" cx="150" cy="52" r="1.6"/>' : ''));
  }

  // iii. Orbits in 344 × 168 on a tilted plane; planets kept upright by counter-rotation
  var ORB = {
    three: { tilt: -9, k: 0.36, rings: [[158], [112, 1], [70]], p: [[158, 7.2, 'ink', 64, 0.42], [112, 5.2, 'saffron', 42, 0.6]] },
    one: { tilt: -14, k: 0.34, rings: [[150]], p: [[150, 7.4, 'saffron', 52, 0.3]] },
    two: { tilt: -6, k: 0.4, rings: [[154], [98, 1]], p: [[154, 6.8, 'sand', 58, 0.15], [98, 5, 'charcoal', 40, 0.7]] },
    long: { tilt: -3, k: 0.1, rings: [[158]], p: [[158, 6, 'tan', 50, 0.62], [158, 4.4, 'saffron', 32, 0.1]] }
  };
  function orbits(v) {
    var c = ORB[v] || ORB.three, n = ++uid, back = r2(1 / c.k), gid = 'fk-og-' + n;
    var defs = '<radialGradient id="' + gid + '"><stop offset="0" stop-color="#FFF1D6" stop-opacity="0.95"/><stop offset="0.45" stop-color="#E6D2A4" stop-opacity="0.5"/><stop offset="1" stop-color="#E6D2A4" stop-opacity="0"/></radialGradient>' + c.p.map(function (p, i) { return sphere('fk-pl-' + n + '-' + i, TONES[p[2]]); }).join('');
    var planets = c.p.map(function (p, i) {
      var st = 'style="--d:' + p[3] + 's;--p:' + p[4] + '"', s = p[1];
      return '<g class="fk-or__arm" ' + st + '><g transform="translate(' + p[0] + ' 0)"><g class="fk-or__counter" ' + st + '><g transform="scale(1 ' + back + ') rotate(' + -c.tilt + ')">' +
        '<circle class="fk-or__glow" r="' + r1(s * 2.8) + '" fill="url(#' + gid + ')"/><circle r="' + s + '" fill="url(#fk-pl-' + n + '-' + i + ')"/><ellipse cx="' + r2(-s * 0.34) + '" cy="' + r2(-s * 0.4) + '" rx="' + r2(s * 0.26) + '" ry="' + r2(s * 0.17) +
        '" fill="#FFFFFF" opacity="0.55" transform="rotate(-30 ' + r2(-s * 0.34) + ' ' + r2(-s * 0.4) + ')"/></g></g></g></g>';
    }).join('');
    var rings = c.rings.map(function (r) { return '<circle class="fk-or__ring' + (r[1] ? ' fk-or__ring--dash' : '') + '" r="' + r[0] + '"/>'; }).join('');
    return svg('-172 -84 344 168', 'fk-or-svg', '<defs>' + defs + '</defs><g transform="rotate(' + c.tilt + ') scale(1 ' + c.k + ')">' + rings + planets + '</g><circle class="fk-or__core" r="2.1"/>');
  }

  // iv. Breeze in 320 × 88: calligraphic ribbons (fine, tapering, in the manner of miniature cloud scrolls), each
  // drawn in by a mask along its centre line. A path: start x, y, then cubic segments (6 numbers each); w = widest.
  var LOBES = [2.1, 72, 58, 64, 50, 70, 40, 82, 40, 84, 28, 100, 24, 110, 32, 116, 20, 138, 18, 144, 32, 154, 26, 170, 32, 166, 44, 176, 46, 180, 54, 172, 58];
  // the cloud's inner echo line (as miniature painters layer a cloud), and a copy moved along x
  var ECHO = [1.1].concat(LOBES.slice(1).map(function (n, i) { return i % 2 ? r1(46 + (n - 46) * 0.66) : r1(122 + (n - 122) * 0.74); }));
  function shift(a, dx) { return a.map(function (n, i) { return i && i % 2 ? n + dx : n; }); }
  var WIND = {
    cloud: [shift(LOBES, 104), shift(ECHO, 104),
      [3.2, 278, 62, 232, 67, 182, 58, 132, 60, 92, 62, 54, 67, 36, 58, 24, 52, 28, 40, 40, 42, 48, 44, 46, 54, 39, 53], [1.4, 150, 72, 180, 75, 214, 71, 246, 74]],
    scroll: [[3.4, 10, 60, 60, 52, 104, 66, 154, 58, 196, 51, 226, 40, 252, 32, 272, 26, 288, 18, 284, 11, 281, 5, 268, 6, 268, 14, 268, 20, 276, 21, 278, 16],
      [1.5, 44, 72, 92, 66, 140, 76, 190, 68], [1.9, 214, 64, 236, 60, 258, 66, 284, 60]],
    wisps: [[3, 30, 30, 90, 24, 150, 36, 214, 28, 232, 26, 244, 20, 240, 15, 237, 11, 230, 14, 233, 18],
      [3, 70, 50, 130, 44, 196, 56, 262, 47, 278, 45, 290, 38, 284, 33, 280, 30, 274, 33, 277, 37], [1.4, 20, 68, 70, 64, 120, 72, 172, 66]],
    curl: [[3.6, 12, 66, 70, 70, 128, 58, 178, 50, 218, 44, 250, 40, 266, 28, 280, 17, 272, 6, 258, 9, 246, 12, 246, 28, 260, 27, 268, 26, 270, 18, 265, 16],
      [1.5, 60, 77, 110, 75, 160, 70, 204, 62]],
    swirl: [[3, 24, 52, 70, 58, 110, 50, 140, 40, 156, 34, 160, 22, 150, 20, 141, 18, 138, 30, 147, 31],
      [3, 296, 40, 250, 34, 210, 42, 180, 52, 164, 58, 160, 70, 170, 72, 179, 74, 182, 62, 173, 61], [1.3, 60, 74, 120, 78, 200, 70, 270, 74]],
    drift: [LOBES, ECHO, [3, 60, 63, 110, 67, 160, 61, 210, 60, 250, 60, 280, 54, 304, 50]]
  };
  function ribbon(a) {
    var w = a[0], x = a[1], y = a[2], pts = [], line = 'M' + x + ' ' + y + 'C' + a.slice(3).join(' ');
    for (var i = 3; i < a.length; i += 6) {
      var b0 = a[i], b1 = a[i + 1], c0 = a[i + 2], c1 = a[i + 3], d0 = a[i + 4], d1 = a[i + 5];
      for (var j = i === 3 ? 0 : 1; j <= 12; j++) {
        var t = j / 12, u = 1 - t;
        pts.push([u * u * u * x + 3 * u * u * t * b0 + 3 * u * t * t * c0 + t * t * t * d0, u * u * u * y + 3 * u * u * t * b1 + 3 * u * t * t * c1 + t * t * t * d1,
          3 * u * u * (b0 - x) + 6 * u * t * (c0 - b0) + 3 * t * t * (d0 - c0), 3 * u * u * (b1 - y) + 6 * u * t * (c1 - b1) + 3 * t * t * (d1 - c1)]);
      }
      x = d0; y = d1;
    }
    var L = [], R = [];
    pts.forEach(function (p, k) {
      var t = k / (pts.length - 1), h = w / 2 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 1.3) + 0.12, len = Math.sqrt(p[2] * p[2] + p[3] * p[3]) || 1;
      L.push(r1(p[0] - p[3] / len * h) + ' ' + r1(p[1] + p[2] / len * h)); R.unshift(r1(p[0] + p[3] / len * h) + ' ' + r1(p[1] - p[2] / len * h));
    });
    return { line: line, shape: 'M' + L.join('L') + 'L' + R.join('L') + 'Z' };
  }
  function breeze(v) {
    var n = ++uid, body = '', defs = '';
    (WIND[v] || WIND.cloud).forEach(function (a, i) {
      var r = ribbon(a), id = 'fk-bm-' + n + '-' + i;
      defs += '<mask id="' + id + '" maskUnits="userSpaceOnUse" x="-10" y="-10" width="340" height="108"><path class="fk-br__m" pathLength="1" style="--i:' + i + '" d="' + r.line + '"/></mask>';
      body += '<path class="fk-br__r' + (a[0] < 2 ? ' fk-br__r--fine' : '') + '" mask="url(#' + id + ')" d="' + r.shape + '"/>';
    });
    return svg('0 0 320 88', 'fk-br-svg', '<defs>' + defs + '</defs><g class="fk-br">' + body + '</g>');
  }
  // v. Star-line in 248 × 118 (the constellation's box, stroke, colour and opacity): a fine orbit drawn as the dotted
  // thread, its stars set along it, and the page's own planet at its end (data-fk-planet: the reading's planet tone).
  // Arrival (.is-on): the stars appear one by one along the path (90 ms apart), then the thread draws through them,
  // then the planet settles; at rest (.is-live) the stars twinkle in turn and the thread creeps, as the constellation's.
  var ARCS = {     // one cubic per variant: start, two controls, end
    arc: [18, 98, 66, 22, 168, 8, 230, 44],
    rise: [16, 70, 84, 112, 156, 100, 232, 22],
    swoop: [18, 30, 84, 116, 170, 112, 232, 58]
  };
  function starline(v, tone) {
    var a = ARCS[v] || ARCS.arc, n = ++uid, gid = 'fk-sg-' + n, pid = 'fk-sl-p-' + n, mid = 'fk-sl-m-' + n;
    function at(t) {
      var u = 1 - t;
      return [r1(u * u * u * a[0] + 3 * u * u * t * a[2] + 3 * u * t * t * a[4] + t * t * t * a[6]),
        r1(u * u * u * a[1] + 3 * u * u * t * a[3] + 3 * u * t * t * a[5] + t * t * t * a[7])];
    }
    var line = 'M' + a[0] + ' ' + a[1] + 'C' + a.slice(2).join(' ');
    var T = [0, 0.16, 0.31, 0.47, 0.62, 0.77], R = [4.6, 3.2, 5.6, 3.6, 4.2, 3.0];
    var stars = T.map(function (t, i) {
      var p = at(t);
      return '<g class="fk-sl__in" style="--i:' + i + '"><g transform="translate(' + p[0] + ' ' + p[1] + ')">' +
        (i % 2 === 0 ? '<circle class="fk-sr__halo" style="--i:' + ((i * 3) % 7) + '" r="' + r1(R[i] * 2.4) + '" fill="url(#' + gid + ')"/>' : '') +
        '<g class="fk-sr__star fk-sr__tw" style="--i:' + ((i * 3) % 7) + '"><path d="' + sparkle(R[i]) + '"/><circle r="' + r2(R[i] * 0.26) + '"/></g></g></g>';
    }).join('');
    var end = at(1), s = 6.2, t0 = TONES[tone] || TONES.tan;
    var planet = '<g class="fk-sl__pl" style="--i:' + T.length + '"><g transform="translate(' + end[0] + ' ' + end[1] + ')">' +
      '<circle class="fk-sl__glow" r="' + r1(s * 2.6) + '" fill="url(#' + gid + ')"/><circle r="' + s + '" fill="url(#' + pid + ')"/>' +
      '<ellipse cx="' + r2(-s * 0.34) + '" cy="' + r2(-s * 0.4) + '" rx="' + r2(s * 0.26) + '" ry="' + r2(s * 0.17) + '" fill="#FFFFFF" opacity="0.55" transform="rotate(-30 ' + r2(-s * 0.34) + ' ' + r2(-s * 0.4) + ')"/></g></g>';
    var rnd = seeded(v + 'sl'), dust = [];
    for (var k = 0; dust.length < 6 && k < 60; k++) {
      var d = [r1(8 + rnd() * 232), r1(6 + rnd() * 106), r2(0.6 + rnd() * 0.4)], near = false;
      for (var j = 0; j <= 20; j++) { var q = at(j / 20); if (Math.abs(q[0] - d[0]) + Math.abs(q[1] - d[1]) < 18) near = true; }
      if (!near) dust.push(d);
    }
    return svg('0 0 248 118', 'fk-sl-svg', '<defs><radialGradient id="' + gid + '"><stop offset="0" stop-color="#FFF1D6" stop-opacity="0.95"/><stop offset="0.45" stop-color="#E6D2A4" stop-opacity="0.5"/><stop offset="1" stop-color="#E6D2A4" stop-opacity="0"/></radialGradient>' +
      sphere(pid, t0) + '<mask id="' + mid + '" maskUnits="userSpaceOnUse" x="-10" y="-10" width="268" height="138"><path class="fk-sl__m" pathLength="1" style="--i:' + T.length + '" d="' + line + '"/></mask></defs>' +
      '<g class="fk-sr fk-sl"><path class="fk-sr__line" mask="url(#' + mid + ')" d="' + line + '"/>' + stars + planet + dots(dust, 'fk-sr__dust fk-sl__dust') + '</g>');
  }
  var KINDS = {
    starline: { draw: starline, v: ['arc', 'rise', 'swoop'] },
    saptarishi: { draw: sky, v: ['saptarishi', 'krittika', 'mrigashira', 'vrishchika', 'simha', 'hasta', 'rohini', 'punarvasu', 'shravana'] },
    moons: { draw: moons, v: ['arc', 'row', 'halfarc', 'ring', 'column', 'cascade', 'scatter'] },
    orbits: { draw: orbits, v: ['three', 'one', 'two', 'long'] },
    breeze: { draw: breeze, v: ['cloud', 'scroll', 'wisps', 'curl', 'drift', 'swirl'] }
  };

  /* 3. Which variant: a fixed plan per page address (no exact variant on more than two pages, never twice on one page),
     data-fk-variant to override, and for any other address a choice seeded by the address. */
  var PLAN = {     // per page: each kind's variants in the order the motifs appear (checked 20 Nov 2026)
    '/': { orbits: ['long'], saptarishi: ['saptarishi'], breeze: ['swirl', 'cloud'], moons: ['arc'] },
    '/about': { moons: ['row'], orbits: ['three'], saptarishi: ['saptarishi'] },
    '/questions': { orbits: ['one'], saptarishi: ['krittika'], moons: ['ring'] },
    '/readings': { starline: ['swoop'], saptarishi: ['simha'] },
    '/privacy': { saptarishi: ['hasta'] },
    '/terms': { breeze: ['scroll'] },
    '/booking-policy': { moons: ['column'] },
    '/contact': { moons: ['halfarc'], orbits: ['two'], saptarishi: ['shravana'] },
    '/my-booking': { starline: ['rise'] },
    '/readings/birth-chart': { saptarishi: ['rohini', 'mrigashira'], breeze: ['drift'], moons: ['row'] },
    '/readings/career-and-money': { moons: ['cascade', 'scatter'], breeze: ['scroll'], saptarishi: ['vrishchika'] },
    '/readings/children-and-family': { starline: ['rise', 'arc'], moons: ['ring'], saptarishi: ['punarvasu'] },
    '/readings/marriage-matching': { starline: ['arc', 'swoop'], saptarishi: ['rohini'], moons: ['column'] },
    '/readings/muhurat': { saptarishi: ['krittika', 'hasta'], moons: ['arc'], breeze: ['drift'] },
    '/readings/one-question': { moons: ['halfarc', 'scatter'], saptarishi: ['simha'], breeze: ['cloud'] }
  };
  var path = location.pathname.replace(/index\.html$/, '').replace(/\/+$/, '') || '/';
  var plan = PLAN[path] || {}, seen = {}, count = {}, used = {}, rndPage = seeded(path);
  Object.keys(PLAN).forEach(function (p) { Object.keys(PLAN[p]).forEach(function (k) { PLAN[p][k].forEach(function (v) { used[v] = (used[v] || 0) + 1; }); }); });
  var motifs = Array.prototype.slice.call(document.querySelectorAll('[data-fk-motif]')).filter(function (m) {
    var kind = m.getAttribute('data-fk-motif'), K = KINDS[kind];
    if (!K) return false;
    var k = count[kind] = (count[kind] || 0) + 1, v = m.getAttribute('data-fk-variant');
    if (K.v.indexOf(v) < 0) v = (plan[kind] || [])[k - 1];
    if (!v || seen[kind + v]) {      // unplanned: the variant least used across the site, not yet on this page
      var start = Math.floor(rndPage() * K.v.length), best = 99;
      for (var i = 0; i < K.v.length; i++) { var c = K.v[(start + i) % K.v.length]; if (!seen[kind + c] && (used[c] || 0) < best) { best = used[c] || 0; v = c; } }
    }
    seen[kind + v] = 1;
    if (!m.firstElementChild) m.innerHTML = K.draw(v, m.getAttribute('data-fk-planet'));
    m.classList.add('fk-motif--' + kind, 'fk-v--' + v);
    return true;
  });
  if (!motifs.length) return;

  /* 4. Air: each motif grows (laptop, up to --fk-grow-max, default 1.32×) as far as it stays 48 px (phones 40 px) from
     any words or fields and 16 px from pictures and cards in its section, and 12 px from the screen edge. If it cannot,
     it shrinks (to 0.75×); on a laptop it then keeps the largest size that crosses nothing, and if even that fails (or
     on a phone) it is hidden on that screen. Re-measured after fonts, the section's opening and resizes. */
  var WORDS = 'h1,h2,h3,h4,p,li,a,button,label,input,select,textarea,blockquote,figcaption';
  var PICS = 'img,picture,video,.letter,[class*="frame"],[class*="card"]';
  function rects(scope, sel, m) {
    return Array.prototype.filter.call(scope.querySelectorAll(sel), function (t) { return !m.contains(t) && !t.contains(m); })
      .map(function (t) { return t.getBoundingClientRect(); }).filter(function (r) { return r.width && r.height; });
  }
  function fitAir(m) {
    var svgEl = m.firstElementChild; if (!svgEl) return;
    m.classList.remove('fk-motif--crowded'); m.style.setProperty('--fk-s', '1');
    if (getComputedStyle(m).display === 'none' || !m.getClientRects().length) return;
    var phone = window.innerWidth < 600, cs = getComputedStyle(m);
    var max = phone ? 1 : (parseFloat(cs.getPropertyValue('--fk-grow-max')) || 1.32);
    var box = svgEl.getBoundingClientRect(), cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    var ink = Array.prototype.map.call(svgEl.querySelectorAll('circle:not(.fk-mo__glow),path:not(.fk-br__m):not(.fk-sl__m),ellipse'), function (e) { return e.getBoundingClientRect(); })
      .filter(function (r) { return r.width || r.height; });
    var scope = m.closest('section') || m.parentElement, words = rects(scope, WORDS, m), pics = rects(scope, PICS, m);
    function ok(s, cw, cp) {
      return ink.every(function (r) {
        var l = cx + (r.left - cx) * s, rt = cx + (r.right - cx) * s, t = cy + (r.top - cy) * s, b = cy + (r.bottom - cy) * s;
        function far(list, c) { return list.every(function (w) { var dx = Math.max(0, w.left - rt, l - w.right), dy = Math.max(0, w.top - b, t - w.bottom); return dx * dx + dy * dy >= c * c && (c > 0 || dx > 0 || dy > 0); }); }
        return l >= 12 && rt <= window.innerWidth - 12 && far(words, cw) && far(pics, cp);
      });
    }
    var s, steps = [];
    for (s = max; s >= 0.749; s = Math.round((s - 0.04) * 100) / 100) steps.push(s);
    if (steps.indexOf(1) < 0) steps.push(1);
    steps.sort(function (a, c) { return c - a; });
    for (var i = 0; i < steps.length; i++) if (ok(steps[i], phone ? 40 : 48, 16)) { m.style.setProperty('--fk-s', String(steps[i])); return; }
    if (!phone) for (i = 0; i < steps.length; i++) if (steps[i] <= 1 && ok(steps[i], 4, 0)) { m.style.setProperty('--fk-s', String(steps[i])); return; }
    m.classList.add('fk-motif--crowded');
  }
  function fitAll() { motifs.forEach(fitAir); }
  fitAll();
  var rt = 0;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(fitAll, 220); });
  window.addEventListener('load', fitAll);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll);
  document.addEventListener('scene:done', function (e) { motifs.forEach(function (m) { if (e.target.contains(m)) fitAir(m); }); });

  /* 5. Motif life */
  var items = [];
  function refresh(it) { it.el.classList.toggle('is-live', it.started && it.visible && document.visibilityState === 'visible' && !mq.matches); }
  function start(it) { if (it.started) return; it.started = true; it.el.classList.add('is-on'); refresh(it); }
  var mio = hasIO ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var it = e.target.__fk; if (!it) return;
      it.visible = e.isIntersecting;
      if (it.visible && !it.started && !it.waiting) {      // no scene, or already settled
        it.waiting = true;
        var settled = !it.sec || it.sec.classList.contains('sc-done');
        setTimeout(function () { start(it); }, settled ? 400 : 6000);
      }
      refresh(it);
    });
  }, { rootMargin: '48px 0px' }) : null;
  motifs.forEach(function (m) {
    var it = { el: m, sec: m.closest('[data-scene]'), started: false, visible: false, waiting: false };
    m.__fk = it;
    if (mq.matches) m.classList.add('is-on');
    if (it.sec) it.sec.addEventListener('scene:done', function () { setTimeout(function () { start(it); }, 250); }, { once: true });
    if (mio) mio.observe(m); else { it.visible = true; start(it); }
    items.push(it);
  });
  document.addEventListener('visibilitychange', function () { items.forEach(refresh); });
  function onReduce() { items.forEach(function (it) { if (mq.matches) it.el.classList.add('is-on'); refresh(it); }); }
  if (mq.addEventListener) mq.addEventListener('change', onReduce);
})();
