// App installs through winget (run from PowerShell). Each app lists one or more winget ids to try.
const { ps, stream, q } = require('./ps');
const M = { Brave: 'Brave.Brave', Chrome: 'Google.Chrome', Chromium: 'Hibbiki.Chromium', Edge: 'Microsoft.Edge', Firefox: 'Mozilla.Firefox', 'Firefox ESR': 'Mozilla.Firefox.ESR', Floorp: 'Ablaze.Floorp', Helium: ['imputnet.helium', 'ImputNet.Helium'], LibreWolf: 'LibreWolf.LibreWolf', 'Mullvad Browser': 'MullvadVPN.MullvadBrowser', 'Tor Browser': 'TorProject.TorBrowser', 'Ungoogled Chromium': 'eloston.ungoogled-chromium', Vivaldi: 'VivaldiTechnologies.Vivaldi', Waterfox: 'Waterfox.Waterfox', 'Zen Browser': 'Zen-Team.Zen-Browser',
  Betterbird: 'Betterbird.Betterbird', Chatterino: 'ChatterinoTeam.Chatterino', Discord: 'Discord.Discord', Dorion: 'SpikeHD.Dorion', Element: 'Element.Element', 'Proton Mail': 'Proton.ProtonMail', QTox: 'Tox.qTox', Signal: 'OpenWhisperSystems.Signal', Slack: 'SlackTechnologies.Slack', Teams: 'Microsoft.Teams', 'TeamSpeak 3': 'TeamSpeakSystems.TeamSpeakClient', 'TeamSpeak 6': ['TeamSpeakSystems.TeamSpeak', 'TeamSpeakSystems.TeamSpeak.Beta'], Telegram: 'Telegram.TelegramDesktop', Thunderbird: 'Mozilla.Thunderbird', Vesktop: 'Vencord.Vesktop', Viber: 'Viber.Viber', 'WhatsApp Desktop': ['WhatsApp.WhatsApp', '9NKSQGP7F2NH'], Zoom: 'Zoom.Zoom',
  Bruno: 'Bruno.Bruno', 'ChatGPT Desktop': ['OpenAI.ChatGPT', '9NT1R1C2HH7J'], 'Claude Desktop': 'Anthropic.Claude', 'Claude Code': 'Anthropic.ClaudeCode', Git: 'Git.Git', 'GitHub Desktop': 'GitHub.GitHubDesktop', 'Node.js': 'OpenJS.NodeJS', 'Python 3': 'Python.Python.3.13', 'Visual Studio Code': 'Microsoft.VisualStudioCode', 'Docker Desktop': 'Docker.DockerDesktop', 'Windows Terminal': 'Microsoft.WindowsTerminal', Postman: 'Postman.Postman',
  'Adobe Reader': 'Adobe.Acrobat.Reader.64-bit', LibreOffice: 'TheDocumentFoundation.LibreOffice', 'Notepad++': 'Notepad++.Notepad++', Obsidian: 'Obsidian.Obsidian', Joplin: 'Joplin.Joplin', SumatraPDF: 'SumatraPDF.SumatraPDF', OnlyOffice: 'ONLYOFFICE.DesktopEditors', Calibre: 'calibre.calibre',
  Steam: 'Valve.Steam', 'Epic Games Launcher': 'EpicGames.EpicGamesLauncher', 'GOG Galaxy': 'GOG.Galaxy', 'Heroic Launcher': 'HeroicGamesLauncher.HeroicGamesLauncher', Playnite: 'Playnite.Playnite', 'Prism Launcher': 'PrismLauncher.PrismLauncher', 'Battle.net': 'Blizzard.BattleNet', 'EA app': 'ElectronicArts.EADesktop', 'Ubisoft Connect': 'Ubisoft.Connect',
  PowerToys: 'Microsoft.PowerToys', 'Sysinternals Suite': 'Microsoft.Sysinternals.Suite', '.NET Desktop Runtime': 'Microsoft.DotNet.DesktopRuntime.8', 'Visual C++ Redist': 'Microsoft.VCRedist.2015+.x64', 'WebView2 Runtime': 'Microsoft.EdgeWebView2Runtime', OneDrive: 'Microsoft.OneDrive',
  VLC: 'VideoLAN.VLC', 'OBS Studio': 'OBSProject.OBSStudio', Audacity: 'Audacity.Audacity', HandBrake: 'HandBrake.HandBrake', mpv: ['shinchiro.mpv', 'mpv.net'], ShareX: 'ShareX.ShareX', Spotify: 'Spotify.Spotify', foobar2000: 'PeterPawlowski.foobar2000', GIMP: ['GIMP.GIMP.3', 'GIMP.GIMP'], Krita: 'KDE.Krita', Blender: 'BlenderFoundation.Blender', Kdenlive: 'KDE.Kdenlive',
  Wireshark: 'WiresharkFoundation.Wireshark', WinSCP: 'WinSCP.WinSCP', PuTTY: 'PuTTY.PuTTY', FileZilla: 'TimKosse.FileZilla.Client', HeidiSQL: 'HeidiSQL.HeidiSQL', Nmap: 'Insecure.Nmap', 'Angry IP Scanner': 'angryziber.AngryIPScanner', 'System Informer': 'WinsiderSS.SystemInformer',
  Jellyfin: 'Jellyfin.Server', Syncthing: 'Syncthing.Syncthing', 'Nextcloud Desktop': 'Nextcloud.NextcloudDesktop', Tailscale: 'Tailscale.Tailscale', WireGuard: 'WireGuard.WireGuard', 'Plex Media Server': 'Plex.PlexMediaServer',
  '7-Zip': '7zip.7zip', Everything: 'voidtools.Everything', HWiNFO: 'REALiX.HWiNFO', WinDirStat: 'WinDirStat.WinDirStat', Rufus: 'Rufus.Rufus', AutoHotkey: 'AutoHotkey.AutoHotkey', qBittorrent: 'qBittorrent.qBittorrent', Ditto: 'Ditto.Ditto', Ventoy: 'Ventoy.Ventoy', CrystalDiskInfo: 'CrystalDewWorld.CrystalDiskInfo', 'Bulk Crap Uninstaller': 'Klocman.BulkCrapUninstaller' };
