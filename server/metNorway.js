'use strict';
/* MET Norway, the backup for when Open-Meteo doesn't answer. Free and without an account.
   Their rules (api.met.no/doc/TermsOfService): say who is asking, don't ask again before
   `Expires`, two decimals of the place are enough, and give credit (the weather card does).
   "Who is asking" is the contact address in Settings. Without one this backup stays off.
   It has no pollen, and says how much rain will fall, not how likely it is, so
   `precipitationProbability` is left out rather than guessed. */
const Household = require('../public/household');
const LEAST_MS = 10 * 60e3, MOST_MS = 2 * 3600e3;
const SKY = { clearsky: 'Clear', fair: 'Mainly clear', partlycloudy: 'Partly cloudy', cloudy: 'Overcast', fog: 'Fog' };
const localTime = d => `${new Intl.DateTimeFormat('en-CA', { timeZone: Household.tz }).format(d)}T${new Intl.DateTimeFormat('en-GB', { timeZone: Household.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)}`;

// "heavyrainshowers_day" in the words the rest of the app already knows.
function words(symbol) {
    const s = String(symbol || '').split('_')[0];
    if (SKY[s]) return SKY[s];
    if (/thunder/.test(s)) return 'Thunderstorm';
    if (/sleet/.test(s)) return 'Rain and sleet';
    const much = /^light/.test(s) ? 'Light ' : /^heavy/.test(s) ? 'Heavy ' : '';
    if (/snow/.test(s)) return much ? `${much}snow` : 'Snow';
    if (/rainshowers/.test(s)) return much === 'Heavy ' ? 'Heavy showers' : 'Rain showers';
    if (/rain/.test(s)) return much ? `${much}rain` : 'Rain';
    return 'Weather';
}
function fromMet(doc, now) {
    const all = (doc?.properties?.timeseries || []).map(x => ({ at: Date.parse(x.time), now: x.data?.instant?.details || {}, next: x.data?.next_1_hours || {} }));
    const i = all.findLastIndex(x => x.at <= now), first = all[i];
    if (!first || now - first.at > 2 * 3600e3 || !Number.isFinite(first.now.air_temperature)) throw new Error('MET Norway has no forecast for this hour');
    const kph = x => Number.isFinite(x.now.wind_speed) ? Math.round(x.now.wind_speed * 36) / 10 : 0;
    const hours = all.slice(i, i + 5).filter(x => Number.isFinite(x.now.air_temperature) && x.next.summary);
    return {
        location: Household.city, temperatureC: first.now.air_temperature, windKph: kph(first), condition: words(first.next.summary?.symbol_code), observedAt: localTime(new Date(first.at)),
        hourly: hours.map(x => ({ time: localTime(new Date(x.at)), temperatureC: x.now.air_temperature, condition: words(x.next.summary.symbol_code), windKph: kph(x), ...(Number.isFinite(x.next.details?.precipitation_amount) ? { precipitationMm: x.next.details.precipitation_amount } : {}) })),
        source: 'met-norway'
    };
}
const address = ({ latitude, longitude }) => `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${latitude.toFixed(2)}&lon=${longitude.toFixed(2)}`;
async function ask(contact) {
    if (!contact) throw new Error('the backup needs a contact address in Settings');
    const r = await fetch(address(Household.place), { headers: { 'User-Agent': `HomeOS-starter/1 ${contact.replace(/^mailto:/, '')}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`MET Norway answered ${r.status}`);
    return { doc: await r.json(), expires: Date.parse(r.headers.get('expires') || '') };
}
function metNorway({ contact = () => '', get = () => ask(contact()), now = Date.now } = {}) {
    let doc = null, until = 0, place = '';
    return async function backup() {
        const here = address(Household.place);
        if (!doc || here !== place || now() >= until) { const a = await get(); doc = a.doc; place = here; until = Math.min(now() + MOST_MS, Math.max(now() + LEAST_MS, a.expires || 0)); }
        return fromMet(doc, now());
    };
}
module.exports = { metNorway, fromMet, words, address, localTime };
