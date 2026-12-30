'use strict';
// What a recipe needs and the pantry has. Names only, never amounts.
const STAPLES = [
  'salt', 'pepper', 'black pepper', 'oil', 'olive oil', 'vegetable oil', 'sunflower oil',
  'ghee', 'butter', 'sugar', 'honey', 'water', 'flour', 'atta', 'turmeric', 'haldi',
  'cumin', 'jeera', 'coriander powder', 'dhania powder', 'chilli powder', 'red chilli',
  'garam masala', 'mustard seeds', 'rai', 'hing', 'asafoetida', 'curry leaves',
  'baking powder', 'baking soda', 'cornflour', 'vinegar', 'soy sauce', 'ketchup',
  'salt and pepper', 'chaat masala', 'kasuri methi', 'cinnamon', 'cardamom', 'cloves',
  'bay leaf', 'tej patta', 'saffron', 'vanilla', 'stock', 'stock cube', 'seasoning',
];

function words(value) {
  return String(value || '').toLowerCase().match(/[a-z][a-z0-9]+/g) || [];
}

function singularize(word) {
  if (word === 'leaves') return 'leaf';
  if (word.length > 5 && word.endsWith('ies')) return `${word.slice(0, -3)}y`; // berries
  if (word.length > 5 && word.endsWith('oes')) return word.slice(0, -2); // potatoes
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word; // eggs, peas
}

// Words that say what form or colour a food is in, not what it is. Cumin seeds don't
// cover pomegranate seeds, nor black pepper black beans. A pantry item named only with
// such a word still matches by its whole name.
const FORM_WORDS = new Set(['seed', 'leaf', 'leave', 'leaves', 'powder', 'powdered', 'paste', 'sauce', 'fresh', 'freshly', 'dried', 'frozen', 'ground', 'whole', 'chopped', 'sliced',
  'diced', 'minced', 'grated', 'crushed', 'roasted', 'cooked', 'boiled', 'large', 'small', 'medium', 'thin', 'thick', 'piece', 'slice', 'handful', 'pinch', 'tablespoon', 'teaspoon', 'tbsp', 'gram', 'cups',
  'black', 'white', 'green', 'brown', 'yellow', 'purple', 'light', 'dark', 'sweet', 'sour', 'mixed', 'baby', 'plain', 'organic', 'optional', 'taste', 'with', 'into', 'from', 'your', 'choice', 'juice', 'fried', 'extra', 'firm', 'free', 'range', 'red', 'raw', 'dry', 'hot']);

// The words of a name that can match another: over three letters, singular.
function matchTokens(normalized) {
  return words(normalized).filter(word => word.length > 3).map(singularize).filter(word => !FORM_WORDS.has(word));
}

