// Resources tab, disk cleanup, debloat scan/remove and Windows services.
const os = require('os');
const { ps, stream, q, json } = require('./ps');
const engine = require('./engine');
const { svc } = engine;

// ---- Shortcuts ----
const SHORT = {
  'Go to BIOS': { cmd: 'shutdown.exe /r /fw /t 5', confirm: 'Restart this PC into BIOS/UEFI setup now? Save your work first.' },
  'Open Disk Manager': { cmd: 'Start-Process diskmgmt.msc' },
  'Open Reset This PC': { cmd: 'Start-Process ms-settings:recovery' },
  'Open Bitlocker Settings': { cmd: 'Start-Process control.exe -ArgumentList "/name Microsoft.BitLockerDriveEncryption"' },
  'Open System Configuration': { cmd: 'Start-Process msconfig.exe' },
  'Open System Information': { cmd: 'Start-Process msinfo32.exe' }
};
async function shortcut(name) { const s = SHORT[name]; if (!s) return { ok: false, error: 'Unknown shortcut' }; const r = await ps(s.cmd); return r.ok ? { ok: true } : r; }

// ---- Downloads (official pages) ----
const LINKS = {
  'Latest Nvidia Driver': 'https://www.nvidia.com/Download/index.aspx', 'Latest AMD Driver': 'https://www.amd.com/en/support/download/drivers.html',
  'Autoruns': 'https://learn.microsoft.com/sysinternals/downloads/autoruns', 'MSI Afterburner': 'https://www.msi.com/Landing/afterburner/graphics-cards',
  'HWInfo': 'https://www.hwinfo.com/download/', 'Prime95': 'https://www.mersenne.org/download/', 'WhoCrashed': 'https://www.resplendence.com/whocrashed',
  'Gaming Repair Tool': 'https://www.bing.com/search?q=Microsoft+Gaming+Repair+Tool+download', 'Display Driver Uninstaller': 'https://www.wagnardsoft.com/display-driver-uninstaller-DDU-',
  'Onboard Memory Manager': 'https://www.bing.com/search?q=Onboard+Memory+Manager+download', 'Rufus': 'https://rufus.ie/'
};

// ---- Automation ----
async function gpuInfo() {
  const r = await ps("$g=@(Get-CimInstance Win32_VideoController|ForEach-Object{[pscustomobject]@{name=$_.Name;ver=$_.DriverVersion;vendor=$_.AdapterCompatibility}});ConvertTo-Json -InputObject $g -Compress");
  return json(r, []) || [];
}
async function automation(i, emit) {
  const say = (line) => emit && emit('auto:line', { i, line });
  if (i === 0) {
    say('Detecting your graphics card...');
    const g = (await gpuInfo()).filter((x) => !/Microsoft|Basic/i.test(x.name || ''));
    if (!g.length) return { ok: false, error: 'No graphics card was detected.' };
    const main = g[0], nv = /nvidia/i.test(main.name), amd = /amd|radeon/i.test(main.name + main.vendor);
    say(main.name + ' - driver ' + main.ver);
    say('Creating a restore point first...');
    const rp = await require('./restore').create('Before GPU driver update', {});
    if (!rp.ok) say('Restore point skipped: ' + rp.error);
    return { ok: true, msg: 'Opened the official driver page', open: nv ? LINKS['Latest Nvidia Driver'] : amd ? LINKS['Latest AMD Driver'] : 'https://www.intel.com/content/www/us/en/download-center/home.html', gpu: main };
  }
  if (i === 1) {
    const L = ['Microsoft.VCRedist.2005.x86', 'Microsoft.VCRedist.2005.x64', 'Microsoft.VCRedist.2008.x86', 'Microsoft.VCRedist.2008.x64', 'Microsoft.VCRedist.2010.x86', 'Microsoft.VCRedist.2010.x64', 'Microsoft.VCRedist.2012.x86', 'Microsoft.VCRedist.2012.x64', 'Microsoft.VCRedist.2013.x86', 'Microsoft.VCRedist.2013.x64', 'Microsoft.VCRedist.2015+.x86', 'Microsoft.VCRedist.2015+.x64', 'Microsoft.DirectX', 'Microsoft.DotNet.DesktopRuntime.8'];
    let n = 0;
    for (const id of L) {
      say('Installing ' + id.replace('Microsoft.', '') + ' (' + (++n) + '/' + L.length + ')');
      await stream(`winget install --id ${q(id)} -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity`, () => {});
    }
    return { ok: true, msg: 'Runtimes installed or already up to date' };
  }
  if (i === 2) {
    const steps = [['Checking the disk (ChkDsk)', 'chkdsk $env:SystemDrive /scan'], ['Verifying system files (SFC)', 'sfc /scannow'], ['Repairing the Windows image (DISM)', 'DISM /Online /Cleanup-Image /RestoreHealth /NoRestart']];
    let bad = 0;
    for (const [t, c] of steps) {
      say(t + '...');
      const r = await stream(`${c} | ForEach-Object { ($_ -replace [char]0,'').Trim() } | Where-Object { $_ }`, (l) => { if (/\d+%|verification|found|repair|complete|error|corrupt/i.test(l)) say(t + ': ' + l.slice(0, 70)); });
      if (!r.ok) bad++;
    }
    return bad ? { ok: true, msg: 'Scan finished with warnings. See CBS.log for details.' } : { ok: true, msg: 'No integrity problems found or all were repaired' };
  }
  return { ok: false, error: 'Unknown automation' };
}

