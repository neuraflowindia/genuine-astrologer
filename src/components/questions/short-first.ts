/* short-first.ts — the Questions page sets an answer's first sentence large ("No.", "English and Hindi.") and the rest
   under the fold of the paper. This splits an answer (trusted HTML from src/content/questions.json) into the two. An
   answer whose first sentence is long, or holds a link, is left whole: `lead` is then empty. */

export interface ShortFirst {
  lead: string;
  rest: string;
  /** how large it is set: a word ('word'), a few words ('brief') or a short sentence ('line') */
  size: 'word' | 'brief' | 'line';
}

const LONGEST = 56;
const BRIEF = 22;
const WORD = 5;

export function shortFirst(html: string): ShortFirst {
  const whole: ShortFirst = { lead: '', rest: html, size: 'line' };
  const m = /^([^<]*?[.!?])(?:(?:\s|&nbsp;)+(?=\S)|$)/.exec(html);
  if (!m) return whole;
  const lead = m[1]!;
  const letters = lead.replace(/&nbsp;/g, ' ').length;
  if (letters > LONGEST) return whole;
  return { lead, rest: html.slice(m[0].length), size: letters <= WORD ? 'word' : letters <= BRIEF ? 'brief' : 'line' };
}
