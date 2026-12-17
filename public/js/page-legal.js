/* Genuine Astrologer — the quiet pages: Booking and cancellations, Privacy, Terms (05-other-pages.md §8). Owner: page
   builder A. Classic script, loaded last (defer), after js/switches.js has applied the switches; no globals.
   1. Switch wording the shared switches do not cover (the shared ones — data-feature, data-format, data-off-whatsapp,
      data-setting, data-tel, data-mail — are applied by js/switches.js):
        data-legal-when-off="whatsapp|booking|onlinePayment|…"  shown only when that feature is switched off
        data-legal-formats="by phone|by video|in person"        the ways to talk, rewritten when one is switched off
                                                                 (in the order phone, video, in person)
        data-legal-remote                                        "For phone and video readings", rewritten or hidden
        data-legal-office                                        the office address, from SITE.office
      A part (section) that is switched off also leaves the "On this page" list.
   2. The quiet opening, scene "legal" (about 1 s; the first view of the address in a visit, js/scene.js):
        words  h1 0 → 450 ms, lede 180 → 600 ms, date 300 → 700 ms (rise 12 px, ease-out; readable by 600 ms)
        1      the "In short" card settles (rise 12 px, opacity), 150 → 650 ms, ease-out
        2      the contents' brass hairline runs down, 300 → 1,000 ms, ease-in-out (laptop only; on phones it is folded);
               the page's drawing is drawn in fine line (stroke-dashoffset, 18 ms apart) 250 → about 900 ms, its fills
               fade in 550 → 1,000 ms (tablets and laptops; fix round 2)
      Then the page's one motif arrives (js/finish.js, after scene:done). Under reduced motion all of it is settled.
   3. "On this page": open beside the text on laptops (sticky), a closed <details> on tablets and phones; the part being
      read carries aria-current="true" and a saffron point (CSS :target-current where the browser has it, otherwise the
      position of the parts against the header). */
