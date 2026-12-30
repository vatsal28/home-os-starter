'use strict';
/* The home's recipes, in recipes.sqlite in the data folder. Uses the SQLite that is part
   of Node, so there is no database program to install. The table is made on first start
   and filled once with a few recipes. Deleting one is for good: it doesn't come back. */
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const Household = require('../public/household');
const Detail = require('./recipeDetail');
const { own } = require('./files');
const { pantryTokenSets, pantryCoverage, containsPhrase } = require('./pantryMatch');
const { recipeMatchesIngredientQuery, filterAndAnnotateRecipesByIngredient } = require('./recipeSearch');
const { foodKind } = require('./foodKind');

const SCHEMA = 1;
const fail = (status, message, extra) => { throw Object.assign(new Error(message), { statusCode: status, extra }); };
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
const parse = v => { try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch { return []; } };

/* ---------- writing an ingredient as one line ---------- */
// "200 g paneer, cubed" is an amount, a name and a note. "Salt" is only a name.
const UNIT = 'cups?|tbsps?|tablespoons?|tsps?|teaspoons?|grams?|g|kg|ml|cl|dl|litres?|liters?|l|oz|ounces?|lbs?|pounds?|pints?|pinch(?:es)?|handfuls?|cloves?|slices?|cans?|tins?|packs?|packets?|bunch(?:es)?|sprigs?|sticks?|cm|inch(?:es)?';
const AMOUNT = new RegExp(`^((?:about |half |a )?(?:\\d[\\d\\s/.,-]*|[\\u00bc-\\u00be\\u2150-\\u215e]|half(?: an?)?|a(?=\\s+(?:${UNIT})\\b))[\\u00bc-\\u00be\\u2150-\\u215e]?\\s*(?:(?:${UNIT})\\b\\.?)?)\\s+(?:of\\s+)?(\\S.*)$`, 'i');
function readIngredient(text) {
  if (text && typeof text === 'object') return { item: line(text.item ?? text.name, 120), quantity: line(text.quantity ?? text.amount, 60), notes: line(text.notes, 160) };
  const all = line(text, 300).replace(/^[-*•]\s*/, ''), comma = all.indexOf(', ');
  const head = comma > 0 ? all.slice(0, comma) : all, notes = comma > 0 ? all.slice(comma + 2).trim() : '';
  const m = head.match(AMOUNT);
  return m ? { item: line(m[2], 120), quantity: line(m[1], 60), notes: line(notes, 160) } : { item: line(head, 120), quantity: '', notes: line(notes, 160) };
}
const writeIngredient = i => `${[i.quantity, i.item].filter(Boolean).join(' ')}${i.notes ? `, ${i.notes}` : ''}`;

/* ---------- checking what someone typed ---------- */
function checkRecipe(input) {
  const r = input && typeof input === 'object' ? input : {};
  const title = line(r.title, 200);
  if (!title) fail(400, 'Give the recipe a name.');
  if (title.length > 120) fail(400, 'The name is too long. Use 120 characters at most.');
  const meal = String(r.mealType || 'dinner').toLowerCase().split(',').map(m => m.trim());
  if (!meal.length || !meal.every(m => Household.MEALS.includes(m))) fail(400, 'Choose breakfast, lunch or dinner.');
  const minutes = r.totalTimeMinutes === '' || r.totalTimeMinutes == null ? null : Number(r.totalTimeMinutes);
  if (minutes !== null && !(Number.isInteger(minutes) && minutes > 0 && minutes <= 2880)) fail(400, 'The time must be a whole number of minutes.');
  const lines = v => Array.isArray(v) ? v : String(v ?? '').split(/\r?\n/);
  const ingredients = lines(r.ingredients).map(readIngredient).filter(i => i.item), steps = lines(r.steps).map(s => line(s, 1500).replace(/^\d+[.)]\s+/, '')).filter(Boolean);
  if (ingredients.length > 60 || steps.length > 60) fail(400, 'Use 60 ingredients and 60 steps at most.');
  let url = '';
  if (r.sourceUrl) { try { url = new URL(String(r.sourceUrl).trim()).toString(); } catch { url = ''; } if (!/^https?:\/\//i.test(url) || url.length > 1000) fail(400, 'The link must start with https://.'); }
  const amount = (v, name) => { if (v === '' || v == null) return null; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 5000) fail(400, `The ${name} must be a number.`); return n; };
  return { title, cuisine: line(r.cuisine, 40), meal: [...new Set(meal)].join(','), minutes, servings: line(r.servings, 40), summary: line(r.summary, 400), url, ingredients, steps, vegetarian: r.vegetarian === true ? 1 : 0, protein: amount(r.proteinGPerServing, 'protein'), calories: amount(r.caloriesPerServing, 'calories') };
}

