// What a change adds, removes and alters, across skills, scripts, hooks, permissions, tool servers and plugin files.
// Also reads a pull request's diff and puts it on top of a set of files.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./control.js')); else root.SkillChange = make(root.SkillControl); })(typeof self !== 'undefined' ? self : this, CT => {
  const flat = t => String(t || '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim(), low = t => flat(t).toLowerCase(), base = p => p.slice(p.lastIndexOf('/') + 1), cut = (t, n = 140) => { t = flat(t); return t.length > n ? t.slice(0, n - 3).trimEnd() + '...' : t; };
  const ORDER = ['Skill', 'Agent', 'Command', 'Section or step', 'Firm rule', 'Setting', 'Hands over to', 'File it makes', 'What it checks', 'Script', 'Script option', 'Template', 'Add-on hook', 'Hook', 'Permission', 'Tool server', 'Tool grant', 'Background program', 'Plugin', 'Other file'];
  const CONTROL = new Set(['Add-on hook', 'Hook', 'Permission', 'Tool server', 'Tool grant', 'Background program']);

  function items(M, E, only) {
    const on = p => !only || only.has(p); // everything that can be there or not, each with a key that survives a small edit
    const out = new Map(), put = (cat, key, name, sig, path, line, more) => { let k = cat + '|' + key; while (out.has(k)) k += '+'; out.set(k, { cat, name, sig, path, line: line || 1, ...more }); };
    const kind = s => s.form === 'agent' ? 'Agent' : s.form === 'command' && !/^speckit/.test(s.id) ? 'Command' : 'Skill', seen = new Set();
    for (const s of M.skills) {
      const id = s.path; seen.add(s.path); if (!on(id)) continue; put(kind(s), id, s.id, s.doc.lines.join('\n'), s.path, 1, { whole: true, desc: cut(s.desc, 200) });
      for (const p of E.parts(s)) if (p.kind !== 'settings') put('Section or step', id + '|' + low(p.title).replace(/^(?:step\s*)?\d+[.:)]?\s*/, ''), flat(p.title), s.doc.lines.slice(p.start - 1, p.end).join('\n').replace(/^\s*(#+\s*)?(?:step\s*)?\d+[.:)]\s*/i, ''), s.path, p.start, { of: s.id, start: p.start });
      for (const q of E.rulesIn(s, 1, 1e6)) put('Firm rule', id + '|' + low(q.text).replace(/^\W*\d+[.)]\s*/, ''), cut(q.text), '', s.path, q.line, { of: s.id });
      for (const [k, v] of Object.entries(s.doc.fm || {})) if (!/^(?:hooks|allowed-tools|disallowed-tools|tools|handoffs|scripts|name)$/.test(k)) put('Setting', id + '|' + k, k, JSON.stringify(v), s.path, 1 + Math.max(0, s.doc.lines.findIndex(L => L.startsWith(k + ':'))), { of: s.id, value: cut(typeof v === 'string' ? v : JSON.stringify(v), 90) });
      const es = M.edges.filter(e => e.from === s.id); for (const e of es) { if (e.kind === 'handoff') put('Hands over to', id + '|' + e.to, e.to, String(e.send || false), e.path, e.line, { of: s.id }); if (e.kind === 'writes' && !out.has('File it makes|' + id + '|' + e.to)) put('File it makes', id + '|' + e.to, e.to === 'code' ? 'your code' : e.to, '', e.path, e.line, { of: s.id }); }
      for (const c of s.compares || []) for (const v of c.vs.length ? c.vs : ['each other']) put('What it checks', id + '|' + (c.what.join() || c.thing) + '|' + v, `${c.what.map(w => w === 'code' ? 'your code' : w).join(', ') || c.thing} against ${v === 'code' ? 'your code' : v}`, '', s.path, c.line, { of: s.id });
    }
    for (const [p, x] of Object.entries(M.scripts)) { seen.add(p); if (on(p)) put('Script', p, p, M.files[p], p, 1, { whole: true }); if (on(p)) for (const f of x.flags ? x.flags.keys ? x.flags.keys() : x.flags : []) put('Script option', p + '|' + f, f, '', p, 1, { of: base(p) }); }
    for (const [n, p] of Object.entries(M.templates)) { seen.add(p); if (on(p)) put('Template', p, p, M.files[p], p, 1, { whole: true }); }
    const L = CT.layers(M); for (const f of L.files) seen.add(f); for (const x of M.exts) seen.add(x.path);
    for (const h of L.hooks) if (on(h.path)) put('Hook', h.path + '|' + h.ev + '|' + h.matcher + '|' + (h.run[0] ? h.run[0].ref : h.cmd.slice(0, 80)), `${h.ev}${h.matcher ? ` on ${cut(h.matcher, 60)}` : ''} runs ${h.run[0] ? h.run[0].ref : cut(h.cmd, 70)}`, JSON.stringify([h.cmd, h.args, h.closed, h.only, h.kind]), h.path, h.line, { blocks: h.blocks || h.stage === 'before', stage: h.stage });
    for (const a of L.addons) if (on(a.path)) put('Add-on hook', a.path + '|' + a.ev + '|' + a.cmd, `${a.ev} runs ${a.cmd}`, String(a.optional), a.path, a.line, { always: !a.optional });
    for (const x of L.rules) if (on(x.path)) put('Permission', x.path + '|' + x.kind + '|' + (/mode|sandbox/.test(x.kind) ? '' : x.rule), x.kind === 'mode' ? `mode: ${x.rule}` : `${x.kind} ${x.rule}`, x.rule, x.path, x.line, { kind: x.kind, rule: x.rule });
    for (const x of L.servers) if (on(x.path)) put('Tool server', x.path + '|' + x.name, x.name, x.reach, x.path, x.line, { reach: cut(x.reach, 90), remote: x.remote });
    for (const g of L.grants) if (on(g.path)) for (const t of g.tools) put('Tool grant', g.path + '|' + g.kind + '|' + t, t, '', g.path, g.line, { of: g.skill, kind: g.kind });
    for (const x of L.programs) if (on(x.path)) put('Background program', x.path + '|' + x.name, x.name, x.cmd, x.path, x.line, { cmd: cut(x.cmd, 90) });
    for (const x of L.plugins) if (on(x.path)) put('Plugin', x.path, x.name, JSON.stringify([x.version, x.parts]), x.path, 1, { version: x.version });
    for (const x of M.exts) if (on(x.path)) put('Plugin', x.path, x.name || x.id, x.text, x.path, 1, {});
    for (const p of M.names) if (!seen.has(p) && on(p)) put('Other file', p, p, typeof M.files[p] === 'string' ? M.files[p] : '', p, 1, { whole: true });
    return out;
  }
  const like = (a, b) => { const g = t => { const s = new Set(); for (const w of low(t).split(/\W+/)) if (w.length > 2) s.add(w); return s; }, x = g(a), y = g(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.max(1, x.size + y.size - n); };

  // Does a change to a control make it looser or tighter? null when it is neither or cannot be told.
  function lean(x, how, was) {
    const add = how === 'added';
    if (x.cat === 'Permission') { if (x.kind === 'allow') return add ? ['looser', 'It now runs without asking you.'] : how === 'removed' ? ['tighter', 'It asks you again.'] : null; if (x.kind === 'deny') return add ? ['tighter', 'The software now refuses it.'] : how === 'removed' ? ['looser', 'The software no longer refuses it.'] : null; if (x.kind === 'ask') return add ? ['tighter', 'You are asked first.'] : how === 'removed' ? ['looser', 'You are no longer asked first, unless another rule does so.'] : null; if (/bypass|dontAsk|all hooks off|acceptEdits/i.test(x.rule) && how !== 'removed') return ['looser', 'It turns off checks that the software would do.']; if (x.kind === 'sandbox') return x.rule === 'off' && how !== 'removed' || how === 'removed' && x.rule === 'on' ? ['looser', 'Commands run outside the sandbox.'] : ['tighter', 'Commands run inside the sandbox.']; return null; }
    if (x.cat === 'Hook') return add ? ['new code', 'A command now runs by itself at this moment, with your rights.'] : how === 'removed' ? (x.blocks ? ['looser', 'This hook sat where an action can be stopped. That check is gone.'] : null) : ['new code', 'What runs by itself, or when, has changed.'];
    if (x.cat === 'Add-on hook') return add && x.always ? ['new step', 'The agent is told to always run it.'] : how === 'removed' && x.always ? ['looser', 'It was always run. Now it is not.'] : how === 'changed' ? (x.always ? ['tighter', 'It went from offered to always run.'] : ['looser', 'It went from always run to only offered.']) : null;
    if (x.cat === 'Tool server') return add ? ['new reach', `The agent gets new tools${x.remote ? ' from an address outside your computer' : ', and a new program runs'}.`] : how === 'changed' ? ['new reach', `It went from ${cut(was.sig, 60)} to ${cut(x.sig, 60)}.`] : null;
    if (x.cat === 'Tool grant') { const no = x.kind === 'disallowed-tools'; return add === no && how !== 'changed' ? ['tighter', no ? 'The skill can no longer use it.' : 'The skill asks for it again.'] : ['looser', no ? 'The skill may use it again.' : 'The skill may use it without asking.']; }
    if (x.cat === 'Background program') return how === 'removed' ? null : ['new code', 'A program now runs in the background.'];
    if (x.cat === 'Setting' && x.name === 'disable-model-invocation') return (how === 'removed' ? was || x : x).sig === 'true' ? (how === 'removed' ? ['looser', 'The agent can start this skill by itself again.'] : ['tighter', 'Only you can start this skill now.']) : how === 'changed' ? ['looser', 'The agent can start this skill by itself again.'] : null;
    return null;
  }
  function delta(A, B, E, only) {
    const a = items(A, E, only), b = items(B, E, only), out = [], gone = [], fresh = [];
    for (const [k, x] of a) { const y = b.get(k); if (!y) gone.push([k, x]); else if (x.sig !== y.sig) out.push({ how: 'changed', ...y, was: x }); } for (const [k, y] of b) if (!a.has(k)) fresh.push([k, y]);
    const used = new Set(), moved = new Map(); // a file or a section under a new name is one change, not two
    for (const [k, x] of gone) { let best = null, top = .6; if (x.whole || x.cat === 'Section or step') for (const [q, y] of fresh) if (!used.has(q) && y.cat === x.cat && (x.whole || y.path === x.path || moved.get(x.path) === y.path)) { const s = like(x.sig, y.sig); if (s > top || s === top && x.name === y.name) { top = s; best = [q, y]; } } if (best) { used.add(best[0]); if (x.whole) moved.set(x.path, best[1].path); const same = x.name === best[1].name && x.path !== best[1].path; if (x.sig !== best[1].sig || x.name !== best[1].name || same) out.push({ how: same ? 'moved' : 'renamed', ...best[1], was: x }); used.add(k + '-'); } }
    const newWhole = new Set(fresh.filter(([q, y]) => y.whole && !used.has(q)).map(([, y]) => y.path)), oldWhole = new Set(gone.filter(([k, x]) => x.whole && !used.has(k + '-')).map(([, x]) => x.path)), movedIn = new Set(moved.values());
    const twin = (x, l) => l.some(([, y]) => y.cat === x.cat && y.name === x.name && (y.path === moved.get(x.path) || moved.get(y.path) === x.path));
    for (const [k, x] of gone) if (!used.has(k + '-') && !(!x.whole && oldWhole.has(x.path) && !CONTROL.has(x.cat)) && !(moved.has(x.path) && twin(x, fresh))) out.push({ how: 'removed', ...x });
    for (const [q, y] of fresh) if (!used.has(q) && !(!y.whole && newWhole.has(y.path) && !CONTROL.has(y.cat)) && !(movedIn.has(y.path) && twin(y, gone))) out.push({ how: 'added', ...y });
    for (const x of out) { const l = lean(x, x.how, x.was); if (l) { x.lean = l[0]; x.means = l[1]; } }
    // a control or a rule that went and one like it that came are one change
    for (const x of out.filter(x => x.how === 'removed' && /^(?:Hook|Firm rule|Tool server)$/.test(x.cat))) { let y = null, top = x.cat === 'Firm rule' ? .5 : 0; for (const z of out) if (z.how === 'added' && z.cat === x.cat && z.path === (moved.get(x.path) || x.path) && (x.cat !== 'Hook' || z.name.split(/ (?:on|runs) /)[0] === x.name.split(/ (?:on|runs) /)[0]) && (x.cat !== 'Tool server' || z.name === x.name)) { const v = x.cat === 'Firm rule' ? like(x.name, z.name) : 1; if (v > top) { top = v; y = z; } } if (y) { y.how = x.cat === 'Firm rule' ? 'reworded' : 'changed'; y.was = x; const l = lean(y, 'changed', x); y.lean = l ? l[0] : undefined; y.means = l ? l[1] : undefined; out.splice(out.indexOf(x), 1); } }
    const FIRM = { deny: 2, ask: 1, allow: 0 }, SAYS = { deny: 'The software now refuses it.', ask: 'It now asks you first.', allow: 'It now runs without asking you.' }; // the same rule under another decision
    for (const x of out.filter(x => x.how === 'removed' && x.cat === 'Permission' && x.kind in FIRM)) { const y = out.find(z => z.how === 'added' && z.cat === 'Permission' && z.kind in FIRM && z.rule === x.rule && z.path === x.path); if (y) { y.how = 'changed'; y.was = x; y.note = `was ${x.kind}`; y.lean = FIRM[y.kind] < FIRM[x.kind] ? 'looser' : 'tighter'; y.means = SAYS[y.kind]; out.splice(out.indexOf(x), 1); } }
    for (const x of out) if (x.cat === 'Plugin' && x.how === 'changed' && x.was.version !== x.version && x.version) { x.note = `version ${x.was.version || 'none'} to ${x.version}`; if (JSON.stringify(JSON.parse(x.sig || '[]')[1]) === JSON.stringify(JSON.parse(x.was.sig || '[]')[1])) x.minor = true; }
    for (const x of out) if (x.cat === 'Setting' && x.how === 'changed') x.note = `from ${x.was.value} to ${x.value}`; else if (x.cat === 'Hook' && x.how === 'changed' && x.was.name !== x.name) x.note = `was ${x.was.name}`; else if (x.cat === 'Firm rule' && x.how === 'reworded') x.note = `was: ${x.was.name}`;
    // the program behind a hook changed, though the hook did not
    const LB = CT.layers(B); for (const p of only || []) if (A.names.has(p) && B.names.has(p) && A.files[p] !== B.files[p]) { const hs = LB.hooks.filter(h => h.run.some(f => f.file === p)); if (hs.length) out.push({ cat: 'Hook', how: 'changed', name: `the program ${p}, run at ${[...new Set(hs.map(h => h.ev))].join(', ')}`, path: p, line: 1, sig: '', was: { sig: '' }, code: true, lean: 'new code', means: 'It runs by itself, so read what it does now.' }); }
    const H = { removed: 0, added: 1, renamed: 2, moved: 3, changed: 4, reworded: 4 }; out.sort((x, y) => ORDER.indexOf(x.cat) - ORDER.indexOf(y.cat) || H[x.how] - H[y.how] || x.path.localeCompare(y.path) || x.line - y.line);
    return out;
  }

  // What a reviewer can skip at first: text that moved inside a section, files that are not skills, a version number on its own.
  const minor = x => x.cat === 'Other file' || !!x.minor || x.cat === 'Section or step' && x.how === 'changed';
  const TONE = { looser: 'less control', tighter: 'more control', 'new code': 'new code runs', 'new reach': 'new reach', 'new step': 'new step' };

  // ---------- a pull request's diff ----------
  function readPatch(text) {
    const out = []; let f = null, h = null; const name = t => { t = t.replace(/\t.*$/, ''); if (/^".*"$/.test(t)) { try { t = JSON.parse(t); } catch { t = t.slice(1, -1); } } return t === '/dev/null' ? null : t.replace(/^[ab]\//, ''); };
    for (const L of text.replace(/\r\n/g, '\n').split('\n')) {
      if (h && (h.a < h.an || h.b < h.bn)) { const c = L[0]; if (c === '+') { h.lines.push(L); h.b++; continue; } if (c === '-') { h.lines.push(L); h.a++; continue; } if (c === ' ' || L === '') { h.lines.push(L || ' '); h.a++; h.b++; continue; } if (c === '\\') { if (h.lines.length) h.noEnd = (h.noEnd || '') + h.lines[h.lines.length - 1][0]; continue; } }
      let m; if ((m = L.match(/^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/))) { f = { from: m[1], to: m[2], hunks: [] }; out.push(f); h = null; }
      else if (/^--- /.test(L)) { const n = name(L.slice(4)); if (!f || f.hunks.length) { f = { from: n, to: n, hunks: [] }; out.push(f); } f.from = n; h = null; } else if (/^\+\+\+ /.test(L) && f) f.to = name(L.slice(4));
      else if (/^new file mode/.test(L) && f) f.from = null; else if (/^deleted file mode/.test(L) && f) f.to = null; else if ((m = L.match(/^rename from (.+)$/)) && f) f.from = m[1]; else if ((m = L.match(/^rename to (.+)$/)) && f) f.to = m[1]; else if (/^(?:GIT binary patch|Binary files)/.test(L) && f) f.binary = true;
      else if ((m = L.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)) && f) { h = { at: +m[1], an: m[2] === undefined ? 1 : +m[2], bat: +m[3], bn: m[4] === undefined ? 1 : +m[4], a: 0, b: 0, lines: [] }; f.hunks.push(h); }
      else if (L[0] === '\\' && h && h.lines.length) h.noEnd = (h.noEnd || '') + h.lines[h.lines.length - 1][0];
    }
    return out.filter(x => x.from || x.to);
  }
  function lay(text, hunks, back) { // null when a piece does not fit
    const L = text.split('\n').map(x => x.replace(/\r$/, '')), crlf = /\r\n/.test(text); let shift = 0; const cutA = back ? '+' : '-', put = back ? '-' : '+';
    for (const h of hunks) {
      const old = h.lines.filter(x => x[0] !== put).map(x => x.slice(1)), now = h.lines.filter(x => x[0] !== cutA).map(x => x.slice(1)), want = (back ? h.bat : h.at) - 1 + shift + ((back ? h.bn : h.an) === 0 ? 1 : 0), fits = i => i >= 0 && i + old.length <= L.length && old.every((x, k) => x === L[i + k]);
      let at = -1; for (let d = 0; d <= L.length && at < 0; d++) at = fits(want + d) ? want + d : fits(want - d) ? want - d : -1; if (at < 0 || !old.length && L.join('') !== '' && want > L.length) return null;
      L.splice(at, old.length, ...now); shift += now.length - old.length + (at - want);
      if (h.noEnd) { const bare = h.noEnd.includes(put) || h.noEnd.includes(' '); if (bare && L[L.length - 1] === '') L.pop(); else if (!bare && L[L.length - 1] !== '') L.push(''); } // the newline at the very end
    }
    return L.join(crlf ? '\r\n' : '\n');
  }
  // Puts a diff on top of files. Works out by itself whether the files are from before or after the change.
  function applyPatch(files, text) {
    const P = readPatch(text); if (!P.length) return { error: 'That is not a diff. On GitHub, add .diff to the end of the address of the pull request.' };
    const names = Object.keys(files), find = p => { if (p in files) return p; const c = names.filter(n => n.endsWith('/' + p)); if (c.length === 1) return c[0]; const parts = p.split('/'); for (let i = 1; i < parts.length; i++) { const t = parts.slice(i).join('/'); if (i < parts.length && t.includes('/') && t in files) return t; } return null; };
    const lead = () => { for (const f of P) for (const p of [f.from, f.to]) if (p) { const g = find(p); if (g && g !== p) return g.endsWith('/' + p) ? { add: g.slice(0, -p.length) } : { drop: p.slice(0, -g.length) }; } return {}; }, L = lead(), place = p => L.add ? L.add + p : L.drop && p.startsWith(L.drop) ? p.slice(L.drop.length) : p;
    const go = back => { const out = { ...files }, missed = []; let ok = 0; for (const f of P) { const from = back ? f.to : f.from, to = back ? f.from : f.to; if (f.binary) { if (to) out[place(to)] = null; else if (from) delete out[place(from)]; continue; } if (!from) { const h = f.hunks[0], keep = back ? '-' : '+', body = h ? h.lines.filter(x => x[0] === keep).map(x => x.slice(1)).join('\n') + ((h.noEnd || '').includes(keep) ? '' : '\n') : ''; if (back ? place(to) in files : place(to) in files && files[place(to)] !== body) { missed.push(to); continue; } out[place(to)] = body; ok++; continue; } const g = find(from); if (!g) { missed.push(from); continue; } if (!to) { delete out[g]; ok++; continue; } const r = typeof files[g] === 'string' ? lay(files[g], f.hunks, back) : null; if (r === null) { missed.push(from); continue; } if (to !== from) delete out[g]; out[to === from ? g : place(to)] = r; ok++; } return { files: out, missed, ok }; };
    const a = go(false), b = a.missed.length ? go(true) : null; if (b && b.ok > a.ok) return { before: b.files, after: files, missed: b.missed, count: P.length, turned: true };
    return { before: files, after: a.files, missed: a.missed, count: P.length };
  }
  return { delta, items, minor, TONE, readPatch, applyPatch, ORDER, CONTROL };
});
