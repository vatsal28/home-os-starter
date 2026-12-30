'use strict';
/* One notification when a supplement isn't ticked by its time. Which phones want it, for
   whom, and this home's push key live in push.json in the data folder. The message never
   says which supplement: lock screens aren't private.
   Push services want to know who is sending. That is the contact address in Settings.
   Without one, nothing is sent and the page says so. */
const fs = require('node:fs');
const Push = require('./webPush');
const Household = require('../public/household');
const { readJson, writeJson } = require('./files');
const MAX_DEVICES = 20;
const WINDOW_MIN = 60; // later than this after its time (the server was off, say) it stays quiet
const fail = (statusCode, message) => { const e = new Error(message); e.statusCode = statusCode; throw e; };
const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

class Reminders {
  // `contact()` gives mailto:someone@example.org, an https address, or ''.
  constructor({ store, clock, file, contact, send = Push.send }) {
    this.store = store; this.clock = clock; this.push = send; this.file = file; this.contact = contact;
    this.data = fs.existsSync(file) ? readJson(file) : { vapid: Push.newKeys(), devices: [] };
    if (!this.data.vapid?.privateKey || !Array.isArray(this.data.devices)) throw new Error('Reminder file is not readable');
    this.busy = false;
    // Kept from the first start: a page that is already open has been given this key.
    if (!fs.existsSync(this.file)) this.save();
  }
  save() { writeJson(this.file, this.data); }
  view() { return { publicKey: this.data.vapid.publicKey, contact: !!this.contact(), times: Object.fromEntries(Household.people.map(p => [p, this.store.remindAt(p)])) }; }
  setTime(body) { this.store.setRemindAt(body?.person, body?.time); return this.view(); }
  find(endpoint) { return this.data.devices.find(d => d.endpoint === endpoint); }
  message(person) { return { title: `${Household.name(person)}’s supplement`, body: 'Not ticked off yet today.', tag: `supplement-${person}` }; }

  // { endpoint } asks; { subscription, person, on } changes. Turning it on sends one straight
  // away, so you know that phone really gets them.
  async device(body) {
    if (!body || typeof body !== 'object') fail(400, 'Invalid request');
    if (!body.subscription) return { people: this.find(body.endpoint)?.people || [] };
    const { endpoint, keys } = body.subscription, { person, on } = body;
    if (!Household.has(person) || typeof on !== 'boolean') fail(400, 'Invalid request');
    if (!Push.allowed(endpoint)) fail(400, 'This browser’s notifications are not supported');
    let d = this.find(endpoint);
    if (!on) {
      if (d) { d.people = d.people.filter(p => p !== person); if (!d.people.length) this.data.devices = this.data.devices.filter(x => x !== d); this.save(); }
      return { people: d?.people || [] };
    }
    if (!this.contact()) fail(409, 'Add a contact address in Settings first. Notifications can’t be sent without one.');
    try { Push.encrypt('', keys); } catch { fail(400, 'This browser’s notifications are not supported'); }
    if (!d) { if (this.data.devices.length >= MAX_DEVICES) fail(409, 'Too many devices have reminders on. Turn one off first.'); d = { endpoint, people: [], sent: {} }; this.data.devices.push(d); }
    d.keys = { p256dh: String(keys.p256dh), auth: String(keys.auth) };
    if (!d.people.includes(person)) d.people.push(person);
    this.save();
    if (body.quiet) return { people: d.people };
    const name = Household.name(person);
    const test = await this.push(d, { title: 'Reminders are on', body: `This is how you’ll hear if ${name}’s supplement isn’t ticked by ${this.store.remindAt(person)}.`, tag: `supplement-${person}` }, { vapid: this.data.vapid, subject: this.contact(), ttl: 300 });
    return { people: d.people, test };
  }
  async tick() {
    if (this.busy || !this.data.devices.length || !this.contact()) return; this.busy = true;
    try {
      const { day, time } = this.clock();
      for (const person of Household.people) {
        const at = this.store.remindAt(person), past = minutes(time) - minutes(at);
        if (past < 0 || past >= WINDOW_MIN) continue;
        const key = `${day} ${at}`;
        for (const d of [...this.data.devices]) {
          if (!d.people.includes(person) || d.sent?.[person] === key || !this.store.supplementWaiting(person, day)) continue; // asked again for each phone: it may just have been ticked
          const r = await this.push(d, this.message(person), { vapid: this.data.vapid, subject: this.contact(), ttl: 3 * 3600, topic: `supplement-${person}` });
          if (r === 'failed') continue; // the next minute tries again, for an hour at most
          if (r === 'gone') this.data.devices = this.data.devices.filter(x => x !== d); else d.sent = { ...d.sent, [person]: key };
          this.save();
        }
      }
    } finally { this.busy = false; }
  }
  start(ms = 30000) { const t = setInterval(() => this.tick().catch(e => console.error('Reminder check failed:', e.message)), ms); t.unref(); return t; }
}
module.exports = { Reminders };
