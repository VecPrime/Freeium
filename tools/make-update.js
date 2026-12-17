// Usage: node tools/make-update.js https://your-host/freeium   "Note one" "Note two"
// Writes update-out/freeium.html and update-out/latest.json. Upload both files to that address.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const base = (process.argv[2] || '').replace(/\/$/, ''); const notes = process.argv.slice(3);
if (!base) { console.log('Give the https folder you will upload to, e.g. https://you.github.io/freeium'); process.exit(1); }
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'freeium.html'));
const ver = (html.toString('utf8').match(/name="freeium-ui" content="([\d.]+)"/) || [])[1];
if (!ver) { console.log('No <meta name="freeium-ui"> version in app/freeium.html'); process.exit(1); }
const out = path.join(__dirname, '..', 'update-out'); fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'freeium.html'), html);
fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify({ version: ver, html: base + '/freeium.html', sha256: crypto.createHash('sha256').update(html).digest('hex'), minApp: '1.0.0', notes }, null, 2));
console.log('Version ' + ver + ' ready in update-out/. Set "manifest": "' + base + '/latest.json" in app/update.json before building.');
