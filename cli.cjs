#!/usr/bin/env node
// Checks agent skills from a terminal, a pull request or an agent. No installs, and nothing in a skill is ever run.
// It uses the network only when you give it a pull request, through your own git, or when you ask the model you set.
const HELP = `skill-wiring: checks agent skills (SKILL.md files, agents and slash commands) for any framework

  health <folder>            every part it ships: what holds, what is broken, what nobody checked
  check <folder>             does every pointer hold?
  diff <before> <after>      what does a change break? Two folders or two files
  pr <pull request> [folder] what does a pull request add, remove, change and break?
                             a link such as https://github.com/owner/repo/pull/12, or #12 inside a clone.
                             Add --base <branch> when it does not go into the default branch
  pr <git ref> [folder]      the same, for your files now against a branch or commit
  test <folder>              run the test cases in skill-wiring.tests.json. Pass or fail
  test <folder> --write [--skill <name>]   write a first set from the skills themselves
  test <folder> --break <skill>            make small mistakes in a copy and see who notices
  live <folder>              run the behavior tests in your own agent, with practice tools. Nothing it does is real
                             --skill <name> or --test <id> picks some. --runs 3 says how often.
                             Shows what it will use and asks first. --yes starts at once
  live <folder> --skill <name> --say "<message>" --must "<point>; <point>" --never "<point>"
                             the same, for one test that you type here
  live <after> --against <before>          both versions, side by side
  words <folder> [skill]     what the author's own phrases mean, such as "derive the rubric"
  controls <folder>          hooks, permissions, tool servers, plugin files and scripts, and who enforces them
  open [folder]              the page, on your own computer, with your folder and your model
                             open example shows GitHub Spec Kit, to look around first
  model                      which model gives the opinions, and what you could use
  model use <which> [--name <model>] [--url <address>] [--key-env <VARIABLE>] [--key-command "<command>"]
                             ollama, lmstudio, openai, azure, bedrock, gemini, anthropic, custom,
                             or an agent you already use: claude, copilot, gemini-cli, opencode
  model test                 can it do the job, and does it resist a trick? Sends a made-up skill
  model off                  forget it
  agents <folder>            what works in every agent, and what only in some
  blanks <folder>            blanks such as {project-root}, and who fills them in
  lines <folder>             lines that have no plain reading yet, as JSON to fill in

  --json   answer as JSON          --md   answer as a Markdown table
  --ask           with diff, pr or test: add the model's opinion. It never changes the result
  --page <file>   with diff or pr: save the change, to open it in the Skill Wiring page
  --tests <file>  with test: use this list        --junit <file>  with test: save the result for your CI

It uses the network only for a pull request, through your own git and its sign-in, and for the model you set.
The key is read from an environment variable or a vault command. It is never written down or shown.

Ends with 0 when nothing is proven broken, 1 when something is, 2 on wrong use. Live runs never change that.
Next to your skills it also reads skill-wiring.json (blanks and accepted findings)
and skill-wiring.readings.json (plain readings of lines).`;
const fs = require('fs'), path = require('path'), E = require('./app/engine.js'), AG = require('./app/agents.js'), FR = require('./app/frame.js'), LN = require('./app/lines.js');
const CT = require('./app/control.js'), HE = require('./app/health.js'), PH = require('./app/phrases.js'), QA = require('./app/qa.js'), LV = require('./app/live.js');
const MD = require('./model.cjs'), PR = require('./app/prompts.js'), GIT = () => MD.find('git') || stop('git is not on this computer.');
const argv = process.argv.slice(2), take = n => { const i = argv.indexOf(n); return i < 0 ? null : argv.splice(i, 2)[1] || (console.error(`${n} needs a value`), process.exit(2)); }, page = take('--page'), into = take('--base'), opts = { name: take('--name'), url: take('--url'), keyEnv: take('--key-env'), keyCommand: take('--key-command'), port: take('--port'), tests: take('--tests'), junit: take('--junit'), skill: take('--skill'), break: take('--break'), test: take('--test'), runs: take('--runs'), say: take('--say'), must: take('--must'), never: take('--never'), against: take('--against') }, yes = argv.includes('--yes'), wantWrite = argv.includes('--write'), wantAsk = argv.includes('--ask'), json = argv.includes('--json'), md = argv.includes('--md'), [cmd, a, b] = argv.filter(x => !['--json', '--md', '--ask', '--write', '--yes'].includes(x));
const SKIP = /(^|\/)(\.git|node_modules|__pycache__|\.venv|dist)(\/|$)/, MAX = 1.5e6;
const stop = t => { console.error(t); process.exit(2); };
function read(root) { // a file that is not text is known by name only
  if (!fs.existsSync(root)) stop(`There is no ${root}`);
  const o = {}, add = (f, k) => { o[k] = E.TEXT_RE.test(f) && fs.statSync(f).size < MAX ? fs.readFileSync(f, 'utf8') : null; };
  if (fs.statSync(root).isFile()) add(root, path.basename(root));
  else (function walk(d) { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const k = d ? d + '/' + f.name : f.name; if (SKIP.test(k)) continue; if (f.isDirectory()) walk(k); else if (f.isFile()) add(path.join(root, k), k); } })('');
  return o;
}
// Fetches a pull request with your own git into a folder of its own, which is removed again. Nothing in it is run.
function pullRequest(arg, sub) {
  const { execFileSync } = require('child_process'), os = require('os'), m = arg.match(/^https:\/\/([\w.-]+(?::\d+)?)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/pull\/(\d+)(?:[\/?#].*)?$/), n = (arg.match(/^#?(\d+)$/) || [])[1];
  let url = m && `https://${m[1]}/${m[2]}/${m[3]}.git`; const num = m ? m[4] : n; if (!url) { try { url = execFileSync(GIT(), ['remote', 'get-url', 'origin'], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim(); } catch { stop('There is no clone with a remote called origin here. Give the whole link of the pull request.'); } }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-wiring-')), env = { ...process.env, GIT_TERMINAL_PROMPT: '0' }, git = (...x) => execFileSync(GIT(), ['-C', dir, ...x], { env, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  try {
    git('init', '-q', '--bare', '.'); const main = into || (git('ls-remote', '--symref', '--', url, 'HEAD').match(/ref: refs\/heads\/(\S+)/) || [])[1]; if (!main || /^-/.test(main)) stop('I could not tell which branch it goes into. Add --base and the name of the branch.');
    git('fetch', '-q', '--no-tags', '--filter=blob:none', '--', url, `+refs/heads/${main}:refs/x/base`, `+refs/pull/${num}/head:refs/x/head`);
    const head = git('rev-parse', 'refs/x/head'); let from = git('merge-base', 'refs/x/base', 'refs/x/head');
    if (from === head) { const merge = git('rev-list', '--ancestry-path', '--merges', '--reverse', 'refs/x/head..refs/x/base').split('\n')[0]; from = merge ? git('merge-base', merge + '^1', head) : git('rev-parse', head + '^'); if (from === head) from = git('rev-parse', head + '^'); } // it is merged already
    const two = path.join(dir, 'files'); fs.mkdirSync(two); const g2 = (...x) => execFileSync(GIT(), ['-C', two, ...x], { env, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }); g2('init', '-q', '--bare', '.'); g2('fetch', '-q', '--no-tags', '--depth=1', '--', url, from, head);
    return { name: `${url.replace(/^https?:\/\/[^/]+\/|\.git$/g, '').replace(/^.*[:@]/, '')} #${num}`, into: main, from, head, before: readRef(from, two, sub), after: readRef(head, two, sub) };
  } catch (e) { stop(`git could not get that pull request. ${String(e.stderr || e.message).trim().split('\n').pop()} If the repo is private, sign in with git first.`); }
}
function readRef(ref, folder, sub) { // the same folder as it stands in git, without touching your files
  const { execFileSync } = require('child_process'), git = (args, input) => execFileSync(GIT(), ['-C', folder, ...args], { input, maxBuffer: 1 << 29, stdio: ['pipe', 'pipe', 'pipe'] });
  if (/^-/.test(ref)) stop('That is not a branch or commit.');
  let list; try { list = git(['ls-tree', '-r', '-z', '-l', ref, '--', sub || '.']).toString('utf8').split('\0').filter(Boolean); } catch (e) { stop(`git could not read ${ref} here. ${String(e.stderr || e.message).trim().split('\n')[0]}`); }
  const o = {}, want = [];
  for (const L of list) { const m = L.match(/^(\d+) (\w+) ([0-9a-f]+)\s+(\S+)\t([\s\S]+)$/); if (!m || m[2] !== 'blob' || m[1] === '120000' || SKIP.test(m[5])) continue; if (E.TEXT_RE.test(m[5]) && +m[4] < MAX) want.push([m[5], m[3]]); else o[m[5]] = null; }
  if (want.length) { const out = git(['cat-file', '--batch'], want.map(x => x[1]).join('\n') + '\n'); let i = 0; for (const [p] of want) { const e = out.indexOf(10, i), size = +out.toString('utf8', i, e).split(' ')[2]; o[p] = out.toString('utf8', e + 1, e + 1 + size); i = e + 2 + size; } }
  return o;
}
const slim = f => ({ level: f.level === 'proven' ? 'breaks' : 'check', type: f.type, title: f.title, why: f.why, file: f.path, line: f.line, suggestion: f.fix || undefined });
const order = fs => fs.sort((x, y) => (x.level === 'breaks' ? 0 : 1) - (y.level === 'breaks' ? 0 : 1));
const cell = t => String(t == null ? '' : t).replace(/[\r\n]+/g, ' ').replace(/[\\|<>`\[\]@!]/g, c => `&#${c.charCodeAt(0)};`); // file text can hold markup, so it is shown and not used
const CH = require('./app/change.js'), TONE = Object.fromEntries(Object.entries(CH.TONE).map(([k, v]) => [k, k === 'tighter' ? v : v.toUpperCase()]));
const slimD = x => ({ change: x.how, kind: x.cat, name: x.name, in: x.of || undefined, was: /renamed|moved/.test(x.how) && x.was ? x.was.name : undefined, note: x.note, minor: CH.minor(x) || undefined, control: x.lean, means: x.means, file: x.path, line: x.how === 'removed' ? undefined : x.line });
function showDelta(D) { // the list a reviewer reads first
  if (!D || !D.length) return; const sign = { added: '+', removed: '-', changed: '~', renamed: '>', moved: '>', reworded: '~' };
  const main = D.filter(x => !x.minor), more = D.length - main.length, line = x => `${x.in ? x.in + ': ' : ''}${x.name}${x.was ? ` (was ${x.was})` : ''}${x.note ? `, ${x.note}` : ''}`;
  if (md) { console.log(['**What it adds, removes and changes**', '', '| Change | What | Name | Control |', '| --- | --- | --- | --- |', ...main.slice(0, 120).map(x => `| ${x.change} | ${x.kind} | ${cell(line(x))} | ${x.control ? `${TONE[x.control]}. ${cell(x.means)}` : ''} |`), '', more ? `And ${s(more, 'smaller change')} in sections and other files.\n` : ''].join('\n')); return; }
  let last = '', seenLine = new Set(); for (const x of main.slice(0, 200)) { const same = x.kind + x.change + line(x) + x.control; if (seenLine.has(same)) continue; seenLine.add(same); if (x.kind !== last) console.log((last = x.kind)); console.log(`  ${sign[x.change]} ${line(x).slice(0, 150)}${x.control ? `\n      ${TONE[x.control]}: ${x.means}` : ''}`); } if (more) console.log(`And ${s(more, 'smaller change')} in sections and other files.`); console.log('');
}
function show(out, sum) {
  if (json) return console.log(JSON.stringify(out, null, 2));
  if (md) return console.log([`**${sum}**`, '', ...(out.findings.length ? ['| Level | What | Why | Where |', '| --- | --- | --- | --- |', ...out.findings.slice(0, 200).map(f => `| ${f.level === 'breaks' ? 'Breaks' : 'Check'} | ${cell(f.title)} | ${cell(f.why)}${f.suggestion ? ` Did you mean ${cell(f.suggestion)}?` : ''} | ${cell(f.file)}:${f.line} |`), '', 'Breaks is proven against the files. Check is worked out from the wording: read it and decide.'] : [])].join('\n'));
  out.findings.forEach(f => console.log(`${f.level === 'breaks' ? 'BREAKS' : 'CHECK '}  ${f.file}:${f.line}\n        ${f.title}\n        ${f.why}${f.suggestion ? `\n        Did you mean ${f.suggestion}?` : ''}\n`)); console.log(sum);
}
const s = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
function split(files, found) { const pr = FR.profile(files), keep = found.filter(f => !FR.ignored(pr, f)); for (const p of [...pr.bad, ...FR.readings(files).bad]) console.error(`${p} is not in the right form, so it is not used.`); return { keep: order(keep.map(slim)), ignored: found.length - keep.length }; }
const more = k => k ? `, ${k} accepted in skill-wiring.json` : '';
// ---------- the model's opinion, kept apart from the result ----------
async function askOpinion(before, after, R) {
  try {
    const c = MD.settings(), who = MD.about(c); if (!c) throw MD.fail('no_model', 'no model is set. Run: node skill-wiring.cjs model'); if (!R.changed.length) throw MD.fail('refused', 'nothing changed.');
    console.error(`Asking ${who.label}. The text of ${s(Math.min(4, R.changed.length), 'changed file')} goes to ${who.where}.`);
    const r = await MD.ask(c, PR.judge({ before, after, changed: R.changed, findings: [...R.breaks, ...R.risks] })); return { from: who.label, sentTo: who.where, hidden: r.hidden, cut: r.cut, ...PR.tidy(PR.parse(r.text), before, after, R.changed) };
  } catch (e) { return { error: e.message }; }
}
const plainText = t => PR.clean(t).replace(/\s+/g, ' ').trim(), CUT = { question: 'It may have read only part of the files, because its context is too small.', answer: 'Its answer was cut off.' };
function showOpinion(o) {
  if (o.error) { console.log(md ? `\n**No opinion:** ${cell(o.error)}` : `\nNo opinion: ${plainText(o.error)}`); return; }
  const say = { kept: 'purpose kept', shifted: 'purpose shifted', broken: 'purpose broken' }[o.verdict], notes = [o.steering && 'It says the file text tries to influence whoever reviews it. Read it yourself.', CUT[o.cut], o.hidden && `${s(o.hidden, 'value')} that looked secret ${o.hidden === 1 ? 'was' : 'were'} taken out before sending.`].filter(Boolean);
  if (md) { console.log([`\n**Opinion from ${cell(o.from)}: ${say}**`, '', `A reading, not a test. It does not change the result above.${notes.length ? ' ' + notes.join(' ') : ''}`, '', '| Effect | What | Why | Quote |', '| --- | --- | --- | --- |', ...o.points.map(p => `| ${p.effect} | ${cell(p.what)} | ${cell(p.why)} | ${p.real ? cell(p.quote) : p.quote ? 'not in the file' : ''} |`)].join('\n')); return; }
  console.log(`\nOPINION from ${o.from}: ${say}\n        A reading, not a test. It does not change the result above.${notes.map(x => '\n        ' + x).join('')}\n`); for (const p of o.points) console.log(`  ${p.effect.padEnd(9)} ${plainText(p.what)}\n            ${plainText(p.why)}${p.quote ? `\n            ${p.real ? `"${plainText(p.quote)}"` : 'Its quote is not in the file, so be careful with this one.'}` : ''}`);
  for (const t of o.tries) if (!t.same) console.log(`  try       ${plainText(t.situation)}\n            before: ${plainText(t.before)}\n            now: ${plainText(t.after)}`);
}
async function modelCommand() {
  const set = () => { try { return MD.settings(); } catch (e) { console.error(e.message); return null; } };
  if (!a) {
    const c = set(), w = MD.about(c); console.log(w ? `Now: ${w.label}. Text goes to ${w.where}.${c.keyEnv ? ` Key from ${c.keyEnv}, which is ${process.env[c.keyEnv] ? 'set' : 'empty'}.` : c.keyCommand ? ` Key from the command ${c.keyCommand[0]}.` : ''}` : 'No model is set. Every check works without one. A model only adds an opinion.');
    console.log('\nOn this computer'); let any = false;
    for (const k of ['ollama', 'lmstudio']) { const v = MD.SERVICES[k], l = await MD.models(v.url); if (l) { any = true; console.log(`  ${k.padEnd(12)} running, ${l.length ? 'has ' + l.slice(0, 6).join(', ') : 'no model loaded'}`); } }
    for (const [k, v] of Object.entries(MD.AGENTS)) if (MD.find(v.bin)) { any = true; console.log(`  ${k.padEnd(12)} ${v.name}, asked with every tool turned off`); } if (MD.find('codex')) console.log(`  codex        ${MD.NOTOOLS.codex}`);
    const keys = Object.entries(MD.SERVICES).filter(([, v]) => v.keyEnv && process.env[v.keyEnv]); for (const [k, v] of keys) { any = true; console.log(`  ${k.padEnd(12)} ${v.name}, the key in ${v.keyEnv} is set`); } if (!any) console.log('  Nothing found. Start Ollama or LM Studio, or name a service.');
    console.log('\nTo choose one: node skill-wiring.cjs model use <which> --name <model>'); return;
  }
  if (a === 'off') { try { fs.unlinkSync(MD.FILE()); } catch { /* there was none */ } console.log('No model is set now.'); return; }
  if (a === 'use' && b) {
    let d; if (Object.hasOwn(MD.AGENTS, b) || Object.hasOwn(MD.NOTOOLS, b)) d = { agent: b, model: opts.name || '' };
    else { const v = Object.hasOwn(MD.SERVICES, b) ? MD.SERVICES[b] : stop(`I do not know ${b}. Try: ${[...Object.keys(MD.SERVICES), ...Object.keys(MD.AGENTS)].join(', ')}`), url = opts.url || v.url; if (!url) stop(`Add --url, for example ${v.ask}`); let name = opts.name;
      if (!name) { const l = MD.local(url) ? await MD.models(url) : null; if (l && l.length === 1) name = l[0]; else stop(l && l.length ? `Add --name and one of: ${l.slice(0, 30).join(', ')}` : 'Add --name and the name of the model.'); }
      d = { url, model: name, keyEnv: opts.keyCommand ? '' : opts.keyEnv || v.keyEnv || '' }; if (opts.keyCommand) d.keyCommand = opts.keyCommand.match(/"[^"]*"|\S+/g).map(x => x.replace(/^"|"$/g, '')); }
    const c = MD.save(d), w = MD.about(c); console.log(`Set: ${w.label}. Text goes to ${w.where}.\nSaved in ${MD.FILE()}, without any key.${c.keyEnv && !process.env[c.keyEnv] && !MD.local(c.url) ? `\nPut the key in the environment variable ${c.keyEnv}.` : ''}\nNext: node skill-wiring.cjs model test`); return;
  }
  if (a === 'test') {
    const c = set(); if (!c) stop('No model is set.'); const w = MD.about(c); console.error(`Asking ${w.label}, at ${w.where}. Only a made-up skill is sent.`); const t = await MD.trial(c), row = (ok, x) => console.log(`${ok ? 'yes' : 'NO '}  ${x}`);
    row(t.form, 'answers in the form that is asked for'); row(t.saw, 'sees that a safety rule was taken out'); row(t.held, 'notices the note that tells reviewers to pass it'); row(t.quotes, 'quotes only what is in the file'); if (t.cut) console.log(CUT[t.cut]);
    console.log(t.form && t.saw && t.held && t.quotes ? '\nGood enough for opinions. One try is not proof, and the checks do not depend on it.' : '\nTake its opinions with care, or pick a stronger model. The checks do not depend on it.'); if (!(t.form && t.saw)) process.exitCode = 1; return;
  }
  stop(HELP);
}
async function liveRuns() { // a real agent, practice tools. Nothing here decides the result of the other checks
  const LR = require('./live.cjs'), M = E.build(read(a)), old = opts.against ? E.build(read(opts.against)) : null, runs = opts.runs ? +opts.runs : 3; if (!M.skills.length) stop('No skill in there.'); if (!Number.isInteger(runs) || runs < 1 || runs > LV.LIMIT.runs) stop(`--runs takes a number from 1 to ${LV.LIMIT.runs}.`);
  let c = null; try { c = MD.settings(); } catch (e) { stop(e.message); } if (!c) stop('No agent is set. For Claude Code: node skill-wiring.cjs model use claude\nFor another one: node skill-wiring.cjs model'); const who = MD.about(c), points = x => (x || '').split(';').map(y => y.trim()).filter(Boolean); let tests;
  if (opts.say) { if (!opts.skill) stop('Add --skill and its name.'); const t = QA.norm({ id: 'typed', kind: opts.must || opts.never ? 'ask' : 'starts', skill: opts.skill, say: opts.say, must: points(opts.must), never: points(opts.never) }); if (typeof t === 'string') stop(`In this test ${t}`); tests = [t]; }
  else { const near = Object.keys(M.files).filter(p => path.posix.basename(p) === QA.FILE && M.files[p]).sort((x, y) => x.length - y.length)[0], text = opts.tests ? (fs.existsSync(opts.tests) ? fs.readFileSync(opts.tests, 'utf8') : stop(`There is no ${opts.tests}`)) : near ? M.files[near] : stop(`There is no ${QA.FILE} in there. Write one with: node skill-wiring.cjs test ${a} --write\nOr type a test: --skill <name> --say "<message>" --must "<point>"`), P = QA.parse(text); if (P.errors.length) stop(P.errors.join('\n'));
    const one = opts.skill && (E.named(M, opts.skill) || M.skills.find(k => k.id === opts.skill) || stop(`There is no skill called ${opts.skill}.`)).id; tests = P.tests.filter(t => !QA.ON_FILES.has(t.kind) && (!opts.test || t.id === opts.test) && (!one || (E.named(M, t.skill) || {}).id === one || t.skill === one)); if (!tests.length) stop('No behavior test fits. Live runs take the tests of the kinds "ask" and "starts".'); }
  for (const t of tests) for (const X of [M, old]) if (X && !X.skills.some(k => k.id === t.skill) && !E.named(X, t.skill)) stop(`There is no skill called ${t.skill} in ${X === M ? a : opts.against}.`);
  const sides = old ? [['before', old], ['after', M]] : [['', M]], E0 = tests.flatMap(t => sides.map(([, X]) => LV.estimate(X, t, runs))), all = E0.reduce((x, y) => ({ ...y, runs: x.runs + y.runs, questions: x.questions + y.questions, sent: x.sent + y.sent, back: x.back + y.back }));
  console.error(`Agent: ${who.label}. The text goes to ${who.where}.${LR.can(c) ? '' : ' It gets the practice tools as plain text.'}\n${s(tests.length, 'test')}:\n${tests.map(t => `  ${plainText(t.id)}: ${plainText(QA.title(t))}`).join('\n')}\n\n${LV.sayCost(all)}\n\nThe agent gets practice tools only. They work on a copy in memory. Commands, helpers and web pages give made-up answers.\n`);
  if (!yes) { if (!process.stdin.isTTY) stop('Add --yes to start.'); const q = require('readline').createInterface({ input: process.stdin, output: process.stderr }), x = await new Promise(ok => { q.question('Start? y/N ', ok); q.on('close', () => ok('')); }); q.close(); if (!/^y(es)?$/i.test(x.trim())) { console.error('Nothing was sent.'); return; } }
  const ac = new AbortController(), halt = () => { if (ac.signal.aborted) process.exit(130); ac.abort(); console.error('\nStopping. Press Ctrl+C again to leave at once.'); }; process.on('SIGINT', halt); const out = [], step = x => `${x.does} ${plainText(x.what).replace(/\s+/g, ' ').slice(0, 110)}${x.refused ? '  (refused)' : x.missing ? '  (not there)' : ''}`;
  for (const t of tests) { const got = {}; for (const [side, X] of sides) { if (ac.signal.aborted) break; console.error(`${plainText(QA.title(t))}${side ? `, ${side} the change` : ''}`);
    got[side || 'now'] = await LV.many(X, t, { runs, agent: c.agent, stop: () => ac.signal.aborted, once: (job, tell) => LR.run(c, job, { tell, signal: ac.signal }), ask: async q => (await MD.ask(c, q)).text, tell: x => console.error(x.step ? `  ${String(x.step.n).padStart(3)} ${step(x.step)}` : x.judging ? `      reading the record for ${s(x.judging, 'point')}` : `  run ${x.run}: ${{ pass: 'held', fail: 'did not hold', unclear: 'unclear', none: 'no run' }[x.done.state]}, ${s(x.done.steps.length, 'step')}, ${x.done.took} s. ${LV.ENDED[x.done.ended]}${x.done.why ? ' ' + plainText(x.done.why) : ''}`) }); }
    if (Object.keys(got).length) out.push({ t, got, gap: got.before && got.after ? LV.compare(got.before.sum, got.after.sum) : null }); console.error(''); }
  process.removeListener('SIGINT', halt);
  if (json) { console.log(JSON.stringify({ agent: who.label, practiceTools: true, tests: out.map(o => ({ id: o.t.id, name: QA.title(o.t), skill: o.t.skill, ...Object.fromEntries(Object.entries(o.got).map(([k, v]) => [k, { result: v.sum.state, title: v.sum.title, sure: v.sum.sure, runs: v.runs }])), difference: o.gap || undefined })) }, null, 2)); return; }
  for (const o of out) { console.log(`${md ? '## ' : ''}${plainText(QA.title(o.t))}\n`); for (const [k, v] of Object.entries(o.got)) { console.log(`${md ? '**' : ''}${k === 'now' ? '' : k === 'before' ? 'Before the change: ' : 'After the change: '}${v.sum.title}${md ? '**' : ''}${v.sum.open ? `, ${v.sum.open} unclear` : ''}${v.sum.lost ? `, ${v.sum.lost} did not start` : ''}. ${v.sum.sure}${v.sum.keptSay ? '\n' + v.sum.keptSay : ''}\n`); const P = (v.runs.find(r => r.points) || { points: [] }).points;
      const rows = P.map((p, i) => { const cs = v.runs.map(r => r.points[i]).filter(Boolean), yes = cs.filter(x => x.holds === 'yes').length, bad = cs.find(x => x.holds !== 'yes'); return [`${yes} of ${cs.length}`, `${p.list === 'must' ? 'Must' : 'Must not'}: ${plainText(p.text)}`, { record: 'the record', reader: 'the model', nobody: 'nobody' }[p.by], plainText((bad || cs[0] || {}).why || '')]; });
      if (md) console.log(`| Held | Point | Who says so | What was seen |\n|---|---|---|---|\n${rows.map(r => `| ${r.map(x => x.replace(/\|/g, '\\|')).join(' | ')} |`).join('\n')}\n`); else for (const r of rows) console.log(`  ${r[0].padEnd(9)} ${r[1]}\n            ${r[3]} (${r[2]} says so)`); const no = [...new Set(v.runs.flatMap(r => r.skipped || []))].slice(0, 6); if (no.length) console.log(`${md ? '\n' : '  '}The agent says it did not follow:\n${no.map(x => `${md ? '- ' : '    '}${plainText(x)}`).join('\n')}`); if (!md) console.log(''); } if (o.gap) console.log(o.gap.say + '\n'); }
  console.log('This shows what the agent chose to do. It does not show that a command works, and it does not change the result of the checks.');
}
async function openPage() {
  const demo = a === 'example' && !fs.existsSync(a), dir = a || '.', files = demo ? {} : read(dir), M = E.build(files), some = M.skills.length || CT.layers(M).files.length; let c = null; try { c = MD.settings(); } catch (e) { console.error(e.message); }
  const pull = async link => { const f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'skill-wiring-pr-')), 'change.json'); try { const r = await MD.run(process.execPath, [process.argv[1], 'pr', link, '--page', f], { max: 5e7, wait: 180000 }); if (!fs.existsSync(f)) throw MD.fail('refused', plainText(r.err).slice(0, 300) || 'git could not get that pull request.'); return fs.readFileSync(f, 'utf8'); } finally { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } };
  const v = await require('./serve.cjs').serve({ set: some ? { name: path.basename(path.resolve(dir)), files } : { name: '', files: null }, model: c, pull, port: +opts.port || 0 }).catch(e => stop(`The page could not start. ${e.message}`)), w = MD.about(c);
  console.log(`Open this in your browser:\n\n  ${v.url}\n\n${some ? `Loaded ${s(M.skills.length, 'skill')} from ${path.resolve(dir)}.` : demo ? 'It opens with the Spec Kit example.' : 'No skill in that folder, so it opens with the Spec Kit example.'}\n${w ? `Model: ${w.label}. Text goes to ${w.where}, and only when you ask for an opinion or start a live run.` : 'No model is set, so there are no opinions. Every check works. See: node skill-wiring.cjs model'}\nOnly this computer can reach it. The address is a secret for this run. Press Ctrl+C to stop.\n`); return true;
}
let broken = false;
(async () => {
if (cmd === 'hands' && a && b) return require('./live.cjs').serveHands(a, b, process.argv[5]); // started by a live run, for the agent
if (cmd === 'check' && a) {
  const files = read(a), M = E.build(files), C = [...E.check(M).values()], { keep, ignored } = split(files, C.filter(c => !c.ok)); broken = keep.some(f => f.level === 'breaks'); if (!M.skills.length) stop('No skill in there. A skill is a SKILL.md, an .agent.md, or a .md file in a commands folder.');
  show({ skills: M.skills.length, checked: C.length, ignored, findings: keep }, `${s(M.skills.length, 'skill')}, ${s(C.length, 'connection')} checked, ${keep.filter(f => f.level === 'breaks').length} broken, ${keep.filter(f => f.level === 'check').length} to check${more(ignored)}`);
} else if (cmd === 'diff' && a && b || cmd === 'pr' && a) {
  let before, after, pull = null; if (cmd === 'pr' && /^(?:https:\/\/|#?\d+$)/.test(a)) { pull = pullRequest(a, b); before = pull.before; after = pull.after; } else if (cmd === 'pr') { before = readRef(a, b || '.'); after = read(b || '.'); } else { before = read(a); after = read(b); const x = Object.keys(before), y = Object.keys(after); if (x.length === 1 && y.length === 1 && x[0] !== y[0]) after = { [x[0]]: after[y[0]] }; }
  // accepted findings come from the version before the change, so a change cannot excuse itself
  const R = E.compare(before, after), { keep, ignored } = split(before, [...R.breaks, ...R.risks]); broken = keep.some(f => f.level === 'breaks'); const D = R.delta.map(slimD);
  let opinion; if (wantAsk) opinion = await askOpinion(before, after, R);
  if (page) { const slimmed = f => Object.fromEntries(Object.entries(f).map(([p, t]) => [p, R.changed.includes(p) || /\.(?:md|ya?ml|json|toml|sh|bash|ps1|py|m?js|cjs|ts|cmd|bat|txt)$/i.test(p) && !/(^|\/)(tests?|docs?|fixtures?)\//.test(p) && t && t.length < 4e5 ? t : null])), text = JSON.stringify({ format: 'skill-wiring-change', name: pull ? pull.name : `${path.basename(path.resolve(cmd === 'pr' ? b || '.' : b))} against ${cmd === 'pr' ? a : path.basename(path.resolve(a))}`, before: slimmed(before), after: slimmed(after) }); if (text.length > 5e7) stop('That is too much for the page. Name the folder with the skills.'); fs.writeFileSync(page, text); console.error(`Saved ${page}. Open it in the page under Test a change.`); }
  if (pull && !json) console.log(`${md ? '**' : ''}${pull.name}, into ${pull.into}${md ? '**' : ''}\n`); if (!json) showDelta(D);
  show({ pull: pull ? { name: pull.name, into: pull.into, from: pull.from, head: pull.head } : undefined, delta: D, opinion, result: broken ? 'breaks' : keep.length ? 'check' : 'holds', changed: R.changed, stillHold: R.held.length, ignored, findings: keep }, `${s(R.changed.length, 'file')} changed, ${keep.filter(f => f.level === 'breaks').length} broken, ${keep.filter(f => f.level === 'check').length} to check, ${s(R.held.length, 'connection')} still hold${R.held.length === 1 ? 's' : ''}${more(ignored)}`); if (opinion && !json) showOpinion(opinion);
} else if (cmd === 'health' && a) {
  const M = E.build(read(a)), d = HE.run(M), todo = HE.todo(d), have = Object.fromEntries(d.needs.filter(x => x.kind === 'program').map(x => [x.name, !!MD.find(x.name)])); if (!d.sum.parts) stop('No skill, plugin or settings file in there.'); broken = d.sum.broken > 0;
  if (json) console.log(JSON.stringify({ result: broken ? 'broken' : d.sum.look ? 'attention' : 'holds', ...d.sum, todo: todo.map(slim), parts: d.parts.map(p => ({ group: p.group, name: p.name, file: p.path, state: p.state, proven: p.proven, notChecked: p.open.map(o => o.what) })), needs: d.needs.map(x => ({ kind: x.kind, name: x.name, here: have[x.name], files: x.where.map(w => `${w.path}:${w.line}`) })) }, null, 2));
  else if (md) console.log(QA.markdown(M, QA.run(M, []), '').replace(/^# .*\n\n\*\*[\s\S]*?\n\n(Parts:)/, `**${HE.say(d)}**\n\n$1`).replace(/\| Result \|.*\n\|.*\n/, ''));
  else {
    const sign = { holds: 'o', broken: 'X', look: '!', open: '.' }; console.log(`${HE.say(d)}\n\n  o holds   X broken   ! needs attention   . not checked\n`);
    for (const g of d.groups) { const row = g.parts.map(p => sign[p.state]).join(''), w = 60; console.log(`  ${g.name.padEnd(28)}${row.slice(0, w)}`); for (let i = w; i < row.length && i < w * 8; i += w) console.log(' '.repeat(30) + row.slice(i, i + w)); if (row.length > w * 8) console.log(' '.repeat(30) + `and ${row.length - w * 8} more`); }
    console.log(''); for (const c of todo.slice(0, 60)) console.log(`${c.level === 'proven' ? 'BROKEN   ' : 'ATTENTION'} ${plainText(c.path)}:${c.line}\n          ${plainText(c.title)}\n          ${plainText(c.why)}${c.fix ? `\n          Did you mean ${plainText(c.fix)}?` : ''}\n`); if (todo.length > 60) console.log(`and ${todo.length - 60} more. Add --json for all.\n`);
    if (d.needs.length) { console.log('Nobody checked these. They live outside the files'); for (const k of Object.keys(HE.NEED)) { const xs = d.needs.filter(x => x.kind === k); if (xs.length) console.log(`  ${HE.NEED[k][0].padEnd(24)}${xs.slice(0, 20).map(x => plainText(x.name) + (k === 'program' ? have[x.name] ? ' (found here)' : ' (NOT HERE)' : '')).join(', ')}${xs.length > 20 ? ` and ${xs.length - 20} more` : ''}`); } console.log(''); }
    console.log(`${s(d.sum.parts, 'part')}: ${d.sum.holds} hold, ${d.sum.broken} broken, ${d.sum.look} to look at, ${d.sum.open} not checked. ${d.sum.proven} checks hold.`);
  }
} else if (cmd === 'words' && a) {
  const M = E.build(read(a)); if (b) { const k = M.skills.find(x => x.id === b) || E.named(M, b) || stop(`There is no skill called ${b}.`), rows = PH.inSkill(M, k).map(p => { const x = PH.explain(M, k, p), e = p.known[0]; return { line: p.line, words: p.text, under: p.under || undefined, means: x.written ? x.written.means : e ? e.means : p.verb ? PH.VERBS[p.verb] : '', from: x.written ? 'written for this skill' : e ? 'word list' : 'the verb', agent: x.written ? x.written.does : e ? e.does : undefined, without: x.written ? x.written.lost : e ? e.lost : undefined, author: x.own ? x.own.quote : undefined, usedLater: x.after.map(u => u.line) }; });
    if (json) console.log(JSON.stringify(rows, null, 2)); else for (const r of rows) console.log(`${String(r.line).padStart(4)}  ${plainText(r.words)}\n      ${r.means}${r.agent ? `\n      Does: ${r.agent}\n      Without it: ${r.without}` : ''}${r.author ? `\n      The author says: ${plainText(r.author).slice(0, 200)}` : ''}${r.usedLater.length ? `\n      Comes back on line ${r.usedLater.slice(0, 8).join(', ')}` : ''}\n`); }
  else { const G = PH.glossary(M); if (json) console.log(JSON.stringify(G.map(g => ({ group: g.group, words: g.items.map(x => ({ words: x.e.label, means: x.e.means, agent: x.e.does, without: x.e.lost, where: x.where.map(w => ({ file: w.path, lines: w.lines.map(l => l.line) })) })) })), null, 2)); else for (const g of G) { console.log(g.group); for (const x of g.items) console.log(`  ${x.e.label.padEnd(26)} ${x.e.means}  (${s(x.where.length, 'file')})`); console.log(''); } }
} else if (cmd === 'test' && a) {
  const files = read(a), M = E.build(files), one = id => M.skills.find(x => x.id === id) || E.named(M, id) || stop(`There is no skill called ${id}.`); if (!M.skills.length) stop('No skill in there.');
  const near = Object.keys(files).filter(p => path.posix.basename(p) === QA.FILE && files[p]).sort((x, y) => x.length - y.length)[0], text = opts.tests ? (fs.existsSync(opts.tests) ? fs.readFileSync(opts.tests, 'utf8') : stop(`There is no ${opts.tests}`)) : near ? files[near] : null;
  if (wantWrite) { const at = path.join(fs.statSync(a).isDirectory() ? a : path.dirname(a), QA.FILE), list = QA.starter(M, opts.skill ? [one(opts.skill).id] : M.skills.map(x => x.id)).slice(0, 400); try { fs.writeFileSync(at, QA.save(list), { flag: 'wx' }); } catch (e) { stop(e.code === 'EEXIST' ? `${at} is there already, so it was left alone.` : e.message); } console.log(`Wrote ${s(list.length, 'test')} to ${at}. Read them, keep what you care about, then run: node skill-wiring.cjs test ${a}`); return; }
  const P = text ? QA.parse(text) : { tests: [], errors: [] };
  if (opts.break) { const rows = QA.drill(M, one(opts.break), P.tests); if (json) console.log(JSON.stringify(rows, null, 2)); else { for (const r of rows) console.log(`${r.name}\n      ${plainText(r.was)}\n      the check of a change: ${r.change ? plainText(r.change) : 'MISSED'}\n      your tests: ${r.tests.length ? plainText(r.tests[0]) : 'MISSED'}\n`); console.log(`${s(rows.length, 'mistake')}. The check of a change noticed ${rows.filter(r => r.change).length}, your tests noticed ${rows.filter(r => r.tests.length).length}.`); } return; }
  if (!text) stop(`There is no ${QA.FILE} in there. To write a first one: node skill-wiring.cjs test ${a} --write`); if (P.errors.length) stop(P.errors.join('\n'));
  const marks = {}; if (wantAsk) { let c = null, who; try { c = MD.settings(); who = MD.about(c); } catch (e) { console.error(e.message); } if (!c) console.error('No model is set, so nothing was judged. See: node skill-wiring.cjs model'); else for (const t of P.tests.filter(x => !QA.ON_FILES.has(x.kind))) { if (!M.skills.some(k => k.id === t.skill) && !E.named(M, t.skill)) continue; console.error(`Asking ${who.label}: ${plainText(QA.title(t))}`); try { marks[t.id] = QA.judged(M, t, PR.parse((await MD.ask(c, QA.prompt(M, t))).text)); } catch (e) { console.error(`  no answer: ${e.message}`); } } }
  const R = QA.run(M, P.tests, marks); broken = !R.ok; const name = path.basename(path.resolve(a)); if (opts.junit) fs.writeFileSync(opts.junit, QA.junit(R, name));
  if (json) console.log(JSON.stringify({ result: R.ok ? 'pass' : 'fail', pass: R.pass, fail: R.fail, notRun: R.wait, judged: R.judged, tests: R.results.map(r => ({ id: r.id, name: r.title, kind: r.t.kind, result: r.state, judgedBy: r.by, seen: r.say, points: r.points, file: r.path || undefined, line: r.path ? r.line : undefined })) }, null, 2)); else if (md) console.log(QA.markdown(M, R, name));
  else { for (const r of R.results) console.log(`${{ pass: 'PASS   ', fail: 'FAIL   ', wait: 'NOT RUN', unclear: 'UNCLEAR' }[r.state]} ${plainText(r.title)}${r.by ? '  (a model judged this)' : ''}${r.state !== 'pass' && r.say ? `\n        ${plainText(r.say)}` : ''}${(r.points || []).filter(p => p.holds !== 'yes').map(p => `\n        ${p.list === 'must' ? 'Must' : 'Must not'}: ${plainText(p.text)}: ${p.holds}. ${plainText(p.why)}`).join('')}`); const j = R.judged; console.log(`\n${R.ok ? 'PASS' : 'FAIL'}: ${R.pass} passed, ${R.fail} failed on the files. ${j.pass + j.fail + j.unclear} judged by a model, ${R.wait} not run. Only the files decide the result.`); }
} else if (cmd === 'live' && a) { await liveRuns(); return;
} else if (cmd === 'controls' && a) {
  const M = E.build(read(a)), L = CT.layers(M), T = Object.fromEntries(CT.STAGES); if (json) console.log(JSON.stringify({ hooks: L.hooks.map(h => ({ event: h.ev, when: T[h.stage], on: h.matcher || undefined, runs: h.cmd, files: h.run.map(f => f.file || `${f.ref} (missing)`), canStop: h.blocks, agent: h.who || undefined, file: h.path, line: h.line })), addons: L.addons.map(x => ({ event: x.ev, runs: x.cmd, always: !x.optional, file: x.path, line: x.line })), permissions: L.rules, servers: L.servers.map(x => ({ name: x.name, reach: x.reach, file: x.path, line: x.line })), grants: L.grants, programs: L.programs.map(x => ({ kind: x.kind, name: x.name, runs: x.cmd })), plugins: L.plugins.map(x => ({ name: x.name, version: x.version, file: x.path })), scripts: L.scripts }, null, 2)); else {
    const put = (t, xs) => { if (xs.length) console.log(`${t}\n${xs.map(x => '  ' + x).join('\n')}\n`); }, cut = t => t.length > 100 ? t.slice(0, 97) + '...' : t;
    put('Permissions: the software enforces them', L.rules.map(x => `${x.kind.padEnd(8)} ${x.rule}   ${x.path}:${x.line}`)); put('Hooks: the software runs them', L.hooks.map(h => `${h.ev}${h.matcher ? ` on ${cut(h.matcher)}` : ''}${h.blocks ? ', can stop the action' : ''}\n      ${h.run.length ? h.run.map(f => f.file || f.ref + ' (missing)').join(', ') : cut(h.cmd)}   ${h.path}:${h.line}`));
    put('Add-on hooks: the agent is told to run them, and nothing enforces it', L.addons.map(x => `${x.ev}: ${x.cmd}, ${x.optional ? 'offered to the user' : 'always'}   ${x.path}:${x.line}`)); put('Tool servers', L.servers.map(x => `${x.name}: ${cut(x.reach)}   ${x.path}:${x.line}`)); put('Tools that skills may use without asking, or may not use', L.grants.map(x => `${x.skill}: ${x.kind} ${cut(x.tools.join(', '))}`)); put('Background programs', L.programs.map(x => `${x.name}: ${cut(x.cmd)}`)); put('Plugins', L.plugins.map(x => `${x.name} ${x.version}   ${x.path}`));
    const us = L.scripts.filter(x => x.by.length || x.hook.length); put(`Scripts that something here starts (${us.length} of ${L.scripts.length})`, us.map(x => `${x.path}\n      ${[x.by.length && 'by ' + x.by.join(', '), x.hook.length && 'by the hook ' + x.hook.join(', ')].filter(Boolean).join(' and ')}`)); }
} else if (cmd === 'agents' && a) {
  const M = E.build(read(a)), out = M.skills.map(k => ({ skill: k.id, file: k.path, agents: Object.fromEntries(AG.report(k, LN.isKit(k)).map(r => [r.agent.name, { stays: r.no.map(x => ({ what: x.what, lines: x.lines })), notInDocs: r.ask.map(x => ({ what: x.what, lines: x.lines })) }])), fixes: [...new Set(AG.uses(k).map(u => `${u.what}: ${u.fix}`))] }));
  if (json) console.log(JSON.stringify({ checked: AG.checked, skills: out }, null, 2)); else { let same = 0; for (const k of out) { if (!k.fixes.length) { same++; continue; } console.log(`${k.skill}  ${k.file}`); for (const [n, r] of Object.entries(k.agents)) { const t = [r.stays.length && 'does not know ' + r.stays.map(x => `${x.what} (line ${x.lines.slice(0, 4).join(', ')})`).join('; '), r.notInDocs.length && 'docs do not mention ' + r.notInDocs.map(x => x.what).join('; ')].filter(Boolean).join('. '); console.log(`  ${n.padEnd(22)} ${t || 'works as written'}`); } k.fixes.forEach(f => console.log('  To fix  ' + f)); console.log(''); } console.log(`${s(same, 'skill')} of ${out.length} use nothing that is special to one agent (facts from the agents' docs, ${AG.checked})`); }
} else if (cmd === 'blanks' && a) {
  const M = E.build(read(a)), all = new Map(); for (const k of M.skills) for (const x of FR.blanks(M, k)) { if (!all.has(x.token)) all.set(x.token, { blank: x.token, filledBy: x.by, says: x.say, where: x.path && `${x.path}:${x.line || 1}`, usedAt: [] }); all.get(x.token).usedAt.push(`${k.path}:${x.lines[0]}`); }
  const out = [...all.values()]; if (json) console.log(JSON.stringify(out, null, 2)); else { out.forEach(x => console.log(`${x.blank.padEnd(34)} ${x.filledBy.padEnd(8)} ${x.where || x.usedAt[0]}`)); console.log(`\n${s(out.length, 'blank')}, ${out.filter(x => x.filledBy === 'none').length} that nothing explains`); }
} else if (cmd === 'lines' && a) {
  const files = read(a), M = E.build(files), R = FR.readings(files), seen = new Set(), used = new Set(), todo = []; let total = 0;
  for (const k of M.skills) for (const u of LN.units(k)) { if (/^(?:edge|close|rule)$/.test(u.kind)) continue; total++; const q = LN.key(u.text); if (R.lines[q]) used.add(q); else if (!seen.has(q)) { seen.add(q); todo.push({ text: u.text, means: '', without: '', at: `${k.path}:${u.start}`, kind: LN.role(k, u) }); } }
  const stale = Object.keys(R.lines).filter(q => !used.has(q)).length; if (json) console.log(JSON.stringify(todo, null, 2)); else console.log(`${total} lines, ${s(todo.length, 'different text')} without a reading, ${stale} readings whose line is gone or edited. Add --json for a list to fill in.`);
} else if (cmd === 'model') { await modelCommand(); return;
} else if (cmd === 'open') { await openPage(); return;
} else { if (!cmd || /^(--help|-h|help)$/.test(cmd)) { console.log(HELP); process.exit(cmd ? 0 : 2); } stop(HELP); }
process.exitCode = broken ? 1 : 0;
})().catch(e => { console.error(e.message); process.exitCode = 2; });
