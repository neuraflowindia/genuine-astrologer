/* Neelambar — the night window engine.
   One WebGL canvas per page, moved to whichever night window is most on screen. Each window shows its
   still frame first (CSS, css/base.css §13); the live sky crossfades in once the page is idle.
   Caps: 24 fps on laptops, 15 fps on phones; stops off-screen and on a hidden tab; under
   prefers-reduced-motion it draws one settled frame and never loops. No WebGL: the still look stays.

   Markup:
     <div class="nw nw--circle" data-nw-gather="load" data-nw-stars="22" data-nw-sparkles="3"> … </div>
     <section class="nw nw--panel on-night" data-nw-gather data-nw-stars="16" data-nw-stars-area="0.52 0.08 0.97 0.62"> … </section>
   Options (data attributes, all optional):
     data-nw-gather      "" = ink gathers when 25 % in view; "load" = on page load; absent = already there
     data-nw-depth       0–1, share of deep night veins (circle 0.36, panel 0.80)
     data-nw-dawn        0–1, warm dawn at the lower rim or bottom edge (circle 0.55, panel 0.60)
     data-nw-glow        "x y" fractions, the luminous core (panel only; default "0.74 0.6")
     data-nw-feather     px, the soft ink edge of a circle, inside its inner rim (default 21 laptop, 16 phone)
     data-nw-stars       number of crisp stars; data-nw-sparkles number of four-petal sparkles
     data-nw-stars-area  "x0 y0 x1 y1" fractions (panel); circles keep stars inside 0.9 of the radius
     data-nw-stars-area-phone  the same, used on phones (where the text spans the whole band)
     data-nw-seed        integer, to vary star placement between windows
     data-nw-sky         a (default), b, c or d: which part of the clouds this window shows, so pages do not share one sky;
                         each has its own still frames (img/nw-still-panel-<sky>.webp and -phone-, css/base.css §13)
   v2.1 (fix round 1): circles carry a crisp double rim (the logo's two rings: an outer hairline, an inner ring
   and two four-petal stars between them, CSS --nw-rim-gap); the feathered ink stays inside the inner ring, and the
   rim draws itself once as the ink gathers.
   Owner: the lead builder. Classic script; load with <script defer>. */
