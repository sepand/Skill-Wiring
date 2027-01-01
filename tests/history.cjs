// Replays real Spec Kit commits. These changes were reviewed and released, so a "break" here is either a false alarm or a real upstream bug.
// Usage: node history.cjs <spec-kit checkout> [part] [parts]
const { E } = require('./load.cjs'), { execFileSync } = require('child_process');
const repo = process.argv[2], part = +process.argv[3] || 0, parts = +process.argv[4] || 1;
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { maxBuffer: 1e9 }).toString();
const P = ['templates', 'scripts', 'extensions/git', 'extensions/github', 'extensions/agent-context', 'extensions/bug', 'extensions/assess'];
const commits = git('log', '--no-merges', '--format=%H\t%cs\t%s', '--', 'templates/commands', 'templates/*.md', 'scripts/bash', 'extensions/*/commands', 'extensions/*/extension.yml').trim().split('\n').map(l => l.split('\t'));
const blobs = new Map(), text = sha => { if (!blobs.has(sha)) blobs.set(sha, git('cat-file', 'blob', sha)); return blobs.get(sha); };
const tree = c => { const o = {}; for (const l of git('ls-tree', '-r', c, '--', ...P).trim().split('\n')) { const m = l.match(/^\d+ blob (\w+)\t(.+)$/); if (m && E.TEXT_RE.test(m[2]) && !/README|CHANGELOG/.test(m[2])) o[m[2]] = m[1]; } return o; };
const out = [];
commits.forEach(([h, d, s], i) => {
  if (i % parts !== part) return;
  let a; try { a = tree(h + '^'); } catch { return; }
  const b = tree(h), fa = {}, fb = {}; if (JSON.stringify(a) === JSON.stringify(b)) return;
  for (const k in a) fa[k] = text(a[k]); for (const k in b) fb[k] = text(b[k]);
  const c = E.compare(fa, fb);
  out.push({ h: h.slice(0, 8), d, s: s.slice(0, 80), v: c.verdict, breaks: c.breaks.map(x => x.path + ':' + x.line + ' ' + x.title), risks: c.risks.map(x => x.type + ' ' + x.path.split('/').pop() + ':' + x.line + ' ' + x.title + ' | ' + (x.why || '').slice(0, 110)), files: c.changed.length });
});
console.log(JSON.stringify(out));
