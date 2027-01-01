// The layers of control around the skills: permissions, hooks, tool servers, tool grants, plugin files, background programs.
// Reads settings and plugin files as data. Nothing in them is run. Event names and rules for Claude Code come from
// code.claude.com/docs (hooks, plugins reference), read on Dec 30, 2026. Other agents: only their own names are matched, not their rules.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./vendor/js-yaml.min.js')); else root.SkillControl = make(root.jsyaml); })(typeof self !== 'undefined' ? self : this, yaml => {
  const dir = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '', base = p => p.slice(p.lastIndexOf('/') + 1), uniq = a => [...new Set(a)], list = x => x == null ? [] : Array.isArray(x) ? x : [x];
  const obj = x => x && typeof x === 'object' && !Array.isArray(x), txt = x => typeof x === 'string' ? x : x == null ? '' : JSON.stringify(x);
  const CLAUDE = 'SessionStart Setup UserPromptSubmit UserPromptExpansion PreSkillShellCommand PreToolUse PermissionRequest PermissionDenied PostToolUse PostToolUseFailure PostToolBatch Notification MessageDisplay SubagentStart SubagentStop TaskCreated TaskCompleted Stop StopFailure Interrupt TeammateIdle InstructionsLoaded ConfigChange CwdChanged DirectoryAdded FileChanged WorktreeCreate WorktreeRemove PreCompact PostCompact PreModelSwitch PostModelSwitch Elicitation ElicitationResult SessionEnd'.split(' ');
  const BLOCKS = new Set('PreToolUse UserPromptSubmit UserPromptExpansion PreSkillShellCommand Stop SubagentStop TeammateIdle TaskCreated TaskCompleted ConfigChange PostToolBatch PreCompact PreModelSwitch Elicitation ElicitationResult WorktreeCreate WorktreeRemove PermissionRequest'.split(' '));
  // Where in a session an event falls, for any agent's way of writing it.
  const STAGES = [['start', 'A session starts'], ['prompt', 'You send a message'], ['before', 'Before a tool runs'], ['after', 'After a tool ran'], ['stop', 'The agent stops'], ['other', 'At other moments']];
  const stage = ev => { const e = ev.replace(/[_-]/g, '').toLowerCase(); return /^(sessionstart|setup|subagentstart|instructionsloaded)$/.test(e) ? 'start' : /prompt|beforeagent/.test(e) ? 'prompt' : /^(pretooluse|permission(request|denied)|preskillshellcommand|before(tool|shell|mcp|readfile|tabfile)\w*|pretool)$/.test(e) ? 'before' : /^(posttool\w*|after(tool|shell|mcp|fileedit|tabfile)\w*|filechanged)$/.test(e) ? 'after' : /^(stop\w*|subagentstop|sessionend|afteragent\w*|taskcompleted|teammateidle|interrupt|erroroccurred)$/.test(e) ? 'stop' : 'other'; };
  const agentOf = p => /(^|\/)\.claude(-plugin)?\//.test(p) ? 'Claude Code' : /(^|\/)\.cursor(-plugin)?\/|hooks-cursor/.test(p) ? 'Cursor' : /(^|\/)\.codex(-plugin)?\/|hooks-codex/.test(p) ? 'Codex' : /(^|\/)\.gemini\//.test(p) ? 'Gemini CLI' : /(^|\/)\.github\//.test(p) ? 'GitHub Copilot' : '';
  const lineOf = (t, ...keys) => { const L = t.split('\n'); let at = 0; for (const k of keys) { if (k == null || k === '') continue; const esc = JSON.stringify(String(k)).slice(1, -1), i = L.findIndex((x, n) => n >= at && x.includes(esc)); if (i >= 0) at = i; } return at + 1; };
  // the folder that a plugin's or a project's paths start from
  const homeOf = p => { const m = p.match(/^(.*?)(?:^|\/)\.(?:claude|cursor|codex|gemini|github|agents|claude-plugin|cursor-plugin|codex-plugin|[a-z]+-plugin)\//); if (m) return m[1]; return /(?:^|\/)hooks\/[^/]+$/.test(p) ? dir(dir(p)) : dir(p); };

  function hooksIn(o) { // finds event maps in any of the shapes agents use
    const out = [], isHook = x => obj(x) && (typeof x.command === 'string' || typeof x.bash === 'string' || typeof x.powershell === 'string' || typeof x.url === 'string' || typeof x.prompt === 'string' || typeof x.tool === 'string' && typeof x.server === 'string');
    (function walk(x, deep) { if (!obj(x) || deep > 4) return; for (const [ev, v] of Object.entries(x)) {
      if (Array.isArray(v) && v.some(e => isHook(e) || obj(e) && Array.isArray(e.hooks))) { for (const e of v) { if (!obj(e)) continue; if (Array.isArray(e.hooks)) { for (const h of e.hooks) if (isHook(h)) out.push({ ev, matcher: txt(e.matcher), h }); } else if (isHook(e)) out.push({ ev, matcher: txt(e.matcher), h: e }); } }
      else if (obj(v)) walk(v, deep + 1);
    } })(o, 0);
    return out;
  }
  const tidy = p => { const o = []; for (const s of p.split('/')) { if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); } return o.join('/'); };
  function targets(M, h, home, from) { // the files of this set that a command starts
    const all = [h.command, h.bash, h.powershell, ...list(h.args)].filter(x => typeof x === 'string'), out = [];
    for (const c of all) {
      for (const m of c.matchAll(/\$\{?(?:\w*PLUGIN_ROOT|CLAUDE_PROJECT_DIR|\w*PROJECT_DIR|extensionPath)\}?["']?[\\/]+["']?((?:[\w.@-]+[\\/])*[\w.@-]+)/g)) out.push({ ref: m[1].replace(/\\/g, '/'), sure: true });
      if (!/\$\{?\w*(?:PLUGIN_ROOT|PROJECT_DIR)/.test(c)) for (const m of c.matchAll(/(?<![\w$}/.~-])(?:\.\/)?((?:[\w.@-]+\/)+[\w.@-]+\.(?:sh|bash|py|js|mjs|cjs|ts|ps1|rb|cmd|bat))(?![\w/])/g)) out.push({ ref: m[1], sure: false });
    }
    const words = all.join(' ').match(/[\w.-]+/g) || [], seen = new Set(), found = out.filter(x => !seen.has(x.ref) && seen.add(x.ref)).map(x => { const p = [home ? home + '/' + x.ref : x.ref, x.ref, (from ? from + '/' : '') + x.ref].map(tidy).find(q => M.names.has(q) || M.dirs.has(q)) || (!x.sure && [...M.names].find(q => q.endsWith('/' + x.ref.split('/').slice(-2).join('/')))) || (() => { for (let d = home; d; d = dir(d)) if (M.names.has(dir(d) ? dir(d) + '/' + x.ref : x.ref)) return dir(d) ? dir(d) + '/' + x.ref : x.ref; return null; })(); return { ...x, file: p }; });
    for (const f of found.slice()) if (f.file) for (const w of words) { const q = (dir(f.file) ? dir(f.file) + '/' : '') + w; if (w.length > 3 && q !== f.file && M.names.has(q) && !found.some(x => x.file === q)) found.push({ ref: q, sure: false, file: q }); } // a runner that is told which script to start
    return found;
  }

  function layers(M) {
    if (M._control) return M._control;
    const out = { hooks: [], rules: [], servers: [], grants: [], plugins: [], programs: [], faults: [], files: [] }, hasClaude = p => [...M.names].some(q => q.startsWith((homeOf(p) ? homeOf(p) + '/' : '') + '.claude-plugin/'));
    const fault = (path, line, level, type, title, why, fix) => out.faults.push({ path, line, level, type, title, why, fix });
    const addHooks = (found, p, t, who, home) => { for (const { ev, matcher, h } of found) {
      const cmd = h.command || h.bash || h.powershell || h.url || h.prompt || (h.server ? `${h.server}: ${h.tool}` : ''), kind = h.type && h.type !== 'command' ? h.type : h.url ? 'http' : h.prompt ? 'prompt' : 'command', claude = who === 'Claude Code', line = lineOf(t, ev, matcher, cmd.slice(0, 60)), run = targets(M, h, home, dir(p));
      const x = { ev, stage: stage(ev), matcher, kind, cmd, args: list(h.args).map(txt), path: p, line, who, run, blocks: claude ? BLOCKS.has(ev) && !h.async : null, closed: h.onFailure === 'block', only: txt(h.if) };
      out.hooks.push(x); const n = `${ev} hook`;
      if (claude && !CLAUDE.includes(ev)) { const near = CLAUDE.find(c => c.toLowerCase() === ev.replace(/[_-]/g, '').toLowerCase()); fault(p, line, near ? 'proven' : 'likely', 'Hook', `${ev} is not a moment Claude Code knows`, near ? 'The name has to match letter by letter, so this hook never runs.' : 'If the name is wrong, the hook never runs and nothing tells you.', near); }
      for (const f of run) if (!f.file && [...M.names].filter(q => q.startsWith(home ? home + '/' : '')).length > 1) fault(p, line, f.sure ? 'proven' : 'likely', 'Hook', `The ${n} starts ${f.ref}, which is not there`, 'The hook fails each time. In Claude Code a hook that cannot start lets the action go on, unless onFailure is set to block.');
      if (claude && !h.args && /\$\{user_config\./.test(cmd)) fault(p, line, 'proven', 'Hook', `The ${n} uses user_config in a shell command`, 'Claude Code refuses that, so the hook fails instead of running. Read CLAUDE_PLUGIN_OPTION_NAME, or use args.');
    } };
    for (const p of Object.keys(M.files)) {
      if (!/\.json$/i.test(p) || /(^|\/)(node_modules|fixtures?|tests?|evals?|__tests__)\//.test(p)) continue; const b = base(p), t = M.files[p];
      const settings = /(^|\/)\.(?:claude|gemini)\/settings(?:\.local)?\.json$/.test(p), hookFile = /(^|\/)hooks\/[\w.-]+\.json$/.test(p) || b === 'hooks.json' || /(^|\/)\.github\/hooks\/.+\.json$/.test(p), plugin = b === 'plugin.json' || b === 'gemini-extension.json', mcp = /^\.?mcp\.json$/.test(b), mon = /(^|\/)monitors\/monitors\.json$/.test(p), lsp = b === '.lsp.json';
      if (!(settings || hookFile || plugin || mcp || mon || lsp)) continue;
      let d; try { d = JSON.parse(t.replace(/^\uFEFF/, '')); } catch (e) { fault(p, +(String(e.message).match(/line (\d+)/) || [])[1] || (() => { const m = String(e.message).match(/position (\d+)/); return m ? t.slice(0, +m[1]).split('\n').length : 1; })(), 'proven', 'Settings file', `${b} cannot be read`, 'It is not valid JSON, so the agent skips it. Every hook, rule or server in it is off.'); continue; }
      out.files.push(p); const home = homeOf(p), who = agentOf(p) || (hookFile && !/hooks-(?!claude)/.test(b) && !/(^|\/)\.[a-z]+\//.test(p) && (hasClaude(p) || hooksIn(d).some(h => CLAUDE.includes(h.ev))) ? 'Claude Code' : '');
      if (hookFile || settings || plugin && obj(d.hooks)) addHooks(hooksIn(settings || plugin ? { hooks: d.hooks } : d), p, t, who, home);
      if (hookFile && who === 'Claude Code' && !obj(d.hooks) && hooksIn(d).length) fault(p, 1, 'proven', 'Hook', `${b} has no "hooks" around its events`, 'Claude Code needs that outer name in a hooks file, so it does not load this one.');
      if (settings) { const q = obj(d.permissions) ? d.permissions : {}; for (const k of ['deny', 'ask', 'allow']) for (const r of list(q[k])) out.rules.push({ kind: k, rule: txt(r), path: p, line: lineOf(t, k, txt(r)), who }); if (q.defaultMode) out.rules.push({ kind: 'mode', rule: txt(q.defaultMode), path: p, line: lineOf(t, 'defaultMode'), who }); if (obj(d.sandbox)) out.rules.push({ kind: 'sandbox', rule: d.sandbox.enabled === false ? 'off' : 'on', path: p, line: lineOf(t, 'sandbox'), who }); if (d.disableAllHooks === true) out.rules.push({ kind: 'mode', rule: 'all hooks off', path: p, line: lineOf(t, 'disableAllHooks'), who }); }
      const srv = mcp ? d.mcpServers || d.servers || d : settings || plugin ? d.mcpServers : null; if (obj(srv)) for (const [n, s] of Object.entries(srv)) if (obj(s)) { const run = s.command ? targets(M, { command: s.command, args: s.args }, home) : []; out.servers.push({ name: n, reach: txt(s.url || s.serverUrl || s.httpUrl) || [s.command, ...list(s.args)].map(txt).join(' '), remote: !!(s.url || s.serverUrl || s.httpUrl), path: p, line: lineOf(t, n), who, run }); if (/^http:\/\/(?!localhost|127\.|\[::1\])/.test(txt(s.url))) fault(p, lineOf(t, n, s.url), 'likely', 'Tool server', `${n} is reached without encryption`, 'The address starts with http, so what is sent can be read or changed on the way.'); for (const f of run) if (f.sure && !f.file) fault(p, lineOf(t, n), 'proven', 'Tool server', `The server ${n} starts ${f.ref}, which is not there`, 'It cannot start, so none of its tools are there.'); }
      if (mon) for (const m of Array.isArray(d) ? d : list(d.monitors)) if (obj(m)) out.programs.push({ kind: 'Runs in the background', name: txt(m.name), cmd: txt(m.command), path: p, line: lineOf(t, m.name), who, run: targets(M, m, home) });
      if (lsp && obj(d)) for (const [n, s] of Object.entries(d)) if (obj(s)) out.programs.push({ kind: 'Language server', name: n, cmd: [s.command, ...list(s.args)].map(txt).join(' '), path: p, line: lineOf(t, n), who, run: [] });
      if (plugin) {
        const claude = /(^|\/)\.claude-plugin\/plugin\.json$/.test(p), parts = [];
        for (const k of ['skills', 'commands', 'agents', 'hooks', 'mcpServers', 'lspServers', 'outputStyles', 'workflows']) for (const v of obj(d[k]) ? (k === 'commands' ? Object.values(d[k]).map(c => c && c.source) : []) : list(d[k])) if (typeof v === 'string') {
          parts.push({ k, v }); if (/^https?:/.test(v)) continue; const rel = v.replace(/^\.\//, '').replace(/\/+$/, ''), full = [home, rel === '.' ? '' : rel].filter(Boolean).join('/'), here = !full || M.names.has(full) || M.dirs.has(full), ln = lineOf(t, k, v);
          if (claude && /(^|\/)\.\.(\/|$)/.test(v)) fault(p, ln, 'proven', 'Plugin file', `${k} points outside the plugin`, `${v} leaves the plugin folder, so Claude Code does not load it.`);
          else if (claude && !/^\.\//.test(v) && !(k === 'skills' && v === '.')) fault(p, ln, 'proven', 'Plugin file', `The path for ${k} has to start with ./`, `Claude Code refuses "${v}".`, './' + v);
          else if (!here) fault(p, ln, claude ? 'proven' : 'likely', 'Plugin file', `${v} is not there`, `The plugin file names it for ${k}, so that part does not load.`);
        }
        if (claude && !(typeof d.name === 'string' && d.name)) fault(p, 1, 'proven', 'Plugin file', 'The plugin has no name', 'A name is the one thing plugin.json needs.');
        out.plugins.push({ name: txt(d.name) || base(home) || 'plugin', version: txt(d.version), path: p, line: 1, who: agentOf(p) || (b === 'gemini-extension.json' ? 'Gemini CLI' : ''), parts });
      }
    }
    for (const s of M.skills) { const fm = s.doc.fm || {}, t = s.doc.lines.join('\n'), at = k => 1 + s.doc.lines.findIndex(L => new RegExp('^' + k + '\\s*:').test(L));
      if (obj(fm.hooks)) addHooks(hooksIn({ hooks: fm.hooks }).map(x => ({ ...x })), s.path, t, 'Claude Code', s.dir);
      for (const k of ['allowed-tools', 'disallowed-tools', 'tools']) if (fm[k] != null) { const v = Array.isArray(fm[k]) ? fm[k].map(txt) : txt(fm[k]).split(/[,\s]+(?![^(]*\))/).filter(Boolean); out.grants.push({ skill: s.id, kind: k, tools: v, path: s.path, line: at(k) }); }
    }
    for (const x of out.hooks) if (x.path && M.skills.some(s => s.path === x.path)) x.skill = M.skills.find(s => s.path === x.path).id;
    out.addons = M.exts.flatMap(x => x.hooks.map(h => ({ ev: h.event, cmd: h.command, optional: h.optional, path: x.path, line: h.line, name: x.name || x.id, readers: h.readers })));
    out.scripts = Object.values(M.scripts).map(s => { const p = s.path, by = uniq([...M.edges.filter(e => e.kind === 'runs' && e.script === p).map(e => e.from), ...M.skills.filter(k => k.calls.some(c => c.file === p)).map(k => k.id)]), hook = uniq(out.hooks.filter(h => h.run.some(f => f.file === p)).map(h => h.ev)); return { path: p, by, hook }; });
    return M._control = out;
  }
  return { layers, STAGES, stage, CLAUDE };
});
