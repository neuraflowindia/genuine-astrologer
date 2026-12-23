/* Genuine Astrologer — Reviews. Classic script, loaded last (defer); no globals. The letters are drawn by the server.
   1. Scenes (js/scene.js): "rvpage" (first view in a visit, about 1.2 s): h1 0 → 450 ms, Hindi 100 → 500, lede 180 → 600;
      the list's rows arrive 200 ms on, 50 ms apart; the photograph settles in its frame. "rvclose": the closing words, then
      the two ways.
   2. Each letter settles (a degree and a half, 18 px) and its postmark lands as it comes into view; letters arriving together
      follow each other 90 ms apart. The words show throughout.
   3. The list: one reading's letters, or all. The address follows (#birth-chart); an address with one opens on it. The first
      letter shown is the large one. The rest glide to their places where the browser can (view transitions).
   4. Phones: the first eight letters, then one button for the rest.
   5. Soft light drifts over the photograph, only on screen, on a visible tab, never under reduced motion. */
(function () {
  'use strict';
  var FIRST = 8;
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  var phone = window.matchMedia('(max-width: 719.98px)');
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* 1. Scenes */
  if (window.Scenes) {
    var S = window.Scenes;
    var rise = function (tl, t, at, dur, y, stagger) { if (t) tl.add(t, { opacity: [0, 1], transform: ['translateY(' + y + 'px)', 'none'] }, { at: at, dur: dur, ease: 'out', stagger: stagger || 0 }); };
    S.define('rvpage', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.t-title'), 0, 450, y);
      rise(tl, el.querySelector('.rv-hindi'), 100, 400, y);
      rise(tl, el.querySelector('.qp-lede'), 180, 420, y);
      rise(tl, el.querySelectorAll('.rv-pick'), 200, 420, ctx.px(8), 50);
      tl.add(el.querySelector('.rv-photo'), { opacity: [0, 1] }, { at: 300, dur: 500, ease: 'out' });
      tl.add(el.querySelector('.rv-photo img'), { transform: ['scale(1.05)', 'none'] }, { at: 300, dur: 1400, ease: 'soft' });
    });
    S.define('rvclose', function (el, tl, ctx) {
      var y = ctx.px(12);
      rise(tl, el.querySelector('.qp-close__h'), 0, 450, y);
      rise(tl, el.querySelector('.qp-close__line'), 100, 420, y);
      rise(tl, el.querySelector('.qp-close__mid'), 0, 400, ctx.px(8));
      rise(tl, el.querySelector('.qp-close__side'), 200, 500, ctx.px(8));
    });
  }

  /* 2. The letters settle */
  var items = all('.rv-item');
  if ('IntersectionObserver' in window && !mq.matches) {
    var landing = new IntersectionObserver(function (es) {
      es.filter(function (e) { return e.isIntersecting; }).forEach(function (e, i) {
        e.target.style.setProperty('--wait', Math.min(i, 6) * 90 + 'ms');
        e.target.classList.add('is-in');
        landing.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    items.forEach(function (it) { landing.observe(it); });
  } else items.forEach(function (it) { it.classList.add('is-in'); });

  /* 3 and 4. The list, and the button for the rest */
  var root = document.documentElement;
  var list = document.getElementById('rv-list');
  var picks = all('.rv-pick');
  var more = document.querySelector('.rv-more');
  var live = document.querySelector('[data-rv-live]');
  if (!list || !items.length) return;
  var nights = all('.rv-item.is-night');                                                  // only while all are shown
  var filter = document.querySelector('.rv-filter');
  var small = window.matchMedia('(max-width: 1023.98px)');
  var chosen = '', opened = false;

  function draw() {
    var own = items.filter(function (it) { return !chosen || it.getAttribute('data-reading') === chosen; });
    var limit = phone.matches && !opened && own.length > FIRST + 1 ? FIRST : own.length;
    items.forEach(function (it) { it.hidden = own.indexOf(it) < 0 || own.indexOf(it) >= limit; it.classList.toggle('is-lead', it === own[0]); it.classList.toggle('is-night', !chosen && nights.indexOf(it) >= 0); });
    list.classList.toggle('is-few', own.length < 3);
    picks.forEach(function (b) {
      var on = b.getAttribute('data-pick') === chosen;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (more) { more.hidden = limit === own.length; more.querySelector('[data-rv-left]').textContent = String(own.length - limit); }
    return own.length;
  }
  function has(slug) { return picks.some(function (b) { return b.getAttribute('data-pick') === slug; }); }
  function fromAddress() { var h = ''; try { h = decodeURIComponent(location.hash.slice(1)); } catch (e) { /* not ours */ } return has(h) ? h : ''; }

  function choose(slug) {
    if (slug === chosen) return;
    var change = function () {
      chosen = slug; opened = false;
      var n = draw();
      var head = document.querySelector('.site-header');
      var off = list.getBoundingClientRect().top - (head ? head.offsetHeight : 0) - (small.matches && filter ? filter.offsetHeight : 24);      // the first letter clear of the header (and the chips)
      if (off < 0) window.scrollTo({ top: Math.max(0, window.scrollY + off), behavior: 'instant' });
      if (live) live.textContent = n + (n === 1 ? ' review' : ' reviews');
    };
    if (!document.startViewTransition || mq.matches) { change(); return; }
    var near = function (it) { var r = it.getBoundingClientRect(); return !it.hidden && r.bottom > -200 && r.top < window.innerHeight + 200; };
    var name = function () { items.forEach(function (it, i) { it.style.viewTransitionName = near(it) ? 'rv-' + i : ''; }); };
    var clear = function () { root.classList.remove('rv-sorting'); items.forEach(function (it) { it.style.viewTransitionName = ''; }); };
    root.classList.add('rv-sorting');
    name();
    items.forEach(function (it) { it.classList.add('is-in'); it.style.setProperty('--wait', '0ms'); });
    document.startViewTransition(function () { change(); name(); }).finished.then(clear, clear);
  }
  picks.forEach(function (b) {
    b.addEventListener('click', function () {
      var slug = b.getAttribute('data-pick');
      try { history.replaceState(history.state, '', slug ? '#' + slug : location.pathname + location.search); } catch (e) { /* the choice still works */ }
      choose(slug);
      if (small.matches && filter) filter.scrollTo({ left: b.offsetLeft - (filter.clientWidth - b.offsetWidth) / 2, behavior: mq.matches ? 'auto' : 'smooth' });
    });
  });
  if (more) more.querySelector('button').addEventListener('click', function () {
    var firstNew = items.filter(function (it) { return it.hidden && (!chosen || it.getAttribute('data-reading') === chosen); })[0];
    opened = true; draw();
    var link = firstNew && firstNew.querySelector('a');
    if (link) link.focus({ preventScroll: true });
  });
  window.addEventListener('hashchange', function () { choose(fromAddress()); });
  if (phone.addEventListener) phone.addEventListener('change', draw);
  chosen = fromAddress();
  draw();
  var first = document.querySelector('.rv-pick.is-on');
  if (chosen && small.matches && filter && first) filter.scrollLeft = first.offsetLeft - (filter.clientWidth - first.offsetWidth) / 2;

  /* the chips' strip gets its own ground once it is held under the header */
  var intro = document.querySelector('.rv-intro');
  if (filter && intro && 'IntersectionObserver' in window) {
    var bar = document.querySelector('.site-header');
    new IntersectionObserver(function (es) { es.forEach(function (e) { filter.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0); }); }, { rootMargin: '-' + (bar ? bar.offsetHeight : 0) + 'px 0px 0px 0px' }).observe(intro);
  }

  /* 5. The light over the photograph */
  var photo = document.querySelector('.rv-photo');
  if (photo && 'IntersectionObserver' in window) {
    var seen = false;
    var lit = function () { photo.classList.toggle('is-live', seen && document.visibilityState === 'visible' && !mq.matches); };
    new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); lit(); }).observe(photo);
    document.addEventListener('visibilitychange', lit);
    if (mq.addEventListener) mq.addEventListener('change', lit);
  }
})();
