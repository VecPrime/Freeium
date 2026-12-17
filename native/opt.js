// App Optimizer cards: real settings for Edge, Brave, Discord and Spotify.
const { reg: R, cmd: C } = require('./engine');
const engine = require('./engine');
const IFEO = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\';
const jsonEdit = (file, key, valExpr) => `$f=Join-Path $env:APPDATA '${file}';if(-not(Test-Path $f)){throw 'Settings file not found. Open the app once first.'};Stop-Process -Name ${file.split('\\')[0]} -Force -ErrorAction SilentlyContinue;Start-Sleep -Milliseconds 600;$j=Get-Content $f -Raw|ConvertFrom-Json;if($j.PSObject.Properties['${key}']){$j.${key}=${valExpr}}else{$j|Add-Member -NotePropertyName '${key}' -NotePropertyValue ${valExpr}};$j|ConvertTo-Json -Depth 20|Set-Content $f -Encoding UTF8`;
const OPT = {
  'Microsoft Edge Optimization': [R('HKLM', 'SOFTWARE\\Policies\\Microsoft\\Edge', 'StartupBoostEnabled', 0), R('HKLM', 'SOFTWARE\\Policies\\Microsoft\\Edge', 'BackgroundModeEnabled', 0), R('HKLM', 'SOFTWARE\\Policies\\Microsoft\\Edge', 'HardwareAccelerationModeEnabled', 0)],
  'Brave Browser Optimization': [R('HKLM', 'SOFTWARE\\Policies\\BraveSoftware\\Brave', 'HardwareAccelerationModeEnabled', 0), R('HKLM', 'SOFTWARE\\Policies\\BraveSoftware\\Brave', 'BackgroundModeEnabled', 0)],
  'Discord CPU Priority Optimization': [R('HKLM', IFEO + 'Discord.exe\\PerfOptions', 'CpuPriorityClass', 5)],
  'Discord Optimization': [C(jsonEdit('discord\\settings.json', 'enableHardwareAcceleration', '$false'), jsonEdit('discord\\settings.json', 'enableHardwareAcceleration', '$true'), "(Get-Content (Join-Path $env:APPDATA 'discord\\settings.json') -Raw|ConvertFrom-Json).enableHardwareAcceleration -eq $false")],
  'Spotify Optimization': [C("$f=Join-Path $env:APPDATA 'Spotify\\prefs';if(-not(Test-Path $f)){throw 'Spotify settings not found. Open Spotify once first.'};Stop-Process -Name Spotify -Force -ErrorAction SilentlyContinue;Start-Sleep -Milliseconds 600;$l=@(Get-Content $f|Where-Object {$_ -notmatch '^ui\\.hardware_acceleration='});$l+='ui.hardware_acceleration=false';Set-Content $f $l",
    "$f=Join-Path $env:APPDATA 'Spotify\\prefs';if(Test-Path $f){Stop-Process -Name Spotify -Force -ErrorAction SilentlyContinue;Start-Sleep -Milliseconds 600;Set-Content $f @(Get-Content $f|Where-Object {$_ -notmatch '^ui\\.hardware_acceleration='})}",
    "(Select-String -Path (Join-Path $env:APPDATA 'Spotify\\prefs') -Pattern '^ui\\.hardware_acceleration=false' -Quiet)")]
};
const NOTE = { 'Discord Optimization': 'Discord was closed to apply this. Reopen it.', 'Spotify Optimization': 'Spotify was closed to apply this. Reopen it.', 'Microsoft Edge Optimization': 'Restart Edge to apply', 'Brave Browser Optimization': 'Restart Brave to apply' };
module.exports = { OPT, NOTE, state: () => engine.detectAll(Object.fromEntries(Object.entries(OPT).map(([k, v]) => ['opt:' + k, v]))), set: (name, on) => OPT[name] ? engine.apply('opt:' + name, OPT[name], on).then((r) => Object.assign(r, { note: on ? NOTE[name] || '' : '' })) : { ok: false, error: 'Unknown optimization' } };
