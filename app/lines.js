// Reads a skill one line at a time: what kind of line it is, who acts on it, what the agent receives in its place.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./agents.js')); else root.SkillLines = make(root.SkillAgents); })(typeof self !== 'undefined' ? self : this, function (AG) {
  'use strict';
  const flat = t => t.replace(/\s+/g, ' ').trim().replace(/hooks\.(before|after)_\w+/g, 'hooks.$1_X');
  const key = t => { let a = 0x811c9dc5, b = 0x9e3779b9; const s = flat(t); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519) ^ (b >>> 13); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const LI = /^(\s*)([-*+]|\d+[.)]|[a-z][.)])\s+(.*)$/;

  // One unit is one thing said: a list item, a sentence wrapped over several lines, a heading, or one line of a code block.
  function units(s) {
    const d = s.doc, out = []; let lang = '', open = 0, body = 0, comment = false;
    const add = (i, kind, more) => out.push({ start: i + 1, end: i + 1, text: d.lines[i].trim(), kind, ...more });
    for (let i = 0; i < d.lines.length; i++) {
      const L = d.lines[i], t = L.trim(); if (!t) continue;
      if (i <= d.fmEnd) { add(i, i === 0 || i === d.fmEnd ? 'edge' : 'setting'); continue; }
      if (d.fence[i]) {
        const m = t.match(/^(?:[-*+]\s+|\d+\.\s+)?(`{3,}|~{3,})(.*)$/);
        if (!open) { open = i + 1; lang = m ? m[2].trim() : ''; let e = i + 1; while (e < d.lines.length && d.fence[e] && !(/^(`{3,}|~{3,})\s*$/.test(d.lines[e].trim()) && d.lines[e].trim().length >= (m ? m[1].length : 3))) e++; body = e; add(i, 'open', { lang, body: d.lines.slice(i + 1, e).join('\n') }); if (e <= i) open = 0; continue; }
        if (i >= body) { add(i, 'close', { lang }); open = 0; continue; }
        add(i, /^\|[\s:|-]+\|$/.test(t) ? 'rule' : 'code', { lang, block: open }); continue;
      }
      open = 0;
      if (comment || /^<!--/.test(t)) { add(i, 'note'); comment = !/-->/.test(t); continue; }
      if (/^#{1,6}\s/.test(t)) { add(i, 'heading'); continue; }
      if (/^\|/.test(t)) { add(i, /^\|[\s:|-]+\|?$/.test(t) ? 'rule' : 'table'); continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { add(i, 'rule'); continue; }
      const p = out[out.length - 1];
      const label = /^(\*\*[A-Z`]|If |[A-Z][a-z]+:|>)/.test(t);
      if (p && p.end === i && /^(say|item)$/.test(p.kind) && !LI.test(L) && !/[:;]\**$/.test(p.text) && (/^[a-z(]/.test(t) || /\b(the|at|a|an|of|and|or|to|in|as|with|is|by|for)$/.test(p.text) || (p.long || p.end > p.start) && !/\)$/.test(p.text) && !label)) { p.end = i + 1; p.text += ' ' + t; p.long = L.length > 60; continue; }
      const m = LI.test(L); add(i, m ? 'item' : 'say', { long: L.length > 60 });
    }
    return out;
  }
  // ---------- what the agent receives ----------
  const A = '\u0001', Z = '\u0002', on = t => A + t + Z;
  const isKit = s => s.form === 'command' && !/(^|\/)\.[a-z]+\//.test(s.path) && (/^speckit\./.test(s.id) || s.doc.lines.some(L => /\{SCRIPT\}|\{ARGS\}|__SPECKIT_COMMAND_/.test(L)));
  // Follows process_template() in Spec Kit, then what the chosen agent does when the skill starts (agents.js says which swaps it knows).
  // Returns one entry per line: { gone, why, bits: [{ t, on }] }, where "on" marks text that was put in.
  function received(s, opt) {
    const d = s.doc, k = isKit(s), o = opt || {}, me = AG.byId[o.agent || 'claude'], knows = id => AG.state(id, me.id) === 'yes', kit = me.kit || { sep: '.', pre: '/' }, swaps = knows('args') || k && !!kit.swaps, typed = o.typed || '', words = (typed.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(w => w.replace(/^(["'])(.*)\1$/, '$2'));
    const pick = s.calls.filter(c => c.fm), call = pick.find(c => c.variant === o.shell) || pick.find(c => c.variant === 'sh') || pick[0];
    const cmd = call && (call.variant === 'py' ? 'python3 ' : '') + [call.ref, ...call.args].join(' ');
    const scripts = k && s.group && s.group !== 'core' ? `.specify/extensions/${s.group}/scripts/` : '.specify/scripts/';
    const names = d.fm && d.fm.arguments ? [].concat(typeof d.fm.arguments === 'string' ? d.fm.arguments.split(/\s+/) : d.fm.arguments).map(String).filter(x => /^[A-Za-z_]\w*$/.test(x)) : [];
    let group = '';
    const out = d.lines.map((raw, i) => {
      let t = raw.replace(/[\u0001\u0002]/g, '');
      if (i <= d.fmEnd) {
        const top = t.match(/^([\w-]+)\s*:/); if (top) group = top[1];
        if (i === 0 || i === d.fmEnd) return { gone: true, why: 'Only marks where the settings start and end.' };
        if (group === 'when_to_use' && !knows('ccode')) return { gone: true, why: 'This setting is not used here.' };
        if ((group === 'description' || group === 'when_to_use') && d.fm && d.fm['disable-model-invocation'] === true && knows('disable-model-invocation')) return { gone: true, why: 'With disable-model-invocation on, the agent does not see the description. You see it in the slash menu.' };
        if (group === 'description' || group === 'when_to_use') return { list: true, bits: [{ t: t.replace(/^[\w-]+:\s*/, '').replace(/^(["'])(.*)\1$/, '$2') }], why: 'This goes into the list of skills that the agent can always see.' };
        if (k && group === 'scripts') return { gone: true, why: 'Spec Kit takes one of these lines for {SCRIPT} and removes the list.' };
        if (k && group === 'handoffs') return { gone: true, why: 'Buttons are only for agents that have them, and no agent here documents them for skills. It is not part of the instructions.' };
        if (k) return { gone: true, why: kit.swaps ? 'Spec Kit installs this as a command file. This setting is not part of the instructions.' : 'Spec Kit writes a new settings block, and this line is not in it.' };
        const f = AG.uses(s).find(x => x.line === i + 1), std = /^(?:name|license|compatibility|metadata)$/.test(group);
        return { gone: true, why: !f ? std ? 'The software reads this. It is not part of the instructions.' : 'No agent here documents this setting. It is not part of the instructions.' : f.how[me.id] === 'yes' ? 'The software reads this. It is not part of the instructions.' : f.how[me.id] === 'no' ? `This setting is not known here. ${f.miss}` : 'The docs do not mention this setting for skills. Do not count on it.' };
      }
      if (k) {
        if (cmd) t = t.split('{SCRIPT}').join(on(cmd));
        t = t.split('{ARGS}').join(swaps ? '$ARGUMENTS' : on('$ARGUMENTS'));
        t = t.replace(/__AGENT__/g, on({ grok: 'cursor-agent' }[me.id] || me.id));
        t = t.replace(/(?:(?<![.\w])((?:\.\.\/){2,})|(^|[\s`"'(\[{<=\u0001])(\.specify\/|(?:\.?\/))?)(scripts|memory|templates)\//g, (m, up, b, rel, target) => up ? on(`.specify/${target}/`) : rel === '.specify/' ? m : (b || '') + on(target === 'scripts' ? scripts : `.specify/${target}/`));
        t = t.replace(/__SPECKIT_COMMAND_([A-Z][A-Z0-9_-]*)__/g, (_, n) => on(kit.pre + 'speckit' + kit.sep + n.toLowerCase().replace(/_/g, kit.sep)));
      }
      if (knows('shell')) t = t.replace(/(^|\s)!`([^`]+)`/g, (_, b, c) => b + on(`(what "${c}" printed)`));
      const empty = '(nothing, you typed no text)';
      t = t.replace(/\\?\$ARGUMENTS\[(\d+)\]|\\?\$(\d)(?!\w)|\\?\$ARGUMENTS\b|\$\{(CLAUDE_[A-Z_]+)\}|\\?\$([A-Za-z_]\w*)/g, (m, a, b, env, name) => {
        if (!knows('args') && !(swaps && m === '$ARGUMENTS')) return m;
        if (m[0] === '\\') return m.slice(1);
        if (env) return on({ CLAUDE_SKILL_DIR: 'the folder of this skill', CLAUDE_PROJECT_DIR: 'the folder of your project', CLAUDE_SESSION_ID: 'the id of this session', CLAUDE_EFFORT: 'the effort level' }[env] ? `(${{ CLAUDE_SKILL_DIR: 'the folder of this skill', CLAUDE_PROJECT_DIR: 'the folder of your project', CLAUDE_SESSION_ID: 'the id of this session', CLAUDE_EFFORT: 'the effort level' }[env]})` : m);
        const n = a !== undefined ? a : b; if (n !== undefined) return words[+n] === undefined ? m : on(words[+n]);
        if (name) { const x = names.indexOf(name); return x < 0 ? m : on(words[x] || ''); }
        return on(typed || empty);
      });
      const bits = []; let depth = 0;
      for (const x of t.split(/([\u0001\u0002])/)) { if (x === A) depth++; else if (x === Z) depth = Math.max(0, depth - 1); else if (x) { const l = bits[bits.length - 1]; if (l && l.on === depth > 0) l.t += x; else bits.push({ t: x, on: depth > 0 }); } }
      return { bits, changed: bits.some(b => b.on) };
    });
    const slot = d.lines.some((L, i) => i > d.fmEnd && /\$ARGUMENTS|(?<![\w\\$])\$\d(?!\w)|\{ARGS\}/.test(L)) || names.some(x => d.lines.some((L, i) => i > d.fmEnd && L.includes('$' + x)));
    return { lines: out, kit: k, slot, agent: me, swaps, tail: !slot && typed && me.id === 'claude' ? `ARGUMENTS: ${typed}` : '' };
  }

  // ---------- what kind of line it is ----------
  const RUN = /^(?:sh|bash|shell|console|zsh|powershell|ps1|pwsh|!)$/i, DATA = /^(?:json|ya?ml|toml|xml|csv|ini)$/i;
  const DO = /^(?:\*\*)?(?:add|analy[sz]e|append|apply|ask|assign|build|call|capture|check|choose|collect|compare|compute|confirm|consider|copy|count|create|define|derive|detect|determine|display|document|draft|emit|ensure|evaluate|execute|extract|fetch|fill|filter|find|fix|flag|focus|follow|generate|get|give|group|halt|identify|include|infer|install|keep|leave|limit|list|load|locate|make|map|mark|merge|move|note|open|outline|output|parse|pick|plan|prefer|present|print|produce|propose|provide|quote|read|record|render|replace|report|re-?run|resolve|respect|restate|return|review|run|save|scan|search|select|send|set|show|skip|start|state|stop|suggest|summari[sz]e|take|tell|test|track|treat|update|use|validate|verify|wait|walk|warn|write)\b/i;
  function role(s, u) {
    const t = u.text.replace(/^(?:[-*+]|\d+[.)]|[a-z][.)]|>)\s+/, ''), p = t.replace(/[*_`]/g, '');
    if (u.kind === 'setting') return 'Setting';
    if (u.kind === 'heading') return 'Heading';
    if (u.kind === 'note') return 'Hidden note';
    if (u.kind === 'open') return /\$ARGUMENTS|\{ARGS\}/.test(u.body) ? 'Wrapper for your words' : RUN.test(u.lang) ? 'Wrapper for a command' : 'Wrapper';
    if (u.kind === 'code') return /^(?:\$ARGUMENTS|\{ARGS\})$/.test(u.text) ? 'Slot for your words' : RUN.test(u.lang) ? 'Command' : DATA.test(u.lang) ? 'Sample file' : 'Text to print or save';
    if (/^(?:\$ARGUMENTS|\{ARGS\})$/.test(p)) return 'Slot for your words';
    if (u.kind === 'table') return 'Table';
    if (/^\[[ xX]\]/.test(t)) return 'Box to tick';
    if (/^[❌✅]|^(?:Good|Bad|Wrong|Correct|Example|E\.g\.)\b|^["“][^"”]+["”]/i.test(p)) return 'Sample';
    if (/\b(?:MUST NOT|NEVER|DO NOT)\b|\bDo NOT\b/.test(p) || /^(?:Never|Do not|Don't|Avoid|Exclude)\b/.test(p)) return 'Limit';
    if (/^(?:CRITICAL|HIGH|MEDIUM|LOW|MUST)\s*(?::|\()/.test(p)) return 'Detail';
    if (/\b(?:MUST|STOP|REQUIRED|CRITICAL|ALWAYS|ERROR|EXACTLY)\b/.test(p) || /^(?:Required|Always)\b/.test(p)) return 'Firm rule';
    if (/^(?:If|When|Unless|Otherwise|Once|Until|IF EXISTS|For each)\b/.test(p)) return 'Condition';
    if (/:$/.test(p)) return 'Introduces what follows';
    if (DO.test(p)) return 'Instruction';
    return 'Detail';
  }

  // Where the line does its work. Four places, in order: software, agent, program, result.
  function path(s, u, rec) {
    const r = role(s, u), got = rec.lines.slice(u.start - 1, u.end), swap = got.filter(x => x.changed).length, gone = got.every(x => x.gone), t = u.text, out = [null, null, null, null];
    if (u.kind === 'setting') { out[0] = rec.mixed ? 'It depends on the agent. The list below says what each one does with it.' : gone ? got[0].why : 'Reads it and puts it in the list of skills.'; if (got[0].list) out[1] = 'Sees it before the skill starts, and uses it to choose a skill.'; if (/scripts\/|resolve-|\.(?:sh|ps1|py)\b/.test(t)) out[2] = 'The script runs when the agent gets to {SCRIPT}.'; if (/^(?:-\s+)?(?:label|send|prompt|agent):/.test(t)) out[3] = 'A button at the end, in agents that have them.'; return out; }
    if (rec.mixed) out[0] = 'It depends on the agent. The list below says what each one gets.'; else if (swap) out[0] = /\$ARGUMENTS|\{ARGS\}/.test(t) ? 'Takes the sign out and puts your text in.' : 'Swaps a word before the agent sees it.';
    out[1] = { 'Heading': 'Uses it to find its way. It is a label, not an order.', 'Hidden note': 'Can still read it, though it does not show on the page.', 'Wrapper': 'Sees where a block starts, and treats what is inside as text.', 'Wrapper for your words': 'Sees where your words start, and treats them as text.', 'Wrapper for a command': 'Sees that the next lines are meant to be run.', 'Slot for your words': 'Reads your words here.', 'Command': 'Runs it in the terminal.', 'Sample file': 'Copies the shape and fills it in.', 'Text to print or save': 'Copies the shape and fills in the blanks.', 'Table': 'Copies the shape and fills it in.', 'Box to tick': 'Works through it and ticks it.', 'Sample': 'Takes it as a model for its own text.', 'Limit': 'Has to stay within it. Only the words hold it back.', 'Firm rule': 'Has to obey it. Only the words make it do so.', 'Condition': 'Judges if it applies, and then acts.', 'Introduces what follows': 'Reads it as the title of the lines below.', 'Instruction': 'Does it.', 'Detail': 'Takes it into account.' }[r];
    if (r === 'Command' || /\{SCRIPT\}|`git [a-z]|`mkdir |\bscripts\/[\w/.-]+\.(?:sh|ps1|py)\b|!`/.test(t)) out[2] = 'Runs for real, and its answer goes back to the agent.';
    if (u.kind === 'code' && (r === 'Text to print or save' || r === 'Sample file')) out[3] = 'Ends up in the chat or in a file.';
    else if (r === 'Heading' || r === 'Limit' || r === 'Firm rule' && /\bNOT\b/.test(t)) return out;
    else if (/(?<!\bnot )\b(?:write|save|create|append|persist)\b[^.]*(?:\.md|\.json|file|directory|folder)|^\W*output\W+[\w/.-]+\.md\b/i.test(t.replace(/\b(?:do|never)\W+not\W+/gi, 'not ')) && !/\bdo\W+not\W+write\b/i.test(t)) out[3] = 'A file changes.';
    else if (/\b(?:tell|ask|warn|inform) (?:the )?user\b|^\W*(?:\d+\.\s*)?\W*(?:report|display|output|print|show|ask|present|summari[sz]e)\b/i.test(t)) out[3] = 'You see it in the chat.';
    return out;
  }
  return { units, key, flat, received, role, path, isKit };
});
