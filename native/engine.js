// Declarative tweak engine: registry values, services, scheduled tasks and PowerShell snippets.
// Turning a tweak ON first stores the original values; turning it OFF puts those back.
const { ps, q, json } = require('./ps');
const store = require('./store');

const reg = (h, k, n, v, ty, off) => ({ t: 'reg', h, k, n, v, ty: ty || 'DWord', off });
const svc = (n, off) => ({ t: 'svc', n, off: off || 'Manual' });
const task = (p, n) => ({ t: 'task', p, n });
const cmd = (on, off, det) => ({ t: 'cmd', on, off, det });

const rpath = (o) => o.h + ':\\' + o.k;
const keyOf = (o) => o.t === 'reg' ? 'reg|' + rpath(o) + '|' + o.n : o.t === 'svc' ? 'svc|' + o.n : o.t === 'task' ? 'task|' + o.p + o.n : null;
const val = (o, opts) => (typeof o.v === 'function' ? o.v(opts || {}) : o.v);

function readScript(ops, base) {
  const L = ['$r=@();'];
  ops.forEach((o, k) => {
    const i = (base || 0) + k;
    const miss = `$r+=[pscustomobject]@{i=${i};e=$false;v=$null}`;
    if (o.t === 'reg') L.push(`try{$v=Get-ItemPropertyValue -Path ${q(rpath(o))} -Name ${q(o.n)} -ErrorAction Stop;$r+=[pscustomobject]@{i=${i};e=$true;v=$v}}catch{${miss}};`);
    else if (o.t === 'svc') L.push(`try{$s=(Get-Service -Name ${q(o.n)} -ErrorAction Stop).StartType.ToString();$r+=[pscustomobject]@{i=${i};e=$true;v=$s}}catch{${miss}};`);
    else if (o.t === 'task') L.push(`try{$t=Get-ScheduledTask -TaskPath ${q(o.p)} -TaskName ${q(o.n)} -ErrorAction Stop;$r+=[pscustomobject]@{i=${i};e=$true;v=$t.State.ToString()}}catch{${miss}};`);
    else if (o.t === 'cmd' && o.det) L.push(`try{$b=[bool](& {${o.det}});$r+=[pscustomobject]@{i=${i};e=$true;v=$b}}catch{${miss}};`);
  });
  L.push('ConvertTo-Json -InputObject @($r) -Compress');
  return L.join('\n');
}
// Windows limits a command line to about 32,000 characters and -EncodedCommand makes a script roughly 2.7 times longer,
// so a big list is read in batches of about 7,000 characters of script each.
async function read(ops) {
  const batches = []; let cur0 = [], base = 0, len = 0;
  ops.forEach((o, i) => {
    const n = readScript([o], 0).length;
    if (cur0.length && len + n > 7000) { batches.push([base, cur0]); cur0 = []; base = i; len = 0; }
    cur0.push(o); len += n;
  });
  if (cur0.length) batches.push([base, cur0]);
  const cur = {}; let ok = true, error = '';
  for (let k = 0; k < batches.length; k += 4) {
    const rs = await Promise.all(batches.slice(k, k + 4).map(([b, list]) => ps(readScript(list, b), { timeout: 90000 })));
    rs.forEach((r) => { if (!r.ok) { ok = false; error = error || r.error; return; } (json(r, []) || []).forEach((x) => { cur[x.i] = { e: x.e, v: x.v }; }); });
  }
  return { ok, cur, error };
}

function stateOf(ops, cur, opts) {
  let checks = 0, bad = 0;
  ops.forEach((o, i) => {
    const c = cur[i]; if (!c || o.skip) return;
    if (o.t === 'reg') { checks++; const on = o.dyn ? (c.e && String(c.v) !== String(o.off)) : (c.e && String(c.v) === String(val(o, opts))); if (!on) bad++; }
    else if (o.t === 'svc') { if (c.e) { checks++; if (c.v !== 'Disabled') bad++; } }
    else if (o.t === 'task') { if (c.e) { checks++; if (c.v !== 'Disabled') bad++; } }
    else if (o.t === 'cmd' && o.det) { checks++; if (c.v !== true) bad++; }
  });
  return checks ? bad === 0 : null;
}

