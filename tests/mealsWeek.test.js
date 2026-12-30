'use strict';
require('./home');
// The week in Meals.
const test = require('node:test');
const assert = require('node:assert/strict');
const { weekRows, weekMissing, mealView, dateLabel, planKey } = require('../public/mealPlan');
const THU = '2026-12-31';

test('seven rows from today, across the new year, each with its real date', () => {
  const rows = weekRows({ Thursday: { dinner: { title: 'Dal', recipeId: 4, totalTimeMinutes: 30, date: THU } }, Friday: { lunch: 'Leftovers' } }, THU);
  assert.deepEqual(rows.map(r => `${r.day.slice(0, 3)} ${r.date}`), ['Thu 2026-12-31', 'Fri 2027-01-01', 'Sat 2027-01-02', 'Sun 2027-01-03', 'Mon 2027-01-04', 'Tue 2027-01-05', 'Wed 2027-01-06']);
  assert.deepEqual([rows[0].label, rows[1].label, rows[2].label], ['Today', 'Tomorrow', 'Saturday']);
  assert.equal(rows[0].dinner.text, 'Dal'); assert.equal(rows[0].dinner.minutes, 30); assert.equal(rows[0].dinner.otherDate, '');
  assert.equal(rows[1].lunch.text, 'Leftovers'); assert.equal(rows[2].dinner.text, '');
  assert.equal(weekRows(undefined, '2027-03-28')[0].day, 'Sunday', 'no plan yet, clocks change');
});

test('next Thursday’s meal written early says which day it is for', () => {
  const [today] = weekRows({ Thursday: { dinner: { title: 'Pasta', date: '2027-01-07' } } }, THU);
  assert.equal(today.dinner.otherDate, '2027-01-07'); assert.equal(dateLabel(today.dinner.otherDate), 'Thu 7 January');
});

test('every way a slot has been written reads as a meal, or as nothing', () => {
  const text = s => mealView(s, THU).text;
  assert.deepEqual(['Soup ', 'Open', '', null, undefined, {}, { mode: 'loading', title: 'Finding…' }, { mode: 'manual', manual: 'Dosa' }, { title: 'Dal' }, { status: 'skip', manual: '' }].map(text), ['Soup', '', '', '', '', '', '', 'Dosa', 'Dal', 'Skipped']);
  assert.equal(mealView({ title: 'Dal', recipeId: '7' }, THU).recipeId, 7);
  for (const recipeId of [null, 'x', -1, 2.5]) assert.equal(mealView({ title: 'Dal', recipeId }, THU).recipeId, null);
  assert.equal(mealView({ title: 'Dal', recipeId: 7, status: 'skip' }, THU).recipeId, null, 'a skipped meal needs no shopping');
});

test('missing: each thing once, what is on the list apart, finished and other-week meals left out', () => {
  const m = (title, recipeId, date) => ({ title, recipeId, date });
  const rows = weekRows({ Thursday: { lunch: m('A', 1, THU), dinner: m('B', 2, THU) }, Friday: { dinner: m('C', 3, '2027-01-01') }, Saturday: { dinner: m('D', 4, '2027-01-09') } }, THU);
  const cover = { 1: { missing: ['Oats'] }, 2: { missing: ['Butter', 'Cream'] }, 3: { missing: ['cream ', 'Saffron'] }, 4: { missing: ['Truffle'] } };
  assert.deepEqual(weekMissing(rows, cover, ['BUTTER'], 12), { missing: ['Oats', 'Cream', 'Saffron'], listed: ['Butter'], unchecked: [], unknown: [] });
  assert.deepEqual(weekMissing(rows, cover, [], 16).missing, ['Butter', 'Cream', 'Saffron'], 'lunch is over');
});

test('meals nobody could check are named, never counted as covered', () => {
  const rows = weekRows({ Thursday: { lunch: 'Leftovers', dinner: { title: 'Chole', recipeId: 9, date: THU } }, Friday: { lunch: 'Eating out', dinner: { title: 'Dosa', mode: 'manual', date: '2027-01-01' } }, Saturday: { dinner: { title: 'Gone recipe', recipeId: 10, date: '2027-01-02' } }, Sunday: { dinner: { title: 'chole', recipeId: 9, date: '2027-01-03' } } }, THU);
  assert.deepEqual(weekMissing(rows, { 9: { needed: 0, covered: 0, missing: [] } }, []), { missing: [], listed: [], unchecked: ['Chole', 'Gone recipe'], unknown: ['Dosa'] });
});

test('leftovers need no shopping, however the planner words them', () => {
  const week = text => weekMissing(weekRows({ Friday: { lunch: { mode: 'manual', title: text, manual: text, date: '2027-01-01' } } }, THU), {}, []).unknown;
  for (const text of ['Leftover: Soup -> toast + salad', 'Leftovers', 'leftover rajma', 'Takeaway', 'Eating out']) assert.deepEqual(week(text), [], text);
  for (const text of ['Pea soup + bread', 'Dosa', 'Eating out of the freezer: soup']) assert.deepEqual(week(text), [text], text);
});

test('planKey: the same rule as the server, so a refused change is recognised here too', () => {
  const { slotKey } = require('../server/lists');
  for (const s of ['', null, 'Soup', 'Open', { title: 'Dal', recipeId: 4, date: THU, note: 'x' }, { mode: 'manual', manual: 'Dosa' }, { status: 'skip', manual: '' }, { mode: 'loading', title: 'x' }, {}]) assert.equal(planKey(s), slotKey(s), JSON.stringify(s));
});

