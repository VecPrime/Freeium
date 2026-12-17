// Native layer for Freeium. Everything here runs in the main process, never in the page.
const os = require('os');
const dns = require('dns');
const { execFile } = require('child_process');
const { performance } = require('perf_hooks');

const isWin = process.platform === 'win32';

function ps(script, timeout = 30000) {
  return new Promise((resolve) => {
    if (!isWin) return resolve({ ok: false, error: 'Windows only' });
    const full = "$ErrorActionPreference='Stop';" + script;
    const enc = Buffer.from(full, 'utf16le').toString('base64');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message || 'failed').trim().split(/\r?\n/).filter(Boolean)[0] || 'failed';
          return resolve({ ok: false, error: msg.slice(0, 200) });
        }
        resolve({ ok: true, out: String(stdout || '') });
      });
  });
}

async function isAdmin() {
  const r = await ps("([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)");
  return r.ok && /true/i.test(r.out);
}

async function info(version) {
  return { platform: process.platform, admin: isWin ? await isAdmin() : false, version, host: os.hostname() };
}

// ---------- adapters ----------
function parseWlan(txt) {
  const get = (k) => { const m = txt.match(new RegExp('^\\s*' + k + '\\s*:\\s*(.+)$', 'mi')); return m ? m[1].trim() : ''; };
  if (!/State\s*:\s*connected/i.test(txt)) return null;
  return {
    ssid: get('SSID'), signal: parseInt(get('Signal'), 10) || null, band: get('Band'), channel: get('Channel'),
    radio: get('Radio type'), rx: get('Receive rate \\(Mbps\\)'), tx: get('Transmit rate \\(Mbps\\)')
  };
}

