// Turns tools/readings/*.txt (line number | reading || what happens without it) into app/data/lines.json, keyed by the text of each line.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path';
const need = createRequire(import.meta.url), { E, specKit } = need('../tests/load.cjs'), L = need('../app/lines.js'), M = E.build(specKit());
const dir = new URL('./readings/', import.meta.url).pathname, lines = {}, bad = [];
for (const f of fs.readdirSync(dir)) {
  const short = path.basename(f, '.txt'), s = M.skills.find(x => x.short === short), us = L.units(s);
  fs.readFileSync(dir + f, 'utf8').split('\n').forEach((t, i) => {
    if (!t.trim()) return; const m = t.match(/^(\d+) \| (.+?)(?: \|\| (.+))?$/), u = m && us.find(x => x.start === +m[1]);
    if (!m || !u) return bad.push(`${f}:${i + 1} ${m ? 'no line starts at ' + m[1] : 'wrong shape'}`);
    if (/[\u2013\u2014]/.test(t)) bad.push(`${f}:${i + 1} long dash`);
    const k = L.key(u.text); if (lines[k]) return bad.push(`${f}:${i + 1} said twice`); lines[k] = m[3] ? [m[2], m[3]] : [m[2]];
  });
}
let all = 0, has = 0; const miss = [];
for (const s of M.skills) for (const u of L.units(s)) { if (['edge', 'close', 'rule'].includes(u.kind)) continue; all++; if (lines[L.key(u.text)]) has++; else miss.push(s.short); }
bad.forEach(b => console.log('BAD', b));
const c = {}; miss.forEach(m => c[m] = (c[m] || 0) + 1);
console.log(`${Object.keys(lines).length} readings cover ${has} of ${all} lines`, c);
fs.writeFileSync(new URL('../app/data/lines.json', import.meta.url), JSON.stringify({ about: 'Readings of each line in the Spec Kit skills at commit 571736d, written by Claude after reading the files and the code that installs them. Keyed by the text of the line, so an edited line loses its reading.', lines }));
process.exitCode = bad.length ? 1 : 0;
