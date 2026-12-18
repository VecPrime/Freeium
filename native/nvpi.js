// Applies the bundled NVIDIA Profile Inspector profile (assets/freeium-gpu.nip) to the global driver profile.
const fs = require('fs'), path = require('path'), https = require('https');
const { ps, q, isWin } = require('./ps');
let dir = '', flag = '', nip = '';
function init(userData, appRoot) { dir = path.join(userData, 'nvpi'); flag = path.join(userData, 'nvpi.json'); nip = path.join(appRoot, 'assets', 'freeium-gpu.nip'); }
function state() { try { return { ok: true, applied: !!JSON.parse(fs.readFileSync(flag, 'utf8')).applied }; } catch (e) { return { ok: true, applied: false }; } }
function get(u, n = 0) {
  return new Promise((res, rej) => {
    https.get(u, { headers: { 'User-Agent': 'Freeium', Accept: 'application/vnd.github+json' } }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && n < 5) { r.resume(); return res(get(new URL(r.headers.location, u).href, n + 1)); }
      if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
      const c = []; r.on('data', (x) => c.push(x)); r.on('end', () => res(Buffer.concat(c)));
    }).on('error', rej).setTimeout(60000, function () { this.destroy(new Error('timed out')); });
  });
}
function find(d) { // locate the exe after extraction
  const st = [d]; while (st.length) { const x = st.pop(); for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name); if (e.isDirectory()) st.push(p); else if (/^nvidiaProfileInspector\.exe$/i.test(e.name)) return p; } }
  return null;
}
async function ensureTool(emit) {
  let exe = fs.existsSync(dir) && find(dir); if (exe) return exe;
  emit && emit({ msg: 'Downloading NVIDIA Profile Inspector…' });
  fs.mkdirSync(dir, { recursive: true });
  const rel = JSON.parse((await get('https://api.github.com/repos/Orbmu2k/nvidiaProfileInspector/releases/latest')).toString());
  const a = (rel.assets || []).find((x) => /\.zip$/i.test(x.name) && /inspector/i.test(x.name)) || (rel.assets || []).find((x) => /\.zip$/i.test(x.name));
  if (!a) throw new Error('No download found in the latest release');
  const zip = path.join(dir, 'nvpi.zip'); fs.writeFileSync(zip, await get(a.browser_download_url));
  const r = await ps('Expand-Archive -LiteralPath ' + q(zip) + ' -DestinationPath ' + q(dir) + ' -Force', { timeout: 120000 });
  try { fs.unlinkSync(zip); } catch (e) {}
  if (!r.ok) throw new Error('Could not unpack the tool: ' + (r.error || ''));
  exe = find(dir); if (!exe) throw new Error('nvidiaProfileInspector.exe not found after unpacking');
  return exe;
}
async function apply(emit) {
  if (!isWin) return { ok: false, error: 'Windows only' };
  if (!fs.existsSync(nip)) return { ok: false, error: 'Profile file is missing from this build' };
  const g = await ps("@(Get-CimInstance Win32_VideoController|Where-Object{$_.AdapterCompatibility -match 'NVIDIA'}).Count");
  if (g.ok && String(g.out || '').trim() === '0') return { ok: false, error: 'No NVIDIA GPU detected' };
  try {
    const exe = await ensureTool(emit);
    emit && emit({ msg: 'Importing profile…' });
    const tmp = path.join(dir, 'freeium-gpu.nip'); fs.copyFileSync(nip, tmp);
    const r = await ps('$p=Start-Process -FilePath ' + q(exe) + ' -ArgumentList (\'-silentImport "\'+' + q(tmp) + '+\'"\') -Wait -PassThru -WindowStyle Hidden;Write-Output (\'CODE:\'+$p.ExitCode)', { timeout: 90000 });
    if (!r.ok) return { ok: false, error: r.error || 'Import failed' };
    const code = +((String(r.out).match(/CODE:(-?\d+)/) || [])[1]);
    if (code) return { ok: false, error: 'NVIDIA Profile Inspector exited with code ' + code };
    fs.writeFileSync(flag, JSON.stringify({ applied: true, at: Date.now() }));
    return { ok: true, applied: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function revert() { try { fs.writeFileSync(flag, JSON.stringify({ applied: false })); } catch (e) {} return { ok: true, note: 'Marked off here. To restore driver defaults use NVIDIA Control Panel > Manage 3D settings > Restore' }; }
module.exports = { init, state, apply, revert };
