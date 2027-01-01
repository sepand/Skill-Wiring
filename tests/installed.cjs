// Rebuilds Spec Kit in the shape it has inside a project (.claude/skills/speckit-plan/SKILL.md and .specify/), following the
// steps written in spec-kit's process_template(), then checks that the engine reads that shape too.
const { E, specKit } = require('./load.cjs');
const src = specKit(), out = {}, M = E.build(src);
for (const p in src) if (/^(scripts|templates)\//.test(p) && !p.includes('/commands/')) out['.specify/' + p] = src[p]; else if (/^extensions\//.test(p)) out['.specify/' + p] = src[p];
for (const s of M.skills) {
  let t = src[s.path]; const line = (t.match(/^\s+ps: (.+)$/m) || [])[1];
  t = t.replace(/^scripts:\n(?:\s+.*\n)+/m, '').split('{SCRIPT}').join(line || '{SCRIPT}').split('{ARGS}').join('$ARGUMENTS');
  t = t.replace(/(?<![\w.\/])(scripts|templates|memory)\//g, '.specify/$1/').replace(/\/memory\//g, '.specify/memory/').replace(/\.specify\.specify/g, '.specify');
  const ext = s.group !== 'core' && line ? t.split('.specify/scripts/').join(`.specify/extensions/${s.group}/scripts/`) : t;
  t = ext.replace(/__SPECKIT_COMMAND_([A-Z][A-Z0-9_-]*)__/g, (_, n) => '/speckit-' + n.toLowerCase().replace(/_/g, '-'));
  const name = s.id.replace(/\./g, '-'); out[`.claude/skills/${name}/SKILL.md`] = t.replace(/^---\n/, `---\nname: ${name}\n`);
}
const N = E.build(out), C = [...E.check(N).values()], bad = C.filter(c => !c.ok);
console.log(N.skills.length, 'skills', N.edges.length, 'connections', C.length, 'checks', bad.length, 'fail');
for (const b of bad.slice(0, 12)) console.log('  ', b.path.split('/').slice(-2).join('/') + ':' + b.line, b.title);
const p = '.claude/skills/speckit-implement/SKILL.md', c = E.compare(out, { ...out, [p]: out[p].replace('-RequireTasks', '-RequireTests') });
console.log('misspelled option:', c.verdict, c.breaks.map(x => x.title).join('; '));
const q = '.claude/skills/speckit-plan/SKILL.md', d = E.compare(out, { ...out, [q]: out[q].replace('agent: speckit.tasks', 'agent: speckit.task') });
console.log('bad handoff:', d.verdict, d.breaks.map(x => x.title).join('; '));
module.exports = out;
