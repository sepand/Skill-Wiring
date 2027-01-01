// What each agent does with a skill file. Checked Dec 30, 2026 in the agents' own docs, and in their source code where it is open.
// yes = it does this; no = it does not, seen in its code or its docs; ask = its docs do not mention it, so do not count on it.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.SkillAgents = make(); })(typeof self !== 'undefined' ? self : this, () => {
  const AGENTS = [
    { id: 'any', name: 'Any agent', long: 'the open Agent Skills standard', start: 'The agent picks it by its description.', dir: 'It depends on the agent. .agents/skills/ is read by most.', src: 'https://agentskills.io/specification' },
    { id: 'claude', name: 'Claude Code', start: '/name', dir: '.claude/skills/', src: 'https://code.claude.com/docs/en/skills', kit: { sep: '-', pre: '/' } },
    { id: 'copilot', name: 'GitHub Copilot', long: 'GitHub Copilot in VS Code and in the terminal', start: '/name', dir: '.github/skills/, .claude/skills/ or .agents/skills/', src: 'https://code.visualstudio.com/docs/agents/reference/agent-skills-reference', kit: { sep: '-', pre: '/' } },
    { id: 'codex', name: 'Codex', start: '$name', dir: '.agents/skills/', src: 'https://learn.chatgpt.com/docs/build-skills', kit: { sep: '-', pre: '$' } },
    { id: 'gemini', name: 'Gemini CLI', start: '/name', dir: '.gemini/skills/ or .agents/skills/', src: 'https://geminicli.com/docs/cli/skills/', kit: { sep: '.', pre: '/', swaps: true } },
    { id: 'opencode', name: 'OpenCode', start: '@name', dir: '.opencode/skills/, .claude/skills/ or .agents/skills/', src: 'https://opencode.ai/v2/docs/skills/', kit: { sep: '.', pre: '/', swaps: true } },
    { id: 'grok', name: 'Cursor (Grok Build)', long: 'Grok Build, where Cursor\'s own docs now lead', start: '/name', dir: '.cursor/skills/, .grok/skills/ or .agents/skills/', src: 'https://docs.grok.com/build/agents-window/skills', kit: { sep: '-', pre: '/' } },
  ];
  const [Y, N, Q] = ['yes', 'no', 'ask'], order = ['claude', 'copilot', 'codex', 'gemini', 'opencode', 'grok'];
  const row = (std, ...v) => ({ any: std, ...Object.fromEntries(order.map((k, i) => [k, v[i]])) });
  // id: [what it is, pattern, where to look (body | setting), support, what happens where it does not work, how to make it work everywhere]
  const F = {
    args: ['$ARGUMENTS', /\$ARGUMENTS\b(?!\[)/, 'body', row(N, Y, Q, N, N, N, Q), 'The sign stays in the text. What you typed reaches the agent in your own message, not here.', 'Add one line such as: "If $ARGUMENTS is still shown as a word, use what the user wrote in the message."'],
    argn: ['$0, $1 and named arguments', /\$ARGUMENTS\[\d+\]|(?<![\w\\$>~+(|])\$\d(?![\w,%+|])(?!\.\d)(?!\s*(?:\||of\b|per\b|to\b))/, 'body', row(N, Y, Q, N, N, N, Q), 'The sign stays in the text, and the agent has to guess what belongs there.', 'Say in words what you expect, such as "the issue number the user gave".'],
    shell: ['!`command`', /(?:^|\s)!`[^`]+`/, 'body', row(N, Y, Q, N, N, N, Q), 'Nothing runs by itself. The agent sees the command as text, and may run it or not.', 'Write it as a step: "Run `git status` and use what it prints."'],
    env: ['${CLAUDE_...}', /\$\{CLAUDE_[A-Z_]+\}/, 'body', row(N, Y, Q, N, N, N, Q), 'The sign stays in the text, so a path built with it leads nowhere.', 'Use a path from the skill\'s own folder, such as scripts/check.py. Every agent knows that folder.'],
    gargs: ['{{args}}', /\{\{args\}\}/, 'body', row(N, N, Q, N, N, N, Q), 'Gemini CLI swaps it in its command files, which end in .toml, and not in a skill. Elsewhere it stays as text.', 'Say in words what you expect from the user.'],
    ginject: ['!{command}, @{file}', /(?:^|\s)[!@]\{[^}\s][^}]*\}/, 'body', row(N, N, Q, N, N, N, Q), 'Gemini CLI does this in its command files, which end in .toml, and not in a skill. Elsewhere it stays as text.', 'Write it as a step: run this command, or read this file.'],
    input: ['${input:name}', /\$\{input:[^}]+\}/, 'body', row(N, N, Q, N, N, N, Q), 'VS Code fills this in inside prompt files. Its docs do not mention it for skills. Elsewhere it stays as text.', 'Say in words what you expect from the user.'],
    'allowed-tools': ['allowed-tools', /^allowed-tools\s*:/, 'setting', row(Q, Y, Y, N, N, N, Q), 'It is ignored, so the agent asks before each tool as usual.', 'Nothing breaks. In the open standard this field is marked as experimental.'],
    'argument-hint': ['argument-hint', /^argument-hint\s*:/, 'setting', row(N, Y, Y, N, N, N, Q), 'It is ignored. Users see no hint.', 'Nothing breaks.'],
    'user-invocable': ['user-invocable', /^user-invocable\s*:/, 'setting', row(N, Y, Y, N, N, N, Q), 'It is ignored, so the skill still shows in the menu.', 'Nothing breaks, but do not use it to hide something that matters.'],
    'disable-model-invocation': ['disable-model-invocation', /^disable-model-invocation\s*:/, 'setting', row(N, Y, Y, N, N, Y, Y), 'It is ignored, so the agent can still start the skill by itself.', 'For Codex, set allow_implicit_invocation: false in agents/openai.yaml. For other agents, say in the description that it is only for when the user asks.'],
    context: ['context: fork', /^context\s*:/, 'setting', row(N, Y, Y, N, N, N, Q), 'It is ignored, so the skill runs in the same talk and fills it up.', 'Ask for a short summary at the end. In VS Code it needs a setting to be turned on.'],
    paths: ['paths', /^paths\s*:/, 'setting', row(N, Y, Q, N, N, N, Y), 'It is ignored, so the skill is offered for every file.', 'Name the kinds of files in the description too.'],
    model: ['model, effort', /^(?:model|effort)\s*:/, 'setting', row(N, Y, Q, N, N, N, Q), 'It is ignored, so the skill runs on whatever model is in use.', 'Nothing breaks.'],
    hooks: ['hooks', /^hooks\s*:/, 'setting', row(N, Y, Q, N, N, N, Q), 'It is ignored, so those commands never run.', 'Do not rely on it for a safety check. Set hooks up in each agent\'s own settings.'],
    ccode: ['Claude Code settings', /^(?:when_to_use|arguments|disallowed-tools|agent|background|shell)\s*:/, 'setting', row(N, Y, Q, N, N, N, Q), 'It is ignored without an error.', 'Do not rely on it for a limit that matters. Say it in the text too.'],
    handoffs: ['handoffs', /^handoffs\s*:/, 'setting', row(N, N, Q, N, N, N, Q), 'VS Code shows these buttons for custom agents, which are .agent.md files. Its docs do not mention them for skills. Elsewhere they are ignored.', 'Name the next skill in the last step of the text.'],
    tools: ['tools', /^tools\s*:/, 'setting', row(N, N, Q, N, N, N, Q), 'It belongs to custom agent files, not to skills. In a skill it is ignored.', 'Say in the text which tools the skill needs.'],
  };
  const byId = Object.fromEntries(AGENTS.map(a => [a.id, a]));
  const inSetting = (doc, i) => i > 0 && i < doc.fmEnd;
  const cache = new WeakMap();
  // Every line that uses something not all agents have.
  function uses(s) {
    if (cache.has(s.doc)) return cache.get(s.doc);
    const out = [], hinted = s.doc.lines.slice(0, s.doc.fmEnd).some(L => /^argument/.test(L)) || s.doc.lines.some(L => /\$ARGUMENTS\b/.test(L));
    s.doc.lines.forEach((L, i) => { for (const id in F) { const f = F[id]; if ((f[2] === 'setting') !== inSetting(s.doc, i) || i === 0 || i === s.doc.fmEnd) continue; if (id === 'handoffs' && s.form === 'agent') continue; if (id === 'tools' && s.form === 'agent') continue; if (id === 'argn' && !hinted && !/`[^`]*\$(?:ARGUMENTS\[)?\d[^`]*`/.test(L.replace(/`[^`]*\$0`/g, ''))) continue; if (f[1].test(L)) out.push({ id, line: i + 1, what: f[0], how: f[3], miss: f[4], fix: f[5] }); } });
    cache.set(s.doc, out); return out;
  }
  // Per agent: what this skill uses that the agent does not have, or does not document.
  function report(s, kit) {
    return AGENTS.filter(a => a.id !== 'any').map(a => {
      const g = new Map();
      for (const u of uses(s)) { let st = u.how[a.id]; if (kit && a.kit && a.kit.swaps && u.id === 'args') st = Y; if (kit && a.id === 'copilot' && u.id === 'handoffs') st = Q; if (st === Y) continue; const k = u.id; if (!g.has(k)) g.set(k, { ...u, state: st, lines: [] }); g.get(k).lines.push(u.line); }
      const all = [...g.values()], body = all.filter(x => F[x.id][2] === 'body');
      return { agent: a, no: all.filter(x => x.state === N), ask: all.filter(x => x.state === Q), body, ok: !all.length };
    });
  }
  // Words of words.js that belong to one of these, or to Spec Kit alone.
  const WORD = { '$ARGUMENTS': 'args', '$ARGUMENTS[0], $0': 'argn', '!`command`': 'shell', '${CLAUDE_SKILL_DIR}': 'env', 'handoffs': 'handoffs', 'send: true': 'handoffs', 'allowed-tools': 'allowed-tools', 'disallowed-tools': 'ccode', 'tools': 'tools', 'disable-model-invocation': 'disable-model-invocation', 'user-invocable': 'user-invocable', 'argument-hint': 'argument-hint', 'arguments': 'ccode', 'when_to_use': 'ccode', 'context: fork': 'context', 'model': 'model', 'hooks (settings)': 'hooks', 'paths (settings)': 'paths', '{SCRIPT}': 'kit', '{ARGS}': 'kit', '__SPECKIT_COMMAND_...__': 'kit', '__AGENT__': 'kit', 'scripts': 'kit', 'EXECUTE_COMMAND': 'kit' };
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const say = id => { if (id === 'kit') return 'Only Spec Kit knows this. In any other skill it stays as plain text.'; const f = F[id]; if (!f) return ''; const g = v => order.filter(k => f[3][k] === v).map(k => byId[k].name), y = g(Y), n = g(N), q = g(Q); return [y.length ? `In a SKILL.md it works in ${list(y)}.` : 'No agent here documents it for skills.', n.length ? `Not in ${list(n)}.` : '', q.length ? `The docs of ${list(q)} do not mention it.` : ''].filter(Boolean).join(' '); };
  const short = id => id === 'kit' ? 'Spec Kit only' : works(id).length === 1 ? `${works(id)[0]} only` : 'Not in every agent';
  const works = id => order.filter(k => F[id][3][k] === Y).map(k => byId[k].name);
  return { AGENTS, FEATURES: F, WORD, byId, uses, report, works, say, short, list, state: (id, a) => F[id][3][a], checked: 'Dec 30, 2026' };
});
