const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('freeium', {
  desktop: true,
  win: { min: () => call('win:min'), max: () => call('win:max'), close: () => call('win:close') },
  info: () => call('sys:info'),
  adapters: () => call('net:adapters'),
  dnsQuery: (ip) => call('net:dnsQuery', ip),
  setDns: (ips) => call('net:setDns', ips),
  flushDns: () => call('net:flushDns'),
  tweak: (id, on) => call('net:tweak', id, on),
  call: (name, ...a) => call('call', name, ...a),
  on: (cb) => { const f = (_e, ch, d) => cb(ch, d); ipcRenderer.on('ev', f); return () => ipcRenderer.removeListener('ev', f); }
});
