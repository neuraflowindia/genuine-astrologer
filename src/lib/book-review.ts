/* book-review.ts — the review on Book's last step: everything the visitor chose, each fact once, in as few rows as there
   are places to change it (`step`, the step its "Change" opens). public/js/page-book.js draws the rows. */
import { birthText, dateText, type Answers } from './book-request.ts';

export interface ReviewLine {
  /** drawn strong */
  lead: string;
  rest: string;
}
export interface ReviewRow {
  step: 1 | 2 | 3 | 4;
  /** heard by screen readers, and what its Change button changes */
  label: string;
  lines: ReviewLine[];
}

/** What the page has already worded: the reading and its length, the way to talk, the time, the number as it was typed. */
export interface Worded {
  reading: string;
  length: string;
  /** "Video call on Google Meet" */
  way: string;
  /** "Monday 28 December, 7:30 am" */
  when: string;
  /** the visitor's own time; "" in India */
  own: string;
  phone: string;
}

const line = (lead: string, ...rest: string[]): ReviewLine => ({ lead, rest: rest.filter(Boolean).join(', ') });

function person(a: Answers, w: Worded): ReviewLine[] {
  const contact = line('', w.phone, a.email);
  if (!a.other) return [line(a.name), contact];
  const who = a.reading?.asks === 'family' ? 'your child' : a.other.minor ? 'under 18' : '';
  return [line(a.other.name, who), line('', `Booked by ${a.name}`), contact];
}

/** "Born 12 Apr 1990" and the rest */
function born(b: NonNullable<Answers['birth']>): ReviewLine {
  const [first, ...rest] = birthText(b).split(', ');
  return line(`Born ${first}`, ...rest);
}

function about(a: Answers): ReviewLine[] {
  const lines: ReviewLine[] = [];
  if (a.occasion) lines.push(line(a.occasion.what), line('', `${dateText(a.occasion.from)} to ${dateText(a.occasion.to)}`, a.occasion.city));
  if (a.question) lines.push(line('', a.question.text), line('', a.question.city));
  if (a.birth) lines.push(a.birth.date ? born(a.birth) : line('', birthText(a.birth)));
  for (const p of a.pair ?? []) lines.push(line(p.name, `born ${birthText(p)}`));
  for (const m of a.family) lines.push(line(m.name, m.minor ? 'under 18' : '', `born ${birthText(m)}`));
  if (a.notes) lines.push(line('', `Note: ${a.notes}`));
  return lines.filter((l) => l.lead || l.rest);
}

export function reviewRows(a: Answers, w: Worded): ReviewRow[] {
  const rows: ReviewRow[] = [
    { step: 1, label: 'Your reading', lines: [line(w.reading, w.length), line('', w.way, a.language)] },
    { step: 2, label: 'Day and time', lines: [line(w.when), line('', w.own)] },
    { step: 3, label: 'Your details', lines: person(a, w) },
    { step: 4, label: a.question ? 'Your question' : a.occasion ? 'The occasion' : a.birth || a.pair ? 'Birth details' : 'Your note', lines: about(a) },
  ];
  return rows.map((r) => ({ ...r, lines: r.lines.filter((l) => l.lead || l.rest) })).filter((r) => r.lines.length);
}
