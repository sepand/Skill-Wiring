const { E, specKit } = require('./load.cjs'), cases = require(process.argv.includes('holdout') ? './holdout.cjs' : './cases.cjs');
const base = specKit(), tally = { caught: 0, right: 0, missed: [], falseBreak: [], falseCheck: [], clean: 0 };
const v = process.argv.includes('-v');
for (const [name, want, saw, edit] of cases) {
  const f = { ...base }; edit(f);
  const c = E.compare(base, f), found = [...c.breaks, ...c.risks];
  const hit = saw && found.some(x => saw.test(x.type)), ok = want === 'holds' ? c.verdict === 'holds' : hit && (want !== 'breaks' || c.verdict === 'breaks');
  if (want === 'holds') { if (c.breaks.length) tally.falseBreak.push(name); else if (c.risks.length) tally.falseCheck.push(name); else tally.clean++; }
  else if (ok) tally.caught++; else tally.missed.push(name + (found.length ? ' [got ' + c.verdict + ']' : ''));
  if (v || !ok) { console.log((ok ? 'ok   ' : 'MISS ') + want.padEnd(7) + c.verdict.padEnd(7) + name); for (const x of found.slice(0, v ? 12 : 5)) console.log('        ' + (x.level === 'proven' ? 'B ' : 'r ') + x.type + ': ' + x.title + '  |  ' + x.path.split('/').pop() + ':' + x.line); }
}
const bad = cases.filter(c => c[1] !== 'holds').length;
console.log(`\nshould be flagged ${bad}: caught ${tally.caught}, missed ${tally.missed.length}\nharmless ${cases.length - bad}: clean ${tally.clean}, false break ${tally.falseBreak.length}, false "check this" ${tally.falseCheck.length}`);
console.log('missed:', tally.missed.join('; ') || 'none'); console.log('false:', [...tally.falseBreak, ...tally.falseCheck].join('; ') || 'none');
