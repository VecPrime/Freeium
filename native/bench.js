// A small synthetic benchmark so before/after comparisons have numbers. It is noisy: run it a few times under the same conditions.
const os = require('os'), fs = require('fs'), path = require('path');
const { execFile } = require('child_process');
const store = require('./store');
const now = () => Number(process.hrtime.bigint()) / 1e6;

function cpu() {
  let x = 1.0001, t0 = now(); const N = 60e6;
  for (let i = 0; i < N; i++) { x = x * 1.0000001 + Math.sqrt(i & 1023); if (x > 1e9) x = 1.0001; }
  const ms = now() - t0; return { v: Math.round(N / ms / 1000) / 10, ms };   // million loop steps per ms*1000 → relative score
}
function mem() {
  const a = new Float64Array(8 * 1024 * 1024), b = new Float64Array(8 * 1024 * 1024); a.fill(1.5);
  let t0 = now(), bytes = 0; for (let k = 0; k < 8; k++) { b.set(a); bytes += a.byteLength; }
  const ms = now() - t0; return { v: Math.round(bytes / 1048576 / (ms / 1000)) };
}
function disk() {
  const f = path.join(os.tmpdir(), 'freeium-bench.bin'), size = 96 * 1048576, buf = Buffer.alloc(1048576, 7);
  try {
    let t0 = now(); const fd = fs.openSync(f, 'w'); for (let i = 0; i < 96; i++) fs.writeSync(fd, buf); fs.fsyncSync(fd); fs.closeSync(fd);
    const w = size / 1048576 / ((now() - t0) / 1000);
    t0 = now(); const fr = fs.openSync(f, 'r'); const rb = Buffer.alloc(1048576); while (fs.readSync(fr, rb, 0, rb.length, null) > 0) {} fs.closeSync(fr);
    const r = size / 1048576 / ((now() - t0) / 1000);
    try { fs.unlinkSync(f); } catch (e) {}
    return { w: Math.round(w), r: Math.round(r) };
  } catch (e) { try { fs.unlinkSync(f); } catch (x) {} return { w: 0, r: 0 }; }
}
function jitter() {
  return new Promise((resolve) => {
    const d = []; let n = 0, last = now();
    const tick = () => { const t = now(); d.push(t - last - 1); last = t; if (++n < 250) setTimeout(tick, 1); else { d.sort((a, b) => a - b); resolve({ avg: Math.round(d.reduce((s, v) => s + v, 0) / d.length * 100) / 100, p99: Math.round(d[Math.floor(d.length * .99)] * 100) / 100 }); } };
    setTimeout(tick, 1);
  });
}
function procs() {
  return new Promise((resolve) => {
    const used = Math.round((os.totalmem() - os.freemem()) / 1048576);
    if (process.platform !== 'win32') return resolve({ n: 0, ram: used });
    execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000 }, (e, so) => resolve({ n: e ? 0 : String(so).split(/\r?\n/).filter(Boolean).length, ram: used }));
  });
}
// The CPU, memory and disk loops block for several seconds, so they run in a worker thread. Otherwise the whole window freezes.
function inWorker() {
  return new Promise((resolve) => {
    let W; try { W = require('worker_threads').Worker; } catch (e) { return resolve(null); }
    const code = "const {parentPort}=require('worker_threads');const os=require('os'),fs=require('fs'),path=require('path');const now=" + now.toString() + ";" + [cpu, mem, disk, jitter].map((f) => f.toString()).join(';') + ";(async()=>{const c=cpu(),m=mem(),d=disk(),j=await jitter();parentPort.postMessage({c,m,d,j})})().catch(()=>parentPort.postMessage(null))";
    let done = false, tm = null; const fin = (v) => { if (!done) { done = true; clearTimeout(tm); resolve(v); } };
    try { const w = new W(code, { eval: true }); w.on('message', (v) => { fin(v); w.terminate(); }); w.on('error', () => fin(null)); w.on('exit', () => fin(null)); tm = setTimeout(() => { fin(null); try { w.terminate(); } catch (e) {} }, 120000); } catch (e) { fin(null); }
  });
}
async function run() {
  const w = await inWorker();
  const c = w ? w.c : cpu(), m = w ? w.m : mem(), d = w ? w.d : disk(), j = w ? w.j : await jitter(), p = await procs();
  return { t: Date.now(), cpu: c.v, mem: m.v, dw: d.w, dr: d.r, jit: j.avg, jp99: j.p99, procs: p.n, ram: p.ram, tweaks: Object.keys(store.sect('on')).filter((k) => store.sect('on')[k]).length };
}
function state() { const b = store.sect('bench'); return { ok: true, base: b.base || null, last: b.last || null }; }
async function runAndStore(asBase) {
  const r = await run(), b = store.sect('bench');
  if (asBase) b.base = r; b.last = r; store.save();
  return Object.assign({ ok: true, res: r }, state());
}
module.exports = { run, state, runAndStore };
