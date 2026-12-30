'use strict';
require('./home');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  STAPLES,
  pantryTokenSets,
  ingredientCovered,
  pantryCoverage,
} = require('../server/pantryMatch');

test('STAPLES includes always-assumed basics', () => {
  assert.ok(STAPLES.includes('salt'));
  assert.ok(STAPLES.includes('turmeric'));
  assert.ok(STAPLES.includes('garam masala'));
});

test('staple ingredient text is covered even with an empty pantry', () => {
  const pantryData = pantryTokenSets({ pantry: [] });
  assert.equal(ingredientCovered('1/2 tsp salt', pantryData), true);
  assert.equal(ingredientCovered('a pinch of haldi', pantryData), true);
});

test('token match covers a pantry item that shares a significant word', () => {
  const pantryData = pantryTokenSets({ pantry: [{ name: 'Greek Yogurt' }] });
  assert.equal(ingredientCovered('1 cup greek yogurt', pantryData), true);
});

test('plural/singular handling matches pantry item against pluralized ingredient text', () => {
  const pantryData = pantryTokenSets({ pantry: [{ name: 'Tomatoes' }] });
  assert.equal(ingredientCovered('2 tomatoes chopped', pantryData), true);

  const singularPantry = pantryTokenSets({ pantry: [{ name: 'Tomato' }] });
  assert.equal(ingredientCovered('2 tomatoes chopped', singularPantry), true);
});

test('full normalized pantry name matches as a substring of the ingredient text', () => {
  const pantryData = pantryTokenSets({ pantry: [{ name: 'Spring Onion' }] });
  assert.equal(ingredientCovered('2 tsp spring onion, finely chopped', pantryData), true);
});

test('ingredient with no staple/token/phrase overlap is not covered', () => {
  const pantryData = pantryTokenSets({ pantry: [{ name: 'Paneer' }] });
  assert.equal(ingredientCovered('200g chicken breast', pantryData), false);
});

test('pantryCoverage counts covered/missing and computes coverageRatio', () => {
  const pantryData = pantryTokenSets({ pantry: [{ name: 'Paneer' }, { name: 'Tomatoes' }] });
  const recipe = {
    ingredients: [
      { item: 'paneer', quantity: '1 cup' },
      { item: 'tomatoes', quantity: '2', notes: 'chopped' },
      { item: 'salt', quantity: 'to taste' },
      { item: 'chicken breast', quantity: '200g' },
    ],
  };

  const coverage = pantryCoverage(recipe, pantryData);
  assert.equal(coverage.needed, 4);
  assert.equal(coverage.covered, 3);
  assert.deepEqual(coverage.missing, ['chicken breast']);
  assert.equal(coverage.coverageRatio, 0.75);
});

test('missing ingredient names are cleaned of quantities/units and capped at ~30 chars', () => {
  const pantryData = pantryTokenSets({ pantry: [] });
  const recipe = {
    ingredients: [
      { item: 'boneless skinless chicken thighs cut into bite sized pieces', quantity: '500g' },
    ],
  };
  const coverage = pantryCoverage(recipe, pantryData);
  assert.equal(coverage.missing.length, 1);
  assert.ok(coverage.missing[0].length <= 30);
  assert.ok(!/^\d/.test(coverage.missing[0]));
});

test('empty pantry with no staple ingredients yields low coverage without crashing', () => {
  const pantryData = pantryTokenSets({ pantry: [] });
  const recipe = {
    ingredients: [
      { item: 'chicken breast', quantity: '200g' },
      { item: 'broccoli', quantity: '1 cup' },
    ],
  };
  const coverage = pantryCoverage(recipe, pantryData);
  assert.equal(coverage.covered, 0);
  assert.equal(coverage.coverageRatio, 0);
  assert.deepEqual(coverage.missing, ['chicken breast', 'broccoli']);
});

test('recipe with no ingredients yields coverageRatio 0 and no crash', () => {
  const pantryData = pantryTokenSets({ pantry: [{ name: 'Salt' }] });
  const coverage = pantryCoverage({ ingredients: [] }, pantryData);
  assert.equal(coverage.needed, 0);
  assert.equal(coverage.covered, 0);
  assert.equal(coverage.coverageRatio, 0);
  assert.deepEqual(coverage.missing, []);
});

