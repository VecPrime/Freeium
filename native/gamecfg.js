// Writes a game's own settings file. Safe by design:
//  - only files in the table below, only keys that ALREADY exist in the file are changed (nothing is invented)
//  - the first time, the untouched file is copied to a backup so Reset can put it back
//  - refuses while the game is running (games rewrite their config on exit)
const fs = require('fs'), path = require('path'), os = require('os');
const { execFile } = require('child_process');

let backups = null;
function init(userData) { backups = path.join(userData, 'game-backups'); }
const env = (n, d) => process.env[n] || d || '';
const docs = () => { const c = [path.join(env('USERPROFILE', os.homedir()), 'Documents'), path.join(env('OneDrive'), 'Documents')]; return c.find((p) => p && fs.existsSync(p)) || c[0]; };

// Newest file matching dir/*/rest (used where a folder name holds an account id)
function newest(base, rest) {
  try {
    const c = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(base, e.name, ...rest)).filter((p) => fs.existsSync(p));
    c.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs); return c[0] || path.join(base, '_', ...rest);
  } catch (e) { return path.join(base, '_', ...rest); }
}
const steam = () => path.join(env('ProgramFiles(x86)', 'C:\\Program Files (x86)'), 'Steam', 'userdata');
const TABLE = {
  'Fortnite': { exe: 'FortniteClient-Win64-Shipping.exe', file: () => path.join(env('LOCALAPPDATA'), 'FortniteGame', 'Saved', 'Config', 'WindowsClient', 'GameUserSettings.ini') },
  'Dead by Daylight': { exe: 'DeadByDaylight-Win64-Shipping.exe', file: () => path.join(env('LOCALAPPDATA'), 'DeadByDaylight', 'Saved', 'Config', 'WindowsClient', 'GameUserSettings.ini') },
  'Marvel Rivals': { exe: 'Marvel-Win64-Shipping.exe', file: () => path.join(env('LOCALAPPDATA'), 'Marvel', 'Saved', 'Config', 'Windows', 'GameUserSettings.ini') },
  'VALORANT': { exe: 'VALORANT-Win64-Shipping.exe', file: () => newest(path.join(env('LOCALAPPDATA'), 'VALORANT', 'Saved', 'Config'), ['Windows', 'GameUserSettings.ini']) },
  'Counter-Strike 2': { exe: 'cs2.exe', fmt: 'kv', file: () => newest(steam(), ['730', 'local', 'cfg', 'cs2_video.txt']) },
  'Apex Legends': { exe: ['r5apex.exe', 'r5apex_dx12.exe'], fmt: 'kv', file: () => path.join(env('USERPROFILE', os.homedir()), 'Saved Games', 'Respawn', 'Apex', 'local', 'videoconfig.txt') },
  'Rocket League': { exe: 'RocketLeague.exe', file: () => path.join(docs(), 'My Games', 'Rocket League', 'TAGame', 'Config', 'TASystemSettings.ini') }
};
const supported = (n) => !!TABLE[n];

