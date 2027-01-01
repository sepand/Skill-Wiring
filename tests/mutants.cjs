// Breaks one pointer at a time, everywhere, and counts how many the checks notice.
const { E, specKit } = require('./load.cjs'), src = specKit(), M = E.build(src), tally = {}, missed = [];
const part = +process.argv[2] || 0, parts = +process.argv[3] || 1; let id = 0;
const line = (p, l, a, b) => { const t = src[p].split('\n'); if (!t[l - 1].includes(a)) return null; t[l - 1] = t[l - 1].replace(a, () => b); return { ...src, [p]: t.join('\n') }; };
const go = (kind, name, f) => { if (!f || id++ % parts !== part) return; const c = E.compare(src, f), t = tally[kind] = tally[kind] || [0, 0]; t[1]++; if (c.breaks.length) t[0]++; else missed.push(kind + ': ' + name + ' -> ' + c.verdict); };
for (const s of M.skills) {
  for (const c of s.calls) { go('script name', s.short + ' ' + c.ref, line(s.path, c.line, c.ref, c.ref.replace(/(\.\w+)$/, '-x$1'))); for (const f of c.flags) go('script option', s.short + ' ' + f, line(s.path, c.line, f, f + 'x')); }
  for (const [k, l] of s.keys) go('returned value', s.short + ' ' + k, line(s.path, l, k, k + '_X'));
  for (const x of s.handoffs) go('handoff', s.short + ' ' + x.agent, line(s.path, x.line, x.agent, x.agent + 'x'));
  for (const r of s.refs) if (/^__/.test(r.text)) { go('skill name', s.short + ' ' + r.text, line(s.path, r.line, r.text, r.text.replace(/__$/, 'X__'))); }
  const t = s.doc; for (const h of t.headings) { const bare = h.title.replace(/\s*\(.*$/, ''); if (/\s/.test(bare) && t.lines.some((L, i) => i !== h.line - 1 && !/^#/.test(L) && new RegExp('(?:to the|see|in) ' + bare).test(L))) go('section', s.short + ' ' + h.title, line(s.path, h.line, h.title, 'Renamed Part')); }
}
for (const x of M.exts) for (const h of x.hooks) go('hook', x.id + ' ' + h.event, (() => { const t = src[x.path].split('\n'), i = h.line; if (!t[i].includes(h.command)) return null; t[i] = t[i].replace(h.command, h.command + 'x'); return { ...src, [x.path]: t.join('\n') }; })());
for (const [t, p] of Object.entries(M.templates)) if (M.edges.some(e => e.to === 'template:' + t)) { const f = { ...src }; f[p.replace('.md', '-old.md')] = f[p]; delete f[p]; go('template file', t, f); }
for (const p of Object.keys(M.scripts)) if (M.edges.some(e => e.script === p)) { const f = { ...src }; delete f[p]; go('script file', p, f); }
console.log(JSON.stringify({ tally, missed }));
