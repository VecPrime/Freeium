// Extra tweak pages: Privacy, Power, Mitigations, Advanced (gaming/responsiveness), NVIDIA, Radeon.
// Same engine as General: every toggle lists the exact registry values / services / commands it touches.
const { reg: R, svc: S, cmd: C } = require('./engine');
const LM = 'HKLM', CU = 'HKCU';
const POL = 'SOFTWARE\\Policies\\Microsoft\\Windows';
const CV = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion';
const PMM = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management';
const CLS = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-9fc1-08002be10318}';
const cons = (a, k, n, v) => R(LM, CV + '\\CapabilityAccessManager\\ConsentStore\\' + k, 'Value', 'Deny', 'String', 'Allow');

// A DWord/binary value on every display adapter of one vendor.
const vendor = { nv: 'NVIDIA', amd: 'Advanced Micro|AMD' };
const adapters = (v) => `Get-ChildItem '${CLS}' -ErrorAction SilentlyContinue|Where-Object{$_.PSChildName -match '^\\d{4}$' -and ((Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).ProviderName -match '${vendor[v]}')}`;
const gpu = (v, name, val) => C(
  `${adapters(v)}|ForEach-Object{Set-ItemProperty $_.PSPath '${name}' ${val} -Type DWord -Force}`,
  `${adapters(v)}|ForEach-Object{Remove-ItemProperty $_.PSPath '${name}' -ErrorAction SilentlyContinue}`,
  `$k=@(${adapters(v)});($k.Count -gt 0) -and -not @($k|Where-Object{(Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).'${name}' -ne ${val}}).Count`);
const bin = (name, bytes) => C(
  `${adapters('amd')}|ForEach-Object{$u=$_.PSPath+'\\UMD';if(-not(Test-Path $u)){New-Item $u -Force|Out-Null};Set-ItemProperty $u '${name}' ([byte[]](${bytes})) -Type Binary -Force}`,
  `${adapters('amd')}|ForEach-Object{Remove-ItemProperty ($_.PSPath+'\\UMD') '${name}' -ErrorAction SilentlyContinue}`,
  `$k=@(${adapters('amd')});($k.Count -gt 0) -and -not @($k|Where-Object{((Get-ItemProperty ($_.PSPath+'\\UMD') -ErrorAction SilentlyContinue).'${name}' -join ',') -ne '${bytes.replace(/0x/g, '').split(',').map((x) => parseInt(x, 16)).join(',')}'}).Count`);
// A value that already exists under each device's "Device Parameters" key (USB / storage). Only touches keys that have it.
const dev = (root, sub, name, onv, offv) => {
  const find = `Get-ChildItem '${root}' -Recurse -ErrorAction SilentlyContinue|Where-Object{$_.PSChildName -eq '${sub}'}|Where-Object{$null -ne (Get-ItemProperty $_.PSPath -Name '${name}' -ErrorAction SilentlyContinue)}`;
  return C(`${find}|ForEach-Object{Set-ItemProperty $_.PSPath '${name}' ${onv} -Type DWord -ErrorAction SilentlyContinue}`,
    `${find}|ForEach-Object{Set-ItemProperty $_.PSPath '${name}' ${offv} -Type DWord -ErrorAction SilentlyContinue}`,
    `$k=@(${find});($k.Count -gt 0) -and -not @($k|Where-Object{(Get-ItemProperty $_.PSPath).'${name}' -ne ${onv}}).Count`);
};
const bits = (bit) => C(
  `$p='${PMM}';$c=(Get-ItemProperty $p -ErrorAction SilentlyContinue).FeatureSettingsOverride;if($null -eq $c){$c=0};Set-ItemProperty $p FeatureSettingsOverride ($c -bor ${bit}) -Type DWord;Set-ItemProperty $p FeatureSettingsOverrideMask 3 -Type DWord`,
  `$p='${PMM}';$c=(Get-ItemProperty $p -ErrorAction SilentlyContinue).FeatureSettingsOverride;if($null -eq $c){$c=0};Set-ItemProperty $p FeatureSettingsOverride ($c -band (-bnot ${bit})) -Type DWord`,
  `((Get-ItemProperty '${PMM}' -ErrorAction SilentlyContinue).FeatureSettingsOverride -band ${bit}) -eq ${bit}`);
