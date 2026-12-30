'use strict';
require('./home');
// Which pollen is about, and how much.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { pollenToday, FIELDS } = require('../server/pollen');
const day = n => Array(24).fill(n), at = o => pollenToday(Object.fromEntries(Object.entries(o).map(([k, v]) => [`${k}_pollen`, Array.isArray(v) ? v : day(v)])));

test('levels follow each plant’s own scale, at the edges', () => {
  for (const [plant, edges] of Object.entries({ grass: [19, 20, 49, 50, 149, 150], birch: [10, 11, 69, 70, 299, 300], alder: [10, 11, 69, 70, 249, 250], mugwort: [5, 6, 14, 15, 49, 50] }))
    assert.deepEqual(edges.map(n => at({ [plant]: n }).indexText), ['Low', 'Medium', 'Medium', 'High', 'High', 'Very high'], plant);
  assert.equal(at({ grass: 5 }).indexText, 'Low', 'was High before');
});

test('it names the plant that matters, not the biggest number', () => {
  assert.equal(at({ birch: 40, mugwort: 20 }).kind, 'Mugwort and birch'); assert.equal(at({ birch: 40, mugwort: 20 }).indexText, 'High');
  assert.deepEqual(at({ grass: 60, birch: 2 }), { indexText: 'High', value: 60, kind: 'Grass', detail: 'Grass 60 grains/m³' });
  assert.equal(at({ grass: 25, birch: 90, alder: 12 }).kind, 'Birch, grass and alder');
  assert.deepEqual(at({ grass: 3, birch: 0 }), { indexText: 'Low', value: 3, kind: 'Grass', detail: 'Grass 3 grains/m³' });
});

test('the day’s average counts, not one bad hour', () => { const h = day(0); h[13] = 200; assert.equal(at({ grass: h }).indexText, 'Low'); });

test('nothing in the air is Low; nothing known is Unknown, never Low', () => {
  assert.deepEqual(at({ grass: 0, birch: 0 }), { indexText: 'Low', value: 0, kind: '', detail: 'No notable pollen' });
  for (const h of [null, undefined, {}, { grass_pollen: day(null) }, { grass_pollen: 'x' }]) assert.equal(pollenToday(h).indexText, 'Unknown');
  assert.equal(at({ grass: [null, null, 60, 60], birch: day(null) }).indexText, 'High', 'missing hours are left out');
});

