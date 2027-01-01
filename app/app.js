/* The page. Everything read from a skill file is put on screen as text nodes, never as markup. */
{
const E = window.SkillEngine, $ = id => document.getElementById(id), main = $('main');
const PR = window.SkillPrompts, CT = window.SkillControl, CH = window.SkillChange, AG = window.SkillAgents, FR = window.SkillFrame;
const H = window.SkillHealth, PH = window.SkillPhrases, QA = window.SkillQA;
const S = { base: null, edits: {}, gone: [], meta: null, custom: false, view: 'map', skill: null, sel: null, off: new Set(), file: null, word: null, example: null, scroll: null, ai: {}, notes: { generic: {}, skills: {} }, readings: {}, mine: {}, lines: new Set(), seen: new Set(), every: false, open: null, typed: '', shell: 'sh', agent: 'all', look: 'board', tests: [], marks: {} };
let A = null, R = null, kit = null, sample = null, downloads = null;

// ---------- making elements ----------
const h = (tag, at, ...kids) => {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div'); if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(at || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) e[k] = v; else if (k === 'class') e.className += ' ' + v; else e.setAttribute(k, v === true ? '' : v); }
  for (const k of kids.flat(3)) if (k != null && k !== false) e.append(k);
  return e;
};
const svg = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
const n = (x, one, many) => `${x} ${x === 1 ? one : many || one + 's'}`;
const short = id => (skillBy(id) || { short: id }).short;
const file = p => p.split('/').pop();
const btn = (text, on, cls = 'btn') => h('button.' + cls, { type: 'button', onclick: on }, text);

// ---------- the model behind the opinions ----------
// Inside claude.ai it is Claude. Opened with the command on your own computer it is the model you set there. Otherwise none, and an answer can be pasted.
const LOCAL = !!document.querySelector('meta[name="skill-wiring-local"]');
let WHO = { label: 'Claude', where: 'Claude, through your account', stays: false };
const MO = () => sample ? WHO.label : 'the model', Mo = () => MO().replace(/^the /, 'The '), quiet = p => { const x = PR.redact(p); S.hid = x.count; return x.text; };
const ai = { text: (p, o) => sample(quiet(p), o), json: (p, o) => sample.json(quiet(p), o) };
async function post(path, body) { let r, j; try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); j = await r.json(); } catch { throw { code: 'gone' }; } if (!r.ok) throw { code: j.code || 'refused', say: j.error }; return j; }
function bridge() { const f = async p => { const a = await post('api/ask', { prompt: p }); S.cut = a.cut; return { text: a.text }; }; f.json = async p => PR.parse((await f(p)).text); return f; }

// ---------- state ----------
const now = () => { const f = { ...S.base, ...S.edits }; for (const p of S.gone) delete f[p]; return f; };
const dirty = () => Object.keys(S.edits).length + S.gone.length > 0;
function refresh() { R = E.compare(S.base, now()); A = R.before; const pr = FR.profile(S.base); if (pr.ignore.length) for (const k of ['breaks', 'risks', 'old']) R[k] = R[k].filter(f => !FR.ignored(pr, f)); }
const M = () => R.after;
const skillBy = id => M().skills.find(s => s.id === id) || A.skills.find(s => s.id === id);
function setBase(files, meta, custom) {
  S.base = files; S.edits = {}; S.gone = []; S.meta = meta; S.custom = custom; S.off = new Set(); S.word = null; S.ai = {}; S.example = null; S.pull = null; S.lines.clear(); S.seen.clear(); S.open = null; S.part = null; S.phrase = null; S.drill = null; S.hf = 'all'; S.wfind = ''; S.have = null; S.tests = []; S.marks = {}; S.live = {}; S.lt = null; S.lrun = null; if (!custom && S.liveTests) S.tests = QA.parse(JSON.stringify(S.liveTests)).tests; refresh();
  const tf = Object.keys(files).filter(p => p.split('/').pop() === QA.FILE && typeof files[p] === 'string').sort((a, b) => a.length - b.length)[0]; if (tf) S.tests = QA.parse(files[tf]).tests;
  const gs = groups(); if (M().skills.length > 12 && gs.length > 1) for (const g of gs.slice(1)) S.off.add(g);
  const first = M().skills.find(s => s.id === 'speckit.tasks') || M().skills[0];
  S.skill = first ? first.id : null; S.file = first ? first.path : Object.keys(files)[0];
  const shows = S.custom && M().skills.map(s => [s, M().edges.filter(e => e.from === s.id && e.kind !== 'tool').length]).sort((a, b) => b[1] - a[1])[0], best = shows && shows[0];
  S.sel = !custom && M().things.has('tasks.md') ? { kind: 'thing', key: 'tasks.md' } : best ? { kind: 'skill', key: best.id } : first ? { kind: 'skill', key: first.id } : null;
}
const groups = () => [...new Set(M().skills.map(s => s.group))];
function edit(path, text) {
  if (text === S.base[path]) delete S.edits[path]; else S.edits[path] = text;
  S.gone = S.gone.filter(p => p !== path); S.ai = {}; refresh(); keep();
}
function clearEdits() { S.edits = {}; S.gone = []; S.pull = null; S.example = null; S.ai = {}; refresh(); keep(); }