(function () {
  'use strict';
  var NS = (window.Neelambar = window.Neelambar || {});
  var root = document.documentElement;
  root.classList.add('nw-js');

  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqPhone = window.matchMedia('(max-width: 899.98px), (pointer: coarse)');
  var T_START = 40;            // seconds; the still frames are rendered at this moment
  var SVGNS = 'http://www.w3.org/2000/svg';
  var STAR_PATH = 'M8 0c.6 3.7 1.6 5.6 3 6.4C12.2 7.1 14 7.6 16 8c-2 .4-3.8.9-5 1.6-1.4.8-2.4 2.7-3 6.4-.6-3.7-1.6-5.6-3-6.4C3.8 8.9 2 8.4 0 8c2-.4 3.8-.9 5-1.6C6.4 5.6 7.4 3.7 8 0z';

  var SKIES = { a: [0, 0], b: [37.4, 8.6], c: [14.8, 33.1], d: [61.7, 14.6] };   // where in the endless cloud field each window looks
  var hosts = [];
  var gl = null, canvas = null, prog = null, U = {}, glFailed = false, glReady = false;
  var active = null, raf = 0, lastFrame = 0, simTime = T_START, lastTick = 0;

  /* ---------- helpers ---------- */
  function rng(seed) { var s = (seed % 2147483647 + 2147483647) % 2147483647 || 7; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function parseColor(str) {
    str = (str || '').trim();
    var m = str.match(/^#([0-9a-f]{6})$/i);
    if (m) { var v = parseInt(m[1], 16); return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; }
    m = str.match(/rgba?\(([^)]+)\)/i);
    if (m) { var p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat); return [p[0] / 255, p[1] / 255, p[2] / 255]; }
    return [0.3, 0.38, 0.62];
  }
  function shapeOf(el) { return el.classList.contains('nw--panel') ? 'panel' : 'circle'; }

  /* ---------- host set-up: ink layer, stars, gather ---------- */
  function buildStars(h) {
    var el = h.el, n = parseInt(el.getAttribute('data-nw-stars') || '0', 10), sp = parseInt(el.getAttribute('data-nw-sparkles') || '0', 10);
    if (!n && !sp) return;
    var old = el.querySelector(':scope > .nw-stars'); if (old) old.remove();
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'nw-stars'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    var rand = rng(num(el.getAttribute('data-nw-seed'), 7) * 7919 + 13);
    var area = ((mqPhone.matches && el.getAttribute('data-nw-stars-area-phone')) || el.getAttribute('data-nw-stars-area') || '0.5 0.08 0.97 0.62').split(/\s+/).map(parseFloat);
    function place() {
      if (h.shape === 'circle') {
        var a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * 0.88 * h.r;
        return [0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d];
      }
      return [area[0] + rand() * (area[2] - area[0]), area[1] + rand() * (area[3] - area[1])];
    }
    for (var i = 0; i < n; i++) {
      var p = place(), c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', (p[0] * 100).toFixed(2) + '%'); c.setAttribute('cy', (p[1] * 100).toFixed(2) + '%');
      c.setAttribute('r', (0.75 + rand() * 0.6).toFixed(2));
      var o1 = 0.6 + rand() * 0.3;
      c.setAttribute('opacity', o1.toFixed(2));
      if (rand() < 0.6) {
        c.setAttribute('class', 'tw');
        c.style.setProperty('--tw', (6 + rand()).toFixed(2) + 's');
        c.style.setProperty('--tw-d', (-rand() * 7).toFixed(2) + 's');
        c.style.setProperty('--o1', o1.toFixed(2)); c.style.setProperty('--o2', (o1 * 0.4).toFixed(2));
      }
      svg.appendChild(c);
    }
    for (var j = 0; j < sp; j++) {
      var q = place(), g = document.createElementNS(SVGNS, 'svg');
      var s = 11 + rand() * 4;
      g.setAttribute('x', (q[0] * 100).toFixed(2) + '%'); g.setAttribute('y', (q[1] * 100).toFixed(2) + '%');
      g.setAttribute('width', s.toFixed(1)); g.setAttribute('height', s.toFixed(1)); g.setAttribute('overflow', 'visible');
      g.setAttribute('viewBox', '0 0 16 16');
      var path = document.createElementNS(SVGNS, 'path');
      path.setAttribute('d', STAR_PATH); path.setAttribute('class', 'sparkle tw');
      path.setAttribute('transform', 'translate(-8 -8)');
      path.style.setProperty('--tw', (6.6 + rand() * 0.8).toFixed(2) + 's');
      path.style.setProperty('--tw-d', (-rand() * 6).toFixed(2) + 's');
      path.style.setProperty('--o1', '0.9'); path.style.setProperty('--o2', '0.4');
      g.appendChild(path); svg.appendChild(g);
    }
    var ink = h.ink; ink.parentNode.insertBefore(svg, ink.nextSibling);
  }

  function readGeometry(h) {
    var cs = getComputedStyle(h.el);
    h.r = num(cs.getPropertyValue('--nw-r'), 0.385);
    h.gap = num(cs.getPropertyValue('--nw-rim-gap'), 0.0165);
    h.rInk = h.r - h.gap - 0.0035;          // the ink ends just inside the inner ring
    h.depth = num(h.el.getAttribute('data-nw-depth'), h.shape === 'panel' ? 0.8 : 0.42);
    h.dawn = num(h.el.getAttribute('data-nw-dawn'), h.shape === 'panel' ? 0.6 : 0.55);
    var g = (h.el.getAttribute('data-nw-glow') || '0.74 0.6').split(/\s+/).map(parseFloat);
    h.glow = [num(g[0], 0.74), num(g[1], 0.6)];
    h.off = SKIES[h.el.getAttribute('data-nw-sky')] || SKIES.a;
    h.featherPx = num(h.el.getAttribute('data-nw-feather'), mqPhone.matches ? 16 : 21);
    if (h.rim) sizeRim(h);
  }

  /* the crisp double rim (circles only) */
  function buildRim(h) {
    var old = h.el.querySelector(':scope > .nw-rim'); if (old) old.remove();
    var ro = h.r * 1000, ri = (h.r - h.gap) * 1000, mid = (ro + ri) / 2, st = Math.min(ro - ri, 22) * 0.92;
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'nw-rim'); svg.setAttribute('viewBox', '0 0 1000 1000'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    svg.innerHTML =
      '<circle class="r-out" cx="500" cy="500" r="' + ro.toFixed(2) + '" transform="rotate(-90 500 500)"/>' +
      '<circle class="r-in" cx="500" cy="500" r="' + ri.toFixed(2) + '" transform="rotate(-90 500 500)"/>' +
      [500 - mid, 500 + mid].map(function (x) {
        return '<path class="r-star" d="' + STAR_PATH + '" transform="translate(' + (x - st / 2).toFixed(2) + ' ' + (500 - st / 2).toFixed(2) + ') scale(' + (st / 16).toFixed(4) + ')"/>';
      }).join('');
    var after = h.el.querySelector(':scope > .nw-stars') || h.ink;
    after.parentNode.insertBefore(svg, after.nextSibling);
    h.rim = svg;
    sizeRim(h);
  }
  function sizeRim(h) {   // dash lengths in screen pixels (the rings keep a 1 px stroke at any size)
    var px = (h.el.offsetWidth || 0) / 1000; if (!px || !h.rim) return;
    var cs = h.rim.querySelectorAll('circle');
    for (var i = 0; i < cs.length; i++) {
      var L = (2 * Math.PI * parseFloat(cs[i].getAttribute('r')) * px * 1.02 + 2).toFixed(1);
      cs[i].style.strokeDasharray = L + ' ' + L; cs[i].style.setProperty('--rim-len', L + 'px');
    }
  }
  function readColors(h) {
    var cs = getComputedStyle(h.el);
    h.colors = {
      mist: parseColor(cs.getPropertyValue('--sky-mist')), glow: parseColor(cs.getPropertyValue('--sky-glow')),
      mid: parseColor(cs.getPropertyValue('--sky-mid')), night: parseColor(cs.getPropertyValue('--night')),
      dawn: parseColor(cs.getPropertyValue('--dawn')), dawn2: parseColor(cs.getPropertyValue('--dawn-2'))
    };
  }

  function setupHost(el) {
    if (el.__nw) return el.__nw;
    var h = { el: el, shape: shapeOf(el), ratio: 0 };
    el.__nw = h;
    if (!el.hasAttribute('data-loop')) el.setAttribute('data-loop', '');
    var ink = el.querySelector(':scope > .nw-ink');
    if (!ink) { ink = document.createElement('div'); ink.className = 'nw-ink'; ink.setAttribute('aria-hidden', 'true'); el.insertBefore(ink, el.firstChild); }
    h.ink = ink;
    readGeometry(h); readColors(h); buildStars(h);
    if (h.shape === 'circle') buildRim(h);
    var gather = el.getAttribute('data-nw-gather');
    if (gather === null || mqReduce.matches) el.classList.add('is-gathered');
    else if (gather === 'load') setTimeout(function () { el.classList.add('is-gathered'); }, 60);
    hosts.push(h);
    return h;
  }

  /* ---------- WebGL ---------- */
  var VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  function fragSource(prec, oct) {
    return [
      'precision ' + prec + ' float;',
      'uniform vec2 u_res;uniform vec2 u_off;uniform float u_time;uniform float u_shape;uniform vec4 u_geo;uniform vec2 u_glowPos;',
      'uniform float u_depth;uniform float u_alpha;uniform float u_dawn;uniform float u_rim;',
      'uniform vec3 c_mist;uniform vec3 c_glow;uniform vec3 c_mid;uniform vec3 c_night;uniform vec3 c_dawn;uniform vec3 c_dawn2;',
      'float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
      'float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),u.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),u.x),u.y);}',
      'float fbm(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<' + oct + ';i++){v+=a*n(p);p=m*p;a*=.5;}return v;}',
      'void main(){',
      '  vec2 fc=gl_FragCoord.xy; vec2 uv=fc/u_res; uv.y=1.-uv.y; float asp=u_res.x/u_res.y; vec2 P=vec2(uv.x*asp,uv.y);',
      '  float t=u_time*.018; vec2 p=P*1.55+u_off;',
      '  vec2 q=vec2(fbm(p+vec2(0.,t)),fbm(p+vec2(5.2,1.3)-t));',
      '  vec2 w=vec2(fbm(p+2.4*q+vec2(1.7,9.2)+t*1.4),fbm(p+2.4*q+vec2(8.3,2.8)-t*.8));',
      '  float f=fbm(p*1.1+2.8*w);',
      '  float fn=clamp((f-.5)*2.8+.5,0.,1.);',
      '  float mask=1.,core=0.,lower=0.,band=0.,halo=0.,side=0.,vy=0.;',
      '  if(u_shape<.5){',
      '    vec2 C=vec2(u_geo.x*asp,u_geo.y); float d=length(P-C)/u_geo.z; float fe=u_geo.w;',
      '    float dw=d+(fn-.5)*.022;',
      '    mask=(1.-smoothstep(1.-fe,1.,dw))*(1.-step(1.,d));',
      '    core=1.-smoothstep(.1,1.05,d);',
      '    lower=smoothstep(.05,.95,(P.y-C.y)/u_geo.z);',
      '    band=smoothstep(.66,.97,d)*lower; vy=clamp((P.y-C.y)/(2.*u_geo.z)+.5,0.,1.);',
      '    halo=(1.-smoothstep(u_rim,u_rim+.28,d))*smoothstep(u_rim+.004,u_rim+.03,d)*lower;',
      '  } else {',
      '    vec2 G=vec2(u_glowPos.x*asp,u_glowPos.y); float gd=length(P-G)/.85;',
      '    core=1.-smoothstep(0.,1.,gd);',
      '    lower=smoothstep(.45,1.,uv.y); vy=uv.y;',
      '    float pd=length(P-vec2(u_glowPos.x*asp,1.08))/.62; band=pow(1.-smoothstep(0.,1.,pd),1.6)+lower*lower*.22;',
      '    side=asp>1.15?1.-smoothstep(.24,.66,uv.x):1.-smoothstep(.5,.8,uv.y);',
      '  }',
      '  float vein=smoothstep(.6,.97,fn)*u_depth;',
      '  float lift=clamp((.52-fn)*1.5,0.,.62)*(.3+.7*smoothstep(.05,.85,vy));',
      '  float wisp=(1.-smoothstep(.02,.3,fn))*smoothstep(.2,.7,vy);',
      '  vec3 col=mix(c_night,c_mid,smoothstep(-.04,.5,vy));',
      '  col=mix(col,c_glow,smoothstep(.58,1.,vy)*.6);',
      '  col=mix(col,c_glow,lift);',
      '  col=mix(col,c_mist,wisp*.3);',
      '  col=mix(col,c_night,clamp(vein*(1.-side)+side*.9,0.,1.));',
      '  col=mix(col,c_glow,core*.14*(1.-vein)*(1.-side));',
      '  vec3 dc=mix(c_dawn2,c_dawn,smoothstep(.3,1.,lower));',
      '  vec3 warm=mix(dc,vec3(1.,.93,.8),.18);',
      '  float wa=clamp(band*u_dawn*.95*(.6+.4*(1.-fn)),0.,.9);',
      '  col=1.-(1.-col)*(1.-warm*wa);',
      '  col*=1.-(h(floor(fc*.75))-.5)*.05;',
      '  col+=(h(fc+fract(u_time*.37))-.5)*.008;',
      '  float al=mask*u_alpha;',
      '  float ha=halo*u_dawn*.26*(1.-al);',
      '  gl_FragColor=vec4(col*al+dc*ha,al+ha);',
      '}'
    ].join('\n');
  }

  function compile(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { throw new Error(gl.getShaderInfoLog(s) || 'shader'); }
    return s;
  }
  function initGL() {
    if (glReady || glFailed) return glReady;
    try {
      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
      if (!gl) throw new Error('no webgl');
      var hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      var prec = hp && hp.precision > 0 ? 'highp' : 'mediump';
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragSource(prec, mqPhone.matches ? 4 : 5)));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
      gl.useProgram(prog);
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      ['u_res', 'u_off', 'u_time', 'u_shape', 'u_geo', 'u_glowPos', 'u_depth', 'u_alpha', 'u_dawn', 'u_rim', 'c_mist', 'c_glow', 'c_mid', 'c_night', 'c_dawn', 'c_dawn2']
        .forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });
      canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); stop(); glReady = false; glFailed = true; if (canvas.parentNode) canvas.remove(); });
      glReady = true;
    } catch (err) {
      glFailed = true; gl = null;
    }
    return glReady;
  }

  function sizeCanvas(h, w, ht) {
    var cssW = w || h.ink.offsetWidth, cssH = ht || h.ink.offsetHeight;   // layout size (ignores the gather transform)
    var scale = w ? 1 : Math.min(window.devicePixelRatio || 1, 1.5) * (mqPhone.matches ? 0.6 : 0.75);
    var cw = Math.max(2, Math.round(cssW * scale)), ch = Math.max(2, Math.round(cssH * scale));
    var max = 1300000; if (cw * ch > max) { var k = Math.sqrt(max / (cw * ch)); cw = Math.round(cw * k); ch = Math.round(ch * k); }
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    h.cssH = cssH;
  }

  function draw(h, time) {
    if (!glReady || !h) return;
    var c = h.colors;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U.u_res, canvas.width, canvas.height);
    gl.uniform2f(U.u_off, h.off[0], h.off[1]);
    gl.uniform1f(U.u_time, time);
    gl.uniform1f(U.u_shape, h.shape === 'panel' ? 1 : 0);
    var fe = h.shape === 'circle' ? h.featherPx / Math.max(1, h.rInk * h.cssH) : 0;
    gl.uniform4f(U.u_geo, 0.5, 0.5, h.shape === 'circle' ? h.rInk : h.r, fe);
    gl.uniform1f(U.u_rim, h.shape === 'circle' ? h.r / h.rInk : 1);
    gl.uniform2f(U.u_glowPos, h.glow[0], h.glow[1]);
    gl.uniform1f(U.u_depth, h.depth);
    gl.uniform1f(U.u_alpha, h.shape === 'panel' ? 1 : 0.94);
    gl.uniform1f(U.u_dawn, h.dawn);
    gl.uniform3fv(U.c_mist, c.mist); gl.uniform3fv(U.c_glow, c.glow); gl.uniform3fv(U.c_mid, c.mid);
    gl.uniform3fv(U.c_night, c.night); gl.uniform3fv(U.c_dawn, c.dawn); gl.uniform3fv(U.c_dawn2, c.dawn2);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /* ---------- the loop ---------- */
  function canAnimate() { return !mqReduce.matches && document.visibilityState === 'visible' && active; }
  function frame(now) {
    raf = 0;
    if (!canAnimate()) return;
    var interval = 1000 / (mqPhone.matches ? 15 : 24);
    if (now - lastFrame >= interval - 2) {
      var dt = lastTick ? Math.min(0.25, (now - lastTick) / 1000) : 0;
      lastTick = now; lastFrame = now; simTime += dt;
      draw(active, simTime);
    }
    raf = requestAnimationFrame(frame);
  }
  function start() { if (!raf && canAnimate() && glReady) { lastTick = 0; raf = requestAnimationFrame(frame); } }
  function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } lastTick = 0; }

  function attach(h) {
    if (!glReady) return;
    if (active === h && canvas.parentNode === h.ink) return;
    stop();
    active = h;
    canvas.classList.remove('is-drawn');
    h.ink.appendChild(canvas);
    sizeCanvas(h);
    draw(h, mqReduce.matches ? T_START : simTime);
    requestAnimationFrame(function () { canvas.classList.add('is-drawn'); });
    start();
  }
  function detach() { stop(); active = null; if (canvas && canvas.parentNode) canvas.remove(); }

  function choose() {
    var best = null;
    for (var i = 0; i < hosts.length; i++) if (hosts[i].ratio > 0 && (!best || hosts[i].ratio > best.ratio)) best = hosts[i];
    if (!best) { stop(); return; }
    if (!glReady) return;
    if (best !== active) attach(best); else start();
  }

  var io = null, ro = null;
  function observe(h) {
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var hh = entries[i].target.__nw; if (!hh) continue;
          hh.ratio = entries[i].isIntersecting ? Math.max(entries[i].intersectionRatio, 0.0001) : 0;
          if (hh.ratio >= 0.25 || (hh.ratio > 0 && hh.el.getBoundingClientRect().top < window.innerHeight * 0.6)) hh.el.classList.add('is-gathered');
        }
        choose();
      }, { threshold: [0, 0.01, 0.1, 0.25, 0.5, 0.75, 1] });
    }
    io.observe(h.el);
    if ('ResizeObserver' in window) {
      if (!ro) ro = new ResizeObserver(function (es) {
        for (var i = 0; i < es.length; i++) {
          var hh = es[i].target.parentNode && es[i].target.parentNode.__nw;
          if (hh) { readGeometry(hh); if (hh === active && glReady) { sizeCanvas(hh); draw(hh, simTime); } }
          else if (es[i].target.__nw && es[i].target.__nw.rim) sizeRim(es[i].target.__nw);
        }
      });
      ro.observe(h.ink);
      if (h.rim) ro.observe(h.el);
    }
  }

  function refreshColors() {
    for (var i = 0; i < hosts.length; i++) readColors(hosts[i]);
    if (active && glReady) draw(active, simTime);
  }

  function initAll() {
    var els = document.querySelectorAll('.nw');
    for (var i = 0; i < els.length; i++) observe(setupHost(els[i]));
    if (NS.loops) NS.loops.watch();
    var go = function () { if (initGL()) choose(); };
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 900 }); else setTimeout(go, 600);
  }

  document.addEventListener('neelambar:pairing', function () { requestAnimationFrame(refreshColors); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') start(); else stop(); });
  (mqReduce.addEventListener ? mqReduce.addEventListener.bind(mqReduce, 'change') : mqReduce.addListener.bind(mqReduce))(function () {
    if (mqReduce.matches) { stop(); if (active) draw(active, T_START); for (var i = 0; i < hosts.length; i++) hosts[i].el.classList.add('is-gathered'); }
    else start();
  });

  NS.nightWindow = {
    hosts: hosts,
    add: function (el) { var h = setupHost(el); observe(h); return h; },
    refresh: refreshColors,
    isLive: function () { return glReady && !glFailed; },
    /* gathers a window's ink (and draws its rim) again, e.g. after it is shown by the first-screen switch */
    regather: function (el) {
      var h = el && el.__nw; if (!h) return;
      readGeometry(h);
      if (mqReduce.matches) return;
      h.el.classList.remove('is-gathered'); void h.el.offsetWidth;
      setTimeout(function () { h.el.classList.add('is-gathered'); }, 60);
      if (glReady) { if (active === h) { sizeCanvas(h); draw(h, simTime); } choose(); }
    },
    /* Renders one host's still frame at a given size and returns a PNG data URL (used to make the stills). */
    renderStill: function (el, w, ht) {
      var h = el.__nw || setupHost(el); if (!initGL()) return null;
      readGeometry(h); readColors(h);
      var prevParent = canvas.parentNode, prevW = canvas.width, prevH = canvas.height, prevCss = h.cssH;
      canvas.width = w; canvas.height = ht; h.cssH = ht;
      var fe = h.featherPx; h.featherPx = fe * (ht / Math.max(1, h.ink.offsetHeight || ht));
      draw(h, T_START);
      var url = canvas.toDataURL('image/png');
      h.featherPx = fe; canvas.width = prevW; canvas.height = prevH; h.cssH = prevCss;
      if (active && prevParent) draw(active, simTime);
      return url;
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll); else initAll();
})();
/* end of night-window.js */
