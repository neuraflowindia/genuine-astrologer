/* Genuine Astrologer — Questions. Classic script, loaded last (defer); no globals. Everything on the page is drawn by the
   server and works without this file (all groups as lists that open). With it:
   1. One group shows at a time: the links above the list become tabs (arrow keys, Home, End). The other groups stay
      findable by the browser's own search (hidden="until-found").
   2. Laptops: one question is always open. Choosing another folds the paper's lower half up, opens the new answer and folds
      it down again (about 0.6 s; choosing again meanwhile starts anew), and the thread draws back, moves over beside the list and runs out under the new question.
      Phones and tablets: the answer opens under its question (css); one at a time.
   3. Links to an answer (#q-…) or a group open it, on arrival and when the address changes.
   4. Scene "questions" (js/scene.js, first view in a visit): the words are there from the start; the shells roll in from the
      left to their questions, the thread runs out, the paper opens.
   Off screen, on a hidden tab and under the device's reduced-motion setting nothing moves; answers then change at once. */
(function () {
  'use strict';
  var root = document.querySelector('.qp');
  if (!root) return;
  var grid = root.querySelector('.qp-grid'), paper = root.querySelector('.qp-paper'), foot = root.querySelector('.qp-paper__foot');
  var dusk = foot && foot.firstElementChild, shade = root.querySelector('.qp-paper__shade'), thread = root.querySelector('.qp-thread');
  var over = root.querySelector('.qp-thread--over'), cords = thread ? all('path', thread) : [], groups = all('.qg'), tabs = all('.qp-tab');
  var wide = window.matchMedia('(min-width: 64em)'), still = window.matchMedia('(prefers-reduced-motion: reduce)');
  var OUT = 'cubic-bezier(0.16, 1, 0.3, 1)', INOUT = 'cubic-bezier(0.65, 0, 0.35, 1)';
  var open = null, running = [], turn = 0;
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function shown() { return groups.filter(function (g) { return g.classList.contains('is-on'); })[0] || groups[0]; }
  function rows(g) { return all('details', g); }

  /* 1. The thread: under the question's last line, then over to the fold of the paper ------------------------------------------- */
  var line = null, glide = 0;
  function rem() { return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; }
  function aim(row) {                                   // where it runs for this question, in the grid's own pixels
    var box = grid.getBoundingClientRect(), rects = row.querySelector('.qq__q > span').getClientRects(), last = rects[rects.length - 1], first = rects[0], u = rem();
    if (!last) return null;
    var free = rows(row.closest('.qg')).reduce(function (x, r) { return Math.max(x, r.querySelector('.qq__q > span').getBoundingClientRect().right); }, 0) - box.left + 14;      // it turns off only past the longest question
    var hx = 1.125 * u - paper.offsetWidth / 2, hy = -0.75 * u, turned = -1.4 * Math.PI / 180;                      // the hole in the paper, left of its fold; the paper lies askew
    return {
      u: u / 16, x0: first.left - box.left, xe: Math.max(last.right - box.left, Math.min(free, paper.offsetLeft - 90)), y: last.bottom - box.top - last.height * 0.12, edge: paper.offsetLeft - 4,
      px: paper.offsetLeft + paper.offsetWidth / 2 + hx * Math.cos(turned) - hy * Math.sin(turned), py: paper.offsetTop + paper.offsetHeight / 2 + hx * Math.sin(turned) + hy * Math.cos(turned)
    };
  }
  function r1(n) { return Math.round(n * 10) / 10; }
  function lay(p, from, to) {                           // from, to: the stretch of it to be seen (px); left out: all of it
    line = p;
    var reach = Math.max(40, (p.px - p.xe) * 0.62), sag = Math.min(14, Math.abs(p.py - p.y) * 0.05 + 5);
    var c = [[p.x0, p.y], [p.x0 + (p.xe - p.x0) / 3, p.y + 1.7], [p.x0 + (p.xe - p.x0) * 2 / 3, p.y + 1.7], [p.xe, p.y]], e = [[p.xe, p.y], [p.xe + reach, p.y + sag], [p.px - reach, p.py + sag], [p.px, p.py]];
    var d = 'M' + c[0].map(r1) + 'C' + [c[1], c[2], c[3], e[1], e[2], e[3]].map(function (q) { return q.map(r1).join(' '); }).join(' '), ply = '', shine = '', w = 1.55 * p.u;
    [c, e].forEach(function (b) {                        // two strands twisted round each other: short slanting strokes across it
      var n = Math.max(2, Math.round(Math.hypot(b[3][0] - b[0][0], b[3][1] - b[0][1]) / (3.1 * p.u)));
      for (var i = 0; i < n; i++) {
        var t = (i + 0.5) / n, s = 1 - t, at = [0, 1].map(function (k) { return s * s * s * b[0][k] + 3 * s * s * t * b[1][k] + 3 * s * t * t * b[2][k] + t * t * t * b[3][k]; });
        var g = [0, 1].map(function (k) { return s * s * (b[1][k] - b[0][k]) + 2 * s * t * (b[2][k] - b[1][k]) + t * t * (b[3][k] - b[2][k]); }), l = Math.hypot(g[0], g[1]) || 1, tx = g[0] / l * w, ty = g[1] / l * w;
        ply += 'M' + r1(at[0] - tx * 0.9 - ty) + ' ' + r1(at[1] - ty * 0.9 + tx) + 'L' + r1(at[0] + tx * 0.9 + ty) + ' ' + r1(at[1] + ty * 0.9 - tx);
        shine += 'M' + r1(at[0] + tx * 0.35 + ty * 0.1) + ' ' + r1(at[1] + ty * 0.35 - tx * 0.1) + 'L' + r1(at[0] + tx * 1.35 + ty * 0.7) + ' ' + r1(at[1] + ty * 1.35 - tx * 0.7);
      }
    });
    [d, d, ply, shine].forEach(function (x, i) { cords[i].setAttribute('d', x); });
    var l0 = from === undefined ? -20 : from, r0 = to === undefined ? p.px + 9 : to;
    thread.style.clipPath = 'inset(-20px calc(100% - ' + r1(r0) + 'px) -20px ' + r1(l0) + 'px)';
    if (over) over.style.clipPath = 'inset(-20px calc(100% - ' + r1(Math.max(r0, p.edge)) + 'px) -20px ' + r1(Math.max(l0, p.edge)) + 'px)';
  }
  function string(row, how) {                           // how: 'glide' to it, 'run' out from it, or lay it at once
    if (!thread) return;
    cancelAnimationFrame(glide);
    var gone = !row || !wide.matches, to = gone ? null : aim(row), from = line, t0 = 0, ms = how === 'run' ? 800 : 520;
    [thread, over].forEach(function (s) { if (s) s.style.visibility = gone ? 'hidden' : ''; });
    if (!to) return;
    if (!how || still.matches || (how === 'glide' && !from)) { lay(to); return; }
    var part = function (k, a, b) { k = Math.min(1, Math.max(0, (k - a) / (b - a))); return k * k * (3 - 2 * k); };
    (function step(t) {
      t0 = t0 || t;
      var k = Math.min(1, Math.max(0, ((t || 0) - t0) / ms));
      if (how === 'run') lay(to, undefined, to.x0 + (to.px + 9 - to.x0) * (1 - Math.pow(1 - k, 3)));
      else {                                             // back past the list's end, over to the new line, out under it: never across another question
        var m = part(k, 0.3, 0.66), xe = from.xe + (to.xe - from.xe) * m, back = k < 0.48 ? part(k, 0, 0.32) : 1 - part(k, 0.62, 1), x0 = k < 0.48 ? from.x0 : to.x0;
        lay({ u: to.u, x0: x0, xe: xe, y: from.y + (to.y - from.y) * m, edge: to.edge, px: to.px, py: to.py }, back ? x0 + (xe + 6 - x0) * back : undefined);
      }
      if (k < 1) glide = requestAnimationFrame(step); else lay(to);
    })(performance.now());
  }

  /* 2. The paper ------------------------------------------------------------------------------------------------------------------ */
  function play(el, frames, opts) { if (!el) return null; var a = el.animate(frames, opts); running.push(a); return a; }
  function stop() { turn++; running.forEach(function (a) { a.cancel(); }); running = []; }
  function settle(row) { groups.forEach(function (g) { rows(g).forEach(function (r) { if (r !== row && r.open) r.open = false; }); }); if (row && !row.open) row.open = true; open = row; }
  function unfold(row, wait) {                           // the lower half lies over the upper one, then comes down
    var ms = 480, half = 0.42, opt = { duration: ms, delay: wait || 0, fill: 'backwards', easing: 'linear' };
    settle(row);
    play(foot, [
      { transform: 'rotateX(178deg)', zIndex: 3, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
      { transform: 'rotateX(91deg)', zIndex: 3, offset: half, easing: 'step-end' },
      { transform: 'rotateX(89deg)', zIndex: 0, offset: half + 0.001, easing: 'cubic-bezier(0.1, 0.55, 0.25, 1)' },
      { transform: 'rotateX(0deg)', zIndex: 0 }], opt);
    play(dusk, [{ opacity: 0.05 }, { opacity: 0.42, offset: half }, { opacity: 0 }], opt);
    play(shade, [{ transform: 'scaleY(0.52)' }, { transform: 'scaleY(0.5)', offset: half }, { transform: 'none' }], opt);
    var lead = row.querySelector('.qq__lead'), rest = row.querySelector('.qq__rest');
    play(row.querySelector('.qq__body'), [{ zIndex: 0 }, { zIndex: 0 }], opt);      // under the half that still lies over it
    if (lead) play(lead, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)', offset: 0.999 }, { clipPath: 'inset(-10% -5% -10% -5%)' }], { duration: ms * half, delay: wait || 0, fill: 'backwards', easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' });
    if (rest) play(rest, [{ opacity: 0, transform: 'translateY(-0.5rem)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: (wait || 0) + ms * (lead ? 0.62 : 0.5), fill: 'backwards', easing: OUT });
  }
  function choose(row, how) {
    if (!row || (row === open && row.open)) return;
    var old = open && open.open ? open : null;
    stop();
    if (!wide.matches) { settle(row); return; }
    if (how === 'now' || still.matches || !root.classList.contains('sc-done') || typeof foot.animate !== 'function') { settle(row); string(row); return; }
    string(row, 'glide');
    if (!old) { unfold(row); return; }
    var mine = turn, ms = 190;
    var rest = old.querySelector('.qq__rest'), lead = old.querySelector('.qq__lead');
    if (rest) play(rest, [{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' });
    if (lead) play(lead, [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: ms, fill: 'forwards' });
    play(old.querySelector('.qq__body'), [{ zIndex: 0 }, { zIndex: 0 }], { duration: ms, fill: 'forwards' });
    play(dusk, [{ opacity: 0 }, { opacity: 0.42, offset: 0.55 }, { opacity: 0.05 }], { duration: ms, fill: 'forwards' });
    play(foot, [{ transform: 'rotateX(0deg)', zIndex: 0 }, { transform: 'rotateX(89deg)', zIndex: 0, offset: 0.55 }, { transform: 'rotateX(91deg)', zIndex: 3, offset: 0.56 }, { transform: 'rotateX(178deg)', zIndex: 3 }], { duration: ms, fill: 'forwards', easing: INOUT })
      .finished.then(function () { if (mine !== turn) return; stop(); unfold(row); }, function () { /* another question was chosen */ });
  }
  groups.forEach(function (g) {
    rows(g).forEach(function (r) {
      r.querySelector('summary').addEventListener('click', function (e) { if (wide.matches) { e.preventDefault(); choose(r); } });
      r.addEventListener('toggle', function () {          // phones, and answers the browser itself opens
        if (!r.open || r === open) return;
        if (r.closest('.qg') !== shown()) show(r.closest('.qg'));
        settle(r); string(r);
      });
    });
  });

  /* 3. The groups -------------------------------------------------------------------------------------------------------------------- */
  var list = root.querySelector('.qp-tabs');
  function show(g, how) {
    groups.forEach(function (x, i) {
      var on = x === g;
      x.classList.toggle('is-on', on);
      if (on) x.removeAttribute('hidden'); else x.setAttribute('hidden', 'until-found');
      if (!tabs[i]) return;
      tabs[i].classList.toggle('is-on', on); tabs[i].setAttribute('aria-selected', String(on)); tabs[i].tabIndex = on ? 0 : -1;
    });
    if (how === 'open' && wide.matches) choose(rows(g)[0]);
    else if (how === 'open') { settle(null); }
  }
  list.setAttribute('role', 'tablist');
  tabs.forEach(function (t, i) {
    var g = groups[i];
    t.setAttribute('role', 'tab'); t.setAttribute('aria-controls', g.id);
    g.setAttribute('role', 'tabpanel'); g.setAttribute('aria-labelledby', t.id); g.removeAttribute('tabindex');
    t.addEventListener('click', function (e) { e.preventDefault(); if (g !== shown()) show(g, 'open'); });
    t.addEventListener('keydown', function (e) {
      var to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (e.key === ' ') { e.preventDefault(); t.click(); return; }
      if (to === undefined) return;
      e.preventDefault(); to = (to + tabs.length) % tabs.length; tabs[to].focus(); tabs[to].click();
    });
    g.addEventListener('beforematch', function () { show(g); });
  });
  show(shown());

  /* 4. Links to one answer or one group; the first answer on laptops --------------------------------------------------------------------- */
  function fromAddress() {
    var id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return false; }
    var el = id && document.getElementById(id);
    if (!el || !root.contains(el)) return false;
    if (el.matches('.qg')) { show(el, 'open'); return true; }
    if (!el.matches('details')) return false;
    show(el.closest('.qg')); choose(el, 'now');
    if (!wide.matches) requestAnimationFrame(function () { el.scrollIntoView({ block: 'start' }); });
    return true;
  }
  var linked = fromAddress();
  window.addEventListener('hashchange', fromAddress);
  function fit() { if (wide.matches && !open) settle(rows(shown())[0]); string(open); }
  if (!linked) fit();
  if (wide.addEventListener) wide.addEventListener('change', fit);
  if ('ResizeObserver' in window) new ResizeObserver(function () { string(open); }).observe(grid);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { string(open); });

  /* 5. Arrival ------------------------------------------------------------------------------------------------------------------------------ */
  if (window.Scenes) window.Scenes.define('questions', function (el, tl, ctx) {
    var far = wide.matches ? ctx.px(110) : ctx.px(64), shells = all('.is-on .cw', el).slice(0, 10);
    shells.forEach(function (s, i) {
      tl.add(s, { opacity: [0, 1, 1], transform: ['translate(' + (-far - i * 9) + 'px, ' + ctx.px(-12) + 'px) rotate(' + (-260 - i * 37) + 'deg)', 'none'] }, { at: 40 + i * 45, dur: 760, ease: 'soft' });
    });
    all('.qp-cast .cw', el).forEach(function (s, i) {
      tl.add(s, { opacity: [0, 1, 1], transform: ['translate(' + ctx.px(70) + 'px, ' + ctx.px(-90) + 'px) rotate(' + (200 + i * 60) + 'deg)', 'none'] }, { at: 120 + i * 90, dur: 820, ease: 'soft' });
    });
    if (!wide.matches || !open) { tl.add(paper, { opacity: [0, 1] }, { at: 0, dur: 1 }); return; }
    tl.add(paper, { opacity: [0, 1], transform: ['translateY(' + ctx.px(-18) + 'px)', 'none'] }, { at: 0, dur: 420 });
    var row = open; open = null; unfold(row, 260); string(row, 'run');
  });

  var sun = root.querySelector('.qp-sun'), seen = false;
  function live() { sun.classList.toggle('is-live', seen && !still.matches && document.visibilityState === 'visible'); }
  if (sun && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); live(); }).observe(root);
    document.addEventListener('visibilitychange', live);
    if (still.addEventListener) still.addEventListener('change', live);
  }
})();