const bcd = (key, on, off, word) => C(`bcdedit /set ${key} ${on}|Out-Null`, off ? `bcdedit /set ${key} ${off}|Out-Null` : `bcdedit /deletevalue ${key}|Out-Null`, `(bcdedit /enum '{current}') -match '${key}\\s+${word || on}'`);
const pc = (guid, onv, offv) => { const t = `SCHEME_CURRENT SUB_DISK ${guid}`; return C(`powercfg /setacvalueindex ${t} ${onv};powercfg /setdcvalueindex ${t} ${onv};powercfg /setactive SCHEME_CURRENT`, `powercfg /setacvalueindex ${t} ${offv};powercfg /setdcvalueindex ${t} ${offv};powercfg /setactive SCHEME_CURRENT`, `(powercfg /query SCHEME_CURRENT SUB_DISK ${guid}) -match 'Current AC Power Setting Index: 0x0+${onv}\\b'`); };

// I(id, name, description, ops, flags) flags: w = changes security, x = experimental on some systems
const I = (n, d, ops, f) => Object.assign({ n, d, ops }, f || {});
const MORE = {
  Mitigations: [
    ['CPU side-channel protections', [
      I('Relax Spectre protection', 'Turns off the Spectre variant 2 kernel mitigation. Speeds up system calls and context switches, mostly on older CPUs. Newer CPUs handle it in hardware, so there is little to gain.', [bits(1)], { w: 1 }),
      I('Relax Meltdown protection', 'Turns off the page-table swap Windows does on every kernel entry. Only affects Intel CPUs that were vulnerable; AMD CPUs were never affected.', [bits(2)], { w: 1 })]],
    ['App protection', [
      I('SmartScreen off', 'Stops the reputation check Windows does before running a program. Faster first launch, but you lose the "unrecognized app" warning.', [R(LM, POL + '\\System', 'EnableSmartScreen', 0), R(LM, CV + '\\Explorer', 'SmartScreenEnabled', 'Off', 'String', 'Warn')], { w: 1 }),
      I('Downloaded-file warning off', 'Stops Windows tagging downloads as "from the internet", so Office and Explorer stop asking "are you sure". Removes one layer of friction against malicious files.', [R(CU, CV + '\\Policies\\Attachments', 'SaveZoneInformation', 1)], { w: 1 })]],
    ['Virtualization security', [
      I('Memory Integrity off (HVCI)', 'Turns off hypervisor-enforced code integrity. Frees the CPU time spent verifying every kernel driver call.', [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity', 'Enabled', 0)], { w: 1 }),
      I('Virtualization-based security off', 'Turns off the VBS hypervisor that Credential Guard and Memory Integrity rely on.', [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\DeviceGuard', 'EnableVirtualizationBasedSecurity', 0)], { w: 1 }),
      I('Hypervisor launch off', 'Stops the Hyper-V hypervisor loading at boot, the layer VBS and Memory Integrity run on. Also breaks WSL 2 and Windows Sandbox.', [bcd('hypervisorlaunchtype', 'off', 'auto', 'Off')], { w: 1 }),
      I('Secure Mode launch off', 'Stops the Virtual Secure Mode hypervisor starting at boot.', [bcd('vsmlaunchtype', 'Off', 'Auto', 'Off')], { w: 1 })]],
    ['App compatibility', [
      I('Fault Tolerant Heap off', 'Turns off the shim layer Windows wraps around processes that crash repeatedly.', [R(LM, 'SOFTWARE\\Microsoft\\FTH', 'Enabled', 0, 'DWord', 1)])]]],
  Power: [
    ['General', [
      I('Fast Startup off', 'Shuts Windows down fully instead of hibernating the kernel, which avoids cross-boot driver and update problems.', [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power', 'HiberbootEnabled', 0, 'DWord', 1)]),
      I('Power throttling off', 'Stops Windows slowing CPU clocks for background apps. More responsive, slightly higher power use.', [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling', 'PowerThrottlingOff', 1)]),
      I('Steady kernel tick', 'Makes the kernel timer fire at a fixed rate instead of skipping ticks while idle.', [bcd('disabledynamictick', 'yes')])]],
    ['Advanced', [
      I('Disk request batching off', 'Stops Windows batching disk requests. Lower latency, a little more power.', [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power', 'CoalescingTimerInterval', 0, 'DWord', 0)], { x: 1 }),
      I('Timer batching off', 'Stops Windows grouping timer callbacks so timers fire on schedule, at the cost of more wakeups.', [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Kernel', 'CoalescingTimerInterval', 0, 'DWord', 0)], { x: 1 })]],
    ['USB', [
      I('USB enhanced power management off', 'Stops the USB controller aggressively idling devices.', [dev('HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\USB', 'Device Parameters', 'EnhancedPowerManagementEnabled', 0, 1)], { x: 1 }),
      I('USB idle in D3 off', 'Stops USB devices asking to idle in the D3 low-power state, so they stay ready.', [dev('HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\USB', 'Device Parameters', 'AllowIdleIrpInD3', 0, 1)], { x: 1 })]],
    ['Sleep', [
      I('Sleep study off', 'Turns off the sleep study logger that constantly records device activity during sleep.', [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\Power\\EnergyEstimation\\TaggedEnergy', 'DisableTaggedEnergyLogging', 1), C('wevtutil sl Microsoft-Windows-SleepStudy/Diagnostic /e:false 2>$null', 'wevtutil sl Microsoft-Windows-SleepStudy/Diagnostic /e:true 2>$null')])
    ]],
    ['Storage', [
      I('Storage idle power saving off', 'Stops SATA and NVMe drives dropping into idle power states, which removes first-access delays.', [dev('HKLM:\\SYSTEM\\CurrentControlSet\\Enum', 'StorPort', 'EnableIdlePowerManagement', 0, 1)], { x: 1 }),
      I('Storage enhanced power saving off', 'Keeps storage controllers fully powered.', [dev('HKLM:\\SYSTEM\\CurrentControlSet\\Enum', 'Device Parameters', 'EnhancedPowerManagementEnabled', 0, 1)], { x: 1 }),
      I('NVMe idle power mode off', 'Keeps NVMe drives at full power instead of their low-power idle state. Applies to every NVMe drive.', [pc('d3d55efd-c1ff-424e-9dc3-441be7833010', 0, 200), pc('d639518a-e56d-4345-8af2-b9f32fb26109', 0, 100)], { x: 1 })]]],
  Privacy: [
    ['Telemetry', [
      I('Diagnostic data at minimum', 'Sets telemetry to its lowest allowed level and hides the diagnostic data toasts.', [R(LM, POL + '\\DataCollection', 'AllowTelemetry', 0), R(LM, CV + '\\Policies\\DataCollection', 'AllowTelemetry', 0), R(LM, POL + '\\DataCollection', 'LimitDiagnosticLogCollection', 1), R(LM, POL + '\\DataCollection', 'DoNotShowFeedbackNotifications', 1)]),
      I('Experience program opt-out', 'Opts out of the Customer Experience Improvement Program that uploads usage metrics.', [R(LM, 'SOFTWARE\\Policies\\Microsoft\\SQMClient\\Windows', 'CEIPEnable', 0), R(LM, POL + '\\AppCompat', 'AITEnable', 0)]),
      I('Feedback prompts off', 'Stops Windows periodically asking for feedback.', [R(CU, 'SOFTWARE\\Microsoft\\Siuf\\Rules', 'NumberOfSIUFInPeriod', 0), R(CU, 'SOFTWARE\\Microsoft\\Siuf\\Rules', 'PeriodInNanoSeconds', 0)]),
      I('App launch tracking off', 'Stops Windows tracking which apps you open for the Start menu most-used list.', [R(CU, CV + '\\Explorer\\Advanced', 'Start_TrackProgs', 0, 'DWord', 1)]),
      I('Activity history off', 'Turns off Timeline and activity history collection and upload.', [R(LM, POL + '\\System', 'EnableActivityFeed', 0), R(LM, POL + '\\System', 'PublishUserActivities', 0), R(LM, POL + '\\System', 'UploadUserActivities', 0)]),
      I('Error reporting off', 'Turns off Windows Error Reporting so crash upload dialogs stop appearing.', [R(LM, 'SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting', 'Disabled', 1), R(LM, 'SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Error Reporting', 'Disabled', 1)])]],
    ['Advertising', [
      I('Advertising ID off', 'Disables the per-user ID apps use to follow you across sessions.', [R(CU, CV + '\\AdvertisingInfo', 'Enabled', 0, 'DWord', 1), R(LM, POL + '\\AdvertisingInfo', 'DisabledByGroupPolicy', 1)]),
      I('Language list hidden from websites', 'Stops websites reading your language list from the browser header.', [R(CU, 'Control Panel\\International\\User Profile', 'HttpAcceptLanguageOptOut', 1)])]],
    ['Input personalization', [
      I('Typing insights off', 'Stops collecting typing statistics for suggestions.', [R(CU, 'SOFTWARE\\Microsoft\\Input\\Settings', 'InsightsEnabled', 0, 'DWord', 1)]),
      I('Speech data sharing off', 'Opts out of online speech recognition data collection.', [R(CU, 'SOFTWARE\\Microsoft\\Speech_OneCore\\Settings\\OnlineSpeechPrivacy', 'HasAccepted', 0)]),
      I('Handwriting and ink sharing off', 'Stops collecting handwriting and typing samples.', [R(CU, 'SOFTWARE\\Microsoft\\InputPersonalization', 'RestrictImplicitInkCollection', 1), R(CU, 'SOFTWARE\\Microsoft\\InputPersonalization', 'RestrictImplicitTextCollection', 1)]),
      I('Contact harvesting off', 'Stops Windows scanning your contacts and email for personalization.', [R(CU, 'SOFTWARE\\Microsoft\\InputPersonalization\\TrainedDataStore', 'HarvestContacts', 0, 'DWord', 1), R(CU, 'SOFTWARE\\Microsoft\\Personalization\\Settings', 'AcceptedPrivacyPolicy', 0)])]],
    ['Search', [
      I('Web results out of Start', 'Removes Bing web suggestions from Start and the taskbar search box.', [R(CU, CV + '\\Search', 'BingSearchEnabled', 0, 'DWord', 1), R(CU, 'SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer', 'DisableSearchBoxSuggestions', 1)]),
      I('Search highlights off', 'Removes the daily illustrations and highlights from the search box.', [R(CU, CV + '\\SearchSettings', 'IsDynamicSearchBoxEnabled', 0, 'DWord', 1)])]],
    ['Tailored content', [
      I('Tailored experiences off', 'Stops Microsoft personalizing tips and ads from your diagnostic data.', [R(CU, 'SOFTWARE\\Policies\\Microsoft\\Windows\\CloudContent', 'DisableTailoredExperiencesWithDiagnosticData', 1)]),
      I('Consumer apps blocked', 'Stops auto-installed Store apps such as Candy Crush and Spotify.', [R(LM, POL + '\\CloudContent', 'DisableWindowsConsumerFeatures', 1)]),
      I('Cloud content optimization off', 'Turns off cloud-optimized Start content and first-run soft landing pages.', [R(LM, POL + '\\CloudContent', 'DisableCloudOptimizedContent', 1)]),
      I('Online tips off', 'Hides online tips in Settings and the Security and Maintenance indicator.', [R(LM, CV + '\\Policies\\Explorer', 'AllowOnlineTips', 0, 'DWord', 1)])]],
    ['App permissions', [
      I('Location access denied', 'Denies all apps access to your location.', [cons(0, 'location')]),
      I('App diagnostics access denied', 'Denies apps access to diagnostic information about other apps.', [cons(0, 'appDiagnostics')]),
      I('Notification access denied', 'Denies apps permission to read your notifications.', [cons(0, 'userNotificationListener')])]],
    ['Lock screen', [
      I('Rotating lock screen off', 'Turns off Spotlight lock screen images and the overlay ads that come with them.', [R(LM, POL + '\\CloudContent', 'DisableWindowsSpotlightFeatures', 1), R(CU, CV + '\\ContentDeliveryManager', 'RotatingLockScreenEnabled', 0, 'DWord', 1)])]]],
  General: [
    ['Gaming', [
      I('Game Bar and recording off', 'Turns off Game DVR and Game Bar background recording, which removes its CPU and GPU overhead.', [R(CU, 'System\\GameConfigStore', 'GameDVR_Enabled', 0, 'DWord', 1), R(LM, POL + '\\GameDVR', 'AllowGameDVR', 0), R(CU, CV + '\\GameDVR', 'AppCaptureEnabled', 0, 'DWord', 1)]),
      I('Game Mode off', 'Turns off Windows Game Mode. Leave this alone if Game Mode helps on your PC.', [R(CU, 'SOFTWARE\\Microsoft\\GameBar', 'AutoGameModeEnabled', 0, 'DWord', 1), R(CU, 'SOFTWARE\\Microsoft\\GameBar', 'AllowAutoGameMode', 0, 'DWord', 1)])]],
    ['Updates', [
      I('Windows Update leaves drivers alone', 'Stops Windows Update installing or replacing drivers, so it cannot overwrite your GPU or audio drivers with generic ones.', [R(LM, POL + '\\WindowsUpdate', 'ExcludeWUDriversInQualityUpdate', 1), R(LM, CV + '\\DriverSearching', 'SearchOrderConfig', 0, 'DWord', 1), R(LM, CV + '\\Device Metadata', 'PreventDeviceMetadataFromNetwork', 1)]),
      I('Automatic Windows Updates off', 'Updates only install when you check manually. Remember to check now and then.', [R(LM, POL + '\\WindowsUpdate\\AU', 'NoAutoUpdate', 1)], { w: 1 })]],
    ['Responsiveness', [
      I('Menus open instantly', 'Sets the menu show delay to zero so menus appear immediately.', [R(CU, 'Control Panel\\Desktop', 'MenuShowDelay', '0', 'String', '400')]),
      I('Instant tooltips', 'Shortens the hover time before tooltips and previews appear.', [R(CU, 'Control Panel\\Mouse', 'MouseHoverTime', '10', 'String', '400')]),
      I('Audio ducking off', 'Stops Windows lowering other apps volume when a call or media starts.', [R(CU, 'SOFTWARE\\Microsoft\\Multimedia\\Audio', 'UserDuckingPreference', 3, 'DWord', 1)])]],
    ['Background apps', [
      I('Background apps off', 'Blocks Store apps from running in the background when you are not using them.', [R(CU, CV + '\\BackgroundAccessApplications', 'GlobalUserDisabled', 1), R(LM, POL + '\\AppPrivacy', 'LetAppsRunInBackground', 2)]),
      I('Widgets and news off', 'Turns off the News and Interests / Widgets pane on the taskbar.', [R(LM, 'SOFTWARE\\Policies\\Microsoft\\Dsh', 'AllowNewsAndInterests', 0), R(LM, POL + '\\Windows Feeds', 'EnableFeeds', 0)]),
      I('OneDrive sync off', 'Blocks the OneDrive sync client. Files stop syncing to the cloud.', [R(LM, POL + '\\OneDrive', 'DisableFileSyncNGSC', 1)], { w: 1 })]],
    ['Maintenance and reporting', [
      I('Automatic maintenance off', 'Stops Windows running scheduled maintenance, such as defrag and optimizations, in the background.', [R(LM, 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Schedule\\Maintenance', 'MaintenanceDisabled', 1)]),
      I('Store auto-download off', 'Stops the Microsoft Store downloading and installing app updates by itself.', [R(LM, 'SOFTWARE\\Policies\\Microsoft\\WindowsStore', 'AutoDownload', 2)])
    ]]],
  NVIDIA: [
    ['General', [
      I('Write combining off', 'Turns off GPU write combining. Can reduce micro-stutter on some driver versions.', [R(LM, 'SYSTEM\\CurrentControlSet\\Services\\nvlddmkm', 'DisableWriteCombining', 1)], { x: 1 }),
      I('Preemption off', 'Lets the GPU finish each frame in one pass instead of pausing for background work. Smoother frame pacing and tighter 1% lows.', [R(LM, 'SYSTEM\\CurrentControlSet\\Services\\nvlddmkm', 'DisablePreemption', 1), R(LM, 'SYSTEM\\CurrentControlSet\\Services\\nvlddmkm', 'DisableCudaContextPreemption', 1)], { x: 1 })]],
    ['Power', [
      I('Hidden power saving off', 'Turns off the driver\'s memory and core clock slowdown features.', [gpu('nv', 'EnableMClkSlowdown', 0), gpu('nv', 'EnableNVClkSlowdown', 0)], { x: 1 }),
      I('GPU locked at top power state', 'Locks the GPU into its maximum performance state (P0). Runs hotter and uses more power at idle.', [gpu('nv', 'DisableDynamicPstate', 1)], { x: 1 }),
      I('Clock gating off', 'Keeps idle GPU engines clocked. Lower first-frame latency, higher idle power.', [gpu('nv', 'EnableCoreSlowdown', 0)], { x: 1 })]],
    ['Advanced', [
      I('Driver logging off', 'Stops the NVIDIA display driver writing log entries.', [R(LM, 'SYSTEM\\CurrentControlSet\\Services\\nvlddmkm', 'LogWarningEntries', 0, 'DWord', 1), R(LM, 'SYSTEM\\CurrentControlSet\\Services\\nvlddmkm', 'LogPagingEntries', 0, 'DWord', 1), R(LM, 'SYSTEM\\CurrentControlSet\\Services\\nvlddmkm', 'LogEventEntries', 0, 'DWord', 1), R(LM, 'SYSTEM\\CurrentControlSet\\Services\\nvlddmkm', 'LogErrorEntries', 0, 'DWord', 1)])]],
    ['Services', [
      I('NVIDIA module tracker off', 'NVIDIA telemetry service that tracks driver module usage.', [S('NvModuleTracker', 'Manual')], { sv: 1 }),
      I('NVIDIA virtual audio off', 'Virtual audio device used by Broadcast and RTX Voice. Turn off if you do not use them.', [S('nvvad_WaveExtensible', 'Manual')], { sv: 1 }),
      I('NVIDIA USB controller off', 'USB audio/video controller for Shield and VR streaming.', [S('nvvhci', 'Manual')], { sv: 1 })]]],
  Radeon: [
    ['General', [
      I('Preemption off', 'Lets the Radeon GPU finish each frame in one pass instead of pausing for background work.', [gpu('amd', 'KMD_EnableComputePreemption', 0)], { x: 1 }),
      I('Tessellation override and off', 'Lets the driver override each game\'s tessellation setting and cap it at off, cutting geometry load.', [bin('Tessellation', '0x31,0x00'), bin('Tessellation_OPTION', '0x32,0x00')], { x: 1 }),
      I('V-Sync off unless the app asks', 'Sets the driver V-Sync to "off, unless application specifies".', [bin('VSyncControl', '0x30,0x00')], { x: 1 }),
      I('Texture filtering: performance', 'Sets the driver texture filtering quality to performance.', [bin('TFQ', '0x32,0x00')], { x: 1 }),
      I('Pre-rendered frames: 1', 'Limits how many frames the CPU queues ahead of the GPU. Lower values cut input lag but can stutter on slow CPUs.', [bin('FlipQueueSize', '0x31,0x00')], { x: 1 }),
      I('Shader cache always on', 'Keeps the driver shader cache on so compiled shaders are reused, reducing stutter.', [bin('ShaderCache', '0x32,0x00')], { x: 1 })]],
    ['Power', [
      I('Stutter mode off', 'Turns off the driver\'s stutter-mode power feature that throttles clocks to save power.', [gpu('amd', 'StutterMode', 0)], { x: 1 }),
      I('Ultra low power state off (ULPS)', 'Stops the GPU dropping into the deepest idle state, which can cause wake-up stutters.', [gpu('amd', 'EnableUlps', 0)], { x: 1 }),
      I('Shader clock deep sleep off', 'Stops the shader clock dropping to deep sleep when idle.', [gpu('amd', 'PP_SclkDeepSleepDisable', 1)], { x: 1 }),
      I('GPU power-down off', 'Stops the driver powering down GPU blocks while idle, so wake-up after work stays fast.', [gpu('amd', 'PP_GPUPowerDownEnabled', 0)], { x: 1 })]],
    ['Advanced', [
      I('DMA copy off', 'Makes GPU memory copies run through the 3D engine instead of the DMA engine.', [gpu('amd', 'DisableDMACopy', 1)], { x: 1 }),
      I('Thermal auto-throttle off', 'Turns off the driver\'s automatic thermal throttling. Only use this with good cooling; the GPU hardware limit still applies.', [gpu('amd', 'PP_ThermalAutoThrottlingEnable', 0)], { x: 1 }),
      I('Power gating off', 'Stops power gating across Radeon engines, reducing first-frame latency.', [gpu('amd', 'DisablePowerGating', 1), gpu('amd', 'DisableVCEPowerGating', 1), gpu('amd', 'DisableSAMUPowerGating', 1)], { x: 1 }),
      I('Clock gating off', 'Stops clock gating across Radeon engines.', [gpu('amd', 'DisableClockGating', 1)], { x: 1 })]],
    ['Services', [
      I('AMD log service off', 'AMD diagnostic logging service.', [S('amdlog', 'Manual')], { sv: 1 }),
      I('AMD log utility off', 'Radeon logging utility for driver telemetry.', [S('AMD Log Utility', 'Manual')], { sv: 1 })]]]
};

// Flat id -> ops map, plus a UI-safe copy without ops.
const DEFS = {}, META = {};
Object.keys(MORE).forEach((page) => { META[page] = MORE[page].map(([sec, items]) => ({ sec, items: items.map((it) => { const id = page + ':' + it.n; DEFS[id] = it.ops; return { id, n: it.n, d: it.d, w: it.w ? 1 : 0, x: it.x ? 1 : 0, sv: it.sv ? 1 : 0 }; }) })); });
module.exports = { DEFS, META };
