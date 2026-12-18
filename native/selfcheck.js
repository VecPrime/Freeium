// Read-only self-check. Changes nothing on the PC: it parses every script Freeium can run,
// reads the current state of every tweak, and calls the read-only handlers once.
const fs = require('fs'), os = require('os'), path = require('path');
const { ps, json } = require('./ps');
let deps = {};
function init(d) { deps = d || {}; }
const lim = (p, ms) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(() => r({ ok: false, error: 'timed out after ' + Math.round(ms / 1000) + 's' }), ms); })]).finally(() => clearTimeout(t)); };
function scrub(s) {
  let t = String(s == null ? '' : s);
  try { const h = os.homedir(); if (h) t = t.split(h).join('~'); const u = os.userInfo().username; if (u && u.length > 2) t = t.split(u).join('user'); } catch (e) {}
  return t;
}
const ENV = "$o=[ordered]@{};$o.os=(Get-CimInstance Win32_OperatingSystem).Caption+' build '+[Environment]::OSVersion.Version.Build;$o.admin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);$o.ps=$PSVersionTable.PSVersion.ToString();$o.winget=[bool](Get-Command winget -ErrorAction SilentlyContinue);try{$o.tamper=(Get-MpComputerStatus).IsTamperProtected}catch{$o.tamper='unknown'};try{$o.gpu=(@(Get-CimInstance Win32_VideoController|ForEach-Object{$_.Name}) -join ', ')}catch{$o.gpu='unknown'};$o.culture=(Get-Culture).Name;ConvertTo-Json -InputObject $o -Compress";

async function parseAll(map) {
  const f = path.join(os.tmpdir(), 'freeium-sc-' + Date.now() + '.json');
  try { fs.writeFileSync(f, JSON.stringify(map)); } catch (e) { return { ok: false, error: e.message }; }
  const script = "$m=Get-Content -Raw -LiteralPath '" + f.replace(/'/g, "''") + "'|ConvertFrom-Json;$o=@();foreach($p in $m.PSObject.Properties){$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseInput([string]$p.Value,[ref]$t,[ref]$e);if($e.Count){$o+=[pscustomobject]@{n=$p.Name;m=$e[0].Message;l=$e[0].Extent.StartLineNumber}}};ConvertTo-Json -InputObject @($o) -Compress";
  const r = await ps(script, { timeout: 120000 });
  try { fs.unlinkSync(f); } catch (e) {}
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, bad: json(r, []) || [] };
}
function brief(r) {
  if (!r || r.ok === false) return 'FAIL: ' + scrub(r && r.error || 'no answer').slice(0, 160);
  const k = Object.keys(r).filter((x) => x !== 'ok');
  const parts = k.slice(0, 4).map((x) => { const v = r[x]; return x + '=' + (Array.isArray(v) ? v.length + ' items' : v && typeof v === 'object' ? '{' + Object.keys(v).length + '}' : String(v).slice(0, 30)); });
  return 'ok' + (parts.length ? ' (' + parts.join(', ') + ')' : '');
}
const READ_ONLY = ['sys.stats', 'sys.disk', 'sys.gpu', 'sys.details', 'rp.status', 'rp.list', 'opt.state', 'boost.state', 'bios.scan', 'pio.status', 'drv.info', 'game.scan', 'deb.scan', 'app.installed', 'upd.state', 'log.list'];

