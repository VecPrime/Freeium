// Live stats (CPU, RAM, GPU, disk) plus hardware temperatures through PawnIO + LibreHardwareMonitor.
const os = require('os'), fs = require('fs'), path = require('path');
const { execFile, spawn } = require('child_process');
const { ps, stream, q, json, isWin } = require('./ps');

let dir = null, proc = null, last = null, prevCpu = null;
function init(userData) { dir = path.join(userData, 'sensors'); }
const DLL = () => path.join(dir, 'LibreHardwareMonitorLib.dll');

function cpuUsage() {
  const c = os.cpus(); let idle = 0, tot = 0;
  c.forEach((x) => { for (const k in x.times) tot += x.times[k]; idle += x.times.idle; });
  const r = prevCpu ? (1 - (idle - prevCpu.idle) / Math.max(1, tot - prevCpu.tot)) * 100 : 0;
  prevCpu = { idle, tot };
  return Math.max(0, Math.min(100, r));
}
function nvidia() {
  return new Promise((res) => execFile('nvidia-smi', ['--query-gpu=utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 2500 }, (e, so) => {
    if (e) return res(null); const m = String(so).trim().split(/\s*,\s*/).map(Number); res(m.length >= 2 && !isNaN(m[0]) ? { load: m[0], temp: m[1] } : null);
  }));
}
async function stats() {
  const out = { cpu: cpuUsage(), ramUsed: (os.totalmem() - os.freemem()) / 2 ** 30, ramTotal: os.totalmem() / 2 ** 30, cpuTemp: null, gpuTemp: null, gpu: null, sensors: !!last };
  const g = await nvidia();
  if (g) { out.gpu = g.load; out.gpuTemp = g.temp; }
  if (last) { if (last.cpuTemp != null) out.cpuTemp = last.cpuTemp; if (last.gpuTemp != null && out.gpuTemp == null) out.gpuTemp = last.gpuTemp; if (last.gpuLoad != null && out.gpu == null) out.gpu = last.gpuLoad; if (last.cpuLoad != null) out.cpu = last.cpuLoad; }
  return out;
}
async function disk() {
  try { const s = fs.statfsSync(process.env.SystemDrive ? process.env.SystemDrive + '\\' : '/'); const total = s.blocks * s.bsize, free = s.bavail * s.bsize; return { ok: true, total, used: total - free }; } catch (e) { return { ok: false }; }
}
let lastErr = '', lastSample = 0, hasTemp = false, sensorCount = 0;
async function status() {
  const r = await ps("$k=Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PawnIO';$s=[bool](Get-Service -Name PawnIO -ErrorAction SilentlyContinue);$p=Test-Path (Join-Path $env:ProgramFiles 'PawnIO');Write-Output (($k -or $s -or $p).ToString())");
  const fresh = Date.now() - lastSample < 8000;
  return { ok: true, pawnio: r.ok && /true/i.test(r.out), lib: fs.existsSync(DLL() || ''), running: !!proc, reading: fresh && hasTemp, sensors: sensorCount, error: lastErr };
}
async function ensureLib(emit) {
  if (fs.existsSync(DLL())) return { ok: true };
  emit && emit('pio:line', { line: 'Downloading the hardware monitor library...' });
  fs.mkdirSync(dir, { recursive: true });
  const zip = path.join(dir, 'lhm.zip');
  // Pick the .NET Framework build (Windows PowerShell 5.1 cannot load the .NET 10 one). Name match is tolerant because release names change.
  const r = await ps(`[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;$ProgressPreference='SilentlyContinue';$rel=Invoke-RestMethod 'https://api.github.com/repos/LibreHardwareMonitor/LibreHardwareMonitor/releases/latest' -Headers @{'User-Agent'='Freeium'};$z=@($rel.assets|Where-Object {$_.name -like '*.zip'});$a=$z|Where-Object {$_.name -eq 'LibreHardwareMonitor.zip'}|Select-Object -First 1;if(-not $a){$a=$z|Where-Object {$_.name -notmatch 'net[ ._-]?(8|9|10|11)|\\.NET|avalonia|arm|x86|linux|mac'}|Sort-Object size|Select-Object -First 1};if(-not $a){$a=$z|Select-Object -First 1};if(-not $a){throw 'No zip file in the latest LibreHardwareMonitor release'};Invoke-WebRequest $a.browser_download_url -OutFile ${q(zip)};Expand-Archive ${q(zip)} -DestinationPath ${q(dir)} -Force;Get-ChildItem ${q(dir)} -Recurse -File|Unblock-File;$d=Get-ChildItem ${q(dir)} -Recurse -Filter LibreHardwareMonitorLib.dll|Select-Object -First 1;if(-not $d){throw 'LibreHardwareMonitorLib.dll is not in the download'};if($d.DirectoryName -ne ${q(dir)}){Get-ChildItem $d.DirectoryName -File|Copy-Item -Destination ${q(dir)} -Force};Remove-Item ${q(zip)} -Force -ErrorAction SilentlyContinue`, { timeout: 180000 });
  return r.ok ? { ok: true } : { ok: false, error: 'Could not download LibreHardwareMonitor: ' + (r.error || 'unknown') };
}
function start() {
  if (proc || !isWin || !fs.existsSync(DLL())) return;
  lastErr = ''; lastSample = 0; hasTemp = false; sensorCount = 0;
  const script = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$dir=${q(dir)}
Add-Type -TypeDefinition 'using System;using System.IO;using System.Reflection;public static class FzRes{static string D;static System.Collections.Hashtable busy=new System.Collections.Hashtable();public static void Init(string d){D=d;AppDomain.CurrentDomain.AssemblyResolve+=R;}static Assembly R(object s,ResolveEventArgs e){string n=new AssemblyName(e.Name).Name;if(busy.ContainsKey(n))return null;busy[n]=1;try{string p=Path.Combine(D,n+".dll");if(File.Exists(p))return Assembly.LoadFrom(p);}catch(Exception){}finally{busy.Remove(n);}return null;}}'
[FzRes]::Init($dir)
try{
foreach($pass in 1..2){Get-ChildItem $dir -Filter *.dll -ErrorAction SilentlyContinue|Where-Object {$_.Name -ne 'LibreHardwareMonitorLib.dll'}|ForEach-Object{try{[void][Reflection.Assembly]::LoadFrom($_.FullName)}catch{}}}
Add-Type -Path (Join-Path $dir 'LibreHardwareMonitorLib.dll')
$c=New-Object LibreHardwareMonitor.Hardware.Computer;$c.IsCpuEnabled=$true;$c.IsGpuEnabled=$true;$c.Open()
function Walk($h,$acc){$h.Update();foreach($s in $h.Sensors){if($s.Value -ne $null){[void]$acc.Add([pscustomobject]@{h=[string]$h.HardwareType;t=[string]$s.SensorType;n=$s.Name;v=[double]$s.Value})}};foreach($x in $h.SubHardware){Walk $x $acc}}
while($true){$acc=New-Object System.Collections.ArrayList;foreach($h in $c.Hardware){Walk $h $acc};Write-Output ('S:'+(ConvertTo-Json -InputObject @($acc) -Compress));Start-Sleep -Milliseconds 1500}
}catch{$m=$_.Exception.Message;if($_.Exception.LoaderExceptions){$m+=' | '+(($_.Exception.LoaderExceptions|Select-Object -First 2|ForEach-Object{$_.Message}) -join ' ; ')};Write-Output ('E:'+$m)}`;
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true });
  let buf = '';
  proc.stdout.on('data', (d) => {
    buf += d.toString('utf8'); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line.indexOf('E:') === 0) { lastErr = line.slice(2).slice(0, 300); continue; }
      if (line.indexOf('S:') !== 0) continue;
      try {
        const a = JSON.parse(line.slice(2)) || [], T = a.filter((x) => x.t === 'Temperature'), cpuT = T.filter((x) => x.h === 'Cpu'), gpuT = T.filter((x) => /^Gpu/.test(x.h));
        const pick = (L, re) => { const m = L.find((x) => re.test(x.n)); return m ? m.v : (L.length ? Math.max.apply(null, L.map((x) => x.v)) : null); };
        const ld = a.filter((x) => x.t === 'Load');
        const cl = ld.find((x) => x.h === 'Cpu' && /CPU Total/i.test(x.n)), gl = ld.find((x) => /^Gpu/.test(x.h) && /GPU Core/i.test(x.n));
        last = { cpuTemp: pick(cpuT, /Package|Tctl|Tdie|Average/i), gpuTemp: pick(gpuT, /GPU Core/i), cpuLoad: cl ? cl.v : null, gpuLoad: gl ? gl.v : null };
        lastSample = Date.now(); sensorCount = a.length; hasTemp = T.length > 0; if (hasTemp) lastErr = '';
      } catch (e) {}
    }
  });
  proc.stderr.on('data', (d) => { const t = String(d).trim(); if (t) lastErr = t.slice(0, 300); });
  proc.on('close', () => { proc = null; });
  proc.on('error', (e) => { lastErr = e.message; proc = null; });
}
function stop() { if (proc) { try { proc.kill(); } catch (e) {} proc = null; } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function install(emit) {
  const st = await status();
  if (!st.pawnio) {
    emit('pio:line', { line: 'Installing the PawnIO driver with winget...' });
    const wg = await ps('[bool](Get-Command winget -ErrorAction SilentlyContinue)');
    if (!(wg.ok && /true/i.test(wg.out))) return { ok: false, error: 'winget was not found. Install "App Installer" from the Microsoft Store, or install PawnIO from pawnio.eu.' };
    let ll = '';
    const r = await stream('winget install --id namazso.PawnIO -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity', (l) => { if (l.length > 3 && !/^[\\|\/\-\s]+$/.test(l)) { ll = l; emit('pio:line', { line: l }); } });
    const after = await status();
    if (!after.pawnio && !/already installed/i.test(ll)) return { ok: false, error: 'PawnIO did not install: ' + (ll || r.error || 'unknown error') };
  }
  const lib = await ensureLib(emit);
  if (!lib.ok) return lib;
  emit('pio:line', { line: 'Starting sensors...' });
  stop(); start();
  // Windows PowerShell start + loading the library + first hardware scan usually takes 5-20 s; wait up to 45 s and say so.
  for (let i = 0; i < 90 && !(Date.now() - lastSample < 8000); i++) { if (!proc) break; await wait(500); if (i % 4 === 3) emit('pio:line', { line: 'Starting sensors... ' + Math.round((i + 1) / 2) + 's' }); }
  if (lastSample) {
    if (hasTemp) return { ok: true, reading: true };
    return { ok: true, reading: false, note: 'PawnIO is installed and sensors respond, but no temperature sensor was reported. Restart Windows once, then check again.' };
  }
  return { ok: false, error: lastErr || 'Sensors did not start. Restart Windows once (the driver may need it) and press Install PawnIO again.' };
}
module.exports = { init, stats, disk, status, install, start, stop, ensureLib };
