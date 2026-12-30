'use strict';
const Household = require('../public/household');
const { localTime } = require('./metNorway');
/* The last good weather, kept on the server for 15 minutes, so every screen in the home
   shares one question and the free service is not overused. If the next question fails, the
   last good answer serves for two hours, and nobody asks again for five minutes. */
const FRESH_MS = 15 * 60e3, OLD_MS = 2 * 3600e3, WAIT_MS = 5 * 60e3;
function keepWeather({ ask, now = Date.now }) {
    let kept = null, at = 0, failedAt = 0, error = null, asking = null;
    const last = () => kept && now() - at < OLD_MS ? kept : null;
    return async function weather() {
        if (kept && now() - at < FRESH_MS) return kept;
        if (error && now() - failedAt < WAIT_MS) { if (last()) return last(); throw error; }
        // Several devices at once are one question.
        asking = asking || Promise.resolve().then(ask).then(w => { kept = w; at = now(); error = null; return w; }, e => { error = e; failedAt = now(); if (last()) return last(); throw e; }).finally(() => { asking = null; });
        return asking;
    };
}
// A service that never answers must not hold up the one behind it.
function within(ms, promise) {
    let timer; const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`no answer in ${ms / 1000} s`)), ms); });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
// Made-up weather for the demo and the tests, which never ask a real service.
function madeUp(now = new Date()) {
    const start = new Date(now); start.setMinutes(0, 0, 0);
    return { location: Household.city, temperatureC: 9, windKph: 18, condition: 'Partly cloudy', observedAt: localTime(start),
        hourly: [0, 1, 2, 3, 4].map(h => ({ time: localTime(new Date(start.getTime() + h * 3600e3)), temperatureC: 9 + (h > 2 ? 1 : 0), condition: h % 2 ? 'Light rain' : 'Partly cloudy', precipitationProbability: [0, 5, 10, 20, 35][h], windKph: 18 })),
        pollen: { indexText: 'Low', value: 0, kind: '', detail: 'No notable pollen' }, source: 'made up' };
}
module.exports = { keepWeather, madeUp, within };
