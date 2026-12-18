// App Optimizer cards: real settings for Edge, Brave, Discord and Spotify.
const { reg: R, cmd: C } = require('./engine');
const engine = require('./engine');
const IFEO = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\';
const jsonEdit = (file, key, valExpr) => `$f=Join-Path $env:APPDATA '${file}';if(-not(Test-Path $f)){throw 'Settings file not found. Open the app once first.'};Stop-Process -Name ${file.split('\\')[0]} -Force -ErrorAction SilentlyContinue;Start-Sleep -Milliseconds 600;$j=[IO.File]::ReadAllText($f)|ConvertFrom-Json;if($j.PSObject.Properties['${key}']){$j.${key}=${valExpr}}else{$j|Add-Member -NotePropertyName '${key}' -NotePropertyValue ${valExpr}};[IO.File]::WriteAllText($f,($j|ConvertTo-Json -Depth 20),(New-Object Text.UTF8Encoding $false))`;
const OPT = {
  'Microsoft Edge Optimization': [R('HKLM', 'SOFTWARE\\Policies\\Microsoft\\Edge', 'StartupBoostEnabled', 0), R('HKLM', 'SOFTWARE\\Policies\\Microsoft\\Edge', 'BackgroundModeEnabled', 0)],
  'Brave Browser Optimization': [R('HKLM', 'SOFTWARE\\Policies\\BraveSoftware\\Brave', 'BackgroundModeEnabled', 0)],
  'Discord CPU Priority Optimization': [R('HKLM', IFEO + 'Discord.exe\\PerfOptions', 'CpuPriorityClass', 5)],
  'Discord Optimization': [C(jsonEdit('discord\\settings.json', 'enableHardwareAcceleration', '$false'), jsonEdit('discord\\settings.json', 'enableHardwareAcceleration', '$true'), "(Get-Content (Join-Path $env:APPDATA 'discord\\settings.json') -Raw|ConvertFrom-Json).enableHardwareAcceleration -eq $false")],
  'Spotify Optimization': [C("$f=Join-Path $env:APPDATA 'Spotify\\prefs';if(-not(Test-Path $f)){throw 'Spotify settings not found. Open Spotify once first.'};Stop-Process -Name Spotify -Force -ErrorAction SilentlyContinue;Start-Sleep -Milliseconds 600;$l=@([IO.File]::ReadAllLines($f)|Where-Object {$_ -notmatch '^ui\\.hardware_acceleration='});$l+='ui.hardware_acceleration=false';[IO.File]::WriteAllLines($f,[string[]]$l,(New-Object Text.UTF8Encoding $false))",
    "$f=Join-Path $env:APPDATA 'Spotify\\prefs';if(Test-Path $f){Stop-Process -Name Spotify -Force -ErrorAction SilentlyContinue;Start-Sleep -Milliseconds 600;[IO.File]::WriteAllLines($f,[string[]]@([IO.File]::ReadAllLines($f)|Where-Object {$_ -notmatch '^ui\\.hardware_acceleration='}),(New-Object Text.UTF8Encoding $false))}",
    "(Select-String -Path (Join-Path $env:APPDATA 'Spotify\\prefs') -Pattern '^ui\\.hardware_acceleration=false' -Quiet)")]
};
const NOTE = { 'Discord Optimization': 'Discord was closed to apply this. Reopen it.', 'Spotify Optimization': 'Spotify was closed to apply this. Reopen it.', 'Microsoft Edge Optimization': 'Restart Edge to apply', 'Brave Browser Optimization': 'Restart Brave to apply' };
module.exports = { OPT, NOTE, state: () => engine.detectAll(Object.fromEntries(Object.entries(OPT).map(([k, v]) => ['opt:' + k, v]))), set: (name, on) => OPT[name] ? engine.apply('opt:' + name, OPT[name], on).then((r) => Object.assign(r, { note: on ? NOTE[name] || '' : '' })) : { ok: false, error: 'Unknown optimization' } };
