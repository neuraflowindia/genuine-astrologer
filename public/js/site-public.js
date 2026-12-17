/* Genuine Astrologer — the public settings for the page scripts (replaces js/settings.js and js/switches.js, chunk 04).
   The server draws every switch already: a part that is off is never sent, and links and wording arrive final.
   This only hands the page scripts the same values they read before, from the block the server writes into
   every page: <script type="application/json" id="site-public"> (public values only; src/lib/site-state.ts).
     window.SITE            the details, the booking rules, the WhatsApp lines (today's shape)
     window.SITE_FEATURES   the switches (today's shape: readings, formats, fees, whatsapp, booking, …)
   and, as js/switches.js did, marks <html data-switches="ready"> and sends `switches:applied`.
   Classic script; loaded first, with <script defer>. */
(function () {
  'use strict';
  var S = { features: {} };
  try {
    var el = document.getElementById('site-public');
    if (el) S = JSON.parse(el.textContent || '{}');
  } catch (e) { /* a broken block: every switch reads as on, as before */ }
  window.SITE = S;
  window.SITE_FEATURES = S.features || {};
  function ready() {
    document.documentElement.setAttribute('data-switches', 'ready');
    document.dispatchEvent(new CustomEvent('switches:applied', { detail: window.SITE_FEATURES }));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
