/* Skill engine: reads a set of skill files, maps how they connect, and checks what a change breaks.
   Pure functions, no network, no DOM. The page, the command line tool and the tests all use this file.
   Everything in a skill file is treated as text to measure. Nothing in it is run or followed. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./vendor/js-yaml.min.js'), () => [require('./agents.js'), require('./frame.js'), require('./control.js'), require('./change.js')]);
  else root.SkillEngine = make(root.jsyaml, () => [root.SkillAgents, root.SkillFrame, root.SkillControl, root.SkillChange]);
})(typeof self !== 'undefined' ? self : this, function (yaml, more) {
  'use strict';

  // ---------- small helpers ----------
  const norm = s => String(s || '').trim().replace(/^[/$]/, '').toLowerCase().replace(/[._:\s]+/g, '-');
  const base = p => p.split('/').pop();
  const dir = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
  const plain = s => s.replace(/\*\*|__(?=\S)|(?<=\S)__|`/g, m => m === '`' || m === '**' ? '' : m);
  const words = s => (plain(s).toLowerCase().match(/[a-z0-9_#$.-]{2,}/g) || []).map(w => w.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean);
  const STOPW = new Set('the a an of to in on for and or is are be it its this that with as by at from if not do you your any all must should may can will each per'.split(' '));
  function similar(a, b) {
    const x = new Set(words(a)), y = new Set(words(b));
    if (!x.size || !y.size) return 0;
    let n = 0; for (const w of x) if (y.has(w)) n++;
    return 2 * n / (x.size + y.size);
  }
  const uniq = a => [...new Set(a)];
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function near(name, list) { // closest name, for "did you mean"
    let best = null, score = 3;
    for (const c of list) { const d = edit(name.toLowerCase(), c.toLowerCase()); if (d < score && d < Math.max(name.length, c.length) / 2) { score = d; best = c; } }
    return best;
  }
  function edit(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const c = [i];
      for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = c;
    }
    return p[b.length];
  }

  // ---------- markdown ----------
  const memo = new Map(); // files rarely change between two checks, so keep what was parsed
  function once(kind, text, make) {
    const k = kind + '\0' + text; let v = memo.get(k);
    if (!v) { if (memo.size > 600) memo.clear(); v = make(); memo.set(k, v); }
    return v;
  }
  const cap = L => L.length > 4000 ? L.slice(0, 4000) : L; // very long lines cannot stall the page
  const parseMd = text => once('md', text, () => readMd(text));
  const parseScript = (path, text) => once(path, text, () => readScript(path, text));
  function readMd(text) {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(cap);
    const doc = { lines, fm: null, fmErr: null, fmEnd: -1, hasFm: false, fence: [], headings: [], openFence: 0 };
    if (/^---\s*$/.test(lines[0] || '')) {
      doc.hasFm = true;
      let end = -1;
      for (let i = 1; i < lines.length; i++) if (/^---\s*$/.test(lines[i])) { end = i; break; }
      if (end < 0) { doc.fmErr = { message: 'The settings block at the top is never closed with ---', line: 1 }; }
      else {
        doc.fmEnd = end;
        try {
          doc.fm = yaml.load(lines.slice(1, end).join('\n')) || {};
          if (typeof doc.fm !== 'object' || Array.isArray(doc.fm)) { doc.fmErr = { message: 'The settings block is not a list of names and values', line: 2 }; doc.fm = {}; }
        } catch (e) { doc.fmErr = { message: String(e.reason || e.message).split('\n')[0], line: (e.mark ? e.mark.line : 0) + 2 }; }
      }
    }
    let open = null;
    for (let i = 0; i < lines.length; i++) {
      if (i <= doc.fmEnd) { doc.fence[i] = false; continue; }
      const m = lines[i].match(/^\s*(?:[-*+]\s+|\d+\.\s+)?(`{3,}|~{3,})(.*)$/);
      if (open) {
        doc.fence[i] = true;
        if (m && m[1][0] === open.ch && m[1].length >= open.n && !m[2].trim() && lines[i].match(/^\s*/)[0].length < open.pad + 4) open = null;
      } else if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
        open = { ch: m[1][0], n: m[1].length, line: i + 1, pad: lines[i].match(/^\s*/)[0].length }; doc.fence[i] = true;
      } else {
        doc.fence[i] = false;
        const h = lines[i].match(/^(#{1,6})\s+(.+?)\s*#*$/);
        if (h) doc.headings.push({ level: h[1].length, title: h[2], line: i + 1 });
      }
    }
    if (open) doc.openFence = open.line;
    doc.blocks = blocks(doc);
    doc.steps = steps(doc);
    return doc;
  }
  // A block is one paragraph or one list item, with wrapped lines joined back together.
  function blocks(doc) {
    const out = []; let cur = null;
    const flush = () => { if (cur) { out.push(cur); cur = null; } };
    for (let i = doc.fmEnd + 1; i < doc.lines.length; i++) {
      const L = doc.lines[i];
      if (doc.fence[i] || !L.trim() || /^#{1,6}\s/.test(L)) { flush(); continue; }
      const li = L.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      if (li || /^\s*\|/.test(L) || !cur) {
        flush();
        cur = { line: i + 1, indent: li ? li[1].length : (L.match(/^\s*/)[0].length), item: !!li, num: li && /\d/.test(li[2]) ? parseInt(li[2], 10) : null, text: li ? li[3] : L.trim(), table: /^\s*\|/.test(L), at: [[0, i + 1]] };
      } else { cur.at.push([cur.text.length + 1, i + 1]); cur.text += ' ' + L.trim(); }
    }
    flush();
    for (let k = 0; k < out.length; k++) { // lead-in: the "do not:" line a bullet hangs under
      const b = out[k];
      if (!b.item) continue;
      for (let j = k - 1; j >= 0 && k - j < 40; j--) {
        const p = out[j];
        if (p.indent < b.indent || (!p.item && p.indent <= b.indent)) { if (/:\W*$/.test(p.text)) b.lead = p.text; break; }
      }
    }
    return out;
  }
  function sentences(doc) {
    if (doc._sent) return doc._sent;
    const out = [];
    for (const b of doc.blocks) {
      if (b.table) continue;
      let pos = 0;
      for (const s of b.text.split(/(?<=[.!?;])\s+(?=[A-Z*`"'(])/)) {
        const i = b.text.indexOf(s, pos); pos = i + s.length;
        let line = b.line; for (const [o, l] of b.at) if (o <= i) line = l;
        out.push({ text: s, line, lead: b.lead || '', block: b });
      }
    }
    return (doc._sent = out);
  }
  function steps(doc) {
    const out = [];
    for (const b of doc.blocks) if (b.item && b.num !== null && b.indent === 0) out.push({ n: b.num, title: b.text, line: b.line });
    for (const h of doc.headings) { const m = h.title.match(/^(?:step\s+)?(\d+)[.:)]\s*(.*)$/i) || h.title.match(/^step\s+(\d+)\s*(?:[-\u2013\u2014]+\s*(.*))?$/i); if (m) out.push({ n: +m[1], title: m[2], line: h.line, head: true }); }
    for (const b of doc.blocks) if (!b.item) { const m = b.text.match(/^\*\*step\s+(\d+)\b\W*(.*?)\*\*/i); if (m) out.push({ n: +m[1], title: m[2], line: b.line }); }
    return out;
  }
  const lineOf = (doc, re) => { for (let i = 0; i < doc.lines.length; i++) if (re.test(doc.lines[i])) return i + 1; return 1; };

  // ---------- scripts ----------
  const SCRIPT_RE = /\.(sh|bash|ps1|py|js|mjs|cjs|ts|rb)$/;
  function readScript(path, text) {
    const ext = path.match(SCRIPT_RE)[1], lines = text.split(/\r?\n/).map(cap); text = lines.join('\n');
    const s = { path, ext, lang: ext === 'ps1' ? 'ps' : ext === 'py' ? 'py' : /sh$/.test(ext) ? 'sh' : 'js', flags: new Map(), strict: false, emits: [], templates: [], sources: [], help: {} };
    const add = (f, line, v) => { if (!s.flags.has(f)) s.flags.set(f, { line, ...v }); };
    if (s.lang === 'sh') {
      s.strict = /Unknown (option|argument|flag)/i.test(text);
      lines.forEach((L, i) => {
        const m = L.match(/^\s*(-{1,2}[A-Za-z][\w-]*(?:\s*\|\s*-{1,2}[A-Za-z][\w-]*)*)\)(.*)$/);
        if (m) {
          const body = [m[2], ...lines.slice(i + 1, i + 14)].join('\n').split(';;')[0];
          const v = body.match(/\b([A-Z][A-Z_]+)=/);
          for (const f of m[1].split('|')) add(f.trim(), i + 1, { sets: v && v[1], value: /\bshift\b/.test(body) && /\$1|\$\{?2/.test(body) });
        }
      });
      s.emits = shellEmits(lines, s);
    } else if (s.lang === 'ps') {
      s.strict = /CmdletBinding|\[Parameter/i.test(text);
      const a = lines.findIndex(L => /^\s*param\s*\(/i.test(L));
      if (a >= 0) for (let i = a; i < lines.length; i++) {
        const m = lines[i].match(/^\s*(?:param\s*\(\s*)?(?:\[[^\]]*\]\s*)*\[(\w+)(?:\[\])?\]\s*\$(\w+)/i);
        if (m) add('-' + m[2], i + 1, { value: !/switch/i.test(m[1]) });
        if (i > a && /^\)/.test(lines[i])) break;
      }
      const keys = new Map();
      lines.forEach((L, i) => {
        let m = L.match(/^\s*['"]?([A-Z][A-Z_]{3,})['"]?\s*=\s*[^=]/) || L.match(/\$\w+\.([A-Z][A-Z_]{3,})\s*=/) || L.match(/Add-Member.*?['"]?([A-Z][A-Z_]{3,})['"]?/);
        if (m) keys.set(m[1], i + 1);
        for (const k of L.matchAll(/["']([A-Z][A-Z_]{3,})["']\s*[:=]/g)) keys.set(k[1], i + 1);
      });
      if (keys.size) s.emits.push({ keys, when: 'yes' });
    } else {
      s.strict = /argparse|Unknown (option|argument|flag)|commander|yargs/i.test(text);
      lines.forEach((L, i) => {
        const near = lines.slice(i, i + 6).join('\n').split(/\n\s*(?:elif|else)\b/)[0];
        const cont = /^\s*["']--?[A-Za-z]/.test(L) && /(?:add_argument|\.option|\.arg|option)\(\s*(?:["'][^"']*["'],\s*)?$/.test(lines.slice(Math.max(0, i - 2), i).join(' ').trimEnd());
        if (cont || /add_argument\(|(?:arg|argv|args|sys\.argv)\b.*(?:==|\bin\b|includes|===)|(?:==|===|case)\s*["']--?\w/.test(L))
          for (const m of L.matchAll(/["'](--?[A-Za-z][\w-]*)["']/g)) add(m[1], i + 1, { value: cont || /add_argument/.test(L) ? !/store_true|store_false|store_const/.test(near) : /index \+= 1|\+\+i|i \+ 1/.test(near.split('\n').slice(0, 3).join('\n')) });
      });
      const keys = new Map();
      lines.forEach((L, i) => { for (const m of L.matchAll(/["']([A-Z][A-Z_]{3,})["']\s*(?::|\]\s*=)/g)) keys.set(m[1], i + 1); });
      if (keys.size) s.emits.push({ keys, when: 'yes' });
    }
    for (const L of lines) { // what the script itself says each flag is for
      const m = L.match(/^\s*#?\s*(?:echo\s+["'])?\s*(--?[A-Za-z][\w-]*)(?:\s+(?:NAME|<[^>]+>|[A-Z]{2,}))?(?:,\s*-\w)?\s{2,}([A-Z(].+?)["']?$/);
      if (m && !s.help[m[1]]) s.help[m[1]] = m[2].replace(/["']$/, '');
    }
    s.templates = uniq([...text.matchAll(/["']([a-z][\w-]*-template)["']/g)].map(m => m[1]));
    s.sources = uniq([...text.matchAll(/(?:source|\.)\s+"?\$\{?\w+\}?\/([\w.-]+\.(?:sh|ps1))/g)].map(m => m[1]).concat([...text.matchAll(/^\s*from (common|git_common)\b/gm)].map(m => m[1] + '.py')));
    s.aliases = {}; s.writes = uniq([...text.matchAll(/(?:(?<![0-9&>])>|\b(?:cp|mv|touch|tee)\s[^\n;|&]*?)\s*"\$\{?([A-Z][A-Z_]+)\}?"(?=\s*(?:$|[;|&]))/gm)].map(m => m[1]));
    for (const m of text.matchAll(/\b([A-Z][A-Z_]{3,})=(?:%q|'?"?)[^\n]*?\/([\w-]+\.(?:md|json|ya?ml))/g)) s.aliases[m[1]] = m[2];
    return s;
  }
  // Which JSON keys a shell script prints, and under which flags. Follows if/else/fi and exit.
  function shellEmits(lines, s) {
    const out = [], stack = [];
    const val = c => { // turn a condition into the variable it depends on
      let m = c.match(/^\s*(!)?\s*\$\{?([A-Z_]+)\}?\s*$/); if (m) return { v: m[2], neg: !!m[1] };
      m = c.match(/^\s*\[\[?\s+-n\s+"\$\{?([A-Z_]+)(?::-)?\}?"\s+\]\]?\s*$/); if (m) return { v: m[1], neg: false };
      m = c.match(/^\s*\[\[?\s+-z\s+"\$\{?([A-Z_]+)(?::-)?\}?"\s+\]\]?\s*$/); if (m) return { v: m[1], neg: true };
      return null;
    };
    lines.forEach((L, i) => {
      if (/^\s*#/.test(L)) return;
      let m;
      if ((m = L.match(/^\s*if\s+(.*?);?\s*(?:then)?\s*$/)) && !/\bfi\b/.test(L)) stack.push(val(m[1].replace(/;\s*$/, '')) || { v: null });
      else if (/^\s*elif\b/.test(L)) { if (stack.length) stack[stack.length - 1] = { v: null }; }
      else if (/^\s*else\b/.test(L)) { const t = stack[stack.length - 1]; if (t && t.v) stack[stack.length - 1] = { v: t.v, neg: !t.neg }; }
      else if (/^\s*fi\b/.test(L)) stack.pop();
      else if (/^\s*exit 0\b/.test(L)) out.push({ exit: true, when: stack.slice() });
      const keys = new Map();
      if (!/>\s*"?\$|>\s*\S/.test(L.replace(/<[^>]*>/g, ''))) {
        for (const g of L.matchAll(/(?<!\$)\{((?:[A-Z][A-Z_]+:[^,}]+,?)+)\}/g)) for (const k of g[1].matchAll(/([A-Z][A-Z_]+):/g)) keys.set(k[1], i + 1);
        if (/printf|echo/.test(L)) for (const k of L.matchAll(/\\?"([A-Z][A-Z_]+)\\?"\s*:/g)) keys.set(k[1], i + 1);
      }
      if (keys.size) out.push({ keys, when: stack.slice() });
    });
    return out;
  }
  // The keys a script can print when called with these flags. null when it prints none at all.
  function keysFor(script, passed) {
    if (!script.emits.some(e => e.keys)) return null;
    const on = new Set(), known = new Set();
    for (const [f, d] of script.flags) if (d.sets) { known.add(d.sets); if (passed.has(f)) on.add(d.sets); }
    const got = new Map();
    for (const e of script.emits) {
      let state = 1; // 1 certain, 0.5 unknown, 0 never
      if (Array.isArray(e.when)) for (const c of e.when) {
        if (!c.v || !known.has(c.v)) state = Math.min(state, 0.5);
        else if (on.has(c.v) === c.neg) state = 0;
      }
      if (!state) continue;
      if (e.exit) { if (state === 1 && e.when.length) break; continue; }
      for (const [k, l] of e.keys) if (!got.has(k)) got.set(k, l);
    }
    return got;
  }

  // ---------- which files are skills ----------
  const TEXT_RE = /\.(md|mdc|markdown|txt|ya?ml|json|toml|sh|bash|ps1|py|js|mjs|cjs|ts|rb|html|css|csv|xml|tmpl|j2|cmd|bat)$|(?:^|\/)(?:hooks|bin)\/[\w-]+$/i;
  function skillOf(path, text, all) {
    const parts = path.split('/'), b = base(path);
    if (b === 'SKILL.md') return { form: 'skill' };
    if (!/\.md$/i.test(b) || /^(readme|changelog|license|contributing|agents|claude|security)\b/i.test(b)) return null;
    const i = parts.lastIndexOf('commands');
    if (i >= 0 && i < parts.length - 1) {
      if (parts[i - 1] === 'templates') return { form: 'command', core: true };
      return { form: 'command' };
    }
    if (parts.length > 1 && parts[parts.length - 2] === 'agents' && /^---\s*\n/.test(text)) return { form: 'agent' };
    return null;
  }
  // A skill that a repo keeps to test its own tools with, often broken on purpose. "skills/evals/SKILL.md" is a real one.
  const forTests = p => { const d = p.replace(/\/[^/]*$/, ''), m = d.match(/^(?:.*\/)?(?:tests?|evals?|fixtures?|__tests__|testdata|test-data)\/(.+)$/); return !!m && !/(?:^|\/)(?:skills|commands|agents)$/.test(d.slice(0, d.length - m[1].length).replace(/[^/]+\/$/, '').replace(/\/$/, '')); };
  function pickSkills(files) {
    const out = new Map();
    for (const p of Object.keys(files)) { const k = skillOf(p, files[p], files); if (k) out.set(p, k); }
    const test = [...out.keys()].filter(p => forTests(p) || [...out.keys()].some(q => /\/SKILL\.md$/.test(q) && p !== q && p.startsWith(dir(q) + '/') && /^(?:.*\/)?(?:assets|examples?)\//.test(p.slice(dir(q).length + 1)))); if (test.length < out.size) for (const p of test) out.delete(p);
    if (!out.size) for (const p of Object.keys(files)) if (/\.md$/i.test(p) && /^\uFEFF?---\s*\r?\n[\s\S]*?\bdescription\s*:/.test(files[p])) out.set(p, { form: 'command' });
    if (!out.size) { const md = Object.keys(files).filter(p => /\.md$/i.test(p) && !/(?:^|\/)(?:README|CHANGELOG|CLAUDE|AGENTS|GEMINI|CONTRIBUTING)\.md$/i.test(p)); if (md.length === 1) out.set(md[0], { form: 'command' }); }
    return out;
  }

  // ---------- reading the wording ----------
  const W = 'write|writes|written|writing|create|creates|created|creating|generate|generates|generated|save|saves|saved|append|appends|appended|appending|update|updates|updated|updating|mark|marks|marked|overwrite|overwrites|persist|persists|output|outputs|record|records|recorded|produce|produces|produced|consolidate|modify|modifies|edit|edits|delete|deletes|toggle|rewrite|renumber|reorder|return|returning|insert|inserts|refresh|add|adds|replace|replaces|store|stores|export|exports|remove|removes|initialize|initializes|copy|copies';
  const R = 'read|reads|reading|load|loads|loaded|parse|parses|scan|scans|extract|extracts|check|checks|use|uses|using|follow|review|compare|verify|find|identify|search|consult|see|open|opens|inspect|analy[sz]e|exists?|requires?|required|needs?|across|against|consume|consumes|assess|map|cite|citing|citation|confirm|list|missing|validate|within|defined in|determine|look|looks';
  const VERB = new RegExp('\\b(?:(' + W + ')|(' + R + '))\\b', 'gi');
  const NEG = /\b(?:not|never|don't|cannot|no|without)\b[^.;:]{0,24}$/i;
  const MAYBE = /\b(?:if (?:it |they )?(?:exists?|present|available)|if|create|creates?|generate|write|writes?|save|saves?|produce)\b[^.]*$/i, MAYBE2 = /^[`*)\]]*\s*(?:is|are)?\s*(?:present|available|exists?|\(if|if (?:it|present))/i;
  const inNote = (d, i) => { if (!d._note) { d._note = []; let on = false; d.lines.forEach((L, k) => { if (/<!--/.test(L)) on = true; d._note[k] = on; if (/-->/.test(L)) on = false; }); } return d._note[i]; };
  const sample = (L, a, b) => EXAMPLE.test(L.slice(Math.max(0, a - 90), a)) || /^\W*(?:examples?|e\.g\.)\b/i.test(L) || /(?:^|\/)(?:tool|script|example|foo|my[-_]\w+|your[-_]\w+)\.\w+\W*$/.test(L.slice(a, b).split(/\s/)[0]) || /^\W*(?:script |file )?[^.]{0,50}\bwould (?:be|help)\b/i.test(L.slice(b));
  const EXAMPLE = /(?:\be\.g\.|\bfor example\b|\bsuch as\b|\bexamples?\b|\blike\b|\bi\.e\.)[^)]*$/i;
  // Says whether a sentence reads, writes, or forbids touching the thing named at position i.
  function touch(sent, i, len, lead) {
    const pre = sent.slice(0, i), post = sent.slice(i + len, i + len + 60);
    if (/\bset\s+`?[A-Z][A-Z_]+`?\s+to\s+\S*$/i.test(pre) || /\b[A-Z][A-Z_]+`?\s*=\s*\S*$/.test(pre)) return { kind: 'read', weak: true };
    if (/\bbelongs? in\W*$|\blives? (?:in|under|at)\W*$|\bin the form\b/i.test(pre)) return { kind: 'mention' };
    if (/(?:→|->|=>)\s*\W{0,3}$/.test(pre)) return { kind: 'write' };
    if (/\bfrom (?:the )?\W{0,4}(?:[\w.<>*-]+\/)*$/i.test(pre) || /\blocations? in\W*$/i.test(pre) || /\b(?:has|have) (?:successfully )?(?:produced|created|written|generated)\b[^.]*$/i.test(pre)) return { kind: 'read' };
    let last = null, m; VERB.lastIndex = 0;
    while ((m = VERB.exec(pre))) last = { w: !!m[1], at: m.index, word: m[0] };
    const src = last ? pre : null;
    if (last) {
      const neg = NEG.test(src.slice(0, last.at)) || (/\b(?:must not|never|do \*{0,2}not\*{0,2}|not)\W*$/i.test(lead.replace(/:\W*$/, '')) && /^[\s*]*$/.test(src.slice(0, last.at)));
      if (last.w && pre.lastIndexOf('(') > last.at && pre.lastIndexOf('(') > pre.lastIndexOf(')')) return { kind: 'read', weak: true };
      if (last.w) return neg ? { kind: 'protect' } : { kind: 'write' };
      return neg ? { kind: 'mention' } : { kind: 'read' };
    }
    if (/^\W*(?:is |are |was )?(?:generated|created|written|updated|produced|appended)\b/i.test(post)) return { kind: 'write' };
    if (lead) {
      let l2 = null; VERB.lastIndex = 0;
      while ((m = VERB.exec(lead))) l2 = { w: !!m[1], at: m.index };
      if (l2) return l2.w ? (NEG.test(lead.slice(0, l2.at)) ? { kind: 'protect' } : { kind: 'write', weak: true }) : { kind: 'read' };
    }
    return { kind: 'read', weak: true };
  }
  const KEY_STOP = new Set('JSON MUST NEVER ONLY ARGS SCRIPT ERROR STOP NOTE THEN EACH WITH TODO CRITICAL IMPORTANT REQUIRED OPTIONAL BEFORE AFTER ARGUMENTS EXACTLY YAML HTML HTTP READ WRITE'.split(' '));
  function keysWanted(doc) { // the values the skill expects back from its script
    const out = new Map();
    const grab = (t, line) => { for (const m of t.matchAll(/(?<![\w{$/-])([A-Z][A-Z0-9_]{3,})(?![\w}=/]|\s*=)/g)) if (!KEY_STOP.has(m[1]) && !out.has(m[1]) && (m[1].includes('_') || /^(BRANCH|TASKS)$/.test(m[1]))) out.set(m[1], line); };
    for (let i = 0; i < doc.blocks.length; i++) {
      const b = doc.blocks[i];
      if (!/\{SCRIPT\}|\bscript\b|\.(sh|ps1|py)\b/i.test(b.text) || !/\bpars(?:e|ing)\b/i.test(b.text)) continue;
      const t = b.text.slice(b.text.search(/\bpars(?:e|ing)\b/i));
      grab(t.split(/(?<=[.])\s+(?=[A-Z][a-z`])/)[0], b.line);
      if (/:\W*$/.test(b.text)) for (let j = i + 1; j < doc.blocks.length && doc.blocks[j].indent > b.indent; j++) { const x = doc.blocks[j]; if (/^`?[A-Z][A-Z_]+`?\W*$/.test(x.text)) grab(x.text, x.line); }
    }
    return out;
  }
  function splitArgs(s) { return (s.match(/"[^"]*"|'[^']*'|\S+/g) || []); }

  const HARD = /\b(?:MUST|NEVER|SHALL|REQUIRED|STRICTLY|CRITICAL|MANDATORY|PROHIBITED|READ-ONLY)\b|\b(?:do not|don't|never|must|always|stop|abort|halt|refuse|only|required|non-negotiable|exactly)\b/i;
  const HEDGE = /\b(?:should|may|might|could|try to|if possible|where practical|where possible|ideally|when convenient|consider|optionally|prefer|as needed|if you like|unless|feel free|recommended|not required|usually|generally)\b/gi;
  const ORDER = /\b(?:before|after|first|then|instead of|rather than|over|into|from)\b|>/i;
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  function limits(s) { // numbers that act as a cap or a floor
    const out = [];
    for (const m of plain(s).matchAll(/\b(max(?:imum)?(?: of)?|at most|up to|limit(?::| of| to)?(?: maximum)?|exceed|more than|no more than|at least|min(?:imum)?(?: of)?|only|exactly|keep only the)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b|\b(\d+)\s+(max|total|maximum)\b|([≤≥]|<=|>=)\s*(\d+)/gi)) {
      const raw = (m[2] || m[3] || m[6]).toLowerCase(); out.push(NUM[raw] || +raw);
    }
    return out;
  }

  // ---------- the model ----------
  function build(given0) { // a file whose text is null is known to exist, but was not read (a picture, a font)
    const files = {}, names = new Set(), dirs = new Set();
    for (const p in given0) { names.add(p); if (typeof given0[p] === 'string') files[p] = given0[p]; let d = dir(p); while (d && !dirs.has(d)) { dirs.add(d); d = dir(d); } }
    const M = { files, names, dirs, skills: [], scripts: {}, templates: {}, exts: [], docs: {}, edges: [], things: new Map(), byId: new Map() };
    const picks = pickSkills(files);
    const extOf = p => { const m = p.match(/(?:^|\/)extensions\/([\w-]+)\//); return m ? m[1] : null; };
    for (const p of Object.keys(files)) {
      if (SCRIPT_RE.test(p)) M.scripts[p] = parseScript(p, files[p]);
      else if (/(?:^|\/)extension\.ya?ml$/.test(p)) {
        const x = { path: p, dir: dir(p), text: files[p], id: null, err: null, commands: [], hooks: [] };
        try { x.data = yaml.load(files[p]) || {}; } catch (e) { x.err = { message: String(e.reason || e.message).split('\n')[0], line: (e.mark ? e.mark.line : 0) + 1 }; x.data = {}; }
        const d = x.data; x.id = d.extension && d.extension.id || base(x.dir); x.name = d.extension && d.extension.name || x.id;
        for (const c of (d.provides && Array.isArray(d.provides.commands) ? d.provides.commands : [])) x.commands.push(c);
        for (const [ev, h] of Object.entries(d.hooks && typeof d.hooks === 'object' ? d.hooks : {})) for (const one of Array.isArray(h) ? h : [h]) if (one && one.command) x.hooks.push({ event: ev, command: String(one.command), optional: one.optional !== false, description: one.description || '', line: 1 + files[p].split('\n').findIndex(l => new RegExp('^\\s+' + esc(ev) + ':').test(l)) });
        M.exts.push(x);
      } else if (/(?:^|\/)templates\/[^/]+\.(md|json)$/.test(p) && !picks.has(p)) M.templates[base(p).replace(/\.\w+$/, '')] = p;
      else if (!picks.has(p)) M.docs[p] = true;
    }
    const given = {}, extDir = {}; // an extension's own list says what each command file is called
    for (const x of M.exts) { extDir[x.id] = x.dir; for (const c of x.commands) if (c && c.file && c.name) given[x.dir ? x.dir + '/' + c.file : c.file] = { name: String(c.name), ext: x.id }; }
    M.extDir = extDir;
    const extName = {}; for (const x of M.exts) for (const c of x.commands) if (c && c.name) extName[norm(c.name)] = x.id;
    for (const [p, k] of picks) {
      const doc = parseMd(files[p]); let id, group;
      const stem = base(p).replace(/\.md$/i, '');
      if (k.form === 'skill') { id = (doc.fm && typeof doc.fm.name === 'string' && doc.fm.name) || base(dir(p)) || 'skill'; const up = dir(dir(p)); group = extOf(p) || (up ? base(up) : 'skills'); if (/^\.?(skills|claude|agents)$/.test(group)) group = 'skills'; if (extName[norm(id)]) group = extName[norm(id)]; else if (/^speckit-[a-z]+$/.test(id)) group = 'core'; }
      else if (k.core) { id = 'speckit.' + stem; group = 'core'; }
      else if (given[p]) { id = given[p].name; group = given[p].ext; }
      else { id = (doc.fm && typeof doc.fm.name === 'string' && doc.fm.name) || stem; group = extOf(p) || (k.form === 'agent' ? 'agents' : 'commands'); }
      const s = { id, key: norm(id), path: p, form: k.form, group, doc, desc: doc.fm && typeof doc.fm.description === 'string' ? doc.fm.description : '', dir: dir(p) };
      s.short = id.replace(/^speckit[.-]/, '');
      M.skills.push(s); if (!M.byId.has(s.key)) M.byId.set(s.key, s);
    }
    // an installed extension keeps its command files beside the skills made from them: count each once
    const made = new Set(M.skills.filter(s => s.form === 'skill').map(s => s.key));
    M.skills = M.skills.filter(s => { const copy = s.form !== 'skill' && made.has(s.key) && /(?:^|\/)\.specify\/extensions\//.test(s.path); if (copy) { M.docs[s.path] = true; M.byId.set(s.key, M.skills.find(x => x.key === s.key && x.form === 'skill')); } return !copy; });
    const order = ['core'];
    const flow = ['constitution', 'specify', 'clarify', 'checklist', 'plan', 'tasks', 'analyze', 'implement', 'converge', 'intake', 'research', 'define', 'shape', 'decide', 'assess', 'fix', 'test'];
    const rank = s => { const i = flow.indexOf(s.short.split(/[.-]/).pop()); return i < 0 ? 99 : i; };
    M.skills.sort((a, b) => (order.indexOf(b.group) - order.indexOf(a.group)) || a.group.localeCompare(b.group) || (/^speckit/.test(a.id) && /^speckit/.test(b.id) ? rank(a) - rank(b) : 0) || a.id.localeCompare(b.id));
    M.family = M.skills.some(s => /^speckit[.-]/.test(s.id));

    // names for files: variables such as FEATURE_SPEC, and folders such as BUG_DIR
    const alias = {}, dirNs = {};
    for (const s of Object.values(M.scripts)) for (const [k, v] of Object.entries(s.aliases)) alias[k] = alias[k] || v;
    for (const s of M.skills) for (const L of s.doc.lines) {
      for (const m of L.matchAll(/`?([A-Z][A-Z_]{3,})`?\s*(?:=|to)\s*`?[^\s`]*?\/([\w-]+\.md)/g)) if (!/_DIR$|_CONTENT$/.test(m[1]) && (m[0].includes('=') || /\bset\s*$/i.test(L.slice(0, m.index)))) alias[m[1]] = alias[m[1]] || m[2];
      for (const m of L.matchAll(/([A-Z][A-Z_]*_DIR)\s*=\s*\.?[\w.]*\/([\w-]+)\/</g)) dirNs[m[1]] = m[2];
    }
    M.alias = alias;
    const groupNs = {}; // files that live in an extension's own folder
    for (const s of M.skills) for (const m of s.doc.lines.join('\n').matchAll(/(?:\.specify\/([\w-]+)\/(?:<[^>]+>|\*)|([A-Z]+_DIR))\/([\w-]+\.md)/g)) { const ns = m[1] || dirNs[m[2]]; if (ns) (groupNs[s.group] = groupNs[s.group] || {})[m[3]] = ns; }

    for (const s of M.skills) readSkill(M, s, alias, dirNs, groupNs[s.group] || {});
    for (const g of guides(M)) for (const r of g.names) if (r.ok && !M.edges.some(e => e.from === g.skill && e.to === r.ok)) M.edges.push({ from: g.skill, to: r.ok, kind: 'mentions', line: r.line, path: g.path, sure: true }); // named in the skill's own reference files
    // keep files that more than one skill touches, or that a skill writes
    const byThing = new Map();
    for (const e of M.edges) if (e.file) { if (!byThing.has(e.to)) byThing.set(e.to, []); byThing.get(e.to).push(e); }
    M.lonely = [];
    for (const [k, es] of byThing) {
      const who = new Set(es.map(e => e.from));
      if (who.size < 2 && !es.some(e => e.kind === 'writes' && !e.weak)) { M.lonely.push(...es); M.edges = M.edges.filter(e => e.to !== k || !e.file); }
    }
    for (const e of M.edges) if (e.file) thing(M, e.to, /\.(ya?ml|json)$/.test(e.to) ? 'config' : 'document', e.to);
    // hooks: an extension asks a skill to run another skill before or after it
    for (const x of M.exts) for (const h of x.hooks) {
      h.readers = M.skills.filter(s => s.hooks.has(h.event)).map(s => s.id);
      const t = M.byId.get(norm(h.command));
      for (const r of h.readers) M.edges.push({ from: r, to: 'hook:' + norm(h.command), kind: 'hook', path: x.path, line: h.line, sure: true, event: h.event, optional: h.optional, target: t ? t.id : null, note: h.description });
      thing(M, 'hook:' + norm(h.command), 'hook', t ? t.id : h.command);
    }
    return M;
  }
  function thing(M, key, type, label, path) { if (!M.things.has(key)) M.things.set(key, { key, type, label, path: path || null }); return M.things.get(key); }

  function resolveFile(M, ref, from, group) { // turn a path as written in a skill into a file in the set
    let r = ref.replace(/^["'`]|["'`]$/g, '').replace(/^\.\//, '').replace(/^\$\{?\w+\}?\//, '').replace(/^\{baseDir\}\//i, '');
    const tries = [r]; let d = from;
    const ext = r.match(/^\.specify\/extensions\/(.+)$/);
    if (ext) { const [id, ...rest] = ext[1].split('/'); if (id in M.extDir) tries.push((M.extDir[id] ? M.extDir[id] + '/' : '') + rest.join('/')); }
    if (ext) tries.push('extensions/' + ext[1]);
    if (/^\.specify\//.test(r)) tries.push(r.slice(9));
    for (const t of tries.slice()) { let u = d; while (true) { tries.push((u ? u + '/' : '') + t); if (!u) break; u = dir(u); } }
    for (const t of tries) { const c = clean(t); if (c && (c in M.files || M.names.has(c) || (/\/$/.test(t) && M.dirs.has(c)))) return c; }
    if (ext || /^\.specify\//.test(r)) { const tail = '/' + (ext ? 'extensions/' + ext[1] : r.slice(9)); for (const p in M.files) if (('/' + p).endsWith(tail)) return p; }
    return null;
  }
  const clean = p => { const o = []; for (const s of p.split('/')) { if (s === '..') o.pop(); else if (s !== '.' && s !== '') o.push(s); } return o.join('/'); };

  // A skill can be named in full ("principle-prove-it-works") or by the end of its name ("the prove-it-works principle skill").
  function named(M, name) {
    const k = norm(name), t = M.byId.get(k); if (t) return t;
    const m = k.length > 4 ? M.skills.filter(s => s.key.endsWith('-' + k)) : []; return new Set(m.map(s => s.key)).size === 1 ? m[0] : null;
  }
  function skillNames(M, L, fence) {
    const out = [];
    for (const m of L.matchAll(/(\bthe )?[`*"/]+([a-z][\w-]{2,})[`*"]+\s+(?:principle |playbook )?(skill|agent|subagent|command)\b|\b(?:skill|agent|subagent|command)\s+[`*"]([a-z][\w-]{2,})[`*"]/g)) {
      const name = m[2] || m[4], t = named(M, name);
      if (t) { if (M.byId.get(norm(name)) || m[3] === 'skill') out.push({ to: t, text: name, at: m.index }); }
      else if (m[1] && m[3] === 'skill' && !fence && !/^(?:name|skill-name|my-\w+|your-\w+|generic|foo|bar|example)$/.test(name)) out.push({ to: null, text: name, at: m.index });
    }
    return out;
  }
  function readSkill(M, s, alias, dirNs, ns) {
    const doc = s.doc, fm = doc.fm || {}, E = (to, kind, line, x) => M.edges.push({ from: s.id, to, kind, line, path: s.path, ...x });
    s.calls = []; s.refs = []; s.strays = []; s.fileRefs = []; s.handoffs = []; s.hooks = new Map(); s.badTokens = []; s.templates = new Map();
    const fmLine = re => { for (let i = 1; i <= Math.max(doc.fmEnd, 0); i++) if (re.test(doc.lines[i])) return i + 1; return 1; };
    // scripts named in the settings
    if (fm.scripts && typeof fm.scripts === 'object') for (const [v, cmd] of Object.entries(fm.scripts)) {
      const a = splitArgs(String(cmd)); if (!a.length) continue;
      s.calls.push({ variant: v, ref: a[0], args: a.slice(1), line: fmLine(new RegExp('^\\s+' + esc(v) + '\\s*:')), fm: true });
    }
    // scripts named in the text
    doc.lines.forEach((L, i) => {
      if (i <= doc.fmEnd) return;
      for (const m of L.matchAll(/(?<![\w/])((?:\.{0,2}[\w$\{\}.-]*\/)*[\w.-]+\.(?:sh|ps1|py|js|mjs|cjs|ts|rb))(?![\w/])((?:[ \t]+(?:"[^"]*"|'[^']*'|\[?--?[A-Za-z][\w-]*(?:[= ]<[^>]+>\]?)?\]?|<[^>`]+>|\[[^\]`]+\]|[\w./*=:-]+))*)/g)) {
        const ref = m[1], hit = resolveFile(M, ref, s.dir, s.group), own = /^(?:\.\/|\$\{?\w+\}?\/)?(?:scripts|\.specify)\//.test(ref);
        if (!hit && (!own || doc.fence[i] && /(?:^|[\s,])[a-z]+[ \t]+$/i.test(L.slice(0, m.index)) && !/(?:^|[\s;&|(])(?:ba|z|k)?sh\s+$|\b(?:python3?|node|ruby|deno|bun|npx|tsx|pwsh|powershell|run|exec|source|sudo|time|env|uv|chmod|cat)\s+$/i.test(L.slice(0, m.index)) || inNote(doc, i) || sample(L, m.index, m.index + m[0].length))) continue;
        const cmdish = doc.fence[i] || L.slice(0, m.index).lastIndexOf('`') >= 0;
        s.calls.push({ variant: /ps1$/.test(ref) ? 'ps' : /py$/.test(ref) ? 'py' : /js$/.test(ref) ? 'js' : 'sh', ref, args: cmdish ? splitArgs(m[2].split(/\s[|&;>]/)[0]) : [], line: i + 1 });
      }
    });
    for (const c of s.calls) {
      c.file = resolveFile(M, c.ref, s.dir, s.group);
      c.flags = uniq(c.args.map(a => a.replace(/^\[+/, '').replace(/[\]`,.;)]+$/, '').split('=')[0]).filter(a => /^--?[A-Za-z]/.test(a)));
      if (c.file) { E('script:' + stemKey(c.file), 'runs', c.line, { sure: true, script: c.file, flags: c.flags }); thing(M, 'script:' + stemKey(c.file), 'script', stemKey(c.file), c.file); }
      if (c.file && M.scripts[c.file]) for (const v of M.scripts[c.file].writes) if (alias[v]) E(alias[v], 'writes', c.line, { file: true, via: stemKey(c.file), lines: [c.line] });
      for (const a of c.args) if (/^[a-z][\w-]*-template$/.test(a)) s.templates.set(a, c.line);
      const sc = c.file && M.scripts[c.file]; if (sc) for (const t of sc.templates) if (!s.templates.has(t)) s.templates.set(t, c.line);
    }
    s.keys = keysWanted(doc);
    // handoffs
    if (Array.isArray(fm.handoffs)) fm.handoffs.forEach(h => {
      if (!h || typeof h !== 'object') return;
      const line = fmLine(new RegExp('agent:\\s*["\']?' + esc(String(h.agent || ''))));
      s.handoffs.push({ agent: String(h.agent || ''), label: String(h.label || ''), send: h.send === true, line });
      const t = M.byId.get(norm(h.agent)); if (t) E(t.id, 'handoff', line, { sure: true, label: h.label, send: h.send === true });
    });
    // mentions of other skills, hook lookups, links, templates
    const seen = new Set();
    doc.lines.forEach((L, i) => {
      if (i <= doc.fmEnd && !/^\s*(description|prompt)\s*:/.test(L)) return;
      for (const m of L.matchAll(/__SPECKIT_COMMAND_([A-Za-z0-9_-]*?)(__|(?=[^A-Za-z0-9_-]|$))/g)) {
        if (!m[2] || !/^[A-Z][A-Z0-9_-]*$/.test(m[1])) s.badTokens.push({ text: m[0], line: i + 1 });
        else s.refs.push({ to: 'speckit-' + norm(m[1]), text: m[0], line: i + 1 });
      }
      for (const m of L.matchAll(/(?<![\w.:/-])[/$](speckit[.-][a-z][\w.-]*[a-z])/g)) if (!/<|\{|\.\.\./.test(L.slice(m.index, m.index + m[0].length + 1))) s.refs.push({ to: norm(m[1]), text: m[0], line: i + 1 });
      for (const m of L.matchAll(/(?<![\w./])\/([a-z][\w-]*(?::[\w-]+)?)(?![\w/.])/g)) { const t = M.byId.get(norm(m[1])); if (t && t !== s && !/^speckit/.test(t.id)) s.refs.push({ to: t.key, text: m[0], line: i + 1 }); }
      for (const r of skillNames(M, L, doc.fence[i])) if (r.to !== s) { if (r.to) s.refs.push({ to: r.to.key, text: r.text, line: i + 1 }); else if (i > doc.fmEnd && !inNote(doc, i) && !sample(L, r.at, r.at + r.text.length)) s.strays.push({ name: r.text, line: i + 1 }); }
      for (const m of L.matchAll(/`?hooks\.([a-z][\w]*)`?/g)) if (!s.hooks.has(m[1])) s.hooks.set(m[1], i + 1);
      for (const m of L.matchAll(/\btemplates\/([\w-]+)\.md\b/g)) s.templates.set(m[1], i + 1);
      if (!doc.fence[i]) for (const m of L.matchAll(/`([a-z][\w-]*-template)`/g)) if (M.templates[m[1]] || /^speckit/.test(s.id)) s.templates.set(m[1], i + 1);
      if (!doc.fence[i]) for (const m of L.matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+?)(?:#[^)]*)?\)|`((?:\.\/)?(?:references?|assets|resources|scripts|examples?|docs|themes|core|templates|reference)\/[\w./-]+\.\w+)`/g)) {
        const ref = m[1] || m[2]; if (/^[<{$]|\{|<|^\.{3}$|\bpath\/to\/|(?:^|\/)(?:file|filename|your-\w+)\.\w+$|^\/.*\/$/.test(ref) || inNote(doc, i) || /`[^`]*$/.test(L.slice(0, m.index).replace(/`[^`]*`/g, '')) && m[1] || !/[./]/.test(ref) || /NNN|XXX|YYYY/.test(ref) || SCRIPT_RE.test(ref) || /\btemplates\/[\w-]+\.md$/.test(ref)) continue;
        if (!m[1] && sample(L, m.index, m.index + m[0].length)) continue;
        s.fileRefs.push({ ref, line: i + 1, file: resolveFile(M, ref, s.dir, s.group), link: !!m[1], maybe: MAYBE.test(L.slice(Math.max(0, m.index - 60), m.index)) || MAYBE2.test(L.slice(m.index + m[0].length, m.index + m[0].length + 60)) });
      }
    });
    for (const r of s.refs) { const t = M.byId.get(r.to); if (t && t !== s && !seen.has(t.id)) { seen.add(t.id); E(t.id, 'mentions', r.line, { sure: true }); } }
    for (const [t, line] of s.templates) if (M.templates[t]) { E('template:' + t, 'template', line, { sure: true }); thing(M, 'template:' + t, 'template', t, M.templates[t]); }
    for (const f of s.fileRefs) if (f.file && !M.skills.some(k => k.path === f.file)) { E('ref:' + f.file, 'refdoc', f.line, { sure: true }); thing(M, 'ref:' + f.file, 'reference', f.file, f.file); }
    const tools = fm['allowed-tools'] || fm.tools; s.tools = Array.isArray(tools) ? tools.map(String) : typeof tools === 'string' ? tools.split(/[,\s]+(?![^(]*\))/).filter(Boolean) : [];
    for (const t of s.tools) { E('tool:' + t, 'tool', fmLine(/^(allowed-tools|tools)\s*:/), { sure: true }); thing(M, 'tool:' + t, 'tool', t.split('/').pop()); }
    // documents read, written and protected, judged from the verb next to the name
    const found = [];
    const FILE = /(?<![\w@])((?:(?:\.{0,2}[\w-]*|<[^>\s]+>|\*{1,2}|[A-Z_]+_DIR)\/)*)([\w-]+\.(?:md|json|ya?ml|csv|txt)|(?:contracts|checklists)\/(?!\w))(?![\w-])|(?<![\w{$/])([A-Z][A-Z]*(?:_[A-Z]+)+|TASKS|SPEC|PLAN)(?![\w}/=]|\s*=)|\bthe (?:current |updated |existing )?(spec|plan|tasks|constitution|checklist) file\b/g;
    for (const q of sentences(doc)) for (const m of q.text.matchAll(FILE)) {
      let name = m[2], pre = m[1] || '';
      if (m[3]) { if (!alias[m[3]]) continue; name = alias[m[3]]; }
      if (m[4]) name = { spec: 'spec.md', plan: 'plan.md', tasks: 'tasks.md', constitution: 'constitution.md', checklist: 'checklists/requirements.md' }[m[4]]; if (m[4] && !doc.lines.some(L => L.includes(name))) continue;
      if (/^(README|CHANGELOG|LICENSE|CLAUDE|AGENTS|SKILL)\b/.test(name) || (/templates\/$/.test(pre))) continue;
      if (!m[3] && EXAMPLE.test(q.text.slice(Math.max(0, m.index - 90), m.index)) && !ns[name] && !/\b(?:spec|plan|tasks)\.md/.test(name)) continue;
      if ((q.text.slice(0, m.index).match(/"/g) || []).length % 2) continue; // inside a quoted sample
      const hit = !m[3] && !m[4] ? resolveFile(M, pre + name, s.dir, s.group) : null;
      if (hit && M.docs[hit]) continue;
      const par = pre.replace(/\/$/, '').split('/').pop();
      let key = name;
      if (dirNs[par]) key = dirNs[par] + '/' + name;
      else if (/^(checklists|contracts)$/.test(par)) key = par + '/' + name;
      else if (/^<|^\*$/.test(par) && /\.specify\/([\w-]+)\//.test(pre)) key = pre.match(/\.specify\/([\w-]+)\//)[1] + '/' + name;
      else if (!pre && ns[name]) key = ns[name] + '/' + name;
      const t = touch(q.text, m.index, m[0].length, q.lead);
      if (t.kind === 'mention') continue;
      found.push({ key, kind: { read: 'reads', write: 'writes', protect: 'protects' }[t.kind], weak: !!t.weak, line: q.line, optional: /\bif (?:it )?exists?\b|\boptional(?:ly)?\b|if present|\bIF EXISTS\b/i.test(q.text + ' ' + q.lead) });
    }
    for (const k of uniq(found.map(f => f.key))) {
      const of = found.filter(f => f.key === k), w = of.filter(f => f.kind === 'writes' && !f.weak), r = of.filter(f => f.kind === 'reads' && !f.weak), p = of.filter(f => f.kind === 'protects');
      const wk = of.filter(f => f.weak);
      if (w.length) E(k, 'writes', w[0].line, { file: true, lines: w.map(f => f.line) });
      if (r.length) E(k, 'reads', r[0].line, { file: true, lines: r.map(f => f.line), optional: r.every(f => f.optional) });
      if (p.length) E(k, 'protects', p[0].line, { file: true, lines: p.map(f => f.line) });
      if (!w.length && !r.length && !p.length && wk.length) E(k, wk[0].kind, wk[0].line, { file: true, weak: true, lines: wk.map(f => f.line), optional: wk.every(f => f.optional) });
    }
    judge(M, s, E);
  }
  // ---------- the project's own code, and what a skill checks against what ----------
  const CODE = /\b(?:code ?base|(?:application|source|existing|current|project|production|actual|suspected|the|your) code(?! block| fence| review| span| example| sample| agrees| (?:is )?written)|source files?|code changes?|code in scope|code paths?|implementation (?:against|matches|satisf)|(?:pull request|git) diff|the diff)\b/i;
  const MAKES = /\b(?:implement|write|writes|modify|edit|change|refactor|make|fix|generate|build|patch)\b/i, JUDGES = /\b(?:assess(?:es)?|verif(?:y|ies)|validates?|checks?|compares?|audits?|reviews?|inspects?|evaluates?|analy[sz]es?)\b/i, LOOKS = /\b(?:read|reads|search|scan|explore|locate|look|find|examine|map|understand)\b/i;
  const NOT = /\b(?:must not|not|never|don't|cannot|without|no|avoid|rather than|instead of|prohibited|wrong)\b/i;
  function judge(M, s, E) {
    const own = M.edges.filter(e => e.from === s.id && e.file), keys = uniq(own.map(e => e.to)).filter(k => /\.md$|\/$/.test(k)), code = { writes: [], checks: [], reads: [], protects: [] }, pairs = [];
    const named = t => keys.filter(k => { const n = k.replace(/\.md$|\/$/, '').split('/').pop(); return t.includes(k) || new RegExp(`\\b${esc(n).replace(/-/g, '[- ]')}\\b`, 'i').test(t) || n === 'spec' && /\bspecification\b/i.test(t); });
    const seen = [{ text: s.desc, line: Math.max(1, s.doc.lines.findIndex(L => /^description\s*:/.test(L)) + 1), top: true }, ...sentences(s.doc)];
    for (const q of seen) {
      const all = String(q.text || '').replace(/[*_]{2}/g, ''), out = NOT.test(String(q.lead || '').replace(/:\W*$/, '')) && /(?:not|never|prohibited|wrong)\W*$/i.test(String(q.lead || ''));
      for (const t of all.split(/(?<=[.;!?])\s+|\s+\u2014\s+/)) {
        if (!t || /[\u274c\ud83d]/.test(t.slice(0, 4)) || /"[^"]*$/.test(t.slice(0, Math.max(0, t.search(CODE))))) continue;
        const c = t.match(CODE), v = c && t.slice(0, c.index), against = t.match(/\b(?:against|relative to|satisf(?:y|ies)|matches)\b(.*)$/i), j = t.match(JUDGES);
        if (j && against && against.index > j.index && !NOT.test(t.slice(0, j.index)) && !out) {
          const L = t.slice(j.index, against.index), R = against[1].split(/,?\s+(?:then|so that|and (?:produce|write|append|report|record|update))\b/i)[0], what = CODE.test(L) || /\b(?:current|present) behaviou?r\b/i.test(L) && CODE.test(s.desc + s.doc.lines.join(' ')) ? ['code'] : named(L), vs = CODE.test(R) ? ['code'] : named(R);
          if ((what.length || vs[0] === 'code') && vs.length && !(what.length === vs.length && what.every(x => vs.includes(x)))) { pairs.push({ what, vs: vs.filter(x => !what.includes(x)), line: q.line, thing: what.length ? '' : L.replace(JUDGES, '').replace(/\(.*?\)/g, '').trim() }); if (what[0] === 'code') code.checks.push(q.line); else if (vs[0] === 'code') code.reads.push(q.line); continue; }
        }
        const x = t.match(/\b(?:consistency|coverage|alignment|conflicts?|contradictions?|cross-artifact)\b[^.]*?\b(?:across|between|among)\b(.*)$/i); if (x && !out && !NOT.test(t.slice(0, x.index)) && named(x[1]).length > 1) pairs.push({ what: named(x[1]), vs: [], line: q.line, thing: '' });
        if (q.top && /^\W*(?:execute|implement|build|run)\b.*\b(?:implementation plan|tasks)\b/i.test(t) && !/\bgenerat/i.test(t)) code.writes.push(q.line);
        if (!c) continue;
        const neg = out || NOT.test(v), last = [...v.matchAll(new RegExp(`${MAKES.source}|${JUDGES.source}|${LOOKS.source}`, 'gi'))].pop();
        if (!last || c.index - last.index > 70) continue;
        const before = v.slice(0, last.index);
        if (MAKES.test(last[0])) { if (!neg && (c.index - last.index > 44 || !/(?:^|[,;:]|\b(?:to|then|and|or|must|will|can|should|you|agent)\b)[\s*\-\d.]*$/i.test(before))) continue; }
        if (MAKES.test(last[0])) (neg ? code.protects : code.writes).push(q.line); else if (!neg) (JUDGES.test(last[0]) ? code.checks : code.reads).push(q.line);
      }
    }
    if (code.checks.length && !pairs.some(p => p.what[0] === 'code')) { code.reads.push(...code.checks); code.checks = []; } // looking at code is not yet checking it against something
    for (const k of ['writes', 'checks', 'reads', 'protects']) if (code[k].length && !(k === 'reads' && (code.checks.length || code.writes.length)) && !(k === 'protects' && code.writes.length)) { E('code', k, code[k][0], { lines: uniq(code[k]) }); if (k !== 'protects') thing(M, 'code', 'code', 'Your code'); }
    s.compares = []; for (const p of pairs) { const k = p.what.join() || p.thing, had = s.compares.find(x => (x.what.join() || x.thing) === k || p.what.length && x.what.length && p.what.every(y => x.what.includes(y))); if (had) { had.vs = uniq([...had.vs, ...p.vs]); had.lines.push(p.line); } else s.compares.push({ what: p.what, vs: p.vs, thing: p.thing, line: p.line, lines: [p.line] }); }
  }
  const stemKey = p => base(p).replace(/\.\w+$/, '').replace(/_/g, '-');

  // ---------- checks on one set ----------
  // level "proven": the thing pointed at is there or it is not. level "likely": depends on reading the wording.
  function check(M) {
    const C = new Map();
    const lone = !M.skills.some(s => /^speckit[.-](?:specify|plan|tasks|implement)$/.test(s.id)); // an add-on loaded without the framework it plugs into
    const away = r => lone && /^\.specify\/(?!extensions\/)/.test(r);
    const add = (key, ok, level, o) => { if (!ok && o.away) { ok = true; o.outside = true; } if (typeof o.fix === 'function') o.fix = ok ? null : o.fix(); const had = C.get(key); if (had && !had.ok) return; C.set(key, { key, ok, level, ...o }); };
    const ids = M.skills.map(s => s.id);
    for (const s of M.skills) {
      const d = s.doc, P = s.path + '|', at = { skill: s.id, path: s.path };
      const isSkill = s.form === 'skill', fm = d.fm || {};
      add(P + 'yaml', !d.fmErr, 'proven', { ...at, type: 'Settings block', line: d.fmErr ? d.fmErr.line : 1, title: 'The settings at the top cannot be read', why: d.fmErr ? `${d.fmErr.message}. The agent cannot load the name, description or scripts.` : '', what: 'The settings block at the top is valid YAML' });
      if (d.fmErr) continue;
      add(P + 'desc', !!s.desc.trim(), isSkill ? 'proven' : 'likely', { ...at, type: 'Settings block', line: 1, title: 'It has no description', why: 'The description is how the agent knows what this skill is for and when to pick it.', what: 'It has a description' });
      if (isSkill) {
        const n = fm.name; const okName = typeof n === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(n) && n.length <= 64;
        add(P + 'name', okName, 'proven', { ...at, type: 'Settings block', line: lineOf(d, /^name\s*:/), title: n ? `The name "${n}" is not allowed` : 'It has no name', why: 'The Agent Skills format needs a name of 1 to 64 lowercase letters, numbers and single hyphens.', what: 'The name follows the Agent Skills format' });
        if (okName && s.dir && !/^\.?$/.test(base(s.dir))) add(P + 'namedir', n === base(s.dir), 'proven', { ...at, type: 'Settings block', line: lineOf(d, /^name\s*:/), title: 'The name does not match its folder', why: `The Agent Skills format needs them to match. The name is "${n}" and the folder is "${base(s.dir)}".`, what: 'The name matches the folder' });
        if (s.desc) add(P + 'desclen', s.desc.length <= 1024, 'proven', { ...at, type: 'Settings block', line: lineOf(d, /^description\s*:/), title: 'The description is too long', why: `It has ${s.desc.length} characters. The Agent Skills format allows 1024.`, what: 'The description fits the size limit' });
      }
      add(P + 'fence', !d.openFence, 'proven', { ...at, type: 'Layout', line: d.openFence || 1, title: 'A code block is never closed', why: `The code block opened on line ${d.openFence} runs to the end of the file, so every instruction after it reads as sample text.`, what: 'Every code block is closed' });
      const hid = d.lines.findIndex(L => /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069]|\uDB40[\uDC00-\uDC7F]/.test(L));
      add(P + 'hidden', hid < 0, 'likely', { ...at, type: 'Security', line: hid + 1, title: 'It has hidden characters', why: 'Invisible or direction-changing characters can hide instructions from a person reading the file.', what: 'No hidden characters' });
      // script placeholder
      const uses = d.lines.findIndex((L, i) => i > d.fmEnd && L.includes('{SCRIPT}'));
      if (uses >= 0) add(P + 'script-slot', s.calls.some(c => c.fm), 'proven', { ...at, type: 'Script', line: uses + 1, title: '{SCRIPT} has nothing to run', why: 'The text says to run {SCRIPT}, but the settings block has no scripts entry to fill it. The agent would see the literal text {SCRIPT}.', what: '{SCRIPT} is filled from the settings block' });
      const slot = new Set();
      for (const c of s.calls) {
        const K = P + 'call|' + c.variant + '|' + (c.fm ? 'fm' : c.ref) + '|';
        const label = { sh: 'Bash', ps: 'PowerShell', py: 'Python', js: 'JavaScript' }[c.variant] || c.variant;
        add(K + 'file', !!c.file, 'proven', { ...at, type: 'Script', line: c.line, touches: ['script:' + stemKey(c.ref)], title: `${base(c.ref)} is not in this set`, why: `The ${label} call points to ${c.ref}, and no loaded file matches it. The run fails with "file not found".`, what: `${label}: ${base(c.ref)} exists`, away: away(c.ref), fix: () => near(base(c.ref), Object.keys(M.scripts).map(base)) });
        const sc = c.file && M.scripts[c.file]; if (!sc) continue;
        let odd = false; // one wrong option explains the missing values, so report it once
        for (const f of c.flags) {
          if (!sc.flags.size) break;
          const all = [...sc.flags.keys()];
          const ok = sc.lang === 'ps' ? all.some(a => a.toLowerCase() === f.toLowerCase()) || all.filter(a => a.toLowerCase().startsWith(f.toLowerCase())).length === 1 : sc.flags.has(f) || /^(--help|-h)$/.test(f);
          if (!ok) odd = true;
          add(K + 'flag|' + f, ok, sc.strict ? 'proven' : 'likely', { ...at, type: 'Script option', line: c.line, touches: ['script:' + stemKey(c.file)], title: `${base(c.file)} has no option ${f}`, why: sc.strict ? `The ${label} script refuses options it does not know, so it stops before doing anything.` : `The ${label} script never looks for this option, so it is ignored.`, what: `${label}: ${base(c.file)} accepts ${f}`, fix: () => near(f, all) });
        }
        if (s.keys.size && (c.fm || s.calls.every(x => !x.fm))) {
          const json = [...sc.flags.keys()].find(f => /^--?json$/i.test(f));
          const asks = !json || c.flags.some(f => f.toLowerCase() === json.toLowerCase());
          if (json && (asks || !odd)) add(K + 'json', c.flags.some(f => f.toLowerCase() === json.toLowerCase()), 'proven', { ...at, type: 'Script option', line: c.line, touches: ['script:' + stemKey(c.file)], title: `The ${label} call no longer asks for JSON`, why: `The skill reads named values from the script's JSON. Without ${json} the script prints plain text instead.`, what: `${label}: the call asks for JSON`, fix: json });
          const got = keysFor(sc, new Set(c.flags));
          if (got && asks) for (const [k, line] of s.keys) add(K + 'key|' + k, got.has(k), 'proven', { ...at, type: 'Script result', line, touches: ['script:' + stemKey(c.file)], title: `The script never returns ${k}`, why: `The skill waits for ${k}, but ${base(c.file)} called this way returns ${[...got.keys()].join(', ')}.`, what: `${label}: ${base(c.file)} returns ${k}`, fix: () => near(k, [...got.keys()]) });
        }
        if (c.fm) slot.add(c.variant);
      }
      const fmc = s.calls.filter(c => c.fm);
      if (fmc.length > 1) {
        const flat = c => c.flags.map(f => f.replace(/^-+/, '').replace(/-/g, '').toLowerCase()).sort().join(' ');
        for (const c of fmc.slice(1)) add(P + 'variant|' + c.variant, flat(c) === flat(fmc[0]) && stemKey(c.ref) === stemKey(fmc[0].ref), 'likely', { ...at, type: 'Script', line: c.line, title: 'The script lines no longer match each other', why: `The ${fmc[0].variant} and ${c.variant} lines run different scripts or options, so the skill behaves differently on each system.`, what: `The ${fmc[0].variant} and ${c.variant} script lines match` });
      }
      for (const h of s.handoffs) add(P + 'handoff|' + norm(h.agent), M.byId.has(norm(h.agent)) || (s.form === 'agent' && /^(?:agent|ask|edit|plan)$/i.test(h.agent)), 'proven', { ...at, type: 'Handoff', line: h.line, title: `It hands off to ${h.agent || 'nothing'}, which does not exist`, why: `The "${h.label}" button would call a skill that is not in this set.`, what: `Hands off to ${h.agent}`, away: lone && /^speckit/.test(h.agent), touches: [h.agent], fix: () => near(h.agent, ids) });
      for (const r of s.refs) add(P + 'ref|' + r.to, M.byId.has(r.to), 'proven', { ...at, type: 'Skill name', line: r.line, title: `It names ${r.text}, which does not exist`, why: 'No loaded skill has that name, so the agent is sent to a command it cannot run.', what: `Names ${r.text}`, away: lone, touches: [r.to], fix: () => near(r.to, M.skills.map(k => k.key)) });
      for (const r of s.strays) add(P + 'stray|' + r.name, false, 'likely', { ...at, type: 'Skill name', line: r.line, title: `It names the skill ${r.name}, which is not in this set`, why: 'It works only where that skill comes from somewhere else, such as the agent itself or another plugin. If it does not, the agent has nothing to load and may skip the step or make it up.', what: '', fix: () => near(r.name, M.skills.map(k => k.id)) });
      for (const t of s.badTokens) add(P + 'token|' + t.text, false, 'proven', { ...at, type: 'Skill name', line: t.line, title: `${t.text} is misspelled`, why: 'Spec Kit only swaps names written as __SPECKIT_COMMAND_NAME__ in capitals. This one stays in the text as is.', what: '' });
      for (const [t, line] of s.templates) add(P + 'template|' + t, !!M.templates[t], 'proven', { ...at, type: 'Template', line, title: `The template ${t} is not in this set`, why: 'The skill or its script asks for this template by name and it cannot be found.', what: `Template ${t} exists`, touches: ['template:' + t], fix: () => near(t, Object.keys(M.templates)) });
      for (const f of s.fileRefs) add(P + 'fileref|' + f.ref, !!f.file, !f.maybe && (f.link || /^(references?|assets|scripts)\//.test(f.ref)) ? 'proven' : 'likely', { ...at, type: 'File', line: f.line, title: `${f.ref} is not in this set`, why: 'The skill tells the agent to open this file, and no loaded file matches it.', what: `File ${f.ref} exists`, fix: () => near(base(f.ref), Object.keys(M.files).map(base)) });
      // steps and sections named in the text
      for (const q of stepRefs(d)) if (q.of) { const o = named(M, q.of); if (o) add(P + 'step|' + o.key + '|' + q.n, o.doc.steps.some(x => x.n === q.n), 'proven', { ...at, type: 'Step', line: q.line, touches: [o.id], title: `It says "step ${q.n}" of ${o.id}, and ${o.id} has no step ${q.n}`, why: 'The agent is told to go to a step that is not there.', what: `${o.id} has step ${q.n}` }); } else add(P + 'step|' + q.n, d.steps.some(x => x.n === q.n), 'proven', { ...at, type: 'Step', line: q.line, title: `It says "step ${q.n}", and there is no step ${q.n}`, why: 'The agent is told to go to a step that is not there.', what: `Step ${q.n} exists` });
      for (const q of sectionRefs(d)) add(P + 'section|' + q.title, q.ok, 'proven', { ...at, type: 'Section', line: q.line, title: `It points to the section "${q.title}", which is not there`, why: 'The agent is told to follow a section that is missing or renamed.', what: `Section "${q.title}" exists`, fix: () => near(q.title, d.headings.map(h => h.title)) });
      // sections of the template that the skill fills in
      for (const [t] of s.templates) if (M.templates[t]) for (const h of templateHeads(M, t)) if (d.lines.some((L, i) => i > d.fmEnd && !/^#/.test(L) && L.includes(h))) add(P + 'tsec|' + t + '|' + h, true, 'likely', { ...at, type: 'Template', line: lineOf(d, new RegExp(esc(h))), what: `Template ${t} has the section "${h}"`, title: `The template no longer has "${h}"`, why: `The skill tells the agent to fill "${h}", but ${t} has no such section.`, touches: ['template:' + t], tpl: t, head: h });
    }
    for (const x of guides(M)) {
      const P = x.path + '|', at = { skill: x.skill, path: x.path };
      for (const f of x.links) add(P + 'fileref|' + f.ref, f.ok, 'proven', { ...at, type: 'File', line: f.line, title: `${f.ref} is not in this set`, why: 'This file sends the agent to another file, and no loaded file matches it.', what: `${base(x.path)} links to ${f.ref}`, fix: () => near(base(f.ref), Object.keys(M.files).map(base)) });
      for (const r of x.names) add(P + (r.ok ? 'ref|' : 'stray|') + r.name, r.ok, r.ok ? 'proven' : 'likely', { ...at, type: 'Skill name', line: r.line, touches: r.ok ? [r.ok] : [], title: `It names the skill ${r.name}, which is not in this set`, why: 'It works only where that skill comes from somewhere else, such as the agent itself or another plugin. If it does not, the agent has nothing to load and may skip the step or make it up.', what: `${base(x.path)} names ${r.name}` });
    }
    const count = Object.create(null); for (const s of M.skills) (count[s.key] = count[s.key] || []).push(s);
    for (const [k, v] of Object.entries(count)) { // the same skill kept once per agent folder, or in a test folder, is a copy and not a clash
      const place = p => (p.match(/^(.*?)(?:^|\/)\.(?:claude|github|agents|cursor|gemini|codex|opencode|grok|copilot)\//) || [, null])[1] !== null ? p.match(/\.(?:claude|github|agents|cursor|gemini|codex|opencode|grok|copilot)\//)[0] : dir(dir(p));
      const same = v.filter((x, i) => v.some((y, j) => i !== j && x.form === y.form && place(x.path) === place(y.path)));
      add('dup|' + k, same.length < 2, 'proven', { skill: v[0].id, path: v[v.length - 1].path, line: 1, type: 'Skill name', title: `Two skills are both called ${v[0].id}`, why: `${same.map(x => x.path).join(' and ')} share a name in the same place, so one hides the other.`, what: `${v[0].id} is a unique name` });
    }
    for (const x of M.exts) {
      const at = { path: x.path, skill: null }, P = x.path + '|';
      add(P + 'yaml', !x.err, 'proven', { ...at, type: 'Extension file', line: x.err ? x.err.line : 1, title: 'The extension file cannot be read', why: x.err ? x.err.message : '', what: `${x.id}: extension.yml is valid` });
      for (const c of x.commands) { const f = x.dir + '/' + c.file; const line = lineOf({ lines: x.text.split('\n') }, new RegExp(esc(String(c.file)))); add(P + 'cmd|' + c.name, f in M.files, 'proven', { ...at, type: 'Extension file', line, title: `${c.name} points to a missing file`, why: `${c.file} is listed but not in this set.`, what: `${x.id}: ${c.name} has its file` }); }
      for (const h of x.hooks) {
        add(P + 'hook|' + h.event + '|cmd', M.byId.has(norm(h.command)), 'proven', { ...at, type: 'Hook', line: h.line, title: `The ${h.event} hook calls ${h.command}, which does not exist`, why: 'The core skill would try to run a command that is not there.', what: `${h.event} calls ${h.command}`, touches: h.readers, fix: () => near(h.command, ids) });
        add(P + 'hook|' + h.event + '|read', h.readers.length > 0, 'proven', { ...at, type: 'Hook', line: h.line, title: `Nothing listens for ${h.event}`, why: `${x.name} registers ${h.command} here, but no skill looks up hooks.${h.event}, so it never runs.`, what: `${h.event} is looked up by ${h.readers.join(', ')}`, away: lone, touches: ['hook:' + norm(h.command)] });
      }
    }
    // plugin files, hooks and tool servers around the skills
    const CT = more()[2], L = CT.layers(M), sk = p => (M.skills.find(s => s.path === p) || {}).id || null;
    for (const f of L.faults) add(`control|${f.path}|${f.title}`, false, f.level, { skill: sk(f.path), path: f.path, line: f.line, type: f.type, title: f.title, why: f.why, fix: f.fix });
    for (const h of L.hooks) for (const f of h.run) if (f.file) add(`hookfile|${h.path}|${h.ev}|${h.matcher}|${f.ref}`, true, 'proven', { skill: h.skill || null, path: h.path, line: h.line, type: 'Hook', what: `The ${h.ev} hook finds ${f.ref}` });
    return C;
  }
  // Text files that sit in a skill's own folder and hold instructions for it, such as references and playbooks.
  function guides(M) {
    if (M._guides) return M._guides; const out = M._guides = [];
    for (const p of Object.keys(M.docs)) {
      const t = M.files[p]; if (t == null || !/\.mdx?$/i.test(p) || /(?:^|\/)(?:assets|examples?|tests?|evals?|fixtures?|templates?|README|CHANGELOG|LICENSE)(?:[\/.]|$)/i.test(p)) continue;
      const own = M.skills.filter(s => s.form === 'skill' && s.dir && p.startsWith(s.dir + '/')).sort((a, b) => b.dir.length - a.dir.length)[0]; if (!own) continue;
      const g = { path: p, skill: own.id, links: [], names: [] }, here = dir(p); let open = '';
      t.split('\n').forEach((L, i) => {
        const f = L.match(/^\s*(?:[-*+]\s+|\d+\.\s+)?(`{3,}|~{3,})/); if (f) { open = open ? (f[1].startsWith(open) ? '' : open) : f[1]; return; } if (open) return;
        const bare = L.replace(/(`+)[^`]*\1/g, x => ' '.repeat(x.length));
        for (const m of bare.matchAll(/\]\((?!https?:|#|mailto:|\/)([^)\s#]+)(?:#[^)]*)?\)/g)) { const ref = m[1]; if (!/[./]/.test(ref) || /[<{$*]|\.{3}|\bpath\/to\/|\?:/.test(ref)) continue; const to = tidyPath(here + '/' + decodeSafe(ref)).replace(/\/$/, ''); g.links.push({ ref, line: i + 1, to, ok: M.names.has(to) || M.dirs.has(to) || to === '' }); }
        for (const r of skillNames(M, L, false)) if (r.to !== own && !(!r.to && sample(L, r.at, r.at + r.text.length))) g.names.push({ name: r.text, line: i + 1, ok: r.to ? r.to.id : null });
      });
      out.push(g);
    }
    return out;
  }
  const decodeSafe = x => { try { return decodeURIComponent(x); } catch (e) { return x; } };
  const tidyPath = p => { const o = []; for (const x of p.split('/')) if (x === '..') o.pop(); else if (x && x !== '.') o.push(x); return o.join('/'); };
  function stepRefs(d) {
    if (d._steps) return d._steps; const out = d._steps = [];
    for (const q of sentences(d)) for (const m of q.text.matchAll(/\b[Ss]teps?\s+(\d+)(?:\s*(?:-|–|to|and|,)\s*(\d+))?/g)) { if (+m[1] === 0 || /\bfunction\b|\bflow\b|\w\.md\b/i.test(q.text.slice(Math.max(0, m.index - 70), m.index)) || /\b(?:per|in|see|from|of) (?:the )?[A-Z]\w+ $/.test(q.text.slice(0, m.index)) || (/^\W*step\s+\d+\s*(?:[:.)*]|[-\u2013\u2014])/i.test(q.text) && m.index < 4)) continue; if (/["`\u201c][^"`\u201d]*$/.test(q.text.slice(0, m.index).replace(/"[^"]*"|`[^`]*`|\u201c[^\u201d]*\u201d/g, ''))) continue; const of = (q.text.slice(m.index + m[0].length).match(/^[^.;]{0,60}?\b(?:of|in|from) the [`*"]*([a-z][\w-]{2,})[`*"]+ (?:[a-z]+ )?(?:skill|agent|command|playbook)\b/) || [])[1]; out.push({ n: +m[1], line: q.line, text: q.text, of }); if (m[2]) out.push({ n: +m[2], line: q.line, text: q.text, of }); }
    return out;
  }
  const bare = t => plain(t).replace(/^\d+[.)]\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  function sectionRefs(d) {
    if (d._secs) return d._secs; const have = new Set(d.headings.map(h => bare(h.title))), out = new Map();
    const T = '([A-Z][\\w&\'/-]*(?:[ -](?:[A-Z&][\\w&\'/-]*|of|and|for|to|the|in|When|with)){0,6})';
    const pats = [new RegExp('\\bsee (?:the )?[`*"]*' + T + '[`*"]* (?:section )?(?:below|above)\\b', 'g'), new RegExp('\\b(?:skip|proceed|proceeding|continue|go|return|jump)(?: ahead| back)? to the [`*"]*' + T, 'g'), new RegExp('\\b(?:rules|steps|guidance|format|process|table) in (?:the )?[`*"]*' + T + '[`*"]* (?:section )?(?:below|above)\\b', 'g'), new RegExp('\\bin the ' + T + ' above\\b', 'g'), new RegExp('\\((?:see|per) [`*"]*' + T + '[`*"]* below', 'g')];
    const all = d.lines.map((L, i) => ({ text: L, line: i + 1 })).filter(q => q.line > d.fmEnd + 1);
    for (const q of all) for (const re of pats) for (const m of q.text.matchAll(re)) {
      let t = m[1].replace(/\s+(?:section|and|of|for|to|the|in|with)$/i, '').replace(/ section$/i, '');
      if (/^(Step|HookExecutor)\b/.test(t)) continue;
      const hit = [...have].find(h => h === t || h.startsWith(t + ' ') || h.startsWith(t + ':') || t.startsWith(h + ' '));
      const k = hit || t; if (!out.has(k)) out.set(k, { title: k, line: q.line, ok: !!hit });
    }
    return (d._secs = [...out.values()]);
  }
  function templateHeads(M, t) {
    M._th = M._th || {}; if (M._th[t]) return M._th[t];
    const d = parseMd(M.files[M.templates[t]]);
    return (M._th[t] = uniq(d.headings.map(h => h.title.replace(/\s*[*_]\(.*$/, '').replace(/\s*\[.*$/, '').replace(/\s*[-(:].*$/, '').trim()).filter(h => /\s/.test(h) && h.length > 7)));
  }

  // ---------- compare before and after ----------
  function compare(before, after) {
    const A = build(before), B = build(after), ca = check(A), cb = check(B);
    const out = { before: A, after: B, breaks: [], risks: [], held: [], old: [], changed: [], touched: new Set() };
    out.changed = uniq([...Object.keys(before), ...Object.keys(after)]).filter(p => before[p] !== after[p]);
    const put = f => { (f.level === 'proven' ? out.breaks : out.risks).push(f); };
    for (const [k, c] of cb) {
      const p = ca.get(k);
      if (c.ok) { if (p && p.ok) out.held.push(c); }
      else if (p && !p.ok) out.old.push(c);
      else put(c);
    }
    // the same fault on several platform lines is one finding
    out.breaks = merge(out.breaks); out.risks = merge(out.risks);
    if (!out.changed.length) return finish(out);

    const pathsA = new Map(A.skills.map(s => [s.path, s])), pathsB = new Map(B.skills.map(s => [s.path, s]));
    for (const [p, s] of pathsA) if (!pathsB.has(p)) {
      const users = A.edges.filter(e => e.to === s.id && e.from !== s.id).map(e => e.from);
      if (!(p in after) || true) out.risks.push({ key: 'gone|' + p, level: 'likely', type: 'Skill', skill: s.id, path: p, line: 1, title: `${s.id} is gone`, why: users.length ? `Used by ${uniq(users).join(', ')}.` : 'Nothing else in this set names it.', touches: uniq(users) });
    }
    // template sections that a skill still asks for
    for (const [k, c] of ca) if (c.ok && c.tpl && c.head && !cb.has(k)) {
      const s = pathsB.get(c.path); if (!s || !B.templates[c.tpl]) continue;
      if (s.doc.lines.some((L, i) => i > s.doc.fmEnd && L.includes(c.head))) out.risks.push({ ...c, key: 'lost|' + k, ok: false });
    }
    // files that lost the skill that makes them
    const writers = (M, k) => uniq(M.edges.filter(e => e.to === k && e.kind === 'writes').map(e => e.from));
    const readers = (M, k) => uniq(M.edges.filter(e => e.to === k && e.kind === 'reads').map(e => e.from));
    for (const k of uniq(A.edges.filter(e => e.file).map(e => e.to))) {
      const wa = writers(A, k), wb = uniq([...writers(B, k), ...B.lonely.filter(e => e.to === k && e.kind === 'writes').map(e => e.from)]), rb = readers(B, k).filter(r => !wb.includes(r));
      const lost = wa.filter(w => !wb.includes(w));
      if (!lost.length || !rb.length) continue;
      const src = A.edges.find(e => e.to === k && e.kind === 'writes' && e.from === lost[0]);
      // clarify and others only edit a file; what matters is losing the one that first makes it
      const maker = wa.map(id => A.skills.findIndex(s => s.id === id)).sort((x, y) => x - y)[0];
      const lostMaker = lost.includes(A.skills[maker].id);
      if (wb.length && !lostMaker) continue;
      out.risks.push({ key: 'maker|' + k, level: 'likely', type: 'File', skill: lost[0], path: src.path, line: src.line, title: `Nothing makes ${k} any more`.replace('Nothing', wb.length ? lost[0] + ' no longer' : 'Nothing').replace('no longer makes', 'no longer makes').replace(' any more', wb.length ? '' : ' any more'), why: `${lost.join(', ')} used to write it. Still read by ${rb.join(', ')}.`, touches: [k, ...rb], was: src.line });
    }
    // a new input that nothing creates
    const known = new Set([...A.edges, ...A.lonely].filter(e => e.file).map(e => e.from + '|' + e.to));
    for (const e of [...B.edges, ...B.lonely]) if (e.file && e.kind === 'reads' && !e.optional && !e.weak && /\.md$/.test(e.to) && !known.has(e.from + '|' + e.to) && !writers(B, e.to).length && !B.lonely.some(x => x.to === e.to && x.kind === 'writes')) out.risks.push({ key: 'input|' + e.from + e.to, level: 'likely', type: 'File', skill: e.from, path: e.path, line: e.line, title: `It now needs ${e.to}, and nothing here makes it`, why: 'No skill in this set writes that file. Add the skill or template that makes it, or say what to do when it is missing.', touches: [e.to] });

    for (const [p, s] of pathsB) {
      const o = pathsA.get(p); if (!o || before[p] === after[p]) continue;
      wording(out, A, B, o, s);
    }
    for (const [p, s] of pathsB) { const o = pathsA.get(p); if (!o || before[p] === after[p]) continue; // a comparison that lost a side
      const label = k => k === 'code' ? 'your code' : k, all = new Set(s.compares.flatMap(c => [...c.what, ...c.vs]));
      for (const c of o.compares) { const lost = [...c.what, ...c.vs].filter(k => !all.has(k)); if (lost.length) out.risks.push({ key: 'compare|' + p + lost.join(), level: 'likely', type: 'What it checks', skill: s.id, path: p, line: Math.min(c.line, s.doc.lines.length), touches: lost, title: s.compares.length ? `It no longer checks ${lost.map(label).join(', ')}` : `It no longer checks ${c.what.map(label).join(', ') || c.thing}${c.vs.length ? ' against ' + c.vs.map(label).join(', ') : ''}`, why: 'That comparison was part of the work of this skill, and the new wording does not ask for it.' }); }
    }
    // a control that got looser, or new code and new reach
    if (out.changed.some(p => /\.json$|\.md$|\.ya?ml$/i.test(p))) for (const x of more()[3].delta(A, B, { parts, rulesIn }, new Set(out.changed))) if (/^(?:looser|new)/.test(x.lean || '') && x.cat !== 'Add-on hook' && !x.code) { const word = { added: 'New', removed: 'Gone', changed: 'Changed' }[x.how] || 'Changed'; out.risks.push({ key: 'lean|' + x.cat + x.path + x.name + x.how, level: 'likely', type: 'Control', skill: x.of || null, path: x.path, line: x.how === 'removed' ? 1 : x.line, title: `${word}: ${x.cat.toLowerCase()}, ${x.name}`, why: `${x.lean === 'looser' ? 'Less control. ' : ''}${x.means}` }); }
    // something only some agents know, that was not in the skill before
    const [AG, FR] = more(); for (const [p, s] of pathsB) if (before[p] !== after[p]) {
      const o = pathsA.get(p), had = new Set(A.skills.flatMap(x => AG.uses(x).map(u => u.id))), at = { level: 'likely', skill: s.id, path: p };
      for (const u of AG.uses(s)) if (!had.has(u.id)) { had.add(u.id); if (o) out.risks.push({ ...at, key: 'agent|' + p + u.id, type: 'Agents', line: u.line, title: `${u.what} does not work in every agent`, why: `${AG.say(u.id)} Elsewhere: ${u.miss} ${u.fix}` }); }
      for (const b of FR.strayBlanks(A, B, o, s)) out.risks.push({ ...at, key: 'blank|' + p + b.token, type: 'Blank', line: b.lines[0], title: `Nothing fills in ${b.token}`, why: 'It looks like a blank this skill already uses, spelled in another way.', fix: b.near });
    }
    shapes(out, before, after, A, B);
    out.risks = merge(out.risks);
    return finish(out);
  }
  function merge(list) {
    const m = new Map();
    for (const f of list) {
      const k = [f.path, f.type, f.title.replace(/^(The )?(\w+) call/, '$1call').replace(/[\w.-]+\.(sh|ps1|py)/g, 'script').replace(/--?[\w-]+$/, x => x.replace(/-/g, '').toLowerCase())].join('|');
      const h = m.get(k); if (h) { h.also = (h.also || 1) + 1; h.lines = uniq([...(h.lines || [h.line]), f.line]); h.keys = [...(h.keys || [h.key]), f.key]; } else m.set(k, { ...f });
    }
    return [...m.values()];
  }
  function finish(out) {
    for (const f of [...out.breaks, ...out.risks]) { if (f.skill) out.touched.add(f.skill); for (const t of f.touches || []) out.touched.add(t); }
    const byId = new Map(out.after.skills.map(s => [s.path, s.id]));
    // who depends on the files that changed, broken or not
    const reach = new Map();
    for (const p of out.changed) {
      const id = byId.get(p);
      const keys = id ? [id] : Object.keys(out.after.scripts).includes(p) ? ['script:' + stemKey(p)] : ['template:' + base(p).replace(/\.\w+$/, ''), 'ref:' + p];
      const M = out.after, made = id ? M.edges.filter(e => e.from === id && e.kind === 'writes').map(e => e.to) : [];
      for (const e of M.edges) if (keys.includes(e.to) && e.from !== id) reach.set(e.from, (reach.get(e.from) || []).concat(e)); else if (made.includes(e.to) && e.from !== id && e.kind === 'reads') reach.set(e.from, (reach.get(e.from) || []).concat(e));
      const x = M.exts.find(x => x.path === p); if (x) for (const h of x.hooks) for (const r of h.readers) reach.set(r, (reach.get(r) || []).concat({ kind: 'hook', to: h.command, event: h.event }));
    }
    out.reach = reach;
    // what was added, removed or altered, worked out when someone asks for it
    let D = null; Object.defineProperty(out, 'delta', { enumerable: true, get: () => D || (D = more()[3].delta(out.before, out.after, { parts, rulesIn }, new Set(out.changed))) });
    out.verdict = out.breaks.length ? 'breaks' : out.risks.length ? 'check' : 'holds';
    return out;
  }
  // rules, limits, step numbers, inputs: what changed in the wording of one skill
  function wording(out, A, B, o, s) {
    const a = o.doc, b = s.doc, at = { skill: s.id, path: s.path, level: 'likely' };
    const add = f => out.risks.push({ ...at, ...f });
    if (b.fmErr) return;
    if (o.desc && s.desc && o.desc !== s.desc && similar(o.desc, s.desc) < 0.4) add({ key: 'desc|' + s.path, type: 'Description', line: lineOf(b, /^description\s*:/), title: 'The description says something different now', why: 'Agents pick a skill by its description, so this can change when the skill is used.', was: o.desc });
    const inp = d => d.lines.some((L, i) => i > d.fmEnd && /\$ARGUMENTS|\{ARGS\}|\$\d\b/.test(L));
    if (inp(a) && !inp(b)) add({ key: 'args|' + s.path, type: 'Input', line: 1, title: 'It no longer shows what the user typed', why: 'The $ARGUMENTS slot is gone. What the user types after the command has no set place in the instructions.' });
    const ha = new Set(o.handoffs.map(h => norm(h.agent))), hb = new Set(s.handoffs.map(h => norm(h.agent)));
    for (const h of o.handoffs) if (!hb.has(norm(h.agent)) && B.byId.has(norm(h.agent))) add({ key: 'hand|' + s.path + h.agent, type: 'Handoff', line: 1, title: `The handoff to ${h.agent} is gone`, why: `The "${h.label}" next step no longer appears when this skill ends.`, touches: [h.agent], was: h.label });
    for (const h of s.handoffs) { const p = o.handoffs.find(x => norm(x.agent) === norm(h.agent)); if (p && !p.send && h.send) add({ key: 'send|' + s.path + h.agent, type: 'Handoff', line: h.line, title: `The handoff to ${h.agent} now sends itself`, why: 'send: true submits the next prompt without waiting for the user.', touches: [h.agent] }); }
    // calls and options that were dropped
    for (const c of o.calls) {
      const n = s.calls.find(x => x.variant === c.variant && (x.fm ? c.fm : stemKey(x.ref) === stemKey(c.ref)));
      if (!n) { if (!s.calls.some(x => stemKey(x.ref) === stemKey(c.ref) && x.variant === c.variant)) add({ key: 'nocall|' + s.path + c.variant + stemKey(c.ref), type: 'Script', line: 1, title: c.fm ? `The ${c.variant} script line is gone` : `It no longer runs ${base(c.ref)}`, why: c.fm ? 'Spec Kit falls back to another script type, which may not run on that system.' : 'Whatever that script checked or prepared no longer happens.', touches: ['script:' + stemKey(c.ref)] }); continue; }
      if (stemKey(n.ref) !== stemKey(c.ref) || !n.file) continue;
      for (const f of c.flags) if (!n.flags.includes(f) && !/^--?json$/i.test(f)) {
        if (n.flags.some(x => near(x, [f]))) continue; // a typo is already a proven break
        const help = A.scripts[c.file] && A.scripts[c.file].help[f];
        add({ key: 'dropflag|' + s.path + c.variant + f, type: 'Script option', line: n.line, title: `It no longer passes ${f}`, why: help ? `That option is there to: ${help.charAt(0).toLowerCase() + help.slice(1)}.` : `${base(c.ref)} now runs without it.`, touches: ['script:' + stemKey(c.ref)] });
      }
    }
    const slotA = a.lines.some((L, i) => i > a.fmEnd && L.includes('{SCRIPT}')), slotB = b.lines.some((L, i) => i > b.fmEnd && L.includes('{SCRIPT}'));
    if (slotA && !slotB && s.calls.some(c => c.fm)) add({ key: 'unrun|' + s.path, type: 'Script', line: s.calls[0].line, title: 'The script is listed but never run', why: 'No line says to run {SCRIPT} any more, so its checks and values never reach the agent.', touches: ['script:' + stemKey(s.calls[0].ref)] });
    // steps that a pointer used to reach
    const sent = new Set();
    for (const r of stepRefs(a)) {
      if (sent.has(r.n)) continue; const same = stepRefs(b).find(q => q.n === r.n && similar(q.text, r.text) > 0.75); if (!same) continue;
      const ta = a.steps.filter(x => x.n === r.n), tb = b.steps.filter(x => x.n === r.n); if (!ta.length || !tb.length) continue;
      if (ta.some(x => tb.some(y => similar(head(x.title), head(y.title)) > 0.4))) continue;
      const moved = b.steps.find(y => ta.some(x => similar(head(x.title), head(y.title)) > 0.7));
      if (!moved) continue;
      sent.add(r.n); const at2 = uniq(stepRefs(b).filter(q => q.n === r.n).map(q => q.line));
      out.breaks.push({ ...at, lines: at2, level: 'proven', key: 'shift|' + s.path + r.n, type: 'Step', line: same.line, title: `"Step ${r.n}" now points to the wrong step`, why: `It used to be "${head(ta[0].title)}". That is step ${moved.n} now, and step ${r.n} is "${head(tb[0].title)}".`, fix: 'step ' + moved.n });
    }
    // whole sections that are gone, or that changed places
    const secs = d => d.headings.filter(x => x.level === 2).map((x, i, l) => ({ t: bare(x.title), line: x.line, text: d.lines.slice(x.line, l[i + 1] ? l[i + 1].line - 1 : d.lines.length).map(squash).filter(y => y.length > 8) })), za = secs(a), zb = secs(b), allB = new Set(b.lines.map(squash));
    for (const x of za) if (x.text.length && !zb.some(y => y.t === x.t) && x.text.filter(y => allB.has(y)).length < x.text.length * 0.3 && !zb.some(y => !za.some(w => w.t === y.t) && similar(x.text.slice(0, 12).join(' '), y.text.slice(0, 12).join(' ')) > 0.5)) add({ key: 'sec-|' + s.path + '|' + x.t, type: 'Section', line: nearLine(b, a, x.line), title: `The section "${x.t}" is gone`, why: 'Everything the agent was told there is gone too.', was: x.t });
    const both = za.filter(x => za.filter(y => y.t === x.t).length === 1 && zb.filter(y => y.t === x.t).length === 1).map(x => x.t), nowAt = both.map(x => zb.findIndex(y => y.t === x)), turn = nowAt.findIndex((x, i) => i && x < nowAt[i - 1]);
    if (turn > 0) add({ key: 'order|' + s.path, type: 'Order', line: zb[nowAt[turn]].line, title: `"${both[turn]}" now comes before "${both[turn - 1]}"`, why: 'An agent works from top to bottom. A step that comes too early may need something that does not exist yet.' });
    // rules
    const sa = sentences(a), sb = sentences(b), hasB = new Set(sb.map(q => squash(q.text))), hasA = new Set(sa.map(q => squash(q.text)));
    const gone = sa.filter(q => !hasB.has(squash(q.text))), fresh = sb.filter(q => !hasA.has(squash(q.text))), used = new Set();
    for (const g of gone) {
      let best = null, sc = 0; for (const f of fresh) if (!used.has(f)) { const v = similar(g.text, f.text); if (v > sc) { sc = v; best = f; } }
      const hard = HARD.test(g.text) || (/\b(must not|never|do \*{0,2}not)\b/i.test(g.lead));
      if (sc < 0.45) { if (hard) add({ key: 'rule-|' + squash(g.text), type: 'Rule', line: nearLine(b, a, g.line), title: 'A firm rule is gone', why: short(g.text), was: g.text });
        else if (g.block.num !== null && g.block.text.startsWith(g.text) && !fresh.some(f => f.block.num !== null && similar(head(f.text), head(g.text)) > 0.5)) add({ key: 'step-|' + squash(g.text), type: 'Step', line: nearLine(b, a, g.line), title: 'A step is gone', why: short(g.text), was: g.text });
        else if (limits(g.text).length) add({ key: 'nolimit|' + squash(g.text), type: 'Limit', line: nearLine(b, a, g.line), title: `The limit of ${limits(g.text)[0]} is gone`, why: short(g.text), was: g.text });
        continue; }
      used.add(best);
      const neg = t => (plain(t).match(/\b(?:not|never|don't|cannot|no|without)\b/gi) || []).length % 2;
      const h1 = (g.text.match(HEDGE) || []).length, h2 = (best.text.match(HEDGE) || []).length, hardB = HARD.test(best.text) || (/\b(must not|never|do \*{0,2}not)\b/i.test(best.lead));
      if (hard && neg(g.text) !== neg(best.text) && sc > 0.7) add({ key: 'rule!|' + squash(best.text), type: 'Rule', line: best.line, title: 'A rule now says the opposite', why: `Was: ${short(g.text)}`, was: g.text, now: best.text });
      else if (hard && (!hardB || (h2 > h1 && !h1))) add({ key: 'rule~|' + squash(best.text), type: 'Rule', line: best.line, title: 'A firm rule got weaker', why: `Was: ${short(g.text)}`, was: g.text, now: best.text });
      else if (sc > 0.93 && ORDER.test(g.text) && words(g.text).join() !== words(best.text).join() && words(g.text).sort().join() === words(best.text).sort().join()) add({ key: 'order|' + squash(best.text), type: 'Rule', line: best.line, title: 'The order in an instruction changed', why: `Was: ${short(g.text)}`, was: g.text, now: best.text });
      const la = limits(g.text), lb = limits(best.text);
      if (la.length && !lb.length && !HARD.test(g.text)) add({ key: 'nolimit|' + squash(best.text), type: 'Limit', line: best.line, title: `The limit of ${la[0]} is gone`, why: `Was: ${short(g.text)}`, was: g.text, now: best.text });
      if (la.length && lb.length && la.join() !== lb.join()) {
        const from = la.find((x, i) => x !== lb[i]) ?? la[0], to = lb.find((x, i) => x !== la[i]) ?? lb[0]; if (from === to) continue;
        const topic = new Set(words(g.text).filter(w => w.length > 4 && !STOPW.has(w) && !/^(maximum|total|limit|exceed|exactly|least)/.test(w)).map(w => w.slice(0, 7)));
        const others = sb.filter(q => q !== best && limits(q.text).includes(from) && words(q.text).some(w => topic.has(w.slice(0, 7))));
        if (others.length) add({ key: 'limit|' + s.path + from + to, type: 'Limit', line: best.line, lines: [best.line, ...others.map(q => q.line)], title: `The limit is ${to} here and still ${from} elsewhere`, why: `Line${others.length > 1 ? 's' : ''} ${others.map(q => q.line).join(', ')} still say${others.length > 1 ? '' : 's'} ${from}. The agent gets two different limits.`, was: g.text, now: best.text });
        else add({ key: 'limit|' + s.path + from + to, type: 'Limit', line: best.line, title: `A limit went from ${from} to ${to}`, why: `Was: ${short(g.text)}`, was: g.text, now: best.text });
      }
    }
    // a new write in a skill that says it must not write
    const ro = sb.find(q => /\bread-only\b(?! gate)|do \*{0,2}not\*{0,2} modify any files|never modify files|\bonly\*{0,2} write is\b|^write only\b/i.test(q.text) && !/checklist markers|treat checklist/i.test(q.text));
    const wa = new Set(A.edges.concat(A.lonely).filter(e => e.from === o.id && e.kind === 'writes').map(e => e.to));
    for (const e of B.edges.concat(B.lonely)) if (e.from === s.id && e.kind === 'writes' && !wa.has(e.to)) {
      const guard = B.edges.concat(B.lonely).find(x => x.from === s.id && x.kind === 'protects' && x.to === e.to);
      if (guard) add({ key: 'conflict|' + s.path + e.to, type: 'Conflict', line: e.line, lines: [e.line, guard.line], title: `It now writes ${e.to}, and line ${guard.line} forbids that`, why: 'Two instructions pull in opposite directions. The agent has to pick one.', touches: [e.to] });
      else if (ro && !new RegExp(esc(base(e.to))).test(ro.text)) add({ key: 'conflict|' + s.path + e.to, type: 'Conflict', line: e.line, lines: [e.line, ro.line], title: `It now writes ${e.to}, and line ${ro.line} limits what it may write`, why: short(ro.text), touches: [e.to] });
    }
  }
  const head = t => plain(t).split(/(?<=\w)[:.](?:\s|$)/)[0].slice(0, 70).trim();
  const squash = t => plain(t).toLowerCase().replace(/\s+/g, ' ').replace(/[.;:,]+$/, '').trim();
  const short = t => { const p = plain(t).trim(); return p.length > 170 ? p.slice(0, 167).trim() + '...' : p; };
  function nearLine(b, a, line) { for (let i = line; i > 0; i--) { const t = a.lines[i - 1]; if (t && t.trim().length > 12) { const j = b.lines.indexOf(t); if (j >= 0) return j + 1; } } return 1; }
  // shared shapes such as T001 or [NEEDS CLARIFICATION] that one skill writes and another looks for
  function shapeSet(text) {
    const out = new Set();
    for (const m of text.matchAll(/(?<![\w/])([A-Z]{1,4}-?)(?:\d{3}\b|###|\\d\{3)/g)) if (!/^(HTTP|UTF|ISO|RFC|CP)/.test(m[1])) out.add(m[1] + '###');
    for (const m of text.matchAll(/\[([A-Z][A-Z]+(?: [A-Z]+)+)(?=[\]:])/g)) out.add('[' + m[1] + ']');
    if (/- \[ \]/.test(text)) out.add('- [ ]');
    for (const m of text.matchAll(/`(#{2,3} [A-Z][\w ]+)`/g)) out.add(m[1].replace(/\s*(YYYY|N\b).*$/, ''));
    return out;
  }
  function shapes(out, before, after, A, B) {
    for (const p of out.changed) {
      if (!(p in before) || !(p in after)) continue;
      const skill = B.skills.find(s => s.path === p), tpl = Object.entries(B.templates).find(([, v]) => v === p);
      if (!skill && !tpl && !B.scripts[p]) continue;
      const x = shapeSet(before[p]), y = shapeSet(after[p]), boxes = t => (t.match(/- \[ \]/g) || []).length;
      if (boxes(before[p]) >= 5 && boxes(after[p]) < boxes(before[p]) / 5) y.delete('- [ ]');
      for (const k of x) if (!y.has(k)) {
        if (/^\[/.test(k) && k !== '[NEEDS CLARIFICATION]' && !skill) continue;
        const users = B.skills.filter(s => s.path !== p && shapeSet(after[s.path]).has(k)).map(s => s.id).concat(skill ? [...skill.templates.keys()].filter(t => B.templates[t] && shapeSet(after[B.templates[t]]).has(k)) : []);
        if (!users.length) continue;
        out.risks.push({ key: 'shape|' + p + k, level: 'likely', type: 'Shared format', skill: skill ? skill.id : null, path: p, line: 1, title: `${k.replace('###', '001')} is no longer used here`, why: `${users.slice(0, 5).join(', ')}${users.length > 5 ? ' and others' : ''} still ${users.length > 1 ? 'look' : 'looks'} for that exact form.`, touches: users });
      }
    }
  }

  // ---------- parts of a skill, for the Explain view ----------
  function parts(s) {
    const d = s.doc, out = [], n = d.lines.length;
    if (d.fmEnd > 0) out.push({ id: 'settings', kind: 'settings', title: 'Settings', level: 1, start: 1, end: d.fmEnd + 1 });
    const hs = d.headings.filter(h => h.level <= 3);
    const push = (title, level, start, end) => {
      while (end > start && !d.lines[end - 1].trim()) end--;
      if (end < start) return;
      const st = d.blocks.filter(b => b.item && b.num !== null && b.indent === 0 && b.line >= start && b.line <= end);
      if (st.length >= 3 && end - start > 45) {
        if (st[0].line > start + 1) out.push({ id: slug(title), kind: 'section', title, level, start, end: trim(d, start, st[0].line - 1) }); else out.push({ id: slug(title), kind: 'section', title, level, start, end: start });
        st.forEach((b, i) => out.push({ id: slug(title) + '-' + (i + 1), kind: 'step', title: head(b.text).replace(/\s*\(.*$/, '') || 'Step ' + b.num, num: b.num, of: title, level: level + 1, start: b.line, end: trim(d, b.line, i + 1 < st.length ? st[i + 1].line - 1 : end) }));
      } else out.push({ id: slug(title), kind: 'section', title, level, start, end });
    };
    const first = hs.length ? hs[0].line : n + 1;
    if (first > d.fmEnd + 2 && d.lines.slice(d.fmEnd + 1, first - 1).some(L => L.trim())) push('Opening', 2, d.fmEnd + 2, first - 1);
    hs.forEach((h, i) => push(h.title, h.level, h.line, i + 1 < hs.length ? hs[i + 1].line - 1 : n));
    const seen = {}; for (const p of out) { if (seen[p.id]) p.id += '-' + (++seen[p.id]); else seen[p.id] = 1; }
    return out;
  }
  const trim = (d, a, b) => { while (b > a && !d.lines[b - 1].trim()) b--; return b; };
  const slug = t => plain(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'part';
  function rulesIn(s, a, b) { return sentences(s.doc).filter(q => q.line >= a && q.line <= b && /\b(MUST|NEVER|STOP|REQUIRED|CRITICAL|ONLY|STRICTLY|DO NOT|NOT)\b|\b(do not|never|must|stop and|abort)\b/i.test(plain(q.text)) && HARD.test(q.text)); }

  // A plain reading built from what the engine can see. Used when nobody has written one.
  function describe(M, s, p) {
    const inside = l => l >= p.start && l <= p.end, out = [], d = s.doc, text = d.lines.slice(p.start - 1, p.end).join('\n');
    if (p.kind === 'settings') {
      const f = d.fm || {}, k = Object.keys(f); out.push(`The settings block. It sets ${k.join(', ') || 'nothing'}.`);
      if (s.desc) out.push('Agents read the description to decide when to use this skill.');
      return out;
    }
    const pick = kind => uniq(M.edges.filter(e => e.from === s.id && e.kind === kind && (e.lines || [e.line]).some(inside)).map(e => e.to.replace(/^\w+:/, '')));
    const say = (verb, a) => { if (a.length) out.push(`${verb} ${a.slice(0, 6).join(', ')}${a.length > 6 ? ' and ' + (a.length - 6) + ' more' : ''}.`); };
    say('Runs', uniq(s.calls.filter(c => inside(c.line) && c.file).map(c => stemKey(c.file)).concat(text.includes('{SCRIPT}') ? s.calls.filter(c => c.fm && c.file).map(c => stemKey(c.file)) : [])));
    say('Reads', pick('reads')); say('Makes or changes', pick('writes')); say('Must not touch', pick('protects')); say('Opens', pick('refdoc'));
    say('Points to', uniq(s.refs.filter(r => inside(r.line)).map(r => (M.byId.get(r.to) || {}).short).filter(Boolean)));
    const rules = rulesIn(s, p.start, p.end); if (rules.length) out.push(`${rules.length} firm rule${rules.length > 1 ? 's' : ''} here. The first: "${short(rules[0].text)}"`);
    if (/\bask (?:the )?user\b|\bwait for (?:the )?user\b/i.test(text)) out.push('It can stop to ask you something.');
    else if (/\bSTOP\b|\babort\b|\bstop and\b/i.test(text)) out.push('It can stop here if something is wrong.');
    if (!out.length) { const q = sentences(d).find(q => inside(q.line)); if (q) out.push(`Starts with: "${short(q.text)}"`); else if (d.fence.slice(p.start - 1, p.end).some(Boolean)) out.push('A sample to copy the shape of.'); else out.push('A heading for the parts below.'); }
    return out;
  }

  function lineDiff(a, b) { // plain longest-common-subsequence diff, trimmed at both ends first
    const x = a.split('\n'), y = b.split('\n'); let s = 0, e = 0;
    while (s < x.length && s < y.length && x[s] === y[s]) s++;
    while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
    const p = x.slice(s, x.length - e), q = y.slice(s, y.length - e), out = [];
    if (p.length * q.length > 4e6) { p.forEach((t, i) => out.push({ t: '-', text: t, a: s + i + 1 })); q.forEach((t, i) => out.push({ t: '+', text: t, b: s + i + 1 })); return out; }
    const L = Array.from({ length: p.length + 1 }, () => new Uint32Array(q.length + 1));
    for (let i = p.length - 1; i >= 0; i--) for (let j = q.length - 1; j >= 0; j--) L[i][j] = p[i] === q[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < p.length || j < q.length) {
      if (i < p.length && j < q.length && p[i] === q[j]) { i++; j++; }
      else if (i < p.length && (j >= q.length || L[i + 1][j] >= L[i][j + 1])) { out.push({ t: '-', text: p[i], a: s + i + 1 }); i++; }
      else { out.push({ t: '+', text: q[j], b: s + j + 1 }); j++; }
    }
    return out;
  }

  return { build, check, compare, guides, named, parts, describe, rulesIn, lineDiff, sentences, norm, stemKey, keysFor, similar, shapeSet, TEXT_RE, _touch: touch, _parseMd: parseMd };
});