async function run(version) {
  try { return await run0(version); } catch (e) { return { ok: true, fails: 1, text: 'Self-check stopped: ' + scrub(e && e.stack || e).slice(0, 600) }; }
}
async function run0(version) {
  const L = [], t0 = Date.now();
  let fails = 0;
  const add = (s) => L.push(s);
  const bad = (s) => { fails++; add('  FAIL  ' + s); };
  add('Freeium self-check  ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
  add('Freeium ' + version + ' | this check changes nothing on your PC');
  add('');
  add('== Windows ==');
  const ev = json(await ps(ENV, { timeout: 60000 }), null);
  if (!ev) bad('could not read Windows details (PowerShell may be blocked)');
  else { add('  ' + ev.os); add('  PowerShell ' + ev.ps + ' | admin: ' + ev.admin + ' | winget: ' + ev.winget + ' | tamper protection: ' + ev.tamper); add('  GPU: ' + ev.gpu + ' | language: ' + ev.culture); if (!ev.admin) bad('Freeium is not running as administrator, most tweaks will fail'); }

  add('');
  add('== Script syntax ==');
  const scripts = {};
  try { Object.keys(deps.fixes.FIXES).forEach((n) => { scripts['fix: ' + n] = deps.fixes.FIXES[n]; }); } catch (e) { bad('fixes list: ' + e.message); }
  const groups = { gen: deps.GEN || {}, more: deps.more.DEFS || {}, def: { Defender: deps.DEF } };
  let nT = 0;
  Object.keys(groups).forEach((g) => Object.keys(groups[g]).forEach((id) => {
    [true, false].forEach((on) => { try { scripts[g + ': ' + id + (on ? ' (on)' : ' (off)')] = deps.engine.applyScript(groups[g][id], on, {}, { ramKB: Math.round(os.totalmem() / 1024) }); nT++; } catch (e) { bad(g + ': ' + id + ' could not be built: ' + e.message); } });
  }));
  const pr = await parseAll(scripts);
  if (!pr.ok) bad('syntax checker failed: ' + scrub(pr.error));
  else { add('  checked ' + Object.keys(scripts).length + ' scripts (' + Object.keys(deps.fixes.FIXES).length + ' fixes, ' + nT + ' tweak scripts)'); pr.bad.forEach((b) => bad(b.n + ' line ' + b.l + ': ' + b.m)); if (!pr.bad.length) add('  all scripts parse correctly'); }

  add('');
  add('== Cleanup safety (nothing is deleted) ==');
  try {
    const paths = []; deps.misc.CLEAN.forEach((c) => { if (c[1]) c[1].forEach((d) => paths.push('(' + d + ')')); });
    const rr = json(await ps("$l=@(" + paths.join(',') + ")|ForEach-Object{[string]$_};$bad=@($l|Where-Object{$t=$_.TrimEnd('\\\\');$_.Length -lt 20 -or $t -ieq $env:LOCALAPPDATA -or $t -ieq $env:USERPROFILE -or $t -ieq $env:APPDATA});ConvertTo-Json -InputObject @{n=$l.Count;bad=@($bad)} -Compress", { timeout: 60000 }), null);
    if (!rr) bad('could not evaluate the cleanup folders');
    else if (rr.bad && rr.bad.length) bad('cleanup would touch protected folders: ' + rr.bad.join(', '));
    else add('  ' + rr.n + ' cleanup folders resolve to safe locations');
  } catch (e) { bad('cleanup check: ' + e.message); }

  add('');
  add('== Tweak detection (read only) ==');
  for (const [label, defs] of [['General tweaks', groups.gen], ['More tweaks', groups.more], ['Defender', { def: deps.DEF }]]) {
    const s = Date.now(), d = await lim(deps.engine.detectAll(defs), 150000), ids = Object.keys(defs);
    if (!d.ok) { bad(label + ': ' + scrub(d.error)); continue; }
    const on = ids.filter((i) => d.state[i]).length;
    add('  ' + label + ': ' + ids.length + ' read in ' + Math.round((Date.now() - s) / 100) / 10 + 's, ' + on + ' currently on');
  }

  add('');
  add('== Read-only features ==');
  for (const n of READ_ONLY) {
    const h = deps.H[n]; if (!h) { add('  ' + n + ': not present'); continue; }
    const s = Date.now(); let r;
    try { r = await lim(Promise.resolve(h()), 60000); } catch (e) { r = { ok: false, error: e.message }; }
    const bd = !r || r.ok === false;
    if (bd) fails++;
    add('  ' + (bd ? 'FAIL  ' : 'ok    ') + n + ' (' + Math.round((Date.now() - s) / 100) / 10 + 's) ' + (bd ? brief(r).slice(6) : brief(r).slice(2)));
  }
  add('');
  add(fails ? 'RESULT: ' + fails + ' problem' + (fails > 1 ? 's' : '') + ' found' : 'RESULT: everything checked passed');
  add('Took ' + Math.round((Date.now() - t0) / 1000) + 's');
  const text = scrub(L.join('\n'));
  try { fs.writeFileSync(path.join(deps.dir || os.tmpdir(), 'selfcheck.txt'), text); } catch (e) {}
  return { ok: true, fails, text };
}
module.exports = { init, run, brief };