function applyScript(ops, on, bk, opts) {
  const L = ['$E=""'];
  ops.forEach((o, i) => {
    const w = (code) => L.push(`try{${code}}catch{$E+=${q('#' + i + ' ')}+$_.Exception.Message+'|'}`);
    const b = bk[keyOf(o)];
    if (o.t === 'reg') {
      const p = rpath(o);
      const setv = (v) => `if(-not(Test-Path ${q(p)})){New-Item -Path ${q(p)} -Force|Out-Null};Set-ItemProperty -Path ${q(p)} -Name ${q(o.n)} -Value ${o.ty === 'String' ? q(v) : Number(v)} -Type ${o.ty}`;
      const del = `Remove-ItemProperty -Path ${q(p)} -Name ${q(o.n)} -ErrorAction SilentlyContinue`;
      if (on) w(setv(val(o, opts)));
      else if (b) w(b.e ? setv(b.v) : del);
      else if (o.off !== undefined && o.off !== null) w(setv(o.off));
      else w(del);
    } else if (o.t === 'svc') {
      const ex = `if(Get-Service -Name ${q(o.n)} -ErrorAction SilentlyContinue){`;
      if (on) w(`${ex}Set-Service -Name ${q(o.n)} -StartupType Disabled;Stop-Service -Name ${q(o.n)} -Force -ErrorAction SilentlyContinue}`);
      else { const t = (b && b.e && b.v && b.v !== 'Disabled') ? b.v : o.off; w(`${ex}Set-Service -Name ${q(o.n)} -StartupType ${t}${t === 'Automatic' ? `;Start-Service -Name ${q(o.n)} -ErrorAction SilentlyContinue` : ''}}`); }
    } else if (o.t === 'task') {
      const get = `Get-ScheduledTask -TaskPath ${q(o.p)} -TaskName ${q(o.n)} -ErrorAction SilentlyContinue`;
      if (on) w(`${get}|Disable-ScheduledTask|Out-Null`);
      else if (!(b && b.e && b.v === 'Disabled')) w(`${get}|Enable-ScheduledTask|Out-Null`);
    } else if (o.t === 'cmd') {
      const c = on ? o.on : o.off; if (c) w(c);
    }
  });
  L.push("Write-Output ('ERR:'+$E)");
  return L.join('\n');
}

// opts.id is the tweak id. Returns {ok, on, error?}
async function apply(id, ops, on, opts = {}) {
  const bks = store.sect('backup'); const bk = bks[id] || (bks[id] = {});
  const rd = await read(ops);
  if (!rd.ok) return { ok: false, error: rd.error || 'could not read current settings' };
  if (on) { ops.forEach((o, i) => { const k = keyOf(o); if (k && !(k in bk)) bk[k] = rd.cur[i] || { e: false }; }); store.save(); }
  const r = await ps(applyScript(ops, on, bk, opts), { timeout: 120000 });
  if (!r.ok) return { ok: false, error: r.error };
  const m = (r.out.match(/ERR:(.*)/) || [])[1] || '';
  const after = await read(ops);
  const st = after.ok ? stateOf(ops, after.cur, opts) : null;
  if (st !== null && st !== on) return { ok: false, error: (m.split('|').filter(Boolean)[0] || 'Windows did not accept the change (policy or Tamper Protection may block it)').slice(0, 200) };
  if (!on) { delete bks[id]; }
  store.sect('on')[id] = on ? 1 : 0; store.save();
  return { ok: true, on, warn: m ? m.split('|').filter(Boolean).slice(0, 2).join('; ') : '' };
}

// Which of these tweaks are currently on? defs: {id: ops}
async function detectAll(defs) {
  const ids = Object.keys(defs), flat = [], at = {};
  ids.forEach((id) => { at[id] = [flat.length, defs[id].length]; flat.push(...defs[id]); });
  const rd = await read(flat);
  if (!rd.ok) return { ok: false, error: rd.error };
  const saved = store.sect('on'), out = {};
  ids.forEach((id) => {
    const [s, n] = at[id], cur = {};
    for (let k = 0; k < n; k++) cur[k] = rd.cur[s + k];
    const st = stateOf(defs[id], cur);
    out[id] = st === null ? !!saved[id] : st;
  });
  return { ok: true, state: out };
}
module.exports = { reg, svc, task, cmd, apply, detectAll, read, stateOf, applyScript, readScript };
