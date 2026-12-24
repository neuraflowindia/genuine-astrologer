/* home-sky.ts — the sky wheel's birth date (components/home/Sky.astro). A date that is entered whole sends the nine
   grahas along their orbits, the short way round, to where they stood that day; the lines under the wheel and the places
   beside it are written again, and are shown (.has-date). Clearing the field brings back the sky of the moment.
   The astronomy (lib/sky-places.ts) is fetched only when the field is first used; the date never leaves this browser.
   It is kept for this tab only, so the Book page can fill it in (js/page-book.js). */
import type { Graha, Place } from '../lib/sky-places.ts';
import { birthLines, dateTrouble, placeWords } from '../lib/sky-words.ts';

const KEPT = 'ga:birth-date';
const sky = document.getElementById('sky');
const field = sky?.querySelector<HTMLInputElement>('#sky-date');

if (sky && field) {
  const find = <T extends HTMLElement>(selector: string) => sky.querySelector<T>(selector)!;
  const answer = find('.sky__answer');
  const title = find('[data-sky-title]');
  const note = find('[data-sky-note]');
  const trouble = find('#sky-date-err');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ring = [[...sky.querySelectorAll('.wheel__segment')], [...sky.querySelectorAll('.wheel__name')]];
  const balls = [...sky.querySelectorAll<HTMLElement>('.graha')].map((el) => ({
    el,
    graha: el.dataset.graha as Graha,
    row: find(`.sky__place[data-graha="${el.dataset.graha}"]`),
    turn: parseFloat(el.style.getPropertyValue('--turn')),
  }));
  const wordsOf = (row: HTMLElement) => ['[data-sky-rashi]', '[data-sky-english]'].map((part) => row.querySelector(part)!);
  const now = {
    title: title.textContent!,
    turns: balls.map((b) => b.turn),
    places: balls.map((b) => wordsOf(b.row).map((part) => part.textContent)),
  };
  /* The order they set out in: the Moon first, then outward. */
  const ORDER: Graha[] = ['moon', 'mercury', 'venus', 'sun', 'mars', 'jupiter', 'saturn', 'rahu', 'ketu'];
  let shown = '';
  let run = 0;
  let arrival = 0;

  function say(words: string, line: string) {
    title.textContent = words;
    note.textContent = line;
    note.hidden = !line;
  }
  function complain(message: string) {
    trouble.textContent = message;
    trouble.hidden = !message;
    field!.setAttribute('aria-invalid', String(!!message));
  }
  /** Lights the visitor's rashi on the ring, the one the Moon stood in (none for the sky of the moment). */
  function light(rashis: number[]) {
    for (const parts of ring) parts.forEach((part, i) => part.classList.toggle('is-moon', rashis.includes(i)));
  }
  /** Sends every graha to its new angle; returns when the last one arrives (milliseconds from now). */
  function travel(turns: number[]): number {
    let last = 0;
    balls.forEach((ball, i) => {
      const way = ((((turns[i] - ball.turn) % 360) + 540) % 360) - 180;
      const time = Math.round(900 + (Math.abs(way) / 180) * 700);
      const wait = 160 + ORDER.indexOf(ball.graha) * 70;
      ball.turn += way;
      ball.el.style.setProperty('--time', `${time}ms`);
      ball.el.style.setProperty('--wait', `${wait}ms`);
      ball.el.style.setProperty('--turn', `${ball.turn.toFixed(2)}deg`);
      last = Math.max(last, time + wait);
    });
    return still.matches ? 0 : last;
  }
  function settle(after: number, rashis: number[]) {
    clearTimeout(arrival);
    light([]);
    sky!.classList.add('is-travelling');
    arrival = window.setTimeout(() => { sky!.classList.remove('is-travelling'); light(rashis); }, after);
  }
  function place(words: (string | null)[][]) {
    balls.forEach((ball, i) => wordsOf(ball.row).forEach((part, j) => { part.textContent = words[i][j]; }));
  }

  /** Where the answer lies below the screen's edge, the page moves just far enough to show it with the whole wheel. */
  function bringAnswer(mine: number) {
    window.setTimeout(() => {
      if (mine === run) answer.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
    }, 350);
  }

  function backToNow() {
    shown = '';
    run++;
    sky!.classList.remove('has-date');
    complain('');
    say(now.title, '');
    place(now.places);
    settle(travel(now.turns), []);
    try { sessionStorage.removeItem(KEPT); } catch { /* private window: nothing was kept */ }
  }

  async function show(date: string, asked = true) {
    if (date === shown) return;
    shown = date;
    const mine = ++run;
    complain('');
    let places: Place[];
    try {
      places = (await import('../lib/sky-places.ts')).skyOn(date);
    } catch {
      if (mine === run) { shown = ''; complain('The sky didn’t load. Check your connection and enter the date again.'); }
      return;
    }
    if (mine !== run) return;
    try { sessionStorage.setItem(KEPT, date); } catch { /* private window: Book starts empty */ }
    const by = new Map(places.map((p) => [p.graha, p]));
    place(balls.map((ball) => Object.values(placeWords(by.get(ball.graha)!))));
    const { title: words, line } = birthLines(date, places);
    say(words, line);
    sky!.classList.add('has-date');
    if (asked) bringAnswer(mine);
    settle(travel(balls.map((ball) => -by.get(ball.graha)!.longitude)), by.get('moon')!.rashis);
  }

  /* While a year is being typed the field already holds dates such as 0019: only a date that can be a birth date counts. */
  field.addEventListener('input', () => {
    if (!field.value) return;
    if (!dateTrouble(field.value, false)) void show(field.value);
  });
  field.addEventListener('focus', () => { void import('../lib/sky-places.ts').catch(() => { /* asked for again with the date */ }); }, { once: true });
  field.addEventListener('blur', () => {
    const message = dateTrouble(field.value, field.validity.badInput);
    if (message) complain(message);
    else if (!field.value && shown) backToNow();
    else if (!field.value) complain('');
  });
  find<HTMLFormElement>('[data-sky-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    field.blur();
  });

  /* A line of the list and its graha on the wheel light up together, whichever is pointed at or tapped. */
  const point = (graha: string | undefined) => balls.forEach((ball) => {
    for (const el of [ball.el, ball.row]) el.classList.toggle('is-pointed', ball.graha === graha);
  });
  const over = (event: Event) => point((event.target as Element).closest<HTMLElement>('.graha__up, .sky__place')?.closest<HTMLElement>('[data-graha]')?.dataset.graha);
  sky.addEventListener('pointerover', (event) => { if (event.pointerType === 'mouse') over(event); });
  sky.addEventListener('pointerleave', () => point(undefined));
  sky.addEventListener('click', over);

  /* Back on this page in the same tab: the date that was entered is still in the field, or was kept. */
  let kept = field.value;
  try { kept ||= sessionStorage.getItem(KEPT) ?? ''; } catch { /* nothing kept */ }
  if (kept && !dateTrouble(kept, false)) { field.value = kept; void show(kept, false); }
}
