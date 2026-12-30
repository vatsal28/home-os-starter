'use strict';
// iCal text to events: repeats, exceptions, whole days and time zones, in three homes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PLACES } = require('./home');
const { expandCalendar, wallToMs } = require('../server/calendar/expand'), { expand } = require('../server/calendar');
const cal = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...events.flatMap(e => Array.isArray(e) ? e : ['BEGIN:VEVENT', ...e.split('\n'), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const read = (text, from, to, timeZone = 'Europe/Dublin') => expandCalendar(text, { from: Date.parse(from), to: Date.parse(to), timeZone }).events.sort((a, b) => a.start < b.start ? -1 : 1);
const starts = list => list.map(e => e.start.replace('.000Z', 'Z'));

test('one event, with its place, in UTC, in a named zone and without a zone', () => {
  const text = cal('UID:1\nDTSTART:20261203T183000Z\nDTEND:20261203T193000Z\nSUMMARY:Yoga\\, late\nLOCATION:Studio', 'UID:2\nDTSTART;TZID=America/New_York:20261203T183000\nDURATION:PT45M\nSUMMARY:Call', 'UID:3\nDTSTART:20261203T080000\nDTEND:20261203T090000\nSUMMARY:Run');
  const l = read(text, '2026-12-01', '2027-01-01', 'Asia/Kolkata');
  assert.deepEqual(l.map(e => [e.summary, e.start, e.end]), [['Run', '2026-12-03T02:30:00.000Z', '2026-12-03T03:30:00.000Z'], ['Yoga, late', '2026-12-03T18:30:00.000Z', '2026-12-03T19:30:00.000Z'], ['Call', '2026-12-03T23:30:00.000Z', '2026-12-04T00:15:00.000Z']]);
  assert.equal(l[1].location, 'Studio'); assert.equal(l[0].allDay, false);
});
test('a weekly event keeps its clock time when the clocks change', () => {
  const weekly = tz => cal(`UID:w\nDTSTART;TZID=${tz}:20260301T090000\nDTEND;TZID=${tz}:20260301T100000\nRRULE:FREQ=WEEKLY\nSUMMARY:Run`);
  assert.deepEqual(starts(read(weekly('Europe/Dublin'), '2026-03-20', '2026-04-08')), ['2026-03-22T09:00:00Z', '2026-03-29T08:00:00Z', '2026-04-05T08:00:00Z']);
  assert.deepEqual(starts(read(weekly('America/New_York'), '2026-03-01', '2026-03-16', 'America/New_York')), ['2026-03-01T14:00:00Z', '2026-03-08T13:00:00Z', '2026-03-15T13:00:00Z']);
  assert.deepEqual(starts(read(weekly('Asia/Kolkata'), '2026-10-20', '2026-11-04', 'Asia/Kolkata')), ['2026-10-25T03:30:00Z', '2026-11-01T03:30:00Z']);
  // The guest lives elsewhere: the call moves for them, not for the host.
  assert.deepEqual(starts(read(weekly('America/New_York'), '2026-03-07', '2026-03-10', 'Europe/Dublin')), ['2026-03-08T13:00:00Z']);
});
test('exceptions: a day taken out, one moved, one renamed, one cancelled', () => {
  const base = 'UID:s\nDTSTART;TZID=Europe/Dublin:20261201T100000\nDTEND;TZID=Europe/Dublin:20261201T110000\nRRULE:FREQ=DAILY;COUNT=6\nEXDATE;TZID=Europe/Dublin:20261202T100000\nSUMMARY:Lesson';
  const text = cal(base, 'UID:s\nRECURRENCE-ID;TZID=Europe/Dublin:20261203T100000\nDTSTART;TZID=Europe/Dublin:20261203T150000\nDTEND;TZID=Europe/Dublin:20261203T160000\nSUMMARY:Lesson, later', 'UID:s\nRECURRENCE-ID:20261204T100000Z\nDTSTART:20261204T100000Z\nDTEND:20261204T110000Z\nSUMMARY:Lesson, online', 'UID:s\nRECURRENCE-ID;TZID=Europe/Dublin:20261205T100000\nDTSTART;TZID=Europe/Dublin:20261205T100000\nSTATUS:CANCELLED\nSUMMARY:Lesson');
  assert.deepEqual(read(text, '2026-11-01', '2027-01-01').map(e => `${e.start.slice(8, 16)} ${e.summary}`), ['01T10:00 Lesson', '03T15:00 Lesson, later', '04T10:00 Lesson, online', '06T10:00 Lesson']);
});
test('a day moved into the stretch from outside it, and out of it, is where it now is', () => {
  const text = cal('UID:m\nDTSTART:20261101T100000Z\nDTEND:20261101T110000Z\nRRULE:FREQ=MONTHLY\nSUMMARY:Club', 'UID:m\nRECURRENCE-ID:20270301T100000Z\nDTSTART:20261220T100000Z\nDTEND:20261220T110000Z\nSUMMARY:Club, early', 'UID:m\nRECURRENCE-ID:20261201T100000Z\nDTSTART:20270115T100000Z\nDTEND:20270115T110000Z\nSUMMARY:Club, moved');
  assert.deepEqual(read(text, '2026-12-01', '2027-01-01').map(e => e.summary), ['Club, early']);
  assert.deepEqual(starts(read(text, '2027-01-01', '2027-04-02')), ['2027-01-01T10:00:00Z', '2027-01-15T10:00:00Z', '2027-02-01T10:00:00Z', '2027-04-01T10:00:00Z']);
});
test('this and all that follow moved to another hour', () => {
  const text = cal('UID:f\nDTSTART:20261201T100000Z\nDTEND:20261201T110000Z\nRRULE:FREQ=DAILY;COUNT=5\nSUMMARY:Class', 'UID:f\nRECURRENCE-ID;RANGE=THISANDFUTURE:20261203T100000Z\nDTSTART:20261203T120000Z\nDTEND:20261203T130000Z\nSUMMARY:Class');
  assert.deepEqual(starts(read(text, '2026-12-01', '2027-01-01')), ['2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z', '2026-12-03T12:00:00Z', '2026-12-04T12:00:00Z', '2026-12-05T12:00:00Z']);
});
test('a changed day without its main event is still an event', () => { assert.deepEqual(read(cal('UID:x\nRECURRENCE-ID:20261203T100000Z\nDTSTART:20261203T110000Z\nDTEND:20261203T120000Z\nSUMMARY:Invited once'), '2026-12-01', '2027-01-01').map(e => e.summary), ['Invited once']); });
test('repeat rules: chosen weekdays, the last Friday, every other week, until a date, extra dates', () => {
  const r = (rule, from = '2026-12-01', to = '2027-02-01') => starts(read(cal(`UID:r\nDTSTART:20261201T090000Z\nDTEND:20261201T100000Z\n${rule}\nSUMMARY:x`), from, to)).map(s => s.slice(5, 10));
  assert.deepEqual(r('RRULE:FREQ=WEEKLY;BYDAY=TU,TH', '2026-12-01', '2026-12-11'), ['12-01', '12-03', '12-08', '12-10']); assert.deepEqual(r('RRULE:FREQ=MONTHLY;BYDAY=-1FR'), ['12-25', '01-29']);
  assert.deepEqual(r('RRULE:FREQ=WEEKLY;INTERVAL=2'), ['12-01', '12-15', '12-29', '01-12', '01-26']); assert.deepEqual(r('RRULE:FREQ=DAILY;UNTIL=20261203T090000Z'), ['12-01', '12-02', '12-03']); assert.deepEqual(r('RDATE:20261210T090000Z,20261220T090000Z'), ['12-01', '12-10', '12-20']);
  assert.deepEqual(starts(read(cal('UID:b\nDTSTART;VALUE=DATE:19900514\nRRULE:FREQ=YEARLY\nSUMMARY:Birthday'), '2026-01-01', '2028-01-01')), ['2026-05-14', '2027-05-14'], 'from long ago');
});
test('whole days are days, in every home, and never slip to the day before', () => {
  const text = cal('UID:a\nDTSTART;VALUE=DATE:20261224\nDTEND;VALUE=DATE:20261227\nSUMMARY:Away', 'UID:b\nDTSTART;VALUE=DATE:20261231\nSUMMARY:Party');
  for (const { timeZone } of Object.values(PLACES)) assert.deepEqual(read(text, '2026-12-01', '2027-01-15', timeZone).map(e => [e.allDay, e.start, e.end]), [[true, '2026-12-24', '2026-12-27'], [true, '2026-12-31', '2027-01-01']], timeZone);
});
test('a zone the file describes itself is used, and odd names of known zones are known', () => {
  const zone = ['BEGIN:VTIMEZONE', 'TZID:Office time', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0300', 'TZNAME:X', 'END:STANDARD', 'END:VTIMEZONE'];
  assert.deepEqual(starts(read(cal(zone, 'UID:1\nDTSTART;TZID=Office time:20261203T120000\nDTEND;TZID=Office time:20261203T130000\nSUMMARY:x'), '2026-12-01', '2027-01-01')), ['2026-12-03T09:00:00Z']);
  assert.deepEqual(starts(read(cal('UID:2\nDTSTART;TZID=/freeassociation.sourceforge.net/America/New_York:20261203T120000\nSUMMARY:x'), '2026-12-01', '2027-01-01')), ['2026-12-03T17:00:00Z']);
  assert.deepEqual(starts(read(cal('UID:3\nDTSTART;TZID=Nowhere/Land:20261203T120000\nSUMMARY:x'), '2026-12-01', '2027-01-01', 'Asia/Kolkata')), ['2026-12-03T06:30:00Z'], 'an unknown zone is read as the clock at home');
});
test('clock times that are skipped or happen twice', () => {
  const at = (h, mi, m, d, tz = 'Europe/Dublin') => new Date(wallToMs({ year: 2026, month: m, day: d, hour: h, minute: mi, second: 0 }, tz)).toISOString().slice(0, 16);
  assert.equal(at(1, 30, 3, 29), '2026-03-29T01:30', 'there is no 01:30, so 02:30 it is'); assert.equal(at(1, 30, 10, 25), '2026-10-25T00:30', 'the first 01:30'); assert.equal(at(2, 30, 3, 8, 'America/New_York'), '2026-03-08T07:30');
});
test('one event that makes no sense does not hide the others', () => {
  const l = read(cal('UID:bad\nSUMMARY:No start', 'UID:good\nDTSTART:20261203T100000Z\nSUMMARY:Good', 'UID:none\nDTSTART:20261204T100000Z'), '2026-12-01', '2027-01-01'); assert.deepEqual(l.map(e => e.summary), ['Good', '']);
});
test('the worker: a normal file, a broken one, and a hostile one that would never end', async () => {
  const options = { from: Date.parse('2026-12-01'), to: Date.parse('2027-01-01'), timeZone: 'UTC' };
  assert.equal((await expand(cal('UID:1\nDTSTART:20261203T100000Z\nSUMMARY:x'), options)).length, 1);
  await assert.rejects(expand('BEGIN:VCALENDAR\r\nBEGIN:VEVENT', options), { code: 'unreadable' });
  await assert.rejects(expand(cal('UID:1\nDTSTART:20200101T100000Z\nRRULE:FREQ=SECONDLY\nSUMMARY:x'), options), { code: 'too-many' });
});