async function adapters() {
  if (!isWin) {
    const list = [];
    const ifs = os.networkInterfaces();
    for (const k of Object.keys(ifs)) {
      const a = (ifs[k] || []).find((x) => x.family === 'IPv4' && !x.internal);
      if (a) list.push({ name: k, desc: k, link: '', kind: /^(wl|wi)/i.test(k) ? 'Wi-Fi' : 'Ethernet', ip: a.address });
    }
    return { ok: true, adapters: list, wifi: null };
  }
  const r = await ps("$a=@(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object { $ip=(Get-NetIPAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1).IPAddress; [pscustomobject]@{name=$_.Name;desc=$_.InterfaceDescription;link=$_.LinkSpeed;media=[string]$_.PhysicalMediaType;ip=$ip} });ConvertTo-Json -InputObject $a -Compress");
  if (!r.ok) return r;
  let list = [];
  try { list = JSON.parse(r.out || '[]'); } catch (e) { list = []; }
  list = list.map((a) => ({ name: a.name, desc: a.desc, link: a.link, ip: a.ip, kind: /802\.11/.test(a.media) ? 'Wi-Fi' : 'Ethernet' }));
  let wifi = null;
  if (list.some((a) => a.kind === 'Wi-Fi')) {
    const w = await new Promise((res) => execFile('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true }, (e, so) => res(e ? '' : String(so))));
    wifi = parseWlan(w);
  }
  return { ok: true, adapters: list, wifi };
}

// ---------- DNS ----------
const DOMAINS = ['google.com', 'amazon.com', 'microsoft.com', 'wikipedia.org', 'cloudflare.com', 'netflix.com'];
function dnsQuery(ip) {
  return new Promise((resolve, reject) => {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return reject(new Error('bad address'));
    const r = new dns.Resolver({ timeout: 3000, tries: 1 });
    r.setServers([ip]);
    const name = Math.random().toString(36).slice(2, 10) + '.' + DOMAINS[(Math.random() * DOMAINS.length) | 0];
    const t0 = performance.now();
    r.resolve4(name, (err) => {
      const ms = performance.now() - t0;
      // NXDOMAIN / NODATA still means the server answered, which is what we time.
      if (!err || err.code === 'ENOTFOUND' || err.code === 'ENODATA') return resolve(ms);
      reject(new Error(err.code || 'failed'));
    });
  });
}

async function setDns(ips) {
  if (ips && (!Array.isArray(ips) || !ips.length || !ips.every((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x)))) return { ok: false, error: 'bad address' };
  const act = ips ? `Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses (${ips.map((x) => `'${x}'`).join(',')})` : 'Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ResetServerAddresses';
  const r = await ps(`Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object { ${act} }; Clear-DnsClientCache`);
  return r.ok ? { ok: true } : r;
}
async function flushDns() { const r = await ps('Clear-DnsClientCache'); return r.ok ? { ok: true } : r; }

// ---------- network tweaks ----------
const SP = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile";
const set = (p, n, t, v) => `if(-not(Test-Path '${p}')){New-Item -Path '${p}' -Force | Out-Null};Set-ItemProperty -Path '${p}' -Name '${n}' -Value ${v} -Type ${t};`;
const del = (p, n) => `Remove-ItemProperty -Path '${p}' -Name '${n}' -ErrorAction SilentlyContinue;`;
const TCPI = "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces";
const perIface = (inner) => `Get-ChildItem '${TCPI}' | ForEach-Object { $p=$_.PSPath; ${inner} };`;
const DNSC = "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters";
const adv = (kw, v) => `Get-NetAdapter -Physical | ForEach-Object { try { Set-NetAdapterAdvancedProperty -Name $_.Name -RegistryKeyword '${kw}' -RegistryValue ${v} } catch {} };`;

const TW = {
  nag: [perIface(`Set-ItemProperty -Path $p -Name TCPNoDelay -Value 1 -Type DWord`), perIface(`Remove-ItemProperty -Path $p -Name TCPNoDelay -ErrorAction SilentlyContinue`)],
  ack: [perIface(`Set-ItemProperty -Path $p -Name TcpAckFrequency -Value 1 -Type DWord`), perIface(`Remove-ItemProperty -Path $p -Name TcpAckFrequency -ErrorAction SilentlyContinue`)],
  thr: [set(SP, 'NetworkThrottlingIndex', 'DWord', '([int]-1)'), set(SP, 'NetworkThrottlingIndex', 'DWord', 10)],
  qos: [
    set(SP + '\\Tasks\\Games', 'GPU Priority', 'DWord', 8) + set(SP + '\\Tasks\\Games', 'Priority', 'DWord', 6) + set(SP + '\\Tasks\\Games', 'Scheduling Category', 'String', "'High'") + set(SP + '\\Tasks\\Games', 'SFIO Priority', 'String', "'High'"),
    set(SP + '\\Tasks\\Games', 'GPU Priority', 'DWord', 8) + set(SP + '\\Tasks\\Games', 'Priority', 'DWord', 2) + set(SP + '\\Tasks\\Games', 'Scheduling Category', 'String', "'Medium'") + set(SP + '\\Tasks\\Games', 'SFIO Priority', 'String', "'Normal'")
  ],
  dnsc: [
    set(DNSC, 'CacheHashTableBucketSize', 'DWord', 1) + set(DNSC, 'CacheHashTableSize', 'DWord', 384) + set(DNSC, 'MaxCacheEntryTtlLimit', 'DWord', 64000) + set(DNSC, 'MaxSOACacheEntryTtlLimit', 'DWord', 301),
    ['CacheHashTableBucketSize', 'CacheHashTableSize', 'MaxCacheEntryTtlLimit', 'MaxSOACacheEntryTtlLimit'].map((n) => del(DNSC, n)).join('')
  ],
  tun: ['netsh int tcp set global autotuninglevel=restricted | Out-Null;', 'netsh int tcp set global autotuninglevel=normal | Out-Null;'],
  rss: ['netsh int tcp set global rss=enabled | Out-Null;', ''],
  lso: ["Get-NetAdapter -Physical | ForEach-Object { try { Disable-NetAdapterLso -Name $_.Name } catch {} };", "Get-NetAdapter -Physical | ForEach-Object { try { Enable-NetAdapterLso -Name $_.Name } catch {} };"],
  res: [set('HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Psched', 'NonBestEffortLimit', 'DWord', 0), del('HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Psched', 'NonBestEffortLimit')],
  ecn: ['netsh int tcp set global ecncapability=disabled | Out-Null;', 'netsh int tcp set global ecncapability=default | Out-Null;'],
  pwr: ["Get-NetAdapter -Physical | ForEach-Object { try { Set-NetAdapterPowerManagement -Name $_.Name -AllowComputerToTurnOffDevice Disabled } catch {} };", "Get-NetAdapter -Physical | ForEach-Object { try { Set-NetAdapterPowerManagement -Name $_.Name -AllowComputerToTurnOffDevice Enabled } catch {} };"],
  eee: [adv('*EEE', 0), adv('*EEE', 1)],
  imod: [adv('*InterruptModeration', 0), adv('*InterruptModeration', 1)],
  nbt: [
    "Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces' | ForEach-Object { Set-ItemProperty -Path $_.PSPath -Name NetbiosOptions -Value 2 -Type DWord };",
    "Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces' | ForEach-Object { Set-ItemProperty -Path $_.PSPath -Name NetbiosOptions -Value 0 -Type DWord };"
  ],
  ip6: [set('HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters', 'DisabledComponents', 'DWord', 32), del('HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters', 'DisabledComponents')]
  // scan and band are adapter-vendor specific, so they are left out on purpose rather than guessed.
};

async function tweak(id, on) {
  const t = TW[id];
  if (!t) return { ok: false, error: 'Not supported on this adapter yet' };
  const s = t[on ? 0 : 1];
  if (!s) return { ok: true };
  const r = await ps(s);
  return r.ok ? { ok: true } : r;
}

module.exports = { isAdmin, info, adapters, dnsQuery, setDns, flushDns, tweak, parseWlan, TW };