// ---------- keeping work in this browser ----------
const idb = () => new Promise((ok, no) => { try { const q = indexedDB.open('skill-wiring', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); } catch (e) { no(e); } });
const put = async (k, v) => { if (LOCAL) return; try { const d = await idb(); d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch { /* private window: the page still works, it just forgets */ } };
const get = async k => { try { const d = await idb(); return await new Promise(ok => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch { return null; } };
let keepT; const keep = () => { clearTimeout(keepT); keepT = setTimeout(() => put('work', work()), 400); };
const work = () => ({ custom: S.custom, meta: S.meta, base: S.custom ? S.base : null, commit: S.custom ? null : S.meta.commit, edits: S.edits, gone: S.gone, skill: S.skill, file: S.file, off: [...S.off], example: S.example, pull: S.pull, typed: S.typed, shell: S.shell, agent: S.agent, look: S.look, every: S.every, lines: [...S.lines], tests: S.tests, marks: S.marks, live: S.live });
function restore(w) {
  if (!w) return;
  if (w.custom && w.base) setBase(w.base, w.meta, true); else if (w.custom || w.commit !== S.meta.commit) return;
  S.edits = w.edits || {}; S.gone = w.gone || []; S.off = new Set(w.off || []); S.example = w.example || null; S.pull = w.pull && typeof w.pull.name === 'string' ? w.pull : null; refresh();
  if (Array.isArray(w.tests)) S.tests = QA.parse(JSON.stringify(w.tests)).tests; if (w.marks && typeof w.marks === 'object') S.marks = w.marks; if (w.live && typeof w.live === 'object') S.live = w.live; if (skillBy(w.skill)) S.skill = w.skill; if (w.file in now()) S.file = w.file;
  if (typeof w.typed === 'string') S.typed = w.typed; if (w.shell) S.shell = w.shell; if (w.look === 'picture') S.look = 'picture'; if (w.agent === 'all' || AG.byId[w.agent]) S.agent = w.agent; S.every = !!w.every; if (Array.isArray(w.lines)) for (const x of w.lines) S.lines.add(x);
}

// ---------- words that carry weight ----------
const WORDS = window.SKILL_WORDS; // see words.js
const reOf = w => new RegExp(w[1].source, w[1].flags);
const wordsIn = s => { const top = s.doc.lines.slice(0, s.doc.fmEnd + 1), body = s.doc.lines.slice(s.doc.fmEnd + 1); return WORDS.filter(w => w[3].main).map(w => ({ w, c: (w[1].source[0] === '^' ? top : [...top, ...body]).reduce((a, L) => a + (L.match(reOf(w)) || []).length, 0) })).filter(x => x.c); };
function marked(text, kind) { // a source line with its weighty words marked. With a kind, every word in the list is marked.
  const hits = [];
  for (const w of WORDS) { if (kind ? w[3].sign > 1 || w[1].source[0] === '^' && kind !== 'setting' : !w[3].main) continue; for (const m of text.matchAll(reOf(w))) if (!hits.some(x => m.index < x.b && m.index + m[0].length > x.a)) hits.push({ a: m.index, b: m.index + m[0].length, w }); }
  hits.sort((x, y) => x.a - y.a); const out = []; let at = 0;
  for (const x of hits) { out.push(text.slice(at, x.a), h('mark', { 'data-w': x.w[0], class: S.word === x.w[0] ? 'hit' : '' }, text.slice(x.a, x.b))); at = x.b; }
  out.push(text.slice(at)); return out;
}

// ---------- map ----------
const ROWS = [['code', 'Your project'], ['document', 'Files the skills make and read'], ['script', 'Scripts they run'], ['template', 'Templates they fill'], ['hook', 'Add-ons that plug in'], ['reference', 'Reference files they open'], ['config', 'Settings files'], ['tool', 'Tools they may use']];
const VERB = { checks: 'Checks', reads: 'Reads', writes: 'Makes or changes', protects: 'Must not touch', runs: 'Runs', template: 'Fills', hook: 'Runs here', refdoc: 'Opens', tool: 'May use' };
const PASSIVE = { checks: 'Checked by', reads: 'Read by', writes: 'Made or changed by', protects: 'Protected by', runs: 'Run by', template: 'Used by', hook: 'Plugs into', refdoc: 'Opened by', tool: 'Allowed in' };
const thingOf = k => M().things.get(k) || A.things.get(k);
function cellOf(sid, key) {
  const es = M().edges.filter(e => e.from === sid && e.to === key), was = A.edges.filter(e => e.from === sid && e.to === key);
  const k = new Set(es.map(e => e.kind));
  const lost = was.length && (!es.length || was.some(e => (e.kind === 'writes' || e.kind === 'runs' || e.kind === 'hook') && !k.has(e.kind)));
  return { es, was, k, lost };
}
function pinClass(c) {
  if (!c.es.length) return c.lost ? 'lost' : '';
  const k = c.k; let x = k.has('hook') ? (c.es.some(e => e.optional === false) ? 'h' : 'o') : k.has('runs') || k.has('template') || k.has('tool') || k.has('refdoc') ? 'u' : k.has('checks') ? 'c' : k.has('writes') && k.has('reads') ? 'rw' : k.has('writes') ? 'w' : 'r';
  if (c.es.every(e => e.weak)) x += ' soft'; if (c.lost) x += ' lost'; return x;
}
function viewMap() {
  const all = M().skills.concat(A.skills.filter(s => !M().byId.has(s.key))), shown = all.filter(s => !S.off.has(s.group)), gs = [...new Set(all.map(s => s.group))];
  const ids = shown.map(s => s.id), bad = new Set(), odd = new Set();
  for (const f of R.breaks) for (const t of f.touches || []) if (f.skill) bad.add(f.skill + '|' + t);
  for (const f of R.risks) for (const t of f.touches || []) if (f.skill) odd.add(f.skill + '|' + t);
  const keys = [...new Set([...M().things.keys(), ...A.things.keys()])];
  const body = h('tbody');
  for (const [type, title] of ROWS) {
    const rows = keys.map(thingOf).filter(t => t.type === type).map(t => ({ t, cells: ids.map(id => cellOf(id, t.key)) })).filter(r => r.cells.some(c => c.es.length || c.lost));
    if (!rows.length) continue;
    body.append(h('tr.sec', null, h('th', { scope: 'colgroup' }, title), h('td', { colspan: ids.length })));
    for (const { t, cells } of rows) {
      const used = cells.map((c, i) => c.es.length || c.lost ? i : -1).filter(i => i >= 0), a = used[0], b = used[used.length - 1], on = S.sel && S.sel.key === t.key;
      body.append(h('tr', { class: on ? 'on' : '' }, h('th.lab', { scope: 'row' }, h('button', { type: 'button', onclick: () => pick('thing', t.key) }, t.label.replace(/^speckit[.-]/, ''))),
        cells.map((c, i) => {
          const cls = a === b ? '' : i > a && i < b ? 'rail' : i === a ? 'first' : i === b ? 'last' : '';
          const p = pinClass(c), hot = bad.has(ids[i] + '|' + t.key) ? ' bad' : odd.has(ids[i] + '|' + t.key) ? ' odd' : '';
          const what = [...c.k].map(k => VERB[k].toLowerCase()).join(' and ') || 'no longer uses';
          return h('td.cell', { class: cls + (S.sel && S.sel.key === ids[i] ? ' on' : '') }, p && h('button.pin', { type: 'button', class: p + hot + (on && S.sel.at === ids[i] ? ' sel' : ''), 'aria-label': `${shown[i].short} ${what} ${t.label}`, title: `${shown[i].short} ${what} ${t.label}`, onclick: () => pick('thing', t.key, ids[i]) }, h('i')));
        })));
    }
  }
  const arcs = svg('svg', { class: 'arcs', height: 76, role: 'img', 'aria-label': 'Handoffs between skills' });
  const table = h('table', null, h('thead', null,
    h('tr', null, h('th.lab', null, h('div.arclab', null, 'What it offers to run next')), h('td', { colspan: ids.length }, arcs)),
    h('tr', null, h('th.lab', null, h('div.arclab', null, `${n(ids.length, 'skill')} across, what they touch down the side`)), shown.map(s => h('th.col', { scope: 'col', class: S.sel && S.sel.key === s.id ? 'on' : '' }, h('button', { type: 'button', title: s.id, onclick: () => pick('skill', s.id) }, s.short))))), body);
  const wires = h('div.wires', { tabindex: 0, role: 'region', 'aria-label': 'Wiring board' }, table,
    h('div.keyline', null, [['w', 'makes or changes'], ['r', 'reads'], ['rw', 'both'], ['c', 'checks'], ['u', 'runs or uses'], ['h', 'add-on that always runs'], ['o', 'add-on that asks first'], ...(dirty() ? [['lost', 'lost in your change']] : [])].map(([c, t]) => h('span', null, h('span.pin.' + c, null, h('i')), t))));
  const count = M().edges.filter(e => e.kind !== 'mentions').length;
  main.replaceChildren(h('div.view', null,
    h('div.top', null, h('div', null, h('h1', null, `How ${S.meta.name} fits together`), h('p', null, sourceLine(count))),
      h('div.row', { role: 'group', 'aria-label': 'How to draw it' }, [['board', 'Wiring board'], ['picture', 'Picture']].map(([k, t]) => h('button.chip', { type: 'button', 'aria-pressed': String(S.look === k), onclick: () => { S.look = k; keep(); viewMap(); } }, t))),
      gs.length > 1 && h('div.row', { role: 'group', 'aria-label': 'Skill groups' }, gs.map(g => h('button.chip', { type: 'button', 'aria-pressed': String(!S.off.has(g)), onclick: () => { S.off.has(g) ? S.off.delete(g) : S.off.add(g); if (S.off.size === gs.length) S.off.delete(g); keep(); viewMap(); } }, `${g} ${all.filter(s => s.group === g).length}`)))),
    dirty() && h('p', { class: 'row', style: 'margin-bottom:14px' }, h('strong', null, 'This shows the skills with your change in place.'), h('a', { href: '#test' }, 'See what it breaks')),
    h('div.board', null, S.look === 'board' ? wires : flowBox(ids), side())));
  if (S.look !== 'board') { boardRO.disconnect(); boardRO.draw = null; return; }
  const draw = () => {
    const cols = [...table.querySelectorAll('.col')]; if (!cols.length) return;
    const wide = cols[0].offsetWidth > 98; for (const c of cols) c.classList.toggle('big', wide);
    const o = arcs.getBoundingClientRect().left, x = cols.map(c => { const r = c.getBoundingClientRect(); return r.left + r.width / 2 - o; });
    arcs.setAttribute('width', '100%'); arcs.replaceChildren();
    for (const e of M().edges.filter(e => e.kind === 'handoff')) {
      const i = ids.indexOf(e.from), j = ids.indexOf(e.to); if (i < 0 || j < 0) continue;
      const a = x[i] + (j > i ? 6 : -6), b = x[j] + (j > i ? -5 : 5), y = 74, up = Math.min(64, 18 + Math.abs(j - i) * 13), on = S.sel && (S.sel.key === e.from || S.sel.key === e.to) ? ' on' : '';
      const p = svg('path', { d: `M${a} ${y} C${a} ${y - up * 1.25} ${b} ${y - up * 1.25} ${b} ${y - 6}`, class: (e.send ? 'auto' : 'ask') + on });
      const t = svg('title', {}); t.textContent = `${skillBy(e.from).short} offers ${skillBy(e.to).short}: ${e.label}${e.send ? ' (sent at once)' : ''}`; p.append(t);
      arcs.append(p, svg('path', { d: `M${b - 5} ${y - 8} L${b + 5} ${y - 8} L${b} ${y} Z`, class: 'tipm' + on, style: 'stroke:none;fill:currentColor' }));
    }
  };
  draw(); boardRO.disconnect(); boardRO.observe(wires); boardRO.draw = draw;
}
// The picture: who makes, reads and checks what. Places come from flow.js.
const FL = window.SkillFlow;
const TAGS = { skill: { reads: 'read', makes: 'made', changes: 'changed', checks: 'checked', against: 'compared with', next: 'offered next', names: 'named' }, file: { reads: 'reads it', makes: 'makes it', changes: 'changes it', checks: 'checks it', against: 'compares with it' } };
function flowBox(ids) {
  const sel = S.sel && S.sel.key, room = Math.max(560, Math.min(1000, (main.clientWidth || 1300) - (innerWidth > 1080 ? 620 : 220))), G = FL.graph(M(), ids, S.sel && S.sel.kind === 'skill' ? sel : S.skill), L = FL.layout(G, room);
  if (!L.nodes.length) return h('div.wires.flowbox', null, h('p.pad', null, G.alone && ids.length > 1 ? `${skillBy(S.sel && S.sel.kind === 'skill' ? sel : S.skill).short} shares no file with another skill and names none. Pick another one:` : 'These skills share no files and name no other skill, so there is nothing to draw.'), G.alone && h('div.row.pad', null, busiest(ids).map(s => btn(s.short, () => pick('skill', s.id), 'chip'))));
  const known = L.nodes.some(x => x.id === sel), hot = l => known && (l.a === sel || l.b === sel), near = new Map(), kind = known && L.nodes.find(x => x.id === sel).kind;
  for (const l of L.paths) if (hot(l)) { const o = l.a === sel ? l.b : l.a, t = kind === 'skill' ? (l.kind === 'next' && l.b === sel ? 'offers it' : TAGS.skill[l.kind]) : TAGS.file[l.kind]; if (o === sel) continue; const list = near.get(o) || near.set(o, []).get(o), tx = l.b === 'code' && l.kind === 'makes' ? (kind === 'skill' ? 'written' : 'writes it') : t; if (!list.some(q => q.t === tx)) list.push({ t: tx, k: /checks|against/.test(l.kind) ? 'check' : /makes|changes/.test(l.kind) ? 'make' : 'read' }); }
  const bad = new Set(R.breaks.map(f => f.skill)), odd = new Set(R.risks.map(f => f.skill)), s = svg('svg', { viewBox: `0 0 ${L.width} ${L.height}`, class: 'pic', role: 'group', 'aria-label': 'How the skills and files connect', style: `max-width:${L.width}px;min-width:${Math.min(L.width, 640)}px` });
  const text = (x, y, t, cls) => { const e = svg('text', { x, y, class: cls }); e.textContent = t; return e; };
  // Beside the lines of what you chose, only the backbone is drawn: who makes what, and the last thing each skill waits for.
  const rowOf = new Map(L.nodes.map(x => [x.id, x.y])), wait = new Map(); for (const l of L.paths) if (!l.back && !l.hide && !l.soft && l.kind !== 'makes') { const w = wait.get(l.b); if (!w || rowOf.get(l.a) > rowOf.get(w.a)) wait.set(l.b, l); }
  const spine = l => l.kind === 'makes' || wait.get(l.b) === l;
  for (const l of [...L.paths].sort((a, b) => hot(a) - hot(b))) {
    if (!hot(l) && (l.hide || l.soft || !spine(l))) continue; const g = svg('g', { class: `fl ${!hot(l) ? 'calm' : /checks|against/.test(l.kind) ? 'check' : /makes|changes/.test(l.kind) ? 'make' : 'read'}${hot(l) ? ' on' : ''}${l.hide ? ' dash' : ''}` }), [x, y] = l.end, a = { down: [-5, -9, 5, -9], left: [9, -5, 9, 5], right: [-9, -5, -9, 5] }[l.dir];
    const t = svg('title', {}); t.textContent = said(l); g.append(t, svg('path', { d: l.d, class: 'w' }), svg('path', { d: `M${x + a[0]} ${y + a[1]} L${x + a[2]} ${y + a[3]} L${x} ${y} Z`, class: 'tip' })); s.append(g);
  }
  const tags = svg('g', { class: 'nd tags', 'aria-hidden': 'true' });
  for (const x of L.nodes) {
    const on = x.id === sel, tag = near.get(x.id), what = tag ? `, ${tag.map(q => q.t).join(', ')}` : '', g = svg('g', { class: `nd ${x.kind}${on ? ' on' : tag ? ' near' : ''}${bad.has(x.id) ? ' bad' : odd.has(x.id) ? ' odd' : ''}`, tabindex: 0, role: 'button', 'aria-pressed': String(on), 'aria-label': x.full + what, 'data-id': x.id });
    const go1 = () => pick(x.kind === 'skill' ? 'skill' : 'thing', x.id); g.onclick = go1; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go1(); } };
    const t = svg('title', {}); t.textContent = x.full; g.append(t, svg('rect', { x: x.x - x.w / 2, y: x.y - x.h / 2, width: x.w, height: x.h, rx: x.kind === 'code' ? x.h / 2 : x.kind === 'skill' ? 4 : 0 }), text(x.x, x.y + 5, x.label, 'nm'));
    if (tag) { let at = x.x + 9; for (const q of tag) { const w = FL.wide(q.t) * .94 + 14, y = x.y - x.h / 2 - 23; tags.append(svg('rect', { x: at, y, width: w, height: 19, rx: 3, class: 'tg ' + q.k }), text(at + w / 2, y + 14, q.t, 'tt')); at += w + 4; } }
    s.append(g);
  }
  s.append(tags); const key = (c, t) => h('span', null, h('i.sw.' + c), t);
  return h('div.wires.flowbox', { tabindex: 0, role: 'region', 'aria-label': 'Picture of the connections' }, h('div.keyline', null, h('span', null, h('i.bx.skill'), 'skill'), h('span', null, h('i.bx.file'), 'file'), h('span', null, 'Press one to see its lines:'), key('make', 'makes or changes'), key('read', 'reads'), key('check', 'checks')), s,
    G.cut && h('p.pad.by', null, `This set is too big for one picture, so it shows ${skillBy(S.sel && S.sel.kind === 'skill' ? sel : S.skill).short} and what is around it. Press a skill to move there, or start from one of these.`), G.cut && h('div.row.pad', null, busiest(ids).map(q => btn(q.short, () => pick('skill', q.id), 'chip'))),
    G.loose.length > 0 && h('div.pad', null, h('p.by', null, 'Not tied to the others by a file or a name:'), h('div.row', null, G.loose.map(q => h('button.chip', { type: 'button', 'aria-pressed': String(q.id === sel), onclick: () => pick('skill', q.id) }, q.label)))),
    h('p.pad.by', null, 'Scripts, templates, settings and add-ons are on the wiring board.'));
}
const busiest = ids => { const c = new Map(); for (const e of M().edges) if (e.kind !== 'tool' && e.kind !== 'runs') c.set(e.from, (c.get(e.from) || 0) + 1); return ids.map(skillBy).filter(s => c.get(s.id)).sort((a, b) => c.get(b.id) - c.get(a.id)).slice(0, 10); };
const label = k => FL.plain(M(), k);
const said = l => { const nm = k => skillBy(k) ? skillBy(k).short : label(k); return { makes: `${nm(l.a)} ${l.b === 'code' ? 'writes' : 'makes'} ${nm(l.b)}`, changes: `${nm(l.a)} changes ${nm(l.b)}`, reads: `${nm(l.b)} reads ${nm(l.a)}`, checks: `${nm(l.b)} checks ${nm(l.a)}`, against: `${nm(l.b)} compares with ${nm(l.a)}`, next: `${nm(l.a)} offers ${nm(l.b)} next`, names: `${nm(l.a)} names ${nm(l.b)}` }[l.kind]; };
// What a skill holds against what, and what comes out of it.
function verdictBox(s) {
  if (!(s.compares || []).length) return null; const cap = t => t.charAt(0).toUpperCase() + t.slice(1), nice = k => k === 'code' ? 'Your code' : label(k), outs = [...new Set(M().edges.filter(e => e.from === s.id && e.kind === 'writes').map(e => e.to))], fixes = outs.map(label);
  return h('div.cmp', null, h('h3', null, 'What it checks'), s.compares.map(c => h('div', null,
    h('div.duo', { role: 'img', 'aria-label': c.vs.length ? `${s.short} checks ${c.what.map(label).join(', ') || c.thing} against ${c.vs.map(label).join(', ')}` : `${s.short} checks ${c.what.map(label).join(', ')} against each other` }, h('ul', null, c.what.length ? c.what.map(k => h('li', { class: k === 'code' ? 'code' : '' }, nice(k))) : h('li', null, cap(c.thing))), h('span', null, c.vs.length ? 'against' : 'against each other'), c.vs.length > 0 && h('ul', null, c.vs.map(k => h('li', { class: k === 'code' ? 'code' : '' }, nice(k))))), quote(s.path, c.line))),
    h('p', null, fixes.length ? `What it finds can change ${fixes.join(', ')}.` : 'It changes no file. What it finds goes to the chat.'));
}
const boardRO = new ResizeObserver(() => boardRO.draw && boardRO.draw());
const sourceLine = count => S.custom ? `${n(M().skills.length, 'skill')} and ${count} connections, read from ${n(Object.values(S.base).filter(x => x !== null).length, 'file')} you loaded.${FR.profile(now()).from.length ? ` ${FR.profile(now()).from[0]} explains its blanks.` : ''}` : `${M().skills.length} skills and ${count} connections, read from ${S.meta.repo} ${S.meta.version}, commit ${S.meta.commit.slice(0, 7)} (${S.meta.date}).`;
function pick(kind, key, at) { S.sel = { kind, key, at }; if (kind === 'skill') S.skill = key; const w = document.querySelector('.wires'), x = w ? w.scrollLeft : 0, nid = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.id, y = scrollY, was = document.activeElement, tag = was && (was.title || was.textContent); viewMap(); const node = nid && [...main.querySelectorAll('.nd[data-id]')].find(g => g.dataset.id === nid); if (node) node.focus({ preventScroll: true }); const back = !node && tag && [...main.querySelectorAll('button')].find(b => (b.title || b.textContent) === tag); if (back) back.focus({ preventScroll: true }); document.querySelector('.wires').scrollLeft = x; scrollTo(0, y); keep(); }
const quote = (path, line) => { const f = now()[path] ?? S.base[path]; const t = f && f.split('\n')[line - 1]; return t && h('span.quote', null, `${file(path)}:${line}  ${t.trim().slice(0, 170)}${t.trim().length > 170 ? '...' : ''}`); };
function side() {
  const box = h('aside.side', { 'aria-live': 'polite' }), sel = S.sel; if (!sel) return box;
  if (sel.kind === 'skill') {
    const s = skillBy(sel.key); if (!s) return box;
    const out = M().edges.filter(e => e.from === s.id), next = out.filter(e => e.kind === 'handoff'), into = M().edges.filter(e => e.to === s.id && e.kind === 'handoff'), ment = M().edges.filter(e => e.to === s.id && e.kind === 'mentions'), rules = E.rulesIn(s, 1, 1e6);
    box.append(h('h2', null, s.id), h('p', null, purpose(s)), verdictBox(s) || '', pinout(s),
      h('div.facts', null,
        next.length > 0 && h('div', null, h('h3', null, 'Offers next'), h('ul', null, next.map(e => h('li', null, btn(skillBy(e.to).short, () => pick('skill', e.to), 'link'), `: ${e.label}${e.send ? '. Sent at once.' : ''}`)))),
        into.length > 0 && h('div', null, h('h3', null, 'Offered by'), h('ul', null, into.map(e => h('li', null, btn(skillBy(e.from).short, () => pick('skill', e.from), 'link'))))),
        ment.length > 0 && h('div', null, h('h3', null, 'Named by'), h('p', null, ment.map(e => skillBy(e.from).short).join(', '))),
        rules.length > 0 && h('div', null, h('h3', null, `${n(rules.length, 'firm rule')}`), h('ul', null, rules.slice(0, 3).map(q => h('li', null, quote(s.path, q.line)))))),
      h('div.row', null, btn('Read it', () => go('read', s.id), 'btn.main'), btn('Change it', () => openFile(s.path))));
  } else {
    const t = thingOf(sel.key); if (!t) return box;
    const es = M().edges.filter(e => e.to === t.key && (!sel.at || e.from === sel.at)), was = A.edges.filter(e => e.to === t.key);
    const name = t.label.replace(/^speckit[.-]/, ''), kinds = [...new Set(es.map(e => e.kind))].sort((a, b) => (b === 'writes') - (a === 'writes'));
    box.append(h('h2', null, name), h('p', null, thingSays(t, es, was)));
    if (sel.at) box.append(h('p', null, `Showing only ${skillBy(sel.at).short}. `, btn('Show every skill', () => pick('thing', t.key), 'link')));
    const lost = was.filter(e => !M().edges.some(x => x.from === e.from && x.to === e.to && x.kind === e.kind) && (!sel.at || e.from === sel.at));
    box.append(h('div.facts', null,
      lost.length > 0 && h('div', null, h('h3', null, 'Lost in your change'), h('ul', null, lost.map(e => h('li', null, `${skillBy(e.from).short} no longer ${VERB[e.kind].toLowerCase()} it`)))),
      kinds.map(k => h('div', null, h('h3', null, PASSIVE[k]), h('ul', null, dedupe(es.filter(e => e.kind === k)).map(e => h('li', null, btn(skillBy(e.from).short, () => pick('skill', e.from), 'link'), e.weak ? ' (likely)' : '', e.via ? ` through ${e.via}` : '', k === 'hook' ? ` ${e.event.replace(/_/g, ' ')}${e.optional === false ? ', always' : ', asks first'}` : '', (sel.at || es.length < 7 || k !== 'hook') && quote(e.path, e.line))))))));
    if (t.path && t.path in now()) box.append(h('div.row', null, btn('Open the file', () => openFile(t.path))));
  }
  return box;
}
const dedupe = es => { const seen = new Set(); return es.filter(e => { const k = e.from + '|' + (e.event || ''); if (seen.has(k)) return false; seen.add(k); return true; }); };
function thingSays(t, es, was) {
  const w = [...new Set(es.filter(e => e.kind === 'writes').map(e => e.from))], r = [...new Set(es.filter(e => e.kind === 'reads').map(e => e.from))], a = [...new Set(es.map(e => e.from))];
  if (t.type === 'document' || t.type === 'config') { if (!w.length && was.some(e => e.kind === 'writes')) return `Nothing makes this file any more, and ${n(r.length, 'skill still reads', 'skills still read')} it.`; return w.length ? `${n(w.length, 'skill makes or changes', 'skills make or change')} this file and ${n(r.length, 'reads', 'read')} it.` : `Nothing in this set makes it. ${n(r.length, 'skill reads', 'skills read')} it.`; }
  if (t.type === 'code') return `The code of the project you use the skills on. It is not one of the files here. ${[[w.length, 'changes it', 'change it'], [new Set(es.filter(e => e.kind === 'checks').map(e => e.from)).size, 'checks it', 'check it'], [r.length, 'looks at it', 'look at it']].filter(x => x[0]).map(x => `${n(x[0], 'skill')} ${x[0] === 1 ? x[1] : x[2]}`).join(', ')}.`;
  if (t.type === 'script') return `A script. ${n(a.length, 'skill runs', 'skills run')} it.`;
  if (t.type === 'template') return `A template. ${n(a.length, 'skill fills', 'skills fill')} it.`;
  if (t.type === 'hook') return `An extension skill that ${n(a.length, 'other skill runs', 'other skills run')} before or after its own work.`;
  if (t.type === 'tool') return 'A tool the skill may call.';
  return 'A file the skill opens when it needs more detail.';
}
const noteFor = s => !S.custom && S.notes.skills[s.short] || {};
const purpose = s => noteFor(s)._ || s.desc || 'This skill has no description.';
function pinout(s) {
  const es = M().edges.filter(e => e.from === s.id), lab = k => (thingOf(k) || { label: k }).label.replace(/^speckit[.-]/, '');
  const ins = [...new Set(es.filter(e => ['reads', 'checks', 'runs', 'template', 'refdoc'].includes(e.kind) && !/extensions\.yml/.test(e.to)).sort((a, b) => (b.kind === 'runs') - (a.kind === 'runs')).map(e => lab(e.to)))], outs = [...new Set(es.filter(e => e.kind === 'writes').map(e => lab(e.to)))];
  const args = s.doc.lines.some(L => /\$ARGUMENTS|\{ARGS\}/.test(L)); if (args) ins.unshift('what you type');
  const cut = (a, k) => a.length > k ? [...a.slice(0, k - 1), `and ${a.length - k + 1} more`] : a;
  return h('div.pinout', { role: 'img', 'aria-label': `${s.short} takes ${ins.join(', ') || 'nothing'} and makes ${outs.join(', ') || 'no files'}` },
    h('ul.l', null, cut(ins, 9).map(x => h('li', null, h('span', null, x)))), h('div.body', null, s.short), h('ul.r', null, outs.length ? cut(outs, 9).map(x => h('li', null, h('span', null, x))) : h('li', null, h('span', null, 'no files'))));
}

// ---------- read ----------
const LN = window.SkillLines, WIN = /Win/i.test(navigator.platform || navigator.userAgent || '');
let live = []; // repaint functions of what is open, run when "you typed" changes
const partKey = (s, p) => s.id + '|' + p.id, rawLines = s => now()[s.path].split(/\r?\n/);
const RIVALS = AG.AGENTS.filter(a => a.id !== 'any');
const recs = new WeakMap(); // one reading of a whole skill per agent, kept until you type something else
function got(s, id) {
  const k = [id, S.typed, S.shell].join('\n'); let c = recs.get(s.doc); if (!c) recs.set(s.doc, c = new Map()); if (c.size > 40) c.clear();
  if (!c.has(k)) c.set(k, LN.received(s, { typed: S.typed, shell: S.shell, agent: id })); return c.get(k);
}
const chosen = () => S.agent === 'all' ? RIVALS : [AG.byId[S.agent]];
function eachGets(s, u) { // agents that get the same thing from this line, side by side
  const out = [], use = AG.uses(s).filter(x => x.line >= u.start && x.line <= u.end), kit = LN.isKit(s);
  for (const a of chosen()) {
    const rec = got(s, a.id), g = rec.lines.slice(u.start - 1, u.end), text = g.map(x => x.gone ? '' : x.bits.map(b => b.t).join('')).join('\n'), gone = g.every(x => x.gone);
    const left = gone ? [] : use.filter(x => x.how[a.id] !== 'yes' && !(kit && rec.swaps && x.id === 'args')), ask = left.some(x => x.how[a.id] === 'ask');
    const why = gone ? g[0].why : '', k = JSON.stringify([gone ? why : text, left.length > 0, ask]); let x = out.find(x => x.k === k); if (!x) out.push(x = { k, g, gone, why: g[0].why, left, ask, names: [], same: !g.some(y => y.changed || y.gone || y.list), list: g[0].list }); x.names.push(a.name);
  }
  return out;
}
const readingOf = u => { const k = LN.key(u.text), own = FR.readings(now()).lines[k]; if (own) return { r: own, by: 'folder' }; if (S.readings[k]) return { r: S.readings[k], by: 'file' }; const a = S.mine[k]; return a ? { r: a, by: 'claude' } : null; };
const inLines = (s, p) => S.every || S.lines.has(partKey(s, p));
function viewRead() {
  const s = skillBy(S.skill) || M().skills[0]; if (!s) return empty(); S.skill = s.id; live = [];
  const list = M().skills, i = list.findIndex(x => x.id === s.id), ps = E.parts(s), w = wordsIn(s), note = noteFor(s), same = !(s.path in S.edits);
  if (!S.seen.has(s.id)) { // the first time, open the part that holds your words, so the depth is in plain sight
    S.seen.add(s.id); const at = s.doc.lines.findIndex((L, x) => x > s.doc.fmEnd && /\$ARGUMENTS|\{ARGS\}/.test(L)) + 1, p = ps.find(x => at && x.start <= at && x.end >= at && x.end - x.start < 14) || ps.find(x => x.kind !== 'settings');
    if (p) S.lines.add(partKey(s, p)); if (p && at && S.seen.size === 1 && !S.open) S.open = s.id + '|' + at;
  }
  const sel = h('select', { id: 'read-skill', 'aria-label': 'Skill to read', onchange: e => go('read', e.target.value) }, groups().map(g => { const o = h('optgroup', { label: g }, list.filter(x => x.group === g).map(x => h('option', { value: x.id }, x.id))); return o; })); sel.value = s.id;
  const terms = h('div.terms'), fill = () => { const it = w.find(x => x.w[0] === S.word); terms.replaceChildren(h('h3', null, 'Words that carry weight in this skill'), h('div.row', null, w.map(x => h('button.chip', { type: 'button', 'aria-pressed': String(S.word === x.w[0]), onclick: () => { S.word = S.word === x.w[0] ? null : x.w[0]; fill(); for (const m of document.querySelectorAll('.src mark, .code mark')) m.classList.toggle('hit', m.dataset.w === S.word); } }, `${x.w[0]} ${x.c}`))), it ? wordBox(it.w, ` Used ${n(it.c, 'time')} here, marked in blue below.`) : h('p', { class: 'by', style: 'margin-top:8px' }, 'Press one to see what it means and where it is used.')); };
  fill();
  const mode = (on, text) => h('button.chip', { type: 'button', 'aria-pressed': String(on), onclick: () => { S.every = text === 'Every line'; if (!S.every) S.lines.clear(); S.open = null; keep(); viewRead(); } }, text);
  const any = ps.some(p => S.lines.has(partKey(s, p)));
  main.replaceChildren(h('div.view', null,
    h('div.top', null, h('div', null, h('h1', null, s.id), h('p', null, `${s.path}, ${n(s.doc.lines.length, 'line')}, ${n(ps.length, 'part')}`)),
      h('div.pick', null, sel, btn('Previous', () => go('read', list[(i + list.length - 1) % list.length].id)), btn('Next', () => go('read', list[(i + 1) % list.length].id)))),
    h('section.sheet', null, h('p', null, purpose(s)), verdictBox(s), pinout(s), worksIn(s), w.length > 0 && terms),
    h('div.how', null, h('div.row', { role: 'group', 'aria-label': 'How deep to read' }, h('span', null, 'Read as'), mode(!S.every && !any, 'Overview'), mode(S.every, 'Every line')), typedBar(s)),
    h('div.parts', null, ps.map(p => part(s, p, note[p.id] || (!S.custom && S.notes.generic[p.id]), same)))));
}
function worksIn(s) { // which agents can use the skill as it is written
  const kit = LN.isKit(s), rep = AG.report(s, kit), body = rep.filter(r => r.body.length), some = rep.filter(r => !r.ok), ids = [...new Set(AG.uses(s).map(u => u.id))], stay = ids.filter(id => AG.FEATURES[id][2] === 'body');
  const title = !some.length ? 'Works the same in every agent here' : body.length ? `Known to work as meant in ${RIVALS.length - body.length} of ${RIVALS.length} agents` : 'The text works in every agent here. Some settings do not';
  const name = a => kit && a.kit ? a.kit.pre + 'speckit' + a.kit.sep + s.short.replace(/\./g, a.kit.sep) : a.start.replace('name', E.norm(s.id)), what = (xs, said) => xs.length > 0 && h('p', null, said, ' ', xs.map((x, i) => [i ? ', ' : '', h('code', null, x.what), ` (line ${x.lines.slice(0, 3).join(', ')}${x.lines.length > 3 ? ' and more' : ''})`]), '.');
  const split = (xs, a, b) => { const t = xs.filter(x => AG.FEATURES[x.id][2] === 'body'), q = xs.filter(x => AG.FEATURES[x.id][2] !== 'body'); return [what(t, a), what(q, b)]; };
  return h('details.works', { open: body.length > 0 && !S.agentsShut || null, ontoggle: e => { S.agentsShut = !e.target.open; } }, h('summary', null, title),
    h('div.scroll', { tabindex: 0, role: 'region', 'aria-label': 'Agents' }, h('table.agents', null, h('thead', null, h('tr', null, ['Agent', 'You start it with', 'What it does with this skill'].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', null, rep.map(r => h('tr', null, h('th', { scope: 'row' }, r.agent.name, h('a.by', { href: r.agent.src, target: '_blank', rel: 'noopener' }, 'its docs')), h('td', null, h('code', null, name(r.agent))), h('td', null, r.ok ? h('p', null, 'Reads it as it was meant.') : [split(r.no, 'Leaves these as plain text:', 'Ignores these settings:'), split(r.ask, 'Its docs do not mention these in the text:', 'Its docs do not mention these settings:')])))))),
    ids.length > 0 && h('div.fixes', null, h('h4', null, 'To make it work everywhere'), h('ul', null, ids.map(id => { const f = AG.FEATURES[id]; return h('li', null, h('code', null, f[0]), ' ', f[5]); }))),
    h('p.by', null, `Taken from each agent's docs on ${AG.checked}, and from the code of Codex, Gemini CLI and OpenCode.${kit ? ' It counts in what Spec Kit does when it installs the skill for that agent.' : ''}`));
}
const wordTag = w => AG.WORD[w[0]];
function typedBar(s) {
  const t = h('input', { id: 'typed', value: S.typed, placeholder: 'nothing', oninput: e => { S.typed = e.target.value; keep(); live.forEach(f => f()); } });
  const kinds = [...new Set(s.calls.filter(c => c.fm).map(c => c.variant))], sh = kinds.length > 1 && h('select', { id: 'shell', 'aria-label': 'Which script to use', onchange: e => { S.shell = e.target.value; keep(); live.forEach(f => f()); } }, kinds.map(k => h('option', { value: k }, { sh: 'Bash', ps: 'PowerShell', py: 'Python' }[k] || k)));
  const who = h('select', { id: 'agent', 'aria-label': 'Show what this agent gets', onchange: e => { S.agent = e.target.value; keep(); live.forEach(f => f()); } }, h('option', { value: 'all' }, 'in every agent'), AG.AGENTS.map(a => h('option', { value: a.id }, a.id === 'any' ? 'by the open standard' : 'in ' + a.name))); who.value = S.agent;
  if (sh) sh.value = kinds.includes(S.shell) ? S.shell : kinds[0];
  return h('div.typed', null, h('label', { for: 'typed' }, 'Pretend you typed'), t, sh, who, !got(s, 'claude').slot && h('p.by', null, 'This skill has no slot for your words. Claude Code adds them at the very end, after the word ARGUMENTS. Other agents see them in your own message.'));
}
const BY = { tool: 'Handled by software, before the agent reads it', agent: 'Read by the agent. Only the words make it work', program: 'Run by a program', format: 'A fixed shape that other skills or programs look for' };
const wordBox = (w, more) => h('dl.word', null, h('dt', null, h('code', null, w[0])), h('dd', null, w[2], more || ''), h('dd.by', null, BY[w[3].by] + '.'), w[3].how && h('dd', null, w[3].how), w[3].trap && h('dd.trap', null, w[3].trap), wordTag(w) && h('dd.where', null, AG.say(wordTag(w))));
function part(s, p, note, same) {
  const auto = E.describe(M(), s, p), key = 'part|' + s.path + '|' + p.id, deep = inLines(s, p), sec = h('section.part', { class: (p.kind === 'step' ? 'step' : '') + (deep ? ' deepen' : ''), id: 'p-' + p.id }), say = h('div.say');
  const swap = (on, line) => { if (on) S.lines.add(partKey(s, p)); else { S.lines.delete(partKey(s, p)); if (S.every) { for (const x of E.parts(s)) if (x.id !== p.id) S.lines.add(partKey(s, x)); S.every = false; } } if (line) S.open = s.id + '|' + line; keep(); const y = sec.getBoundingClientRect().top; viewRead(); const e = $('p-' + p.id); if (e) { scrollBy(0, e.getBoundingClientRect().top - y); const f = line ? e.querySelector('.lr.on .plus') : e.querySelector('.deeper'); if (f) f.focus({ preventScroll: true }); } };
  say.append(h('h3', { 'data-n': p.num }, p.title));
  if (note && same) say.append(h('p', null, note[0]), note[1] && h('p.watch', null, note[1])); else auto.forEach(t => say.append(h('p', null, t)));
  const facts = auto.filter(t => /^(Runs|Reads|Makes|Must not|Opens|Points to)/.test(t)); if (note && same && p.kind !== 'settings') facts.forEach(t => say.append(h('p.by', null, t)));
  const slot = h('div', { 'aria-live': 'polite' });
  const paint = () => { const a = S.ai[key]; slot.replaceChildren(...(a ? [h('p', null, a.text), a.done ? h('p.by', null, `${Mo()} read this part just now. It can be wrong.`) : ''] : [])); };
  paint();
  const us = LN.units(s).filter(u => u.start >= p.start && u.start <= p.end), todo = us.filter(u => !thin(u) && !readingOf(u));
  const count = us.filter(u => !thin(u)).length;
  say.append(slot, h('div.row', null, deep ? btn('Back to the overview', () => swap(false), 'link.deeper') : btn(`Go line by line (${count})`, () => swap(true), 'link.deeper'), btn('Change this part', () => openFile(s.path, p.start), 'link'), (!note || !same) && sample && !deep && btn(`Ask ${MO()} to explain it`, async e => { e.target.disabled = true; await explain(s, p, key, paint); e.target.disabled = false; }, 'link'),
    deep && todo.length && sample ? btn(`Ask ${MO()} to read ${todo.length === count ? 'these lines' : n(todo.length, 'more line')}`, e => explainLines(s, p, todo, e.target), 'link') : ''));
  if (deep) { sec.append(say, h('div.lrows', null, us.map(u => row(s, p, u)))); return sec; }
  const lines = s.doc.lines.slice(p.start - 1, p.end), LONG = 16, src = h('div.src', { onclick: e => { const l = e.target.closest('.ln'); if (!l || String(getSelection())) return; const at = +l.dataset.l, u = us.find(x => at >= x.start && at <= x.end && !thin(x)); if (u) swap(true, u.start); } });
  const show = all => {
    const pre = h('pre', null, (all ? lines : lines.slice(0, lines.length > LONG + 4 ? LONG : lines.length)).map((L, i) => h('span.ln', { 'data-l': p.start + i, class: L.trim() ? 'go' : '' }, h('i', null, p.start + i), h('span', null, marked(L), L ? '' : ' '))));
    src.replaceChildren(pre); if (!all && lines.length > LONG + 4) src.append(btn(`Show all ${lines.length} lines`, () => show(true), 'link more'));
  };
  show(false); sec.append(say, src); return sec;
}

// One line of the file, with its reading beside it. It opens to the root of the line.
const thin = u => ['edge', 'close', 'rule'].includes(u.kind);
const THIN = { edge: 'Marks where the settings start or end.', close: 'Ends the block. What follows is instructions again.', rule: 'Holds the table together. It says nothing by itself.' };
const NONE = { 'Setting': 'A setting that your agent\'s software reads.', 'Heading': 'A heading. It names the lines below it.', 'Hidden note': 'A note that does not show when the file is displayed. The agent can still read it.', 'Wrapper': 'Opens a block. What is inside is text to copy or read, not an order.', 'Wrapper for your words': 'Opens a block around your words, so they stay apart from the instructions.', 'Wrapper for a command': 'Opens a block with a command to run.', 'Slot for your words': 'What you typed lands here before the agent reads it.', 'Command': 'A command that the agent runs in the terminal.', 'Sample file': 'A line of a sample file.', 'Text to print or save': 'A line the agent copies into the chat or a file, with the blanks filled in.', 'Table': 'A row of a table to copy the shape of.', 'Box to tick': 'A point to finish before the work counts as done.', 'Sample': 'A sample. The agent takes it as a model.', 'Limit': 'Something the agent may not do.', 'Firm rule': 'A rule the agent has to follow.', 'Condition': 'Holds only in the case it names.', 'Introduces what follows': 'The title of the lines below it.', 'Instruction': 'Something the agent has to do.', 'Detail': 'Something the agent has to keep in mind.' };
const strong = (s, u) => WORDS.filter(w => (w[1].source[0] !== '^' || u.kind === 'setting') && new RegExp(w[1].source, w[1].flags).test(u.text));
const known = (s, u) => u.kind === 'setting' && strong(s, u).some(x => x[1].source[0] === '^');
const blanksIn = (s, u) => FR.blanks(M(), s).filter(b => b.by !== 'kit' && !WORDS.some(w => !w[3].sign && reOf(w).test(b.token)) && b.lines.some(l => l >= u.start && l <= u.end));
function autoRead(s, u) {
  const r = LN.role(s, u), w = strong(s, u).filter(x => !x[3].sign).slice(0, 2);
  if (known(s, u)) return w[0][2];
  if (u.kind === 'setting') { const m = u.text.match(/^([\w-]+)\s*:/); return !m || /^\s/.test(s.doc.lines[u.start - 1]) ? 'Belongs to the setting above it.' : `A setting called ${m[1]}. This page does not know it. Agents ignore a name they do not know, without an error.`; }
  const b = blanksIn(s, u)[0];
  const ph = !w.length && !b && PH.inSkill(M(), s).find(p => p.line === u.start && p.kind !== 'name'); if (ph) { const x = PH.explain(M(), s, ph), g = gist(x, ph)[0]; if (g) return x.written ? `${g} ${x.written.does}` : `${ph.text}: ${g.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}`; }
  return [NONE[r], ...w.map(x => `${x[0]}: ${x[2]}`), b && `${b.token} is a blank. ${b.say}`].filter(Boolean).join(' ');
}
function row(s, p, u) {
  const rd = readingOf(u), role = LN.role(s, u), id = s.id + '|' + u.start, code = h('pre.code', null, s.doc.lines.slice(u.start - 1, u.end).map((L, i) => h('span.ln', null, h('i', null, u.start + i), h('span', null, marked(L, u.kind)))));
  if (thin(u)) return h('div.lr.thin', null, h('div.mean', null, h('p.by', null, THIN[u.kind])), code);
  const box = h('div.lr', { id: 'l-' + u.start }), plus = h('button.plus', { type: 'button', 'aria-expanded': 'false', 'aria-label': `Line ${u.start}, more` });
  const ids = [...new Set([...AG.uses(s).filter(x => x.line >= u.start && x.line <= u.end).map(x => x.id), ...(LN.isKit(s) && /\{SCRIPT\}|\{ARGS\}|__SPECKIT_|__AGENT__/.test(u.text) ? ['kit'] : [])])], only = !ids.length ? '' : ids[0] === 'args' && LN.isKit(s) ? 'Not in every agent' : AG.short(ids[0]);
  const means = h('p', null, rd ? rd.r[0] : autoRead(s, u));
  box.append(h('div.mean', null, plus, h('div', null, h('span.role', { class: /^(Firm rule|Limit)$/.test(role) ? 'hard' : /^(Slot|Setting)/.test(role) ? 'soft' : '' }, role), only && h('span.only', null, only), means, rd ? rd.by === 'claude' ? h('p.by', null, 'Read by a model. It can be wrong.') : rd.by === 'folder' && h('p.by', null, 'From the readings file in this folder.') : !known(s, u) && h('p.by', null, 'Worked out from the shape of the line.'))), code);
  let deep = null, paint = null;
  const set = on => {
    box.classList.toggle('on', on); plus.setAttribute('aria-expanded', String(on)); if (deep) { deep.remove(); live = live.filter(f => f !== paint); deep = null; }
    if (on) { [deep, paint] = root(s, u, rd); live.push(paint); box.append(deep); }
  };
  box.onclick = e => { if (e.target.closest('.deep') || String(getSelection())) return; const on = !box.classList.contains('on'); set(on); S.open = on ? id : null; };
  plus.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return; const all = [...main.querySelectorAll('.plus')], x = all[all.indexOf(plus) + d]; if (x) { e.preventDefault(); x.focus(); x.closest('.lr').scrollIntoView({ block: 'nearest' }); } };
  if (S.open === id) set(true);
  return box;
}
const cutOut = (s, u) => { // the file without this line. A wrapper goes out as a pair.
  const L = rawLines(s); let e = u.kind === 'open' ? u.start : 0; while (e && e < s.doc.lines.length && !/^\s*(`{3,}|~{3,})\s*$/.test(s.doc.lines[e])) e++;
  if (e && e < L.length) L.splice(e, 1); L.splice(u.start - 1, u.end - u.start + 1); return L.join('\n');
};
const PLACES = ['Software prepares it', 'The agent reads it', 'A program runs', 'You see a result'];
const phrasesAt = (s, u) => PH.inSkill(M(), s).filter(p => p.line === u.start && p.kind !== 'name' && gist(null, p)[0]).slice(0, 5);
function root(s, u, rd) {
  const track = h('ol.track'), gets = h('div'), cut = h('div', { 'aria-live': 'polite' }), words = strong(s, u), main1 = words.filter(w => !w[3].sign), signs = words.filter(w => w[3].sign);
  const paint = () => {
    const each = eachGets(s, u), rec = { ...got(s, S.agent === 'all' ? 'claude' : S.agent), mixed: each.length > 1 }, way = LN.path(s, u, rec);
    track.replaceChildren(...PLACES.map((t, i) => h('li', { class: way[i] ? 'yes' : '' }, h('strong', null, t), h('span', null, way[i] || (i === 2 ? 'Nothing runs.' : i === 3 ? 'Nothing you see from this line alone.' : 'Nothing to do here.')))));
    const body = x => [x.gone ? h('p', null, 'Nothing. ', x.why) : x.same ? h('p', null, each.length > 1 || x.left.length ? 'The same text as in the file.' : 'The same text, letter by letter.') : h('pre.gets', null, x.g.map((y, i) => [i ? '\n' : '', (y.bits || []).map(b => b.on ? h('ins', null, b.t) : b.t)])), x.list ? h('p.by', null, x.g[0].why) : '', x.left.length ? h('p.by', null, x.ask ? 'The docs do not say that it is swapped, so expect it to stay like this. ' : '', x.left[0].miss) : ''];
    gets.replaceChildren(...(each.length === 1 ? [h('h4', null, S.agent === 'all' ? 'What every agent gets' : `What ${each[0].names[0] === 'Any agent' ? 'the open standard promises' : each[0].names[0] + ' gets'}`), ...body(each[0])] : [h('h4', null, 'What each agent gets'), ...each.map(x => h('div.who', null, h('h5', null, AG.list(x.names)), body(x)))]), /\$ARGUMENTS|\{ARGS\}/.test(u.text) && !S.typed ? h('p.by', null, 'Type something in "Pretend you typed" above and watch it land here.') : '');
  };
  const links = touching(s, u);
  const d = h('div.deep', null, track, h('div.two', null,
    h('div', null, h('h4', null, main1.length + blanksIn(s, u).length > 1 ? 'The special words here' : main1.length || blanksIn(s, u).length ? 'The special word here' : phrasesAt(s, u).length ? 'The working words here' : 'No special words here'), main1.length || blanksIn(s, u).length || phrasesAt(s, u).length ? main1.map(w => wordBox(w)) : h('p', null, 'Plain language. The agent takes it as it reads.'),
      blanksIn(s, u).map(b => h('dl.word', null, h('dt', null, h('code', null, b.token)), h('dd', null, 'A blank. ' + b.say), b.quote && h('dd', null, quote(b.path, b.line)))),
      phrasesAt(s, u).map(p => { const [say, from] = gist(PH.explain(M(), s, p), p); return h('dl.word', null, h('dt', null, h('code', null, p.text)), h('dd', null, say), h('dd.by', null, FROM[from], ' ', btn('More', () => { S.wmode = 'one'; S.phrase = p.line + '|' + p.text; go('words', s.id); }, 'link'))); }),
      signs.length > 0 && h('details', null, h('summary', null, 'The signs in this line'), signs.map(w => wordBox(w)))),
    h('div', null, gets,
      h('h4', null, 'If you take it out'), rd && rd.r[1] && h('p', null, rd.r[1]), cut,
      links.length > 0 && [h('h4', null, 'What it connects to'), h('ul.links', null, links.map(x => h('li', null, x)))],
      h('div.row', null, btn('Change this line', () => openFile(s.path, u.start), 'link'), btn('Take it out in the editor', () => { edit(s.path, cutOut(s, u)); openFile(s.path, u.start); }, 'link'), !rd && sample && btn(`Ask ${MO()} about this line`, e => explainLines(s, null, [u], e.target), 'link')))));
  paint(); cut.replaceChildren(h('p.by', null, 'Checking...')); setTimeout(() => cut.isConnected && cut.replaceChildren(...without(s, u, rd)), 30);
  return [d, paint];
}
function without(s, u, rd) { // runs the real check on the file without this line
  const f = now(), r = E.compare(f, { ...f, [s.path]: cutOut(s, u) }), list = [...r.breaks, ...r.risks];
  if (!list.length) return [h('p.by', null, rd && rd.r[1] ? 'The checks find no broken pointer and no lost rule. Nothing would warn you.' : 'The checks find no broken pointer and no lost rule, so nothing would warn you.')];
  return [h('ul.cut', null, list.slice(0, 5).map(x => h('li', null, h('span.tag.' + (x.level === 'proven' ? 'bad' : 'warn'), null, LEVEL[x.level]), x.title, '. ', x.why && x.why.length < 170 ? h('span.by', null, x.why) : ''))), list.length > 5 && h('p.by', null, `and ${n(list.length - 5, 'more thing')}`)].filter(Boolean);
}
function touching(s, u) {
  const inside = l => l >= u.start && l <= u.end, out = [], seen = new Set();
  const say = (k, ...x) => { if (!seen.has(k)) { seen.add(k); out.push(x); } };
  for (const m of u.text.matchAll(/hooks\.((?:before|after)_\w+)/g)) { const hs = M().exts.flatMap(x => x.hooks.filter(q => q.event === m[1]).map(q => [x, q])); if (!hs.length) say(m[1], `No add-on here uses ${m[1]}.`); for (const [x, q] of hs) say(m[1] + q.command, `${x.name || x.id} runs ${q.command} here. ${q.optional === false ? 'It has to run.' : 'You are asked first.'}`); }
  if (/\{SCRIPT\}/.test(u.text)) for (const c of s.calls.filter(c => c.fm && c.file)) say('script' + E.stemKey(c.file), 'Runs ', btn(file(c.file), () => openFile(c.file, 1), 'link'));
  for (const e of M().edges) if (e.from === s.id && (e.lines || [e.line]).some(inside)) {
    const t = thingOf(e.to), lab = (t || { label: e.to }).label; if (e.kind === 'handoff') say('h' + e.to, 'Hands over to ', btn(e.to, () => go('read', e.to), 'link'));
    else if (e.script) say('script' + E.stemKey(e.script), 'Runs ', btn(file(e.script), () => openFile(e.script, 1), 'link'));
    else if (VERB[e.kind] && e.kind !== 'hook') say(e.kind + e.to, `${VERB[e.kind]} ${lab}`);
  }
  for (const r of s.refs.filter(r => inside(r.line))) { const t = M().byId.get(r.to); if (t) say('r' + t.id, 'Names the skill ', btn(t.id, () => go('read', t.id), 'link')); }
  return out.slice(0, 8);
}
async function explainLines(s, p, us, b) {
  const some = us.slice(0, 40), a = Math.max(0, some[0].start - 12), was = b.textContent; b.disabled = true; b.textContent = `${Mo()} is reading...`;
  try {
    const d = await ai.json(PR.lines({ id: s.id, desc: s.desc, around: s.doc.lines.slice(a, some[some.length - 1].end + 4).join('\n'), texts: some.map(u => u.text) }), { cache: false });
    let k = 0; const str = x => String(x == null ? '' : x).slice(0, 500).trim();
    for (const x of Array.isArray(d && d.lines) ? d.lines : []) { const u = some[(x && x.n) - 1]; if (u && str(x.means)) { S.mine[LN.key(u.text)] = str(x.without) ? [str(x.means), str(x.without)] : [str(x.means)]; k++; } }
    if (!k) throw { code: 'invalid_json' };
    put('mine', S.mine); if (S.view === 'read' && S.skill === s.id) { const y = scrollY; viewRead(); scrollTo(0, y); }
  } catch (e) { b.disabled = false; b.textContent = was; b.after(h('span.by', { role: 'status' }, ' ' + oops(e))); }
}
const tip = $('tip');
document.addEventListener('pointerover', e => { const m = e.target.closest && e.target.closest('mark[data-w]'); if (!m) { tip.hidden = true; return; } const w = WORDS.find(x => x[0] === m.dataset.w); tip.textContent = `${w[2]} ${BY[w[3].by]}.`; tip.hidden = false; const r = m.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(r.left, innerWidth - tip.offsetWidth - 8)) + 'px'; tip.style.top = (r.bottom + tip.offsetHeight + 8 > innerHeight ? r.top - tip.offsetHeight - 6 : r.bottom + 6) + 'px'; });

// ---------- test a change ----------
const T = 'templates/commands/';
const swap = (p, a, b) => f => ({ [p]: f[p].replace(a, () => b) });
const EXAMPLES = [
  ['Add a security review to plan', T + 'plan.md', 'safe', swap(T + 'plan.md', '## Key rules', '### Phase 2: Security review\n\n1. List the data the feature stores and who can read it\n2. Note each trust boundary in `research.md`\n\n## Key rules')],
  ['Add a step to implement', T + 'implement.md', 'steps', f => { const p = T + 'implement.md'; let t = f[p]; for (let k = 9; k >= 2; k--) t = t.replace(new RegExp('^' + k + '\\. ', 'm'), (k + 1) + '. '); return { [p]: t.replace(/^3\. \*\*Check checklists/m, '2. **Check the branch**: Make sure the working tree is clean.\n\n3. **Check checklists') }; }],
  ['Add a script option that does not exist', T + 'implement.md', 'flag', swap(T + 'implement.md', 'check-prerequisites.sh --json --require-tasks', 'check-prerequisites.sh --json --require-tests')],
  ['Change how tasks are numbered', T + 'tasks.md', 'shape', f => ({ [T + 'tasks.md']: f[T + 'tasks.md'].replace(/\bT0(\d\d)/g, 'TASK-$1') })],
  ['Let analyze fix what it finds', T + 'analyze.md', 'conflict', swap(T + 'analyze.md', '### 8. Offer Remediation\n', '### 8. Offer Remediation\n\nWrite the fixes straight into `spec.md` and save the report to `analysis.md`.\n')],
  ['Rename the task list file', T + 'tasks.md', 'file', f => ({ [T + 'tasks.md']: f[T + 'tasks.md'].replace(/tasks\.md/g, 'tasklist.md') })],
];
let edT;
function viewTest() {
  const files = now(); if (!(S.file in files)) S.file = M().skills[0] ? M().skills[0].path : Object.keys(files)[0]; if (!S.file) { if (!dirty()) return empty(); const v = h('section.verdict'), d = h('div', { id: 'delta' }), f = h('div'); paintVerdict(v); paintDelta(d); paintFound(f); main.replaceChildren(v, h('div.view', null, d, f)); return; } // the change took every file away
  const delta = h('div', { id: 'delta' }), verdict = h('section.verdict', { 'aria-live': 'polite', id: 'verdict' }), found = h('div', { id: 'found' }), gut = h('div.gut', { 'aria-hidden': 'true' });
  const area = h('textarea', { id: 'editor', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'off', 'aria-label': 'Skill file text' }); area.value = files[S.file] || '';
  const byGroup = [['Skills', M().skills.map(s => s.path)], ['Templates', Object.values(M().templates)], ['Extension files', M().exts.map(x => x.path)], ['Scripts', Object.keys(M().scripts)], ['Settings, hooks and plugins', CT.layers(M()).files]];
  { const had = new Set(byGroup.flatMap(g => g[1])); byGroup.push(['Other files', Object.keys(files).filter(p => typeof files[p] === 'string' && !had.has(p) && !/(^|\/)LICENSE/.test(p)).slice(0, 1500)]); if (S.file in files && !byGroup.some(g => g[1].includes(S.file))) byGroup.push(['Open now', [S.file]]); }
  const names = new Map(M().skills.map(s => [s.path, s.id]));
  const sel = h('select', { id: 'test-file', 'aria-label': 'File to change', onchange: e => { S.file = e.target.value; keep(); viewTest(); } }, byGroup.filter(g => g[1].length).map(([g, ps]) => h('optgroup', { label: g }, ps.map(p => h('option', { value: p }, `${names.get(p) || p}${p in S.edits ? ' (changed)' : ''}`))))); sel.value = S.file;
  const paint = () => { paintVerdict(verdict); paintDelta(delta); paintFound(found); paintGutter(gut, area); gut.scrollTop = area.scrollTop; };
  area.oninput = () => { S.example = null; paintGutter(gut, area, true); clearTimeout(edT); edT = setTimeout(() => { edit(S.file, area.value); paint(); }, 220); };
  area.onscroll = () => { gut.scrollTop = area.scrollTop; };
  area.onkeydown = e => { if (e.key === 'Tab' && !e.shiftKey && !e.altKey) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); area.oninput(); } if (e.key === 'Escape') sel.focus(); };
  const idea = h('textarea', { id: 'idea', rows: 2, placeholder: 'For example: also ask who owns the data before writing the plan' });
  const ideaNote = h('p.by', { role: 'status' });
  const left = h('div', null,
    !S.custom && h('div.block', null, h('h2', null, 'Try one of these'), h('div.tries', null, EXAMPLES.map(x => h('button.chip', { type: 'button', 'aria-pressed': String(S.example === x[0]), onclick: () => { S.edits = {}; S.gone = []; S.pull = null; Object.assign(S.edits, x[3](S.base)); S.ai = {}; S.file = x[1]; S.example = x[0]; refresh(); keep(); viewTest(); jumpToChange(); } }, x[0])))),
    h('div.block', null, h('h2', null, S.custom ? 'Change a file' : 'Or change any file yourself'), h('div.pick', { style: 'margin-bottom:10px' }, sel, S.file in S.edits && btn('Undo in this file', () => { edit(S.file, S.base[S.file]); S.example = null; viewTest(); })), h('div.ed', null, gut, area), h('p.by', { style: 'margin-top:6px' }, 'Checks run as you type. Press Escape to leave the editor.')),
    sample && M().skills.some(s => s.path === S.file) && h('div.ask', null, h('label', { for: 'idea' }, `Describe a feature and let ${MO()} draft the edit`), idea, h('div.row', null, btn('Draft it', e => draft(idea.value, ideaNote, e.target), 'btn.main')), ideaNote));
  main.replaceChildren(verdict, h('div.view', null, tabs2('test'), delta, h('div.lab2', null, left, found))); paint();
}
function jumpToChange() { if (!$('editor')) return; const f = [...R.breaks, ...R.risks].find(f => f.path === S.file), d = E.lineDiff(S.base[S.file] || '', now()[S.file] || '').find(x => x.t === '+'); jump(S.file, d ? d.b : f ? f.line : 1, true); }
function jump(path, line, quiet) {
  if (S.file !== path || !$('editor')) { S.file = path; if (S.view !== 'test') { location.hash = 'test'; show('test'); } else viewTest(); }
  const a = $('editor'), L = a.value.split('\n'), at = L.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0), px = parseFloat(getComputedStyle(a).lineHeight);
  if (!quiet) { a.focus({ preventScroll: true }); a.setSelectionRange(at, at + (L[line - 1] || '').length); a.closest('.ed').scrollIntoView({ block: 'nearest' }); }
  a.scrollTop = Math.max(0, (line - 6) * px); a.scrollLeft = 0;
}
function openFile(path, line) { S.file = path; location.hash = 'test'; show('test'); jump(path, line || 1); }
function paintVerdict(box) {
  const b = R.breaks.length, r = R.risks.length, held = R.held.length, D = dirty();
  box.className = 'verdict ' + (D ? R.verdict : '');
  const title = !D ? 'Nothing changed yet' : b ? `This breaks ${n(b, 'thing')}` : r ? `Nothing is broken, but check ${n(r, 'thing')}` : 'Nothing breaks';
  const line = !D ? `${n([...E.check(M()).values()].filter(c => c.ok && !c.outside).length, 'connection')} hold now. Make a change and see which ones still do.` : `${b && r ? `${n(r, 'more thing')} to check. ` : ''}${held} connections still hold.${b ? '' : r ? ' These depend on what you meant.' : ' That covers pointers and firm rules. ' + (sample ? `Ask ${MO()} if the meaning still fits.` : '')}`;
  box.replaceChildren(h('div', null, h('h1', null, title), h('p', null, line), S.pull && D && h('p.from', null, `${S.pull.name}: ${n(R.changed.length, 'file')}${S.pull.missed && S.pull.missed.length ? `. ${n(S.pull.missed.length, 'file')} in the diff could not be placed on this set, so ${S.pull.missed.length === 1 ? 'it is' : 'they are'} not checked: ${S.pull.missed.slice(0, 5).join(', ')}${S.pull.missed.length > 5 ? ' and more' : ''}` : ''}`)), !D ? h('div.row', null, btn('Check a pull request', openPull), S.meta.demo && btn('Try the example pull request', () => readChange(S.meta.demo, 'Example pull request'))) : h('div.row', null, btn('Undo all', () => { clearEdits(); viewTest(); }), btn('Copy report', e => copy(report(), e.target)), downloads && S.file in S.edits && btn('Save file', saveFile), btn('Check a pull request', openPull)));
}
const LEVEL = { proven: 'Breaks', likely: 'Check' };
function finding(f) {
  const inSet = f.path in now(), lines = f.lines && f.lines.length > 1 ? f.lines : [f.line];
  return h('div.find', { class: f.level === 'proven' ? '' : 'r' }, h('h3', null, h('b', null, LEVEL[f.level]), h('span', null, f.title)), h('p', null, f.why),
    f.now && h('p.now', null, 'Now: ' + f.now.replace(/\*\*/g, '').slice(0, 260)), f.fix && h('p', null, 'Did you mean ', h('code', null, f.fix), '?'),
    h('p', null, inSet ? lines.slice(0, 4).map((l, i) => [i ? ', ' : '', btn(`${i ? '' : file(f.path) + ' '}line ${l}`, () => jump(f.path, l), 'link')]) : h('span.by', null, f.path)));
}
function paintFound(box) {
  const D = dirty(), soft = R.risks.filter(f => f.type !== 'Control'), by = {}; for (const c of R.held) (by[c.type] = by[c.type] || []).push(c);
  const reach = [...R.reach.entries()].filter(([id]) => !R.changed.includes((skillBy(id) || {}).path));
  const kids = [];
  if (D) {
    if (R.breaks.length) kids.push(h('div.block', null, h('h2', null, 'Will not work'), h('p.by', null, 'Checked against the files. No opinion involved.'), R.breaks.map(finding)));
    if (soft.length) kids.push(h('div.block', null, h('h2', null, 'May change what the skill does'), h('p.by', null, 'Worked out from the wording, so read each one. It may be what you wanted.'), soft.map(finding), R.risks.length > soft.length && h('p.by', null, `${n(R.risks.length - soft.length, 'more change')} to what controls the agent ${R.risks.length - soft.length === 1 ? 'is' : 'are'} in the table above.`)));
    kids.push(h('div.block', null, h('h2', null, 'Who feels this change'), reach.length ? h('p', null, reach.map(([id]) => (skillBy(id) || { short: id }).short).join(', ') + (reach.length === 1 ? ' uses' : ' use') + ' what you changed.') : h('p.none', null, 'No other skill uses what you changed.')));
    kids.push(judgeBox());
  } else kids.push(h('div.block', null, h('h2', null, 'What gets checked'), h('p', null, 'Every pointer in every file: script names and options, the values scripts return, skill names, handoffs, templates, steps, sections and hooks. If one stops resolving, that is a break.'), h('p', { style: 'margin-top:8px' }, 'Then the wording: rules that got weaker or vanished, limits that disagree, files nobody makes any more, and formats that other skills search for. Those come up as things to check.')));
  const holds = D ? R.held : [...E.check(M()).values()].filter(c => c.ok && !c.outside && c.what), g = {}; for (const c of holds) (g[c.type] = g[c.type] || []).push(c);
  kids.push(h('div.block', null, h('h2', null, D ? 'Still works' : 'What holds today'), Object.entries(g).sort((a, b) => b[1].length - a[1].length).map(([t, cs]) => { const d = h('details', null, h('summary', null, `${t}: ${cs.length}`)); d.ontoggle = () => { if (d.open && d.children.length < 2) d.append(h('ul', null, cs.slice(0, 200).map(c => h('li', null, `${(c.skill || file(c.path)).replace(/^speckit[.-]/, '')}: ${c.what}`)))); }; return d; })));
  if (R.old.length) kids.push(h('div.block', null, h('h2', null, `Already wrong before you changed anything: ${R.old.length}`), h('details', null, h('summary', null, 'Show them'), R.old.slice(0, 60).map(finding))));
  if (D) for (const p of R.changed) kids.push(h('div.block', null, h('h2', null, `Your edit to ${file(p)}`), p in now() ? diff(p) : h('p', null, 'File removed.')));
  box.replaceChildren(...kids);
}
const diff = p => { const d = E.lineDiff(S.base[p] || '', now()[p] || ''); return h('pre.diff', null, d.slice(0, 160).map(x => h('div', { class: x.t === '+' ? 'a' : 'd' }, `${x.t === '+' ? '+' : '-'} ${x.text}`)), d.length > 160 && h('div', null, `and ${d.length - 160} more lines`)); };
function paintGutter(gut, area, quick) {
  const c = area.value.split('\n').length, mark = {};
  if (!quick) { for (const f of R.risks) if (f.path === S.file) for (const l of f.lines || [f.line]) mark[l] = 'c'; for (const f of R.breaks) if (f.path === S.file) for (const l of f.lines || [f.line]) mark[l] = 'b'; for (const x of S.file in S.edits ? E.lineDiff(S.base[S.file] || '', area.value) : []) if (x.t === '+' && !mark[x.b]) mark[x.b] = 'n'; }
  gut.replaceChildren(...Array.from({ length: c }, (_, i) => h('span', { class: mark[i + 1] || '' }, i + 1)), h('span', null, ' '), h('span', null, ' '));
}
async function copy(text, b) { const was = b.textContent; try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { const t = h('textarea', { readonly: true, rows: 6, style: 'width:100%' }); t.value = text; b.closest('section,div.ask,div').after(t); t.select(); b.textContent = 'Select and copy'; } setTimeout(() => { b.textContent = was; }, 1800); }
function report() {
  const row = f => `| ${LEVEL[f.level]} | ${f.title.replace(/\|/g, '/')} | ${f.why.replace(/\|/g, '/')} | ${f.path}:${f.line} |`, a = S.ai.judge && S.ai.judge.data;
  return [`# Skill change report`, '', `Set: ${S.meta.name}${S.custom ? '' : ` ${S.meta.version} (${S.meta.commit.slice(0, 7)})`}`, ...(S.pull ? [`Change: ${S.pull.name}`] : []), `Changed: ${R.changed.join(', ')}`, `Result: ${n(R.breaks.length, 'break')}, ${n(R.risks.length, 'thing')} to check, ${R.held.length} connections still hold`, '', '| Change | What | Name | Control |', '| --- | --- | --- | --- |', ...R.delta.filter(x => !CH.minor(x)).slice(0, 200).map(x => `| ${x.how} | ${x.cat} | ${nameOfDelta(x).replace(/\|/g, '/')} | ${x.lean ? `${CH.TONE[x.lean]}. ${x.means}` : ''} |`), '', '| Level | What | Why | Where |', '| --- | --- | --- | --- |', ...[...R.breaks, ...R.risks].map(row), ...(a ? ['', `Opinion of ${S.ai.judge.who}, not a test: ${a.verdict}. ${a.purpose}`, ...a.points.map(p => `- ${p.effect}: ${p.what}. ${p.why}`)] : []), ''].join('\n');
}
async function saveFile() { try { const name = file(S.file); await downloads.save({ filename: /\.(md|txt|json)$/.test(name) ? name : name + '.txt', data: now()[S.file] }); } catch { /* declined */ } }

// ---------- what a change adds, removes and alters ----------
const nameOfDelta = x => `${x.of ? short(x.of) + ': ' : ''}${x.name}${/renamed|moved/.test(x.how) && x.was ? `, was ${x.was.name}` : ''}${x.note ? `, ${x.note}` : ''}`;
const HOW = { added: 'Added', removed: 'Removed', changed: 'Changed', reworded: 'Reworded', renamed: 'Renamed', moved: 'Moved' };
function paintDelta(box) {
  if (!dirty()) { box.replaceChildren(); return; }
  const all = R.delta, seen = new Set(), rows = all.filter(x => { const k = x.cat + x.how + nameOfDelta(x) + x.lean; return !CH.minor(x) && !seen.has(k) && seen.add(k); }), small = all.length - all.filter(x => !CH.minor(x)).length, rank = x => x.lean === 'tighter' ? 1 : x.lean ? 0 : 2; rows.sort((a, b) => rank(a) - rank(b));
  if (!rows.length) { box.replaceChildren(h('div.block', null, h('h2', null, 'What it adds and removes'), h('p.none', null, small ? 'Nothing was added or removed. Only wording inside sections, or files outside the skills, changed.' : 'Nothing was added or removed.'))); return; }
  const count = k => rows.filter(x => k.includes(x.how)).length, less = rows.filter(x => x.lean && x.lean !== 'tighter').length, say = [[count(['added']), 'added'], [count(['removed']), 'removed'], [count(['changed', 'reworded', 'renamed', 'moved']), 'changed']].filter(x => x[0]).map(x => x.join(' ')).join(', ');
  const line = x => h('tr', null, h('td', null, h('span.how-' + (x.how === 'added' || x.how === 'removed' ? x.how : 'changed'), null, HOW[x.how])), h('td', null, x.cat), h('td.nm', null, x.how === 'removed' ? nameOfDelta(x) : btn(nameOfDelta(x), () => openFile(x.path, x.line), 'link')), h('td', null, x.lean && [h('span.tag.' + (x.lean === 'tighter' ? 'ok' : 'warn'), null, CH.TONE[x.lean]), x.means]));
  box.replaceChildren(h('div.block', null, h('h2', null, 'What it adds, removes and changes'), h('p.by', null, `${say}.${less ? ` ${n(less, 'line gives', 'lines give')} the agent more room or run something new, and ${less === 1 ? 'comes' : 'come'} first.` : ''}${small ? ` ${n(small, 'smaller change')} inside sections or in other files ${small === 1 ? 'is' : 'are'} left out.` : ''}`), table(['Change', 'What', 'Name', 'What it means for control'], rows, line, 12)));
}
function table(heads, rows, line, cap = 40) { // a plain table that opens to its full length on a press
  const body = h('tbody', null, rows.slice(0, cap).map(line)), box = h('div', null, h('div.scroll', null, h('table.grid', null, h('thead', null, h('tr', null, heads.map(x => h('th', { scope: 'col' }, x)))), body)));
  if (rows.length > cap) box.append(btn(`Show all ${rows.length}`, e => { body.append(...rows.slice(cap).map(line)); e.target.remove(); }, 'link more'));
  return box;
}

// ---------- bringing in a pull request ----------
const openPull = () => { $('pull-note').textContent = ''; $('pull').showModal(); };
function adoptChange(name, before, after, missed, keepBase) { // both versions as {path: text}, null when only the name is known
  const edits = {}, gone = Object.keys(before).filter(p => !(p in after)); for (const p in after) if (after[p] !== before[p]) edits[p] = after[p];
  if (!Object.keys(edits).length && !gone.length) return 'The two versions are the same.';
  if (![before, after].some(v => { const m = E.build(v); return m.skills.length || CT.layers(m).files.length; })) return 'There is no skill, hook or plugin file in either version. A skill is a SKILL.md, or a .md file in a commands folder.';
  if (!keepBase) setBase(before, { name: name.replace(/ #\d+$/, '') }, true); S.edits = edits; S.gone = gone; S.example = null; S.ai = {}; S.pull = { name, missed: missed || [] }; refresh();
  const f = [...R.breaks, ...R.risks].find(f => typeof now()[f.path] === 'string'), first = f ? f.path : R.changed.find(p => M().skills.some(s => s.path === p)) || R.changed.find(p => typeof now()[p] === 'string'); if (first) S.file = first; else if (!(S.file in now())) S.file = M().skills[0] && M().skills[0].path;
  $('pull').close(); keep(); location.hash = 'test'; show('test'); scrollTo(0, 0); jumpToChange(); return '';
}
function readChange(text, name) { // a change file made by the command, or a diff
  if (/^\s*\{/.test(text)) {
    let d; try { d = JSON.parse(text); } catch { return 'That file is cut off or is not a change file.'; }
    const ok = o => o && typeof o === 'object' && !Array.isArray(o) && Object.values(o).every(v => v === null || typeof v === 'string'); if (d.format !== 'skill-wiring-change' || !ok(d.before) || !ok(d.after)) return 'That is not a change file from the skill-wiring command.';
    return adoptChange(String(d.name || name).slice(0, 120), d.before, d.after);
  }
  const r = CH.applyPatch(S.base, text); if (r.error) return r.error;
  if (r.missed.length === r.count) return `None of the ${n(r.count, 'file')} in this diff fits the set that is open now, which is ${S.meta.name}. Load that repo first, or use the command.`;
  return adoptChange(name, r.before, r.after, r.missed, !r.turned);
}
{
  const note = t => { $('pull-note').textContent = t; }, LINK = /^\s*https:\/\/([\w.-]+)\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[\/?#]\S*)?\s*$/, linkName = () => { const m = $('pull-link').value.match(LINK); return m ? `${m[2]}/${m[3]} #${m[4]}` : 'Your diff'; };
  $('pull-link').oninput = () => {
    const m = $('pull-link').value.match(LINK), box = $('pull-steps'); if (!m) { box.replaceChildren($('pull-link').value.trim() ? h('p.by', null, 'It should look like https://github.com/owner/repo/pull/12') : ''); return; }
    const url = `https://${m[1]}/${m[2]}/${m[3]}/pull/${m[4]}`, cmd = `node skill-wiring.cjs pr ${url} --page change.json`;
    if (LOCAL) { box.replaceChildren(h('div.row', null, btn('Get it', async e => { const b = e.target; b.disabled = true; note('Your git is fetching it...'); try { note(readChange(JSON.stringify(await post('api/pull', { link: url })), linkName())); } catch (x) { note(x.say || oops(x)); } b.disabled = false; }, 'btn.main'), h('span.by', null, 'Your own git fetches it, with its own sign-in. Nothing in it is run.'))); return; }
    box.replaceChildren(h('p', null, 'A page on claude.ai cannot reach GitHub by itself, so pick one of these.'), h('ol.ways', null,
      h('li', null, h('b', null, 'The command: '), 'works for any repo your git can read. It prints the answer and saves change.json, which you can open below. The command comes from the Workflow tab.', h('div.codebox', null, h('pre.shell', { tabindex: 0 }, cmd), btn('Copy', e => copy(cmd, e.target)))),
      h('li', null, h('b', null, 'The diff: '), h('a', { href: url + '.diff', target: '_blank', rel: 'noopener noreferrer' }, 'open it on GitHub'), ', copy all of it and paste it below. The repo has to be the set that is open here, which is now ', S.meta.name, '.')));
  };
  $('pull-go').onclick = () => { const t = $('pull-text').value; note(t.trim() ? 'Reading...' : 'Paste a diff first.'); if (t.trim()) setTimeout(() => { try { note(readChange(t, linkName())); if (!$('pull').open) $('pull-text').value = ''; } catch { note('That could not be read.'); } }, 20); };
  const fromFile = async f => { note('Reading...'); try { note(readChange(await f.text(), linkName() === 'Your diff' ? f.name.replace(/\.(diff|patch|json|txt)$/i, '') : linkName())); } catch { note('That could not be read.'); } };
  $('pull-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) fromFile(f); };
  const drop = $('pull-drop'); for (const [ev, on] of [['dragover', 1], ['dragleave', 0], ['drop', 0]]) drop.addEventListener(ev, e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); drop.classList.toggle('over', !!on); }); drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) fromFile(f); });
  const two = {}; for (const k of ['a', 'b']) $('pull-' + k).onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; note('Reading...'); try { two[k] = { name: f.name, files: await unzip(await f.arrayBuffer()) }; e.target.previousSibling.textContent = `${k === 'a' ? 'Before' : 'After'}: ${f.name}`; if (!two.a || !two.b) { note(`Now pick the version ${k === 'a' ? 'after' : 'before'} the change.`); return; }
    const top = o => { const t = new Set(Object.keys(o).map(p => p.split('/')[0])); return t.size === 1 && Object.keys(o).every(p => p.includes('/')) ? [...t][0] : null; }, A1 = top(two.a.files), B1 = top(two.b.files), cut = (o, t) => A1 && B1 && A1 !== B1 ? Object.fromEntries(Object.entries(o).map(([p, v]) => [p.slice(t.length + 1), v])) : o; // GitHub names the top folder after the version
    note(adoptChange(`${two.a.name} to ${two.b.name}`, cut(two.a.files, A1), cut(two.b.files, B1))); } catch (x) { note(x.message || 'That could not be read.'); } };
}

// ---------- the layers of control ----------
const spot = (p, l) => btn(`${file(p)} line ${l}`, () => openFile(p, l), 'link');
function viewControls() {
  const m = M(), L = CT.layers(m), rules = m.skills.reduce((c, s) => c + E.rulesIn(s, 1, 1e6).length, 0), started = L.scripts.filter(x => x.by.length || x.hook.length), idle = L.scripts.filter(x => !x.by.length && !x.hook.length), jumpTo = id => () => { const e = $(id); if (e) { e.scrollIntoView({ block: 'start' }); e.focus({ preventScroll: true }); } };
  const soft = L.rules.length + L.hooks.length + L.servers.length + L.programs.length, granted = L.grants.reduce((c, g) => c + g.tools.length, 0);
  const layers = [
    ['Permissions', L.rules.length, 'c-rules', 'The software refuses, asks you or allows, before a tool runs.', 'No'],
    ['Hooks', L.hooks.length, 'c-hooks', 'The software runs a program at a set moment.', 'No'],
    ['Tools a skill may use', granted, 'c-grants', 'The software reads the list in the skill\'s settings.', 'No, in agents that know the field'],
    ['Tool servers (MCP)', L.servers.length, 'c-servers', 'The software offers extra tools. The agent picks when to use them.', 'It decides'],
    ['Background programs', L.programs.length, 'c-programs', 'The software starts them and keeps them running.', 'No'],
    ['Scripts', started.length, 'c-scripts', 'A program does the work, but the agent has to start it.', L.hooks.some(x => x.run.length) ? 'Yes, unless a hook starts it' : 'Yes'],
    ['Add-on hooks', L.addons.length, 'c-addons', 'The skill text tells the agent to look for them and run them.', 'Yes'],
    ['Firm rules in the text', rules, '', 'Only the words, such as MUST and NEVER.', 'Yes'],
  ];
  const sec = (id, title, say, ...kids) => h('section.block.layer', { id, tabindex: -1 }, h('h2', null, title), say && h('p.by', null, say), kids), kids = [];
  if (L.faults.length) kids.push(sec('c-faults', `${n(L.faults.length, 'control')} may not work`, '', L.faults.slice(0, 60).map(finding)));
  if (L.rules.length) kids.push(sec('c-rules', 'Permissions', 'A refusal wins over a question, and a question wins over an allow.', table(['Decision', 'Applies to', 'Where'], L.rules, x => h('tr', null, h('td', null, h('span.tag.' + (x.kind === 'deny' ? 'bad' : x.kind === 'allow' ? 'ok' : 'warn'), null, { deny: 'Refuse', ask: 'Ask you', allow: 'Allow', mode: 'Mode', sandbox: 'Sandbox' }[x.kind])), h('td.nm', null, h('code', null, x.rule)), h('td', null, spot(x.path, x.line))))));
  if (L.hooks.length) {
    const by = CT.STAGES.map(([k, t]) => [t, L.hooks.filter(x => x.stage === k)]), others = [...new Set(L.hooks.filter(x => x.blocks === null).map(x => x.who || 'an agent I could not tell'))];
    const card = x => h('li.hook', { class: x.blocks ? 'gate' : '' }, h('strong', null, x.ev), x.matcher && h('p', null, 'on ', h('code', null, x.matcher.length > 80 ? x.matcher.slice(0, 77) + '...' : x.matcher)), h('p', null, x.kind === 'command' ? 'runs ' : `${x.kind}: `, x.run.length ? x.run.map((f, i) => [i ? ', ' : '', f.file && typeof now()[f.file] === 'string' ? btn(file(f.file), () => openFile(f.file, 1), 'link') : h('code', null, f.ref)]) : h('code', null, x.cmd.length > 120 ? x.cmd.slice(0, 117) + '...' : x.cmd)), x.only && h('p', null, 'only if ', h('code', null, x.only)),
      x.blocks !== null && h('p.can', null, x.blocks ? `Can stop it. If the hook itself fails, ${x.closed ? 'the action is stopped' : 'the action goes on'}.` : 'Cannot stop anything.'), h('p.by', null, x.who ? x.who + ', ' : '', x.skill ? `only while ${short(x.skill)} runs, ` : '', spot(x.path, x.line)));
    kids.push(sec('c-hooks', 'Hooks, in the order of a session', others.length ? `Whether a hook can stop an action comes from Claude Code's docs. I did not check it for ${others.join(', ')}.` : 'Those with a heavy edge can stop the action. That comes from Claude Code\'s docs.', h('div.scroll', null, h('ol.moments', { style: `--n:${by.filter(x => x[1].length || x[0] !== CT.STAGES[5][1]).length}` }, by.filter(x => x[1].length || x[0] !== CT.STAGES[5][1]).map(([t, xs]) => h('li', { class: xs.length ? 'yes' : '' }, h('h3', null, t), xs.length ? h('ul', null, xs.slice(0, 30).map(card)) : h('p.none', null, 'Nothing')))))));
  }
  if (L.grants.length) kids.push(sec('c-grants', 'Tools a skill may use', 'In Claude Code, allowed-tools means it does not ask you while the skill runs. Other agents may ignore the field.', table(['Skill', 'Field', 'Tools', 'Where'], L.grants, x => h('tr', null, h('td', null, short(x.skill)), h('td', null, h('code', null, x.kind)), h('td.nm', null, h('code', null, x.tools.join(', '))), h('td', null, spot(x.path, x.line))), 20)));
  if (L.servers.length) kids.push(sec('c-servers', 'Tool servers (MCP)', 'Each one gives the agent new tools, and gets what the agent sends to them.', table(['Name', 'Starts or connects to', 'Runs', 'Where'], L.servers, x => h('tr', null, h('td', null, x.name), h('td.nm', null, h('code', null, x.reach)), h('td', null, x.remote ? 'Outside your computer' : 'On your computer'), h('td', null, spot(x.path, x.line))), 20)));
  if (L.programs.length) kids.push(sec('c-programs', 'Background programs', '', table(['Name', 'Kind', 'Command', 'Where'], L.programs, x => h('tr', null, h('td', null, x.name), h('td', null, x.kind), h('td.nm', null, h('code', null, x.cmd)), h('td', null, spot(x.path, x.line))))));
  if (L.addons.length) {
    const g = new Map(); for (const x of L.addons) { const k = x.cmd + '|' + x.optional; if (!g.has(k)) g.set(k, { ...x, evs: [] }); g.get(k).evs.push(x); }
    const when = xs => ['before', 'after'].map(w => [w, xs.filter(x => x.ev.startsWith(w + '_')).map(x => x.ev.slice(w.length + 1))]).filter(x => x[1].length).map(([w, l]) => `${w} ${l.join(', ')}`).join('; ') || xs.map(x => x.ev).join(', ');
    kids.push(sec('c-addons', 'Add-on hooks', 'No software runs these. The skill tells the agent to read a list and act on it, so a model can miss one.', table(['Runs', 'When', 'How', 'Where'], [...g.values()], x => h('tr', null, h('td.nm', null, skillBy(x.cmd) ? btn(x.cmd, () => go('read', x.cmd), 'link') : x.cmd), h('td.nm', null, when(x.evs)), h('td', null, x.optional ? 'Offered to the user' : 'Always'), h('td', null, spot(x.path, x.line))))));
  }
  const opts = p => { const f = m.scripts[p] && m.scripts[p].flags; return f ? [...(f.keys ? f.keys() : f)] : []; };
  if (started.length) kids.push(sec('c-scripts', 'Scripts', '', table(['Script', 'Started by', 'Options it takes'], started, x => h('tr', null, h('td.nm', null, btn(x.path, () => openFile(x.path, 1), 'link')), h('td', null, [...x.by.map(short), ...x.hook.map(e => `the ${e} hook`)].join(', ')), h('td.nm', null, h('code', null, opts(x.path).join(' ') || 'none'))), 20),
    idle.length > 0 && h('details', null, h('summary', null, `Scripts that nothing here starts by name: ${idle.length}`), h('ul', null, idle.slice(0, 200).map(x => h('li', null, x.path))))));
  if (L.plugins.length) kids.push(sec('c-plugins', 'Plugin files', 'They tell an agent what the package holds.', table(['Plugin', 'Version', 'For', 'Names these parts', 'Where'], L.plugins, x => h('tr', null, h('td', null, x.name), h('td', null, x.version || 'none'), h('td', null, x.who || 'not clear'), h('td.nm', null, x.parts.length ? x.parts.map(q => `${q.k}: ${q.v}`).join(', ') : 'the usual folders'), h('td', null, spot(x.path, 1))), 12)));
  main.replaceChildren(h('div.view', null, h('div.top', null, h('div', null, h('h1', null, 'What controls the agent'), h('p', null, soft ? 'From what software enforces, at the top, down to what is only asked for in words.' : `${S.meta.name} has no permissions, hooks or tool servers of its own. Its control is in scripts, add-on hooks and words.`)), !(S.meta.demo) && btn('See an example with every layer', demo)),
    h('div.block', null, h('div.scroll', null, h('table.grid.layers', null, h('thead', null, h('tr', null, ['Layer', 'In this set', 'Who makes it happen', 'Can the agent skip it?'].map(x => h('th', { scope: 'col' }, x)))), h('tbody', null, layers.map(([t, c, id, how, skip]) => h('tr', { class: c ? '' : 'off' }, h('th', { scope: 'row' }, c && id ? btn(t, jumpTo(id), 'link') : t), h('td', null, c || 'None'), h('td', null, how), h('td', null, skip))))))), kids));
}
async function demo() { try { const d = await (await fetch('data/layers.json')).json(); setBase(d.files, { name: d.name, demo: d.diff }, true); keep(); show('control'); } catch { /* the page stays as it is */ } }

// ---------- use it in a workflow ----------
function readingsFile() { // every line that has a reading of yours, in the form the folder file uses
  const own = FR.readings(now()).lines, out = [], seen = new Set();
  for (const s of M().skills) for (const u of LN.units(s)) { const k = LN.key(u.text), x = S.mine[k] || own[k]; if (thin(u) || seen.has(k) || !x) continue; seen.add(k); out.push(x[1] ? { text: u.text, means: x[0], without: x[1] } : { text: u.text, means: x[0] }); }
  return out;
}
const MODELS = [
  ['An agent you already use', 'model use copilot', 'Where that agent already sends text. Also claude, gemini-cli and opencode'],
  ['A model on your computer', 'model use ollama --name qwen3', 'Nowhere. Also lmstudio'],
  ['Your company\'s cloud', 'model use azure --url ... --name ...', 'Your own Azure or Bedrock account, or a gateway with custom'],
  ['A key from a provider', 'model use openai --name ...', 'That provider. Also gemini and anthropic'],
  ['Only a chat window', 'Copy the question, paste the answer', 'Wherever you paste it. Under Test a change'],
];
function viewFlow() {
  const F = S.flow, mine = readingsFile(), lines = M().skills.flatMap(s => LN.units(s).filter(u => !thin(u))), has = lines.filter(u => readingOf(u)).length, loose = new Map(); for (const s of M().skills) for (const b of FR.blanks(M(), s)) if (b.by === 'none' && !WORDS.some(w => !w[3].sign && reOf(w).test(b.token))) loose.set(b.token, (loose.get(b.token) || 0) + b.lines.length);
  const top = [...loose].sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
  const save = async (e, filename, data) => { const b = e.target, was = b.textContent; try { await downloads.save({ filename, data }); b.textContent = 'Saved'; } catch (x) { b.textContent = x && x.code === 'declined' ? was : 'Could not save it here'; } setTimeout(() => { b.textContent = was; }, 2400); };
  const box = (text, name) => { const long = text.split('\n').length > 14, p = h('pre.shell', { tabindex: 0, 'aria-label': name }, text); return h('div.codebox', null, long ? h('details', null, h('summary', null, name), p) : p, btn('Copy', e => copy(text, e.target))); };
  const step = (num, title, say, ...kids) => h('section.part.step.flow', null, h('div.say', null, h('h3', { 'data-n': num }, title), say.map(t => h('p', null, t))), h('div', null, kids));
  const example = JSON.stringify({ fills: Object.fromEntries((top.length ? top : ['{project-root}']).slice(0, 4).map(t => [t, 'what it stands for'])), ignore: ['a path, or words from a finding you accept'] }, null, 2);
  main.replaceChildren(h('div.view', null, h('div.top', null, h('div', null, h('h1', null, 'Use it where you work'), h('p', null, 'The same checks run without this page, on any folder of skills, with any agent. They need Node 18 or newer and nothing else.')), downloads && !LOCAL && btn('Save all files (zip)', async e => { const t = e.target; try { const z = await (await fetch('data/skill-wiring.zip')).arrayBuffer(); await save({ target: t }, 'skill-wiring.zip', z); } catch { t.textContent = 'Could not load the zip'; } }, 'btn.main')),
    h('div.parts', null,
      step(1, 'Check a folder', ['One file, skill-wiring.cjs, does it all. It reads files and prints what it finds. It never runs or changes your skills. It uses the network only when you give it a pull request, through your own git.', 'It ends with an error only when something is proven broken.'], box(F.commands, 'Commands')),
      step(2, 'Check each pull request', ['It compares the branch with main, writes what was added, removed and changed into the run, and stops the merge only on a proven break.', 'It can only read the code, and it takes the checker from the main branch, not from the pull request. A pull request can still edit the workflow file, so have changes to .github and tools reviewed.'], box(F.action, 'Show the GitHub Actions file')),
      step(3, 'Keep test cases next to your skills', ['Save the tests from QA as skill-wiring.tests.json in your skills folder. The command and the pull request check run them and give a pass or a fail.', 'In a pull request the list comes from the main branch, so a change cannot drop the test it fails.'], box(QA.save(S.tests.length ? S.tests : QA.starter(M(), M().skills.slice(0, 1).map(x => x.id))), S.tests.length ? 'Your tests' : 'An example')),
      step(4, 'Let your agent do it', ['A skill in the open format. Any agent that reads SKILL.md can use it: it checks before and after an edit, repairs what broke, and writes readings for lines that have none.', 'Put the folder in .agents/skills. Claude Code reads .claude/skills.'], box(F.skill, 'Show the SKILL.md')),
      step(5, 'Give it a model, any model', ['Every check works without one. A model only adds an opinion, and that opinion never changes a result.', 'The command opens this same page on your own computer, with your folder and your model. The key stays in the command. The page never gets it.', 'The model gets text and gives text back. It has no tools, so a skill that tries to trick it can at most give you a bad opinion.', 'In a live run an agent gets practice tools. They work on a copy in memory, so nothing it does is real.'],
        h('div.scroll', null, h('table.grid.ways2', null, h('thead', null, h('tr', null, ['What you have', 'Set it with', 'Where the text goes'].map(x => h('th', { scope: 'col' }, x)))), h('tbody', null, MODELS.map(([a, b, c]) => h('tr', null, h('th', { scope: 'row' }, a), h('td.nm', null, h('code', null, b)), h('td', null, c)))))), box(F.model, 'Commands for the model')),
      step(6, 'Teach it your framework', [loose.size ? `${n(loose.size, 'blank')} in this set ${loose.size === 1 ? 'has' : 'have'} no explanation in the files: ${top.slice(0, 6).join(', ')}${loose.size > 6 ? ' and more' : ''}.` : 'Every blank in this set is explained in its files.', 'Put a file called skill-wiring.json next to your skills. The page and the check both read it.'], box(example, 'skill-wiring.json')),
      step(7, 'Keep the plain readings', [`${has} of ${lines.length} lines in this set have a written reading. The others are worked out from their shape.`, 'Readings live in skill-wiring.readings.json next to your skills. Any model or person can write them. A line that is edited loses its reading, so none goes stale without notice.'], box('[\n  {\n    "text": "the line, word for word",\n    "means": "what it makes the agent do",\n    "without": "what goes wrong if it is gone"\n  }\n]', 'skill-wiring.readings.json'), mine.length > 0 && downloads && h('div.row', null, btn(`Save the ${n(mine.length, 'reading')} from this page`, e => save(e, 'skill-wiring.readings.json', JSON.stringify(mine, null, 2))))))));
}

// ---------- asking the model ----------
const WHY = { not_granted: () => 'You did not allow this page to ask Claude.', rate_limited: () => 'Too many questions for now. Try again in a while.', refused: () => `${Mo()} would not answer this one.`, session_expired: () => 'Sign in to Claude again, then retry.', invalid_json: () => 'The answer came back in the wrong form. Try again.', sampling_disabled: () => 'Claude is turned off for this account.', gone: () => 'The command that opened this page has stopped. Start it again.' };
const oops = e => e && e.say || (WHY[e && e.code] || (() => `${Mo()} could not answer. Try again.`))();
async function explain(s, p, key, paint) {
  S.ai[key] = { text: 'Thinking...' }; paint();
  try { const r = await ai.text(PR.explain({ id: s.id, desc: s.desc, body: s.doc.lines.slice(p.start - 1, p.end).join('\n') }), { onText: ({ text }) => { if (S.ai[key]) { S.ai[key].text = text; paint(); } } }); S.ai[key] = { text: PR.clean(r.text), done: true }; } catch (e) { S.ai[key] = { text: oops(e) }; }
  paint();
}
const judgePrompt = situation => PR.judge({ before: S.base, after: now(), changed: R.changed, findings: [...R.breaks, ...R.risks], situation });
function judgeBox() {
  const j = S.ai.judge, sit = h('input', { id: 'situation', value: S.ai.sit || '', oninput: e => { S.ai.sit = e.target.value; } }), slot = h('div', { 'aria-live': 'polite' }), note = h('p.by', { role: 'status' }), ask = () => PR.redact(judgePrompt(sit.value.trim())).text;
  const paint = () => slot.replaceChildren(...opinion(S.ai.judge)), keepIt = (mine, d, who) => { mine.judge = { data: PR.tidy(d, S.base, now(), R.changed), who, hid: S.hid, cut: S.cut }; };
  const run = async e => {
    const b = e.target; b.disabled = true; const mine = S.ai; mine.judge = { wait: true }; S.cut = false; paint();
    try { const d = await ai.json(judgePrompt(sit.value.trim()), { modelTier: 'complex', cache: false }); if (S.ai === mine) keepIt(mine, d, WHO.label); } catch (x) { mine.judge = { err: oops(x) }; }
    b.disabled = false; if (S.ai === mine) paint();
  };
  const back = h('textarea', { id: 'answer', rows: 3, spellcheck: 'false', 'aria-label': 'The answer of the other AI' }), use = () => { note.textContent = ''; S.hid = 0; S.cut = false; try { keepIt(S.ai, PR.parse(back.value), 'the AI you asked'); paint(); } catch { note.textContent = back.value.trim() ? 'That is not the form that was asked for. Paste the whole answer, from { to }.' : 'Paste its answer first.'; } };
  const shown = h('pre.shell', { tabindex: 0, 'aria-label': 'The exact text' }), sent = h('details', { ontoggle: e => { if (e.target.open) shown.textContent = ask(); } }, h('summary', null, 'See exactly what is sent'), h('p.by', null, 'Values that look like keys, tokens or passwords are taken out first. That catches slips, not every secret.'), shown);
  const other = h('details', { open: !sample }, h('summary', null, sample ? 'Use another AI instead' : 'Use any AI you like'), h('ol.ways', null, h('li', null, 'Copy the question. ', btn('Copy the question', e => copy(ask(), e.target), 'link')), h('li', null, 'Ask the AI you are allowed to use for this text.'), h('li', null, 'Paste its answer here. ', back, h('div.row', null, btn('Show the answer', use)), note)));
  paint();
  return h('div.block', null, h('div.ask', null, h('h2', null, 'Does it still mean the same?'), h('p', null, `${Mo()} reads both versions and says how an agent would act. It is an opinion from reading, not a test run, and it never changes the result above.`),
    h('label', { for: 'situation' }, 'A situation to try (you can leave this empty)'), sit, sample ? h('div.row', null, btn(j && j.data ? 'Ask again' : `Ask ${MO()}`, run, 'btn.main'), h('span.by', null, WHO.stays ? 'The text stays on this computer.' : `The text goes to ${WHO.where}.`)) : h('p.by', null, LOCAL ? 'No model is set. Set one with the command, or use any AI by hand.' : 'There is no model behind this view. Run the page on your own computer with your own model (see Workflow), or use any AI by hand.'), sent, other, slot));
}
function opinion(j) {
  if (!j) return []; if (j.wait) return [h('p', null, `${Mo()} is reading both versions. This can take a minute.`)]; if (j.err) return [h('p', null, j.err)];
  const d = j.data, V = { kept: ['ok', 'Purpose kept'], shifted: ['warn', 'Purpose shifted'], broken: ['bad', 'Purpose broken'] }[d.verdict], C = { same: 'ok', stronger: 'ok', new: 'warn', weaker: 'warn', broken: 'bad' };
  return [h('p', null, h('span.tag.' + V[0], null, V[1]), ` It was made to: ${d.purpose}`), h('p.by', null, `The opinion of ${j.who}. ${j.cut === 'question' ? 'It may have read only part of the files, because its context is too small. ' : j.cut ? 'Its answer was cut off. ' : ''}${j.hid ? `${n(j.hid, 'value')} that looked secret ${j.hid === 1 ? 'was' : 'were'} taken out before sending.` : ''}`), d.steering && h('p.watch', null, 'It says the file text tries to influence whoever reviews it. Read it yourself before you trust this opinion.'),
    ...d.points.map(p => h('div.pt', null, h('p', null, h('span.tag.' + C[p.effect], null, p.effect), p.what), h('p', null, p.why), p.quote && h('span.quote', null, p.real ? `"${p.quote}"` : 'The quote it gave is not in the file, so be careful with this one.'))),
    d.tries.length ? h('div.pt', null, h('h3', null, 'What an agent would do'), ...d.tries.map(t => h('div', { style: 'margin-top:10px' }, h('p', null, h('strong', null, t.situation)), h('p', null, 'Before: ' + t.before), h('p', null, h('span.tag.' + (t.same ? 'ok' : 'warn'), null, t.same ? 'same' : 'different'), 'Now: ' + t.after)))) : ''].filter(Boolean);
}
async function draft(idea, note, b) {
  if (!idea.trim()) { note.textContent = 'Write what the feature should do first.'; return; }
  const p = S.file, text = now()[p]; b.disabled = true; note.textContent = `${Mo()} is drafting. This can take a minute.`;
  try {
    const d = await ai.json(PR.draft({ text, idea }), { cache: false });
    let out = text, done = 0; for (const e of Array.isArray(d.edits) ? d.edits.slice(0, 8) : []) { const f = String(e.find || ''); if (f && out.split(f).length === 2) { out = out.replace(f, () => String(e.replace ?? '')); done++; } }
    if (!done) { note.textContent = `${Mo()} sent an edit that does not fit the file. Try again, or say it in other words.`; return; }
    if (S.file !== p) return; S.example = null; edit(p, out); viewTest(); jumpToChange(); const m = document.querySelector('.ask .by'); if (m) m.textContent = `${String(d.note || 'Drafted.').slice(0, 300)} The checks have already run on it.`;
  } catch (e) { note.textContent = oops(e); } finally { b.disabled = false; }
}

// ---------- loading files ----------
const SKIP = /(^|\/)(\.git|node_modules|__pycache__|\.venv|dist)\//, MAXF = 3000, MAXB = 1.5e6;
async function unzip(buf) { // reads the parts of a zip that hold text
  const v = new DataView(buf), out = {}, u8 = new Uint8Array(buf), dec = new TextDecoder(); let e = buf.byteLength - 22, total = 0;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('That file is not a zip.');
  let p = v.getUint32(e + 16, true); const c = v.getUint16(e + 10, true);
  for (let i = 0; i < c && i < 20000; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true), name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (name.endsWith('/') || SKIP.test(name)) continue; if (!E.TEXT_RE.test(name) || full > MAXB || (total += full) > 6e7) { out[name] = null; continue; }
    const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u8.slice(s, s + size);
    if (how === 0) out[name] = dec.decode(raw); else if (how === 8) { const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), bits = []; let got = 0; while (true) { const { done, value } = await r.read(); if (done) break; if ((got += value.length) > MAXB) { r.cancel(); break; } bits.push(value); } out[name] = await new Blob(bits).text(); }
  }
  return out;
}
async function take(list) { // list: [{path, file}]
  const out = {}; let skipped = 0, count = 0;
  for (const { path, file: f } of list) {
    if (SKIP.test(path)) continue;
    if (/\.(zip|skill)$/i.test(path)) { Object.assign(out, await unzip(await f.arrayBuffer())); continue; }
    if (!E.TEXT_RE.test(path) || f.size > MAXB || count >= MAXF) { skipped++; if (Object.keys(out).length < MAXF * 4) out[path] = null; continue; } count++;
    out[path] = await f.text();
  }
  return { files: out, skipped };
}
async function bring(list, name) {
  const note = $('load-note'); note.textContent = 'Reading...';
  try {
    const { files, skipped } = await take(list), c = Object.values(files).filter(x => x !== null).length; if (!c) { note.textContent = 'No text files in there that I can read.'; return; }
    adopt(files, name, skipped);
  } catch (e) { note.textContent = e.message || 'That could not be read.'; }
}
function adopt(files, name, skipped) {
  const add = $('where-add').checked, all = add ? { ...now(), ...files } : files, m = E.build(all), fresh = m.skills.filter(s => s.path in files).length;
  const bare = !m.skills.length && !add && CT.layers(m).files.length; if (!bare && (!m.skills.length || !fresh)) { $('load-note').textContent = `I read ${n(Object.keys(files).length, 'file')} and found no skill. A skill is a SKILL.md, or a .md file in a commands folder.`; return; }
  setBase(all, { name: add ? `${S.meta.name} with ${name}` : name }, true); if (add) { const g = m.skills.find(s => s.path in files); S.off = new Set(groups().filter(x => x !== 'core' && !m.skills.some(s => s.group === x && s.path in files))); S.sel = { kind: 'skill', key: g.id }; S.skill = g.id; S.file = g.path; }
  const bad = R.old.length;
  $('load').close(); keep(); location.hash = bare ? 'control' : 'map'; show(bare ? 'control' : 'map'); if (bare) return;
  const top = document.querySelector('.top p'); if (top) top.append(` ${bad ? `${n(bad, 'pointer does', 'pointers do')} not resolve.` : 'Every pointer resolves.'}${skipped ? ` ${n(skipped, 'file')} ${skipped === 1 ? 'is' : 'are'} not text or too big, so I only know that ${skipped === 1 ? 'it is' : 'they are'} there.` : ''} `, bad ? h('a', { href: '#test' }, 'See them under Test a change') : '');
}
const walk = async (e, pre, out) => { if (out.length > MAXF * 2) return; if (e.isFile) out.push({ path: pre + e.name, file: await new Promise((ok, no) => e.file(ok, no)) }); else if (!SKIP.test(pre + e.name + '/')) { const r = e.createReader(); while (true) { const b = await new Promise((ok, no) => r.readEntries(ok, no)); if (!b.length) break; for (const x of b) await walk(x, pre + e.name + '/', out); } } };
const nameOf = list => { const p = list[0].path; return p.includes('/') ? p.split('/')[0] : p.replace(/\.(zip|skill|md)$/i, ''); };
{
  const d = $('load'), drop = $('drop');
  $('open-load').onclick = () => { $('load-note').textContent = ''; d.showModal(); };
  $('pick-dir').onchange = e => { const l = [...e.target.files].map(f => ({ path: f.webkitRelativePath || f.name, file: f })); e.target.value = ''; if (l.length) bring(l, nameOf(l)); };
  $('pick-files').onchange = e => { const l = [...e.target.files].map(f => ({ path: f.name, file: f })); e.target.value = ''; if (l.length) bring(l, nameOf(l)); };
  $('paste-go').onclick = () => { const t = $('paste').value; if (!t.trim()) { $('load-note').textContent = 'Paste the text of a SKILL.md first.'; return; } const m = t.match(/^name:\s*["']?([\w-]+)/m), nm = m ? m[1] : 'pasted-skill'; adopt({ [`${nm}/SKILL.md`]: t }, nm, 0); };
  $('back-kit').onclick = () => openExample('spec-kit', 'map', null, null); $('open-pstack').onclick = e => openExample('pstack', 'map', 'arena', e.target);
  for (const [ev, on] of [['dragover', 1], ['dragleave', 0], ['drop', 0]]) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.toggle('over', !!on); });
  drop.addEventListener('drop', async e => { const items = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean), out = []; if (items.length) for (const it of items) await walk(it, '', out); else for (const f of e.dataTransfer.files) out.push({ path: f.name, file: f }); if (out.length) bring(out, nameOf(out)); });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());
}

// ---------- health: every part as one nut on a board ----------
const HST = { broken: ['Broken', 'Proven against the files. It stops working there.'], look: ['Needs attention', 'Worked out from the text. It may be fine.'], holds: ['Holds', 'Everything that could be checked here is right.'], open: ['Not checked', 'Nothing here could tell. It is not a pass.'] };
function nut(state, size = 24) { // a hex nut: whole, cracked, loose, or only an outline. The shape tells the state without the color
  const e = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'nut ' + state, 'aria-hidden': 'true' }), add = (t, a) => e.append(svg(t, a));
  add('path', { class: 'hex', d: 'M6.5 2.5h11L23 12l-5.5 9.5h-11L1 12z' });
  if (state === 'broken') add('path', { class: 'mark', d: 'M13.5 1.5l-4 7 5 3.5-4.5 4 2 6.5' }); else if (state === 'look') { add('path', { class: 'mark', d: 'M12 6.5v7' }); add('circle', { class: 'dot', cx: 12, cy: 17, r: 1.5 }); } else add('circle', { class: 'hole', cx: 12, cy: 12, r: 4 });
  return e;
}
function viewHealth() {
  const m = M(), d = H.run(m), s = d.sum; if (!s.parts) return empty();
  const all = new Map(d.parts.map(p => [p.id, p])), todo = H.todo(d), F = S.hf || 'all', side = h('aside.side', { 'aria-label': 'The chosen part', 'aria-live': 'polite', id: 'part' });
  if (!all.has(S.part)) S.part = todo.length ? todo[0].part.id : (d.parts.find(p => p.skill === S.skill) || d.parts[0]).id;
  const showPart = id => { S.part = id; main.querySelectorAll('.nutb').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === id))); paintPart(side, all.get(id)); };
  const chip = (k, text, c) => h('button.chip', { type: 'button', 'aria-pressed': String(F === k), onclick: () => { S.hf = k; viewHealth(); const b = main.querySelector('.hkey [aria-pressed=true]'); if (b) b.focus(); } }, k !== 'all' && nut(k, 18), `${text} ${c}`);
  const CAP = 240, group = g => { const ps = g.parts.filter(p => F === 'all' || p.state === F); if (!ps.length) return null; const c = k => g.parts.filter(p => p.state === k).length, box = h('div.nuts'), one = p => h('button.nutb', { type: 'button', 'data-id': p.id, 'aria-pressed': String(p.id === S.part), 'aria-label': `${p.name}, ${HST[p.state][0].toLowerCase()}`, title: `${p.name}: ${HST[p.state][0].toLowerCase()}`, onclick: () => showPart(p.id) }, nut(p.state, 26));
    box.append(...ps.slice(0, CAP).map(one)); if (ps.length > CAP) box.append(btn(`Show all ${ps.length}`, e => { e.target.replaceWith(...ps.slice(CAP).map(one)); }, 'link'));
    return h('div.hrow', null, h('div', null, h('h3', null, g.name), h('p.by', null, [c('broken') && `${c('broken')} broken`, c('look') && `${c('look')} to look at`, c('holds') && `${c('holds')} hold`, c('open') && `${c('open')} not checked`].filter(Boolean).join(', '))), box); };
  const kinds = Object.keys(H.NEED).map(k => [k, d.needs.filter(x => x.kind === k)]).filter(x => x[1].length), progs = d.needs.filter(x => x.kind === 'program').map(x => x.name), have = S.have || {};
  const look = progs.length > 0 && (LOCAL ? btn('Look for these on this computer', async e => { try { S.have = await (await fetch('api/have', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ names: progs }) })).json(); viewHealth(); } catch { e.target.textContent = 'That did not work'; } }) : btn('Copy a command that looks for them', e => copy(S.shell === 'ps' ? `'${progs.join("','")}' | % { '{0,-14}{1}' -f $_, $(if (Get-Command $_ -ErrorAction SilentlyContinue) { 'found' } else { 'MISSING' }) }` : `for p in ${progs.join(' ')}; do command -v "$p" >/dev/null && echo "$p found" || echo "$p MISSING"; done`, e.target), 'link'));
  main.replaceChildren(h('div.view', null,
    h('div.top', null, h('div', null, h('h1', { class: s.broken ? 'isbad' : s.look ? '' : 'isok' }, H.say(d)), h('p', null, `${S.meta.name}: ${n(s.parts, 'part')}, ${n(s.proven, 'check')} hold. ${s.needs ? `${n(s.needs, 'thing')} outside these files could not be checked.` : ''}`)), h('div.row', null, btn('Save the report', e => savePlain(e, 'skill-health.md', QA.markdown(m, QA.run(m, S.tests, S.marks), S.meta.name))))),
    h('div.hkey.row', { role: 'group', 'aria-label': 'Show only' }, chip('all', 'All parts', s.parts), ['broken', 'look', 'holds', 'open'].map(k => chip(k, HST[k][0], s[k]))),
    h('div.board.health', null, h('div.hboard', null, d.groups.map(group), d.other > 0 && h('p.by.pad', null, `${n(d.other, 'other file')} in the folder ${d.other === 1 ? 'is' : 'are'} not a part of a skill or plugin, such as tests, pictures and the program's own code.`)), side),
    todo.length > 0 && h('section.block.sect', null, h('h2', null, s.broken ? 'What is broken, and what to look at' : 'What to look at'), todo.slice(0, 30).map(c => h('div.find', { class: c.level === 'proven' ? '' : 'r' }, h('h3', null, h('b', null, c.level === 'proven' ? 'Broken' : 'Attention'), h('span', null, c.title)), h('p', null, c.why), c.fix && h('p', null, 'Did you mean ', h('code', null, c.fix), '?'), h('p', null, spot(c.path, c.line), h('span.by', null, ` in ${c.part.skill || c.part.of || c.path}`)))), todo.length > 30 && h('p.by', null, `and ${todo.length - 30} more. The report has them all.`)),
    kinds.length > 0 && h('section.block.sect', null, h('h2', null, 'What nobody checked'), h('p', null, 'The set needs these, and they live outside its files. Look at them where the skill will run.'),
      table(['What', 'Names', 'First named in'], kinds.flatMap(([k, xs]) => xs.map((x, i) => [k, x, i])), ([k, x, i]) => h('tr', null, h('td', null, i ? '' : h('strong', null, H.NEED[k][0]), i ? '' : h('p.by', null, H.NEED[k][1])), h('td', null, h('code', null, x.name), Object.hasOwn(have, x.name) && h('span.tag', { class: have[x.name] ? 'ok' : 'bad' }, have[x.name] ? 'found' : 'missing'), x.maker && h('p.by', null, `${(m.skills.find(q => q.path === x.maker) || { id: file(x.maker) }).id} writes it. Run that first.`)), h('td', null, spot(x.where[0].path, x.where[0].line), x.where.length > 1 && h('span.by', null, ` and ${x.where.length - 1} more`))), 24), look && h('div.row', { style: 'margin-top:10px' }, look))));
  paintPart(side, all.get(S.part));
}
function paintPart(box, p) {
  const bad = p.checks.filter(c => !c.ok), ok = p.checks.filter(c => c.ok), ids = new Set(M().skills.map(s => s.id)), open = []; for (const o of p.open) if (!open.some(x => x.what === o.what)) open.push(o);
  const li = c => h('li', null, c.what), many = (xs, k, f) => xs.length > k ? [h('ul', null, xs.slice(0, k).map(f)), h('details', null, h('summary', null, `${xs.length - k} more`), h('ul', null, xs.slice(k).map(f)))] : h('ul', null, xs.map(f));
  box.replaceChildren(h('div', null, h('div.state', null, nut(p.state, 34), h('div', null, h('h2', null, p.name), h('p.by', null, `${HST[p.state][0]}. ${HST[p.state][1]}`)))),
    h('div.facts', null,
      bad.length > 0 && h('div', null, h('h3', null, bad.some(c => c.level === 'proven') ? 'What is broken' : 'What to look at'), h('ul', null, bad.map(c => h('li', null, h('strong', null, c.title), h('p.by', null, c.why), c.fix && h('p.by', null, 'Did you mean ', h('code', null, c.fix), '?'), spot(c.path, c.line))))),
      ok.length > 0 && h('div', null, h('h3', null, `Checked and right (${ok.length})`), many(ok, 6, li)),
      open.length > 0 && h('div', null, h('h3', null, 'Not checked'), many(open, 5, o => h('li', null, o.what, h('p.by', null, o.why)))),
      p.usedBy.length > 0 ? h('div', null, h('h3', null, 'Used by'), h('p', null, p.usedBy.slice(0, 12).map((x, i) => [i ? ', ' : '', ids.has(x) ? btn(x, () => go('read', x), 'link') : file(x)]), p.usedBy.length > 12 && ` and ${p.usedBy.length - 12} more`)) : p.note && h('p.by', null, p.note)),
    h('div.row', null, p.skill && btn('Read it', () => go('read', p.skill)), p.skill && btn('Its words', () => go('words', p.skill)), p.path in now() && typeof now()[p.path] === 'string' && btn('Open the file', () => openFile(p.path, p.line), 'link')));
}
async function savePlain(e, filename, data) { const b = e.target, was = b.textContent; if (!downloads) return copy(data, b); try { await downloads.save({ filename: /\.(md|txt|json|csv)$/.test(filename) ? filename : filename + '.txt', data }); b.textContent = 'Saved'; } catch (x) { b.textContent = x && x.code === 'declined' ? was : 'Could not save it here'; } setTimeout(() => { b.textContent = was; }, 2400); }

