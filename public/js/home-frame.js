/* Genuine Astrologer — the page frame's small script: tonight's moon in the footer (owner: the main agent).
   The phase is computed in the browser from a known new moon (6 Jan 2000, 18:14 UTC) and the mean synodic month;
   accurate to about half a day, which is plenty for a small decorative mark and its name. */
(function () {
  'use strict';
  var el = document.querySelector('.moon');
  if (!el) return;
  var SYN = 29.530588853, REF = Date.UTC(2000, 0, 6, 18, 14);
  var age = ((Date.now() - REF) / 86400000) % SYN; if (age < 0) age += SYN;
  var f = age / SYN;                         // 0 new → 0.5 full → 1 new
  var names = [[0.03, 'a new moon'], [0.22, 'a waxing crescent'], [0.28, 'a first-quarter moon'], [0.47, 'a waxing gibbous moon'],
               [0.53, 'a full moon'], [0.72, 'a waning gibbous moon'], [0.78, 'a last-quarter moon'], [0.97, 'a waning crescent'], [1.01, 'a new moon']];
  var name = names.filter(function (n) { return f < n[0]; })[0][1];
  var nameEl = el.querySelector('.moon__name'); if (nameEl) nameEl.textContent = name;
  // Lit shape: the limb is a half circle; the terminator an ellipse whose width follows the phase.
  var r = 17, cx = 20, cy = 20, k = Math.cos(2 * Math.PI * f);           // 1 at new, -1 at full
  var waxing = f < 0.5, rx = Math.abs(k) * r;
  var limbSweep = waxing ? 1 : 0;                      // waxing: lit on the right (northern hemisphere view)
  var termSweep = (k > 0) === waxing ? 0 : 1;
  var d = 'M' + cx + ' ' + (cy - r) + ' A' + r + ' ' + r + ' 0 0 ' + limbSweep + ' ' + cx + ' ' + (cy + r) +
          ' A' + rx.toFixed(2) + ' ' + r + ' 0 0 ' + termSweep + ' ' + cx + ' ' + (cy - r) + ' Z';
  var lit = el.querySelector('.moon__lit'); if (lit) lit.setAttribute('d', d);
})();
