// Live UI updates: checks a small JSON manifest and downloads a newer freeium.html into the user data folder.
// Manifest (host it anywhere over https, e.g. GitHub Pages / raw / Releases):
//   { "version": "1.0.3", "html": "https://.../freeium.html", "sha256": "<optional>", "minApp": "1.0.0",
//     "appUrl": "https://.../Freeium-Setup.exe", "notes": ["What changed", "..."] }
const fs = require('fs'), path = require('path'), https = require('https'), crypto = require('crypto');

let dir = null, cfg = { manifest: '' }, appVer = '0.0.0', emit = () => {};
const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

function get(url, depth = 0) {
  return new Promise((res, rej) => {
    if (!/^https:\/\//i.test(url)) return rej(new Error('Only https update links are allowed'));
    https.get(url, { headers: { 'User-Agent': 'Freeium-Updater', 'Cache-Control': 'no-cache' }, timeout: 20000 }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && depth < 5) { r.resume(); return res(get(new URL(r.headers.location, url).href, depth + 1)); }
      if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
      const ch = []; let n = 0;
      r.on('data', (d) => { n += d.length; if (n > 20 * 1024 * 1024) { r.destroy(); rej(new Error('Update too large')); } else ch.push(d); });
      r.on('end', () => res(Buffer.concat(ch)));
      r.on('error', rej);
    }).on('error', rej).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}

function init(userData, appVersion, bundledDir, onEvent) {
  dir = path.join(userData, 'ui'); appVer = appVersion; emit = onEvent || emit;
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  try { cfg = Object.assign(cfg, JSON.parse(fs.readFileSync(path.join(bundledDir, 'update.json'), 'utf8'))); } catch (e) {}
  try { cfg = Object.assign(cfg, JSON.parse(fs.readFileSync(path.join(userData, 'update.json'), 'utf8'))); } catch (e) {}
  if (!cfg.manifest && cfg.repo && !/OWNER/.test(cfg.repo)) cfg.manifest = 'https://github.com/' + cfg.repo + '/releases/latest/download/update.json';
  if (process.env.FREEIUM_UPDATE_URL) cfg.manifest = process.env.FREEIUM_UPDATE_URL;
}
const metaFile = () => path.join(dir, 'ui.json');
function meta() { try { return JSON.parse(fs.readFileSync(metaFile(), 'utf8')); } catch (e) { return null; } }
// The page to load: a downloaded update if it is newer than what shipped with the app.
function page(bundled, bundledUiVersion) {
  const m = meta(), f = path.join(dir, 'freeium.html');
  if (m && fs.existsSync(f) && cmp(m.version, bundledUiVersion) > 0 && (!m.minApp || cmp(appVer, m.minApp) >= 0)) return { file: f, version: m.version };
  return { file: bundled, version: bundledUiVersion };
}
function state() { const m = meta(); return { ok: true, enabled: !!cfg.manifest, manifest: cfg.manifest, app: appVer, ui: m ? m.version : null, notes: m ? m.notes || [] : [] }; }

async function check(bundledUiVersion) {
  if (!cfg.manifest) return { ok: false, error: 'No update address set yet', enabled: false };
  try {
    const man = JSON.parse((await get(cfg.manifest)).toString('utf8'));
    const have = (meta() || {}).version && cmp(meta().version, bundledUiVersion) > 0 ? meta().version : bundledUiVersion;
    if (man.minApp && cmp(appVer, man.minApp) < 0) return { ok: true, available: false, needsApp: true, version: man.version, appUrl: man.appUrl || '', notes: man.notes || [] };
    if (cmp(man.version, have) <= 0) return { ok: true, available: false, version: have };
    const html = await get(man.html);
    if (man.sha256 && crypto.createHash('sha256').update(html).digest('hex') !== String(man.sha256).toLowerCase()) return { ok: false, error: 'Update failed its integrity check' };
    if (!/<title>[^<]*Freeium/i.test(html.toString('utf8', 0, 4000))) return { ok: false, error: 'Update file is not a Freeium page' };
    const tmp = path.join(dir, 'freeium.html.tmp');
    fs.writeFileSync(tmp, html); fs.renameSync(tmp, path.join(dir, 'freeium.html'));
    fs.writeFileSync(metaFile(), JSON.stringify({ version: man.version, minApp: man.minApp || null, notes: man.notes || [], at: Date.now() }));
    emit('update:ready', { version: man.version, notes: man.notes || [] });
    return { ok: true, available: true, version: man.version, notes: man.notes || [] };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
module.exports = { init, page, state, check };