function normalizeForPhraseMatch(value) {
  return oneName(String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
}

// The same food under its other names. Without this a bell pepper also passed as
// black pepper, a staple. Flakes, powder and chilli peppers are not bell peppers.
const NOT_FRESH = '(?! (?:flakes?|powder|corns?|sauce))';
const ONE_NAME = [
  // An oil is its own thing: mustard oil isn't in a mustard dressing, nor olive oil in
  // olives. Plain cooking oils are all just oil, a staple.
  [/\b(?:sunflower|rapeseed|canola|groundnut|peanut|cooking|frying|neutral|refined) oil\b/g, 'oil'],
  [/\b(mustard|sesame|coconut|olive|vegetable|avocado|truffle|walnut) oil\b/g, '$1oil'],
  [/\bcurry lea(?:f|ves)\b/g, 'curryleaf'],
  [/\b(?:chill(?:i|ie|y|is|ies|ys)|chil(?:i|ie|e|is|ies|es)|mirchi?s?)\b/g, 'chilli'],
  [/\bblack peppercorns?\b/g, 'black pepper'],
  [/\bcloves? (?:of )?garlic\b|\bgarlic cloves?\b/g, 'garlic'], // not the spice, a staple
  [/(?<!\b(?:bean|lemon|lime|orange) )\bcurds?\b|\bdahi\b|\byogh?o?urts?\b/g, 'yogurt'],
  [/\bpetits? pois\b/g, 'peas'],
  [/\bchick peas?\b/g, 'chickpeas'],
  [new RegExp(`\\b(?:(?:red|yellow|green|orange|sweet) )?(?:bell|sweet) peppers?\\b${NOT_FRESH}`, 'g'), 'capsicum'],
  [new RegExp(`\\b(?:red|yellow|green|orange) peppers?\\b${NOT_FRESH}`, 'g'), 'capsicum'],
  [new RegExp(`(?<!\\bchilli )\\bpeppers\\b${NOT_FRESH}`, 'g'), 'capsicum'],
  [/\bcapsicums\b/g, 'capsicum'],
  [/\b(?:dhaniya|dhanya|dhania|cilantro)\b/g, 'coriander'],
  [/\b(?:corn ?starch|corn flour)\b/g, 'cornflour'],
  [/\bmaida\b/g, 'flour'],
];
function oneName(text) {
  // "Chilli (Mirchi)" says it twice.
  return ONE_NAME.reduce((out, [other, name]) => out.replace(other, name), text).replace(/\b(\w+)(?: \1)+\b/g, '$1');
}

// Whole words, singular on both sides: "1 egg" is in "eggs", and not in "eggplant".
const singularText = value => normalizeForPhraseMatch(value).split(' ').map(singularize).join(' ');
function containsPhrase(text, phrase) {
  const wanted = singularText(phrase);
  return !!wanted && ` ${singularText(text)} `.includes(` ${wanted} `);
}

// A pantry name without its form words: "Free Range Eggs" is egg. All of it when
// nothing else is left.
function coreName(name) {
  const all = singularText(name).split(' ').filter(Boolean);
  return (all.filter(word => !FORM_WORDS.has(word)).join(' ') || all.join(' '));
}

function pantryTokenSets(state) {
  const pantry = Array.isArray(state?.pantry) ? state.pantry : [];
  const tokens = new Set();
  const names = [];
  for (const item of pantry) {
    const name = String(item?.name || '');
    if (!name.trim()) continue;
    names.push(coreName(name));
    matchTokens(normalizeForPhraseMatch(name)).forEach(word => tokens.add(word));
  }
  return { tokens, names };
}

function ingredientDisplayName(ingredient) {
  if (typeof ingredient === 'string') return ingredient;
  if (!ingredient || typeof ingredient !== 'object') return '';
  return ingredient.item || ingredient.name || ingredient.ingredient || '';
}

// What an ingredient is, for matching: its name only. Amounts and notes mention other
// food ("water, for boiling rice"), and some names carry the note themselves.
function ingredientName(ingredient) {
  const name = String(ingredientDisplayName(ingredient) || '').trim();
  return name.replace(/\s*\(?\bfor\b.*$/i, '').trim() || name;
}

function cleanMissingName(rawName) {
  let cleaned = String(rawName || '').trim();
  cleaned = cleaned.replace(/^[\d\/.,½¼¾⅓⅔\s-]+(?:cups?|tbsps?|tablespoons?|tsps?|teaspoons?|grams?|kgs?|mls?|ltrs?|ozs?|lbs?|pinch(?:es)?|handfuls?|cloves?|slices?|pieces?|packets?|cans?|bunche?s?|sprigs?|g|kg|ml|l|oz|lb)?\s*(?:of\s+)?/i, '');
  cleaned = cleaned.trim();
  if (cleaned.length > 30) cleaned = cleaned.slice(0, 30).trim();
  return cleaned;
}

function ingredientCovered(ingredientText, pantryData) {
  const text = String(ingredientText || '');
  if (!text.trim()) return true;

  if (STAPLES.some(staple => containsPhrase(text, staple))) return true;
  const { tokens, names } = pantryData || {};
  if (tokens?.size && matchTokens(normalizeForPhraseMatch(text)).some(token => tokens.has(token))) return true;
  return !!names?.some(name => name.length > 2 && containsPhrase(text, name));
}

function pantryCoverage(recipe, pantryData) {
  // An entry with no name can't be bought or checked, so it isn't counted.
  const ingredients = (Array.isArray(recipe?.ingredients) ? recipe.ingredients : []).filter(entry => ingredientName(entry));
  const needed = ingredients.length;
  let covered = 0;
  const missing = [];

  for (const ingredient of ingredients) {
    if (ingredientCovered(ingredientName(ingredient), pantryData)) covered++;
    else missing.push(cleanMissingName(ingredientDisplayName(ingredient)) || ingredientName(ingredient));
  }

  const coverageRatio = needed ? covered / needed : 0;
  return { needed, covered, missing, coverageRatio };
}


module.exports = {
  normalizeForPhraseMatch,
  containsPhrase,
  coreName,
  matchTokens,
  ingredientName,
  ingredientDisplayName,
  cleanMissingName,
  STAPLES,
  pantryTokenSets,
  ingredientCovered,
  pantryCoverage,
};
