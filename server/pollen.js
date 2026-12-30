/* Which pollen is about today, and how much.
   Open-Meteo gives a forecast for each hour and each plant. The levels are MeteoSwiss's
   "Threshold values for pollen load classes" (January 2024). They are for the day's
   average and differ by plant: 30 grains of mugwort is a lot, 30 of birch is not.
   The forecast covers Europe. Elsewhere there is none, and the app says so. */
'use strict';
// [name, field, medium from, high from, very high from]
const PLANTS = [
  ['Grass', 'grass_pollen', 20, 50, 150],
  ['Birch', 'birch_pollen', 11, 70, 300],
  ['Alder', 'alder_pollen', 11, 70, 250],
  ['Mugwort', 'mugwort_pollen', 6, 15, 50],
];
const FIELDS = PLANTS.map(p => p[1]).join(',');
const LEVELS = ['Low', 'Medium', 'High', 'Very high'];
const and = l => l.length < 2 ? l.join('') : `${[l[0], ...l.slice(1, -1).map(n => n.toLowerCase())].join(', ')} and ${l.at(-1).toLowerCase()}`;

function pollenToday(hourly) {
  const found = [];
  for (const [name, field, ...from] of PLANTS) {
    // A missing hour is null, which is not zero.
    const hours = (Array.isArray(hourly?.[field]) ? hourly[field] : []).filter(v => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    if (!hours.length) continue;
    const mean = hours.reduce((a, b) => a + b, 0) / hours.length, value = Math.round(mean);
    found.push({ name, value, level: from.filter(n => value >= n).length, share: mean / from[0] });
  }
  if (!found.length) return { indexText: 'Unknown', value: 0, kind: '', detail: 'No pollen forecast' };
  found.sort((a, b) => b.level - a.level || b.share - a.share);
  const top = found[0], bad = found.filter(f => f.level > 0);
  // From Medium up, every plant that reached it, the worst first. Below that nothing is worth naming but the most.
  const kind = and(bad.length ? bad.map(f => f.name) : top.value > 0 ? [top.name] : []);
  return { indexText: LEVELS[top.level], value: top.value, kind, detail: top.value > 0 ? (bad.length ? bad : [top]).map(f => `${f.name} ${f.value}`).join(', ') + ' grains/m³' : 'No notable pollen' };
}
module.exports = { pollenToday, FIELDS };
