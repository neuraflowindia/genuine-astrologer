/* Genuine Astrologer — Reviews. Classic script, loaded last (defer); no globals. The cards are drawn by the server.
   1. Scene (js/scene.js) "rvpage", first view in a visit, about a second: h1 0 → 450 ms, Hindi 100 → 500, the stamps 150 ms on,
      45 ms apart.
   2. Each card swings to rest as it comes into view; cards arriving together follow each other 80 ms apart. Its words show
      throughout.
   3. The stamps: one reading's cards, or all. The address follows (#birth-chart); an address with one opens on it. The first
      card shown is the wide one, and data-rows says which others are two columns wide so that every line is full. The rest
      glide to their places where the browser can (view transitions).
   4. Phones: the first eight cards, then one button for the rest.
   5. The sun on the wall drifts, only on screen, on a visible tab, never under reduced motion. */
(function () {
  'use strict';
  var FIRST = 8;
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  var phone = window.matchMedia('(max-width: 39.99em)');
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* 1. Scene */
  if (window.Scenes) window.Scenes.define('rvpage', function (el, tl, ctx) {
    var rise = function (t, at, dur, y, stagger) { tl.add(t, { opacity: [0, 1], transform: ['translateY(' + ctx.px(y) + 'px)', 'none'] }, { at: at, dur: dur, ease: 'out', stagger: stagger || 0 }); };
    rise(el.querySelector('.rl-h1'), 0, 450, 12);
    rise(el.querySelector('.rl-hindi'), 100, 400, 12);
    rise(el.querySelectorAll('.rl-pick'), 150, 420, 10, 45);
  });

  /* 2. The cards swing to rest */
  var root = document.documentElement;
  var scene = document.querySelector('.rl');
  var list = document.getElementById('rv-list');
  var items = all('.rl-item[data-reading]');
  var end = document.querySelector('.rl-end');
  if (!scene || !list || !items.length) return;
  if ('IntersectionObserver' in window && !mq.matches) {
    var landing = new IntersectionObserver(function (es) {
      es.filter(function (e) { return e.isIntersecting; }).forEach(function (e, i) {
        e.target.style.setProperty('--wait', Math.min(i, 6) * 80 + 'ms');
        e.target.classList.add('is-in');
        landing.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
    items.concat(end || []).forEach(function (it) { landing.observe(it); });
  }

  /* 3 and 4. The stamps, and the button for the rest */
  var picks = all('.rl-pick');
  var strip = document.querySelector('.rl-picks');
  var more = document.querySelector('.rl-more');
  var live = document.querySelector('[data-rv-live]');
  var chosen = '', opened = false;

  function widths(note) {                                                 // "4:8.15.21/2 3:/1 2:/1"
    var out = {};
    note.split(' ').forEach(function (part) { var m = part.split(/[:/]/); out[m[0]] = { wide: m[1] ? m[1].split('.').map(Number) : [], end: m[2] }; });
    return out;
  }
  function draw() {
    var own = items.filter(function (it) { return !chosen || it.getAttribute('data-reading') === chosen; });
    var limit = phone.matches && !opened && own.length > FIRST + 1 ? FIRST : own.length;
    var pick = picks.filter(function (b) { return b.getAttribute('data-pick') === chosen; })[0];
    var rows = pick && widths(pick.getAttribute('data-rows'));
    items.forEach(function (it) {
      var i = own.indexOf(it);
      it.hidden = i < 0 || i >= limit;
      it.classList.toggle('is-lead', i === 0);
      if (rows) [4, 3].forEach(function (c) { it.classList.toggle('w' + c, rows[c].wide.indexOf(i) >= 0); });
    });
    if (rows && end) [4, 3, 2].forEach(function (c) { for (var n = 1; n <= 4; n++) end.classList.toggle('e' + c + '-' + n, String(n) === rows[c].end); });
    picks.forEach(function (b) { var on = b === pick; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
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
      if (live) live.textContent = n + (n === 1 ? ' review' : ' reviews');
    };
    if (!document.startViewTransition || mq.matches) { change(); return; }
    var cards = items.concat(end || []);
    var near = function (it) { var r = it.getBoundingClientRect(); return !it.hidden && r.bottom > -200 && r.top < window.innerHeight + 200; };
    var name = function () { cards.forEach(function (it, i) { it.style.viewTransitionName = near(it) ? 'rl-' + i : ''; }); };
    var clear = function () { root.classList.remove('rl-sorting'); cards.forEach(function (it) { it.style.viewTransitionName = ''; }); };
    root.classList.add('rl-sorting');
    name();
    document.startViewTransition(function () { change(); name(); }).finished.then(clear, clear);
  }
  function centre(b, how) { if (strip && b && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: b.offsetLeft - strip.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2, behavior: how }); }
  picks.forEach(function (b) {
    b.addEventListener('click', function () {
      var slug = b.getAttribute('data-pick');
      try { history.replaceState(history.state, '', slug ? '#' + slug : location.pathname + location.search); } catch (e) { /* the choice still works */ }
      choose(slug);
      centre(b, mq.matches ? 'auto' : 'smooth');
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
  if (chosen) centre(document.querySelector('.rl-pick.is-on'), 'auto');

  /* 5. The sun */
  if ('IntersectionObserver' in window) {
    var seen = false;
    var lit = function () { scene.classList.toggle('is-live', seen && document.visibilityState === 'visible' && !mq.matches); };
    new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); lit(); }).observe(scene);
    document.addEventListener('visibilitychange', lit);
    if (mq.addEventListener) mq.addEventListener('change', lit);
  }
})();
