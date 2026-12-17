/* Genuine Astrologer — site: the header, the phone menu sheet, the phone action bar and the shining button's glint.
   - Header: its body (.is-scrolled) after 24 px of scroll on Home; from the first frame on every other page.
   - Menu sheet: <dialog class="sheet sheet--menu" closedby="any">, with a fallback for browsers without closedby.
   - Action bar (phones): stands in for the page's own buttons. It hides only while a group of buttons marked
     [data-hide-action-bar] (the first screen's, a reading's own, the closing invitation's) is fully on screen, and while
     the footer shows; a group still below the screen, or cut by its foot or top, keeps the bar (fit review 19: the
     first screen ended with half-cut buttons and no bar).
   - Shine: one glinting button per view (the owner's "a shine that keeps on rotating around the
     button"). Every .btn--shine that is at least 60 % on screen is a candidate; the first in page order glints;
     the header's button glints only when no other shining button is on screen. Stops on a hidden tab and under
     reduced motion. Owner: the main agent. */
(function () {
  'use strict';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* Header: on Home it gains its body after 24 px of scroll; on every other page (<body class="pg …">) it has its
     body from the first frame (the CSS also keys it on .pg, so there is no flash before this script runs). */
  var header = document.querySelector('.site-header');
  var inner = document.body.classList.contains('pg') && !document.body.classList.contains('pg--home');
  function onScroll() { if (header) header.classList.toggle('is-scrolled', inner || window.scrollY > 24); }
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  /* Menu sheet */
  var sheet = document.querySelector('.sheet--menu');
  var opener = document.querySelector('[data-open-menu]');
  if (sheet && opener && typeof sheet.showModal === 'function') {
    opener.addEventListener('click', function () {
      sheet.showModal(); opener.setAttribute('aria-expanded', 'true');
      var first = sheet.querySelector('[data-close]:not(.brand), .sheet__close, .sheet__links a'); if (first) first.focus();   // a visible ring, never a hidden heading
    });
    sheet.addEventListener('close', function () { opener.setAttribute('aria-expanded', 'false'); opener.focus(); });
    Array.prototype.forEach.call(sheet.querySelectorAll('[data-close], .sheet__links a'), function (b) {
      b.addEventListener('click', function () { sheet.close(); });
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {     // light dismiss fallback (modern-web-guidance)
      sheet.addEventListener('click', function (e) { if (e.target === sheet) sheet.close(); });
    }
  }

  /* Phone action bar (never on pages marked <body data-action-bar="off">: Book, Contact, the legal pages, the 404) */
  var bar = document.querySelector('.action-bar');
  if (bar && document.body.getAttribute('data-action-bar') === 'off') { bar.remove(); bar = null; }
  if (bar && 'IntersectionObserver' in window) {
    var gates = Array.prototype.slice.call(document.querySelectorAll('[data-hide-action-bar]'));
    var state = new Map();
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { state.set(e.target, e); });
      var show = true;
      gates.forEach(function (g) {
        var e = state.get(g); if (!e) return;
        if (g.tagName === 'FOOTER' ? e.isIntersecting : e.isIntersecting && e.intersectionRatio > 0.97) show = false;
      });
      bar.classList.toggle('is-shown', show);
      bar.inert = !show;   // parked off-screen: not reachable by Tab (craft review 16)
    }, { threshold: [0, 0.01, 0.98, 1] });
    bar.inert = !bar.classList.contains('is-shown');
    gates.forEach(function (g) { io.observe(g); });
  }

  /* Background photographs (textures) of lower bands load only when the band is within about a screen of view:
     every section gets .is-near once, a screen ahead of time (its CSS keys the image on it). */
  if ('IntersectionObserver' in window) {
    var nio = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-near'); nio.unobserve(e.target); } });
    }, { rootMargin: '100% 0px 100% 0px' });
    Array.prototype.forEach.call(document.querySelectorAll('main section, main .section'), function (s) { nio.observe(s); });
  } else {
    Array.prototype.forEach.call(document.querySelectorAll('main section, main .section'), function (s) { s.classList.add('is-near'); });
  }

  /* Shine: one glint per view */
  var shiny = Array.prototype.slice.call(document.querySelectorAll('.btn--shine'));
  if (shiny.length && 'IntersectionObserver' in window) {
    var ratio = new Map();
    function pick() {
      shiny.forEach(function (b) { b.classList.remove('is-glinting'); });
      if (mqReduce.matches || document.visibilityState !== 'visible') return;
      var vis = shiny.filter(function (b) { return (ratio.get(b) || 0) >= 0.6 && b.offsetParent !== null; });
      var inPage = vis.filter(function (b) { return !b.closest('.site-header'); });
      var chosen = inPage[0] || vis[0];
      if (chosen) chosen.classList.add('is-glinting');
    }
    var sio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        ratio.set(e.target, e.intersectionRatio);
        if (e.intersectionRatio >= 0.6 && !e.target.classList.contains('is-swept') && !e.target.closest('.site-header')) e.target.classList.add('is-swept');
      });
      pick();
    }, { threshold: [0, 0.6, 1] });
    shiny.forEach(function (b) { sio.observe(b); });
    document.addEventListener('visibilitychange', pick);
    if (mqReduce.addEventListener) mqReduce.addEventListener('change', pick);
  }
})();
