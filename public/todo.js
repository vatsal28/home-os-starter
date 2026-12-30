/* To do: the card on Today and the window with the whole list. Reads /api/top3 and writes
   /api/chores. A tap on the circle ticks something off (a repeating one moves to its next
   date), always with Undo. The rows are drawn by tiles.js and rooms.js. */
(() => {
  'use strict';
  const R = window.TodoRules;
  const HH = window.Household;
  const REFRESH_MS = 5 * 60 * 1000;
  let data = null, chores = null, loading = false, failed = false, dialog = null;
  const busy = new Set();

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = () => document.getElementById('top3-people');
  const toast = (msg, opts) => (typeof window.showToast === 'function' ? window.showToast(msg, opts) : undefined);

  // A refresh that overlaps a save can answer with the list from before it. Every
  // save is counted here, and such an answer is dropped and asked for again (load).
  let writing = 0, stamp = 0, again = false;
  async function api(path, body) {
    if (!body) return request(path);
    writing++; stamp++;
    try { return await request(path, body); } finally { writing--; stamp++; if (!writing && again) { again = false; load(); } }
  }
  async function request(path, body) {
    const init = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' };
    // An answer that never comes is no answer: don't wait for it forever.
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 15000);
    let res, json = null;
    try {
      res = await fetch(path, { ...init, signal: ctrl.signal });
      try { json = await res.json(); } catch (e) { if (ctrl.signal.aborted) throw e; /* else not JSON */ }
    } finally { clearTimeout(timer); }
    if (!res.ok) { const e = new Error(json?.error || `Request failed (${res.status})`); e.status = res.status; throw e; }
    return json;
  }

  async function load() {
    if (loading) return;
    loading = true;
    const mark = stamp;
    try {
      const next = await api('/api/top3');
      // The full list. Without it the server's three each still show.
      const list = (await api('/api/chores').catch(() => null))?.chores || null;
      failed = false;
      if (writing || mark !== stamp) again = true; // someone tapped meanwhile
      else { data = next; chores = list; }
    }
    catch { failed = true; }
    finally { loading = false; render(); }
    if (again && !writing) { again = false; load(); }
  }

  function render() {
    const el = host();
    if (!el) return;
    if (!data) {
      el.innerHTML = failed
        ? '<div class="top3-error-block"><p class="meta-copy">Couldn’t load the to-dos.</p><button type="button" class="soft-button" data-top3-retry><i class="fa-solid fa-rotate-right" aria-hidden="true"></i> <span>Try again</span></button></div>'
        : '<p class="meta-copy top3-loading">Loading…</p>';
      return;
    }
    if (window.Tiles.hold(render)) return;
    const key = focusKey(el), people = lists();
    manageLabel();
    el.innerHTML = window.Tiles.list(people, p => window.HomeBoard?.phoneHabits?.(p) || [], id => busy.has(String(id)), people !== data.people);
    if (key) el.querySelector(key)?.focus({ preventScroll: true });
  }
  // The server ranks three for each person. The page ranks all of them with the same rules,
  // and falls back to the server's three when the two don't agree (an old or missing list).
  function lists() {
    if (!Array.isArray(chores)) return data.people;
    let ranked;
    try { ranked = R.buildTop3({ chores: chores.map(c => R.normalizeChore(c)), today: data.date, limit: chores.length || 1 }).people; } catch { return data.people; }
    const people = Object.keys(data.people);
    const same = people.every(p => ranked[p] && ranked[p].open === data.people[p].open && data.people[p].items.every((x, i) => ranked[p].top[i] && String(ranked[p].top[i].id) === String(x.id) && ranked[p].top[i].rev === x.rev));
    if (!same) return data.people;
    return Object.fromEntries(people.map(p => [p, { open: ranked[p].open, items: ranked[p].top.map(x => ({ ...x, dueLabel: R.dueLabel(x.due, data.date) })) }]));
  }
  // The card's one button says how many are open.
  function manageLabel() {
    const b = document.getElementById('top3-manage'), label = b?.querySelector('span');
    if (!label) return;
    const open = Object.values(data.people).reduce((n, p) => n + p.open, 0), text = open ? String(open) : 'All';
    if (label.textContent !== text) label.textContent = text;
    b.setAttribute('aria-label', open ? `See all ${open} to-dos` : 'All to-dos');
  }
  // A redraw keeps the keyboard on the same control.
  function focusKey(el) {
    const a = document.activeElement;
    if (!a || a === el || !el.contains(a) || !a.classList.length) return '';
    const q = v => `"${String(v).replace(/["\\]/g, '\\$&')}"`;
    const row = a.closest('[data-pt-chore]');
    return `${row ? `[data-pt-chore=${q(row.dataset.ptChore)}] ` : ''}${a.tagName.toLowerCase()}.${a.classList[0]}${['person', 'key'].map(k => a.dataset[k] ? `[data-${k}=${q(a.dataset[k])}]` : '').join('')}`;
  }

  // ---------- tick off, with Undo ----------
  async function tick(id, rev, person, button) {
    const key = String(id);
    if (busy.has(key)) return;
    busy.add(key);
    button?.setAttribute('disabled', '');
    const gone = window.Tiles?.leaving(button), order = ++asked;
    try {
      const r = await api('/api/chores', { op: 'complete', id, expectRev: rev, person });
      await gone;
      const before = r.previous;
      apply(r, order);
      busy.delete(key);
      render(); renderDialog();
      const msg = R.isRepeating(r.chore) ? `Done. Next: ${R.dueLabel(r.chore.due, data.date)}` : 'Done';
      toast(msg, { duration: 6000, undo: () => restore(before, r.chore.rev) });
    } catch (e) {
      busy.delete(key);
      toast(e.message || 'Couldn’t save. Try again.');
      await load();
      renderDialog();
    }
  }
  // One tap or a swipe from Today: this one tomorrow, or over to the other person.
  // Several can be under way at once. Answers may come back out of order, so an older one
  // never replaces a newer list.
  let asked = 0, applied = 0;
  function apply(r, order) { if (order > applied) { applied = order; data = r.top3; chores = r.chores; } }
  // `said(name)` for one, `many(n)` for several made while the message still shows. Undo
  // covers everything the message names.
  let batch = [];
  function change(body, name, said, many, row) {
    const key = String(body.id);
    if (busy.has(key)) return Promise.resolve();
    busy.add(key);
    const face = row?.querySelector('.pt-face'), moves = body.op === 'move';
    if (moves && row) { row.classList.add('is-moving'); if (face) face.style.transform = 'translateX(-104%)'; }
    const gone = moves ? window.Tiles?.leaving(row) : null, order = ++asked;
    const work = (async () => {
      try {
        const r = await api('/api/chores', body);
        await gone;
        apply(r, order);
        busy.delete(key);
        const one = { previous: r.previous, rev: r.chore.rev, op: body.op };
        batch = window.showToast?.batch === batch && batch.length && batch[0].op === body.op ? [...batch, one] : [one];
        const mine = batch;
        toast(mine.length === 1 ? said(name) : many(mine.length), { duration: 6000, undo: () => restoreAll(mine) });
        if (window.showToast) window.showToast.batch = mine;
      } catch (e) {
        await gone;
        busy.delete(key);
        toast(e.status ? `${name}: ${e.message}` : `Not confirmed: ${name}. Check your connection.`, { duration: 5000 });
        await load();
      }
      render(); renderDialog();
    })();
    return window.Tiles ? window.Tiles.busyWith(work) : work;
  }
  async function restoreAll(list) {
    let failed = '';
    for (const x of [...list].reverse()) {
      const order = ++asked;
      try { apply(await api('/api/chores', { op: 'restore', id: x.previous.id, expectRev: x.rev, chore: x.previous }), order); } catch (e) { failed = `${x.previous.name}: ${e.status ? e.message : 'Undo not confirmed'}`; }
    }
    if (failed) await load();
    render(); renderDialog();
    toast(failed || 'Undone', failed ? { duration: 6000 } : {});
  }
  // Tomorrow at home, not a day after this list was loaded.
  const move = (id, rev, title, row) => change({ op: 'move', id, expectRev: rev, due: R.addDays(R.homeDateKey(), 1) }, title, n => `${n} moved to tomorrow`, n => `${n} moved to tomorrow`, row);
  const assign = (id, rev, owner, name, title) => change({ op: 'assign', id, expectRev: rev, owner }, title, n => `${n} given to ${name}`, n => `${n} handed over`);
  async function openEdit(id) {
    openChores();
    await loadChores();
    const c = chores?.find(x => String(x.id) === String(id));
    if (c) showForm(c);
  }
  async function restore(previous, currentRev) {
    try {
      const r = await api('/api/chores', { op: 'restore', id: previous.id, expectRev: currentRev, chore: previous });
      data = r.top3; chores = r.chores;
      render(); renderDialog();
      toast('Undone');
    } catch (e) {
      toast(e.message || 'Undo failed. Refreshed.');
      await load(); await loadChores();
    }
  }
  // The circle of something finished puts it back. Undo finishes it again.
  async function rowReopen(c, button) {
    try {
      const r = await api('/api/chores', { op: 'reopen', id: c.id, expectRev: c.rev });
      data = r.top3; chores = r.chores;
      render(); renderDialog();
      const reopened = r.chore;
      toast('Back on the list', { duration: 6000, undo: () => tick(reopened.id, reopened.rev, reopened.owner) });
    } catch (e) {
      button.disabled = false;
      toast(e.message || 'Couldn’t reopen. Try again.');
      await load(); await loadChores();
    }
  }

  // ---------- the window with the whole list ----------
  async function loadChores() {
    const mark = stamp;
    try { const next = (await api('/api/chores')).chores; if (!chores || (!writing && mark === stamp)) chores = next; } catch { chores = null; }
    renderDialog();
  }
  function openChores() {
    if (dialog) return;
    const back = document.activeElement;
    dialog = document.createElement('dialog');
    dialog.className = 'routine-dialog top3-dialog';
    dialog.setAttribute('aria-labelledby', 'top3-dialog-title');
    dialog.dataset.view = 'list';
    document.body.append(dialog);
    dialog.addEventListener('close', () => { dialog.remove(); dialog = null; if (back?.isConnected) back.focus?.(); });
    dialog.addEventListener('click', onDialogClick);
    dialog.addEventListener('submit', onSubmit);
    dialog.addEventListener('input', onFormInput);
    dialog.addEventListener('change', onFormInput);
    renderDialog();
    dialog.showModal();
    loadChores();
  }
  const head = (eyebrow, title, closeLabel, action = 'close') => `<div class="top3-dialog-head"><div class="min-w-0"><p class="today-eyebrow">${esc(eyebrow)}</p><h2 id="top3-dialog-title">${esc(title)}</h2></div>
    <button type="button" class="icon-button" data-top3-${action} aria-label="${esc(closeLabel)}"><i class="fa-solid ${action === 'close' ? 'fa-xmark' : 'fa-arrow-left'}" aria-hidden="true"></i></button></div>`;
  // The message with Undo sits inside this window while it is open (app.js showToast),
  // so a redraw must not throw it away.
  function paintDialog(html) {
    const message = dialog.querySelector(':scope > .home-toast');
    dialog.innerHTML = html;
    if (message) dialog.append(message);
  }
  function renderDialog() {
    if (!dialog || dialog.dataset.view !== 'list') return;
    const today = data?.date || R.homeDateKey();
    const body = chores ? window.Rooms.chores(chores, R, today, id => busy.has(String(id))) : '<p class="meta-copy">Loading…</p>';
    const at = dialog.querySelector('.pc-body')?.scrollTop || 0, a = document.activeElement, attr = dialog.contains(a) && ['data-top3-edit', 'data-top3-tick', 'data-top3-untick', 'data-top3-add'].find(k => a.hasAttribute(k)), key = attr && `[${attr}="${CSS.escape(a.getAttribute(attr))}"]`;
    paintDialog(`<div class="pc-head"><h2 id="top3-dialog-title">To do</h2><button type="button" class="icon-button" data-top3-add aria-label="Add a to-do"><i class="fa-solid fa-plus" aria-hidden="true"></i></button><button type="button" class="icon-button" data-top3-close aria-label="Close to-dos"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><div class="pc-body">${body}</div>`);
    dialog.querySelector('.pc-body').scrollTop = at;
    if (key) (dialog.querySelector(key) || dialog.querySelector('[data-top3-close]')).focus({ preventScroll: true });
  }
  function weekdayName(due) { return R.isDateKey(due) ? R.WEEKDAYS[R.weekdayOf(due)] : ''; }
  // `prefill`: {name, owner} handed over from the Add menu.
  function showForm(chore, prefill) {
    if (!dialog) return;
    const today = data?.date || R.homeDateKey();
    const p = prefill || {};
    const c = chore || { name: String(p.name || ''), owner: R.normalizeOwner(p.owner) || HH.owners.at(-1), due: today, repeat: { kind: 'none' } };
    dialog.dataset.view = 'form';
    dialog.dataset.editing = chore ? String(chore.id) : '';
    const kind = c.repeat.kind;
    const owner = p => `<label class="top3-chip"><input type="radio" name="owner" value="${p}"${c.owner === p ? ' checked' : ''}><span>${esc(HH.name(p))}</span></label>`;
    const done = chore && chore.repeat.kind === 'none' && chore.completed;
    paintDialog(`<form class="top3-form" novalidate>
      ${head('To do', chore ? 'Edit to-do' : 'Add a to-do', 'Back to the list', 'back')}
      <label>Name<input name="name" type="text" maxlength="120" required autocomplete="off" value="${esc(c.name)}"></label>
      ${HH.two ? `<fieldset class="top3-owner"><legend>Who</legend><div class="top3-chips">${HH.owners.map(owner).join('')}</div></fieldset>` : ''}
      <label>${done ? 'Was due' : 'Due'}<input name="due" type="date" required value="${esc(c.due || today)}"></label>
      <label>Repeat<select name="repeat">
        <option value="none"${kind === 'none' ? ' selected' : ''}>Doesn’t repeat</option>
        <option value="daily"${kind === 'daily' ? ' selected' : ''}>Every day</option>
        <option value="weekly"${kind === 'weekly' ? ' selected' : ''}>Every week</option>
        <option value="every"${kind === 'every' ? ' selected' : ''}>Every few days</option></select></label>
      <label class="top3-every"${kind === 'every' ? '' : ' hidden'}>Every how many days<input name="days" type="number" inputmode="numeric" min="2" max="365" value="${kind === 'every' ? c.repeat.days : 3}"></label>
      <p class="top3-hint meta-copy" data-top3-hint></p>
      <p class="top3-error" role="alert" data-top3-error></p>
      <div class="top3-form-actions"><button type="button" class="soft-button" data-top3-back>Cancel</button><button type="submit" class="primary-button"><i class="fa-solid fa-check" aria-hidden="true"></i> <span>Save</span></button></div>
      ${done ? '<button type="button" class="soft-button top3-wide" data-top3-reopen>Not done yet</button>' : ''}
      ${chore ? '<button type="button" class="top3-delete" data-top3-delete><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Delete</button>' : ''}
    </form>`);
    onFormInput();
    dialog.querySelector('input[name=name]')?.focus();
  }
  function formValue() {
    const f = dialog.querySelector('.top3-form');
    const kind = f.repeat.value, due = f.due.value;
    const repeat = kind === 'weekly' ? { kind, weekday: R.isDateKey(due) ? R.weekdayOf(due) : -1 } : kind === 'every' ? { kind, days: Number(f.days.value) } : { kind };
    return { name: f.name.value, owner: HH.two ? f.owner.value : 'a', due, repeat };
  }
  function onFormInput() {
    const f = dialog?.querySelector('.top3-form');
    if (!f) return;
    const v = formValue();
    f.querySelector('.top3-every').hidden = v.repeat.kind !== 'every';
    const hint = f.querySelector('[data-top3-hint]');
    hint.textContent = v.repeat.kind === 'weekly' && R.isDateKey(v.due) ? `Every ${weekdayName(v.due)}, from the due date.`
      : v.repeat.kind === 'none' ? 'Ticking it off finishes it.' : 'Ticking it off moves it to the next date.';
  }
  async function onSubmit(e) {
    e.preventDefault();
    const f = dialog.querySelector('.top3-form');
    const err = f.querySelector('[data-top3-error]');
    const v = formValue();
    const check = R.validateChoreInput(v);
    if (!check.ok) { err.textContent = check.error; return; }
    const editing = dialog.dataset.editing;
    const current = editing ? chores?.find(c => String(c.id) === editing) : null;
    const submit = f.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      const r = await api('/api/chores', editing ? { op: 'edit', id: current.id, expectRev: current.rev, chore: v } : { op: 'add', chore: v });
      data = r.top3; chores = r.chores; render();
      dialog.dataset.view = 'list'; renderDialog();
      toast(editing ? 'Saved' : 'Added');
    } catch (e2) {
      err.textContent = e2.message || 'Couldn’t save. Try again.';
      submit.disabled = false;
      if (e2.status === 409 || e2.status === 404) { await load(); await loadChores(); }
    }
  }
  async function onDialogClick(e) {
    const t = e.target.closest('button');
    if (!t || !dialog) return;
    if (t.hasAttribute('data-top3-close')) return dialog.close();
    if (t.hasAttribute('data-top3-back')) { dialog.dataset.view = 'list'; return renderDialog(); }
    if (t.hasAttribute('data-top3-add')) return showForm(null);
    if (t.dataset.top3Edit !== undefined) return showForm(chores?.find(c => String(c.id) === t.dataset.top3Edit));
    if (t.hasAttribute('data-top3-untick')) {
      const c = chores?.find(x => String(x.id) === t.dataset.top3Untick);
      if (!c) return;
      t.disabled = true;
      return rowReopen(c, t);
    }
    const current = chores?.find(c => String(c.id) === dialog.dataset.editing);
    if (!current) return;
    if (t.hasAttribute('data-top3-delete') || t.hasAttribute('data-top3-reopen')) {
      t.disabled = true;
      const del = t.hasAttribute('data-top3-delete');
      try {
        const r = await api('/api/chores', { op: del ? 'delete' : 'reopen', id: current.id, expectRev: current.rev });
        data = r.top3; chores = r.chores; render();
        dialog.dataset.view = 'list'; renderDialog();
        if (del) toast(`Deleted ${current.name}`, { duration: 6000, undo: () => restore(current, null) });
        else toast('Back on the list');
      } catch (e2) {
        t.disabled = false;
        const err = dialog.querySelector('[data-top3-error]'); if (err) err.textContent = e2.message;
        if (e2.status === 409 || e2.status === 404) { await load(); await loadChores(); }
      }
    }
  }

  document.addEventListener('click', e => {
    const tickBtn = e.target.closest('[data-top3-tick]');
    if (tickBtn) return void tick(tickBtn.dataset.top3Tick, Number(tickBtn.dataset.rev), tickBtn.dataset.person, tickBtn);
    if (e.target.closest('[data-top3-retry]')) return void load();
    if (e.target.closest('#top3-manage') || e.target.closest('.pt-more')) return void openChores();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
  window.addEventListener('focus', load);
  setInterval(load, REFRESH_MS);
  // The Add menu (addMenu.js) adds through here, so the card and an open list change
  // together, and hands over to the full form.
  async function add(chore) {
    const r = await api('/api/chores', { op: 'add', chore });
    data = r.top3; chores = r.chores;
    render(); renderDialog();
    return r;
  }
  function openAddForm(prefill) {
    openChores();
    if (dialog) showForm(null, prefill);
  }
  window.HomeTop3 = { load, render, openChores, add, openAddForm, move, assign, openEdit, get data() { return data; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
})();
