'use strict';
require('./home');
const test = require('node:test');
const assert = require('node:assert/strict');

const { ingredientTokensFromQuery, recipeMatchesIngredientQuery, filterAndAnnotateRecipesByIngredient } = require('../server/recipeSearch');

const recipes = [
  {
    id: 1,
    title: 'Paneer Rice Bowl',
    ingredients: [{ item: 'paneer' }, { item: 'basmati rice' }, { item: 'spinach' }],
    score: 80,
  },
  {
    id: 2,
    title: 'Chicken Rice',
    ingredients: [{ item: 'chicken thighs' }, { item: 'rice' }],
    score: 90,
  },
  {
    id: 3,
    title: 'Paneer Bhurji',
    ingredients: [{ item: 'paneer' }, { item: 'onion' }],
    score: 70,
  },
];

test('ingredientTokensFromQuery normalizes multi-word ingredient search', () => {
  assert.deepEqual(ingredientTokensFromQuery('  Paneer, rice!! '), ['paneer', 'rice']);
});

test('recipeMatchesIngredientQuery requires all typed ingredient tokens across title and ingredients', () => {
  assert.equal(recipeMatchesIngredientQuery(recipes[0], 'paneer rice'), true);
  assert.equal(recipeMatchesIngredientQuery(recipes[2], 'paneer rice'), false);
  assert.equal(recipeMatchesIngredientQuery(recipes[1], 'chick'), true);
});

test('filterAndAnnotateRecipesByIngredient returns matched ingredients and preserves ranking', () => {
  const results = filterAndAnnotateRecipesByIngredient(recipes, 'paneer', 5);

  assert.deepEqual(results.map(recipe => recipe.id), [1, 3]);
  assert.deepEqual(results[0].matchedIngredients, ['paneer']);
  assert.equal(results[0].ingredientMatchLabel, 'paneer');
});

test('filterAndAnnotateRecipesByIngredient supports offset pagination', () => {
  const results = filterAndAnnotateRecipesByIngredient(recipes, 'paneer', 1, 1);

  assert.deepEqual(results.map(recipe => recipe.id), [3]);
});
