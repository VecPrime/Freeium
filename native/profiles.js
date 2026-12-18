// Tweak profiles: save the set of tweaks that are on, switch between sets in one click.
const os = require('os');
const store = require('./store');
let deps = {};
function init(d) { deps = d || {}; }
const STARTERS = [
  { name: 'Gaming', note: 'A light starting set for games: peak power plan, raw mouse input, foreground boost, no Game Bar.', ids: ['gen:Peak Power Profile', 'gen:Raw Mouse Input', 'gen:Foreground Boost', 'more:General:Game Bar and recording off'] },
  { name: 'Privacy first', note: 'Turns off ads, tips, tailored content and web results in Start. No speed change.', ids: ['more:Privacy:Advertising ID off', 'more:Privacy:Tailored experiences off', 'more:Privacy:Online tips off', 'more:Privacy:Feedback prompts off', 'more:Privacy:Consumer apps blocked', 'more:Privacy:Web results out of Start'] }
];
function opsFor(id) {
  if (id.indexOf('gen:') === 0) { const o = deps.GEN && deps.GEN[id.slice(4)]; return o ? { ops: o, o: { ramKB: Math.round(os.totalmem() / 1024) } } : null; }
  if (id.indexOf('more:') === 0) { const o = deps.more && deps.more.DEFS[id.slice(5)]; return o ? { ops: o, o: {} } : null; }
  if (id === 'def') return deps.DEF ? { ops: deps.DEF, o: {} } : null;
  return null;
}
const known = (ids) => ids.filter((i) => !!opsFor(i));
const label = (id) => id.replace(/^(gen|more):/, '').replace(/^([A-Za-z]+):/, '$1: ');
function saved() { const s = store.get(); if (!Array.isArray(s.profiles)) s.profiles = []; return s.profiles; }
function current() { const on = store.sect('on'); return Object.keys(on).filter((k) => on[k] && opsFor(k)); }
function list() {
  const cur = current().sort().join('|');
  const mk = (p, builtin) => { const ids = known(p.ids); return { name: p.name, note: p.note || '', builtin, ids, labels: ids.map(label), active: ids.length > 0 && ids.slice().sort().join('|') === cur, t: p.t || 0 }; };
  return { ok: true, current: current().length, profiles: STARTERS.map((p) => mk(p, true)).concat(saved().map((p) => mk(p, false))) };
}
const cleanName = (n) => String(n || '').replace(/[\r\n<>]/g, '').trim().slice(0, 40);
function save(name) {
  const n = cleanName(name); if (!n) return { ok: false, error: 'Give the profile a name' };
  if (STARTERS.some((p) => p.name.toLowerCase() === n.toLowerCase())) return { ok: false, error: 'That name is used by a built-in profile' };
  const ids = current(); if (!ids.length) return { ok: false, error: 'No tweaks are on right now, so there is nothing to save' };
  const a = saved(), i = a.findIndex((p) => p.name.toLowerCase() === n.toLowerCase());
  const p = { name: n, ids, t: Date.now() }; if (i >= 0) a[i] = p; else a.push(p);
  if (a.length > 30) a.shift();
  store.save(); return { ok: true, count: ids.length };
}
function remove(name) { const a = saved(), i = a.findIndex((p) => p.name === name); if (i < 0) return { ok: false, error: 'Not found' }; a.splice(i, 1); store.save(); return { ok: true }; }
function find(name) { const b = STARTERS.find((p) => p.name === name); if (b) return b; return saved().find((p) => p.name === name); }
function plan(name) {
  const p = find(name); if (!p) return null;
  const target = known(p.ids), cur = current();
  return { target, on: target.filter((i) => cur.indexOf(i) < 0), off: cur.filter((i) => target.indexOf(i) < 0) };
}
function planView(name) {
  const pl = plan(name); if (!pl) return { ok: false, error: 'Profile not found' };
  return { ok: true, on: pl.on.map((id) => ({ id, label: label(id) })), off: pl.off.map((id) => ({ id, label: label(id) })) };
}
async function apply(name, emit, only) {
  const pl = plan(name); if (!pl) return { ok: false, error: 'Profile not found' };
  const allow = Array.isArray(only) ? new Set(only.map(String)) : null;
  const todo = pl.off.filter((i) => !allow || allow.has(i)).map((i) => [i, false]).concat(pl.on.filter((i) => !allow || allow.has(i)).map((i) => [i, true])), failed = []; let done = 0;
  for (const [id, on] of todo) {
    const x = opsFor(id); let r;
    try { r = await deps.engine.apply(id, x.ops, on, x.o); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
    if (r.ok) done++; else failed.push({ id: label(id), error: r.error || '' });
    if (emit) emit('prof:line', { n: done + failed.length, total: todo.length });
  }
  return { ok: true, on: todo.filter((t) => t[1]).length, off: todo.filter((t) => !t[1]).length, done, failed };
}
// Import: only tweak ids this build knows are kept. Returns { ok, name, count }.
function importData(text) {
  let j; try { j = JSON.parse(text); } catch (e) { return { ok: false, error: 'That file is not a Freeium profile' }; }
  if (!j || j.freeium !== 'profile' || !Array.isArray(j.ids)) return { ok: false, error: 'That file is not a Freeium profile' };
  const ids = known(j.ids.filter((x) => typeof x === 'string').slice(0, 300));
  if (!ids.length) return { ok: false, error: 'None of the tweaks in this profile exist on this PC' };
  let n = cleanName(j.name) || 'Imported profile';
  if (STARTERS.some((p) => p.name.toLowerCase() === n.toLowerCase())) n += ' (imported)';
  const a = saved(), i = a.findIndex((p) => p.name.toLowerCase() === n.toLowerCase());
  const p = { name: n, ids, t: Date.now() }; if (i >= 0) a[i] = p; else a.push(p);
  if (a.length > 30) a.shift();
  store.save(); return { ok: true, name: n, count: ids.length, skipped: j.ids.length - ids.length };
}
function exportData(name) { const p = find(name); if (!p) return null; return JSON.stringify({ freeium: 'profile', version: 1, name: p.name, ids: known(p.ids) }, null, 1); }
module.exports = { init, list, save, remove, plan, planView, apply, label, importData, exportData };