test('string-form ingredients are handled the same as object-form ingredients', () => {
  const pantryData = pantryTokenSets({ pantry: [{ name: 'Greek Yogurt' }] });
  const recipe = { ingredients: ['1 cup greek yogurt', '200g chicken breast'] };
  const coverage = pantryCoverage(recipe, pantryData);
  assert.equal(coverage.covered, 1);
  assert.deepEqual(coverage.missing, ['chicken breast']);
});

test('one ingredient under its other names', () => {
  const has = (pantry, text) => ingredientCovered(text, pantryTokenSets({ pantry: pantry.map(name => ({ name })) }));
  for (const text of ['1 capsicum, diced', 'capsicums', '1 bell pepper', 'red bell pepper']) { assert.equal(has(['Red Pepper'], text), true, text); assert.equal(has(['Mixed peppers'], text), true, text); assert.equal(has(['Onion'], text), false, `${text} is not black pepper`); }
  for (const text of ['fresh coriander', 'cilantro', 'dhaniya leaves']) assert.equal(has(['Dhanya'], text), true, text);
  for (const text of ['2 tbsp cornstarch', 'corn starch', 'corn flour', '1 cup maida']) assert.equal(has([], text), true, text);
  for (const text of ['black pepper', 'pepper to taste', 'dhania powder', 'red pepper flakes, salt']) assert.equal(has([], text), true, text);
  assert.equal(has(['Red pepper flakes'], 'capsicum'), false, 'flakes are not a pepper'); assert.equal(has(['Green chilli peppers'], 'capsicum'), false);
});

test('a shared form or colour is not a match', () => {
  const has = (pantry, text) => ingredientCovered(text, pantryTokenSets({ pantry: pantry.map(name => ({ name })) }));
  for (const [item, text] of [['Cumin seeds', 'pomegranate seeds'], ['Tomato paste', 'tamarind paste'], ['Black beans', 'black olives'], ['Green chilli', 'green beans'], ['Sweet corn', 'sweet potato'], ['Cocoa powder', 'mango powder'], ['Hot sauce', 'oyster sauce'], ['Fresh basil', 'fresh mint']]) assert.equal(has([item], text), false, `${item} / ${text}`);
  for (const [item, text] of [['Cumin seeds', '1 tsp cumin seeds'], ['Tomato paste', '2 tbsp tomato paste'], ['Frozen peas', 'peas'], ['Sweet potatoes', '1 sweet potato'], ['Black beans', 'black bean stew mix'], ['Sesame Seeds', 'white sesame']]) assert.equal(has([item], text), true, `${item} / ${text}`);
});

test('the same food in other spellings, singular and plural, either way round', () => {
  const has = (pantry, text) => ingredientCovered(text, pantryTokenSets({ pantry: [{ name: pantry }] }));
  const pairs = [['Chilli (Mirchi)', ['green chillies', 'green chilli', 'Thai green chilies', '2 green chilis', 'green chili', 'mirchi']], ['Green Chillies', ['1 green chilli', 'mirchi']],
    ['Curd', ['yogurt', 'yoghurt', 'dahi', 'thick curd']], ['Greek Yogurt', ['curd', 'dahi']], ['Eggs', ['1 egg', '3 eggs', 'egg', 'beaten eggs']], ['Egg', ['2 eggs']], ['Free Range Eggs', ['1 egg']],
    ['Petit Pois', ['peas', 'green peas', 'frozen pea']], ['Garden Peas', ['petit pois', 'peas']], ['Potatoes', ['1 potato']], ['Oats', ['oat', 'rolled oats']]];
  for (const [pantry, texts] of pairs) for (const text of texts) assert.equal(has(pantry, text), true, `${pantry} / ${text}`);
  for (const text of ['chili powder', 'red chili powder', 'black peppercorns', '6 black peppercorn', 'black pepper']) assert.equal(has('Onion', text), true, `${text} is a staple`);
  for (const [pantry, text] of [['Eggs', 'eggplant'], ['Eggs', 'eggless mayonnaise'], ['Egg Noodles', '1 egg'], ['Curd', 'lemon curd'], ['Curd', 'bean curd'], ['Peas', 'chick peas'], ['Orange Juice', 'lime juice'], ['Fried Fish Fingers', 'fried nuts'], ['Extra Thick Cream', 'extra virgin rapeseed'], ['Ham', 'graham crackers'], ['Fennel seeds', 'amchur powder']]) assert.equal(has(pantry, text), false, `${pantry} / ${text}`);
});
