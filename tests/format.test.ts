import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clockText, daysPhrase, feeLength, feeLengthShort, groupIndian, initials, keepTogether, meetingItems, meetingKeys,
  meetingsLine, meetingsShort, minutesShort, minutesText, NBSP, orderMeetings, rupees, timingsLine,
} from '../src/lib/format.ts';

const nb = (s: string) => s.replace(/&nbsp;/g, NBSP);

test('fees and lengths as today’s pages write them', () => {
  assert.equal(rupees(1500), '₹1,500');
  assert.equal(rupees(2100), '₹2,100');
  assert.equal(rupees(500), '₹500');
  assert.equal(rupees(150000), '₹1,50,000');
  assert.equal(groupIndian(12345678), '1,23,45,678');
  assert.throws(() => groupIndian(-1), RangeError);
  assert.throws(() => groupIndian(1.5), RangeError);
  assert.equal(minutesText(45), nb('45&nbsp;minutes'));
  assert.equal(minutesText(1), nb('1&nbsp;minute'));
  assert.equal(minutesShort(30), nb('30&nbsp;min'));
  assert.equal(feeLength(1500, 45), nb('₹1,500&nbsp;· 45&nbsp;minutes'));
  assert.equal(feeLengthShort(1100, 30), nb('₹1,100&nbsp;· 30&nbsp;min'));
});

test('ways to talk', () => {
  assert.deepEqual(orderMeetings(['in-person', 'phone']), ['phone', 'in-person']);
  assert.equal(meetingsLine(['phone', 'video', 'in-person']), 'Phone, video or in person');
  assert.equal(meetingsLine(['video', 'phone']), 'Phone or video');
  assert.equal(meetingsLine(['in-person']), 'In person');
  assert.equal(meetingsLine([]), '');
  assert.equal(meetingsShort(['phone', 'video', 'in-person']), nb('Phone&nbsp;· Video&nbsp;· In&nbsp;person'));
  assert.equal(meetingsShort(['phone', 'video']), nb('Phone&nbsp;· Video'));
  assert.equal(meetingKeys(['in-person', 'phone', 'video']), 'phone video in-person');
  assert.deepEqual(meetingItems(['video', 'phone']), [{ key: 'phone', label: 'Phone' }, { key: 'video', label: 'Video' }]);
});

test('the timings line', () => {
  assert.equal(timingsLine({ days: [1, 2, 3, 4, 5, 6], open: '10:00', close: '19:00' }), nb('Monday to Saturday, 10&nbsp;am to 7&nbsp;pm'));
  assert.equal(daysPhrase([0, 1, 2, 3, 4, 5, 6]), 'Every day');
  assert.equal(daysPhrase([1, 3, 5]), 'Monday, Wednesday and Friday');
  assert.equal(daysPhrase([2]), 'Tuesday');
  assert.equal(daysPhrase([6, 0]), 'Saturday and Sunday');
  assert.equal(daysPhrase([5, 6, 0]), 'Friday to Sunday');
  assert.equal(daysPhrase([1, 2, 3, 5]), 'Monday to Wednesday and Friday');
  assert.throws(() => daysPhrase([]), RangeError);
  assert.equal(clockText('10:30'), nb('10:30&nbsp;am'));
  assert.equal(clockText('12:00'), nb('12&nbsp;pm'));
  assert.equal(clockText('00:00'), nb('12&nbsp;am'));
  assert.equal(clockText('23:45'), nb('11:45&nbsp;pm'));
  assert.throws(() => clockText('9am'), RangeError);
});

test('names and numbers kept together', () => {
  assert.equal(keepTogether('+91 99999 99999'), nb('+91&nbsp;99999&nbsp;99999'));
  assert.equal(keepTogether('Sunita M.'), nb('Sunita&nbsp;M.'));
  assert.equal(initials('Sunita M.'), 'SM');
  assert.equal(initials(nb('Neha&nbsp;P.')), 'NP');
});

test('counts in words', async () => {
  const { numberWord } = await import('../src/lib/format.ts');
  assert.equal(numberWord(6, true), 'Six');
  assert.equal(numberWord(5, true), 'Five');
  assert.equal(numberWord(1, true), 'One');
  assert.equal(numberWord(2), 'two');
  assert.equal(numberWord(0), 'no');
  assert.equal(numberWord(0, true), 'No');
  assert.equal(numberWord(12), 'twelve');
  assert.equal(numberWord(13, true), '13');
  assert.throws(() => numberWord(-1), RangeError);
  assert.throws(() => numberWord(2.5), RangeError);
});
