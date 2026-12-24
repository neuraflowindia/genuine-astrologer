/* The lines of Reviews (src/lib/letter-rows.ts): full from end to end, whatever the number of letters. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { letterRows, rowsNote } from '../src/lib/letter-rows.ts';

test('every line is full, no letter is split over two lines', () => {
  for (const cols of [2, 3, 4]) {
    for (let count = 1; count <= 60; count++) {
      const { wide, end } = letterRows(count, cols);
      const widths = [...Array.from({ length: count }, (_, i) => (i === 0 || wide.includes(i) ? 2 : 1)), end];
      let at = 0;
      for (const w of widths) { assert.ok(at + w <= cols, `${count} letters in ${cols} columns`); at = (at + w) % cols; }
      assert.equal(at, 0, `${count} letters in ${cols} columns end on a full line`);
    }
  }
});

test('today’s twenty-two letters', () => {
  assert.deepEqual(letterRows(22, 4), { wide: [8, 15, 21], end: 2 });
  assert.equal(rowsNote(22), '4:8.15.21/2 3:/1 2:/1');
  assert.deepEqual(letterRows(0, 4), { wide: [], end: 1 });
});
