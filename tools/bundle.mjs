// Packs the checker into one file, and the workflow files into app/data for the page.
import fs from 'node:fs'; import path from 'node:path';
const R = new URL('..', import.meta.url).pathname, rd = p => fs.readFileSync(R + p, 'utf8');
const mods = ['app/vendor/js-yaml.min.js', 'app/agents.js', 'app/lines.js', 'app/frame.js', 'app/control.js', 'app/change.js', 'app/prompts.js', 'app/engine.js', 'app/health.js', 'app/phrases-data.js', 'app/phrases.js', 'app/qa.js', 'app/live.js', 'model.cjs', 'live.cjs', 'serve.cjs', 'cli.cjs'];
// The words of the workflow tab come first, because the page that goes into the one file holds them.
fs.writeFileSync(R + 'app/data/workflow.json', JSON.stringify({ commands: rd('workflow/commands.txt').trimEnd(), model: rd('workflow/model.txt').trimEnd(), action: rd('workflow/skill-check.yml').trimEnd(), hook: rd('workflow/pre-commit').trimEnd(), skill: rd('workflow/skill-wiring/SKILL.md').trimEnd() }));
const { gzipSync } = await import('node:zlib'), names = [...rd('page.cjs').matchAll(/'([\w\/.-]+\.(?:html|css|js|json))'/g)].map(m => m[1]);
const packed = `// The files of the page, packed.\nconst Z = ${JSON.stringify(Object.fromEntries(names.map(n => { const z = gzipSync(fs.readFileSync(R + 'app/' + n), { level: 9 }); z[9] = 255; return [n, z.toString('base64')]; })))};\nexports.names = Object.keys(Z); exports.get = p => Object.hasOwn(Z, p) ? require('zlib').gunzipSync(Buffer.from(Z[p], 'base64')) : null;`;
const one = `#!/usr/bin/env node
// Skill Wiring checker, all in one file. Built by tools/bundle.mjs. Try: node skill-wiring.cjs --help
${rd('LICENSE').trimEnd().split('\n').map(x => ('// ' + x).trimEnd()).join('\n')}
'use strict';
const own = {}, made = {};
const at = (dir, p) => p[0] === '.' ? require('path').posix.join(dir, p) : p;
const load = p => { if (!own[p]) return require(p); if (!made[p]) { made[p] = { exports: {} }; own[p](made[p], made[p].exports, q => load(at(require('path').posix.dirname(p), q))); } return made[p].exports; };
${mods.map(p => `own[${JSON.stringify(p)}] = function (module, exports, require) {\n${rd(p).replace(/^#!.*\n/, '')}\n};`).join('\n')}
own["page.cjs"] = function (module, exports, require) {
${packed}
};
load('cli.cjs');
`;
fs.writeFileSync(R + 'workflow/skill-wiring.cjs', one); fs.mkdirSync(R + 'workflow/skill-wiring/scripts', { recursive: true }); fs.writeFileSync(R + 'workflow/skill-wiring/scripts/skill-wiring.cjs', one);

// a plain zip, with the same bytes every time
const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const { deflateRawSync } = await import('node:zlib'), parts = [], dir = []; let off = 0;
for (const f of ['LICENSE', 'README.md', 'skill-wiring.cjs', 'skill-check.yml', 'pre-commit', 'skill-wiring/SKILL.md', 'skill-wiring/scripts/skill-wiring.cjs']) {
  const raw = fs.readFileSync(R + (f === 'LICENSE' ? '' : 'workflow/') + f), z = deflateRawSync(raw, { level: 9 }), name = Buffer.from('skill-wiring/' + f), h = Buffer.alloc(30), c = Buffer.alloc(46);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x5d9e, 12); h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x0314, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(off, 42);
  parts.push(h, name, z); dir.push(c, name); off += 30 + name.length + z.length;
}
const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 8); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(off, 16);
fs.writeFileSync(R + 'app/data/skill-wiring.zip', Buffer.concat([...parts, d, e])); console.log('one file', one.length, 'zip', off + d.length + 22);
