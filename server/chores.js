'use strict';
/* To-dos.
   GET  /api/top3               each person's list, the most urgent three first
   GET  /api/chores             every to-do, open and done
   POST /api/chores {op, ...}   add | edit | delete | complete | reopen | restore | move | assign
   Each to-do has a `rev`. A change must name the rev it saw, so a phone with an old copy
   gets a 409 and a fresh list, and never overwrites what someone else did. */
const { randomUUID } = require('node:crypto');
const Top3 = require('../public/todoRules');
const Household = require('../public/household');
const { writeJson, readJson } = require('./files');

function createChoresApi({ stateFile, now = () => new Date() }) {
    const fail = (status, message, extra) => Object.assign(new Error(message), { statusCode: status, extra });
    const today = () => Top3.homeDateKey(now());
    const nowIso = () => now().toISOString();

    function readState() { return readJson(stateFile); } // a damaged file fails here, and nothing is written
    function readChores() {
        const state = readState();
        const ts = nowIso();
        return (Array.isArray(state.chores) ? state.chores : []).map(c => Top3.normalizeChore(c, ts));
    }
    function writeChores(chores) {
        const state = readState();
        state.chores = chores;
        writeJson(stateFile, state);
    }

    async function computeTop3() {
        const date = today();
        const chores = readChores();
        const ranked = Top3.buildTop3({ chores, today: date });
        const view = item => ({
            key: item.key, source: item.source, id: item.id, rev: item.rev, title: item.title,
            owner: item.owner, due: item.due, status: item.status,
            dueLabel: Top3.dueLabel(item.due, date), repeatLabel: Top3.repeatLabel(item.repeat),
            fromEither: !!item.fromEither,
        });
        const people = {};
        for (const p of Household.people) people[p] = { items: ranked.people[p].top.map(view), open: ranked.people[p].open };
        return { date, generatedAt: nowIso(), people };
    }
    // Read, change and write without a pause in between, so two requests can't mix.
    function mutate(body) {
        const op = body && body.op;
        const chores = readChores();
        const date = today(), ts = nowIso();
        const idx = body && body.id !== undefined ? chores.findIndex(c => String(c.id) === String(body.id)) : -1;
        const current = idx >= 0 ? chores[idx] : null;
        const checkRev = () => {
            if (!current) throw fail(404, 'That to-do no longer exists. Refreshed.');
            if (body.expectRev !== current.rev) throw fail(409, 'That to-do changed on another device. Refreshed.', { chore: current });
        };
        let result;
        if (op === 'add') {
            const v = Top3.validateChoreInput(body.chore || {});
            if (!v.ok) throw fail(400, v.error);
            result = Top3.normalizeChore({ id: `chore-${randomUUID()}`, ...v.value, createdAt: ts, updatedAt: ts, waitingSince: ts, rev: 1 }, ts);
            chores.push(result);
        } else if (op === 'edit') {
            checkRev();
            const v = Top3.validateChoreInput(body.chore || {});
            if (!v.ok) throw fail(400, v.error);
            // A new name or person leaves a moved chore's real schedule alone.
            const sameDates = v.value.due === current.due && JSON.stringify(v.value.repeat) === JSON.stringify(current.repeat);
            const reopened = current.repeat.kind === 'none' && current.completed && v.value.repeat.kind !== 'none';
            result = Top3.normalizeChore({ ...current, ...v.value, movedFrom: sameDates ? current.movedFrom : undefined, completed: reopened ? false : current.completed, updatedAt: ts, rev: current.rev + 1 }, ts);
            chores[idx] = result;
        } else if (op === 'delete') {
            checkRev();
            chores.splice(idx, 1);
            result = null;
        } else if (op === 'complete') {
            checkRev();
            if (current.repeat.kind === 'none' && current.completed) throw fail(409, 'Already done.', { chore: current });
            result = Top3.completeChore(current, { today: date, nowIso: ts, by: body.person });
            chores[idx] = result;
        } else if (op === 'reopen') {
            checkRev();
            if (!(current.repeat.kind === 'none' && current.completed)) throw fail(409, 'Not done yet.', { chore: current });
            result = Top3.normalizeChore({ ...current, completed: false, completedAt: '', completedBy: '', waitingSince: ts, updatedAt: ts, rev: current.rev + 1 }, ts);
            chores[idx] = result;
        } else if (op === 'move' || op === 'assign') {
            // One tap from Today: another day for this one, or another person.
            checkRev();
            if (current.repeat.kind === 'none' && current.completed) throw fail(409, 'Already done.', { chore: current });
            if (op === 'move') {
                if (!Top3.isDateKey(body.due) || body.due < date) throw fail(400, 'Pick today or a later day');
                result = Top3.normalizeChore(Top3.moveChore(current, body.due, { today: date, nowIso: ts }), ts);
            } else {
                const owner = Top3.normalizeOwner(body.owner);
                if (!owner) throw fail(400, 'Say who it is for: a, b or either');
                result = Top3.normalizeChore({ ...current, owner, updatedAt: ts, rev: current.rev + 1 }, ts);
            }
            chores[idx] = result;
        } else if (op === 'restore') {
            // Undo: put back the exact previous record (complete, edit or delete).
            const prev = body.chore;
            if (!prev || typeof prev !== 'object' || String(prev.id) !== String(body.id)) throw fail(400, 'Nothing to undo');
            if (current ? body.expectRev !== current.rev : body.expectRev !== null) throw fail(409, 'That to-do changed on another device, so Undo was skipped. Refreshed.', { chore: current });
            result = Top3.normalizeChore({ ...prev, rev: (current ? current.rev : (Number(prev.rev) || 1)) + 1 }, ts);
            if (current) chores[idx] = result; else chores.push(result);
        } else {
            throw fail(400, 'Unknown change');
        }
        writeChores(chores);
        return { result, previous: current };
    }

    const list = () => ({ date: today(), chores: readChores() });
    async function change(body) {
        const { result, previous } = mutate(body);
        // `previous` is the to-do as it was, so the page can offer Undo (op: restore).
        return { ok: true, chore: result, previous, chores: readChores(), top3: await computeTop3() };
    }
    return { computeTop3, list, change, readChores, today };
}

module.exports = { createChoresApi };