const ids = (n) => [].concat(M[n] || []);
const src = (id) => (/^9[A-Z0-9]{11}$/.test(id) ? ' --source msstore' : '');
const COMMON = '--silent --accept-package-agreements --accept-source-agreements --disable-interactivity';

async function hasWinget() { const r = await ps("[bool](Get-Command winget -ErrorAction SilentlyContinue)"); return r.ok && /true/i.test(r.out); }
const NOWG = 'winget was not found. Install "App Installer" from the Microsoft Store, then try again.';

async function installed() {
  if (!(await hasWinget())) return { ok: false, error: NOWG };
  const r = await ps('winget list --accept-source-agreements --disable-interactivity | Out-String -Width 400', { timeout: 120000, eap: 'Continue' });
  if (!r.ok) return r;
  const low = r.out.toLowerCase(), have = [];
  Object.keys(M).forEach((n) => { if (ids(n).some((id) => low.indexOf(id.toLowerCase()) >= 0)) have.push(n); });
  return { ok: true, installed: have };
}
async function outdated() {
  if (!(await hasWinget())) return { ok: true, count: 0 };
  const r = await ps('winget upgrade --accept-source-agreements --disable-interactivity | Out-String -Width 400', { timeout: 120000, eap: 'Continue' });
  const m = (r.out || '').match(/(\d+)\s+upgrades? available/i);
  return { ok: true, count: m ? +m[1] : 0 };
}
async function one(verb, name, emit) {
  const list = ids(name);
  if (!list.length) return { ok: false, error: 'No winget package known for ' + name };
  let last = 'failed';
  for (const id of list) {
    const flags = verb === 'install' ? COMMON + ' -e' : '--silent --accept-source-agreements --disable-interactivity -e';
    let sawNone = false;
    const r = await stream(`winget ${verb} --id ${q(id)} ${flags}${src(id)}`, (l) => {
      if (/no (installed )?package found|no package selected/i.test(l)) sawNone = true;
      if (!/^[\\|\/\-\s]+$/.test(l) && l.length > 1) { last = l; emit && emit('app:line', { name, line: l }); }
    });
    if (r.ok || /already installed|no applicable upgrade|no available upgrade/i.test(last)) return { ok: true };
    if (!sawNone) break;
  }
  return { ok: false, error: last.slice(0, 200) };
}
async function run(verb, names, emit) {
  if (!(await hasWinget())) return { ok: false, error: NOWG };
  const out = {};
  for (const n of names) {
    emit && emit('app:state', { name: n, state: verb === 'install' ? 'installing' : 'removing' });
    out[n] = await one(verb, n, emit);
    emit && emit('app:state', { name: n, state: out[n].ok ? 'done' : 'error', error: out[n].error });
  }
  return { ok: true, results: out };
}
async function upgradeAll(emit) {
  if (!(await hasWinget())) return { ok: false, error: NOWG };
  const r = await stream(`winget upgrade --all ${COMMON}`, (l) => { if (l.length > 3 && !/^[\\|\/\-\s]+$/.test(l)) emit && emit('app:line', { name: 'all', line: l }); });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
module.exports = { installed, outdated, install: (n, e) => run('install', n, e), uninstall: (n, e) => run('uninstall', n, e), upgradeAll, ids: M };
