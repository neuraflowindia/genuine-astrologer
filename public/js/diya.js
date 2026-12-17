/* Neelambar — the hand-drawn diya: fine pearl lines, a living saffron flame, one thread of smoke.
   Used once on a page, in the closing night band (never in the hero).
   Markup: <div class="diya" data-diya></div>   (place it inside a .nw--panel; that host's loop guard
   pauses the flame when it is off-screen). Size it with CSS width (default 220 px).
   v2.1 (fix round 1): a faint night fill in the bowl and foot, and a small warm light at the spout.
   Owner: the lead builder. Classic script; load with <script defer>. */
(function () {
  'use strict';
  var NS = (window.Neelambar = window.Neelambar || {});
  var uid = 0;

  function markup(id) {
    var dots = [[58, 241], [78, 247], [99, 250.5], [120, 251.5], [141, 250], [161, 246], [180, 239]]
      .map(function (d) { return '<circle cx="' + d[0] + '" cy="' + d[1] + '" r="1.7" fill="var(--on-night)" fill-opacity="0.85"/>'; }).join('');
    return '' +
      '<svg viewBox="0 0 240 300" aria-hidden="true" focusable="false">' +
      '<defs>' +
        '<radialGradient id="' + id + 'glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFD9A0" stop-opacity="0.55"/><stop offset="0.35" stop-color="var(--dawn)" stop-opacity="0.26"/><stop offset="1" stop-color="var(--dawn)" stop-opacity="0"/></radialGradient>' +
        '<radialGradient id="' + id + 'fl" cx="0.5" cy="0.86" r="0.9" fx="0.5" fy="0.92"><stop offset="0" stop-color="#FFF8E8"/><stop offset="0.28" stop-color="#FFE3A6"/><stop offset="0.62" stop-color="#F3A847"/><stop offset="1" stop-color="var(--dawn)" stop-opacity="0.15"/></radialGradient>' +
        '<radialGradient id="' + id + 'core" cx="0.5" cy="0.8" r="0.6"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.7" stop-color="#FFF1CF" stop-opacity="0.9"/><stop offset="1" stop-color="#FFE0A0" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="' + id + 'smoke" gradientUnits="userSpaceOnUse" x1="0" y1="140" x2="0" y2="0"><stop offset="0" stop-color="var(--on-night)" stop-opacity="0.5"/><stop offset="1" stop-color="var(--on-night)" stop-opacity="0"/></linearGradient>' +
        '<linearGradient id="' + id + 'oil" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--dawn)" stop-opacity="0.04"/><stop offset="1" stop-color="var(--dawn)" stop-opacity="0.38"/></linearGradient>' +
        '<radialGradient id="' + id + 'spout" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFE2B0" stop-opacity="0.55"/><stop offset="0.5" stop-color="var(--dawn)" stop-opacity="0.18"/><stop offset="1" stop-color="var(--dawn)" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="' + id + 'body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--on-night)" stop-opacity="0.04"/><stop offset="1" stop-color="#FFD9A0" stop-opacity="0.16"/></linearGradient>' +
      '</defs>' +
      '<circle class="d-glow" cx="211" cy="168" r="78" fill="url(#' + id + 'glow)"/>' +
      '<g class="d-smoke-sway"><path class="d-smoke" d="M210 138C199 112 223 92 212 66C203 45 221 27 209 4" fill="none" stroke="url(#' + id + 'smoke)" stroke-width="1.1" stroke-linecap="round"/>' +
      '<path d="M212 128C221 108 203 90 214 72C222 58 208 44 216 28" fill="none" stroke="url(#' + id + 'smoke)" stroke-width="0.8" stroke-linecap="round" opacity="0.55"/></g>' +
      // the bowl: a faint night fill so the sky's clouds do not show through it, then a light warm wash
      '<path d="M28 214C30 246 76 266 120 266C160 266 192 244 200 206C152 226 64 232 28 214Z" fill="var(--night)" fill-opacity="0.36"/>' +
      '<path d="M28 214C56 196 150 192 206 200C152 226 64 232 28 214Z" fill="var(--night)" fill-opacity="0.22"/>' +
      '<path d="M28 214C30 246 76 266 120 266C160 266 192 244 200 206C152 226 64 232 28 214Z" fill="url(#' + id + 'body)"/>' +
      '<ellipse cx="119" cy="279" rx="30" ry="5.5" fill="var(--night)" fill-opacity="0.3"/>' +
      // a small warm light where the wick meets the spout
      '<circle class="d-glow" cx="201" cy="203" r="17" fill="url(#' + id + 'spout)"/>' +
      '<path d="M46 214C72 203 140 201 182 205C142 218 78 223 46 214Z" fill="url(#' + id + 'oil)"/>' +
      '<g class="d-lines">' +
        '<path class="d-line" d="M28 214C56 196 150 192 206 200C152 226 64 232 28 214Z"/>' +
        '<path class="d-line" d="M46 214C72 203 140 201 182 205C142 218 78 223 46 214Z" stroke-opacity="0.55"/>' +
        '<path class="d-line" d="M28 214C30 246 76 266 120 266C160 266 192 244 200 206"/>' +
        '<path class="d-line" d="M36 229C72 247 150 247 196 223" stroke-opacity="0.7"/>' +
        '<path class="d-line" d="M98 266L93 277M140 266L145 277"/>' +
        '<ellipse class="d-line" cx="119" cy="279" rx="30" ry="5.5"/>' +
        '<path class="d-line" d="M200 204L208 193" stroke-width="1.5"/>' +
      '</g>' + dots +
      '<g class="d-flame">' +
        '<path d="M209 194C199 190 196 177 200 166C203 156 207 148 209 138C212 148 218 157 220 168C222 180 218 191 209 194Z" fill="url(#' + id + 'fl)"/>' +
        '<path d="M209 192C205 189 204 182 206 176C207 171 208 167 209 162C211 168 213 172 213 177C214 184 213 190 209 192Z" fill="url(#' + id + 'core)"/>' +
      '</g>' +
      '</svg>';
  }

  function build(el) {
    if (el.__diya) return;
    el.__diya = true;
    el.innerHTML = markup('d' + (++uid));
    if (!el.closest('[data-loop]')) { el.setAttribute('data-loop', ''); if (NS.loops) NS.loops.watch(el.parentNode || document); }
  }
  function initAll() { var els = document.querySelectorAll('[data-diya]'); for (var i = 0; i < els.length; i++) build(els[i]); }
  NS.diya = { build: build };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll); else initAll();
})();
/* end of diya.js */