// ---- Disk cleanup ----
// Each category measures what it deletes, so the freed total is real.
const CLEAN = [
  ['User temp files', ['$env:TEMP', '$env:LOCALAPPDATA+"\\Temp"']],
  ['Windows temp files', ['$env:SystemRoot+"\\Temp"']],
  ['Windows Update leftovers', ['$env:SystemRoot+"\\SoftwareDistribution\\Download"'], 'wuauserv'],
  ['Delivery Optimization cache', ['$env:SystemRoot+"\\ServiceProfiles\\NetworkService\\AppData\\Local\\Microsoft\\Windows\\DeliveryOptimization\\Cache"']],
  ['Error reports and crash dumps', ['$env:ProgramData+"\\Microsoft\\Windows\\WER"', '$env:LOCALAPPDATA+"\\CrashDumps"', '$env:LOCALAPPDATA+"\\Microsoft\\Windows\\WER"', '$env:SystemRoot+"\\Minidump"']],
  ['Thumbnail and icon cache', ['$env:LOCALAPPDATA+"\\Microsoft\\Windows\\Explorer"'], null, 'thumbcache_*.db,iconcache_*.db'],
  ['Shader caches', ['$env:LOCALAPPDATA+"\\D3DSCache"', '$env:LOCALAPPDATA+"\\NVIDIA\\DXCache"', '$env:LOCALAPPDATA+"\\NVIDIA\\GLCache"', '$env:LOCALAPPDATA+"\\AMD\\DxCache"']],
  ['Browser caches', ['$env:LOCALAPPDATA+"\\Google\\Chrome\\User Data\\Default\\Cache"', '$env:LOCALAPPDATA+"\\Google\\Chrome\\User Data\\Default\\Code Cache"', '$env:LOCALAPPDATA+"\\Microsoft\\Edge\\User Data\\Default\\Cache"', '$env:LOCALAPPDATA+"\\Microsoft\\Edge\\User Data\\Default\\Code Cache"', '$env:LOCALAPPDATA+"\\BraveSoftware\\Brave-Browser\\User Data\\Default\\Cache"']],
  ['Recycle Bin', null],
];
async function cleanup(emit) {
  const say = (d) => emit && emit('clean:step', d);
  const out = []; let total = 0;
  for (let i = 0; i < CLEAN.length; i++) {
    const [label, dirs, svc, filt] = CLEAN[i];
    say({ i, n: CLEAN.length, label, state: 'start', freed: total });
    let script;
    if (!dirs) {
      script = `$b=0;try{$sh=New-Object -ComObject Shell.Application;$rb=$sh.NameSpace(10);foreach($x in $rb.Items()){$b+=[int64]$x.Size}}catch{};try{Clear-RecycleBin -Force -ErrorAction SilentlyContinue}catch{};Write-Output ('FREED:'+$b)`;
    } else {
      const paths = dirs.join(',');
      const stop = svc ? `Stop-Service ${svc} -Force -ErrorAction SilentlyContinue;` : '';
      const start = svc ? `Start-Service ${svc} -ErrorAction SilentlyContinue;` : '';
      const filter = filt ? `$f='${filt}'.Split(',');` : `$f=$null;`;
      script = `${stop}$freed=0;foreach($d in @(${paths})){if(-not(Test-Path $d)){continue};${filter}$items=if($f){Get-ChildItem $d -Force -File -Include $f -ErrorAction SilentlyContinue}else{Get-ChildItem $d -Force -ErrorAction SilentlyContinue};foreach($it in $items){$sz=0;if($it.PSIsContainer){$sz=(Get-ChildItem $it.FullName -Recurse -Force -File -ErrorAction SilentlyContinue|Measure-Object Length -Sum).Sum}else{$sz=$it.Length};Remove-Item $it.FullName -Recurse -Force -ErrorAction SilentlyContinue;if(-not(Test-Path $it.FullName)){$freed+=[int64]$sz}}};${start}Write-Output ('FREED:'+$freed)`;
    }
    const r = await ps(script, { timeout: 300000, eap: 'Continue' });
    const f = r.ok ? +((r.out.match(/FREED:(\d+)/) || [])[1] || 0) : 0;
    total += f; out.push({ label, freed: f });
    say({ i, n: CLEAN.length, label, state: 'done', freed: total, step: f });
  }
  return { ok: true, freed: total, items: out };
}

