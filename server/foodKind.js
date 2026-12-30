'use strict';
/* What kind of food a recipe is: chicken, fish, meat, egg, veg, or '' when it doesn't say.
   Meat, fish and egg win over everything. "veg" needs the recipe's own tick, so "Grilled
   Salmon and Veg" is never called vegetarian. A guess from words, not an allergy check. */
const MEAT = /\b(lamb|mutton|gosht|beef|pork|bacon|ham|turkey|duck|keema|kheema|sausages?|mince|chorizo|pepperoni|salami|steak|venison)\b/;
const PLANT_MEAT = /\b(soya?|paneer|mushroom|veg(gie|an)?|vegetable|plant[- ]based) (keema|kheema|mince|sausages?|bacon|steak)\b/g;
function foodKind(title, ingredients, vegetarian) {
  const text = [title, ...ingredients.map(i => i.item)].join(' ').toLowerCase()
    .replace(/\b(egg[- ]?(less|free|plant)s?|(chicken|beef|fish|meat)[- ]?(less|free))\b/g, '').replace(PLANT_MEAT, '');
  if (/\b(chicken|murgh)/.test(text)) return 'chicken';
  if (/\b(fish|salmon|tuna|prawns?|shrimps?|cod|mackerel|haddock|squid|crab|anchov(y|ies)|sardines?)\b/.test(text)) return 'fish';
  if (MEAT.test(text)) return 'meat';
  if (/\b(eggs?|omelettes?|omelets?)\b/.test(text)) return 'egg';
  return vegetarian ? 'veg' : '';
}
module.exports = { foodKind };
