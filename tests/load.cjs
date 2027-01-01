const fs = require('fs'), path = require('path');
exports.E = require('../app/engine.js');
exports.specKit = () => { const o = {}; for (const r of JSON.parse(fs.readFileSync(path.join(__dirname, '../app/data/spec-kit.json')))) if (r.path) o[r.path] = r.text; return o; };
exports.folder = (root, E = exports.E) => { const o = {}; (function w(d) { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { if (/^(\.git|node_modules)$/.test(f.name)) continue; const p = d ? d + '/' + f.name : f.name; if (f.isDirectory()) w(p); else if (E.TEXT_RE.test(p) && fs.statSync(path.join(root, p)).size < 2e6) o[p] = fs.readFileSync(path.join(root, p), 'utf8'); } })(''); return o; };
