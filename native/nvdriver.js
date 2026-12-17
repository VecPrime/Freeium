// Clean NVIDIA driver install: download (or import) the official installer, unpack it,
// remove the parts the user does not want (telemetry, NVIDIA App, ShadowPlay, FrameView,
// PhysX, HDMI audio) and run the installer silently as a clean install.
const os = require('os'), fs = require('fs'), path = require('path'), https = require('https');
const { ps, q, json } = require('./ps');

const get = (url, o = {}, hops = 0) => new Promise((res, rej) => {
  const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 Freeium', Accept: '*/*' }, timeout: 20000 }, (r) => {
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && hops < 6) { r.resume(); return res(get(new URL(r.headers.location, url).href, o, hops + 1)); }
    if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
    if (o.file) {
      const total = +r.headers['content-length'] || 0; let got = 0, last = 0;
      const out = fs.createWriteStream(o.file);
      r.on('data', (c) => { got += c.length; if (o.onp && Date.now() - last > 250) { last = Date.now(); o.onp(got, total); } });
      r.pipe(out); out.on('finish', () => res({ bytes: got })); out.on('error', rej); r.on('error', rej);
    } else { let b = ''; r.setEncoding('utf8'); r.on('data', (c) => (b += c)); r.on('end', () => res(b)); }
  });
  req.on('timeout', () => req.destroy(new Error('timed out'))); req.on('error', rej);
});

const parseVer = (dv) => { const m = /(\d+)\.(\d+)\.(\d+)\.(\d{4,5})$/.exec(dv || ''); if (!m) return ''; const d = (m[3] + m[4]).slice(-5); return (+d.slice(0, 3)) + '.' + d.slice(3); };
const attr = (s, name) => (s.match(new RegExp('<' + name + '>([^<]*)</' + name + '>', 'i')) || [])[1] || '';
const entries = (xml) => [...xml.matchAll(/<LookupValue[^>]*>\s*<Name>([^<]*)<\/Name>\s*<Value>([^<]*)<\/Value>/gi)].map((m) => ({ n: m[1].trim(), v: m[2].trim() }));

// Find the newest driver for this GPU through NVIDIA's own lookup service.
async function lookup(gpuName, studio) {
  const base = 'https://www.nvidia.com/Download/API/lookupValueSearch.aspx?TypeID=';
  const model = (gpuName || '').replace(/NVIDIA|GeForce/gi, '').replace(/\s+/g, ' ').trim();
  const series = entries(await get(base + '2&ParentID=1'));
  const fam = (model.match(/(RTX|GTX|GT|MX)\s*(\d{2})\d{2}|(RTX|GTX|GT|MX)\s*(\d{3,4})/i) || []);
  const key = (fam[1] || '') + ' ' + (fam[2] || '');
  let s = series.find((x) => key.trim() && new RegExp('^GeForce\\s+' + (fam[1] || '') + '\\s+' + fam[2] + '\\s*Series', 'i').test(x.n)) || series.find((x) => /RTX 50 Series/i.test(x.n));
  if (!s) throw new Error('Could not match your GPU series');
  const prods = entries(await get(base + '3&ParentID=' + s.v));
  const norm = (t) => t.toLowerCase().replace(/geforce|nvidia|\(notebooks\)/g, '').replace(/\s+/g, '');
  const p = prods.find((x) => norm(x.n) === norm(model)) || prods[0];
  if (!p) throw new Error('Could not match your GPU model');
  const u = 'https://gfwsl.geforce.com/services_toolkit/services/com/nvidia/services/AjaxDriverService.php?func=DriverManualLookup&psid=' + s.v + '&pfid=' + p.v + '&osID=57&languageCode=1033&beta=0&isWHQL=0&dltype=-1&dch=1&upCRD=' + (studio ? 1 : 0) + '&qnf=0&ctk=0&sort1=1&numberOfResults=1';
  const j = JSON.parse(await get(u)), d = j && j.IDS && j.IDS[0] && j.IDS[0].downloadInfo;
  if (!d || !d.Version) throw new Error('NVIDIA returned no driver');
  const url = decodeURIComponent(d.DownloadURL || '');
  return { version: d.Version, url, size: d.DownloadURLFileSize || '' };
}

async function info(studio) {
  const r = await ps("$g=@(Get-CimInstance Win32_VideoController|Where-Object{$_.AdapterCompatibility -match 'NVIDIA'}|ForEach-Object{[pscustomobject]@{name=$_.Name;ver=$_.DriverVersion}});ConvertTo-Json -InputObject $g -Compress");
  const g = (json(r, []) || [])[0];
  if (!g) return { ok: true, nvidia: false };
  const out = { ok: true, nvidia: true, name: g.name, installed: parseVer(g.ver) };
  try { Object.assign(out, await lookup(g.name, !!studio)); } catch (e) { out.lookupError = String(e.message || e); }
  return out;
}

// What can be left out of the installer. Names are the folders inside NVIDIA's package.
const PARTS = {
  telemetry: /^(NvTelemetry)$/i,
  app: /^(NvApp|NvApp\.NvContainer|NvApp\.MessageBus|GFExperience|GFExperience\.NvStreamSrv|NvBackend|NvContainer\.NvApp|Update\.Core|NvUpdate)$/i,
  shadowplay: /^(ShadowPlay|NvVAD|NvVAD\.Driver|NvStreamSrv)$/i,
  frameview: /^(FrameViewSDK)$/i,
  physx: /^(PhysX)$/i,
  audio: /^(HDAudio)$/i,
};

async function find7z() {
  const c = ['C:\\Program Files\\7-Zip\\7z.exe', 'C:\\Program Files (x86)\\7-Zip\\7z.exe'];
  for (const f of c) if (fs.existsSync(f)) return f;
  await ps("winget install --id 7zip.7zip -e --silent --accept-package-agreements --accept-source-agreements", { timeout: 240000 });
  for (const f of c) if (fs.existsSync(f)) return f;
  return null;
}

async function install(o, emit) {
  if (process.platform !== 'win32') return { ok: false, error: 'Windows only' };
  const say = (step, extra) => emit && emit('drv:step', Object.assign({ step }, extra || {}));
  const keep = o.keep || {}, work = path.join(os.tmpdir(), 'freeium-nvidia'), dir = path.join(work, 'pkg');
  try {
    fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
    let exe = o.file;
    if (!exe) {
      if (!o.url) return { ok: false, error: 'No driver to download. Import an installer instead.' };
      exe = path.join(work, 'driver.exe'); say('Downloading driver', { pct: 0 });
      await get(o.url, { file: exe, onp: (g, t) => say('Downloading driver', { pct: t ? Math.round((g / t) * 100) : 0, got: g, total: t }) });
    }
    if (!fs.existsSync(exe)) return { ok: false, error: 'Installer file not found' };
    say('Preparing the unpacker'); const z = await find7z();
    if (!z) return { ok: false, error: 'Could not find or install 7-Zip (needed to unpack the driver)' };
    say('Unpacking installer');
    const x = await ps(`& ${q(z)} x -y ${q('-o' + dir)} ${q(exe)} | Out-Null; if(-not (Test-Path ${q(path.join(dir, 'setup.exe'))})){throw 'setup.exe is not in the unpacked driver'}`, { timeout: 300000 });
    if (!x.ok) return { ok: false, error: 'Unpack failed: ' + x.error };
    say('Removing unwanted parts');
    const drop = [];
    ['telemetry', 'frameview'].forEach((k) => drop.push(k));
    if (!keep.app) drop.push('app'); if (!keep.shadowplay && !keep.app) drop.push('shadowplay'); if (!keep.physx) drop.push('physx'); if (!keep.audio) drop.push('audio');
    const removed = [], gone = [];
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      if (drop.some((k) => PARTS[k].test(d.name))) { fs.rmSync(path.join(dir, d.name), { recursive: true, force: true }); removed.push(d.name); }
    }
    const cfgP = path.join(dir, 'setup.cfg');
    if (fs.existsSync(cfgP)) {
      let cfg = fs.readFileSync(cfgP, 'utf8').split(/\r?\n/);
      cfg = cfg.filter((l) => !/\$\{\{(EulaHtmlFile|FunctionalConsentFile|PrivacyPolicyFile)\}\}/.test(l) && !removed.some((n) => l.includes('${{' + n + '}}')));
      fs.writeFileSync(cfgP, cfg.join('\r\n'));
    }
    say('Installing driver (screen may flash)');
    const run = await ps(`$p=Start-Process ${q(path.join(dir, 'setup.exe'))} -ArgumentList '-s','-noreboot','-noeula','-clean' -Wait -PassThru -WorkingDirectory ${q(dir)};Write-Output ('EXIT:'+$p.ExitCode)`, { timeout: 1500000, eap: 'Continue' });
    const code = +((run.out || '').match(/EXIT:(-?\d+)/) || [])[1];
    if (!run.ok || (code && code !== 0 && code !== 1)) return { ok: false, error: 'The NVIDIA installer stopped (exit code ' + (isNaN(code) ? '?' : code) + '). Nothing else was changed.' };
    say('Switching off leftover telemetry');
    await ps(`$t=Get-Service NvTelemetryContainer -ErrorAction SilentlyContinue;if($t){Stop-Service $t -Force -ErrorAction SilentlyContinue;Set-Service $t.Name -StartupType Disabled};Get-ScheduledTask -ErrorAction SilentlyContinue|Where-Object{$_.TaskName -match '^(NvTmMon|NvTmRep|NvProfileUpdater|NvDriverUpdateCheck|NvNodeLauncher)'}|Disable-ScheduledTask -ErrorAction SilentlyContinue|Out-Null`, { timeout: 60000, eap: 'Continue' });
    try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) {}
    say('Done');
    return { ok: true, removed, reboot: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

module.exports = { info, install, parseVer, PARTS, lookup };
