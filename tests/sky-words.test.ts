import test from 'node:test';
import assert from 'node:assert/strict';
import { skyOn } from '../src/lib/sky-places.ts';
import { birthLines, dateTrouble, dateWords, placeWords, RASHIS, todayInIndia } from '../src/lib/sky-words.ts';

test('a place is named in Hindi words with the English sign, and both signs on a day of change', () => {
  assert.deepEqual(placeWords({ rashis: [3] }), { rashi: 'Kark', english: 'Cancer' });
  assert.deepEqual(placeWords({ rashis: [3, 4] }), { rashi: 'Kark or Singh', english: '' });
  assert.equal(RASHIS.length, 12);
});

test('a birth date gives the rashi of the Moon', () => {
  assert.equal(dateWords('1986-04-12'), '12 April 1986');
  const { title, line } = birthLines('1986-04-13', skyOn('1986-04-13'));
  assert.equal(title, 'Your rashi is Vrishabh (Taurus)');
  assert.equal(line, 'The Moon stood there on 13 April 1986.');
});

test('a day on which the Moon changed rashi is never guessed', () => {
  const { title, line } = birthLines('1990-01-02', [{ graha: 'moon', longitude: 1, rashis: [11, 0] }]);
  assert.equal(title, 'Your rashi is Meen or Mesh');
  assert.equal(line, 'The Moon moved between them on 2 January 1990. Your birth time decides.');
});

test('today is an Indian day, and dates outside 1900 to today are refused', () => {
  const today = todayInIndia(new Date('2026-12-24T19:00:00Z'));
  assert.equal(today, '2026-12-25');
  assert.equal(dateTrouble('1986-04-12', false, today), '');
  assert.equal(dateTrouble('2026-12-25', false, today), '');
  assert.equal(dateTrouble('2026-12-26', false, today), 'Enter a date from 1900 to today.');
  assert.equal(dateTrouble('1899-12-31', false, today), 'Enter a date from 1900 to today.');
  assert.equal(dateTrouble('', true, today), 'Enter the day, month and year.');
  assert.equal(dateTrouble('', false, today), '');
  assert.equal(dateTrouble('0019-04-12', false), 'Enter a date from 1900 to today.');
});
