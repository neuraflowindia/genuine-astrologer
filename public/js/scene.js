/* Genuine Astrologer — scenes: the multi-stage choreography engine.
   One small timeline per section, written by that section's builder, played once per page view when the section
   is well in view (about a third of it, or a fifth of the screen for tall sections), with one easing family for the
   whole site. Content is visible without scripts; css/base.css §24 hides only [data-sc-hide] parts until their
   scene plays, with a 7 s CSS failsafe. Under the device's reduced-motion setting nothing moves: scenes are marked
   done at once and the settled page shows.

   Markup:  <section data-scene="readings"> … <h2 data-sc-hide> … </section>
            data-scene-trigger="load"     play at page load (the first screen)
            data-scene-subject="<css>"    play when this inner element is half in view (short phones: the hero objects)
            data-scene-once="visit"       play once per visit; later pages and reloads in the same visit start settled
   Script:  Scenes.define('readings', function (el, tl, ctx) {
              tl.add(el.querySelector('h2'), { opacity: [0, 1], transform: ['translateY(' + ctx.px(16) + 'px)', 'none'] },
                     { at: 100, dur: 700, ease: 'out' });
              tl.add(el.querySelectorAll('.row'), {...}, { at: 700, dur: 900, ease: 'out', stagger: 80 });
              tl.call(function () { … }, 1500);   // start a living loop, swap a class, etc.
            });
   Rules:   every keyframe list ENDS at the element's natural CSS state (the animations are removed when the scene
            finishes, so the page rests on plain CSS); animate transform, opacity, clip-path and stroke only.
   Events:  the section fires 'scene:start' and 'scene:done' (bubbling) so living layers can begin afterwards.
   Owner: the main agent. Classic script; load with <script defer> before the section scripts. */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('sc-js');
  var EASE = {
    out: 'cubic-bezier(0.16, 1, 0.3, 1)',       // arrivals: soft deceleration
    soft: 'cubic-bezier(0.22, 1, 0.36, 1)',     // gentle arrivals of large things
    inout: 'cubic-bezier(0.65, 0, 0.35, 1)',    // travel and opening
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
    linear: 'linear'
  };
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var defs = {};
  var pending = [];

  function travel() {
    var v = parseFloat(getComputedStyle(root).getPropertyValue('--travel'));
    return isFinite(v) && v > 0 ? v : 1;
  }
  /* A length custom property in pixels: the stylesheets write sizes in rem, and a custom property reads back as written. */
  function px(cs, name, fallback) {
    var v = cs.getPropertyValue(name), n = parseFloat(v);
    if (!isFinite(n)) return fallback;
    return /rem\s*$/.test(v) ? n * parseFloat(getComputedStyle(root).fontSize) : n;
  }
  function list(t) {
    if (!t) return [];
    if (t.nodeType === 1) return [t];
    return Array.prototype.slice.call(t).filter(function (n) { return n && n.nodeType === 1; });
  }
  function storageGet(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* private mode: plays again */ } }

  /* Words never wait (the owner's rule: readable within about a second). Anything holding words or controls keeps its place in
     the order, but its start is drawn in towards 0.45 s and its fade is at most 0.55 s, whatever a scene asks for; pictures
     and decoration keep the scene's own timing. */
  function holdsWords(el) {
    if (el.__words === undefined) el.__words = !el.closest('[aria-hidden="true"]') && (/\S/.test(el.textContent) || el.matches('a, button, input, select, textarea') || !!el.querySelector('input, select, textarea'));
    return el.__words;
  }

  function Timeline() { this.items = []; this.calls = []; this.anims = []; this.end = 0; }
  Timeline.prototype.add = function (targets, keyframes, o) {
    o = o || {};
    var els = list(targets), at = o.at || 0, stagger = o.stagger || 0;
    var self = this;
    els.forEach(function (el, i) {
      var start = at + i * stagger, dur = o.dur || 800;
      if ((keyframes.opacity || keyframes.clipPath) && holdsWords(el)) { start = Math.round(450 * (1 - Math.exp(-start / 450))); dur = Math.min(dur, 550); }
      self.items.push({ el: el, kf: keyframes, opts: {
        delay: start, duration: dur, easing: EASE[o.ease] || o.ease || EASE.out, fill: 'both',
        composite: o.composite || 'replace'
      } });
      self.end = Math.max(self.end, start + dur);
    });
    return this;
  };
  Timeline.prototype.call = function (fn, at) { this.calls.push({ fn: fn, at: at || 0 }); this.end = Math.max(this.end, at || 0); return this; };
  Timeline.prototype.play = function (done) {
    var self = this, finished = 0, total = this.items.length;
    this.items.forEach(function (it) {
      var a;
      try { a = it.el.animate(it.kf, it.opts); } catch (e) { a = null; }
      if (!a) { finished++; return; }
      self.anims.push(a);
      a.finished.then(function () { finished++; check(); }, function () { finished++; check(); });
    });
    this.timers = this.calls.map(function (c) { return setTimeout(function () { try { c.fn(); } catch (e) { /* keep going */ } }, c.at); });
    var safety = setTimeout(finish, this.end + 400);
    var over = false;
    function check() { if (finished >= total) finish(); }
    function finish() {
      if (over) return; over = true; clearTimeout(safety);
      setTimeout(function () {
        self.anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
        done();
      }, Math.max(0, self.end - performanceNowSince(self.t0) + 30));
    }
    this.t0 = performance.now();
    if (total === 0) check();
  };
  function performanceNowSince(t0) { return performance.now() - (t0 || performance.now()); }

  function markDone(el) {
    el.classList.remove('sc-playing');
    el.classList.add('sc-done');
    el.dispatchEvent(new CustomEvent('scene:done', { bubbles: true }));
  }

  function play(el) {
    if (el.__scPlayed) return; el.__scPlayed = true;
    var name = el.getAttribute('data-scene');
    var onceKey = el.getAttribute('data-scene-once') === 'visit' ? 'sc:' + location.pathname + ':' + name : null;
    if (mqReduce.matches || (onceKey && storageGet(onceKey)) || !defs[name] || typeof el.animate !== 'function') {
      el.classList.add('sc-settled-at-once');
      markDone(el);
      return;
    }
    if (onceKey) storageSet(onceKey, '1');
    var tl = new Timeline();
    var t = travel();
    try { defs[name](el, tl, { px: function (n) { return Math.round(n * t * 10) / 10; }, travel: t, phone: window.innerWidth < 900 }); }
    catch (e) { markDone(el); return; }
    el.classList.add('sc-playing');
    el.dispatchEvent(new CustomEvent('scene:start', { bubbles: true }));
    // Keyboard focus moving into a playing scene settles it at once (the words never wait for decoration).
    function settleNow() { tl.anims.forEach(function (a) { try { a.finish(); } catch (e) {} }); }
    el.addEventListener('focusin', settleNow, { once: true });
    tl.play(function () { el.removeEventListener('focusin', settleNow); markDone(el); });
  }

  function inView(el) {
    var subjSel = el.getAttribute('data-scene-subject');
    var subj = subjSel ? (el.querySelector(subjSel) || el) : el;
    var r = subj.getBoundingClientRect(), vh = window.innerHeight || 800;
    var visible = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    // On phones a section fills the screen: it starts as soon as its first lines come up over the button bar, so nobody
    // scrolls through blank paper. On laptops it waits until a third of it, or about a fifth of a screen, is in view.
    var phone = window.innerWidth < 900;
    if (subj !== el) return r.height > 0 && visible / r.height >= (phone ? 0.2 : 0.5);
    return r.height > 0 && (visible / r.height >= (phone ? 0.16 : 0.33) || visible >= vh * (phone ? 0.16 : 0.18));
  }

  var io = null;
  function watch(el) {
    // Keyboard focus that arrives before the scene has played: settle it at once, so no focused control is hidden.
    el.addEventListener('focusin', function () {
      if (el.__scPlayed) return;
      el.__scPlayed = true; el.classList.add('sc-settled-at-once'); markDone(el);
    });
    var trig = el.getAttribute('data-scene-trigger');
    if (trig === 'load') {
      var subjSel = el.getAttribute('data-scene-subject');
      if (!subjSel || inView(el)) { requestAnimationFrame(function () { play(el); }); return; }
    }
    if (!('IntersectionObserver' in window)) { play(el); return; }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting && inView(en.target)) { play(en.target); io.unobserve(en.target); } });
      }, { threshold: [0, 0.1, 0.2, 0.33, 0.5, 0.75, 1] });
      window.addEventListener('scroll', recheck, { passive: true });
    }
    io.observe(el);
    pending.push(el);
  }
  var rq = 0;
  function recheck() {    // tall sections whose ratio never crosses a threshold
    if (rq) return;
    rq = requestAnimationFrame(function () {
      rq = 0;
      pending = pending.filter(function (el) { if (el.__scPlayed) return false; if (inView(el)) { play(el); if (io) io.unobserve(el); return false; } return true; });
    });
  }

  function init() {
    root.classList.add('sc-ready');   // the engine runs: the CSS time failsafe is disarmed (craft review 03, must-fix 1)
    Array.prototype.forEach.call(document.querySelectorAll('[data-scene]'), watch);
  }

  window.Scenes = {
    define: function (name, fn) { defs[name] = fn; },
    ease: EASE,
    play: play,
    px: px,
    reduced: function () { return mqReduce.matches; }
  };
  // Section scripts load after this one (defer, in order) and call Scenes.define; start once they have all run.
  // Deferred scripts run while readyState is already 'interactive' but before DOMContentLoaded, so waiting for
  // DOMContentLoaded (with 'load' as a fallback if this file ever runs after it) is what guarantees they have all run.
  var started = false;
  function start() { if (started) return; started = true; setTimeout(init, 0); }
  if (document.readyState === 'complete') start();
  else { document.addEventListener('DOMContentLoaded', start); window.addEventListener('load', start); }
})();
