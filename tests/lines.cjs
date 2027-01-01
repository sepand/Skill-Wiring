// Checks the line by line reading: every line has one, an edited line loses it, and the swaps come out as Spec Kit and Claude Code do them.
const { E, specKit } = require('./load.cjs'), L = require('../app/lines.js'), W = require('../app/words.js'), D = require('../app/data/lines.json').lines;
let bad = 0; const ok = (what, x, more) => { if (!x) bad++; console.log(x ? 'ok  ' : 'FAIL', what, x ? '' : more || ''); };
const M = E.build(specKit()), by = n => M.skills.find(s => s.short === n), text = x => x.bits.map(b => b.t).join('');
let all = 0, none = [], lost = 0; const used = new Set();
for (const s of M.skills) {
  const us = L.units(s), seen = new Set(); for (const u of us) for (let i = u.start; i <= u.end; i++) seen.add(i);
  s.doc.lines.forEach((t, i) => { if (t.trim() && !seen.has(i + 1)) lost++; });
  for (const u of us) { const k = L.key(u.text); used.add(k); if (['edge', 'close', 'rule'].includes(u.kind)) continue; all++; if (!D[k]) none.push(s.short + ':' + u.start); }
}
ok(`all ${all} lines have a written reading`, !none.length, none.slice(0, 5)); ok('no line of any file is left out of the view', lost === 0, lost);
ok('no reading without a line', Object.keys(D).every(k => used.has(k)));
ok('no long dashes in readings or word list', !/[\u2013\u2014]/.test(JSON.stringify(D) + JSON.stringify(W)));
ok('an edited line loses its reading', !D[L.key('You **MUST** consider the user input after proceeding (if not empty).')] && D[L.key('You **MUST** consider the user input before proceeding (if not empty).')]);
const t = L.received(by('tasks'), { typed: 'add "photo albums" $0', shell: 'ps' }).lines, line = n => text(t[n - 1]);
ok('$ARGUMENTS becomes what you typed, and is not swapped twice', line(21) === 'add "photo albums" $0', line(21));
ok('{ARGS} becomes what you typed', /add "photo albums"/.test(line(140)), line(140));
ok('{SCRIPT} becomes the PowerShell command with its installed path', line(63).includes('`.specify/scripts/powershell/setup-tasks.ps1 -Json`'), line(63).slice(0, 90));
ok('/memory/ is moved under .specify/', line(68).includes('`.specify/memory/constitution.md`'), line(68));
ok('handoffs and scripts do not reach Claude Code', t[3].gone && t[12].gone && t[13].gone); ok('the description goes to the list of skills', t[1].list);
ok('__SPECKIT_COMMAND_X__ becomes the command', /`\/speckit-plan`/.test(L.received(by('specify'), {}).lines.map(x => x.bits ? text(x) : '').join('\n')));
const py = L.received(by('plan'), { shell: 'py' }).lines.map(x => x.bits ? text(x) : '').join('\n'); ok('Python gets its program in front', py.includes('python3 .specify/scripts/python/setup_plan.py --json') || py.includes('python3 scripts/python/setup_plan.py'), py.match(/python3.{60}/));
const own = E.build({ 'x/SKILL.md': '---\nname: x\ndescription: d\narguments: issue who\n---\n\nFix $issue for $1, cost \\$1.00, see $2 in ${CLAUDE_SKILL_DIR}/a.md\n\n!`git status`\n\nKEY=!`no`\n' }).skills[0], r = L.received(own, { typed: '12 "Ann Lee"' }), o = n => text(r.lines[n - 1]);
ok('a plain skill: named, numbered, quoted, escaped and missing words', o(7) === 'Fix 12 for Ann Lee, cost $1.00, see $2 in (the folder of this skill)/a.md', o(7));
ok('a plain skill: !`command` is swapped only at a word start', o(9) === '(what "git status" printed)' && o(11) === 'KEY=!`no`', o(9) + ' | ' + o(11));
const bare = E.build({ 'y/SKILL.md': '---\nname: y\ndescription: d\n---\n\nHello\n' }).skills[0]; ok('a skill with no slot gets the text at the end', L.received(bare, { typed: 'hi' }).tail === 'ARGUMENTS: hi');
for (const w of W) if (!w[3] || !['tool', 'agent', 'program', 'format'].includes(w[3].by) || !w[1].global) ok('word ' + w[0], false);
console.log(bad ? bad + ' failed' : `all good, ${W.length} words, ${Object.keys(D).length} readings`); process.exitCode = bad ? 1 : 0;
