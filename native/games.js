// Game scan (Steam, Epic and installed-program entries) and per-game Windows optimizations.
const { ps, json } = require('./ps');
const { reg: R } = require('./engine');
const engine = require('./engine');

const RULES = {
  'Fortnite': { epic: /^Fortnite$/i, exe: 'FortniteClient-Win64-Shipping.exe' },
  'Rocket League': { epic: /Rocket League/i, steam: 252950, exe: 'RocketLeague.exe' },
  'Dead by Daylight': { steam: 381210, epic: /Dead by Daylight/i, exe: 'DeadByDaylight-Win64-Shipping.exe' },
  'Dota 2': { steam: 570, exe: 'dota2.exe' },
  'Call of Duty: Modern Warfare 4': { name: /Modern Warfare (4|IV)|\bMW4\b/i, exe: 'cod.exe' },
  'Call of Duty: Black Ops 7': { name: /Black Ops 7/i, exe: 'cod.exe' },
  'Call of Duty: Warzone': { name: /Warzone|^Call of Duty$/i, exe: 'cod.exe' },
  'Escape from Tarkov': { prog: /Escape From Tarkov/i, exe: 'EscapeFromTarkov.exe' },
  'Rust': { steam: 252490, exe: 'RustClient.exe' },
  'VALORANT': { prog: /VALORANT/i, dir: 'C:\\Riot Games\\VALORANT', exe: 'VALORANT-Win64-Shipping.exe' },
  'Apex Legends': { steam: 1172470, prog: /Apex Legends/i, epic: /Apex/i, exe: 'r5apex.exe' },
  'Counter-Strike 2': { steam: 730, exe: 'cs2.exe' },
  'Overwatch 2': { steam: 2357570, prog: /^Overwatch/i, exe: 'Overwatch.exe' },
  'Marathon': { name: /^Marathon$/i, exe: 'Marathon.exe' },
  'Marvel Rivals': { steam: 2767030, name: /Marvel Rivals/i, exe: 'Marvel-Win64-Shipping.exe' }
};

const SCAN = `
$o=@{steam=@();epic=@();prog=@()}
$sp=(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath
if($sp){$libs=@($sp);$vdf=Join-Path $sp 'steamapps\\libraryfolders.vdf'
 if(Test-Path $vdf){Select-String -Path $vdf -Pattern '"path"\\s+"([^"]+)"' | ForEach-Object{$libs+=$_.Matches[0].Groups[1].Value.Replace('\\\\','\\')}}
 foreach($l in ($libs|Select-Object -Unique)){$sa=Join-Path $l 'steamapps'
  Get-ChildItem $sa -Filter 'appmanifest_*.acf' -ErrorAction SilentlyContinue | ForEach-Object{$t=Get-Content $_.FullName -Raw
   $n=[regex]::Match($t,'"name"\\s+"([^"]+)"').Groups[1].Value;$d=[regex]::Match($t,'"installdir"\\s+"([^"]+)"').Groups[1].Value;$id=[regex]::Match($t,'"appid"\\s+"(\\d+)"').Groups[1].Value
   $o.steam+=@{name=$n;id=$id;dir=(Join-Path (Join-Path $sa 'common') $d)}}}}
Get-ChildItem 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests' -Filter *.item -ErrorAction SilentlyContinue | ForEach-Object{try{$j=Get-Content $_.FullName -Raw|ConvertFrom-Json;$o.epic+=@{name=$j.DisplayName;dir=$j.InstallLocation}}catch{}}
foreach($k in 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'){
 Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object {$_.DisplayName} | ForEach-Object{$o.prog+=@{name=$_.DisplayName;dir=$_.InstallLocation}}}
ConvertTo-Json -InputObject $o -Depth 4 -Compress`;

async function findExe(dir, exe) {
  if (!dir) return null;
  const r = await ps(`$d='${String(dir).replace(/'/g, "''")}';if(Test-Path $d){(Get-ChildItem -Path $d -Recurse -Depth 7 -Filter '${exe}' -ErrorAction SilentlyContinue|Select-Object -First 1).FullName}`, { timeout: 60000 });
  return r.ok ? (r.out.trim().split(/\r?\n/)[0] || null) : null;
}
async function scan() {
  const r = await ps(SCAN, { timeout: 120000, eap: 'Continue' });
  if (!r.ok) return r;
  const d = json(r, { steam: [], epic: [], prog: [] }) || {};
  const A = (x) => (Array.isArray(x) ? x : x ? [x] : []);
  const steam = A(d.steam), epic = A(d.epic), prog = A(d.prog);
  const out = {};
  for (const name of Object.keys(RULES)) {
    const ru = RULES[name]; let hit = null, launcher = '';
    if (ru.steam) { const s = steam.find((x) => +x.id === ru.steam); if (s) { hit = s.dir; launcher = 'Steam'; } }
    if (!hit && ru.epic) { const e = epic.find((x) => ru.epic.test(x.name || '')); if (e) { hit = e.dir; launcher = 'Epic Games'; } }
    if (!hit && ru.name) { const s = steam.concat(epic, prog).find((x) => ru.name.test(x.name || '')); if (s) { hit = s.dir || ''; launcher = 'Installed'; } }
    if (!hit && ru.prog) { const p = prog.find((x) => ru.prog.test(x.name || '')); if (p) { hit = p.dir || ''; launcher = 'Installed'; } }
    if (!hit && ru.dir) { const t = await ps(`Test-Path '${ru.dir}'`); if (t.ok && /true/i.test(t.out)) { hit = ru.dir; launcher = 'Riot'; } }
    if (hit !== null) { out[name] = { installed: true, dir: hit, launcher, exe: await findExe(hit, ru.exe) }; }
  }
  return { ok: true, games: out };
}

const LAY = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers';
const GPU = 'SOFTWARE\\Microsoft\\DirectX\\UserGpuPreferences';
const IFEO = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\';
function ops(exePath, opt) {
  const exeName = exePath.split('\\').pop(), L = [];
  L.push(R('HKCU', GPU, exePath, 'GpuPreference=2;', 'String'));
  if (opt.fso !== false) L.push(R('HKCU', LAY, exePath, '~ DISABLEDXMAXIMIZEDWINDOWEDMODE', 'String'));
  if (opt.prio !== false) L.push(R('HKLM', IFEO + exeName + '\\PerfOptions', 'CpuPriorityClass', 3));
  L.push(R('HKCU', 'SOFTWARE\\Microsoft\\GameBar', 'AutoGameModeEnabled', 1, 'DWord'));
  L.push(R('HKCU', 'System\\GameConfigStore', 'GameDVR_Enabled', 0));
  L.push(R('HKCU', 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\GameDVR', 'AppCaptureEnabled', 0));
  return L;
}
async function apply(name, exePath, on, opt) {
  if (!exePath) return { ok: false, error: 'Could not find the game executable. Launch the game once, then rescan.' };
  return engine.apply('game:' + name, ops(exePath, opt || {}), !!on);
}
module.exports = { scan, apply, RULES };
