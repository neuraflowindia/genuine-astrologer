/* Genuine Astrologer — the quiet pages: Booking and cancellations, Privacy, Terms. Classic script, loaded last (defer); no globals.
   1. Opening, scene "legal", first view of the address in a visit, about 1.1 s: the title 0 to 450 ms, line and date with it; the
      roll runs down from the roller to the lower edge of the screen and the paper opens behind it, 60 to 1,060 ms. Not when the
      page opens further down (a link to one of its parts); done at once when the reader scrolls.
   2. The tassel swings only on screen, on a visible tab, never under reduced motion.
   3. "On this page": beside the text on laptops, closed on tablets and phones; the part being read carries aria-current="true" and
      the saffron stitch (from the parts' places against the header; at the paper's end the line it compares with moves down, so the last parts
      get their turn). */
(function () {
  'use strict';
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* 1. Opening ------------------------------------------------------------------------------------------------ */
  if (window.Scenes) window.Scenes.define('legal', function (el, tl, ctx) {
    var y = ctx.px(12);
    all('.lg-h1, .lg-lede, .lg-date, .lg-toc', el).forEach(function (t, i) {
      tl.add(t, { opacity: [0, 1], transform: ['translateY(' + y + 'px)', 'none'] }, { at: i * 60, dur: 450, ease: 'out' });
    });
    var paper = el.querySelector('.lg-paper'), roll = el.querySelector('.lg-roller--foot');
    var top = paper.getBoundingClientRect().top, rest = roll.getBoundingClientRect(), deep = rest.top + rest.height / 2 - top;
    if (window.scrollY > 40 || deep < 160 || !(window.CSS && CSS.registerProperty)) return;
    // one number, --lg-down (css §4), moves both on the same frame: how far the roll has run, so the paper never lags behind it
    var how = { duration: 1000, delay: 60, easing: 'cubic-bezier(0.5, 0.1, 0.18, 1)', fill: 'backwards' };
    var run = function (part, from, to) { return part.animate({ '--lg-down': [from + 'px', to + 'px'] }, how); };
    el.classList.add('is-opening');
    var both = [run(paper, rest.height / 2, deep), run(roll, top - rest.top, 0)];
    var open = function () {                                   // whoever scrolls at once finds the paper open
      window.removeEventListener('scroll', open);
      el.classList.remove('is-opening');
      both.forEach(function (a) { a.cancel(); });
    };
    window.addEventListener('scroll', open, { passive: true });
    both[0].onfinish = open;
  });

  /* 2. The tassel ----------------------------------------------------------------------------------------------- */
  var tassel = document.querySelector('.lg-tassel');
  if (tassel && 'IntersectionObserver' in window) {
    var still = window.matchMedia('(prefers-reduced-motion: reduce)'), seen = false;
    var set = function () { tassel.classList.toggle('is-live', seen && !still.matches && document.visibilityState === 'visible'); };
    new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); set(); }).observe(tassel);
    document.addEventListener('visibilitychange', set);
    if (still.addEventListener) still.addEventListener('change', set);
  }

  /* 3. On this page ---------------------------------------------------------------------------------------------- */
  var mqLaptop = window.matchMedia('(min-width: 64em)');
  var det = document.querySelector('.lg-toc__details');
  if (det) {
    var fit = function () { det.open = mqLaptop.matches; };
    fit();
    if (mqLaptop.addEventListener) mqLaptop.addEventListener('change', fit);
  }

  var links = all('.lg-toc__list a');
  links.forEach(function (a) { a.addEventListener('click', function () { if (det && !mqLaptop.matches) det.open = false; }); });
  if (!links.length) return;
  var targets = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });

  function pick() {
    var head = (document.querySelector('.site-header') || { offsetHeight: 84 }).offsetHeight, tall = window.innerHeight;
    var left = document.querySelector('.lg-paper').getBoundingClientRect().bottom - tall;              // how much paper is still below the screen
    var line = head + Math.min(tall * 0.3, 260) + Math.max(0, 1 - Math.max(0, left) / 240) * tall * 0.3;
    var cur = links[0];
    for (var i = 1; i < targets.length; i++) if (targets[i] && targets[i].getBoundingClientRect().top <= line) cur = links[i];
    return cur;
  }
  var shown = null;
  function sync() {
    var cur = pick();
    if (cur === shown) return;
    shown = cur;
    links.forEach(function (a) {
      var is = a === cur;
      a.classList.toggle('is-current', is);
      if (is) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    // a list that scrolls inside itself (short laptop screens) keeps the current part in view, without moving the page
    var box = cur && cur.closest('.lg-toc__list');
    if (box && box.scrollHeight > box.clientHeight + 1) {
      var r = cur.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (r.top < b.top + 8) box.scrollTop -= (b.top + 8 - r.top);
      else if (r.bottom > b.bottom - 8) box.scrollTop += (r.bottom - b.bottom + 8);
    }
  }
  var rq = 0;
  function onScroll() { if (!rq) rq = requestAnimationFrame(function () { rq = 0; sync(); }); }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  window.addEventListener('hashchange', function () { setTimeout(sync, 60); });
  if (document.readyState === 'complete') sync(); else window.addEventListener('load', sync);
  setTimeout(sync, 0);
})();