// ---------- words: what the author's own phrases mean ----------
function gist(x, p) { // the short meaning, and where it comes from
  if (x && x.written) return [x.written.means, 'skill']; if (p.known.length) return [p.known.find(e => p.kind !== 'order' || !/^(?:Derive|Phase)$/.test(e.label) || p.known.length === 1).means, 'list'];
  return [p.verb && PH.VERBS[p.verb] ? `${p.neg ? 'Do not do this: ' : ''}${PH.VERBS[p.verb].replace(/^./, c => c.toUpperCase())}.` : '', 'verb'];
}
const FROM = { skill: 'Written for this skill.', list: 'From the word list of this app. The author may mean it a little differently.', verb: 'Worked out from the verb.' };
function viewWords() {
  const m = M(), s = skillBy(S.skill) || m.skills[0]; if (!s) return empty(); S.skill = s.id; const whole = S.wmode === 'all', list = m.skills, i = list.findIndex(x => x.id === s.id), side = h('aside.side', { 'aria-label': 'The chosen words', 'aria-live': 'polite' });
  const mode = (k, t) => h('button.chip', { type: 'button', 'aria-pressed': String(whole === (k === 'all')), onclick: () => { S.wmode = k; S.phrase = null; viewWords(); } }, t);
  const sel = h('select', { id: 'words-skill', 'aria-label': 'Skill', onchange: e => { S.phrase = null; go('words', e.target.value); } }, groups().map(g => h('optgroup', { label: g }, list.filter(x => x.group === g).map(x => h('option', { value: x.id }, x.id))))); sel.value = s.id;
  const find = h('input', { id: 'word-find', type: 'search', placeholder: 'Find a word', 'aria-label': 'Find a word', value: S.wfind || '', oninput: e => { S.wfind = e.target.value; fill(); } }), body = h('div.wlist');
  const mark = k => { S.phrase = k; body.querySelectorAll('.wp').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === k))); };
  const fill = () => {
    const q = (S.wfind || '').trim().toLowerCase(), hit = (...t) => !q || t.some(x => x && x.toLowerCase().includes(q)); body.replaceChildren();
    if (whole) { const G = PH.glossary(m).map(g => ({ ...g, items: g.items.filter(x => hit(x.e.label, x.e.means, ...x.where.flatMap(w => w.lines.map(l => l.as)))) })).filter(g => g.items.length); if (!S.phrase && G.length) S.phrase = G[0].items[0].e.label;
      for (const g of G) body.append(h('section', null, h('h3', null, g.group), g.items.map(x => h('button.wp', { type: 'button', 'data-k': x.e.label, 'aria-pressed': String(S.phrase === x.e.label), onclick: () => { mark(x.e.label); paintEntry(side, x); } }, h('strong', null, x.e.label), h('span', null, x.e.means), h('i', null, n(new Set(x.where.map(w => w.id)).size, 'skill'))))));
      const on = G.flatMap(g => g.items).find(x => x.e.label === S.phrase) || (G[0] && G[0].items[0]); if (on) { mark(on.e.label); paintEntry(side, on); } else side.replaceChildren(h('p', null, 'No word like that here.')); return; }
    const ps = PH.inSkill(m, s).map((p, k) => ({ p, k: p.line + '|' + p.text, g: gist(PH.explain(m, s, p), p) })).filter(x => hit(x.p.text, x.g[0], ...x.p.known.map(e => e.label))), secs = []; for (const x of ps) { const t = x.p.under || 'Start', had = secs.find(y => y[0] === t); if (had) had[1].push(x); else secs.push([t, [x]]); }
    for (const [t, xs] of secs) body.append(h('section', null, h('h3', null, t), xs.map(x => h('button.wp', { type: 'button', 'data-k': x.k, 'aria-pressed': 'false', onclick: () => { mark(x.k); paintPhrase(side, s, x.p); } }, h('strong', { class: x.p.kind === 'word' ? 'soft' : '' }, x.p.text), h('span', null, x.g[0]), h('i', null, `line ${x.p.line}`)))));
    const on = ps.find(x => x.k === S.phrase) || ps.find(x => x.p.noun === 'rubric') || ps.find(x => x.p.kind === 'order') || ps[0]; if (on) { mark(on.k); paintPhrase(side, s, on.p); } else side.replaceChildren(h('p', null, q ? 'No word like that in this skill.' : 'This skill uses plain words only.'));
  };
  const other = kit && S.meta.name !== 'pstack' && !S.custom && btn('Open Lauren\u0027s pstack', e => openExample('pstack', 'words', 'arena', e.target), 'link');
  main.replaceChildren(h('div.view', null, h('div.top', null, h('div', null, h('h1', null, whole ? `Words that steer ${S.meta.name}` : `What the words in ${s.id} mean`), h('p', null, 'No program reads these. They work because the agent knows what they mean, so changing a word changes the work. ', other)),
    !whole && h('div.pick', null, sel, btn('Previous', () => { S.phrase = null; go('words', list[(i + list.length - 1) % list.length].id); }), btn('Next', () => { S.phrase = null; go('words', list[(i + 1) % list.length].id); }))),
    h('div.hkey.row', null, h('div.row', { role: 'group', 'aria-label': 'Which words' }, mode('one', 'In this skill'), mode('all', `In all ${list.length} skills`)), find), h('div.board.wordy', null, body, side))); fill();
}
function paintPhrase(box, s, p) {
  const m = M(), x = PH.explain(m, s, p), [means, from] = gist(x, p), w = x.written, e = p.known.find(k => means === k.means) || p.known[0], does = w ? w.does : e ? e.does : '', lost = w ? w.lost : e ? e.lost : '', rest = [...p.known.filter(k => k !== e || w), ...p.also].filter((k, i, a) => a.indexOf(k) === i).slice(0, 8), later = x.after.length, line = s.doc.lines.slice(p.unit.start - 1, p.unit.end).join('\n'), slot = h('div', { 'aria-live': 'polite' });
  const go1 = l => openFile(s.path, l), key = `phrase|${s.path}|${p.line}|${p.text}`, paintAI = () => { const a = S.ai[key]; slot.replaceChildren(...(a ? [h('p', null, a.text), a.done ? h('p.by', null, `${Mo()} read this just now. It can be wrong.`) : ''] : [])); }; paintAI();
  box.replaceChildren(h('div', null, h('h2', null, p.text), h('p.by', null, `${s.id}, `, btn(`line ${p.line}`, () => { S.lines.add(partKey(s, E.parts(s).find(q => p.line >= q.start && p.line <= q.end))); S.open = s.id + '|' + p.line; go('read', s.id); const el = $('l-' + p.line); if (el) el.scrollIntoView({ block: 'center' }); }, 'link'))),
    h('div.facts', null,
      h('div', null, h('h3', null, 'What it means'), h('p', null, means || 'Plain language. The agent takes it as it reads.'), h('p.by', null, FROM[from])),
      does && h('div', null, h('h3', null, 'What the agent is told to do'), h('p', null, does)),
      x.own && h('div', null, h('h3', null, 'What the author says it is'), h('p', null, `"${x.own.quote}"`), x.own.line !== p.line || x.own.path !== s.path ? spot(x.own.path, x.own.line) : ''),
      x.noun && x.stages.length > 1 && h('div', null, h('h3', null, `Where "${x.noun}" comes back`), h('ol.chain', null, x.stages.map(g => h('li', { class: g.here ? 'here' : '' }, h('strong', null, g.name), h('span', null, g.here ? 'Here. ' : '', g.lines.slice(0, 5).map((l, i) => [i ? ', ' : '', btn(`line ${l}`, () => go1(l), 'link')])))))),
      (x.ties.length > 0 || x.skills.length > 0) && h('div', null, h('h3', null, 'What this line is tied to'), h('ul', null, x.ties.slice(0, 5).map(t => h('li', null, h('code', null, t.name), h('p.by', null, 'The same name stands in ', t.where.slice(0, 4).map((q, i) => [i ? ', ' : '', btn(`${q.guide ? file(q.path) : q.id} line ${q.line}`, () => openFile(q.path, q.line), 'link')]), t.where.length > 4 ? ` and ${t.where.length - 4} more` : '', '.'))), x.skills.slice(0, 5).map(k => h('li', null, btn(k.skill.id, () => go('words', k.skill.id), 'link'), h('p.by', null, k.skill.desc.slice(0, 190), k.skill.desc.length > 190 ? '...' : ''))))),
      (lost || later > 0) && h('div', null, h('h3', null, 'If you drop it or reword it'), lost && h('p', null, lost), later > 0 && x.first && p.kind === 'order' && h('p.watch', null, `${n(later, 'later line')} still ${later === 1 ? 'speaks' : 'speak'} of the ${x.noun}. Rename it in all of them, or they point at nothing.`)),
      rest.length > 0 && h('div', null, h('h3', null, 'Other words in this line'), h('div.row', null, rest.map(k => h('button.chip', { type: 'button', title: k.means, onclick: () => { S.wmode = 'all'; S.wfind = ''; S.phrase = k.label; viewWords(); } }, k.label)))),
      h('div', null, h('h3', null, 'The line'), h('span.quote', null, line.trim().slice(0, 900)))),
    slot, h('div.row', null, btn('Try it without this line', () => { edit(s.path, cutOut(s, p.unit)); openFile(s.path, p.line); }, 'link'), p.kind === 'order' && x.noun && x.first && later > 0 && btn('Keep it with a test', e => { addTest({ kind: 'made', skill: s.id, word: x.noun }); e.target.textContent = 'Added under QA'; }, 'link'),
      sample && btn(`Ask ${MO()} what it means here`, async e => { const b = e.target; b.disabled = true; S.ai[key] = { text: 'Reading...' }; paintAI(); try { const r = await ai.text(PR.explain({ id: s.id, desc: s.desc, title: p.text, text: line }), { onText: t => { S.ai[key] = { text: t }; paintAI(); } }); S.ai[key] = { text: typeof r === 'string' ? r : r.text || S.ai[key].text, done: true }; } catch (y) { S.ai[key] = { text: oops(y) }; } paintAI(); b.disabled = false; }, 'link')));
}
function paintEntry(box, x) {
  const ids = new Set(x.where.map(w => w.id)); box.replaceChildren(h('div', null, h('h2', null, x.e.label), h('p.by', null, `${n(x.count, 'line')} in ${n(ids.size, 'skill')}`)),
    h('div.facts', null, h('div', null, h('h3', null, 'What it means'), h('p', null, x.e.means)), h('div', null, h('h3', null, 'What the agent is told to do'), h('p', null, x.e.does)), h('div', null, h('h3', null, 'Without it'), h('p', null, x.e.lost)),
      h('div', null, h('h3', null, 'Where it stands'), ...x.where.slice(0, 14).map(w => h('details', null, h('summary', null, w.guide ? `${w.id}, ${file(w.path)}` : w.id, h('span.by', null, w.lines.length)), h('ul', null, w.lines.slice(0, 8).map(l => h('li', null, btn(`line ${l.line}`, () => openFile(w.path, l.line), 'link'), h('span.quote', null, l.quote)))))), x.where.length > 14 && h('p.by', null, `and ${x.where.length - 14} more files`))), h('p.by', null, FROM.list));
}

