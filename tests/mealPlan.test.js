'use strict';
require('./home');
const test = require('node:test');
const assert = require('node:assert');
const { planTargets, describePlanTarget, slotSummary, slotIsEmpty, defaultMealType } = require('../public/mealPlan');

// Fixed reference: Monday 2026-09-07
const MONDAY = '2026-06-22';
// Sunday 2026-09-13 (wraparound case)
const SUNDAY = '2026-06-28';

test('planTargets returns 7 days starting today with Today/Tomorrow labels', () => {
  const targets = planTargets(MONDAY);
  assert.strictEqual(targets.length, 7);
  assert.deepStrictEqual(targets[0], { day: 'Monday', label: 'Today', offset: 0 });
  assert.deepStrictEqual(targets[1], { day: 'Tuesday', label: 'Tomorrow', offset: 1 });
  assert.strictEqual(targets[2].label, 'Wed');
  assert.strictEqual(targets[6].day, 'Sunday');
});

test('planTargets wraps Sunday -> Monday for tomorrow', () => {
  const targets = planTargets(SUNDAY);
  assert.strictEqual(targets[0].day, 'Sunday');
  assert.strictEqual(targets[1].day, 'Monday');
  assert.strictEqual(targets[1].label, 'Tomorrow');
});

test('describePlanTarget phrases today, tonight, tomorrow, and named days', () => {
  assert.strictEqual(describePlanTarget('Monday', 'dinner', MONDAY), "tonight's dinner");
  assert.strictEqual(describePlanTarget('Monday', 'breakfast', MONDAY), "today's breakfast");
  assert.strictEqual(describePlanTarget('Tuesday', 'lunch', MONDAY), "tomorrow's lunch");
  assert.strictEqual(describePlanTarget('Friday', 'dinner', MONDAY), 'Friday dinner');
});

test('describePlanTarget falls back to dinner for unknown meal type', () => {
  assert.strictEqual(describePlanTarget('Tuesday', 'brunch', MONDAY), "tomorrow's dinner");
});

test('slotSummary handles strings, recipe slots, loading, and empties', () => {
  assert.strictEqual(slotSummary('Rajma chawal '), 'Rajma chawal');
  assert.strictEqual(slotSummary({ mode: 'recipe', title: 'Palak Paneer' }), 'Palak Paneer');
  assert.strictEqual(slotSummary({ mode: 'loading', title: 'Finding…' }), '');
  assert.strictEqual(slotSummary(''), '');
  assert.strictEqual(slotSummary(null), '');
  assert.strictEqual(slotSummary(undefined), '');
});

test('slotIsEmpty matches slotSummary emptiness', () => {
  assert.strictEqual(slotIsEmpty(''), true);
  assert.strictEqual(slotIsEmpty('  '), true);
  assert.strictEqual(slotIsEmpty({ mode: 'recipe', title: 'X' }), false);
});

test('defaultMealType prefers recipe meal type, falls back to dinner', () => {
  assert.strictEqual(defaultMealType({ mealType: 'breakfast' }), 'breakfast');
  assert.strictEqual(defaultMealType({ meal_type: 'lunch' }), 'lunch');
  assert.strictEqual(defaultMealType({ mealType: 'snack' }), 'dinner');
  assert.strictEqual(defaultMealType(null), 'dinner');
});

