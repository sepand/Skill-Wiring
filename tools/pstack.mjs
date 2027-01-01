// Makes app/data/pstack.json from a checkout of github.com/cursor/plugins. Only text that the checks read is kept. Everything else is listed by name.
// Usage: node tools/pstack.mjs <checkout>
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const repo = process.argv[2], root = path.join(repo, 'pstack'), git = (...a) => execFileSync('git', ['-C', repo, ...a]).toString().trim(), out = [], ver = JSON.parse(fs.readFileSync(path.join(root, '.cursor-plugin/plugin.json'), 'utf8')).version;
out.push({ meta: { name: 'pstack', repo: 'cursor/plugins', commit: git('rev-parse', '--short', 'HEAD'), date: git('log', '-1', '--format=%cs'), version: ver, by: 'Lauren Tan', license: 'MIT' } });
(function walk(d) { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const p = d ? d + '/' + f.name : f.name; if (f.isDirectory()) { walk(p); continue; } if (!f.isFile()) continue;
  const code = /\.(ts|mjs|js|sh)$/.test(p) && !/(^|\/)(tests?|fixtures?|__tests__)\/|\.test\./.test(p), keep = /\.(md|mdc)$/.test(p) && !/(^|\/)(tests?|fixtures?)\//.test(p) || /(^|\/)(plugin|hooks|marketplace|settings|\.?mcp)\.json$/.test(p) || code || p === 'LICENSE';
  out.push({ path: p, text: keep ? fs.readFileSync(path.join(root, p), 'utf8') : null }); } })('');
fs.writeFileSync(new URL('../app/data/pstack.json', import.meta.url), JSON.stringify(out)); console.log(out.length - 1, 'files', fs.statSync(new URL('../app/data/pstack.json', import.meta.url)).size);