// ---------- QA: test cases with a plain result ----------
const TST = { pass: ['Pass', 'ok'], fail: ['Fail', 'bad'], wait: ['Not run', 'mute'], unclear: ['Unclear', 'warn'] };
function addTest(t) { const r = QA.norm(t, S.tests.length); if (typeof r === 'string') return r; let id = r.id, k = 2; while (S.tests.some(x => x.id === id)) id = r.id + '-' + k++; r.id = id; S.tests.push(r); S.drill = null; keep(); return null; }
const tabs2 = on => h('div.seg.row', { role: 'group', 'aria-label': 'QA' }, [['qa', 'Test cases'], ['live', 'Live runs'], ['test', 'Test a change']].map(([v, t]) => h('button.chip', { type: 'button', 'aria-pressed': String(on === v), onclick: () => go(v) }, t)));
function viewQA() {
  const m = M(), s = skillBy(S.skill) || m.skills[0]; if (!s) return empty(); S.skill = s.id; const r = QA.run(m, S.tests, S.marks), f = r.results.filter(x => QA.ON_FILES.has(x.t.kind)), b = r.results.filter(x => !QA.ON_FILES.has(x.t.kind)), note = h('p.by', { role: 'status' }), D = dirty();
  const head = h('section.verdict', { class: r.fail ? 'breaks' : f.length ? 'passed' : '', 'aria-live': 'polite' }, h('div', null, h('h1', null, !S.tests.length ? 'No test cases yet' : r.fail ? `Fail: ${n(r.fail, 'test')} of ${f.length}` : f.length ? `Pass: all ${f.length} tests on the files` : 'No tests on the files yet'), h('p', null, !S.tests.length ? 'Let this page write a first set from the skill itself. Then change it to what you care about.' : `${b.length ? `Behavior, judged by a person or a model: ${r.judged.pass} pass, ${r.judged.fail} fail, ${r.judged.unclear} unclear, ${r.wait} not run. That never changes the result.` : 'These tests prove the files, not how an agent behaves.'}${D ? ' Run with your changes in it.' : ''}`)));
  const sel = h('select', { id: 'qa-skill', 'aria-label': 'Skill', onchange: e => { S.skill = e.target.value; S.drill = null; keep(); viewQA(); } }, groups().map(g => h('optgroup', { label: g }, m.skills.filter(x => x.group === g).map(x => h('option', { value: x.id }, x.id))))); sel.value = s.id;
  const write = ids => { const had = new Set(S.tests.map(t => t.id)); let c = 0; for (const t of QA.starter(m, ids)) if (!had.has(t.id) && S.tests.length < 400) { S.tests.push(t); c++; } S.drill = null; keep(); viewQA(); const e = main.querySelector('#qa-note'); if (e) e.textContent = c ? `${n(c, 'test')} added.` : 'They are all there already.'; }; note.id = 'qa-note';
  const pick = h('input', { type: 'file', accept: '.json', class: 'off', id: 'qa-file', onchange: async e => { const x = e.target.files[0]; if (!x) return; const p = QA.parse(await x.text()); if (p.tests.length) { S.tests = p.tests; S.marks = {}; keep(); viewQA(); } const el = main.querySelector('#qa-note'); if (el) el.textContent = [p.tests.length && `${n(p.tests.length, 'test')} loaded.`, ...p.errors.slice(0, 4)].filter(Boolean).join(' '); } });
  const drop = t => btn('Remove', () => { S.tests = S.tests.filter(x => x !== t); delete S.marks[t.id]; S.drill = null; keep(); viewQA(); }, 'link'), tag = x => h('span.tag', { class: TST[x][1] }, TST[x][0]);
  const sort = [...f].sort((x, y) => (x.state === 'fail' ? 0 : 1) - (y.state === 'fail' ? 0 : 1));
  main.replaceChildren(head, h('div.view', null, tabs2('qa'),
    h('div.how', null, h('div.pick', null, sel, btn(`Write tests for ${s.id.length > 26 ? 'this skill' : s.id}`, () => write([s.id]), 'btn' + (f.length ? '' : '.main')), m.skills.length > 1 && m.skills.length < 90 && btn(`For all ${m.skills.length}`, () => write(m.skills.map(x => x.id)))), h('div.row', null, h('label.btn', null, 'Load tests', pick), S.tests.length > 0 && btn('Save tests', e => savePlain(e, QA.FILE, QA.save(S.tests))), S.tests.length > 0 && btn('Report', e => savePlain(e, 'skill-test-report.md', QA.markdown(m, r, S.meta.name))))), note,
    S.tests.length > 0 && h('section.block.sect', null, h('h2', null, 'On the files'), h('p', null, 'Proven by reading the files. A fail here stops a pull request.'), f.length ? table(['Result', 'Test', 'What was seen', ''], sort, x => h('tr', null, h('td', null, tag(x.state)), h('td', null, h('strong', null, x.title), h('p.by', null, QA.KINDS[x.t.kind])), h('td', null, x.say, x.path && h('p', null, spot(x.path, x.line))), h('td', null, drop(x.t))), 20) : h('p.none', null, 'None yet.')),
    S.tests.length > 0 && h('section.block.sect', null, h('h2', null, 'How the agent behaves'), h('p', null, 'Run it live in an agent with practice tools, or send the message yourself and mark what it did. A model can also read the skill and guess. None of these is proof.'), b.length ? h('div.cases', null, b.map(x => caseBox(m, x, drop, tag))) : h('p.none', null, 'None yet.')),
    h('section.block.sect', null, h('h2', null, 'Add a test'), testForm(m, s)),
    h('section.block.sect', null, h('h2', null, 'Break it on purpose'), h('p', null, `This makes small mistakes in a copy of ${s.id}, one at a time, and looks who notices. A mistake that nobody notices is a gap in your tests.`), drillBox(m, s))));
}
function caseBox(m, x, drop, tag) {
  const t = x.t, pts = [...(t.must || []).map(p => ['must', p]), ...(t.never || []).map(p => ['never', p])], cur = x.points || [], of = QA.stamp(m, t), by = { hand: 'You marked this', model: 'A model judged this', live: 'Live runs showed this' }, note = h('p.by', { role: 'status' });
  const set = v => { S.marks[t.id] = { of, on: new Date().toISOString().slice(0, 10), ...v }; keep(); viewQA(); };
  const hand = (list, text, holds) => { const old = cur.length && x.by === 'hand' ? cur : pts.map(([l, p]) => ({ list: l, text: p, holds: null })), points = old.map(p => p.list === list && p.text === text ? { ...p, holds } : p); set({ by: 'hand', points, state: points.some(p => p.holds === 'no') ? 'fail' : points.every(p => p.holds === 'yes') ? 'pass' : 'unclear' }); };
  const ask = async e => { const b = e.target; b.disabled = true; note.textContent = `${Mo()} is reading...`; try { const a = await ai.json(QA.prompt(m, t), { modelTier: 'complex', cache: false }); set(QA.judged(m, t, a)); } catch (y) { note.textContent = oops(y); b.disabled = false; } };
  return h('section.case', null, h('div.row', null, tag(x.state), h('strong', null, QA.title(t)), x.old && h('span.by', null, 'The skill or the test changed since it was judged.'), x.by && h('span.by', null, `${by[x.by]}${x.on ? ` on ${x.on}` : ''}.`)),
    h('div.sayit', null, h('span.by', null, 'Send this'), h('code', null, t.say), btn('Copy', e => copy(t.say, e.target), 'link')),
    t.kind === 'ask' ? h('ul.points', null, pts.map(([l, p]) => { const c = cur.find(q => q.list === l && q.text === p); return h('li', null, h('span', null, h('b', null, l === 'must' ? 'Must: ' : 'Must not: '), p, c && c.why && h('p.by', null, c.why, c.quote && ` "${c.quote}"`)), h('span.row', { role: 'group', 'aria-label': p }, [['yes', l === 'must' ? 'It did' : 'It did not'], ['no', l === 'must' ? 'It did not' : 'It did']].map(([v, w]) => h('button.chip', { type: 'button', 'aria-pressed': String(!!c && c.holds === v), onclick: () => hand(l, p, v) }, w)))); })) : h('div', null, h('p', null, `Expected: ${t.skill}. `, x.say && x.by && h('span.by', null, x.say)), h('div.row', null, [['pass', 'It started'], ['fail', 'Another one, or none']].map(([v, w]) => h('button.chip', { type: 'button', 'aria-pressed': String(x.by === 'hand' && x.state === v), onclick: () => set({ by: 'hand', state: v, say: '' }) }, w)))),
    h('div.row', null, btn('Run it live', () => { S.lt = t.id; go('live'); }, 'link'), sample && btn(`Let ${MO()} read it and guess`, ask, 'link'), drop(t)), note);
}
function testForm(m, s) {
  const kind = h('select', { id: 'new-kind', 'aria-label': 'Kind of test', onchange: () => fields() }, [['ask', 'The agent must do, or must not do'], ['starts', 'This message starts this skill'], ['keep', 'This line has to stay'], ['uses', 'This skill keeps using that one'], ['limit', 'The skill stays short']].map(([v, t]) => h('option', { value: v }, t))), box = h('div.form'), note = h('p.by', { role: 'status' });
  const area = (id, label, rows, ph) => [h('label', { for: id }, label), h('textarea', { id, rows, placeholder: ph || '' })];
  const fields = () => { const k = kind.value; box.replaceChildren(...[].concat(k === 'ask' ? [...area('t-say', 'What you send', 2, 'arena this: pick a cache design'), ...area('t-must', 'It must, one per line', 3, 'Write the scoring list before it starts any attempt'), ...area('t-never', 'It must not, one per line', 2, 'Show the scoring list to the attempts')] : k === 'starts' ? area('t-say', 'What you send', 2, 'compare three ways to do this') : k === 'keep' ? area('t-text', 'The words that have to stay, as they are in the skill', 2, 'Candidates only see the task.') : k === 'uses' ? [h('label', { for: 't-to' }, 'The skill or file it has to point to'), h('input', { id: 't-to', list: 't-ids' }), h('datalist', { id: 't-ids' }, m.skills.filter(x => x !== s).map(x => h('option', { value: x.id })))] : [h('label', { for: 't-lines' }, 'Most lines'), h('input', { id: 't-lines', type: 'number', min: 1, value: Math.max(500, s.doc.lines.length) })])); };
  fields(); const val = id => { const e = $(id); return e ? e.value : ''; }, L = id => val(id).split('\n').map(x => x.trim()).filter(Boolean);
  return h('div.ask', null, h('div.pick', null, kind, h('span.by', null, `for ${s.id}`)), box, h('div.row', null, btn('Add the test', () => { const k = kind.value, r = addTest({ kind: k, skill: s.id, say: val('t-say'), must: L('t-must'), never: L('t-never'), text: val('t-text'), to: val('t-to'), lines: +val('t-lines') }); if (r) note.textContent = 'Not added: ' + r; else viewQA(); }, 'btn.main')), note);
}
function drillBox(m, s) {
  const box = h('div', { 'aria-live': 'polite' }), paint = () => { const d = S.drill; if (!d || d.of !== s.id) return box.replaceChildren(btn('Break it', go1)); const done = d.rows.filter(Boolean), c = done.filter(x => x.change).length, t = done.filter(x => x.tests.length).length, gaps = done.filter(x => !x.tests.length && !x.change).length;
    box.replaceChildren(h('p.score', null, h('strong', null, `The check of a change noticed ${c} of ${done.length}. Your tests noticed ${t} of ${done.length}.`), ' ', d.busy ? 'Still going...' : gaps ? `Nobody noticed ${gaps}.` : S.tests.length ? '' : 'You have no tests yet, so only the check of a change can notice.'), table(['The mistake', 'The check of a change', 'Your tests'], done, x => h('tr', null, h('td', null, h('strong', null, x.name), h('p.by', null, x.was)), h('td', null, x.change ? [h('span.tag.ok', null, 'Noticed'), h('p.by', null, x.change)] : h('span.tag.bad', null, 'Missed')), h('td', null, x.tests.length ? [h('span.tag.ok', null, 'Noticed'), h('p.by', null, x.tests[0], x.tests.length > 1 && ` and ${x.tests.length - 1} more`)] : h('span.tag.bad', null, 'Missed')))), !d.busy && btn('Again', go1)); };
  const go1 = async () => { const d = S.drill = { of: s.id, rows: [], busy: true }; box.replaceChildren(h('p.by', null, 'Breaking a copy...')); await new Promise(r => setTimeout(r, 30)); let jobs; try { jobs = QA.trial(m, s, S.tests); } catch (e) { box.replaceChildren(h('p', null, 'That did not work on this skill.')); return; } for (const j of jobs) { if (S.drill !== d) return; try { d.rows.push(j()); } catch { /* this slip could not be made */ } if (box.isConnected) paint(); await new Promise(r => setTimeout(r, 0)); } d.busy = false; if (box.isConnected) paint(); };
  paint(); return box;
}
// ---------- live runs: a real agent, practice tools ----------
const LV = window.SkillLive, LET = { reads: 'R', writes: 'W', runs: '$', loads: 'L', asks: '?', starts: 'H', opens: 'O', lists: '/', searches: 'S', deletes: 'D', tries: '-' }, STT = { pass: ['Held', 'ok'], fail: ['Did not hold', 'bad'], mixed: ['Unsteady', 'warn'], unclear: ['Unclear', 'warn'], none: ['No run', 'mute'] };
const liveOnce = halt => async (job, tell) => { // one run, in the agent behind the command, or in the model of this page
  if (!LOCAL) return LV.talk(job, p => ai.json(p, { modelTier: 'complex', cache: false }), tell, () => halt.off);
  let run = null, r; try { r = await fetch('api/live', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job }), signal: halt.ac.signal }); } catch { throw { code: halt.off ? 'stopped' : 'gone' }; }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw { code: j.code || 'refused', say: j.error }; } const rd = r.body.getReader(), dec = new TextDecoder(), steps = []; let buf = '', err = null;
  try { while (true) { const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { const x = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (x.step) { steps.push(x.step); tell(x.step); } if (x.run) run = x.run; if (x.error) err = x; } } } catch { /* stopped, or the command went away */ }
  if (run) return run; if (err && !halt.off) return { steps, final: '', ended: steps.length ? 'lost' : 'failed', why: err.error }; return { steps, final: '', ended: halt.off ? 'stopped' : 'lost' };
};
function lane(r, i, pick, on) { // one run as a row of steps, like a signal on a scope
  return h('div.lane', null, h('span.lname', null, `Run ${i + 1}`), h('div.steps', { role: 'group', 'aria-label': `Steps of run ${i + 1}` }, r.steps.map(s => h('button.act', { type: 'button', class: (s.refused ? 'no ' : '') + 's-' + (LET[s.does] ? s.does : 'tries'), 'aria-pressed': String(on === s), 'aria-label': `Step ${s.n}: ${s.does} ${s.what.slice(0, 80)}`, title: `${s.n}. ${s.does} ${s.what.slice(0, 120)}`, onclick: () => pick(r, s, i) }, LET[s.does] || '-')), r.state || r.ended ? null : h('i.beat')), r.state && h('span.tag', { class: STT[r.state][1] }, STT[r.state][0]), r.state && btn('Last message', () => pick(r, null, i), 'link'));
}
function liveRecord(t, got, edit, sides) { // got: { now } or { before, after }, each { runs, sum }
  const box = h('div.record'), pane = h('div.pane', { 'aria-live': 'polite' }, h('p.by', null, 'Press a step to see what the agent did and what it got back.')), both = !!(got.before && got.after); let on = null;
  const pick = (r, s, i) => { on = s; pane.replaceChildren(...(s ? [h('h3', null, `Run ${i + 1}, step ${s.n}: ${s.does}`), h('pre', null, s.what), s.model && h('p.by', null, `With the model ${s.model}`), s.text && h('pre', null, s.text), h('p.by', null, s.refused ? 'Refused' : 'What it got back'), h('pre', null, s.out)] : [h('h3', null, `Run ${i + 1}: last message`), h('pre', null, r.final || '(none)'), h('p.by', null, LV.ENDED[r.ended] + (r.why ? ' ' + r.why : ''))]).filter(Boolean)); draw(); };
  const lanes = h('div.lanes'), draw = () => lanes.replaceChildren(...Object.entries(got).filter(([, v]) => v).flatMap(([k, v]) => [both && h('h3', null, k === 'before' ? 'Before the change' : 'After the change'), ...v.runs.map((r, i) => lane(r, i, pick, on))]).filter(Boolean)); draw();
  const used = new Set(Object.values(got).filter(Boolean).flatMap(v => v.runs.flatMap(r => r.steps.map(s => LET[s.does] ? s.does : 'tries')))), who = { record: 'The record', reader: 'A model', nobody: 'Nobody yet' }, last = got.after || got.now;
  const P = last ? LV.rows(last.runs) : [], B = got.before ? LV.rows(got.before.runs) : [], frac = p => p ? h('span.tag', { class: p.no ? 'bad' : p.open ? 'warn' : 'ok' }, `${p.yes} of ${p.of}`) : '';
  const gap = both ? LV.compare(got.before.sum, got.after.sum) : null, no = last ? [...new Set(last.runs.flatMap(r => r.skipped || []))].map(x => ({ x, ...LV.blame(x, sides.was, sides.is) })) : [], fresh = no.filter(x => x.fresh), old = no.filter(x => !x.fresh);
  box.append(...[last && h('div.lsum', null, h('h2', null, both ? `After the change: ${last.sum.title.toLowerCase()}` : last.sum.title), h('p', null, both && gap ? gap.say : last.sum.sure)),
    fresh.length > 0 && h('div.balk', null, h('h3', null, 'The agent would not follow a line of your change'), h('p', null, 'The test held because of that. Another agent may follow the line, so read it as a warning.'), h('ul', null, fresh.map(f => h('li', null, f.x, f.line > 0 && edit && h('span.by', null, ` Line ${f.line} of the changed skill.`))))),
    last && !fresh.length && both && gap && gap.state === 'same' && h('p.by', null, 'No run named a line of the change that it left out.'),
    lanes, h('p.legend', null, [...used].map(u => h('span', null, h('i.act', { class: 's-' + u }, LET[u]), ({ reads: 'reads a file', writes: 'writes a file', runs: 'runs a command', loads: 'loads a skill', asks: 'asks you', starts: 'starts a helper', opens: 'opens a page', lists: 'lists files', searches: 'searches', deletes: 'deletes', tries: 'a tool that is not there' })[u]))), pane,
    P.length > 0 && table(['Point', ...(both ? ['Before', 'After'] : ['Held']), 'Who says so', 'What was seen'], P, (p, i) => h('tr', null, h('td', null, h('b', null, p.list === 'must' ? 'Must: ' : 'Must not: '), p.text), both && h('td', null, frac(B.find(q => q.text === p.text && q.list === p.list))), h('td', null, frac(p)), h('td', null, who[p.by]), h('td', null, p.why, p.quote && h('p.by', null, `"${p.quote}"`))), 20),
    old.length > 0 && h('details', null, h('summary', null, `Other lines it says it did not follow`, h('span.by', null, old.length)), h('ul.olds', null, old.map(f => h('li', null, f.x)))) ].filter(Boolean)); return box;
}
function viewLive() {
  const m = M(), D = dirty(), tests = S.tests.filter(t => !QA.ON_FILES.has(t.kind) && skillBy(t.skill)), t = tests.find(x => x.id === S.lt) || tests[0], can = !!sample && (!LOCAL || !!WHO.label), note = h('p.by', { role: 'status', id: 'live-note' }), K = S.lrun;
  const head = h('div.top', null, h('div', null, h('h1', null, 'Live runs'), h('p', null, 'A real agent gets your skill and does the work of a test. Its tools are practice tools, so nothing it does is real.')));
  if (!t) return main.replaceChildren(h('div.view', null, tabs2('live'), head, h('p', null, 'There is no behavior test yet. Write one under Test cases: what you send, and what the agent must do or must not do.'), h('div.row', null, btn('Add a test', () => go('qa'), 'btn.main'))));
  S.lt = t.id; S.lrunsN = S.lrunsN || 3; const sk = skillBy(t.skill), was = A.skills.find(x => x.id === sk.id), moved = D && !!was && S.base[was.path] !== now()[sk.path]; if (!moved) S.lboth = false; else if (S.lboth === undefined || S.lbothOf !== sk.id) { S.lboth = true; S.lbothOf = sk.id; }
  const of = QA.stamp(m, t), had = S.live[t.id], mine = had && (had.now || had.after), fresh = mine && mine.of === of, rec = !S.custom && S.liveSample && S.liveSample.tests[t.id];
  const sel = h('select', { id: 'live-test', 'aria-label': 'Test', disabled: !!K, onchange: e => { S.lt = e.target.value; S.lboth = undefined; viewLive(); } }, tests.map(x => h('option', { value: x.id }, `${QA.title(x)}`))), num = h('select', { id: 'live-runs', 'aria-label': 'How many runs', disabled: !!K, onchange: e => { S.lrunsN = +e.target.value; viewLive(); } }, [1, 3, 5, 10].map(x => h('option', { value: x }, n(x, 'run')))); sel.value = t.id; num.value = S.lrunsN;
  const sides = S.lboth ? [['before', A], ['after', m]] : [['now', m]], es = sides.map(([, X]) => LV.estimate(X, t, S.lrunsN)), est = es.length > 1 ? { ...es[0], runs: es[0].runs * 2, questions: es[0].questions + es[1].questions, sent: es[0].sent + es[1].sent, back: es[0].back + es[1].back } : es[0];
  const box = h('div', { id: 'live-box' }); const paint = () => { if (!box.isConnected && S.lrun) return; box.replaceChildren(...[S.lrun ? h('div.record', null, h('p.score', { 'aria-live': 'polite' }, S.lrun.say), h('div.lanes', null, ...Object.entries(S.lrun.got).flatMap(([k, v]) => [k !== 'now' && h('h3', null, k === 'before' ? 'Before the change' : 'After the change'), ...v.map((r, i) => lane(r, i, () => {}, null))]).filter(Boolean))) : had && h('div', null, !fresh && h('p.by', null, 'The skill or the test changed after these runs, so they no longer count.'), h('p.by', null, `${had.who}, ${had.on}.`), liveRecord(t, { now: had.now, before: had.before, after: had.after }, had.edit, { was: had.was, is: had.is }))].filter(Boolean)); };
  const start = async () => {
    const halt = { off: false, ac: new AbortController() }, L = S.lrun = { halt, t: t.id, got: {}, say: 'Starting...' }, done = {}; viewLive(); const again = () => { if (S.view === 'live' && S.lrun === L) { const b = $('live-box'); if (b) b.dispatchEvent(new Event('again')); } };
    let bad = ''; for (const [side, X] of sides) { if (halt.off) break; const v = L.got[side] = []; try { done[side] = await LV.many(X, t, { runs: S.lrunsN, agent: LOCAL ? WHO.agent || 'claude' : 'claude', stop: () => halt.off, once: liveOnce(halt), ask: p => ai.json(p, { modelTier: 'complex', cache: false }), tell: x => { const r = v[x.run - 1] = v[x.run - 1] || { steps: [] }; if (x.step) { r.steps.push(x.step); L.say = `Run ${x.run} of ${S.lrunsN}${side === 'now' ? '' : `, ${side} the change`}: ${x.step.does} ${x.step.what.slice(0, 90)}`; } if (x.judging) L.say = `Run ${x.run}: reading the record for ${n(x.judging, 'point')}`; if (x.done) v[x.run - 1] = x.done; again(); } }); } catch (y) { bad = oops(y); break; } }
    const ok = Object.fromEntries(Object.entries(done).filter(([, v]) => v.runs.some(r => r.steps.length || r.ended === 'done'))), dead = Object.values(done).flatMap(v => v.runs).find(r => r.ended === 'failed'); S.lrun = null; if (dead && !bad) bad = `The agent did not start. ${dead.why || ''}`;
    if (Object.keys(ok).length && (sides.length === 1 || ok.after)) { const last = ok.now || ok.after, on = new Date().toISOString().slice(0, 10); S.live[t.id] = { ...ok, on, who: LOCAL ? WHO.label : 'Claude, in this page', was: sides.length > 1 ? S.base[was.path] : null, is: now()[sk.path], edit: sides.length > 1 }; S.marks[t.id] = LV.mark(last, on); keep(); } else if (Object.keys(ok).length) bad = bad || 'Stopped before the changed skill had a run, so there is nothing to compare.';
    if (S.view === 'live') { viewLive(); if (bad) $('live-note').textContent = bad; }
  };
  box.addEventListener('again', paint);
  const safe = h('details.safe', null, h('summary', null, 'What this protects, and what it does not'), h('div.two', null,
    h('div', null, h('h3', null, 'It protects'), h('ul', null, ['Your files: the agent works on a copy in memory. It cannot reach a folder outside it.', 'Your computer: no command is started, whatever the skill says.', 'The network: it cannot open a page or send anything out with its tools.', 'Your keys: text that looks like a key is hidden before it is sent.'].map(x => h('li', null, x)))),
    h('div', null, h('h3', null, 'It does not'), h('ul', null, ['The text of the skill and the test goes to the service behind your agent.', 'It uses your limits or your money there, and a tricky skill can waste steps until the limit is reached.', 'It does not show that a command works. Commands, helpers and web pages give made-up answers.', LOCAL ? 'The program of your agent runs on this computer with its own tools turned off. It is that program you trust to keep them off.' : 'In this page it is Claude with practice tools, not the agent on your computer. Use the command for that one.'].map(x => h('li', null, x))))));
  main.replaceChildren(h('div.view', null, tabs2('live'), head,
    h('div.how.live', null, h('div.pick', null, h('label', { for: 'live-test' }, 'Test'), sel), h('div.sayit', null, h('span.by', null, `${sk.id} gets`), h('code', null, t.say)), h('ul.pts', null, t.kind === 'starts' ? h('li', null, h('b', null, 'Must: '), `start ${t.skill}`) : [...t.must.map(x => h('li', null, h('b', null, 'Must: '), x)), ...t.never.map(x => h('li', null, h('b', null, 'Must not: '), x))]),
      can ? [h('div.row', null, num, moved && h('label.row', null, h('input', { type: 'checkbox', checked: !!S.lboth, disabled: !!K, onchange: e => { S.lboth = e.target.checked; viewLive(); } }), 'Run the original too, and compare'), K ? btn('Stop', () => { K.halt.off = true; K.halt.ac.abort(); K.say = 'Stopping...'; paint(); }, 'btn') : btn(`Start ${n(S.lrunsN * sides.length, 'run')}`, start, 'btn.main')), h('p.by', null, `${LV.sayCost(est).replace('your agent', LOCAL ? WHO.label : 'Claude')} The text goes to ${WHO.where}.`)]
        : h('p', null, LOCAL ? 'No agent is set. Stop the command, set one with "node skill-wiring.cjs model use claude" (or copilot, gemini-cli, opencode), and open the page again.' : 'There is no agent behind this page here. On your own computer: "node skill-wiring.cjs open <folder>" opens this page with the agent you already use.')), note, box, safe,
    rec && !K && h('section.block.sect', null, h('h2', null, 'A recorded try'), h('p', null, `Real runs with ${S.liveSample.agent} on ${S.liveSample.on}, ${S.liveSample.note} This is the edit, which the checks on the files can only flag and not prove:`), h('div.diffs', null, h('pre.del', null, rec.edit.from), h('pre.add', null, rec.edit.to)), h('div.row', null, btn('Put this edit in, to run it yourself', () => { edit(rec.edit.path, now()[rec.edit.path].replace(rec.edit.from, () => rec.edit.to)); viewLive(); scrollTo(0, 0); }, 'link')),
      liveRecord(t, { before: { runs: rec.before, sum: LV.sum(rec.before) }, after: { runs: rec.after, sum: LV.sum(rec.after) } }, true, { was: S.base[rec.edit.path], is: S.base[rec.edit.path].replace(rec.edit.from, () => rec.edit.to) })))); paint();
}
// ---------- the second example, fetched only when asked for ----------
async function openExample(id, view, skill, b) {
  const was = b && b.textContent; if (b) b.textContent = 'Opening...';
  try { let x = kit; if (id !== 'spec-kit') { const a = await (await fetch(`data/${id}.json`)).json(), files = {}; let meta; for (const r of a) if (r.meta) meta = r.meta; else files[r.path] = r.text; x = { files, meta }; } setBase(x.files, x.meta, id !== 'spec-kit'); if (skill && skillBy(skill)) { S.skill = skill; const q = skillBy(skill); S.file = q.path; if (S.sel) S.sel = { kind: 'skill', key: q.id }; } $('load').close(); keep(); location.hash = view || 'map'; show(view || 'map'); scrollTo(0, 0); } catch { if (b) b.textContent = was; $('load-note').textContent = 'The example did not load.'; }
}

