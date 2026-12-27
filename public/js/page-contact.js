/* Genuine Astrologer — Contact: the envelope opens and the sheet comes out. Markup src/components/contact/ContactLetter.astro;
   styles css/page-contact.css. While the booking system keeps the messages, src/scripts/contact-form.ts sends them and this file
   only moves things. Otherwise nothing typed here is stored or sent by the website: Send opens WhatsApp (a new tab) or the visitor's own email app with the greeting and the message in it. With
   nothing written it opens the chat with the usual greeting, so an empty sheet is never an error. The words stay on the
   sheet afterwards. Scene through window.Scenes: once a visit, everything usable within a second. Classic script, no globals. */
(function () {
  'use strict';
  function q(s, r) { return (r || document).querySelector(s); }

  /* The scene: 1 the sealed envelope lies there · 2 its flap turns up and shows the night · 3 the sheet comes out */
  if (window.Scenes) window.Scenes.define('cl', function (el, tl) {
    var env = q('.cl-env', el);
    if (!env) return;
    tl.add(env, { opacity: [0, 1] }, { at: 0, dur: 130 });
    var turn = 'perspective(70rem) rotateX(';
    if (env.classList.contains('is-closed')) return;
    tl.add(q('.cl-env__flap', env), { visibility: ['visible', 'visible'], opacity: [1, 1, 1, 1, 1, 1, 0], transform: [turn + '0deg)', turn + '90deg)'] }, { at: 210, dur: 250, ease: 'in' });
    tl.add(q('.cl-env__open', env), { transform: [turn + '-90deg)', 'none'] }, { at: 460, dur: 300 });
    var sheet = q('.cl-sheet', env), inside = sheet.offsetHeight - q('.cl-env__front', env).offsetHeight * 0.34;      // as far down as hides it
    tl.add(sheet, { transform: ['translateY(' + Math.round(inside) + 'px)', 'none'] }, { at: 490, dur: 640 });
    tl.add([q('.cl-to', env), q('.cl-send', env)], { opacity: [0, 1] }, { at: 420, dur: 300, stagger: 60 });
  });

  /* The leaves and the waiting pen move only on screen, on a visible tab, and not when the device asks for less motion */
  function live() {
    var el = q('.cl'), still = window.matchMedia('(prefers-reduced-motion: reduce)'), seen = false;
    if (!el || !('IntersectionObserver' in window)) return;
    function set() { el.classList.toggle('is-live', seen && !still.matches && document.visibilityState === 'visible'); }
    new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; set(); }).observe(el);
    document.addEventListener('visibilitychange', set);
  }

  function form() {
    var f = q('form.cl-env'), text = f && q('.cl-text', f);
    if (!text) return;
    var hello = q('.cl-sheet__hello', f).textContent.trim(), wa = q('[data-send="whatsapp"]', f), mail = q('[data-send="email"]', f);
    function message() { var t = text.value.trim(); return t ? hello + '\n\n' + t : ''; }
    var keeps = f.hasAttribute('data-keeps');
    if (!keeps) f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!wa) { if (mail) mail.click(); return; }
      var m = message(), url = m ? 'https://wa.me/' + wa.getAttribute('data-number') + '?text=' + encodeURIComponent(m) : wa.getAttribute('data-empty');
      var w = window.open(url, '_blank');
      if (w) { try { w.opener = null; } catch (err) { /* already separate */ } } else window.location.href = url;      // a blocked new tab: here
    });
    // On a phone the keyboard takes half the screen: bring Send above it, as far as the first line may go up
    var view = window.visualViewport, send = q('[data-send="website"]', f) || wa || mail;
    if (view && send) view.addEventListener('resize', function () {
      if (document.activeElement !== text || window.innerWidth >= 960) return;
      var under = send.getBoundingClientRect().bottom + 12 - view.offsetTop - view.height, room = text.getBoundingClientRect().top - view.offsetTop - 84;
      if (under > 0 && room > 0) window.scrollBy(0, Math.min(under, room));
    });
    if (mail && !keeps) {
      var to = mail.getAttribute('href').split('?')[0];
      mail.addEventListener('click', function () {
        var m = message();
        mail.setAttribute('href', m ? to + '?subject=' + encodeURIComponent('A question for Vinay Verma') + '&body=' + encodeURIComponent(m) : to);
      });
    }
  }
  function init() { live(); form(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