// ---- Debloat ----
const BLOAT_APPX = /Clipchamp|BingNews|BingWeather|BingSearch|SolitaireCollection|GetHelp|Getstarted|WindowsFeedbackHub|ZuneMusic|ZuneVideo|MicrosoftOfficeHub|People|SkypeApp|MixedReality|3DBuilder|Microsoft3DViewer|OneConnect|MicrosoftTeams|Todos|PowerAutomate|Office\.Sway|WindowsMaps|YourPhone|Disney|Spotify|TikTok|Instagram|Facebook|LinkedIn|Netflix|CandyCrush|king\.com/i;
const BLOAT_PROG = /McAfee|Norton|WildTangent|Candy Crush|Booking\.com|Amazon (Assistant|Browser)|Dropbox (Promotion|Offer)|ExpressVPN|AVG |Avast|CyberLink|Cortana|PremiereCopilot|Xbox Game Bar Plugin/i;
const col = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return 'hsl(' + h + ',38%,32%)'; };
const fmt = (b) => (b > 0 ? (b >= 2 ** 30 ? (b / 2 ** 30).toFixed(2) + ' GB' : Math.max(1, Math.round(b / 2 ** 20)) + ' MB') : 'N/A');

// Pull each program's own icon (from its exe, or the Store app's logo) as a small PNG data URI.
async function debIcons(progs, appx) {
  const items = [];
  progs.forEach((p, i) => items.push({ k: 'p', i, icon: p.icon || '', loc: p.loc || '', un: p.un || '' }));
  appx.forEach((p, i) => items.push({ k: 'a', i, loc: p.loc || '' }));
  const fs = require('fs'), os = require('os'), path = require('path');
  const f = path.join(os.tmpdir(), 'freeium-ic-in.json');
  try { fs.writeFileSync(f, JSON.stringify(items)); } catch (e) { return {}; }
  const r = await ps(`Add-Type -AssemblyName System.Drawing
$in=Get-Content -Raw '${f.replace(/\\/g, '\\\\')}'|ConvertFrom-Json;$res=@{}
foreach($x in $in){try{$png=$null
if($x.k -eq 'p'){$exe=$null;$ic=[string]$x.icon;if($ic){$ic=$ic.Trim('"');$ic=($ic -replace ',-?\\d+$','').Trim('"');$ic=[Environment]::ExpandEnvironmentVariables($ic);if(Test-Path -LiteralPath $ic -PathType Leaf){$exe=$ic}}
if(-not $exe -and $x.loc -and (Test-Path -LiteralPath $x.loc)){$g=Get-ChildItem -LiteralPath $x.loc -Filter *.exe -File -ErrorAction SilentlyContinue|Where-Object{$_.Name -notmatch 'unins|uninst|setup|update|crash|helper'}|Sort-Object Length -Descending|Select-Object -First 1;if($g){$exe=$g.FullName}}
if(-not $exe -and $x.un){if(([string]$x.un) -match '"?([A-Za-z]:\\\\[^"]+?\\.exe)'){$u=$matches[1];if($u -notmatch 'unins|msiexec'){$exe=$u}}}
if($exe){$ico=[System.Drawing.Icon]::ExtractAssociatedIcon($exe);if($ico){$bm=$ico.ToBitmap();$ms=New-Object IO.MemoryStream;$bm.Save($ms,[Drawing.Imaging.ImageFormat]::Png);$png=[Convert]::ToBase64String($ms.ToArray())}}}
else{$a=Join-Path $x.loc 'Assets';if(Test-Path -LiteralPath $a){$g=Get-ChildItem -LiteralPath $a -Filter *.png -File -ErrorAction SilentlyContinue|Where-Object{$_.Name -match 'Square44|StoreLogo|Square150|Logo'}|Sort-Object @{e={if($_.Name -match 'targetsize-(48|44|32|64|256)'){0}else{1}}},Length|Select-Object -First 1;if($g -and $g.Length -lt 200000){$png=[Convert]::ToBase64String([IO.File]::ReadAllBytes($g.FullName))}}}
if($png){$res[$x.k+$x.i]=$png}}catch{}}
ConvertTo-Json -InputObject $res -Compress`, { timeout: 120000, eap: 'Continue' });
  try { fs.unlinkSync(f); } catch (e) {}
  return r.ok ? json(r, {}) || {} : {};
}