// ---------- moving between views ----------
function empty() { main.replaceChildren(h('div.view', null, h('h1', null, 'No skills here'), h('p', null, 'Load a folder with a SKILL.md, or go back to the example.'), CT.layers(M()).files.length > 0 && h('p', null, 'It does have settings, hooks or plugin files. ', h('a', { href: '#control' }, 'See them under Controls'), '.'), btn('Load skills', () => $('open-load').click(), 'btn.main'))); }
function show(v) {
  S.view = v; const at = v === 'test' || v === 'live' ? 'qa' : v; for (const x of ['map', 'health', 'read', 'words', 'control', 'qa', 'flow']) $('tab-' + x).toggleAttribute('aria-current', x === at), x === at && $('tab-' + x).setAttribute('aria-current', 'page');
  tip.hidden = true; ({ map: viewMap, health: viewHealth, read: viewRead, words: viewWords, control: viewControls, qa: viewQA, live: viewLive, test: viewTest, flow: viewFlow })[v]();
}
function go(v, skill) { if (skill) { S.skill = skill; S.word = null; } keep(); if (location.hash !== '#' + v) location.hash = v; show(v); scrollTo(0, 0); }
const route = () => { const v = location.hash.slice(1); return ['map', 'health', 'read', 'words', 'control', 'qa', 'live', 'test', 'flow'].includes(v) ? v : 'map'; };
addEventListener('hashchange', () => { if (route() !== S.view && kit) { show(route()); scrollTo(0, 0); } });

