/* Adding or changing a recipe. One line is one ingredient ("200 g paneer, cubed"), one line
   is one step, so a recipe can be typed or pasted without filling in a table. The server
   splits the lines (server/recipes.js) and refuses to overwrite a newer version. */
(() => {
'use strict';
const HH = window.Household, esc = s => window.escapeHtml(s);
const MEAL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
let sheet = null, recipe = null, done = null, saving = false, start = '';

function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement('dialog');
  sheet.id = 'recipe-edit';
  sheet.className = 'routine-sheet recipe-edit';
  sheet.setAttribute('aria-labelledby', 'recipe-edit-title');
  sheet.addEventListener('cancel', e => { e.preventDefault(); close(); });
  sheet.addEventListener('click', e => { if (e.target.closest('[data-re=close]')) close(); });
  sheet.addEventListener('submit', save);
  return sheet;
}
const value = () => {
  const f = sheet.querySelector('form').elements;
  return { title: f.title.value, mealType: HH.MEALS.filter(m => f[`meal-${m}`].checked).join(','), totalTimeMinutes: f.minutes.value, servings: f.servings.value, vegetarian: f.vegetarian.checked, ingredients: f.ingredients.value, steps: f.steps.value, sourceUrl: f.sourceUrl.value, summary: f.summary.value, cuisine: f.cuisine.value, proteinGPerServing: f.protein.value, caloriesPerServing: f.calories.value };
};
function draw() {
  const r = recipe || { title: '', mealType: 'dinner', totalTimeMinutes: '', servings: '', isVegetarian: !!HH.food.avoid.includes('chicken') && !!HH.food.avoid.includes('meat') && !!HH.food.avoid.includes('fish'), sourceUrl: '', summary: '', cuisine: '', edit: { ingredients: '', steps: '' } };
  const meals = r.mealType.split(','), field = (label, input, note = '') => `<label class="re-field"><span>${label}</span>${input}${note ? `<small>${note}</small>` : ''}</label>`;
  const check = (name, label, on) => `<label class="re-check"><input type="checkbox" name="${name}"${on ? ' checked' : ''}><span>${label}</span></label>`;
  const text = (name, v, extra = '') => `<input class="home-input" type="text" name="${name}" value="${esc(v ?? '')}" autocomplete="off" ${extra}>`;
  sheet.innerHTML = `<form class="routine-sheet-inner" novalidate><div class="routine-sheet-head"><div class="routine-sheet-titles"><h2 id="recipe-edit-title">${recipe ? 'Edit recipe' : 'Add a recipe'}</h2></div>
      <button type="button" class="routine-sheet-close" data-re="close" aria-label="Close without saving"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
    <div class="routine-sheet-body">
      ${field('Name', text('title', r.title, 'maxlength="120" required'))}
      <fieldset class="re-group"><legend>Good for</legend>${HH.MEALS.map(m => check(`meal-${m}`, MEAL[m], meals.includes(m))).join('')}</fieldset>
      <div class="re-pair">${field('Minutes', `<input class="home-input" type="number" inputmode="numeric" name="minutes" min="1" max="2880" value="${r.totalTimeMinutes || ''}">`)}${field('Serves', text('servings', r.servings, 'maxlength="40"'))}</div>
      ${check('vegetarian', 'Vegetarian', r.isVegetarian)}
      ${field('Ingredients', `<textarea class="home-input" name="ingredients" rows="7" placeholder="200 g paneer, cubed\n1 onion\nSalt">${esc(r.edit.ingredients)}</textarea>`, 'One on each line. Put a note after a comma.')}
      ${field('Method', `<textarea class="home-input" name="steps" rows="7">${esc(r.edit.steps)}</textarea>`, 'One step on each line.')}
      <details class="re-more"${r.sourceUrl || r.summary || r.cuisine || r.proteinGPerServing || r.caloriesPerServing ? ' open' : ''}><summary>More</summary>
        ${field('Link to the original', `<input class="home-input" type="url" name="sourceUrl" maxlength="1000" value="${esc(r.sourceUrl)}">`)}
        ${field('In one line', text('summary', r.summary, 'maxlength="400"'))}
        ${field('Kitchen (Indian, Italian)', text('cuisine', r.cuisine, 'maxlength="40"'))}
        <div class="re-pair">${field('Protein, g a serving', `<input class="home-input" type="number" inputmode="decimal" name="protein" min="0" max="5000" step="any" value="${r.proteinGPerServing ?? ''}">`)}${field('kcal a serving', `<input class="home-input" type="number" inputmode="decimal" name="calories" min="0" max="5000" step="any" value="${r.caloriesPerServing ?? ''}">`)}</div>
      </details>
      <p class="sheet-error" id="recipe-edit-error" role="alert"></p>
    </div>
    <div class="re-foot"><button type="button" class="soft-button" data-re="close">Cancel</button><button type="submit" class="primary-button">Save recipe</button></div></form>`;
}
function open(r, then) {
  if (ensure().open) return;
  recipe = r || null; done = then || null; saving = false;
  document.body.append(sheet); // last, so it lies over the recipe it changes
  draw();
  sheet.showModal();
  sheet.querySelector('.routine-sheet-body').scrollTop = 0;
  start = JSON.stringify(value());
  sheet.querySelector(recipe ? '[data-re=close]' : 'input[name=title]').focus();
}
function close() {
  if (!sheet?.open) return;
  if (!saving && start !== JSON.stringify(value()) && !window.confirm('Close without saving this recipe?')) return;
  sheet.close();
}
async function save(e) {
  e.preventDefault();
  if (saving) return;
  const error = sheet.querySelector('#recipe-edit-error'), button = sheet.querySelector('[type=submit]'), v = value();
  if (!v.title.trim()) { error.textContent = 'Give the recipe a name.'; sheet.querySelector('input[name=title]').focus(); return; }
  if (!v.mealType) { error.textContent = 'Choose at least one meal.'; return; }
  saving = true; button.disabled = true; error.textContent = '';
  try {
    const res = await fetch(recipe ? `/api/recipes/${recipe.id}` : '/api/recipes', { method: recipe ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...v, ...(recipe ? { rev: recipe.rev } : {}) }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { error.textContent = data.error || 'Not saved. Try again.'; return; }
    start = JSON.stringify(value());
    const was = recipe, then = done;
    sheet.close();
    window.showToast(was ? 'Recipe saved' : `Added ${window.displayName(data.recipe.title)}`);
    if (then) then(data.recipe);
    await window.recipeSaved(data.recipe);
    if (!was) window.HomeMeals?.show('all');
  } catch { error.textContent = 'Not confirmed. It may have been saved. Check your recipes before you try again.'; } finally { saving = false; button.disabled = false; }
}
window.addEventListener('home-idle:change', e => { if (['day', 'night'].includes(e.detail?.mode) && sheet?.open) sheet.close(); });
window.RecipeEdit = { open, close };
})();
