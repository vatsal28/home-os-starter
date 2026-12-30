'use strict';
// The home's own recipes: made on first start, added, changed, deleted and found.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { app, folder, home } = require('./home');
const { Recipes, readIngredient, writeIngredient } = require('../server/recipes'), { foodKind } = require('../server/foodKind'), seeds = require('../server/seedRecipes');
const EMPTY = { pantry: [], meals: {} };
const open = (t, dir = folder(t), extra = {}) => { const r = new Recipes({ file: path.join(dir, 'recipes.sqlite'), seeds, ...extra }); t.after(() => { try { r.close(); } catch { /* closed in the test */ } }); return r; };

test('eight recipes on the first day, a mix, and only once', t => {
  const dir = folder(t), r = open(t, dir), all = r.find({ limit: '100' }, EMPTY); assert.equal(all.total, 8); assert.equal(all.recipes.filter(x => x.isVegetarian).length, 5); assert.equal(all.recipes.filter(x => x.kind === 'chicken').length, 3);
  for (const s of seeds) { const p = r.page(all.recipes.find(x => x.title === s.title).id, []); assert.ok(p.list.length > 4 && p.steps.length > 3 && p.totalTimeMinutes && p.yields.known, s.title); }
  r.remove(all.recipes[0].id); r.close(); const again = open(t, dir); assert.equal(again.find({}, EMPTY).total, 7, 'a deleted one does not come back');
});
test('one line is one ingredient, and comes back as it was typed', () => {
  for (const [line, quantity, item, notes] of [['200 g paneer, cubed', '200 g', 'paneer', 'cubed'], ['2 eggs', '2', 'eggs', ''], ['Salt', '', 'Salt', ''], ['1 1/2 cups flour', '1 1/2 cups', 'flour', ''], ['a pinch of salt', 'a pinch', 'salt', ''], ['3 cloves garlic, sliced', '3 cloves', 'garlic', 'sliced'], ['1.5 l chicken stock', '1.5 l', 'chicken stock', ''], ['half an onion', 'half an', 'onion', ''], ['Honey, to serve', '', 'Honey', 'to serve'], ['5-spice powder', '', '5-spice powder', '']]) {
    const i = readIngredient(line); assert.deepEqual(i, { item, quantity, notes }, line); assert.deepEqual(readIngredient(writeIngredient(i)), i, `${line}, typed again`);
  }
});
test('what kind of food it is: meat wins, and "veg" needs the tick', () => {
  const kind = (title, items = [], veg = false) => foodKind(title, items.map(item => ({ item })), veg);
  assert.equal(kind('Dal', ['lentils'], true), 'veg'); assert.equal(kind('Dal', ['lentils']), ''); assert.equal(kind('Soup', ['chicken stock'], true), 'chicken'); assert.equal(kind('Grilled Salmon and Veg', [], true), 'fish'); assert.equal(kind('Soya Keema', ['soya mince'], true), 'veg'); assert.equal(kind('Keema', ['lamb']), 'meat'); assert.equal(kind('Fried Rice', ['eggs'], true), 'egg'); assert.equal(kind('Eggless Cake', ['flour'], true), 'veg'); assert.equal(kind('Baked Aubergine', ['eggplant'], true), 'veg');
});
test('the food choices change what is offered, never what can be found', t => {
  const r = open(t); t.after(() => home()); const titles = q => r.find({ limit: '100', ...q }, EMPTY).recipes.map(x => x.title);
  home('dublin', { food: { avoid: ['chicken', 'egg'], without: ['mushrooms', 'spinach'] } });
  const ideas = titles({ ideas: '1' }); assert.ok(!ideas.some(x => /Chicken|Fried Rice|Pancakes|Spinach/.test(x)), ideas.join()); assert.ok(ideas.includes('Red Lentil Dal'));
  assert.equal(titles().length, 8); assert.ok(titles({ q: 'chicken' }).length >= 3);
});
test('found by a word, a filter, the time, and what is at home', t => {
  const r = open(t), find = (q, state = EMPTY) => r.find({ limit: '100', ...q }, state);
  assert.deepEqual(find({ q: 'chickpea' }).recipes.map(x => x.title), ['Chickpea and Spinach Curry']); assert.equal(find({ q: 'zzz' }).total, 0); assert.ok(find({ maxMinutes: '20' }).recipes.every(x => x.totalTimeMinutes <= 20)); assert.ok(find({ veg: '1' }).recipes.every(x => x.isVegetarian));
  const state = { meals: {}, pantry: ['Pasta', 'Cherry tomatoes', 'Garlic', 'Basil', 'Parmesan'].map(name => ({ name })) }; assert.deepEqual(find({ cookable: '1' }, state).recipes.map(x => x.title), ['Tomato Basil Pasta']);
  const page = find({ limit: '3', offset: '6' }); assert.equal(page.recipes.length, 2); assert.equal(page.hasMore, false); assert.equal(find({}).knowsProtein, false, 'no invented numbers');
  for (const q of ["' OR 1=1 --", '%', '"; DROP TABLE recipes;']) assert.doesNotThrow(() => find({ q, exclude: q, limit: q, offset: q })); assert.equal(find({}).total, 8);
});
test('over HTTP: add, change, refuse an old copy, delete', async t => {
  const a = await app(t), post = b => a.api('POST', '/api/recipes', b);
  const r = await post({ title: ' Beans on  toast ', mealType: 'breakfast,lunch', totalTimeMinutes: '10', servings: '2', vegetarian: true, ingredients: '1 can beans\n\n2 slices bread, toasted', steps: '1. Warm the beans.\n2. Eat.', sourceUrl: 'https://example.test/beans' }); assert.equal(r.status, 200);
  const { id, rev, title, list, steps } = r.json.recipe; assert.equal(title, 'Beans on toast'); assert.deepEqual(list.map(i => [i.amount, i.name, i.notes]), [['1 can', 'beans', ''], ['2 slices', 'bread', 'toasted']]); assert.deepEqual(steps, ['Warm the beans.', 'Eat.']); assert.equal(rev, 1);
  const full = { title, mealType: 'dinner', ingredients: r.json.recipe.edit.ingredients, steps: r.json.recipe.edit.steps }; assert.equal((await a.api('PUT', `/api/recipes/${id}`, { ...full, rev: 1, title: 'Beans' })).json.recipe.title, 'Beans');
  const old = await a.api('PUT', `/api/recipes/${id}`, { ...full, rev: 1, title: 'Old copy' }); assert.equal(old.status, 409); assert.match(old.json.error, /another device/); assert.equal((await a.api('GET', `/api/recipes/${id}`)).json.recipe.title, 'Beans');
  assert.equal((await post({ title: 'beans', mealType: 'dinner' })).status, 409, 'one of each name');
  for (const bad of [{}, { title: 'x', mealType: 'brunch' }, { title: 'x', totalTimeMinutes: 'soon' }, { title: 'x', sourceUrl: 'javascript:alert(1)' }, { title: 'x', ingredients: Array(61).fill('salt') }, { title: 'x', proteinGPerServing: 'lots' }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await a.api('DELETE', `/api/recipes/${id}`)).status, 200); assert.equal((await a.api('DELETE', `/api/recipes/${id}`)).status, 404); assert.equal((await a.api('GET', `/api/recipes/${id}`)).status, 404);
  const c = await a.api('GET', '/api/recipes/coverage?ids=1,2,999,x'); assert.deepEqual(Object.keys(c.json.recipes), ['1', '2']);
});
test('a file from a newer version is left alone', t => { const dir = folder(t), r = open(t, dir); r.db.exec('PRAGMA user_version = 99'); r.close(); assert.throws(() => open(t, dir), /newer version/); });
