'use strict';
/* Finds a city by name, for the setup and settings pages, so nobody has to look up a
   latitude. Asks Open-Meteo's place search (free, no account, data from GeoNames). */
async function findPlaces(name) {
  const q = String(name || '').trim().slice(0, 60);
  if (q.length < 2) return [];
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' })}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const found = (await r.json()).results;
  return (Array.isArray(found) ? found : []).filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && p.timezone)
    .map(p => ({ city: String(p.name).slice(0, 60), region: [p.admin1, p.country].filter(Boolean).join(', '), latitude: Math.round(p.latitude * 100) / 100, longitude: Math.round(p.longitude * 100) / 100, timeZone: p.timezone }));
}
module.exports = { findPlaces };
