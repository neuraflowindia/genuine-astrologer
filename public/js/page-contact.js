/* Genuine Astrologer — Contact (/contact/): its three scenes, the office details from settings, and the short form
   (05-other-pages.md §7). Owner: page builder D. Markup pages/contact/; styles css/page-contact.css.
   The form is a real, working path that stores and sends nothing itself: Send checks the fields, lays the message out in
   blocks (opening line, blank line, the message, blank line, one fact per line) and opens WhatsApp (a new tab on laptops)
   or the visitor's own email app with it ready; a calm note and a "Copy message" button follow, in case nothing opened.
   Contact details only from window.SITE (js/settings.js); switches from window.SITE_FEATURES (js/switches.js, which has
   already run). Scenes via window.Scenes; words readable by 600 ms, the ways usable by 1,000 ms, fields usable at once
   (opacity only). Classic script, no globals. */
(function () {
  'use strict';
  var SITE = window.SITE || {}, F = window.SITE_FEATURES || SITE.features || {};
  function on(k) { return F[k] !== false; }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function shown(list) { return list.filter(function (n) { return n && !n.closest('[hidden]'); }); }
  function rise(px) { return ['translateY(' + px + 'px)', 'none']; }

  /* ---------- scenes ---------- */
  var Sc = window.Scenes;
  if (Sc) {
    /* 1. First screen (1.8 s): W the words · 1 the photograph eases back · 2 the night card rises, WhatsApp, Call and Email
       arriving in that order · 3 the light catches the seal (a warm bloom swells once over the photograph's own wax seal,
       then rests as a faint glow). */
    Sc.define('ct-top', function (el, tl, ctx) {
      tl.add(q('.ct-h1', el), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 0, dur: 450 });
      tl.add(q('.ct-top__twin', el), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 100, dur: 400 });
      tl.add(q('.ct-top__lede', el), { opacity: [0, 1], transform: rise(ctx.px(12)) }, { at: 180, dur: 420 });
      tl.add(q('.ct-letter', el), { opacity: [0, 1] }, { at: 0, dur: 500, ease: 'soft' });
      tl.add(q('.ct-letter picture', el), { transform: ['scale(1.05)', 'none'] }, { at: 0, dur: 1600, ease: 'soft' });
      tl.add(q('.ct-card', el), { opacity: [0, 1], transform: rise(ctx.px(24)) }, { at: 160, dur: 600 });
      tl.add(shown(qa('.ct-way', el)), { opacity: [0, 1], transform: rise(ctx.px(10)) }, { at: 240, dur: 420, stagger: 80 });
      tl.add(q('.ct-timings', el), { opacity: [0, 1] }, { at: 460, dur: 400 });
      tl.add(q('.ct-letter__bloom', el), { opacity: [0, 1, 0.4], transform: ['scale(0.6)', 'none'] }, { at: 800, dur: 1000 });
      tl.add(q('.ct-letter__glint', el), { opacity: [0, 1, 0.45], transform: ['scale(0.5)', 'none'] }, { at: 950, dur: 850 });
    });

    /* 2. Send a message (about 0.9 s): the heading and line · the fields arrive in reading order, 70 ms apart. */
    Sc.define('ct-msg', function (el, tl, ctx) {
      tl.add([q('.ct-msg__head h2', el), q('.ct-msg__line', el)], { opacity: [0, 1] }, { at: 0, dur: 500, stagger: 60 });
      tl.add(q('.ct-msg__still', el), { opacity: [0, 1] }, { at: 200, dur: 700 });
      tl.add(shown(qa('.ct-form > [data-sc-hide]', el)), { opacity: [0, 1], transform: rise(ctx.px(10)) }, { at: 0, dur: 420, stagger: 70 });
    });

    /* 3. Visiting (about 0.9 s): the heading · the address set down line by line, like an envelope being addressed ·
       the legal lines fade in with the last. */
    Sc.define('ct-visit', function (el, tl) {
      var visiting = q('.ct-visit__in-person', el);
      var lines = [];
      if (visiting && !visiting.hidden) {
        tl.add(q('#contact-visit-title', el), { opacity: [0, 1] }, { at: 0, dur: 450 });
        lines = shown(qa('.ct-visit__line, .ct-address__l, .ct-visit__map, .ct-visit__book', el));
        tl.add(lines, { opacity: [0, 1], transform: ['translateX(8px)', 'none'] }, { at: 200, dur: 420, stagger: 120 });
      }
      var last = lines.length ? 200 + (lines.length - 1) * 120 : 0;
      tl.add(q('.ct-runs', el), { opacity: [0, 1] }, { at: last, dur: 450 });
      // the colony's map comes up with the last line, then its one saffron point is set down
      tl.add(q('.ct-map', el), { opacity: [0, 1] }, { at: last, dur: 600 });
      tl.add(q('.ct-map__here', el), { opacity: [0, 1], transform: ['scale(0.4)', 'none'] }, { at: last + 450, dur: 500 });
    });
  }

  /* ---------- the office (area level only), from settings ---------- */
  function office() {
    var o = SITE.office || {};
    qa('[data-office]').forEach(function (el) {
      var k = el.getAttribute('data-office');
      var v = k === 'full' ? [o.line1, o.line2].filter(Boolean).join(', ') : o[k];
      if (v) el.textContent = v;
    });
    var m = q('[data-maps]');
    if (m && o.mapsQuery) m.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(o.mapsQuery);
  }

  /* With in-person readings off, "Business details" becomes the section's heading (h2). */
  function visitHeading() {
    if (!(F.formats && F.formats['in-person'] === false)) return;
    var h3 = document.getElementById('contact-runs-title'), sec = document.getElementById('contact-visit');
    if (!h3 || !sec) return;
    var h2 = document.createElement('h2');
    h2.className = h3.className + ' t-h2'; h2.id = h3.id; h2.textContent = h3.textContent;
    h3.parentNode.replaceChild(h2, h3);
    sec.setAttribute('aria-labelledby', h2.id);
  }

  /* ---------- the form ---------- */
  function form() {
    var f = document.getElementById('ct-form');
    if (!f || f.closest('[hidden]')) return;
    var nameEl = f.elements.namedItem('name'), msgEl = f.elements.namedItem('message'), sel = f.elements.namedItem('reading');
    var btn = q('.ct-send__btn', f), label = q('.btn__label', btn), useEl = q('.ct-send__icon use', btn);
    var status = document.getElementById('ct-status'), copyBtn = q('.ct-sent__copy', f), copyLabel = q('.btn__label', copyBtn), copyIcon = q('.icon', copyBtn);
    var wa = on('whatsapp'), lastText = '';

    // Readings that are switched off leave the list
    qa('option', sel).forEach(function (o) { if (o.value && F.readings && F.readings[o.value] === false) o.parentNode.removeChild(o); });

    function by() {
      if (!wa) return 'email';
      var r = q('input[name="by"]:checked', f);
      return r ? r.value : 'whatsapp';
    }
    function syncButton() {
      var email = by() === 'email';
      label.textContent = email ? 'Send by email' : 'Send on WhatsApp';
      if (useEl) useEl.setAttribute('href', email ? '#i-envelope-simple' : '#i-whatsapp-logo');
    }
    f.addEventListener('change', function (e) { if (e.target && e.target.name === 'by') syncButton(); });
    syncButton();

    // Known already: arriving from a reading's page, that reading is chosen (the visitor can still change it)
    try {
      var from = document.referrer ? new URL(document.referrer) : null;
      var slug = from && from.origin === location.origin && (/^\/readings\/([a-z-]+)\/?$/.exec(from.pathname) || [])[1];
      if (slug && !sel.value && q('option[value="' + slug + '"]', sel)) sel.value = slug;
    } catch (err) { /* no referrer to read */ }

    function ok(el) {
      var v = el.value.trim();
      return el === msgEl ? v.length >= 10 : v.length > 0;
    }
    function mark(el) {
      var good = ok(el), err = document.getElementById(el.id + '-err');
      el.setAttribute('aria-invalid', good ? 'false' : 'true');
      if (err) {
        err.hidden = good;
        if (el === msgEl && !good) err.lastElementChild.textContent = el.value.trim() ? 'Please write a little more.' : el.getAttribute('data-error');
      }
      return good;
    }
    // Errors only after the visitor has typed in a field and left it, or tried to send (then they clear as fixed)
    [nameEl, msgEl].forEach(function (el) {
      el.addEventListener('input', function () { el.__dirty = true; if (el.getAttribute('aria-invalid') === 'true') mark(el); });
      el.addEventListener('blur', function () { if (el.__dirty) mark(el); });
    });
    // Enter in the name field moves on to the message (and never fires while Hindi is still being composed)
    nameEl.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (e.isComposing || e.keyCode === 229) return;
      msgEl.focus();
    });

    function compose() {
      var opt = sel.options[sel.selectedIndex], reading = opt && opt.value ? (opt.getAttribute('data-name') || opt.textContent) : '';
      var text = 'Namaste Vinay ji,\n\n' + msgEl.value.trim() + '\n\nName: ' + nameEl.value.trim() + '\nAbout: ' + (reading || 'Not sure yet');
      return { text: text, subject: 'Question for Vinay: ' + (reading || 'a reading') };
    }
    function say(t) {
      status.textContent = '';
      setTimeout(function () { status.textContent = t; }, 60);   // a fresh change, so it is announced again
      copyBtn.hidden = false;
      copyLabel.textContent = 'Copy message';
      if (copyIcon) copyIcon.style.display = 'none';
    }

    f.addEventListener('submit', function (e) {
      e.preventDefault();
      // A failed Send: each wrong field shows its few words under its label; focus goes to the first (its error is read with it)
      var bad = [nameEl, msgEl].filter(function (el) { return !mark(el); });
      if (bad.length) { bad[0].focus(); return; }
      var m = compose();
      lastText = m.text;
      if (by() === 'email') {
        window.location.href = 'mailto:' + (SITE.email || '') + '?subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(m.text);
        say('Your email app is opening with your message ready to send.');
      } else {
        var url = 'https://wa.me/' + (SITE.whatsapp || '') + '?text=' + encodeURIComponent(m.text);
        var w = null;
        try { w = window.open(url, '_blank'); } catch (err) { w = null; }
        if (w) { try { w.opener = null; } catch (err2) { /* already separate */ } } else { window.location.href = url; }
        say('WhatsApp is opening with your message. Tap send there to deliver it.');
      }
    });

    copyBtn.addEventListener('click', function () {
      if (!lastText) return;
      function done() { copyLabel.textContent = 'Copied'; if (copyIcon) copyIcon.style.display = ''; }
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = lastText; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); done(); } catch (err) { /* nothing more to do */ }
        document.body.removeChild(ta);
        copyBtn.focus();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(lastText).then(done, fallback);
      else fallback();
    });
  }

  /* The map's living layer: its point breathes only on screen, on a visible tab, after the section's scene */
  function liveMap() {
    var m = q('.ct-map'), sec = m && m.closest('[data-scene]');
    if (!m || !sec) return;
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)'), started = sec.classList.contains('sc-done'), seen = false;
    function upd() { m.classList.toggle('is-live', started && seen && document.visibilityState === 'visible' && !mq.matches); }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; }); upd(); }).observe(m);
    else seen = true;
    sec.addEventListener('scene:done', function () { started = true; upd(); });
    document.addEventListener('visibilitychange', upd);
  }

  function init() { office(); visitHeading(); form(); liveMap(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
