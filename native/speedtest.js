// Native speed test against Cloudflare's speed servers (Node, no browser limits).
// Idle latency, sustained download/upload over several parallel connections (slow-start excluded),
// and latency measured while the line is busy (bufferbloat).
const https = require('https');
const { performance } = require('perf_hooks');
const HOST = process.env.FZ_SPEED_HOST || 'speed.cloudflare.com', PORT = process.env.FZ_SPEED_PORT ? +process.env.FZ_SPEED_PORT : 443;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (n) => new https.Agent({ keepAlive: true, maxSockets: n || 8 });
const med = (a) => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

function req(agent, path, o = {}) {
  return new Promise((res, rej) => {
    const h = { 'User-Agent': 'Freeium', 'Accept-Encoding': 'identity' };
    if (o.body) { h['Content-Length'] = o.body.length; h['Content-Type'] = 'application/octet-stream'; }
    const r = https.request({ host: HOST, port: PORT, path, method: o.method || 'GET', agent, headers: h }, (resp) => {
      const chunks = [];
      resp.on('data', (d) => { if (o.onData) o.onData(d.length); if (o.json) chunks.push(d); });
      resp.on('end', () => res(o.json ? Buffer.concat(chunks).toString('utf8') : resp.statusCode));
      resp.on('error', rej);
    });
    r.on('error', rej);
    r.setTimeout(12000, () => r.destroy(new Error('timeout')));
    if (o.body) r.write(o.body);
    r.end();
  });
}
// Latency = time until the first response byte on an already-open connection, minus the time Cloudflare says it spent
// on the request (Server-Timing). A fresh TLS handshake is never counted: only reused sockets are accepted.
function ttfb(ag, path) {
  return new Promise((res, rej) => {
    const t = performance.now();
    const r = https.request({ host: HOST, port: PORT, path, method: 'GET', agent: ag, headers: { 'User-Agent': 'Freeium', 'Accept-Encoding': 'identity' } }, (resp) => {
      const ms = performance.now() - t;
      const st = String(resp.headers['server-timing'] || ''); const m = st.match(/dur=([\d.]+)/);
      resp.on('error', rej); resp.on('end', () => res({ ms: Math.max(0.5, ms - (m ? parseFloat(m[1]) : 0)), reused: !!r.reusedSocket }));
      resp.resume();
    });
    r.on('error', rej);
    r.setTimeout(8000, () => r.destroy(new Error('timeout')));
    r.end();
  });
}
async function pingOnce(ag) { const r = await ttfb(ag, '/__down?bytes=0&r=' + Math.random()); return r.ms; }
async function pingReused(ag) { for (let i = 0; i < 3; i++) { const r = await ttfb(ag, '/__down?bytes=0&r=' + Math.random()); if (r.reused) return r.ms; } throw new Error('no reused connection'); }

function pinger(ag, store, isStop) { (async () => { while (!isStop()) { try { store.push(await pingReused(ag)); } catch (e) {} await sleep(220); } })(); }

async function phase(kind, emit, ping0) {
  const ag = mk(8), pAg = mk(1), lp = [];
  await pingOnce(pAg).catch(() => {});
  let stop = false, bytes = 0;
  const WARM = kind === 'down' ? 1500 : 1500, DUR = kind === 'down' ? 8000 : 7000;
  const chunk = Buffer.alloc(1000000, 97);
  const worker = async () => {
    while (!stop) {
      try {
        if (kind === 'down') await req(ag, '/__down?bytes=25000000&r=' + Math.random(), { onData: (n) => { bytes += n; } });
        else { await req(ag, '/__up?r=' + Math.random(), { method: 'POST', body: chunk }); bytes += chunk.length; }
      } catch (e) { if (stop) break; await sleep(120); }
    }
  };
  const ws = Array.from({ length: 6 }, worker);
  pinger(pAg, lp, () => stop);
  const t0 = performance.now();
  let mark = 0, markB = 0, prevT = t0, prevB = 0, ema = 0;
  await new Promise((done) => {
    const iv = setInterval(() => {
      const now = performance.now(), el = now - t0;
      const inst = (bytes - prevB) * 8 / ((now - prevT) / 1000) / 1e6; prevT = now; prevB = bytes;
      ema = ema ? ema * 0.6 + inst * 0.4 : inst;
      if (!mark && el >= WARM) { mark = now; markB = bytes; }
      emit('speed', { phase: kind, value: ema, frac: Math.min(1, el / (WARM + DUR)) });
      if (el >= WARM + DUR) { clearInterval(iv); done(); }
    }, 250);
  });
  stop = true;
  const el = (performance.now() - mark) / 1000;
  const mbps = (bytes - markB) * 8 / el / 1e6;
  ag.destroy(); pAg.destroy();
  return { mbps, loaded: med(lp) };
}

async function run(emit) {
  const ag = mk(2);
  try { await pingOnce(ag); } catch (e) { ag.destroy(); return { ok: false, error: 'Could not reach the Cloudflare speed server. Check your connection or firewall.' }; }
  let meta = {}; try { meta = JSON.parse(await req(ag, '/meta', { json: true })); } catch (e) {}
  const pg = [];
  for (let i = 0; i < 14; i++) { try { pg.push(await pingReused(ag)); emit('speed', { phase: 'ping', value: med(pg), frac: (i + 1) / 14 }); } catch (e) {} await sleep(90); }
  ag.destroy();
  if (pg.length < 4) return { ok: false, error: 'The connection dropped during the test.' };
  const ping = med(pg); let jd = 0; for (let i = 1; i < pg.length; i++) jd += Math.abs(pg[i] - pg[i - 1]);
  const d = await phase('down', emit, ping);
  const u = await phase('up', emit, ping);
  const dl = Math.max(0, d.loaded - ping), ul = Math.max(0, u.loaded - ping);
  const colo = meta.colo && typeof meta.colo === 'object' ? (meta.colo.city || meta.colo.iata) : (meta.city || meta.colo || '');
  return { ok: true, T: { ping: Math.max(1, Math.round(ping)), jit: Math.round(jd / Math.max(1, pg.length - 1)), down: Math.round(d.mbps * 10) / 10, up: Math.round(u.mbps * 10) / 10, dl: Math.round(dl), ul: Math.round(ul), load: Math.round(Math.max(dl, ul)) }, server: colo || '', isp: meta.asOrganization || '' };
}
module.exports = { run };