class Recipes {
  constructor({ file, seeds = [], now = () => new Date() }) {
    this.now = now;
    const fresh = !fs.existsSync(file);
    this.db = new DatabaseSync(file);
    own(file, 0o600);
    this.db.exec('PRAGMA busy_timeout = 3000');
    const version = this.db.prepare('PRAGMA user_version').get().user_version;
    if (version > SCHEMA) throw new Error('recipes.sqlite was made by a newer version of Home OS.');
    if (version < 1) {
      this.db.exec(`CREATE TABLE IF NOT EXISTS recipes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, rev INTEGER NOT NULL DEFAULT 1,
        title TEXT NOT NULL, cuisine TEXT NOT NULL DEFAULT '', meal TEXT NOT NULL DEFAULT 'dinner', minutes INTEGER, servings TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
        ingredients TEXT NOT NULL DEFAULT '[]', steps TEXT NOT NULL DEFAULT '[]', vegetarian INTEGER NOT NULL DEFAULT 0, protein REAL, calories REAL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
      if (fresh) for (const s of seeds) this.add(s);
      this.db.exec(`PRAGMA user_version = ${SCHEMA}`);
    }
  }
  close() { this.db.close(); }
  copyTo(file) { this.db.prepare('VACUUM INTO ?').run(file); own(file, 0o600); }
  row(id) { return Number.isSafeInteger(Number(id)) && Number(id) > 0 ? this.db.prepare('SELECT * FROM recipes WHERE id = ?').get(Number(id)) : undefined; }
  shape(r) {
    const ingredients = parse(r.ingredients);
    return {
      id: r.id, rev: r.rev, title: r.title, cuisine: r.cuisine, mealType: r.meal, totalTimeMinutes: r.minutes || 0, servings: r.servings, summary: r.summary, sourceUrl: r.url,
      ingredients, kind: foodKind(r.title, ingredients, !!r.vegetarian), isVegetarian: !!r.vegetarian, proteinGPerServing: r.protein, caloriesPerServing: r.calories, isHighProtein: (r.protein || 0) >= 25,
    };
  }
  /* ---------- add, change, delete ---------- */
  add(input) {
    const r = checkRecipe(input), at = this.now().toISOString();
    const same = this.db.prepare('SELECT id FROM recipes WHERE lower(title) = lower(?)').get(r.title);
    if (same) fail(409, 'A recipe with that name is already here.', { id: same.id });
    const done = this.db.prepare('INSERT INTO recipes (title, cuisine, meal, minutes, servings, summary, url, ingredients, steps, vegetarian, protein, calories, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(r.title, r.cuisine, r.meal, r.minutes, r.servings, r.summary, r.url, JSON.stringify(r.ingredients), JSON.stringify(r.steps), r.vegetarian, r.protein, r.calories, at, at);
    return Number(done.lastInsertRowid);
  }
  edit(id, rev, input) {
    const had = this.row(id);
    if (!had) fail(404, 'That recipe no longer exists.');
    const r = checkRecipe(input);
    const same = this.db.prepare('SELECT id FROM recipes WHERE lower(title) = lower(?) AND id != ?').get(r.title, had.id);
    if (same) fail(409, 'A recipe with that name is already here.', { id: same.id });
    const done = this.db.prepare('UPDATE recipes SET rev = rev + 1, title = ?, cuisine = ?, meal = ?, minutes = ?, servings = ?, summary = ?, url = ?, ingredients = ?, steps = ?, vegetarian = ?, protein = ?, calories = ?, updated_at = ? WHERE id = ? AND rev = ?')
      .run(r.title, r.cuisine, r.meal, r.minutes, r.servings, r.summary, r.url, JSON.stringify(r.ingredients), JSON.stringify(r.steps), r.vegetarian, r.protein, r.calories, this.now().toISOString(), had.id, Number(rev) || 0);
    if (!done.changes) fail(409, 'That recipe was changed on another device. Open it again to see it.');
    return had.id;
  }
  remove(id) { if (!this.row(id)) fail(404, 'That recipe no longer exists.'); this.db.prepare('DELETE FROM recipes WHERE id = ?').run(Number(id)); }

  /* ---------- reading ---------- */
  // One recipe with its method, and what the pantry has of it.
  page(id, pantry) {
    const r = this.row(id);
    if (!r) return null;
    const recipe = this.shape(r), steps = parse(r.steps);
    return { ...recipe, list: Detail.ingredients(recipe.ingredients, pantry), steps: Detail.steps(steps), yields: Detail.servings(recipe.servings), edit: { ingredients: recipe.ingredients.map(writeIngredient).join('\n'), steps: steps.join('\n') } };
  }
  // What the pantry lacks for these recipes. An unknown id is left out.
  coverage(ids, state) {
    const have = pantryTokenSets(state), out = {};
    for (const id of [...new Set(ids.map(Number))].slice(0, 40)) {
      const r = this.row(id);
      if (r) { const { needed, covered, missing } = pantryCoverage({ ingredients: parse(r.ingredients) }, have); out[r.id] = { needed, covered, missing: [...new Set(missing)] }; }
    }
    return out;
  }
  /* The list, best first for a meal: the right meal, quick enough, and mostly at home.
     Filters: q (search), veg, highProtein, cookable, maxMinutes, exclude (ids), and ideas:
     only what the food choices in Settings allow. Searching always shows everything. */
  find(query, state) {
    const meal = Household.MEALS.includes(query.mealType) ? query.mealType : 'dinner', max = Number(query.maxMinutes) || 0, q = String(query.q || '').trim();
    const have = pantryTokenSets(state), skip = new Set(String(query.exclude || '').split(',').map(Number).filter(Boolean)), planned = new Set(Object.values(state.meals || {}).flatMap(d => Object.values(d || {})).map(s => Number(s && s.recipeId)).filter(Boolean));
    const { avoid, without } = Household.food, all = this.db.prepare('SELECT * FROM recipes').all().map(r => this.shape(r));
    let list = all.filter(r => !skip.has(r.id));
    if (query.ideas === '1') list = list.filter(r => !avoid.includes(r.kind) && !without.some(w => containsPhrase(r.title, w) || r.ingredients.some(i => containsPhrase(i.item, w))));
    if (q) list = list.filter(r => recipeMatchesIngredientQuery(r, q));
    if (query.veg === '1') list = list.filter(r => r.isVegetarian);
    if (query.highProtein === '1') list = list.filter(r => r.isHighProtein);
    if (max) list = list.filter(r => r.totalTimeMinutes && r.totalTimeMinutes <= max);
    list = list.map(r => {
      const p = pantryCoverage(r, have), meals = r.mealType.split(',');
      const score = (meals.includes(meal) ? 40 : 0) + (r.totalTimeMinutes ? (r.totalTimeMinutes <= (meal === 'dinner' ? 45 : 30) ? 24 : -Math.min(40, r.totalTimeMinutes - 30)) : 0) + Math.round(p.coverageRatio * 50) - (planned.has(r.id) ? 60 : 0);
      return { ...r, score, pantry: { needed: p.needed, covered: p.covered, missing: p.missing.slice(0, 6), coverageRatio: p.coverageRatio } };
    });
    if (query.cookable === '1') list = list.filter(r => r.pantry.needed && r.pantry.coverageRatio >= 0.8);
    list.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    const whole = (v, d, top) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 && v !== undefined && v !== '' ? Math.min(n, top) : d; };
    const limit = whole(query.limit, 12, 100) || 12, offset = whole(query.offset, 0, 1e6), total = list.length;
    const page = q ? filterAndAnnotateRecipesByIngredient(list, q, limit, offset) : list.slice(offset, offset + limit);
    return { total, limit, offset, hasMore: offset + page.length < total, knowsProtein: all.some(r => r.proteinGPerServing), recipes: page };
  }
}
module.exports = { Recipes, readIngredient, writeIngredient };
