// Finds the working phrases in any set of skills and explains each from three sources, kept apart:
//   written = our own glossary (phrases-data.js), text = the author's own words in the set, worked = put together from the verb. Nothing here runs or follows the text.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./phrases-data.js'), require('./engine.js'), require('./lines.js')); else root.SkillPhrases = make(root.SKILL_PHRASES, root.SkillEngine, root.SkillLines); })(typeof self !== 'undefined' ? self : this, (D, E, LN) => {
  const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), uniq = a => [...new Set(a)];
  const plain = t => t.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__/g, '').replace(/(?<![\w*])\*(?=\S)|(?<=\S)\*(?![\w*])/g, '').trim();
  const ENTRIES = D.groups.flatMap(([group, xs]) => xs.map(([label, re, means, does, lost]) => ({ label, re: new RegExp(re.source, re.flags.replace('g', '') + 'g'), means, does, lost, group })));
  const VERB = /^((?:re-)?[a-z]+)\b/i, TAIL = /^(?:for|from|with|by|per|in|on|to|into|using|via|as|at|of|until|unless|if|when|where|so|that|which|who|and|or|but|because|before|after|under|over|against|while|rather|instead|between|across|through|about)$/i;
  const STOP = /^(?:once|end|only|like|just|again|together|first|exactly|fully|also|more|first-hand|directly|separately|explicitly|immediately|carefully|yourself|themselves|now|then|not|one-by-one|mechanically|verbatim)$/i, GIVES = new Set('give tell send hand show ask offer teach assign pass grant leave'.split(' '));
  const MAKES = new Set('assemble build capture choose collect compute create decide declare define derive design determine draft enumerate establish extract formulate frame gather generate identify initialize make measure name open outline pick plan prepare produce record scaffold select set sketch state write'.split(' '));
  const DULL = new Set('more less rest others other ship both first last file files task tasks user code work change changes result results step steps line lines text thing things list name names one it them this that output outputs section sections value values path paths following content contents time way part parts end none each all any example examples case cases tool tools agent agents skill skills question questions information details note notes type types set project directory folder command commands'.split(' '));

  // The short order at the front of a line: "Derive the rubric", "Pick the runners". Null when the line does not start with one.
  function order(text) {
    let t = plain(text).replace(/^(?:[-*+>]\s+|#{1,6}\s+|\d+[.)]\s+|\[[ x]\]\s+|(?:step|phase|stage|part)\s+[\w.]+\s*[:.)-]+\s*)+/gi, '').replace(/^(?:then|first|next|finally|last|also|now|always|please|second|third|otherwise|and|so)[,:]?\s+/i, '').replace(/^`[^`]*`\s*[:.-]?\s*/, '');
    const neg = (t.match(/^(?:do not|don['\u2019]t|never)\s+/i) || [''])[0]; t = t.slice(neg.length);
    const m = t.match(VERB); if (!m) return null; const verb = m[1].toLowerCase(); if (!Object.hasOwn(D.verbs, verb) || verb === 'never') return null;
    const rest = t.slice(m[1].length); if (/^\s*(?:is|are|was|were|has|have|can|may|must|should|will|s\b|:)/i.test(rest) || /^['\u2019-]/.test(rest)) return null;
    const words = (rest.match(/^[^,.;:()\u2014\n]*/) || [''])[0].trim().split(/\s+/).filter(Boolean), take = [];
    for (const w of words) { if (take.length && (TAIL.test(w) && !/^(?:of|and)$/i.test(w) || STOP.test(w) || !GIVES.has(verb) && take.length > 1 && /^(?:the|a|an|each|every|its|their|your|you|it|they|we|is|are)$/i.test(w) && !/^(?:of|and|or|all)$/i.test(take[take.length - 1]))) break; if (/^(?:and|or)$/i.test(w) && take.length > 2) break; take.push(w); if (take.length === 7) break; }
    while (take.length && /^(?:of|and|or|the|a|an|each|every|its|their|your|this|that)$/i.test(take[take.length - 1])) take.pop();
    const bare = take.join(' ').replace(/[\`*]/g, ''); if (!bare) return { verb, neg: !!neg, text: (neg + m[1]).trim(), noun: null };
    const head = bare.replace(/^(?:the|a|an|each|every|all|its|their|your|this|that|any|one|no)\s+/i, '').replace(/\s+of .*$/i, '').split(' ').pop().toLowerCase().replace(/[^\w-]/g, '');
    return { verb, neg: !!neg, text: (neg + m[1] + ' ' + bare).trim(), noun: head.length > 2 && !/^\d/.test(head) ? head : null };
  }
  const stem = w => w.replace(/(?:ies)$/, 'y').replace(/(?<=\w{3})(?:es|s)$/, '');
  const nounRe = w => { const s = stem(w); return new RegExp('\\b' + esc(s).replace(/y$/, '(?:y|ies)') + '(?:e?s)?\\b', 'i'); };
  const hits = text => { const out = []; for (const e of ENTRIES) { e.re.lastIndex = 0; const m = e.re.exec(text); if (m) out.push({ e, at: m.index, text: m[0] }); } return out.filter(a => !out.some(b => b !== a && b.at <= a.at && b.at + b.text.length >= a.at + a.text.length && b.text.length > a.text.length)).sort((a, b) => a.at - b.at); };

  // Every text that an agent can be told to follow: the skills, and the reference files in their folders.
  function sources(M) {
    if (M._ph) return M._ph;
    const out = M.skills.map(s => ({ id: s.id, skill: s, path: s.path, units: LN.units(s).filter(u => ['say', 'item', 'heading', 'cell', 'quote', 'setting', 'table'].includes(u.kind) || !/^(?:edge|open|close|code|rule)$/.test(u.kind)) }));
    for (const g of E.guides(M)) { const d = E._parseMd(M.files[g.path]), s = { id: g.path, doc: d, path: g.path, form: 'guide', desc: '' }; out.push({ id: g.skill, guide: true, skill: s, path: g.path, units: LN.units(s).filter(u => !/^(?:edge|open|close|code|rule|setting)$/.test(u.kind)) }); }
    for (const x of out) { let head = ''; x.at = new Map(); for (const u of x.units) { if (u.kind === 'heading') head = plain(u.text.replace(/^#+\s*/, '')); x.at.set(u.start, head); } }
    return (M._ph = out);
  }
  const clip = (t, n = 240) => { t = plain(t).replace(/^(?:[-*+>]\s+|#+\s+|\d+[.)]\s+)+/, ''); return t.length > n ? t.slice(0, t.lastIndexOf(' ', n)) + '...' : t; };
  const sents = t => plain(t).replace(/^(?:[-*+>]\s+|#+\s+|\d+[.)]\s+)+/, '').split(/(?<=[.!?])\s+(?=[A-Z\`"])/);

  // What the author wrote about a word: right after it, in an "X is ..." sentence, or under a heading of that name.
  function said(src, unit, o) {
    if (o && !o.neg) { // "Derive the rubric, 3-6 concrete gradeable criteria for ..."
      const first = sents(unit.text)[0], i = first.replace(/[\`*]/g, '').toLowerCase().indexOf(o.text.toLowerCase()), rest = i < 0 ? '' : first.replace(/[\`*]/g, '').slice(i + o.text.length);
      const br = rest.match(/^\s*\(([^)]{12,})\)/), m = br ? (/^(?:see|before|after|only|not|e\.g)\b/i.test(br[1]) ? null : br) : rest.match(/^\s*(?:,|:|which (?:is|are)|, i\.e\.,?|as in)\s*(.{12,})$/); if (m && !/^(?:then|and|but|or|so|if|when|unless|even|not|by|per|otherwise|use|do|run|e\.g)\b/i.test(m[1])) return { quote: m[1].replace(/[).]+$/, ''), path: src.path, line: unit.start };
    }
    return null;
  }
  function defines(M, noun, from) {
    const a = esc(stem(noun)).replace(/y$/, '(?:y|ies)'), re = new RegExp('(?:^|[.]\\s+)(?:the |a |an |each |every )?(?:\\w+ )?' + a + '(?:e?s)?\\s+(?:is|are|means|refers to)\\s+(?!not\\b|done\\b|ready\\b|missing\\b|empty\\b|there\\b|available\\b|never\\b|required\\b|optional\\b|still\\b)[^.]{10,}', 'i'), lead = new RegExp('^(?:the )?' + a + '(?:e?s)?[.:]\\s+(.{12,})', 'i');
    const all = sources(M), order = [...all.filter(x => x.path === from), ...all.filter(x => x.path !== from && x.id === (all.find(y => y.path === from) || {}).id)];
    for (const x of order) for (const u of x.units) { if (u.kind === 'heading' || u.kind === 'setting') continue; const t = clip(u.text, 2000), l = t.match(lead); if (l) return { quote: clip(sents(l[1])[0]), path: x.path, line: u.start }; const m = t.match(re); if (m) return { quote: clip(m[0].replace(/^[.]\s+/, '')), path: x.path, line: u.start }; }
    return null;
  }

  // All phrases of one skill, in the order of the file.
  function inSkill(M, s) {
    M._phs = M._phs || new Map(); if (M._phs.has(s.path)) return M._phs.get(s.path);
    const src = sources(M).find(x => x.path === s.path), out = []; if (!src) return out;
    const met = new Set(), put = (kind, text, u, known, also, o) => { out.push({ kind, text, verb: o && o.verb, neg: !!(o && o.neg), noun: o ? o.noun : null, line: u.start, unit: u, under: src.at.get(u.start), known, also }); for (const e of [...known, ...also]) met.add(e); };
    for (const u of src.units) {
      if (u.kind === 'setting') continue;
      if (u.kind === 'heading') { const full = plain(u.text.replace(/^#+\s*/, '')), t = full.replace(/^(?:(?:phase|step|stage|part)\s+[\w.]{1,4}|\d+[.)]?)\s*[:.)-]*\s+/i, '') || full, own = hits(t); if (own.length && !/^#\s/.test(u.text)) { const o = order(t); put('name', t, u, own.map(h => h.e), [], { noun: o && o.noun || (t.split(' ').length < 3 ? t.toLowerCase().split(' ').pop() : null) }); } continue; }
      for (const q of sents(u.text)) {
        const o = order(q), hs = hits(q); if (o && !o.noun && !/^.{2,}\s/.test(o.text) && !hits(o.text).length) { if (!hs.length) continue; }
        if (o && (o.noun || hits(o.text).length)) { const own = hits(o.text); put('order', o.text, u, own.map(h => h.e), hs.filter(h => !own.some(w => w.e === h.e)).map(h => h.e), o); continue; }
        const fresh = hs.filter(h => !met.has(h.e) && h.e.label !== 'Phase'); if (fresh.length) put('word', fresh[0].text, u, [fresh[0].e], fresh.slice(1).map(h => h.e));
      }
    }
    M._phs.set(s.path, out); return out;
  }

  // Everything about one phrase: meaning by source, where the word goes next, what hangs on it.
  function explain(M, s, p) {
    const own = Object.hasOwn(D.readings, s.id) && D.readings[s.id], w = own && Object.hasOwn(own, p.text) ? own[p.text] : null;
    const src = sources(M).find(x => x.path === s.path), r = { written: w && { means: w[0], does: w[1], lost: w[2] }, text: p.text, line: p.line, path: s.path, known: p.known, also: p.also, verb: p.verb ? { word: p.verb, means: D.verbs[p.verb] } : null };
    const noun = p.noun && !DULL.has(p.noun) ? p.noun : p.known.length ? (p.text.toLowerCase().match(/[a-z][\w-]{3,}/g) || []).filter(w => !DULL.has(w) && !Object.hasOwn(D.verbs, w)).pop() || null : null;
    r.noun = noun;
    r.own = said(src, p.unit, p.kind === 'order' ? p : null) || (noun ? defines(M, noun, s.path) : null);
    if (r.own && r.own.line === p.line && p.kind !== 'order') r.own = null;
    const re = noun && nounRe(noun);
    r.uses = re ? src.units.filter(u => u.start !== p.line && u.kind !== 'setting' && re.test(plain(u.text))).map(u => ({ line: u.start, under: src.at.get(u.start), quote: clip(sents(u.text).find(x => re.test(x)) || u.text, 200), heading: u.kind === 'heading' })) : [];
    r.after = r.uses.filter(u => u.line > p.line && !u.heading); r.before = r.uses.filter(u => u.line < p.line && !u.heading);
    r.first = !!re && !r.before.length;
    r.stages = []; for (const u of [{ line: p.line, under: p.under, here: true }, ...r.after]) { const k = u.under || 'the top of the file', had = r.stages.find(x => x.name === k); if (had) had.lines.push(u.line); else r.stages.push({ name: k, lines: [u.line], here: !!u.here }); }
    // exact names in the same line, such as \`arena runners\`, tie this line to other files of the set
    r.ties = []; const at = new Set((p.unit.text.match(/\`[^\`\n]{3,60}\`/g) || []).map(x => x.slice(1, -1).trim()).filter(x => !/^[\w.-]+$/.test(x) ? true : /[-_./]/.test(x)));
    for (const t of at) { const where = []; for (const x of sources(M)) if (x.path !== s.path) { const i = (M.files[x.path] || '').split('\n').findIndex(L => L.includes(t)); if (i >= 0) where.push({ id: x.id, path: x.path, line: i + 1, guide: !!x.guide }); } if (where.length && where.length <= 12) r.ties.push({ name: t, where }); }
    r.skills = skillsNamed(M, s, p.unit.text);
    r.others = p.known[0] ? spread(M, p.known[0]).filter(x => x.path !== s.path) : [];
    return r;
  }
  // Skills that a line leans on, by exact name or by title ("the Laziness Protocol").
  function skillsNamed(M, s, text) {
    const out = [], t = plain(text), has = k => out.some(x => x.skill === k);
    for (const m of t.matchAll(/(?<![\w./-])\/?([a-z][a-z0-9]*(?:-[a-z0-9]+)+)(?![\w/])/g)) { const k = E.named(M, m[1]); if (k && k !== s && !has(k)) out.push({ skill: k, by: m[1] }); }
    for (const m of text.matchAll(/(?:\*\*|\`)([a-z][a-z0-9]{2,})(?:\*\*|\`)/g)) { const k = M.byId.get(m[1]); if (k && k !== s && !has(k)) out.push({ skill: k, by: m[1] }); }
    for (const [title, k] of titles(M)) if (k !== s && !has(k) && new RegExp('(?<![\\w-])' + esc(title) + '(?![\\w-])', 'i').test(t) && new RegExp('(?<![\\w-])' + esc(title.split(' ')[0]), '').test(t)) out.push({ skill: k, by: title });
    return out;
  }
  function titles(M) {
    if (M._ttl) return M._ttl; const out = new Map();
    for (const s of M.skills) { const h = s.doc.headings[0], t = h && plain(h.title); if (t && t.split(' ').length >= 2 && t.split(' ').length <= 8 && /^[A-Z]/.test(t) && !out.has(t)) out.set(t, s); }
    return (M._ttl = out);
  }
  // Where a known phrase stands across the whole set.
  function spread(M, e) {
    M._spr = M._spr || new Map(); if (M._spr.has(e.label)) return M._spr.get(e.label);
    const out = []; for (const x of sources(M)) { const lines = []; for (const u of x.units) { if (u.kind === 'setting' && !/^description/.test(u.text)) continue; e.re.lastIndex = 0; const t = plain(u.text), m = e.re.exec(t); if (m) lines.push({ line: u.start, quote: clip(sents(u.text).find(q => { e.re.lastIndex = 0; return e.re.test(q); }) || u.text, 220), as: m[0] }); } if (lines.length) out.push({ id: x.id, path: x.path, guide: !!x.guide, lines }); }
    M._spr.set(e.label, out); return out;
  }
  // The glossary of this set: every known phrase that it uses, most used first within its group.
  function glossary(M) {
    return D.groups.map(([group]) => ({ group, items: ENTRIES.filter(e => e.group === group).map(e => { const w = spread(M, e); return { e, where: w, count: w.reduce((a, x) => a + x.lines.length, 0) }; }).filter(x => x.count).sort((a, b) => b.where.length - a.where.length || b.count - a.count) })).filter(g => g.items.length);
  }
  // Words the author made their own: a noun that an order makes and other lines of the same skill rely on.
  function coined(M, s) {
    const seen = new Map(); for (const p of inSkill(M, s)) if (p.kind === 'order' && !p.neg && p.noun && MAKES.has(p.verb) && !DULL.has(p.noun) && p.noun !== 'order' && !/[^e]ed$/.test(p.noun) && !seen.has(stem(p.noun))) { const x = explain(M, s, p); if (x.after.length && x.first) seen.set(stem(p.noun), { noun: p.noun, p, after: x.after, own: x.own }); }
    return [...seen.values()];
  }
  return { ENTRIES, VERBS: D.verbs, order, hits: t => hits(plain(t)), inSkill, explain, spread, glossary, coined, skillsNamed, titles };
});