async function debScan() {
  const r = await ps(`$o=@{prog=@();appx=@()}
$seen=@{}
foreach($k in 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'){
 Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object {$_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName -and $_.DisplayName -notmatch '^(Update for|Security Update|Hotfix|Microsoft Visual C\\+\\+|Microsoft Windows Desktop Runtime)' -and ($_.QuietUninstallString -or $_.UninstallString)} | ForEach-Object{
  if(-not $seen[$_.DisplayName]){$seen[$_.DisplayName]=1;$o.prog+=@{name=$_.DisplayName;ver=$_.DisplayVersion;kb=[int64]($_.EstimatedSize);date=$_.InstallDate;quiet=$_.QuietUninstallString;un=$_.UninstallString;icon=$_.DisplayIcon;loc=$_.InstallLocation}}}}
Get-AppxPackage -ErrorAction SilentlyContinue | Where-Object {-not $_.IsFramework -and -not $_.NonRemovable -and $_.SignatureKind -eq 'Store' -and $_.InstallLocation} | ForEach-Object{
 $sz=0;try{foreach($f in [IO.Directory]::EnumerateFiles($_.InstallLocation,'*',[IO.SearchOption]::AllDirectories)){$sz+=([IO.FileInfo]$f).Length}}catch{}
 $o.appx+=@{name=$_.Name;ver=[string]$_.Version;size=$sz;full=$_.PackageFullName;loc=$_.InstallLocation}}
ConvertTo-Json -InputObject $o -Depth 4 -Compress`, { timeout: 240000, eap: 'Continue' });
  if (!r.ok) return r;
  const d = json(r, { prog: [], appx: [] }) || {}, A = (x) => (Array.isArray(x) ? x : x ? [x] : []);
  const IC = await debIcons(A(d.prog), A(d.appx)).catch(() => ({}));
  const dd = (s) => (s && /^\d{8}$/.test(s) ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6) : 'Unknown');
  const D = A(d.prog).map((p, i) => [p.name, p.ver || '', p.kb > 0 ? fmt(p.kb * 1024) : 'N/A', dd(p.date), col(p.name), (p.name || '?')[0].toUpperCase(), BLOAT_PROG.test(p.name) ? 1 : 0, { k: 'prog', quiet: p.quiet || '', un: p.un || '', ico: IC['p' + i] ? 'data:image/png;base64,' + IC['p' + i] : '' }]);
  const S = A(d.appx).map((p, i) => { const nice = p.name.replace(/^Microsoft\./, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\./g, ' '); return [nice, p.ver, fmt(p.size), 'Unknown', col(p.name), nice[0].toUpperCase(), BLOAT_APPX.test(p.name) ? 1 : 0, { k: 'appx', full: p.full, id: p.name, ico: IC['a' + i] ? 'data:image/png;base64,' + IC['a' + i] : '' }]; });
  return { ok: true, D, S };
}
async function debRemove(items) {
  const out = {};
  for (const it of items) {
    const x = it.x || {};
    let r;
    if (x.k === 'appx') r = await ps(`Get-AppxPackage -Name ${q(x.id)} -AllUsers -ErrorAction SilentlyContinue|Remove-AppxPackage -AllUsers -ErrorAction Stop`, { timeout: 180000 });
    else if (x.quiet) r = await stream(`cmd /c ${x.quiet}`, () => {}, { timeout: 900000 });
    else if (/msiexec/i.test(x.un || '') && /\{[0-9A-F-]{36}\}/i.test(x.un)) r = await stream(`msiexec /x ${(x.un.match(/\{[0-9A-F-]{36}\}/i) || [])[0]} /qn /norestart`, () => {}, { timeout: 900000 });
    else if (x.un) r = await stream(`cmd /c ${x.un}`, () => {}, { timeout: 900000 });
    else r = { ok: false, error: 'No uninstaller found' };
    out[it.n] = r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  return { ok: true, results: out };
}

// ---- Services (one id per item, uses the same backup/restore engine) ----
async function serviceSet(id, names, on) { return engine.apply('svc:' + id, names.map((n) => svc(n)), !!on); }
async function serviceState(defs) { const m = {}; Object.keys(defs).forEach((k) => { m[k] = defs[k].map((n) => svc(n)); }); return engine.detectAll(Object.fromEntries(Object.entries(m).map(([k, v]) => ['svc:' + k, v]))); }
module.exports = { shortcut, LINKS, automation, cleanup, debScan, debRemove, serviceSet, serviceState, gpuInfo };
