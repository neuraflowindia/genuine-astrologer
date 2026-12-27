/* contact-form.ts — Contact's sheet while the booking system keeps the messages (components/contact/ContactLetter.astro; bundled by
   Astro). Three faces, one at a time:
     the letter     what it is about, the message, name, email and number; Send
     the code       six digits emailed to the address, so that the answer reaches the right person; the sixth confirms by itself
     received       it has reached him
   "Change email" goes back to the letter with every word kept. A lost answer is asked for again, never sent twice (the package).
   Fields are checked as Book's (rule 10.11): an error shows once a field has been used and left, goes the moment it is right,
   and a failed press marks each wrong field in a few words and moves focus to the first. */
import { aboutFrom, codeLine, codesUsedUp, LETTER_FIELDS, letterError, letterRefusal, letterRequest, letterStage, type LetterField } from '../lib/contact-form.ts';
import { createLetters, type Letters, type State } from './contact-package.ts';

type Field = HTMLInputElement | HTMLTextAreaElement;

function start(form: HTMLFormElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => form.querySelector(sel) as T;
  const field = (name: LetterField) => form.elements.namedItem(name) as Field;
  const code = form.elements.namedItem('code') as HTMLInputElement;
  const send = $<HTMLButtonElement>('[data-send="website"]');
  const label = $('[data-send-label]');
  const again = $<HTMLButtonElement>('[data-new-code]');
  const chat = form.querySelector<HTMLAnchorElement>('[data-send="whatsapp"]');
  const reach = form.dataset.reach || '';
  const letters = createLetters(form.dataset.installation || '', form.dataset.environment || '');
  const used = new Set<Field>();
  let letter: Letters;
  let leave = () => {};
  let shown = '';
  let sentTo = '';
  let acted = false;     // the visitor has pressed something since the page opened
  let read = '';         // the refusal of the last code, once another is being typed
  let tried = '';
  let short = '';        // pressed before all six digits were there

  function mark(el: Field, text: string) {
    const err = document.getElementById(`${el.id}-err`)!;
    err.textContent = text;
    err.hidden = !text;
    el.setAttribute('aria-invalid', String(!!text));
  }
  const errorOf = (el: Field) => letterError(el.name as LetterField, el.value);

  for (const el of LETTER_FIELDS.map(field)) {
    el.addEventListener('blur', () => { if (el.value) used.add(el); if (used.has(el) && el.value) mark(el, errorOf(el)); });
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true') mark(el, errorOf(el)); });
  }

  function draw() {
    const s: State = letter.getSnapshot();
    const stage = letterStage(s);
    form.dataset.stage = stage;
    form.querySelectorAll<HTMLElement>('[data-face]').forEach((face) => { face.hidden = face.dataset.face !== stage; });
    send.hidden = stage === 'received';
    if (chat) chat.hidden = stage === 'received';
    send.classList.toggle('is-loading', s.busy);
    send.toggleAttribute('aria-busy', s.busy);
    label.textContent = stage === 'code' ? 'Confirm' : 'Send';
    again.hidden = codesUsedUp(s);
    again.setAttribute('aria-disabled', String(s.busy || s.resendWait > 0));
    again.textContent = s.resendWait > 0 ? `New code in ${s.resendWait} s` : 'Send a new code';
    if (s.busy) read = '';
    if (stage === 'code') mark(code, short || codeLine(s, reach, read));
    const line = stage === 'write' ? letterRefusal(s.error, reach) : '';
    const problem = $('[data-problem]');
    problem.textContent = line;
    problem.hidden = !line;
    if (stage !== shown) {
      const first = !shown;
      shown = stage;
      if (stage === 'code') $('[data-sent-to]').textContent = sentTo ? `to ${sentTo}` : 'you';
      if (!first) $(stage === 'write' ? '[name="email"]' : stage === 'code' ? '[name="code"]' : '[data-face="received"]').focus();
    }
  }
  function open() {
    leave();
    letter = letters.open();
    const off = letter.subscribe(draw);
    const stop = letter.start();
    leave = () => { off(); stop(); };
    draw();
  }
  function startAgain() {
    try { letters.forget(); } catch { /* a reference that cannot be read is not this tab's to use either */ }
    code.value = tried = '';
    open();
  }

  async function press() {
    const s = letter.getSnapshot();
    if (s.busy) return;
    acted = true;
    if (letterStage(s) === 'code') {
      short = codesUsedUp(s) || s.expired || code.value.length === 6 ? '' : 'Enter all 6 digits.';
      if (short || codesUsedUp(s) || s.expired) { draw(); code.focus(); return; }
      await letter.verify(code.value);
      if (letterStage(letter.getSnapshot()) === 'code') { code.select(); code.focus(); }
      return;
    }
    const bad = LETTER_FIELDS.map(field).filter((el) => { used.add(el); const text = errorOf(el); mark(el, text); return !!text; });
    if (bad.length) { bad[0].focus(); return; }
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    sentTo = values.email.trim();
    // after a lost answer the same letter is asked about again; a changed one is a new letter
    if (s.started && s.retry && !changed) { await letter.retryRequest(); return; }
    if (s.started) startAgain();
    changed = false;
    await letter.submit(letterRequest({ about: values.about, message: values.message, name: values.name, email: values.email, phone: values.phone }));
  }
  let changed = false;
  form.addEventListener('input', (e) => { if (e.target !== code) changed = true; });
  form.addEventListener('submit', (e) => { e.preventDefault(); void press(); });
  code.addEventListener('input', () => {
    const digits = code.value.replace(/\D/g, '').slice(0, 6);     // "123 456" as it is copied from the email
    if (digits !== code.value) code.value = digits;
    read = letter.getSnapshot().error;
    short = '';
    if (digits.length < 6) tried = '';
    if (digits.length < 6 || digits === tried) { draw(); return; }
    tried = digits;
    void press();
  });
  again.addEventListener('click', () => {
    if (again.getAttribute('aria-disabled') === 'true') return;
    code.value = tried = '';
    void letter.resend().then(() => code.focus());
  });
  $('[data-change-email]').addEventListener('click', startAgain);
  $('[data-another]').addEventListener('click', () => { field('message').value = ''; startAgain(); field('message').focus(); });

  // the text the visitor has written goes along when he would rather send it on WhatsApp
  chat?.addEventListener('click', () => {
    const text = field('message').value.trim();
    chat.href = text ? `https://wa.me/${chat.dataset.number}?text=${encodeURIComponent(`${$('.cl-sheet__hello').textContent!.trim()}\n\n${text}`)}` : chat.dataset.empty!;
  });

  // a link can say what it is about (/contact/#complaint)
  const choose = () => { $<HTMLInputElement>(`[name="about"][value="${aboutFrom(location.hash.slice(1))}"]`).checked = true; };
  if (location.hash) choose();
  window.addEventListener('hashchange', choose);
  // a letter received before this page was opened makes room for the next one; one confirmed here says so, reloaded or not
  open();
  const received = letter!.subscribe(() => { if (!acted && letterStage(letter.getSnapshot()) === 'received') { received(); startAgain(); } });
}

const form = document.querySelector<HTMLFormElement>('form.cl-env[data-keeps]');
if (form) start(form);
