// Builds the Spec Kit example the page opens with. Usage: node make-data.mjs <spec-kit checkout> <out.json>
// Output: a JSON array, one file per line. Spec Kit is MIT licensed; its LICENSE is included as a record.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const [src, out] = process.argv.slice(2), want = [];
const walk = d => { for (const f of fs.readdirSync(path.join(src, d), { withFileTypes: true })) { const p = d + '/' + f.name; f.isDirectory() ? walk(p) : want.push(p); } };
for (const d of ['templates', 'scripts', ...['git', 'github', 'agent-context', 'bug', 'assess'].map(e => 'extensions/' + e)]) walk(d);
const keep = want.filter(p => /\.(md|ya?ml|json|sh|ps1|py)$/.test(p) && !/README|CHANGELOG|vscode-settings/.test(p)).sort();
const git = (...a) => execFileSync('git', ['-C', src, ...a]).toString().trim();
const ver = fs.readFileSync(path.join(src, 'pyproject.toml'), 'utf8').match(/^version = "(.+)"/m)[1];
const rows = [{ meta: { name: 'Spec Kit', repo: 'github/spec-kit', version: ver, commit: git('log', '-1', '--format=%H'), date: git('log', '-1', '--format=%cs'), license: 'MIT, Copyright GitHub, Inc.' } }, { path: 'LICENSE', text: fs.readFileSync(path.join(src, 'LICENSE'), 'utf8') }, ...keep.map(p => ({ path: p, text: fs.readFileSync(path.join(src, p), 'utf8') }))];
fs.writeFileSync(out, '[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]\n');
console.log(rows.length - 2, 'files', fs.statSync(out).size, 'bytes');
