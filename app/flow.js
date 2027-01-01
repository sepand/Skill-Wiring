// Turns a set of skills into a picture: skills as boxes, files as cards, your code, and arrows for who makes, reads and checks what.
// Only works out places and paths. The page draws them. No DOM, so it can be tested alone.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.SkillFlow = make(); })(typeof self !== 'undefined' ? self : this, () => {
  const wide = t => [...t].reduce((a, c) => a + (/[ilj.,'|:;!()[\]\/ ]/.test(c) ? 4.2 : /[mwMW]/.test(c) ? 11.5 : /[A-Z_]/.test(c) ? 9.4 : 7.9), 0);
  // ids: the skills to draw. More than `most` skills: only the chosen one and what it touches.
  function graph(M, ids, pick, most = 40) { // first try them all: skills that touch nothing are listed apart, so a big set can still fit
    const G = ids.length <= 160 ? draw(M, ids, pick, 1e9) : null; if (G && G.nodes.length <= most && G.nodes.length) return G;
    const near = draw(M, ids, pick, 14); return { ...near, cut: true, loose: [], alone: !near.nodes.length };
  }
  function draw(M, ids, pick, most) {
    const by = new Map(M.skills.map(s => [s.id, s])), all = new Set(ids), nodes = new Map(), links = [];
    const doc = k => { const t = M.things.get(k); return t && (t.type === 'document' || t.type === 'code'); };
    let use = new Set(ids), cut = false;
    if (ids.length > most) { cut = true; const s = by.get(pick) ? pick : ids[0]; use = new Set([s]); const mine = new Set(M.edges.filter(e => e.from === s && doc(e.to) && e.to !== 'code').map(e => e.to)); for (const e of M.edges) { if (use.size >= most) break; if (e.from === s && by.has(e.to)) use.add(e.to); else if (e.to === s && by.has(e.from)) use.add(e.from); else if (mine.has(e.to) && by.has(e.from)) use.add(e.from); } }
    const skill = id => { if (!nodes.has(id)) { const s = by.get(id); nodes.set(id, { id, kind: 'skill', label: s.short }); } }, card = k => { if (!nodes.has(k)) nodes.set(k, { id: k, kind: k === 'code' ? 'code' : 'file', label: k === 'code' ? 'Your code' : M.things.get(k).label }); };
    const es = M.edges.filter(e => use.has(e.from) && doc(e.to) && e.kind !== 'protects'), makers = {};
    for (const id of ids) if (use.has(id)) skill(id);
    // who first makes a file: the writer that does not need it beforehand
    for (const k of new Set(es.map(e => e.to))) {
      const w = [...new Set(es.filter(e => e.to === k && e.kind === 'writes').map(e => e.from))], needs = id => es.some(e => e.from === id && e.to === k && e.kind !== 'writes' && !e.optional), made = id => es.filter(e => e.from === id && e.kind === 'writes').length;
      makers[k] = w.find(id => !needs(id)) || w.sort((a, b) => made(b) - made(a) || ids.indexOf(a) - ids.indexOf(b))[0] || null;
    }
    const put = (a, b, kind, e, more) => { const had = links.find(l => l.a === a && l.b === b && l.kind === kind); if (had) { had.soft = had.soft && !!more.soft; return; } links.push({ a, b, kind, line: e.line, path: e.path, ...more }); };
    for (const k of Object.keys(makers)) {
      const mine = es.filter(e => e.to === k), who = new Set(mine.map(e => e.from)); if (who.size < 2 && !makers[k] && k !== 'code') continue;
      card(k);
      for (const id of who) {
        const s = by.get(id), e = q => mine.find(x => x.from === id && x.kind === q), w = e('writes'), r = e('reads') || e('checks');
        if (w && makers[k] === id) put(id, k, 'makes', w, { soft: !!w.weak }); else if (w) put(id, k, 'changes', w, { back: true, soft: !!w.weak });
        const what = (s.compares || []).some(c => c.what.includes(k)), vs = (s.compares || []).some(c => c.vs.includes(k));
        if (makers[k] !== id && (r || what || vs)) put(k, id, what ? 'checks' : vs ? 'against' : 'reads', r || w, { soft: !(what || vs) && !!(r.optional || r.weak) });
        else if (makers[k] !== id && w) put(k, id, 'reads', w, { soft: true, quiet: true });
      }
    }
    // skill to skill: what it offers next, and names for skills that share no file
    const tied = new Set(links.flatMap(l => [l.a, l.b]));
    for (const e of M.edges) if (use.has(e.from) && use.has(e.to) && e.from !== e.to) { if (e.kind === 'handoff') put(e.from, e.to, 'next', e, { soft: true }); else if (e.kind === 'mentions' && !(tied.has(e.from) && tied.has(e.to))) put(e.from, e.to, 'names', e, {});  }
    const loose = []; for (const [id, n] of [...nodes]) if (!links.some(l => !l.soft && (l.a === id || l.b === id))) { if (n.kind === 'skill') loose.push(n); nodes.delete(id); }
    for (let i = links.length - 1; i >= 0; i--) if (!nodes.has(links[i].a) || !nodes.has(links[i].b)) links.splice(i, 1);
    return { nodes: [...nodes.values()], links, loose, cut, makers };
  }

  function layout(G, room = 900) {
    const short = t => { if (wide(t) <= 182) return t; let x = t; while (wide(x) > 172) x = x.slice(0, -1); return x.trimEnd() + '...'; };
    const N = new Map(G.nodes.map(n => [n.id, { ...n, full: n.label, label: short(n.label), w: n.kind === 'skill' ? Math.max(104, wide(short(n.label)) * 1.06 + 34) : Math.max(84, wide(short(n.label)) * .94 + 30), h: n.kind === 'skill' ? 44 : 34 }]));
    const down = G.links.filter(l => !l.back && !l.soft);
    // drop links that close a loop, so that the rest runs from top to bottom
    const next = new Map([...N.keys()].map(k => [k, []])); for (const l of down) next.get(l.a).push(l);
    const state = {}, turn = new Set(); const visit = k => { state[k] = 1; for (const l of next.get(k)) { if (state[l.b] === 1) turn.add(l); else if (!state[l.b]) visit(l.b); } state[k] = 2; };
    const into = new Map([...N.keys()].map(k => [k, 0])); for (const l of down) into.set(l.b, into.get(l.b) + 1);
    for (const [k, c] of into) if (!c && !state[k]) visit(k); for (const k of N.keys()) if (!state[k]) visit(k);
    const flow = down.filter(l => !turn.has(l)), level = {}; const deep = k => { if (level[k] !== undefined) return level[k]; level[k] = 0; let d = 0; for (const [a, b] of lead) if (b === k) d = Math.max(d, deep(a) + 1); return level[k] = d; };
    // an offer to run a skill next also says which comes first, as long as it closes no loop
    const lead = flow.map(l => [l.a, l.b]), reach = (a, b, seen = new Set()) => a === b || !seen.has(a) && (seen.add(a), lead.some(([x, y]) => x === a && reach(y, b, seen)));
    for (const l of G.links) if (l.kind === 'next' && !flow.includes(l) && !reach(l.b, l.a)) lead.push([l.a, l.b]);
    for (const k of N.keys()) deep(k);
    for (const k of N.keys()) if (!lead.some(l => l[1] === k)) { const kids = flow.filter(l => l.a === k).map(l => level[l.b]); if (kids.length) level[k] = Math.max(0, Math.min(...kids) - 1); } // a start sits just above what it leads to
    // a row that is too wide becomes several, with the nodes that lead on in the first
    const wideRows = []; for (const [k] of N) (wideRows[level[k]] = wideRows[level[k]] || []).push(k); let lv = 0;
    for (const r of wideRows) { if (!r) continue; const kids = k => flow.filter(l => l.a === k).length; let x = 0; r.sort((a, b) => (kids(b) > 0) - (kids(a) > 0)); for (const k of r) { const w = N.get(k).w + 26; if (x && x + w > room) { lv++; x = 0; } x += w; level[k] = lv; } lv++; }
    // one rail per node carries all its far links
    const rows = [], add = (lv, x) => { (rows[lv] = rows[lv] || []).push(x); x.lv = lv; }; for (const [k, n] of N) add(level[k], n);
    const segs = [], rail = {};
    for (const [k] of N) { const out = flow.filter(l => l.a === k), far = Math.max(level[k], ...out.map(l => level[l.b])); let prev = N.get(k); rail[k] = [prev]; for (let v = level[k] + 1; v < far; v++) { const d = { id: k + '~' + v, rail: k, w: 14, h: 0 }; add(v, d); segs.push([prev, d]); rail[k].push(d); prev = d; } for (const l of out) segs.push([rail[k][level[l.b] - level[k] - 1], N.get(l.b)]); }
    for (let i = 0; i < rows.length; i++) rows[i] = rows[i] || [];
    const up = new Map(), dn = new Map(); for (const [a, b] of segs) { (dn.get(a) || dn.set(a, []).get(a)).push(b); (up.get(b) || up.set(b, []).get(b)).push(a); }
    const index = () => rows.forEach(r => r.forEach((x, i) => { x.i = i; })), crosses = () => { let c = 0; for (let v = 0; v < rows.length - 1; v++) { const s = segs.filter(([a]) => a.lv === v); for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if ((s[i][0].i - s[j][0].i) * (s[i][1].i - s[j][1].i) < 0) c++; } return c; };
    index(); let best = rows.map(r => r.slice()), least = crosses(); const mean = (x, m) => { const a = m.get(x) || []; return a.length ? a.reduce((t, y) => t + y.i / Math.max(1, rows[y.lv].length - 1 || 1), 0) / a.length : x.i / Math.max(1, rows[x.lv].length - 1 || 1); };
    for (let t = 0; t < 24 && least; t++) { const m = t % 2 ? dn : up, o = t % 2 ? [...rows.keys()].reverse() : [...rows.keys()]; for (const v of o) { const w = new Map(rows[v].map(x => [x, mean(x, m)])); rows[v].sort((a, b) => w.get(a) - w.get(b)); rows[v].forEach((x, i) => { x.i = i; }); } 
      for (const r of rows) for (let i = 0; i + 1 < r.length; i++) { const c = crosses(); [r[i], r[i + 1]] = [r[i + 1], r[i]]; r[i].i = i; r[i + 1].i = i + 1; if (crosses() >= c) { [r[i], r[i + 1]] = [r[i + 1], r[i]]; r[i].i = i; r[i + 1].i = i + 1; } }
      const c = crosses(); if (c < least) { least = c; best = rows.map(r => r.slice()); } }
    best.forEach((r, v) => { rows[v] = r; }); index();
    // places: pull each node toward its neighbours, keep rails straight, keep a gap
    const gap = (a, b) => (a.w + b.w) / 2 + (a.rail || b.rail ? 16 : 26); for (const r of rows) { let x = 0; r.forEach((n, i) => { x += i ? gap(r[i - 1], n) : 0; n.x = x; }); const m = x / 2; r.forEach(n => { n.x -= m; }); }
    const settle = (r, want) => { // least moves that keep the order and the gaps
      const p = r.map((n, i) => { let o = 0; for (let j = 1; j <= i; j++) o += gap(r[j - 1], r[j]); return { t: want[i] - o, w: r[i].rail ? 12 : 1, o }; }), b = []; for (const q of p) { let c = { s: q.t * q.w, w: q.w, n: 1 }; while (b.length && b[b.length - 1].s / b[b.length - 1].w > c.s / c.w) { const l = b.pop(); c = { s: c.s + l.s, w: c.w + l.w, n: c.n + l.n }; } b.push(c); } let i = 0; for (const c of b) for (let j = 0; j < c.n; j++, i++) r[i].x = c.s / c.w + p[i].o; };
    for (let t = 0; t < 40; t++) for (const v of t % 2 ? [...rows.keys()].reverse() : rows.keys()) { const r = rows[v]; settle(r, r.map(n => { let s = 0, w = 0; for (const [m, q] of [[up, 1], [dn, 1]]) for (const y of m.get(n) || []) { const k = q * (n.rail && (y.rail === n.rail || y.id === n.rail) ? 14 : 1); s += y.x * k; w += k; } return w ? s / w : n.x; })); }
    let y = 26; const lane = rows.map(r => { const h = Math.max(34, ...r.map(n => n.h)); const at = y + h / 2; r.forEach(n => { n.y = at; }); y += h + 46; return at; });
    const back = G.links.filter(l => l.back || turn.has(l)), left = Math.min(...[...N.values()].map(n => n.x - n.w / 2), ...rows.flat().map(n => n.x)), right = Math.max(...[...N.values()].map(n => n.x + n.w / 2), ...rows.flat().map(n => n.x)); let side = right;
    const shift = 24 - left, X = n => n.x + shift, f = v => Math.round(v * 10) / 10, paths = [];
    for (const l of flow) {
      const a = N.get(l.a), b = N.get(l.b), r = rail[l.a].slice(0, level[l.b] - level[l.a]), p = [[X(a), a.y + a.h / 2]]; for (const d of r.slice(1)) p.push([X(d), d.y]);
      const from = (up.get(b) || []).slice().sort((x, y2) => x.x - y2.x), n = from.length, i = from.indexOf(r[r.length - 1]), end = [X(b) + (n > 1 ? (i - (n - 1) / 2) * Math.min(18, (b.w - 28) / (n - 1)) : 0), b.y - b.h / 2 - 1]; p.push(end);
      let d = `M${f(p[0][0])} ${f(p[0][1])}`; for (let j = 1; j < p.length; j++) { const [x0, y0] = p[j - 1], [x1, y1] = p[j], m = (y1 - y0) / 2; d += Math.abs(x1 - x0) < .5 ? ` L${f(x1)} ${f(y1)}` : ` C${f(x0)} ${f(y0 + m)} ${f(x1)} ${f(y1 - m)} ${f(x1)} ${f(y1)}`; }
      const q = p[p.length - 2]; paths.push({ ...l, d, end, at: [(q[0] + end[0]) / 2, (q[1] + end[1]) / 2], dir: 'down' });
    }
    // links that run back up go round the right side, each in its own lane
    back.sort((p, q) => Math.abs(N.get(p.a).y - N.get(p.b).y) - Math.abs(N.get(q.a).y - N.get(q.b).y)); const ends = {};
    const busy = n => rows[n.lv].some(m => !m.rail && m.x > n.x), topOf = v => lane[v] - Math.max(34, ...rows[v].map(n => n.h)) / 2;
    for (const l of back) {
      const a = N.get(l.a), b = N.get(l.b); side += 26; const x = f(side + shift), k = ends[l.b] = (ends[l.b] || 0) + 1, q = 10, ba = busy(a), bb = busy(b);
      const ay = f(ba ? a.y + a.h / 2 + 12 : a.y + 9), by = f(bb ? topOf(b.lv) - 12 - ((k - 1) % 3) * 6 : b.y - b.h / 2 + 7 + ((k - 1) % 3) * 9), sgn = by < ay ? -1 : 1, ax = X(a) + (ba ? a.w / 2 - 14 : a.w / 2), bx = X(b) + (bb ? b.w / 2 - 12 - ((k - 1) % 3) * 12 : b.w / 2 + 1);
      let d = ba ? `M${f(ax)} ${f(a.y + a.h / 2)} L${f(ax)} ${f(ay - 6)} Q${f(ax)} ${ay} ${f(ax + 6)} ${ay}` : `M${f(ax)} ${ay}`; d += ` L${f(x - q)} ${ay} Q${x} ${ay} ${x} ${f(ay + sgn * q)} L${x} ${f(by - sgn * q)} Q${x} ${by} ${f(x - q)} ${by}`; const end = bb ? [bx, b.y - b.h / 2 - 1] : [bx, by]; d += bb ? ` L${f(bx + 6)} ${by} Q${f(bx)} ${by} ${f(bx)} ${f(by + 6)} L${f(end[0])} ${f(end[1])}` : ` L${f(bx)} ${by}`;
      paths.push({ ...l, back: true, d, end, at: [x, (ay + by) / 2], dir: bb ? 'down' : 'left' });
    }
    // offers and names that would only add clutter: shown when their skill is chosen
    for (const l of G.links.filter(l => !flow.includes(l) && !back.includes(l))) { const a = N.get(l.a), b = N.get(l.b), dn2 = b.y >= a.y, s = X(b) > X(a) ? 1 : -1, x0 = X(a) + s * a.w / 2, x1 = X(b) - (Math.abs(X(b) - X(a)) < (a.w + b.w) / 2 ? -s : s) * b.w / 2, near = Math.abs(X(b) - X(a)) < (a.w + b.w) / 2, bend = near ? s * 70 : s * 40, sx = near ? s : s; paths.push({ ...l, hide: true, d: `M${f(x0)} ${f(a.y)} C${f(x0 + bend)} ${f(a.y)} ${f(x1 + (near ? bend : -bend))} ${f(b.y)} ${f(x1 + (near ? sx : -sx))} ${f(b.y)}`, end: [x1 + (near ? sx : -sx), b.y], at: [(x0 + x1) / 2 + (near ? bend * .75 : 0), (a.y + b.y) / 2], dir: near ? (s > 0 ? 'left' : 'right') : s > 0 ? 'right' : 'left' }); }
    if (!N.size) return { nodes: [], paths: [], width: 0, height: 0, crosses: 0, rows: 0 };
    return { nodes: [...N.values()].map(n => ({ id: n.id, kind: n.kind, label: n.label, full: n.full, x: f(X(n)), y: f(n.y), w: f(n.w), h: n.h })), paths, width: Math.ceil(side + shift + 24), height: Math.ceil(y - 46 + 30), crosses: least, rows: lane.length };
  }
  const plain = (M, k) => k === 'code' ? 'your code' : (M.things.get(k) || { label: k }).label;
  return { graph, layout, wide, plain };
});
