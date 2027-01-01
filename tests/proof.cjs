// Runs Spec Kit's real bash and Python scripts in a throwaway project and compares what they do with what the engine says they do.
const { E, specKit } = require('./load.cjs'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const src = specKit(), M = E.build(src), root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillproof-'));
const w = (p, t, m) => { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t, { mode: m || 0o644 }); };
for (const p in src) if (/^(scripts|templates|extensions)\//.test(p)) w('.specify/' + p, src[p], 0o755);
w('.specify/feature.json', '{"feature_directory":"specs/001-demo"}'); w('.specify/memory/constitution.md', '# C\n');
for (const f of ['spec.md', 'plan.md', 'tasks.md', 'research.md']) w('specs/001-demo/' + f, '# x\n');
const run = (file, args) => spawnSync(/py$/.test(file) ? 'python3' : 'bash', [path.join('.specify', file), ...args], { cwd: root, encoding: 'utf8', timeout: 20000, env: { ...process.env, SPECIFY_INIT_DIR: '' } });
let good = 0, bad = [];
const same = (what, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) good++; else bad.push(`${what}: script ${JSON.stringify(a)} engine ${JSON.stringify(b)}`); };
for (const s of M.skills) for (const c of s.calls.filter(c => c.fm && /^(sh|py)$/.test(c.variant))) {
  const sc = M.scripts[c.file], r = run(c.file, c.args); let real = null; try { real = Object.keys(JSON.parse(r.stdout.trim().split('\n').pop())); } catch { bad.push(`${c.file} ${c.args.join(' ')} exit ${r.status} ${r.stderr.slice(0, 120)}`); continue; }
  const said = [...E.keysFor(sc, new Set(c.flags)).keys()];
  if (c.variant === 'sh') same(`${s.short} keys`, real.sort(), said.sort()); else same(`${s.short} py keys are a subset`, real.filter(k => !said.includes(k)), []);
  for (const k of s.keys.keys()) same(`${s.short} ${c.variant} returns ${k}`, real.includes(k), true);
  for (const f of c.flags) { // misspell each option: does the script refuse it, as the engine claims?
    const a = c.args.map(x => x === f ? f + 'x' : x), q = run(c.file, a), p = s.path, t = src[p].split('\n'); t[c.line - 1] = t[c.line - 1].replace(f, f + 'x');
    const v = E.compare(src, { ...src, [p]: t.join('\n') }); same(`${s.short} ${c.variant} ${f}x refused`, q.status !== 0, v.breaks.length > 0);
  }
  const j = c.args.filter(x => x !== '--json'), q = run(c.file, j); let isJson = true; try { JSON.parse(q.stdout); } catch { isJson = false; } same(`${s.short} ${c.variant} without --json is not JSON`, isJson, false);
}
fs.rmSync(root, { recursive: true, force: true });
console.log(`real scripts agree with the engine on ${good} of ${good + bad.length} points`); for (const b of bad) console.log('  ', b);
