// Small JSON state file: backups of original values, restore-point metadata, which tweaks are on.
const fs = require('fs'), path = require('path');
let file = null, cache = null;
function init(dir) { file = path.join(dir, 'freeium-state.json'); try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { cache = {}; } }
function get() { if (!cache) cache = {}; return cache; }
function save() { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(cache, null, 1)); } catch (e) {} }
function sect(k) { const s = get(); return s[k] || (s[k] = {}); }
module.exports = { init, get, save, sect };