function running(exe) {
  if (Array.isArray(exe)) return Promise.all(exe.map(running)).then((a) => a.some(Boolean));
  return new Promise((res) => {
    if (process.platform !== 'win32') return res(false);
    // tasklist cuts long image names to 25 characters, so match on the CSV row existing instead of on the name.
    execFile('tasklist', ['/FI', 'IMAGENAME eq ' + exe, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000 }, (e, so) => res(!e && /^"/m.test(String(so))));
  });
}
const esc = (k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Pure text edit: returns { text, changed:[keys], missing:[keys] }
function edit(text, ops, fmt) {
  const nl = text.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/), changed = [], missing = [];
  ops.forEach((o) => {
    const kv = fmt === 'kv';
    const re = kv ? new RegExp('^(\\s*"' + esc(o.k) + '"\\s+")([^"]*)(".*)$', 'i') : new RegExp('^(\\s*' + esc(o.k) + '\\s*=\\s*)(.*)$', 'i');
    let hit = false;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (m) { hit = true; if (m[2].trim() !== String(o.v)) lines[i] = kv ? m[1] + o.v + m[3] : m[1] + o.v; }
    }
    (hit ? changed : missing).push(o.k);
  });
  return { text: lines.join(nl), changed, missing };
}
function read(text, keys, fmt) {
  const out = {};
  keys.forEach((k) => { const m = fmt === 'kv' ? text.match(new RegExp('^\\s*"' + esc(k) + '"\\s+"([^"]*)"', 'im')) : text.match(new RegExp('^\\s*' + esc(k) + '\\s*=\\s*(.*)$', 'im')); if (m) out[k] = m[1].trim(); });
  return out;
}
function hasBackup(name) { const t = TABLE[name]; if (!t || !backups) return false; return fs.existsSync(path.join(backups, name, path.basename(t.file()) + '.orig')); }

function info(name, keys) {
  const t = TABLE[name]; if (!t) return { ok: true, supported: false };
  const f = t.file();
  if (!fs.existsSync(f)) return { ok: true, supported: true, found: false, file: f };
  let txt = ''; try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { return { ok: false, error: e.message }; }
  let ro = false; try { ro = !(fs.statSync(f).mode & 0o200); } catch (e) {}
  const bk = backups && fs.existsSync(path.join(backups, name, path.basename(f) + '.orig'));
  return { ok: true, supported: true, found: true, file: f, readOnly: ro, hasBackup: !!bk, values: read(txt, keys || [], t.fmt) };
}

async function apply(name, ops, lock) {
  const t = TABLE[name]; if (!t) return { ok: false, error: name + ' has no editable settings file yet' };
  const f = t.file();
  if (!fs.existsSync(f)) return { ok: false, error: 'Settings file not found. Start ' + name + ' once, change a setting, close it, then try again.' };
  if (await running(t.exe)) return { ok: false, error: 'Close ' + name + ' first. The game rewrites its settings when it exits.' };
  try {
    const dir = path.join(backups, name); fs.mkdirSync(dir, { recursive: true });
    const bk = path.join(dir, path.basename(f) + '.orig');
    try { fs.chmodSync(f, 0o666); } catch (e) {}
    const orig = fs.readFileSync(f, 'utf8');
    if (!fs.existsSync(bk)) fs.writeFileSync(bk, orig);
    const r = edit(orig, ops.filter((o) => o && typeof o.k === 'string' && /^[\w.\-]+$/.test(o.k)).map((o) => ({ k: o.k, v: String(o.v).replace(/[\r\n"]/g, '') })), t.fmt);
    if (r.text !== orig) fs.writeFileSync(f, r.text);
    try { fs.chmodSync(f, lock ? 0o444 : 0o666); } catch (e) {}
    return { ok: true, written: r.changed.length, skipped: r.missing, locked: !!lock };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

async function reset(name) {
  const t = TABLE[name]; if (!t) return { ok: false, error: 'Not supported' };
  const f = t.file(), bk = path.join(backups || '', name, path.basename(f) + '.orig');
  if (!fs.existsSync(bk)) return { ok: true, restored: false };
  if (await running(t.exe)) return { ok: false, error: 'Close ' + name + ' first.' };
  try { try { fs.chmodSync(f, 0o666); } catch (e) {} fs.copyFileSync(bk, f); return { ok: true, restored: true }; } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

// Shader caches are rebuilt automatically by the GPU driver; clearing them fixes stale-cache stutter.
function dirSize(d) { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); try { n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } catch (x) {} } } catch (e) {} return n; }
function clearCache() {
  const L = env('LOCALAPPDATA'); if (!L) return { ok: false, error: 'Windows only' };
  const dirs = [['D3DSCache'], ['NVIDIA', 'DXCache'], ['NVIDIA', 'GLCache'], ['AMD', 'DxCache'], ['AMD', 'GLCache']].map((p) => path.join(L, ...p));
  let freed = 0;
  dirs.forEach((d) => { if (!fs.existsSync(d)) return; freed += dirSize(d); try { for (const e of fs.readdirSync(d)) { try { fs.rmSync(path.join(d, e), { recursive: true, force: true }); } catch (x) {} } } catch (x) {} });
  return { ok: true, freed };
}
module.exports = { init, supported, info, apply, reset, clearCache, edit, read, hasBackup, TABLE };
