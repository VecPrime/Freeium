// Reads the parts of this PC that decide which BIOS settings matter, and whether Windows can already see some of them as on.
const { execFile } = require('child_process');
const { ps, json, isWin } = require('./ps');

const smi = () => new Promise((res) => execFile('nvidia-smi', ['-q', '-d', 'MEMORY'], { windowsHide: true, timeout: 4000 }, (e, so) => {
  if (e) return res(null);
  const t = String(so), n = (re) => { const m = t.match(re); return m ? +m[1] : null; };
  res({ fb: n(/FB Memory Usage[\s\S]*?Total\s*:\s*(\d+)\s*MiB/i), bar1: n(/BAR1 Memory Usage[\s\S]*?Total\s*:\s*(\d+)\s*MiB/i) });
}));

async function scan() {
  if (!isWin) return { ok: false, error: 'Windows only' };
  const r = await ps(`$ErrorActionPreference='SilentlyContinue'
$cpu=Get-CimInstance Win32_Processor|Select-Object -First 1;$bb=Get-CimInstance Win32_BaseBoard;$bi=Get-CimInstance Win32_BIOS;$ch=(Get-CimInstance Win32_SystemEnclosure).ChassisTypes
$mem=@(Get-CimInstance Win32_PhysicalMemory|ForEach-Object{[pscustomobject]@{cap=[double]$_.Capacity;rated=[int]$_.Speed;cur=[int]$_.ConfiguredClockSpeed;mfr=[string]$_.Manufacturer.Trim()}})
$gpu=@(Get-CimInstance Win32_VideoController|ForEach-Object{[pscustomobject]@{name=[string]$_.Name}})
$sb=$null;try{$sb=[bool](Confirm-SecureBootUEFI)}catch{}
$tpm=$null;try{$t=Get-Tpm;$tpm=[bool]($t.TpmPresent -and $t.TpmReady)}catch{}
$o=[pscustomobject]@{cpuName=[string]$cpu.Name.Trim();cpuMfr=[string]$cpu.Manufacturer;cores=[int]$cpu.NumberOfCores;threads=[int]$cpu.NumberOfLogicalProcessors;virt=$cpu.VirtualizationFirmwareEnabled;board=[string]$bb.Manufacturer;boardModel=[string]$bb.Product;biosVer=[string]$bi.SMBIOSBIOSVersion;biosDate=[string]$bi.ReleaseDate;chassis=@($ch);mem=$mem;gpu=$gpu;secureBoot=$sb;tpm=$tpm}
ConvertTo-Json -Compress -Depth 4 -InputObject $o`, { timeout: 60000, eap: 'Continue' });
  if (!r.ok) return { ok: false, error: r.error || 'Scan failed' };
  const o = json(r, null);
  if (!o) return { ok: false, error: 'Scan returned nothing' };
  const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
  o.mem = arr(o.mem); o.gpu = arr(o.gpu); o.chassis = arr(o.chassis);
  const lap = [8, 9, 10, 11, 12, 14, 18, 21, 30, 31, 32];
  o.laptop = o.chassis.some((c) => lap.includes(+c));
  o.vendor = /AMD/i.test(o.cpuMfr || o.cpuName) ? 'amd' : /Intel/i.test(o.cpuMfr || o.cpuName) ? 'intel' : 'other';
  const ratedMax = Math.max(0, ...o.mem.map((m) => m.rated)), curMin = o.mem.length ? Math.min(...o.mem.map((m) => m.cur || 0)) : 0;
  o.xmp = o.mem.length && ratedMax ? curMin >= ratedMax - 1 : null; o.memSpeed = { rated: ratedMax, current: curMin };
  o.memGB = Math.round(o.mem.reduce((a, m) => a + m.cap, 0) / 2 ** 30);
  o.rebar = null;
  if (o.gpu.some((g) => /nvidia/i.test(g.name))) { const s = await smi(); if (s && s.fb && s.bar1) o.rebar = s.bar1 >= s.fb - 1; }
  return { ok: true, info: o };
}
module.exports = { scan };
