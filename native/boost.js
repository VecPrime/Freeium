// Freeium Boost: pause services and close apps that are not needed while gaming, then put everything back.
const fs = require('fs'), path = require('path');
const { ps, q, json } = require('./ps');
const SVC = ['WSearch', 'SysMain', 'DiagTrack', 'Spooler', 'Fax', 'MapsBroker', 'WerSvc', 'wuauserv', 'UsoSvc', 'BITS', 'DoSvc', 'lfsvc', 'RetailDemo', 'TrkWks', 'PcaSvc'];
const PROC = ['OneDrive', 'ms-teams', 'Teams', 'Widgets', 'PhoneExperienceHost', 'Skype', 'Dropbox'];
let file = '';
const init = (userData) => { file = path.join(userData, 'boost.json'); };
const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } };
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const list = (a) => '@(' + a.map(q).join(',') + ')';

async function state() {
  const s = load();
  if (!s) return { ok: true, on: false };
  if (process.platform !== 'win32') return { ok: true, on: true, svc: s.svc.length, proc: s.proc.length };
  // After a restart the services run again, so the saved state is stale.
  const r = await ps(`$n=0;foreach($x in ${list(s.svc)}){$v=Get-Service $x -ErrorAction SilentlyContinue;if($v -and $v.Status -ne 'Running'){$n++}};Write-Output ('STOPPED:'+$n)`);
  const n = +((r.out || '').match(/STOPPED:(\d+)/) || [])[1];
  if (r.ok && s.svc.length && !n) { try { fs.unlinkSync(file); } catch (e) {} return { ok: true, on: false }; }
  return { ok: true, on: true, svc: s.svc.length, proc: s.proc.length };
}

async function start() {
  if (process.platform !== 'win32') return { ok: false, error: 'Windows only' };
  if (load()) return state();
  const r = await ps(`$stopped=@();foreach($n in ${list(SVC)}){$s=Get-Service $n -ErrorAction SilentlyContinue;if($s -and $s.Status -eq 'Running' -and $s.CanStop){try{Stop-Service $n -Force -ErrorAction Stop;$stopped+=$n}catch{}}}
$closed=@();foreach($n in ${list(PROC)}){foreach($p in @(Get-Process $n -ErrorAction SilentlyContinue)){$path=$null;try{$path=$p.Path}catch{};try{Stop-Process -Id $p.Id -Force -ErrorAction Stop;if($path){$closed+=$path}}catch{}}}
ConvertTo-Json -Compress -InputObject ([pscustomobject]@{svc=@($stopped);proc=@($closed|Select-Object -Unique)})`, { timeout: 120000, eap: 'Continue' });
  if (!r.ok) return { ok: false, error: r.error || 'Could not start Boost' };
  const j = json(r, {}) || {}, s = { svc: arr(j.svc), proc: arr(j.proc), at: Date.now() };
  try { fs.writeFileSync(file, JSON.stringify(s)); } catch (e) {}
  return { ok: true, on: true, svc: s.svc.length, proc: s.proc.length };
}

async function stop() {
  const s = load();
  if (!s) return { ok: true, on: false };
  if (process.platform === 'win32') {
    await ps(`foreach($n in ${list(s.svc)}){try{Start-Service $n -ErrorAction Stop}catch{}};foreach($p in ${list(s.proc)}){try{Start-Process -FilePath $p -ErrorAction Stop}catch{}}`, { timeout: 120000, eap: 'Continue' });
  }
  try { fs.unlinkSync(file); } catch (e) {}
  return { ok: true, on: false };
}
module.exports = { init, state, start, stop, SVC, PROC };
