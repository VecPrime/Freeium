// Activity log, "reset everything", diagnostics and the releases list.
const os = require('os'), https = require('https');
const store = require('./store');
let deps = {};
function init(d) { deps = d || {}; }
function arr(k) { const s = store.get(); if (!Array.isArray(s[k])) s[k] = []; return s[k]; }
function scrub(s) {
  let t = String(s == null ? '' : s);
  try { const h = os.homedir(); if (h) t = t.split(h).join('~'); const u = os.userInfo().username; if (u && u.length > 2) t = t.split(u).join('user'); } catch (e) {}
  return t;
}
function add(a, d, ok) { const l = arr('log'); l.push({ t: Date.now(), a, d: scrub(d).slice(0, 140), ok: ok !== false }); while (l.length > 300) l.shift(); store.save(); }
function err(w, m) { const l = arr('errs'); l.push({ t: Date.now(), w: String(w).slice(0, 60), m: scrub(m).slice(0, 300) }); while (l.length > 40) l.shift(); store.save(); }
function list() { return { ok: true, log: arr('log').slice().reverse().slice(0, 150), count: arr('log').length }; }

// What gets written to the log after a successful call. Returns the line, or '' to skip.
const LOGGED = {
  'gen.set': (a) => (a[1] ? 'Turned on ' : 'Turned off ') + a[0],
  'more.set': (a) => (a[1] ? 'Turned on ' : 'Turned off ') + String(a[0]).split(':').slice(1).join(':'),
  'fix.run': (a) => 'Ran fix: ' + a[0],
  'game.cfgApply': (a) => 'Applied game settings: ' + a[0],
  'game.cfgReset': (a) => 'Restored original game settings: ' + a[0],
  'nvpi.apply': () => 'Applied the NVIDIA driver profile',
  'nvpi.revert': () => 'Removed the NVIDIA driver profile',
  'res.auto': (a) => 'auto:' + a[0],
  'boost.start': () => 'Started Freeium Boost',
  'boost.stop': () => 'Stopped Freeium Boost',
  'def.set': (a) => (a[0] ? 'Turned off' : 'Turned on') + ' Defender real-time protection',
  'svc.set': (a) => (a[2] ? 'Disabled' : 'Restored') + ' service group ' + a[0],
  'opt.set': (a) => (a[1] ? 'Turned on ' : 'Turned off ') + a[0],
  'sys.cleanup': () => 'Cleaned up temporary files',
  'rp.create': (a) => 'Created restore point: ' + a[0],
  'deb.remove': (a) => 'Removed ' + (Array.isArray(a[0]) ? a[0].length : 1) + ' bloat item(s)',
  'drv.install': () => 'Installed an NVIDIA driver',
  'reset.all': () => ''
};
function record(name, args, res) {
  try {
    if (res && res.cancelled) return;
    if (res && res.ok === false) { err(name, res.error || 'failed'); return; }
    const f = LOGGED[name]; if (!f) return;
    const line = f(args || []); if (line) add(name, line, true);
  } catch (e) {}
}

// Turns off every tweak Freeium switched on and puts game config files back.
async function resetAll(emit) {
  const on = store.sect('on'), ids = Object.keys(on).filter((k) => on[k]), done = [], failed = [];
  for (const id of ids) {
    let ops = null, o = {};
    if (id.indexOf('gen:') === 0) { ops = deps.GEN && deps.GEN[id.slice(4)]; o = { ramKB: Math.round(os.totalmem() / 1024) }; }
    else if (id.indexOf('more:') === 0) ops = deps.more && deps.more.DEFS[id.slice(5)];
    else if (id === 'def') ops = deps.DEF;
    if (!ops) continue;
    let r; try { r = await deps.engine.apply(id, ops, false, o); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
    (r.ok ? done : failed).push({ id, error: r.error || '' });
    if (emit) emit('reset:line', { n: done.length + failed.length, total: ids.length });
  }
  const games = [];
  for (const n of Object.keys(deps.gamecfg.TABLE)) {
    try { const r = await deps.gamecfg.reset(n); if (r.ok && r.restored) games.push(n); else if (r.ok === false) failed.push({ id: 'game:' + n, error: r.error || '' }); } catch (e) {}
  }
  add('reset.all', 'Reset all changes: ' + done.length + ' tweak(s), ' + games.length + ' game file(s)', failed.length === 0);
  return { ok: true, reverted: done.length, games, failed };
}
function summary() {
  const on = store.sect('on');
  return { ok: true, tweaks: Object.keys(on).filter((k) => on[k]).length, games: Object.keys(deps.gamecfg.TABLE).filter((n) => { try { return deps.gamecfg.hasBackup(n); } catch (e) { return false; } }).length };
}

function diag(appVer, uiVer) {
  const e = arr('errs').slice(-12).map((x) => '- ' + new Date(x.t).toISOString().slice(0, 16) + ' ' + x.w + ': ' + x.m).join('\n') || '- none recorded';
  const l = arr('log').slice(-10).map((x) => '- ' + new Date(x.t).toISOString().slice(0, 16) + ' ' + x.d + (x.ok ? '' : ' (failed)')).join('\n') || '- none';
  return 'Freeium ' + appVer + (uiVer ? ' (interface ' + uiVer + ')' : '') + '\nWindows ' + os.release() + ' ' + os.arch() + '\nRAM ' + Math.round(os.totalmem() / 1073741824) + ' GB\n\nRecent errors:\n' + e + '\n\nRecent activity:\n' + l + '\n';
}

let rel = null, relAt = 0;
function releases() {
  return new Promise((resolve) => {
    if (rel && Date.now() - relAt < 600000) return resolve({ ok: true, list: rel });
    const rq = https.get({ host: 'api.github.com', path: '/repos/VecPrime/Freeium/releases?per_page=12', headers: { 'User-Agent': 'Freeium', Accept: 'application/vnd.github+json' }, timeout: 10000 }, (r) => {
      let b = ''; r.on('data', (d) => { b += d; if (b.length > 2e6) rq.destroy(); });
      r.on('end', () => {
        try {
          const j = JSON.parse(b); if (!Array.isArray(j)) return resolve({ ok: false, error: 'GitHub did not return a list' });
          rel = j.filter((x) => !x.draft).map((x) => ({ tag: x.tag_name, name: x.name || x.tag_name, date: x.published_at, notes: String(x.body || '').slice(0, 700), url: x.html_url }));
          relAt = Date.now(); resolve({ ok: true, list: rel });
        } catch (e) { resolve({ ok: false, error: 'Could not read the releases list' }); }
      });
    });
    rq.on('error', (e) => resolve({ ok: false, error: 'Could not reach GitHub: ' + e.message }));
    rq.on('timeout', () => { rq.destroy(); resolve({ ok: false, error: 'GitHub did not answer in time' }); });
  });
}
module.exports = { init, add, err, record, list, resetAll, summary, diag, releases };
