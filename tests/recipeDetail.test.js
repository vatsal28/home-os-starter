'use strict';
require('./home');
// One recipe as its page shows it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ingredients, steps, servings } = require('../server/recipeDetail');
const { pantryCoverage, pantryTokenSets } = require('../server/pantryMatch');
const pantry = ['Onion', 'Milk', 'Paneer', 'Dhanya', 'Red pepper', 'Basmati Rice'].map(name => ({ name }));
const one = (entry, items = pantry) => ingredients([entry], items)[0];

test('every shape reads the same', () => {
  assert.deepEqual(one({ item: 'Paneer', quantity: '200 g', notes: 'crumbled' }), { name: 'Paneer', amount: '200 g', notes: 'crumbled', have: 'pantry', from: '' });
  assert.equal(one('2 onions, chopped').name, '2 onions, chopped');
  assert.equal(one({ name: 'Onion', quantity: 'not specified' }).amount, '', 'a placeholder amount is not an amount');
  assert.equal(one({ ingredient: 'Onion', amount: 2, unit: 'large' }).amount, '2 large');
  assert.deepEqual(ingredients([null, '', {}, { quantity: '1' }, 7], pantry), []);
  assert.deepEqual(ingredients('oops', pantry), []);
});

test('covered ingredients say why, and an assumption is never called a fact', () => {
  assert.deepEqual([one('coconut milk').have, one('coconut milk').from], ['pantry', 'Milk'], 'milk is not coconut milk, so name it');
  assert.equal(one('fresh coriander').from, 'Dhanya'); assert.equal(one('1 capsicum').from, 'Red pepper');
  assert.equal(one('onion').from, ''); assert.equal(one('salt').have, 'staple');
  assert.equal(one('salt', [{ name: 'Sea Salt' }]).from, 'Sea Salt', 'the pantry beats an assumption');
  assert.deepEqual([one('2 tbsp tahini').have, one('2 tbsp tahini').buy], ['no', 'tahini']);
});

test('the page never disagrees with the week about what is missing, notes included', () => {
  const list = ['onions', 'coconut milk', 'salt', '1 bell pepper', 'black pepper', 'tahini', 'maida', 'rice noodles', 'cilantro', 'cream', 'paneer cubes', 'oil', 'red pepper flakes', 'jeera', 'Oil for frying onions',
    { item: 'Cheese', notes: 'for the paneer' }, { item: 'Water', quantity: '1 l', notes: 'for boiling rice' }, { item: 'Tahini', quantity: '2 onions worth' }, { name: 'Milk', notes: 'optional' }, { item: 'Green chillies' }];
  for (const items of [pantry, [], [{ name: 'Green Chilli' }, { name: 'Eggs' }]]) for (const entry of list) assert.equal(one(entry, items).have === 'no', pantryCoverage({ ingredients: [entry] }, pantryTokenSets({ pantry: items })).missing.length === 1, JSON.stringify(entry));
});

test('only the ingredient itself counts, never its notes or amount', () => {
  const items = ['Rice', 'Garam Masala', 'Eggs', 'Firm Tofu', 'Mushrooms'].map(name => ({ name }));
  for (const [item, notes, have] of [['Water', 'for boiling rice', 'staple'], ['Oil', 'for masala base', 'staple'], ['Turmeric', 'while frying eggs', 'staple'], ['Chili flakes', 'plus extra to taste', 'no'], ['Cheese', 'for the topping', 'no']]) assert.equal(one({ item, notes }, items).have, have, item);
  assert.equal(one('Sesame oil for frying eggs', items).from, '');
});

test('servings: unknown says nothing, things are made, people are served', () => {
  const text = v => servings(v).text;
  assert.deepEqual(['2', '2-3', '3 to 4', '4 servings', '2 people', 'Serves 4', '2 rolls', '1 omelette', '1 large sandwich', 'Makes 12 cookies', 4].map(text), ['serves 2', 'serves 2-3', 'serves 3 to 4', 'serves 4', 'serves 2', 'serves 4', 'makes 2 rolls', 'makes 1 omelette', 'makes 1 large sandwich', 'makes 12 cookies', 'serves 4']);
  for (const v of ['not specified', 'Not Specified', 'unknown', 'N/A', '', null, undefined, '-', '0']) assert.deepEqual(servings(v), { text: '', known: false }, String(v));
  assert.equal(servings('2 rolls').known, true); assert.equal(servings('a few').known, false);
});

test('method: numbering and placeholders go, numbers that matter stay', () => {
  assert.deepEqual(steps(['1. Chop the onion', 'Step 2: Fry it', '3) Serve', { text: ' Rest  it ' }, { step: 'Eat' }, '', null, '', '2 minutes later, stir', '180 C for 20 minutes']),
    ['Chop the onion', 'Fry it', 'Serve', 'Rest it', 'Eat', '2 minutes later, stir', '180 C for 20 minutes']);
  assert.deepEqual(steps(undefined), []);
  assert.deepEqual(steps(['2 - 3 whistles on high heat', '10 - 12 minutes on low', '2-3 whistles', '1. 200 g paneer goes in', '2) 3 onions, sliced', '3 - Serve', '1:1 rice and water']), ['2 - 3 whistles on high heat', '10 - 12 minutes on low', '2-3 whistles', '200 g paneer goes in', '3 onions, sliced', 'Serve', '1:1 rice and water']);
});

