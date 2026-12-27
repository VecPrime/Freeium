// Macros: each macro is a tiny AutoHotkey v2 script that Freeium writes, starts and stops.
// Every key name is checked against a whitelist before it goes into a script, so nothing typed in the UI can become code.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ps } = require('./ps');

const KEYS = /^([A-Za-z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Tab|Enter|Esc|Backspace|CapsLock|Shift|LShift|RShift|Ctrl|LCtrl|RCtrl|Alt|LAlt|RAlt|LButton|RButton|MButton|XButton1|XButton2|WheelUp|WheelDown|Up|Down|Left|Right|Insert|Delete|Home|End|PgUp|PgDn)$/;
const key = (v, def) => (typeof v === 'string' && KEYS.test(v) ? v : def);
const ms = (v, def) => { const n = Math.round(+v); return Number.isFinite(n) && n >= 0 && n <= 500 ? n : def; };

// id -> function(cfg) returning { body, keys } ; keys are released when the macro stops.
const M = {
  double(c) {
    const t = key(c.trigger, '4'), a = key(c.a, 'e'), b = key(c.b, 'r'), d = ms(c.delay, 5), s = c.sprint ? key(c.sprint, 'LShift') : null;
    return { keys: [a, b].concat(s ? [s] : []), body:
`$*${t}:: {
${s ? `  Send "{Blind}{${s} down}"\n` : ''}  while GetKeyState("${t}", "P") {
    Send "{Blind}{${a} down}"
    Sleep ${d}
    Send "{Blind}{${a} up}"
    Sleep ${d}
    Send "{Blind}{${b} down}"
    Sleep ${d}
    Send "{Blind}{${b} up}"
    Sleep ${d}
  }
${s ? `  Send "{Blind}{${s} up}"\n` : ''}}` };
  },
  drag(c) {
    const e = key(c.edit, 'k'), h = key(c.hold, 'k'), sel = key(c.select, 'p'), d = ms(c.delay, 5), w = c.scroll === 'up' ? 'WheelUp' : 'WheelDown';
    return { keys: [sel], body:
`$*${h}:: {
  Send "{Blind}{${e}}"
  Sleep ${d}
  Send "{Blind}{${sel} down}"
  KeyWait "${h}"
  Send "{Blind}{${sel} up}"
  Sleep ${d}
  Send "{Blind}{${w}}"
}` };
  },
  shotgun(c) {
    const t = key(c.trigger, 'LButton'), p = key(c.pullout, '1'), d = ms(c.delay, 5);
    return { keys: [], body:
`~*${t} up:: {
  Sleep ${d}
  Send "{Blind}{${p}}"
}` };
  },
  build(c) {
    const t = key(c.trigger, '0'), b = key(c.build, 'LButton');
    return { keys: [b], body:
`$*${t}:: {
  static on := false
  on := !on
  if on
    Send "{Blind}{${b} down}"
  else
    Send "{Blind}{${b} up}"
}` };
  },
  sprint(c) {
    const e = key(c.edit, 'XButton1'), s = key(c.sprint, 'LShift'), d = ms(c.delay, 5);
    return { keys: [s, e], body:
`$*${e}:: {
  Send "{Blind}{${s} down}"
  Sleep ${d}
  Send "{Blind}{${e} down}"
  KeyWait "${e}"
  Send "{Blind}{${e} up}"
  Send "{Blind}{${s} up}"
}` };
  },
};

function script(id, cfg) {
  if (!M[id]) throw new Error('Unknown macro');
  const m = M[id](cfg || {});
  const rel = m.keys.map((k) => `Send "{Blind}{${k} up}"`).join('\n  ');
  return `#Requires AutoHotkey v2.0
#SingleInstance Force
#NoTrayIcon
SetKeyDelay -1, -1
Persistent
OnExit((*) => ReleaseAll())
ReleaseAll() {
  ${rel || 'return'}
}
F9:: ExitApp
${m.body}
`;
}

let dir = null; const procs = {};
function init(userData) { dir = path.join(userData, 'macros'); try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {} }

function exe() {
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  for (const r of roots) for (const n of ['AutoHotkey64.exe', 'AutoHotkey.exe']) {
    const p = path.join(r, 'AutoHotkey', 'v2', n); if (fs.existsSync(p)) return p;
  }
  return null;
}

function state() { return { ok: true, installed: !!exe(), running: Object.keys(procs) }; }

function start(id, cfg) {
  const x = exe(); if (!x) return { ok: false, error: 'AutoHotkey v2 is not installed yet' };
  stop(id);
  let src; try { src = script(id, cfg); } catch (e) { return { ok: false, error: e.message }; }
  const file = path.join(dir, id + '.ahk'); fs.writeFileSync(file, src, 'utf8');
  const p = spawn(x, [file], { windowsHide: true, stdio: 'ignore' });
  procs[id] = p;
  p.on('exit', () => { if (procs[id] === p) delete procs[id]; });
  p.on('error', () => { if (procs[id] === p) delete procs[id]; });
  return { ok: true, running: Object.keys(procs) };
}
function stop(id) { const p = procs[id]; if (p) { try { p.kill(); } catch (e) {} delete procs[id]; } return { ok: true, running: Object.keys(procs) }; }
function stopAll() { Object.keys(procs).forEach(stop); return { ok: true, running: [] }; }

async function install() {
  if (exe()) return { ok: true };
  const r = await ps('winget install -e --id AutoHotkey.AutoHotkey --silent --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-String', { timeout: 300000, eap: 'Continue' });
  return exe() ? { ok: true } : { ok: false, error: 'Could not install AutoHotkey with WinGet. Install AutoHotkey v2 from autohotkey.com, then try again.' };
}

module.exports = { init, state, start, stop, stopAll, install, script, KEYS };
