'use strict';
require('./home');
// One weather answer for every screen in the home.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { keepWeather, madeUp } = require('../server/weatherKeep');
const MIN = 60e3;
function setup(answers) { let t = 0, asked = 0; const w = keepWeather({ now: () => t, ask: async () => { const a = answers[Math.min(asked++, answers.length - 1)]; if (a instanceof Error) throw a; return a; } }); return { w, at: m => { t = m * MIN; }, asked: () => asked }; }
test('every page load for 15 minutes is one question', async () => { const s = setup(['a', 'b']); assert.deepEqual(await Promise.all([s.w(), s.w(), s.w()]), ['a', 'a', 'a']); s.at(14); assert.equal(await s.w(), 'a'); assert.equal(s.asked(), 1); s.at(16); assert.equal(await s.w(), 'b'); assert.equal(s.asked(), 2); });
test('a failure keeps the last good answer for two hours, and asks again only every five minutes', async () => {
  const s = setup(['a', new Error('limit')]); await s.w(); s.at(20); assert.equal(await s.w(), 'a'); s.at(24); await s.w(); assert.equal(s.asked(), 2); s.at(26); await s.w(); assert.equal(s.asked(), 3); s.at(119); assert.equal(await s.w(), 'a'); s.at(121); await assert.rejects(s.w(), /limit/);
});
test('nothing kept: the error is said, and it recovers', async () => { const s = setup([new Error('limit'), 'b']); await assert.rejects(s.w()); await assert.rejects(s.w()); assert.equal(s.asked(), 1); s.at(6); assert.equal(await s.w(), 'b'); });
