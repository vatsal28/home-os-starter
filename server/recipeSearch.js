'use strict';
// Finding recipes by a word in the name, the summary, the kitchen it comes from or an ingredient.
function words(value) {
  return String(value || '').toLowerCase().match(/[a-z][a-z0-9]+/g) || [];
}

function ingredientTokensFromQuery(query) {
  return [...new Set(words(query).filter(token => token.length > 1))];
}

function ingredientText(recipe) {
  const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  return ingredients.map(item => {
    if (typeof item === 'string') return item;
    if (!item || typeof item !== 'object') return '';
    return [item.item, item.name, item.ingredient, item.notes].filter(Boolean).join(' ');
  }).join(' ');
}

function searchableRecipeText(recipe) {
  return `${recipe?.title || ''} ${recipe?.summary || ''} ${recipe?.cuisine || ''} ${ingredientText(recipe)}`.toLowerCase();
}

function recipeMatchesIngredientQuery(recipe, query) {
  const tokens = ingredientTokensFromQuery(query);
  if (!tokens.length) return true;
  const haystack = searchableRecipeText(recipe);
  return tokens.every(token => haystack.includes(token));
}

function matchedIngredientNames(recipe, query) {
  const tokens = ingredientTokensFromQuery(query);
  if (!tokens.length) return [];
  const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  const matches = [];

  for (const ingredient of ingredients) {
    const label = typeof ingredient === 'string'
      ? ingredient
      : (ingredient?.item || ingredient?.name || ingredient?.ingredient || '');
    const text = String(label).toLowerCase();
    if (!label) continue;
    if (tokens.some(token => text.includes(token)) && !matches.includes(label)) {
      matches.push(label);
    }
  }

  if (!matches.length && recipe?.title) {
    const title = String(recipe.title).toLowerCase();
    if (tokens.some(token => title.includes(token))) matches.push(String(recipe.title));
  }

  return matches.slice(0, 4);
}

function filterAndAnnotateRecipesByIngredient(recipes, query, limit = 12, offset = 0) {
  const max = Math.max(1, Math.min(100, Number(limit) || 12));
  const start = Math.max(0, Number(offset) || 0);
  return (recipes || [])
    .filter(recipe => recipeMatchesIngredientQuery(recipe, query))
    .map(recipe => {
      const matchedIngredients = matchedIngredientNames(recipe, query);
      return {
        ...recipe,
        matchedIngredients,
        ingredientMatchLabel: matchedIngredients.join(' · '),
      };
    })
    .slice(start, start + max);
}

module.exports = {
  words,
  ingredientTokensFromQuery,
  recipeMatchesIngredientQuery,
  filterAndAnnotateRecipesByIngredient,
};
