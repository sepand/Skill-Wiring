// Works out a framework this page has never seen: which blanks it uses, who fills them, and what the folder says about itself.
// Two optional files, written by a person or by any agent, are read from the folder:
//   skill-wiring.json            { "fills": { "{project-root}": "the folder of the project" }, "ignore": ["text in a finding or a path"] }
//   skill-wiring.readings.json   [ { "text": "the line, word for word", "means": "...", "without": "..." } ]
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./lines.js')); else root.SkillFrame = make(root.SkillLines); })(typeof self !== 'undefined' ? self : this, LN => {
  const TOKEN = /\{\{\s*[\w.$-]{1,60}\s*\}\}|(?<![\w${#])\{[A-Za-z][\w-]*(?:[ .:][\w-]+)*\}(?!\})|__[A-Z][A-Z0-9_]*[A-Z0-9]__|(?<![\w%])%[A-Z][A-Z_]+%/g;
  const CODE = /^(?:js|jsx|ts|tsx|javascript|typescript|py|python|cs|csharp|java|kotlin|go|rust|rs|ruby|rb|php|c|cpp|css|scss|html|svelte|vue|json|jsonc|swift|sql|r|scala|dart|bicep|terraform|hcl|graphql|latex|tex|jinja2?|handlebars)\b/i;
  const KIT = /^(?:\{SCRIPT\}|\{ARGS\}|__AGENT__|__SPECKIT_COMMAND_\w+__)$/;
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), plain = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const memo = new WeakMap();
  const of = (o, k, make) => { let m = memo.get(o); if (!m) memo.set(o, m = {}); return k in m ? m[k] : (m[k] = make()); };

  const json = t => { try { return JSON.parse(t.replace(/^\uFEFF/, '')); } catch { return null; } };
  const str = (x, k = 600) => typeof x === 'string' ? x.slice(0, k).trim() : '';
  // What the folder says about itself. Everything in it is text to show, never something to run.
  function profile(files) {
    return of(files, 'profile', () => {
      const out = { fills: {}, ignore: [], from: [], bad: [] };
      for (const p in files) if (/(^|\/)skill-wiring\.json$/.test(p) && typeof files[p] === 'string') {
        const d = json(files[p]); if (!d || typeof d !== 'object' || Array.isArray(d)) { out.bad.push(p); continue; }
        out.from.push(p); for (const [k, v] of Object.entries(d.fills && typeof d.fills === 'object' ? d.fills : {})) if (str(v)) out.fills[k] = str(v);
        for (const x of Array.isArray(d.ignore) ? d.ignore : []) if (str(x).length > 2) out.ignore.push(str(x));
      }
      return out;
    });
  }
  const ignored = (pr, f) => pr.ignore.find(x => f.path === x || f.path.startsWith(x.replace(/\/?$/, '/')) || f.title.includes(x));
  // Readings that travel with the skills. Keyed by the text of the line, so an edited line has none until someone writes it again.
  function readings(files) {
    return of(files, 'readings', () => {
      const lines = {}, from = [], bad = [];
      for (const p in files) if (/(^|\/)skill-wiring\.readings\.json$/.test(p) && typeof files[p] === 'string') {
        const d = json(files[p]), a = Array.isArray(d) ? d : d && Array.isArray(d.lines) ? d.lines : null; if (!a) { bad.push(p); continue; } from.push(p);
        for (const x of a) if (x && str(x.text, 9e3) && str(x.means)) lines[LN.key(x.text)] = str(x.without) ? [str(x.means), str(x.without)] : [str(x.means)];
      }
      return { lines, from, bad };
    });
  }

  const tokens = t => t.match(TOKEN) || [];
  // Every blank of a skill, with who fills it: kit | profile | code | text | none.
  function blanks(M, s) {
    return of(s.doc, 'blanks', () => {
      const at = new Map(); let fence = null;
      s.doc.lines.forEach((L, i) => {
        if (i < s.doc.fmEnd) return;
        const m = L.match(/^\s*(?:[-*+]\s+|\d+\.\s+)?(`{3,}|~{3,})\s*([\w+#-]*)/); if (s.doc.fence[i]) { if (fence === null) fence = m ? m[2] : ''; } else fence = null;
        if (fence && CODE.test(fence)) return;
        for (const t of tokens(L)) { if (!at.has(t)) at.set(t, []); if (!at.get(t).includes(i + 1)) at.get(t).push(i + 1); }
      });
      return [...at].map(([token, lines]) => ({ token, lines, ...fills(M, s, token) }));
    });
  }
  function fills(M, s, t) {
    if (KIT.test(t) && LN.isKit(s)) return { by: 'kit', say: 'Spec Kit fills this in when it installs the skill.' };
    if (/^%/.test(t)) return { by: 'shell', say: 'Windows fills this in when a command runs.' };
    const pr = profile(M.files); if (pr.fills[t]) return { by: 'profile', say: `Stands for: ${pr.fills[t]}`, path: pr.from[0] };
    const w = where(M, t), own = w.text.find(x => x.path === s.path) || w.text.find(x => x.path.startsWith(s.path.replace(/[^/]*$/, ''))) || w.text[0];
    if (own) return { by: 'text', say: 'The text says what it stands for.', path: own.path, line: own.line, quote: own.quote };
    const prog = w.code.find(x => x.exact) || w.code.find(x => x.path.startsWith(s.path.replace(/[^/]*$/, '')));
    if (prog) return { by: 'code', say: 'A program in this set names it too, and may be what fills it in.', path: prog.path, line: prog.line, quote: prog.quote };
    return { by: 'none', say: /^\{[a-z]|^\{\{/.test(t) ? 'Nothing in these files says who fills it in. The agent works out from the name what belongs there.' : 'Nothing in these files says who fills it in. If no program swaps it, the agent sees it as it stands.' };
  }
  function index(files) { // where each blank stands, found in one pass over all files
    const m = new Map();
    for (const p in files) { const f = files[p]; if (typeof f !== 'string' || /\.(?:json|lock|csv|html|svg|min\.js)$/i.test(p) || !/[{%_]/.test(f)) continue;
      f.split('\n').forEach((L, i) => { if (L.length < 4000) for (const t of new Set(tokens(L))) { if (!m.has(t)) m.set(t, []); if (m.get(t).length < 400) m.get(t).push([p, i, L]); } }); }
    return m;
  }
  function where(M, t) {
    const all = of(M.files, 'where', () => new Map()); if (all.has(t)) return all.get(t);
    const out = { code: [], text: [] }, q = esc(t), a = new RegExp(`^\\s*(?:[|>*-]\\s*)*(?:\\d+\\.\\s*)?[\`*"']*${q}[\`*"']*\\s*(?:=|:(?!//)|\\||\u2192|\u2014|\u2013|->| - )\\s*\\S|${q}[\`*"']*\\s*(?:means|resolves? to|is (?:the|a|an|this|your)|are the|stands for|refers to|points to|will be)\\b`, 'i'), b = new RegExp(`\\b(?:replace|resolve|substitute|swap|fill(?: in)?|store|save|set|bind)\\b[^.]{0,60}${q}[^.]{0,20}\\b(?:with|to|by|as|from)\\b|\\bas\\s+[\`"'*]*${q}`, 'i');
    const idx = of(M.files, 'index', () => index(M.files)); for (const [p, i, L] of idx.get(t) || []) { const md = /\.(?:md|mdx|txt)$/i.test(p);
      (() => { if (out[md ? 'text' : 'code'].length > 20) return; const hit = md ? (a.test(L) || b.test(L)) && L.trim().length < 900 : /replace|\bsub\(|\bsed\b|-replace|gsub|substitut|placeholder|token/i.test(L) && !L.includes('$' + t) || new RegExp(`["'/]${q}["'/]`).test(L); if (!md && plain(t).length < 4) return; if (hit) out[md ? 'text' : 'code'].push({ exact: new RegExp(`["']${q}["']`).test(L), path: p, line: i + 1, quote: L.trim().slice(0, 200) }); })(); }
    all.set(t, out); return out;
  }
  // A blank that is new in this version, that nobody explains, and that looks like one somebody does.
  function strayBlanks(A, B, o, s) {
    const had = new Set(o ? blanks(A, o).map(x => x.token) : []), out = [];
    for (const b of blanks(B, s)) { if (had.has(b.token) || b.by !== 'none') continue;
      const near = [...new Set([...had, ...Object.keys(profile(B.files).fills)])].find(t => t !== b.token && plain(t) && (plain(t) === plain(b.token) || one(plain(t), plain(b.token)))); if (near) out.push({ ...b, near }); }
    return out;
  }
  const one = (a, b) => { if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i); };
  return { profile, ignored, readings, blanks, strayBlanks, TOKEN };
});