(function () {
  'use strict';
  var F = window.SITE_FEATURES || (window.SITE && window.SITE.features) || {};
  var SITE = window.SITE || {};
  function on(k) { return F[k] !== false; }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* 1. Switch wording ---------------------------------------------------------------------------------------- */
  all('[data-legal-when-off]').forEach(function (el) { el.hidden = on(el.getAttribute('data-legal-when-off')); });

  var fm = F.formats || {}, ways = ['phone', 'video', 'in-person'];
  var offWays = ways.filter(function (k) { return fm[k] === false; });
  if (offWays.length) {
    all('[data-legal-formats]').forEach(function (el) {
      var kept = el.getAttribute('data-legal-formats').split('|').filter(function (p, i) { return fm[ways[i]] !== false; });
      if (kept.length) el.textContent = kept.length === 1 ? kept[0] : kept.slice(0, -1).join(', ') + ' or ' + kept[kept.length - 1];
    });
    all('[data-legal-remote]').forEach(function (el) {
      var p = fm.phone !== false, v = fm.video !== false;
      if (!p && !v) el.hidden = true;
      else if (!p || !v) el.textContent = 'For ' + (p ? 'phone' : 'video') + ' readings, choose a quiet place with a good network.';
    });
  }

  var office = SITE.office;
  if (office && office.line1) {
    var addr = office.line1 + (office.line2 ? ', ' + String(office.line2).replace(/ (\d{6})$/, ' $1') : '');
    all('[data-legal-office]').forEach(function (el) { el.textContent = addr; });
  }

  // A switched-off part leaves the list too.
  all('.lg-toc__list a').forEach(function (a) {
    var t = document.getElementById(a.getAttribute('href').slice(1));
    if (!t || t.hidden) a.parentNode.hidden = true;
  });

  /* 2. The quiet opening ------------------------------------------------------------------------------------- */
  var mqLaptop = window.matchMedia('(min-width: 1024px)');
  if (window.Scenes) {
    window.Scenes.define('legal', function (el, tl, ctx) {
      var y = ctx.px(12);
      function rise(t, at, dur) { if (t) tl.add(t, { opacity: [0, 1], transform: ['translateY(' + y + 'px)', 'none'] }, { at: at, dur: dur, ease: 'out' }); }
      rise(el.querySelector('.lg-h1'), 0, 450);
      rise(el.querySelector('.lg-lede'), 180, 420);
      tl.add(el.querySelector('.lg-date'), { opacity: [0, 1] }, { at: 300, dur: 400, ease: 'out' });
      rise(el.querySelector('.lg-short'), 150, 500);
      var line = el.querySelector('.lg-toc__line');
      if (line && mqLaptop.matches) tl.add(line, { transform: ['scaleY(0)', 'none'] }, { at: 300, dur: 700, ease: 'inout' });
      var art = el.querySelector('.lg-art');
      if (art && art.offsetParent) {
        tl.add(art, { opacity: [1, 1] }, { at: 0, dur: 100 });
        tl.add(art.querySelectorAll('.la-line'), { strokeDashoffset: [1.02, 0] }, { at: 250, dur: 480, ease: 'inout', stagger: 18 });
        tl.add(art.querySelectorAll('.la-fill'), { opacity: [0, 1] }, { at: 550, dur: 450, ease: 'out' });
      }
    });
  }

  /* 3. On this page ---------------------------------------------------------------------------------------------- */
  var det = document.querySelector('.lg-toc__details');
  if (det) {
    var fit = function () { det.open = mqLaptop.matches; };
    fit();
    if (mqLaptop.addEventListener) mqLaptop.addEventListener('change', fit);
  }

  var links = all('.lg-toc__list a').filter(function (a) { return !a.parentNode.hidden; });
  if (!links.length) return;
  var targets = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
  var native = !!(window.CSS && CSS.supports && CSS.supports('scroll-target-group: auto'));

  function pick() {
    if (native) {
      try { return document.querySelector('.lg-toc__list a:target-current'); } catch (e) { native = false; }
    }
    var head = (document.querySelector('.site-header') || { offsetHeight: 84 }).offsetHeight;
    var line = head + Math.min(window.innerHeight * 0.3, 260);
    var cur = null;
    for (var i = 0; i < targets.length; i++) {
      if (targets[i] && targets[i].getBoundingClientRect().top <= line) cur = links[i];
    }
    var doc = document.documentElement;
    if (window.innerHeight + window.scrollY >= doc.scrollHeight - 2) {   // the page's foot: the last part
      var lastTarget = targets[targets.length - 1];
      if (lastTarget && lastTarget.getBoundingClientRect().top < window.innerHeight) cur = links[links.length - 1];
    }
    return cur;
  }
  var shown = null;
  function sync() {
    var cur = pick();
    if (cur === shown) return;
    shown = cur;
    links.forEach(function (a) {
      var is = a === cur;
      if (!native) a.classList.toggle('is-current', is);
      if (is) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    // a list that scrolls inside itself (short laptop screens) keeps the current part in view, without moving the page
    var box = cur && cur.closest('.lg-toc__wrap');
    if (box && box.scrollHeight > box.clientHeight + 1) {
      var r = cur.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (r.top < b.top + 8) box.scrollTop -= (b.top + 8 - r.top);
      else if (r.bottom > b.bottom - 8) box.scrollTop += (r.bottom - b.bottom + 8);
    }
  }
  var rq = 0;
  function onScroll() { if (!rq) rq = requestAnimationFrame(function () { rq = 0; sync(); }); }
  window.addEventListener(native && 'onscrollend' in window ? 'scrollend' : 'scroll', native && 'onscrollend' in window ? sync : onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  window.addEventListener('hashchange', function () { setTimeout(sync, 60); });
  if (document.readyState === 'complete') sync(); else window.addEventListener('load', sync);
  setTimeout(sync, 0);
})();
