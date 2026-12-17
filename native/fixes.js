// The Fixes tab. Each fix is a PowerShell script; output lines are streamed back as progress.
const { stream } = require('./ps');
const svcFix = (list) => list.map(([n, t]) => `if(Get-Service -Name '${n}' -ErrorAction SilentlyContinue){Set-Service -Name '${n}' -StartupType ${t} -ErrorAction SilentlyContinue}`).join(';');

const FIXES = {
  'Vanguard: Control Flow Guard': "Set-ProcessMitigation -System -Enable CFG;Write-Output 'Control Flow Guard enabled system-wide'",
  'Vanguard: Memory Integrity': "$p='HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity';if(-not(Test-Path $p)){New-Item -Path $p -Force|Out-Null};Set-ItemProperty -Path $p -Name Enabled -Value 1 -Type DWord;Write-Output 'Memory Integrity enabled. Restart Windows to finish.'",
  'NVIDIA Panel Without Store': "$c=@('C:\\Program Files\\NVIDIA Corporation\\Control Panel Client\\nvcplui.exe')+(Get-ChildItem 'C:\\Windows\\System32\\DriverStore\\FileRepository' -Recurse -Filter nvcplui.exe -ErrorAction SilentlyContinue|ForEach-Object FullName);$f=$c|Where-Object {Test-Path $_}|Select-Object -First 1;if(-not $f){Write-Output 'NVIDIA Control Panel was not found. Install the NVIDIA driver first.';exit 3};Start-Process $f;Write-Output 'Opened NVIDIA Control Panel'",
  'Wi-Fi Service Repair': svcFix([['WlanSvc', 'Automatic'], ['WinHttpAutoProxySvc', 'Manual'], ['Dhcp', 'Automatic'], ['NlaSvc', 'Automatic'], ['netprofm', 'Manual']]) + ";Start-Service WlanSvc -ErrorAction SilentlyContinue;Start-Service Dhcp -ErrorAction SilentlyContinue;Write-Output 'Wi-Fi and network services reset'",
  'Bluetooth Service Repair': svcFix([['bthserv', 'Manual'], ['BthAvctpSvc', 'Manual'], ['BTAGService', 'Manual'], ['DeviceAssociationService', 'Manual']]) + ";Start-Service bthserv -ErrorAction SilentlyContinue;Write-Output 'Bluetooth services reset'",
  'Installer Error 2502/2503': "foreach($d in @($env:TEMP,'C:\\Windows\\Temp')){if(-not(Test-Path $d)){New-Item -ItemType Directory -Path $d -Force|Out-Null}};icacls 'C:\\Windows\\Temp' /grant 'SYSTEM:(OI)(CI)F' 'Administrators:(OI)(CI)F' /T /C|Out-Null;if(Test-Path 'C:\\Windows\\Installer'){icacls 'C:\\Windows\\Installer' /grant 'SYSTEM:(OI)(CI)F' 'Administrators:(OI)(CI)F'|Out-Null};Restart-Service msiserver -ErrorAction SilentlyContinue;Write-Output 'Temp folders and installer permissions repaired'",
  'Store & Update Repair': svcFix([['wuauserv', 'Manual'], ['bits', 'Manual'], ['cryptsvc', 'Automatic'], ['UsoSvc', 'Automatic'], ['DoSvc', 'Automatic'], ['ClipSVC', 'Manual'], ['InstallService', 'Manual'], ['XblAuthManager', 'Manual'], ['XblGameSave', 'Manual'], ['XboxNetApiSvc', 'Manual'], ['GamingServices', 'Manual']])
    + ";$k='HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate';foreach($n in 'NoAutoUpdate','DisableWindowsUpdateAccess','UseWUServer','WUServer','WUStatusServer'){Remove-ItemProperty -Path $k -Name $n -ErrorAction SilentlyContinue;Remove-ItemProperty -Path ($k+'\\AU') -Name $n -ErrorAction SilentlyContinue}"
    + ";Stop-Service wuauserv,bits -Force -ErrorAction SilentlyContinue;$sd='C:\\Windows\\SoftwareDistribution';if(Test-Path ($sd+'.bak')){Remove-Item ($sd+'.bak') -Recurse -Force -ErrorAction SilentlyContinue};if(Test-Path $sd){Rename-Item $sd ($sd+'.bak') -ErrorAction SilentlyContinue};Start-Service bits,wuauserv -ErrorAction SilentlyContinue;Start-Process wsreset.exe -WindowStyle Hidden;Write-Output 'Store, Windows Update and Xbox services reset'",
  'Power Settings Will Not Open': svcFix([['SensrSvc', 'Manual'], ['SensorService', 'Manual'], ['SensorDataService', 'Manual']]) + ";Write-Output 'Sensor services reset to Manual'",
  'Restore Defender UI': "Get-AppxPackage -AllUsers Microsoft.SecHealthUI|ForEach-Object{try{Add-AppxPackage -Register -DisableDevelopmentMode (Join-Path $_.InstallLocation 'AppXManifest.xml')}catch{Write-Output $_.Exception.Message}};Set-Service wscsvc -StartupType Automatic -ErrorAction SilentlyContinue;Start-Service wscsvc -ErrorAction SilentlyContinue;Write-Output 'Windows Security app re-registered'"
};
async function run(name, emit) {
  const s = FIXES[name];
  if (!s) return { ok: false, error: 'Unknown fix' };
  let last = '';
  const r = await stream(s, (l) => { last = l; emit && emit('fix:line', { name, line: l }); });
  return r.ok ? { ok: true, msg: last } : { ok: false, error: last || r.error };
}
module.exports = { run, FIXES };
