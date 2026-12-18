// PowerShell runner. Scripts are sent as -EncodedCommand so quoting never breaks.
const { execFile, spawn } = require('child_process');
const isWin = process.platform === 'win32';
const PRE = "$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;";
function enc(script, eap) { return Buffer.from(PRE + "$ErrorActionPreference='" + (eap || 'Stop') + "';" + script, 'utf16le').toString('base64'); }
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function ps(script, opt = {}) {
  return new Promise((resolve) => {
    if (!isWin) return resolve({ ok: false, error: 'Windows only' });
    const e64 = enc(script, opt.eap);
    if (e64.length > 30000) return resolve({ ok: false, error: 'Script too long for one command (' + e64.length + ' characters)' });
    try { execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', e64],
      { windowsHide: true, timeout: opt.timeout || 60000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || '').trim().split(/\r?\n/).filter(Boolean)[0] || err.message || 'failed';
          return resolve({ ok: false, error: msg.slice(0, 300), out: String(stdout || '') });
        }
        resolve({ ok: true, out: String(stdout || '') });
      }); } catch (e) { resolve({ ok: false, error: String(e.message || e).slice(0, 200) }); }
  });
}

// Long jobs (winget, sfc, ...): calls onLine for every output line, resolves with the exit code.
function stream(script, onLine, opt = {}) {
  return new Promise((resolve) => {
    if (!isWin) return resolve({ ok: false, error: 'Windows only', code: -1 });
    const e64 = enc(script, opt.eap || 'Continue');
    if (e64.length > 30000) return resolve({ ok: false, code: -1, error: 'Script too long for one command' });
    let p; try { p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', e64], { windowsHide: true }); } catch (e) { return resolve({ ok: false, code: -1, error: String(e.message || e).slice(0, 200) }); }
    let buf = '', errTail = '';
    const feed = (d) => { buf += d.toString('utf8'); let i; while ((i = buf.search(/\r?\n|\r/)) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(buf[i] === '\r' && buf[i + 1] === '\n' ? i + 2 : i + 1); if (line && onLine) onLine(line); } };
    p.stdout.on('data', feed);
    p.stderr.on('data', (d) => { errTail = d.toString('utf8').trim().split(/\r?\n/)[0] || errTail; });
    const t = setTimeout(() => { try { p.kill(); } catch (e) {} }, opt.timeout || 3600000);
    p.on('close', (code) => { clearTimeout(t); if (buf.trim() && onLine) onLine(buf.trim()); resolve({ ok: code === 0, code, error: code === 0 ? '' : (errTail || 'exit code ' + code).slice(0, 300) }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, code: -1, error: e.message }); });
    if (opt.handle) opt.handle(p);
  });
}
function json(r, dflt) { if (!r.ok) return dflt; try { return JSON.parse(r.out.trim() || 'null') ?? dflt; } catch (e) { return dflt; } }
module.exports = { ps, stream, q, json, isWin };
