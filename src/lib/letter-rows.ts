/* letter-rows.ts — Reviews: how the letters fill the lines, so that every line is full from end to end.
   The first letter is as wide as two, the invitation closes the last line, and as many letters as needed are two wide. */

export interface LetterRows {
  /** the letters two columns wide, counted from 0 (the first letter, always wide, is not in it) */
  wide: number[];
  /** the invitation's width in columns */
  end: number;
}

function lay(count: number, cols: number, end: number): number[] | null {
  const cells = 2 + (count - 1) + end;
  const need = (cols - (cells % cols)) % cols;
  const last = (cells + need) / cols - 1;
  const rows = new Set<number>();
  for (let k = 0; k < need; k++) {                    // from the last line upwards, evenly spread
    let row = Math.round(last - (k * last) / need);
    while (rows.has(row)) row--;
    if (row < 0) return null;
    rows.add(row);
  }
  const wide: number[] = [];
  let next = 1;
  for (let row = 0; row <= last; row++) {
    const free = cols - (row === 0 ? 2 : 0) - (row === last ? end : 0);
    if (free < (rows.has(row) ? 2 : 0)) return null;
    if (rows.has(row)) wide.push(next + (free > 2 ? 1 : 0));
    next += free - (rows.has(row) ? 1 : 0);
  }
  return next === count ? wide : null;
}

export function letterRows(count: number, cols: number): LetterRows {
  if (count < 1 || cols < 2) return { wide: [], end: 1 };
  for (const end of cols === 4 ? [2, 1, 3, 4] : cols === 3 ? [1, 2, 3] : [1, 2]) {
    const wide = lay(count, cols, end);
    if (wide && (cols > 2 || wide.length === 0)) return { wide, end };
  }
  return { wide: [], end: cols };
}

/** the same for four, three and two columns, as the script reads it: "4:8.15.21/2 3:/1 2:/1" */
export const rowsNote = (count: number): string =>
  [4, 3, 2].map((cols) => { const r = letterRows(count, cols); return `${cols}:${r.wide.join('.')}/${r.end}`; }).join(' ');
