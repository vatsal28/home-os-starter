'use strict';
/* The weather where the home is, from Open-Meteo (free, no account), with MET Norway as
   the backup. Both get the home's rough position and nothing else about it. */
const Household = require('../public/household');
const { pollenToday, FIELDS } = require('./pollen');
const { keepWeather, within } = require('./weatherKeep');
const { metNorway } = require('./metNorway');

const WORDS = {
  0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle',
  56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow',
  80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm',
};
const inWords = code => WORDS[Number(code)] || 'Weather';
const round = n => Math.round(n * 100) / 100; // about a kilometre: enough for weather, and not the front door

function addresses({ latitude, longitude, timeZone }) {
  const url = (base, extra) => `${base}?${new URLSearchParams({ latitude: String(round(latitude)), longitude: String(round(longitude)), timezone: timeZone, ...extra })}`;
  return {
    weather: url('https://api.open-meteo.com/v1/forecast', { current: 'temperature_2m,weather_code,wind_speed_10m', hourly: 'temperature_2m,weather_code,precipitation_probability,wind_speed_10m', forecast_days: '2' }),
    pollen: url('https://air-quality-api.open-meteo.com/v1/air-quality', { hourly: FIELDS, forecast_days: '1' }),
  };
}
function nextHours(weather, count = 5) {
  const h = weather.hourly || {}, times = Array.isArray(h.time) ? h.time : [], now = weather.current?.time || times[0] || '';
  // The hour that has begun: 18:15 is still in the 18:00 row.
  const at = Math.max(0, times.findLastIndex(t => String(t) <= String(now)));
  return times.slice(at, at + count).map((time, i) => ({ time, temperatureC: h.temperature_2m?.[at + i] ?? null, condition: inWords(h.weather_code?.[at + i]), precipitationProbability: h.precipitation_probability?.[at + i] ?? null, windKph: Number(h.wind_speed_10m?.[at + i] ?? 0) }));
}
async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function createWeather({ contact = () => '', get = getJson, backup = metNorway({ contact }), now = Date.now } = {}) {
  async function ask() {
    const urls = addresses(Household.place);
    // Each may fail alone: no pollen is no reason to lose the temperature.
    const [asked, air] = await Promise.allSettled([within(8000, get(urls.weather)), within(8000, get(urls.pollen))]);
    const weather = asked.value || {}, pollen = pollenToday(air.value?.hourly);
    if (!Number.isFinite(weather.current?.temperature_2m)) {
      console.error(`Open-Meteo gave no weather (${asked.reason?.message || 'no temperature'}), asking MET Norway`);
      return { ...await backup(), pollen };
    }
    return { location: Household.city, temperatureC: weather.current.temperature_2m, windKph: Number(weather.current.wind_speed_10m ?? 0), condition: inWords(weather.current.weather_code), observedAt: weather.current.time || '', hourly: nextHours(weather), pollen, source: 'open-meteo' };
  }
  // A home that moved must not show the weather of the old place.
  let place = '', kept = null;
  return () => { const here = JSON.stringify(Household.place); if (here !== place) { place = here; kept = keepWeather({ ask, now }); } return kept(); };
}
module.exports = { createWeather, addresses, nextHours };
