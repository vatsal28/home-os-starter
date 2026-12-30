'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { expandCalendar } = require('./expand');
try { parentPort.postMessage({ ok: true, ...expandCalendar(workerData.text, workerData.options) }); } catch (e) { parentPort.postMessage({ ok: false, code: e.code === 'too-many' ? e.code : 'unreadable', message: e.code === 'too-many' ? e.message : 'The calendar could not be read.' }); }
