/* Plates: every dish gets a drawing made from what is in it, so food has
   a picture without a photo. Pure: the same dish always looks the same, on every device.
   look(title, names) decides; svg(look) draws. With no ingredients saved the look comes
   from the dish's name alone, which is a guess and only ever decoration: it is hidden
   from screen readers and no text is drawn from it. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DishPlate = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // What is under the toppings, by the first match in the name, then the ingredients.
  const BASES = [
    [/salad|slaw/, '#a9c676', 'sage'], [/noodle|ramen|chow ?mein|hakka|pad thai|vermicelli/, '#efd38f', 'peach', 'strands'], [/pasta|spaghetti|penne|macaroni|mac and|lasagne|gnocchi/, '#f2d58d', 'rose', 'strands'],
    [/toast|sandwich|burger|wrap|roll|frankie|quesadilla|taco|burrito(?! bowl)/, '#e2b67a', 'butter'], [/pizza|dosa|uttapam|chilla|cheela|paratha|roti|naan|pancake|bread/, '#e6be7e', 'peach'],
    [/palak|saag|spinach curry|green curry|pesto/, '#6f9a55', 'sage'], [/rajma|chole|chana masala|black bean|chilli con|kidney bean/, '#a4603d', 'rose'], [/dal\b|daal|lentil|khichdi|kadhi|sambar|moong/, '#e6b84c', 'butter'],
    [/chill?i (soya|paneer|mushroom|gobi|potato|chicken)|manchurian|schezwan/, '#c4623a', 'sage'],
    [/butter chicken|makhani|tikka masala|shakshuka|tomato|red curry|vindaloo|korma|curry|masala(?! oats)|kadai|jalfrezi/, '#dc8a45', 'peach'], [/soup|stew|broth/, '#e8b665', 'butter'],
    [/omelette|omelet|frittata|bhurji|scrambl/, '#f5d264', 'butter'], [/oats|porridge|parfait|yogurt|smoothie|kheer|granola|cereal|muesli/, '#fbf3e2', 'rose'], [/risotto|biryani|pulao|fried rice|poha|upma|rice|quinoa|bowl/, '#f8ecc9', ''],
  ];
  // Colour, shape, how many. The first names in the recipe win, so the main thing shows.
  const TOPS = [
    [/paneer|halloumi/, '#f6d9a2', 'cube', 7], [/tofu|tempeh/, '#e9d5a6', 'cube', 7], [/potato|aloo|gnocchi/, '#eccb7c', 'cube', 6], [/parmesan|feta|mozzarella|cheddar|cheese/, '#f9e7a4', 'cube', 6],
    [/black chickpea/, '#5a3a2a', 'ball', 9], [/soya(?! sauce)|soy chunk|nutrela/, '#b07a48', 'chunk', 7],
    [/(?<!black )chickpea|chana|chole/, '#deb068', 'ball', 9], [/rajma|kidney bean|black bean/, '#7c3b2c', 'ball', 9], [/petit pois|\bpeas?\b/, '#86b356', 'ball', 10], [/corn(?!flour|starch)/, '#f3c63f', 'ball', 10], [/tomato/, '#d9553b', 'ball', 7], [/blueberr|berries|grape/, '#5b4f94', 'ball', 8], [/strawberr|raspberr|cherry/, '#cf3f51', 'ball', 7],
    [/\beggs?\b|omelette/, '#fffaf0', 'egg', 3], [/mushroom/, '#c4a083', 'slice', 7], [/carrot/, '#ea8c37', 'slice', 7], [/red (bell )?pepper|red capsicum/, '#cf4a35', 'slice', 7], [/capsicum|bell pepper|green pepper/, '#5d9a4a', 'slice', 7], [/avocado/, '#a3c25f', 'slice', 6], [/green bean|beans/, '#6b9b48', 'slice', 7], [/aubergine|eggplant|brinjal|baingan/, '#6c4a7d', 'slice', 6], [/banana/, '#f5e2a0', 'disc', 6], [/cucumber|courgette|zucchini|kheera/, '#a8cc8c', 'disc', 6], [/beetroot/, '#9c2f5b', 'disc', 6],
    [/spring onion|scallion/, '#7fb069', 'ring', 7], [/onion|shallot/, '#b0628f', 'ring', 6], [/cauliflower|gobi/, '#f3e8cc', 'floret', 6], [/broccoli/, '#4f8a45', 'floret', 6], [/spinach|palak|methi|kale|lettuce|rocket/, '#4c8a4b', 'leaf', 8], [/coriander|parsley|mint|basil|dhania/, '#5c9f52', 'leaf', 6],
    [/pomegranate/, '#c2324a', 'dot', 16], [/cashew|peanut|almond|nut\b|nuts\b/, '#cf9a5c', 'dot', 11], [/coconut/, '#ffffff', 'dot', 14], [/sesame|cumin|mustard seed/, '#7a5a35', 'dot', 14], [/chill?i/, '#c9402f', 'dot', 8], [/chicken|turkey/, '#d79a5e', 'cube', 6], [/lamb|mutton|beef|keema|mince/, '#8b4d34', 'ball', 9], [/salmon|tuna|fish/, '#f0936f', 'slice', 6], [/prawn|shrimp/, '#f3a07c', 'ring', 6],
  ];
  const TONES = ['peach', 'sage', 'sand', 'rose', 'butter']; // the colours are --tone-* in app.css, one for day and one for night
  const MAX_TOPS = 5;
  const hash = text => { let h = 0x811c9dc5; for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0; return h; };
  // Oils, spices and stock season a dish. They aren't what you see on the plate.
  const UNSEEN = /\boil\b|powder|\bsauce\b|paste|stock|vinegar|\bsalt\b|\bwater\b|flakes|flour|starch|juice|masala$/;

  // "Kale chane" is Hindi for black chickpeas, and what a dish is made without isn't on it.
  const said = title => String(title || '').toLowerCase().replace(/\bk[a]+le?a? chan+[aey]+\b/g, 'black chickpea')
    .replace(/\b(?:without|no|non|minus)\s+[a-z-]+(?:\s+(?:or|and)\s+[a-z-]+)?/g, ' ').replace(/\b[a-z]+[- ](?:free|less)\b/g, ' ');
  function look(title, names) {
    const name = said(title), list = (Array.isArray(names) ? names : []).map(n => String(n || '').toLowerCase()).filter(n => n && !UNSEEN.test(n));
    const under = BASES.find(([re]) => re.test(name)) || BASES.find(([re]) => /rice|noodle|pasta|oats|quinoa/.test(String(re)) && list.some(n => re.test(n)));
    const tops = [];
    // The name first: a mushroom risotto must show mushrooms, however the list is ordered.
    for (const text of [name, ...list]) for (const t of TOPS) if (tops.length < MAX_TOPS && t[0].test(text) && !tops.includes(t) && !(under && t[1] === under[1])) tops.push(t);
    return { seed: hash(name), base: under ? under[1] : '#f8ecc9', strands: !!(under && under[3]), tone: (under && under[2]) || TONES[hash(name) % TONES.length], guessed: !list.length,
      tops: (tops.length ? tops : [[0, '#5c9f52', 'leaf', 6], [0, '#dc8a45', 'dot', 12]]).map(([, colour, shape, count]) => ({ colour, shape, count })) };
  }

  const SHAPES = {
    cube: c => `<rect x="-9" y="-9" width="18" height="18" rx="4" fill="${c}"/><rect x="-9" y="3" width="18" height="6" rx="3" fill="#000" opacity=".07"/>`,
    slice: c => `<path d="M-13 4Q0-13 13 4Q0-3-13 4" fill="${c}"/>`, disc: c => `<circle r="9" fill="${c}"/><circle r="5.5" fill="#fff" opacity=".35"/>`,
    ring: c => `<circle r="8" fill="none" stroke="${c}" stroke-width="3.4"/>`, leaf: c => `<path d="M-11 0Q0-10 11 0Q0 10-11 0" fill="${c}"/>`,
    chunk: c => `<path d="M-9-4Q-6-10 1-9Q9-9 9-2Q11 6 4 9Q-5 11-9 5Q-11 0-9-4" fill="${c}"/><circle cx="-3" cy="-2" r="1.6" fill="#000" opacity=".16"/><circle cx="3.500" cy="2.500" r="1.9" fill="#000" opacity=".16"/><circle cx="2.500" cy="-4" r="1.200" fill="#000" opacity=".16"/>`,
    ball: c => `<circle r="6" fill="${c}"/>`, dot: c => `<circle r="3.2" fill="${c}"/>`, egg: c => `<ellipse rx="17" ry="14" fill="${c}"/><circle cx="1" r="7" fill="#f3b72f"/>`,
    floret: c => `<circle cx="-5" r="6" fill="${c}"/><circle cx="5" r="6" fill="${c}"/><circle cy="-6" r="6.5" fill="${c}"/>`,
  };
  function svg(l, className = 'dish-plate') {
    let h = l.seed || 1, bits = '';
    const rnd = () => (h = (Math.imul(h, 1664525) + 1013904223) >>> 0) / 4294967296;
    if (l.strands) for (let i = 0; i < 9; i++) { const r = 14 + i * 6.4; bits += `<path d="M${(100 - r).toFixed(1)} ${(100 + rnd() * 16 - 8).toFixed(1)}Q100 ${(100 - r * 1.25).toFixed(1)} ${(100 + r).toFixed(1)} ${(100 + rnd() * 16 - 8).toFixed(1)}T${(100 - r * .4).toFixed(1)} ${(100 + r * .8).toFixed(1)}" fill="none" stroke="#c79a45" stroke-opacity=".45" stroke-width="3"/>`; }
    l.tops.forEach((t, i) => { for (let j = 0; j < t.count; j++) {
      const a = (i / l.tops.length + (rnd() - .5) * (.9 / l.tops.length + .12)) * 2 * Math.PI, d = 14 + Math.sqrt(rnd()) * (t.shape === 'egg' ? 34 : 47);
      bits += `<g transform="translate(${(100 + Math.cos(a) * d).toFixed(1)} ${(100 + Math.sin(a) * d).toFixed(1)}) rotate(${Math.floor(rnd() * 360)}) scale(${(.85 + rnd() * .4).toFixed(2)})">${SHAPES[t.shape](t.colour)}</g>`;
    } });
    // The rim goes over the food instead of clipping it. A clip needs an id, and the same
    // dish can be on a page twice, once in a hidden tab, which left the other one unclipped.
    return `<svg class="${className}" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><ellipse cx="100" cy="108" rx="92" ry="90" fill="#2a2320" opacity=".1"/><circle cx="100" cy="100" r="92" fill="var(--plate-rim, #fff)"/><circle cx="100" cy="100" r="75" fill="${l.base}"/>${bits}<circle cx="100" cy="100" r="83" fill="none" stroke="var(--plate-rim, #fff)" stroke-width="18"/><circle cx="100" cy="100" r="83" fill="none" stroke="#2a2320" stroke-opacity=".06" stroke-width="2"/></svg>`;
  }
  const empty = (className = 'dish-plate') => `<svg class="${className} is-empty" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><circle cx="100" cy="100" r="90" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="7 9" stroke-linecap="round"/></svg>`;
  return { look, svg, empty };
});