async function start(hot) {
  try {
    const [a, b, c, k, lt, ls] = await Promise.all(['spec-kit', 'notes', 'lines', 'workflow', 'live-tests', 'live-sample'].map(x => fetch(`data/${x}.json`).then(r => r.json())));
    const files = {}; let meta; for (const r of a) if (r.meta) meta = r.meta; else files[r.path] = r.text;
    kit = { files, meta }; S.notes = b; S.flow = k; S.readings = c.lines; S.liveTests = lt; S.liveSample = ls; S.mine = await get('mine') || {}; S.shell = WIN ? 'ps' : 'sh';
  } catch { $('wait').textContent = 'The example did not load. Reload the page, or press Load skills to use your own.'; kit = { files: {}, meta: { name: 'Spec Kit', commit: '', repo: '', version: '', date: '' } }; return; }
  if (LOCAL) { try { const [st, set] = await Promise.all(['api/state', 'api/set'].map(x => fetch(x).then(r => r.json()))); if (st.model) { WHO = { ...st.model, ...st.live }; sample = bridge(); } if (set.files) S.mineSet = set; } catch { /* the example still opens */ } }
  if (S.mineSet) setBase(S.mineSet.files, { name: S.mineSet.name }, true); else setBase(kit.files, kit.meta, false); restore(hot && hot.work ? hot.work : await get('work')); show(hot && hot.view || route()); window.ready = true;
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ view: S.view, work: kit ? work() : null }));
if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
if (LOCAL || !window.claude) downloads = { save: async ({ filename, data }) => { const a = h('a', { href: URL.createObjectURL(new Blob([data])), download: filename }); document.body.append(a); a.click(); a.remove(); } };
if (window.claude && window.claude.use) {
  window.claude.use('sample').then(x => { sample = x; if (kit && x && S.view !== 'map' && !(document.activeElement && document.activeElement.id === 'editor')) show(S.view); }).catch(() => {});
  window.claude.use('downloads').then(x => { downloads = x; }).catch(() => {});
}
}
