'use strict';
/* One recipe as its page shows it: GET /api/recipes/:id. For each ingredient it says why
   it counts as at home, and never passes a guess off as a fact:
     have: 'pantry'  something in the pantry matches; `from` names it when it differs
     have: 'staple'  assumed at home (salt, oil), not checked
     have: 'no'      nothing matches; `buy` is the short name for the shopping list */
const { STAPLES, normalizeForPhraseMatch, containsPhrase, coreName, matchTokens, ingredientName, ingredientDisplayName, cleanMissingName } = require('./pantryMatch');

const NO_AMOUNT = /^(not (specified|mentioned|given|stated)|unspecified|unknown|n\/?a|none|null|-)$/i;
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();

// The pantry item that best explains why an ingredient counts as covered. The same
// rules as ingredientCovered(), but it says which item.
function pantryItemFor(text, pantry) {
  const tokens = new Set(matchTokens(normalizeForPhraseMatch(text)));
  let best = null, score = 0;
  for (const item of pantry) {
    const core = coreName(item && item.name);
    if (!core) continue;
    const own = matchTokens(normalizeForPhraseMatch(item.name)), shared = own.filter(t => tokens.has(t)).length;
    const whole = core.length > 2 && containsPhrase(text, core);
    if (!whole && !shared) continue;
    const s = (whole ? 100 + core.length : 0) + shared * 10 - own.length;
    if (!best || s > score) { best = item; score = s; }
  }
  return best;
}

// "Onions" and "onion" need no explaining. "Coconut milk" and "milk", or "capsicum"
// and "red pepper", do.
const rawWords = text => [...new Set((String(text).toLowerCase().match(/[a-z]+/g) || []).map(w => w.replace(/(?<=..)(es|s)$/, '')))].sort().join(' ');
const sameWords = (a, b) => rawWords(a) === rawWords(b);

function ingredients(raw, pantry) {
  return (Array.isArray(raw) ? raw : []).map(entry => {
    const obj = entry && typeof entry === 'object' ? entry : {};
    const name = clean(ingredientDisplayName(entry));
    if (!name) return null;
    const amount = [obj.quantity ?? obj.amount, obj.unit].map(clean).filter(v => v && !NO_AMOUNT.test(v)).join(' ');
    const text = ingredientName(entry); // never the notes: "oil, for the eggs" is not eggs
    const out = { name, amount, notes: clean(obj.notes) };
    const item = pantryItemFor(text, pantry);
    if (item) {
      return { ...out, have: 'pantry', from: sameWords(cleanMissingName(name), item.name) ? '' : clean(item.name) };
    }
    if (STAPLES.some(s => containsPhrase(text, s))) return { ...out, have: 'staple', from: '' };
    return { ...out, have: 'no', from: '', buy: cleanMissingName(name) || name };
  }).filter(Boolean);
}

// Numbering goes, amounts and ranges stay: "1. 200 g paneer" loses its 1, while
// "2 - 3 whistles" and "1:1 rice and water" are cooking instructions.
const NUMBERING = /^(?:step\s*\d+\s*[.):-]\s*|\d+\s*[.)]\s+|\d+\s*[:-]\s+(?!\d))/i;
function steps(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map(s => clean(s && typeof s === 'object' ? s.text ?? s.step ?? s.instruction ?? s.description : s).replace(NUMBERING, ''))
    .filter(Boolean);
}

// "serves 4", "makes 2 rolls", or nothing. `known` decides whether per-serving numbers
// can be shown: without a count they are more likely for the whole dish.
function servings(raw) {
  const said = clean(raw).replace(/^(serves|makes)\s+/i, ''), m = said.match(/^(\d+(?:\s*(?:-|\u2013|to)\s*\d+)?)\s*(.*)$/i);
  // "1+; use 2 eggs per person" is advice, not a number of servings.
  if (NO_AMOUNT.test(said) || (m && (!Number(m[1].match(/\d+/)[0]) || /^[^a-z]/i.test(m[2])))) return { text: '', known: false };
  if (!m) return { text: said, known: false };
  const thing = m[2].replace(/^(people|persons?|servings?|portions?|adults?)\b\.?\s*/i, '');
  return { text: thing ? `makes ${m[1]} ${thing}` : `serves ${m[1]}`, known: true };
}

module.exports = { ingredients, steps, servings };
