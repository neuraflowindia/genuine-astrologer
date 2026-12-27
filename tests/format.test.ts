import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bookAheadLines, byMeetings, capital, clockText, daysPhrase, feeText, groupIndian, initials, joinWords, keepTogether, meetingItems,
  meetingsLine, meetingWords, minutesShort, minutesText, NBSP, noticeText, orderMeetings, roundTheClock, rupees, shortQuote, timingsLine,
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
  assert.equal(feeText(1500, false), '₹1,500');
  assert.equal(feeText(1100, true), nb('from&nbsp;₹1,100'), 'its ways to talk cost different amounts');
});

test('a review as a letter holds it', () => {
  assert.equal(shortQuote('Very patient with my 100 questions 🙏'), 'Very patient with my 100 questions 🙏', 'short: as it was written');
  const long = Array.from({ length: 60 }, (_, i) => `w${i + 1},`).join(' ');
  assert.equal(shortQuote(long).split(' ').length, 45);
  assert.ok(shortQuote(long).endsWith('w45…'), 'cut after a word, without its comma');
  assert.equal(shortQuote('one two three', 2), 'one two…');
});

test('ways to talk', () => {
  assert.deepEqual(orderMeetings(['in-person', 'phone', 'chat']), ['chat', 'phone', 'in-person']);
  assert.equal(meetingsLine(['phone', 'video', 'chat']), 'Text chat, audio call or video call');
  assert.equal(meetingsLine(['video', 'phone']), 'Audio call or video call');
  assert.equal(meetingsLine(['in-person']), 'In person');
  assert.equal(meetingsLine([]), '');
  assert.equal(meetingWords(['video', 'chat'], 'full'), 'text chat on WhatsApp or video call on Google Meet');
  assert.equal(byMeetings(['in-person', 'phone', 'chat']), 'by text chat, audio call or in person');
  assert.equal(byMeetings(['phone']), 'by audio call');
  assert.equal(byMeetings(['video'], 'full'), 'by video call on Google Meet');
  assert.equal(byMeetings(['in-person']), 'in person');
  assert.equal(byMeetings([]), '');
  assert.deepEqual(meetingItems(['video', 'chat', 'phone']), [{ key: 'chat', label: 'Text chat' }, { key: 'phone', label: 'Audio call' }, { key: 'video', label: 'Video call' }]);
});

test('words joined, and a line’s first letter', () => {
  assert.equal(joinWords([], 'or'), '');
  assert.equal(joinWords(['a'], 'and'), 'a');
  assert.equal(joinWords(['a', 'b'], 'or'), 'a or b');
  assert.equal(joinWords(['a', 'b', 'c'], 'and'), 'a, b and c');
  assert.equal(capital('text chat'), 'Text chat');
  assert.equal(capital(''), '');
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
  assert.equal(clockText('00:00'), 'midnight');
  assert.equal(clockText('24:00'), 'midnight', 'a day’s end');
  assert.equal(clockText('00:30'), nb('12:30&nbsp;am'));
  assert.equal(clockText('23:45'), nb('11:45&nbsp;pm'));
  assert.throws(() => clockText('9am'), RangeError);
});

test('open day and night, and how far ahead to book', () => {
  const night = { start: '22:00', end: '06:00', notice_minutes: 1440 };
  const all = { days: [0, 1, 2, 3, 4, 5, 6], open: '00:00', close: '24:00', notice_minutes: 90, notice_bands: [night] };
  const day = { days: [1, 2, 3, 4, 5, 6], open: '10:00', close: '19:00', notice_minutes: 120, notice_bands: [night] };
  assert.equal(roundTheClock(all), true);
  assert.equal(roundTheClock({ ...all, close: '23:59' }), true, 'the last minute, as an older setting wrote it');
  assert.equal(roundTheClock(day), false);
  assert.equal(timingsLine(all), nb('24&nbsp;hours, every day'));
  assert.equal(timingsLine({ ...all, days: [1] }), nb('24&nbsp;hours, Monday'));
  assert.equal(noticeText(90), nb('90&nbsp;minutes'));
  assert.equal(noticeText(120), nb('2&nbsp;hours'));
  assert.equal(noticeText(60), nb('1&nbsp;hour'));
  const lines = (...said: string[]) => said.map(nb);
  assert.deepEqual(bookAheadLines(all), lines('By day, 6&nbsp;am to 10&nbsp;pm: book at least 90&nbsp;minutes ahead.', 'At night, 10&nbsp;pm to 6&nbsp;am: book at least 24&nbsp;hours ahead.'));
  assert.deepEqual(bookAheadLines(day), lines('Book at least 2&nbsp;hours ahead.'), 'no night hours: one notice');
  assert.deepEqual(bookAheadLines({ ...day, close: '23:00' }), lines('By day, 10&nbsp;am to 10&nbsp;pm: book at least 2&nbsp;hours ahead.', 'At night, 10&nbsp;pm to 6&nbsp;am: book at least 24&nbsp;hours ahead.'));
  assert.deepEqual(bookAheadLines({ ...all, notice_bands: [{ ...night, notice_minutes: 90 }] }), lines('Book at least 90&nbsp;minutes ahead.'), 'the same notice: not worth a word');
  assert.deepEqual(bookAheadLines({ ...all, notice_bands: [{ start: '13:00', end: '15:00', notice_minutes: 0 }] }), lines('Most times: book at least 90&nbsp;minutes ahead.', 'In between, 1&nbsp;pm to 3&nbsp;pm: book right up to the start.'));
  assert.deepEqual(bookAheadLines({ ...day, notice_bands: [{ start: '20:00', end: '22:00', notice_minutes: 60 }] }), lines('Book at least 2&nbsp;hours ahead.'), 'outside his hours');
  assert.deepEqual(bookAheadLines({ ...all, notice_minutes: 0, notice_bands: [] }), []);
});

test('names and numbers kept together', () => {
  assert.equal(keepTogether('+91 99999 99999'), nb('+91&nbsp;99999&nbsp;99999'));
  assert.equal(keepTogether('Sunita M.'), nb('Sunita&nbsp;M.'));
  assert.equal(initials('Sunita M.'), 'SM');
  assert.equal(initials(nb('Neha&nbsp;P.')), 'NP');
  assert.equal(initials('Pooja and Nikhil'), 'PN');
  assert.equal(initials('R. K. Gupta'), 'RG');
  assert.equal(initials('Meera'), 'M');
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
