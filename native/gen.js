// The General tweaks. Each one lists the exact registry values / services / tasks it touches.
const { reg: R, svc: S, task: T, cmd: C } = require('./engine');
const LM = 'HKLM', CU = 'HKCU';
const CDM = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager';
const POL = 'SOFTWARE\\Policies\\Microsoft\\Windows';
const tasks = (p, names) => names.map((n) => T(p, n));
const PCFG = 'SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226';

const GEN = {
  'Peak Power Profile': [C(
    "$o=powercfg -list|Select-String 'Ultimate Performance';if(-not $o){powercfg -duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61|Out-Null;$o=powercfg -list|Select-String 'Ultimate Performance'};$g=([regex]'[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}').Match([string]$o).Value;powercfg -setactive $g",
    'powercfg -setactive 381b4222-f694-41f0-9685-ff5bb260df2e',
    "(powercfg -getactivescheme) -match 'Ultimate'")],
  'GPU Driver Tuning': [R(LM, 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode', 2)],
  'Service Host Consolidation': [Object.assign(R(LM, 'SYSTEM\\CurrentControlSet\\Control', 'SvcHostSplitThresholdInKB', (o) => o.ramKB || 8388608, 'DWord', 3670016), { dyn: true })],
  'Foreground Boost': [Object.assign(R(LM, 'SYSTEM\\CurrentControlSet\\Control\\PriorityControl', 'Win32PrioritySeparation', (o) => o.wv || 26, 'DWord', 2), { dyn: true })],
  'Settings Sync Pause': [R(LM, POL + '\\SettingSync', 'DisableSettingSync', 2), R(LM, POL + '\\SettingSync', 'DisableSettingSyncUserOverride', 1)],
  'Local-Only Updates': [R(LM, POL + '\\DeliveryOptimization', 'DODownloadMode', 0)],
  'Feature Trial Block': [R(LM, POL + '\\PreviewBuilds', 'AllowBuildPreview', 0), R(LM, POL + '\\PreviewBuilds', 'EnableConfigFlighting', 0)],
  'Survey Task Stopper': [...tasks('\\Microsoft\\Windows\\Feedback\\Siuf\\', ['DmClient', 'DmClientOnScenarioDownload']), R(CU, 'SOFTWARE\\Microsoft\\Siuf\\Rules', 'NumberOfSIUFInPeriod', 0)],
  'Hibernation File Removal': [C('powercfg /hibernate off', 'powercfg /hibernate on', "-not [IO.File]::Exists('C:\\hiberfil.sys')")],
  'Media Usage Privacy': [R(CU, 'SOFTWARE\\Microsoft\\MediaPlayer\\Preferences', 'UsageTracking', 0), R(LM, 'SOFTWARE\\Policies\\Microsoft\\WindowsMediaPlayer', 'PreventMusicFileMetadataRetrieval', 1), R(LM, 'SOFTWARE\\Policies\\Microsoft\\WindowsMediaPlayer', 'PreventRadioPresetsRetrieval', 1)],
  'Prompt Silencer': ['SubscribedContent-338389Enabled', 'SubscribedContent-338388Enabled', 'SubscribedContent-310093Enabled', 'SubscribedContent-338393Enabled', 'SubscribedContent-353694Enabled', 'SubscribedContent-353696Enabled', 'SoftLandingEnabled', 'RotatingLockScreenEnabled', 'RotatingLockScreenOverlayEnabled']
    .map((n) => R(CU, CDM, n, 0, 'DWord', 1)).concat([R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\UserProfileEngagement', 'ScoobeSystemSettingEnabled', 0)]),
  'Device Discovery Block': [R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CDP', 'CdpSessionUserAuthzPolicy', 0), R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CDP', 'NearShareChannelUserAuthzPolicy', 0), R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CDP', 'RomeSdkChannelUserAuthzPolicy', 0), R(LM, POL + '\\System', 'EnableCdp', 0)],
  'Raw Mouse Input': [R(CU, 'Control Panel\\Mouse', 'MouseSpeed', '0', 'String', '1'), R(CU, 'Control Panel\\Mouse', 'MouseThreshold1', '0', 'String', '6'), R(CU, 'Control Panel\\Mouse', 'MouseThreshold2', '0', 'String', '10')],
  'Lighter Defender Reporting': [R(LM, 'SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Spynet', 'SpynetReporting', 0), R(LM, 'SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Spynet', 'SubmitSamplesConsent', 2)],
  'Local-Only Start Search': [R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Search', 'BingSearchEnabled', 0), R(CU, 'SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer', 'DisableSearchBoxSuggestions', 1)],
  'Cloud Search Disconnect': [R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\SearchSettings', 'IsAADCloudSearchEnabled', 0), R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\SearchSettings', 'IsMSACloudSearchEnabled', 0), R(LM, POL + '\\Windows Search', 'AllowCloudSearch', 0)],
  'Quiet Security Alerts': [R(CU, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.SystemToast.SecurityAndMaintenance', 'Enabled', 0), R(LM, 'SOFTWARE\\Policies\\Microsoft\\Windows Defender Security Center\\Notifications', 'DisableNotifications', 1)],
  'Sponsored App Blocker': ['ContentDeliveryAllowed', 'OemPreInstalledAppsEnabled', 'PreInstalledAppsEnabled', 'PreInstalledAppsEverEnabled', 'SilentInstalledAppsEnabled', 'SystemPaneSuggestionsEnabled']
    .map((n) => R(CU, CDM, n, 0, 'DWord', 1)).concat([R(LM, POL + '\\CloudContent', 'DisableWindowsConsumerFeatures', 1)]),
  'Quality Metrics Off': [R(LM, 'SOFTWARE\\Policies\\Microsoft\\SQMClient\\Windows', 'CEIPEnable', 0), ...tasks('\\Microsoft\\Windows\\Customer Experience Improvement Program\\', ['Consolidator', 'UsbCeip', 'KernelCeipTask'])],
  'Accessibility Hotkey Lock': [R(CU, 'Control Panel\\Accessibility\\StickyKeys', 'Flags', '506', 'String', '510'), R(CU, 'Control Panel\\Accessibility\\Keyboard Response', 'Flags', '122', 'String', '126'), R(CU, 'Control Panel\\Accessibility\\ToggleKeys', 'Flags', '58', 'String', '62')],
  'Diagnostics Minimizer': [R(LM, POL + '\\DataCollection', 'AllowTelemetry', 0), R(LM, POL + '\\DataCollection', 'DoNotShowFeedbackNotifications', 1)],
  'SSD TRIM Enforcer': [C('fsutil behavior set DisableDeleteNotify 0|Out-Null', '', "(fsutil behavior query DisableDeleteNotify) -match '= 0'")],
  'Auto-Diagnosis Pause': [...tasks('\\Microsoft\\Windows\\Diagnosis\\', ['Scheduled']), R(LM, 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ScheduledDiagnostics', 'EnabledExecution', 0)],
  'Usage Reports Off': tasks('\\Microsoft\\Windows\\Application Experience\\', ['Microsoft Compatibility Appraiser', 'ProgramDataUpdater', 'StartupAppTask']),
  'USB Always-Awake': [R(LM, 'SYSTEM\\CurrentControlSet\\Services\\USB', 'DisableSelectiveSuspend', 1),
    C(`powercfg /setacvalueindex ${PCFG} 0;powercfg /setdcvalueindex ${PCFG} 0;powercfg /setactive SCHEME_CURRENT`, `powercfg /setacvalueindex ${PCFG} 1;powercfg /setdcvalueindex ${PCFG} 1;powercfg /setactive SCHEME_CURRENT`)],
  'Voice Listener Off': [R(CU, 'SOFTWARE\\Microsoft\\Speech_OneCore\\Settings\\OnlineSpeechPrivacy', 'HasAccepted', 0), R(CU, 'SOFTWARE\\Microsoft\\InputPersonalization', 'RestrictImplicitTextCollection', 1), R(CU, 'SOFTWARE\\Microsoft\\InputPersonalization', 'RestrictImplicitInkCollection', 1), R(LM, POL + '\\Personalization', 'AllowInputPersonalization', 0)],
  'Certified Drivers Only': [C('bcdedit /set testsigning off|Out-Null;bcdedit /set nointegritychecks off|Out-Null', '')],
  'AI Background Jobs Off': [R(CU, POL + '\\WindowsAI', 'DisableAIDataAnalysis', 1), R(LM, POL + '\\WindowsAI', 'DisableAIDataAnalysis', 1), R(LM, POL + '\\WindowsAI', 'AllowRecallEnablement', 0)],
  'Update Timing Control': [R(LM, POL + '\\WindowsUpdate', 'DeferFeatureUpdates', 1), R(LM, POL + '\\WindowsUpdate', 'DeferFeatureUpdatesPeriodInDays', 365), R(LM, POL + '\\WindowsUpdate', 'DeferQualityUpdates', 1), R(LM, POL + '\\WindowsUpdate', 'DeferQualityUpdatesPeriodInDays', 4), R(LM, POL + '\\WindowsUpdate\\AU', 'NoAutoRebootWithLoggedOnUsers', 1)],
  'Idle Benchmark Off': tasks('\\Microsoft\\Windows\\Maintenance\\', ['WinSAT'])
};
// Needs a restart or sign-out to take full effect
const NOTE = { 'GPU Driver Tuning': 'Restart to apply', 'Service Host Consolidation': 'Restart to apply', 'Raw Mouse Input': 'Sign out and back in to apply', 'Accessibility Hotkey Lock': 'Sign out and back in to apply', 'Certified Drivers Only': 'Restart to apply' };
module.exports = { GEN, NOTE };
