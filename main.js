const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage } = require('electron');
const path = require('path');
const { execFile } = require('child_process');
const native = require('./native/system');
const store = require('./native/store');
const engine = require('./native/engine');
const { GEN, NOTE } = require('./native/gen');
const fixes = require('./native/fixes');
const restore = require('./native/restore');
const apps = require('./native/apps');
const games = require('./native/games');
const misc = require('./native/misc');
const sensors = require('./native/sensors');
const speed = require('./native/speedtest');
const opt = require('./native/opt');
const { ps, q } = require('./native/ps');
const details = require('./native/sysdetails');
const gamecfg = require('./native/gamecfg');
const more = require('./native/more');
const nvdriver = require('./native/nvdriver');
const boost = require('./native/boost');
const nvpi = require('./native/nvpi');
const biosscan = require('./native/biosscan');
const updater = require('./native/updater');
const journal = require('./native/journal');
const selfcheck = require('./native/selfcheck');
const bench = require('./native/bench');
const profiles = require('./native/profiles');
const macros = require('./native/macros');
const fs = require('fs');
const os = require('os');

let win;
let uiVersion = '1.0.0';
const isWin = process.platform === 'win32';

// Freeium changes system settings, so on Windows it needs administrator rights.
// If we were started normally, ask Windows (UAC) to start us again elevated.
async function ensureAdmin() {
  if (!isWin || process.env.FREEIUM_NO_ELEVATE) return true;
  if (await native.isAdmin()) return true;
  const exe = process.execPath.replace(/'/g, "''");
  const args = app.isPackaged ? '' : ` -ArgumentList '"${app.getAppPath().replace(/'/g, "''")}"'`;
  execFile('powershell.exe', ['-NoProfile', '-Command', `Start-Process -FilePath '${exe}'${args} -Verb RunAs`], () => {});
  return false;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 1000, minHeight: 640,
    frame: false, backgroundColor: '#050506', show: false, paintWhenInitiallyHidden: true, title: 'Freeium', icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  try { const ip = path.join(app.getPath('userData'), 'taskbar-icon.png'); if (fs.existsSync(ip)) win.setIcon(nativeImage.createFromPath(ip)); } catch (e) {}
  const bundled = path.join(__dirname, 'app', 'freeium.html');
  let ver = '1.0.0'; try { ver = (fs.readFileSync(bundled, 'utf8').match(/name="freeium-ui" content="([\d.]+)"/) || [])[1] || ver; } catch (e) {}
  uiVersion = ver;
  let pg = { file: bundled, version: ver }; try { pg = updater.page(bundled, ver); } catch (e) {}
  win.loadFile(pg.file);
  // Stay hidden until the dark loading screen has really painted, so no white frame is ever shown.
  let shown = false; const showOnce = () => { if (shown || !win || win.isDestroyed()) return; shown = true; win.show(); };
  win.once('ready-to-show', () => setTimeout(showOnce, 60));
  win.webContents.once('did-finish-load', () => setTimeout(showOnce, 250));
  setTimeout(showOnce, 4000);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
}

app.setName('Freeium');
if (process.platform === 'win32') app.setAppUserModelId('app.freeium.desktop');
const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    if (!(await ensureAdmin())) { app.quit(); return; }
    ipcMain.handle('win:min', () => win && win.minimize());
    ipcMain.handle('win:max', () => win && (win.isMaximized() ? win.unmaximize() : win.maximize()));
    ipcMain.handle('win:close', () => win && win.close());
    ipcMain.handle('sys:info', () => native.info(app.getVersion()));
    ipcMain.handle('net:adapters', () => native.adapters());
    ipcMain.handle('net:dnsQuery', (_e, ip) => native.dnsQuery(String(ip)));
    ipcMain.handle('net:setDns', (_e, ips) => native.setDns(ips));
    ipcMain.handle('net:flushDns', () => native.flushDns());
    ipcMain.handle('net:tweak', (_e, id, on) => native.tweak(String(id), !!on));
    store.init(app.getPath('userData')); sensors.init(app.getPath('userData'));
    process.on('uncaughtException', (e) => { try { journal.err('crash', e && e.stack || e); } catch (x) {} });
    const emit0 = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send('ev', ch, data); };
    gamecfg.init(app.getPath('userData'));
    boost.init(app.getPath('userData')); macros.init(app.getPath('userData'));
    nvpi.init(app.getPath('userData'), __dirname);
    updater.init(app.getPath('userData'), app.getVersion(), path.join(__dirname, 'app'), emit0);
    const emit = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send('ev', ch, data); };
    const confirm = async (msg) => (await dialog.showMessageBox(win, { type: 'warning', buttons: ['Continue', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Freeium', message: msg })).response === 0;
    const DEF = [engine.cmd('Set-MpPreference -DisableRealtimeMonitoring $true', 'Set-MpPreference -DisableRealtimeMonitoring $false', '(Get-MpPreference).DisableRealtimeMonitoring')];
    const H = {
      'more.detect': async () => { const d = await engine.detectAll(more.DEFS); if (!d.ok) return d; const na = {}; for (const id of Object.keys(more.DEFS)) { const ops = more.DEFS[id]; if (ops.every((o) => o.t === 'svc')) { const r = await engine.read(ops); if (r.ok && ops.every((o, i) => !(r.cur[i] && r.cur[i].e))) na[id] = 1; } } return { ok: true, state: d.state, na }; },
      'more.set': (id, on) => more.DEFS[id] ? engine.apply('more:' + id, more.DEFS[id], on, {}) : { ok: false, error: 'Unknown tweak' },
      'gen.detect': () => engine.detectAll(GEN),
      'gen.set': (name, on, o) => GEN[name] ? engine.apply('gen:' + name, GEN[name], on, Object.assign({ ramKB: Math.round(os.totalmem() / 1024) }, o || {})).then((r) => Object.assign(r, { note: on ? NOTE[name] || '' : '' })) : { ok: false, error: 'Unknown tweak' },
      'fix.run': async (name) => { const FC = { 'Windows Firewall Reset': 'This deletes every custom firewall rule, including ones for game servers, VPNs and apps you allowed, and restores the Windows defaults. Continue?', 'Proxy & Internet Reset': 'This clears your proxy settings. If your work, school or VPN needs a proxy, you will have to set it up again. Continue?', 'Store & Update Repair': 'This resets Windows Update and removes update policies (including WSUS settings on a work PC). Continue?' }; if (FC[name] && !(await confirm(FC[name]))) return { ok: false, cancelled: true, error: 'Cancelled' }; return fixes.run(name, emit); },
      'rp.list': () => restore.list(),
      'rp.create': (name, meta) => restore.create(name, meta),
      'rp.status': () => restore.status(),
      'rp.enable': () => restore.enable(),
      'rp.restore': async (seq, name) => (await confirm('Restore Windows to "' + name + '"? Your PC will restart and apps installed since then may be removed.')) ? restore.restore(seq) : { ok: false, error: 'cancelled', cancelled: true },
      'rp.remove': (seq) => restore.remove(seq),
      'mac.state': () => macros.state(),
      'mac.start': (id, cfg) => macros.start(id, cfg),
      'mac.stop': (id) => macros.stop(id),
      'mac.stopAll': () => macros.stopAll(),
      'mac.install': () => macros.install(),
      'app.installed': () => apps.installed(),
      'app.outdated': () => apps.outdated(),
      'app.install': (names) => apps.install(names, emit),
      'app.uninstall': async (names) => (await confirm('Uninstall ' + names.length + ' app' + (names.length > 1 ? 's' : '') + ' with WinGet?')) ? apps.uninstall(names, emit) : { ok: false, cancelled: true, error: 'Cancelled' },
      'app.upgradeAll': () => apps.upgradeAll(emit),
      'game.scan': () => games.scan(),
      'game.launch': (name, exe) => { if (exe) return ps('Start-Process ' + q(exe)); const r = games.RULES[name]; if (r && r.steam) { shell.openExternal('steam://rungameid/' + r.steam); return { ok: true }; } return { ok: false, error: 'Open it from its launcher once, then rescan.' }; },
      'opt.state': () => opt.state(),
      'opt.set': (name, on) => opt.set(name, on),
      'def.state': () => engine.detectAll({ def: DEF }),
      'def.set': (on) => engine.apply('def', DEF, on),
      'game.apply': (name, exe, on, o) => games.apply(name, exe, on, o),
      'deb.scan': () => misc.debScan(),
      'deb.remove': async (items) => (await confirm('Uninstall ' + items.length + ' item' + (items.length > 1 ? 's' : '') + '? This cannot be undone.')) ? misc.debRemove(items) : { ok: false, cancelled: true, error: 'cancelled' },
      'svc.set': (id, names, on) => misc.serviceSet(id, names, on),
      'svc.state': (defs) => misc.serviceState(defs),
      'res.shortcut': async (name) => { if (name === 'Go to BIOS' && !(await confirm('Restart this PC into BIOS/UEFI setup in 5 seconds? Save your work first.'))) return { ok: false, cancelled: true, error: 'cancelled' }; return misc.shortcut(name); },
      'res.link': (name) => { const u = misc.LINKS[name]; if (!u) return { ok: false, error: 'No link' }; shell.openExternal(u); return { ok: true }; },
      'res.auto': async (i) => { if (i === 3 && !(await confirm('This resets Winsock and the TCP/IP stack. Static IP settings are cleared and VPN or network software may need setting up again. Restart your PC afterwards. Continue?'))) return { ok: false, cancelled: true, error: 'Cancelled' }; return misc.automation(i, emit).then((r) => { if (r && r.open) shell.openExternal(r.open); return r; }); },
      'sys.cleanup': (only) => misc.cleanup(emit, only),
      'sys.info': () => misc.shortcut('Open System Information'),
      'game.cfgInfo': (name, keys) => gamecfg.info(String(name), Array.isArray(keys) ? keys.map(String) : []),
      'game.cfgApply': (name, ops, lock) => gamecfg.apply(String(name), Array.isArray(ops) ? ops : [], !!lock),
      'game.cfgReset': (name) => gamecfg.reset(String(name)),
      'game.clearCache': () => gamecfg.clearCache(),
      'bios.scan': () => biosscan.scan(),
      'app.icon': (d) => { try { if (!/^data:image\/png;base64,/.test(String(d))) return { ok: false }; const img = nativeImage.createFromDataURL(d); if (img.isEmpty()) return { ok: false }; if (win && !win.isDestroyed()) win.setIcon(img); fs.writeFileSync(path.join(app.getPath('userData'), 'taskbar-icon.png'), img.toPNG()); return { ok: true }; } catch (e) { return { ok: false, error: String(e.message || e) }; } },
      'nvpi.state': () => nvpi.state(),
      'nvpi.apply': () => nvpi.apply(),
      'nvpi.revert': () => nvpi.revert(),
      'boost.state': () => boost.state(),
      'boost.start': () => boost.start(),
      'boost.stop': () => boost.stop(),
      'drv.info': (studio) => nvdriver.info(!!studio),
      'drv.install': (o) => nvdriver.install(o || {}, emit),
      'drv.pick': async () => { const r = await dialog.showOpenDialog(win, { title: 'Choose an NVIDIA driver installer', filters: [{ name: 'Installer', extensions: ['exe'] }], properties: ['openFile'] }); return r.canceled ? { ok: false, cancelled: true } : { ok: true, file: r.filePaths[0] }; },
      'sys.details': () => details.details(app.getVersion()),
      'upd.state': () => Object.assign(updater.state(), { ui: updater.state().ui || uiVersion, bundled: uiVersion }),
      'upd.check': () => updater.check(uiVersion),
      'upd.apply': () => { const bundled = path.join(__dirname, 'app', 'freeium.html'); const pg = updater.page(bundled, uiVersion); win.loadFile(pg.file); return { ok: true }; },
      'sys.stats': () => sensors.stats(),
      'sys.disk': () => sensors.disk(),
      'sys.gpu': () => misc.gpuInfo(),
      'pri.get': async () => { const r = await require('./native/ps').ps("(Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl' -Name Win32PrioritySeparation).Win32PrioritySeparation"); const n = parseInt(String(r.out || '').trim(), 10); return r.ok && !isNaN(n) ? { ok: true, value: n } : { ok: false, error: r.error || 'unreadable' }; },
      'pio.status': () => sensors.status(),
      'pio.install': () => sensors.install(emit),
      'net.speed': () => speed.run(emit),
      'log.list': () => journal.list(),
      'reset.summary': () => journal.summary(),
      'reset.all': async () => { const s = journal.summary(); if (!(await confirm('Undo every change Freeium made? This turns off ' + s.tweaks + ' tweak(s) and restores ' + s.games + ' game settings file(s). It does not undo driver installs, removed apps or Windows updates.'))) return { ok: false, cancelled: true, error: 'cancelled' }; return journal.resetAll(emit); },
      'bench.state': () => bench.state(),
      'bench.run': (asBase) => bench.runAndStore(!!asBase),
      'selfcheck.run': () => selfcheck.run(app.getVersion()),
      'diag.text': () => ({ ok: true, text: journal.diag(app.getVersion(), uiVersion) }),
      'diag.report': () => { const body = journal.diag(app.getVersion(), uiVersion); const u = 'https://github.com/VecPrime/Freeium/issues/new?title=' + encodeURIComponent('Problem report') + '&body=' + encodeURIComponent('What happened:\n\n\n---\n' + body).slice(0, 6000); shell.openExternal(u); return { ok: true }; },
      'rel.list': () => journal.releases(),
      'prof.list': () => profiles.list(),
      'prof.save': (n) => profiles.save(n),
      'prof.delete': (n) => profiles.remove(String(n)),
      'prof.plan': (n) => profiles.planView(String(n)),
      'prof.apply': async (n, only) => { const r = await profiles.apply(String(n), emit, only); if (r.ok && r.done + r.failed.length > 0) journal.add('prof.apply', 'Applied profile: ' + n + ' (' + r.done + ' change' + (r.done == 1 ? '' : 's') + ')', !r.failed.length); return r; },
      'prof.export': async (n) => { const t = profiles.exportData(String(n)); if (!t) return { ok: false, error: 'Profile not found' }; const r = await dialog.showSaveDialog(win, { title: 'Export profile', defaultPath: String(n).replace(/[^\w\- ]/g, '') + '.freeium-profile.json', filters: [{ name: 'Freeium profile', extensions: ['json'] }] }); if (r.canceled || !r.filePath) return { ok: false, cancelled: true }; try { fs.writeFileSync(r.filePath, t); return { ok: true, file: r.filePath }; } catch (e) { return { ok: false, error: String(e.message || e) }; } },
      'prof.import': async () => { const r = await dialog.showOpenDialog(win, { title: 'Import profile', filters: [{ name: 'Freeium profile', extensions: ['json'] }], properties: ['openFile'] }); if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true }; try { const st = fs.statSync(r.filePaths[0]); if (st.size > 200000) return { ok: false, error: 'That file is too large to be a profile' }; return profiles.importData(fs.readFileSync(r.filePaths[0], 'utf8')); } catch (e) { return { ok: false, error: String(e.message || e) }; } },
      'sys.restart': async () => { if (!(await confirm('Restart this PC in 15 seconds to finish applying changes? Save your work first.'))) return { ok: false, cancelled: true, error: 'cancelled' }; execFile('shutdown', ['/r', '/t', '15', '/c', 'Freeium: restarting to finish applying changes'], { windowsHide: true }, () => {}); return { ok: true }; },
    };
    journal.init({ GEN, more, DEF, engine, gamecfg }); profiles.init({ GEN, more, DEF, engine }); selfcheck.init({ GEN, more, DEF, engine, fixes, misc, H, dir: app.getPath('userData') });
    ipcMain.handle('call', async (_e, name, ...args) => { const f = H[name]; if (!f) return { ok: false, error: 'Unknown action ' + name }; try { const r = await f(...args); journal.record(name, args, r); return r; } catch (e) { const er = String(e && e.message || e).slice(0, 200); journal.err(name, er); return { ok: false, error: er }; } });
    // Full-app updates (installer builds): electron-updater reads the latest GitHub release, downloads it quietly, then asks to restart.
    let autoUp = null, fullReady = null;
    if (app.isPackaged) {
      try {
        autoUp = require('electron-updater').autoUpdater;
        autoUp.autoDownload = true; autoUp.autoInstallOnAppQuit = true; autoUp.logger = null;
        autoUp.on('update-available', (i) => emit0('update:progress', { version: i.version, percent: 0 }));
        autoUp.on('download-progress', (p) => emit0('update:progress', { percent: Math.round(p.percent) }));
        autoUp.on('update-downloaded', (i) => { fullReady = i.version; emit0('update:ready', { version: i.version, notes: [], full: true }); });
        autoUp.on('error', () => {});
      } catch (e) { autoUp = null; }
    }
    H['upd.state'] = () => autoUp ? { ok: true, enabled: true, full: true, app: app.getVersion(), ui: uiVersion, bundled: uiVersion } : Object.assign(updater.state(), { ui: updater.state().ui || uiVersion, bundled: uiVersion });
    H['upd.check'] = async () => {
      if (!autoUp) return updater.check(uiVersion);
      if (fullReady) return { ok: true, available: true, version: fullReady };
      try { const r = await autoUp.checkForUpdates(); const v = r && r.updateInfo && r.updateInfo.version; return { ok: true, available: !!(r && r.isUpdateAvailable), version: v || app.getVersion() }; } catch (e) { return { ok: false, error: String(e.message || e).split('\n')[0] }; }
    };
    const prevApply = H['upd.apply'];
    H['upd.apply'] = () => { if (autoUp && fullReady) { setImmediate(() => autoUp.quitAndInstall(true, true)); return { ok: true }; } return prevApply(); };
    const autoCheck = () => (autoUp ? autoUp.checkForUpdates() : updater.check(uiVersion)).catch(() => {});
    setTimeout(autoCheck, 8000); setInterval(autoCheck, 30 * 60 * 1000);
    sensors.status().then(async (st) => { if (!st.pawnio) return; if (!st.lib) { const d = await sensors.ensureLib(emit0); if (!d || !d.ok) return; } sensors.start(); });
    app.on('before-quit', () => { sensors.stop(); macros.stopAll(); });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
