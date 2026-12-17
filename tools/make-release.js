// Used by the GitHub release workflow: writes release/update.json and release/freeium.html for the live updater.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const repo = process.argv[2], tag = process.argv[3], notes = process.argv.slice(4);
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'freeium.html'));
const ver = (html.toString('utf8').match(/name="freeium-ui" content="([\d.]+)"/) || [])[1];
if (!repo || !tag || !ver) { console.error('usage: make-release.js owner/repo vX.Y.Z [notes...]'); process.exit(1); }
const dl = 'https://github.com/' + repo + '/releases/download/' + tag + '/';
const out = path.join(__dirname, '..', 'release'); fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'freeium.html'), html);
fs.writeFileSync(path.join(out, 'update.json'), JSON.stringify({ version: ver, html: dl + 'freeium.html', sha256: crypto.createHash('sha256').update(html).digest('hex'), minApp: '1.0.0', appUrl: dl + 'Freeium-Setup-' + tag.replace(/^v/, '') + '.exe', notes }, null, 2));
console.log('UI ' + ver + ' ready for ' + tag);
