// Real hardware / OS details for the System Info panel.
const os = require('os');
const { ps, isWin } = require('./ps');

const SCRIPT = `$ErrorActionPreference='SilentlyContinue'
$o=Get-CimInstance Win32_OperatingSystem;$c=@(Get-CimInstance Win32_Processor)[0];$b=Get-CimInstance Win32_BaseBoard;$bi=Get-CimInstance Win32_BIOS
$g=@(Get-CimInstance Win32_VideoController|Where-Object{$_.Name -notmatch 'Basic|Remote|Virtual'}|ForEach-Object{[pscustomobject]@{name=$_.Name;driver=$_.DriverVersion;vram=[double]$_.AdapterRAM;w=$_.CurrentHorizontalResolution;h=$_.CurrentVerticalResolution;hz=$_.CurrentRefreshRate}})
$m=@(Get-CimInstance Win32_PhysicalMemory|ForEach-Object{[pscustomobject]@{gb=[math]::Round($_.Capacity/1GB);mhz=$_.ConfiguredClockSpeed;mk=$_.Manufacturer}})
$d=@(Get-CimInstance Win32_DiskDrive|ForEach-Object{[pscustomobject]@{name=$_.Model;gb=[math]::Round($_.Size/1GB)}})
$r=[pscustomobject]@{os=$o.Caption;ver=$o.Version;build=$o.BuildNumber;arch=$o.OSArchitecture;boot=$o.LastBootUpTime.ToString('o');cpu=$c.Name.Trim();cores=$c.NumberOfCores;threads=$c.NumberOfLogicalProcessors;mhz=$c.MaxClockSpeed;board=($b.Manufacturer+' '+$b.Product);bios=($bi.SMBIOSBIOSVersion+' ('+$bi.ReleaseDate.ToString('yyyy-MM-dd')+')');gpu=$g;ram=$m;disks=$d}
ConvertTo-Json -InputObject $r -Depth 5 -Compress`;

const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);

async function details(appVersion) {
  const sec = [];
  let host = { name: os.hostname(), user: os.userInfo().username, app: appVersion };
  if (!isWin) {
    const c = os.cpus();
    sec.push({ t: 'System', rows: [['Computer', host.name], ['OS', os.type() + ' ' + os.release()], ['Architecture', os.arch()], ['Uptime', fmtUp(os.uptime())]] });
    sec.push({ t: 'Processor', rows: [['Model', (c[0] || {}).model || ''], ['Threads', String(c.length)]] });
    sec.push({ t: 'Memory', rows: [['Installed', (os.totalmem() / 2 ** 30).toFixed(1) + ' GB']] });
    return { ok: true, host, sections: sec, note: 'Full hardware details are available on Windows.' };
  }
  const r = await ps(SCRIPT, { timeout: 60000 });
  if (!r.ok) return { ok: false, error: r.error };
  let j; try { j = JSON.parse(r.out); } catch (e) { return { ok: false, error: 'Could not read system details' }; }
  const up = j.boot ? (Date.now() - new Date(j.boot).getTime()) / 1000 : os.uptime();
  sec.push({ t: 'System', rows: [['Computer', host.name], ['Windows', (j.os || '') + ' (build ' + j.build + ')'], ['Architecture', j.arch], ['Motherboard', (j.board || '').trim()], ['BIOS', j.bios], ['Uptime', fmtUp(up)]] });
  sec.push({ t: 'Processor', rows: [['Model', j.cpu], ['Cores / threads', j.cores + ' / ' + j.threads], ['Base clock', (j.mhz / 1000).toFixed(2) + ' GHz']] });
  const ram = arr(j.ram), tot = ram.reduce((a, x) => a + (x.gb || 0), 0) || Math.round(os.totalmem() / 2 ** 30);
  sec.push({ t: 'Memory', rows: [['Installed', tot + ' GB'], ['Modules', ram.length ? ram.map((x) => x.gb + ' GB ' + (x.mhz ? x.mhz + ' MHz' : '')).join('  +  ') : ''], ['In use now', ((os.totalmem() - os.freemem()) / 2 ** 30).toFixed(1) + ' GB']] });
  arr(j.gpu).forEach((g, i) => sec.push({ t: arr(j.gpu).length > 1 ? 'Graphics ' + (i + 1) : 'Graphics', rows: [['Card', g.name], ['Driver', g.driver], ['Display', g.w ? g.w + ' x ' + g.h + ' @ ' + g.hz + ' Hz' : '']] }));
  sec.push({ t: 'Storage', rows: arr(j.disks).map((d) => [d.name, d.gb + ' GB']) });
  return { ok: true, host, sections: sec.map((s) => ({ t: s.t, rows: s.rows.filter((x) => x[1]) })) };
}
function fmtUp(s) { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return (d ? d + 'd ' : '') + h + 'h ' + m + 'm'; }
module.exports = { details };
