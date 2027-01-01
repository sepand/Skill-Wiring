// Runs a test in an agent you already use, with every tool of its own turned off and only the practice tools on.
// The practice tools are a small MCP server that this same file starts. It holds the copy of the project in memory and starts nothing.
const fs = require('fs'), os = require('os'), path = require('path'), LV = require('./app/live.js'), MD = require('./model.cjs'), PR = require('./app/prompts.js');
const OWN = 'practice_'; // Gemini CLI has tools of its own with the same names, so there ours get a longer name
const NAME = 'hands', full = n => `mcp__${NAME}__${n}`;
// Switches seen to offer the practice tools and nothing else, with a stand-in model. See tests/live.cjs
const HOW = {
  claude: (f, m) => ({ args: ['-p', '--tools', '', '--restricted', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', f.mcp, '--allowedTools', LV.TOOLS.map(t => full(t.name)).join(','), '--no-session-persistence', '--disable-slash-commands', '--output-format', 'json', ...(m ? ['--model', m] : [])], read: out => { const j = JSON.parse(out); return { final: String(j.result || ''), used: j.usage ? { sent: (j.usage.input_tokens || 0) + (j.usage.cache_read_input_tokens || 0) + (j.usage.cache_creation_input_tokens || 0), back: j.usage.output_tokens || 0 } : null, bad: j.is_error === true }; } }),
  copilot: (f, m) => ({ args: ['-s', '--disable-builtin-mcps', '--additional-mcp-config', '@' + f.mcp, `--available-tools=${LV.TOOLS.map(t => `${NAME}-${t.name}`).join(',')}`, `--allow-tool=${NAME}`, '--no-custom-instructions', '--no-ask-user', '--no-auto-update', ...(m ? ['--model', m] : [])] }),
  'gemini-cli': (f, m) => ({ args: ['--admin-policy', f.policy, '--approval-mode', 'default', '-e', 'none', '--allowed-mcp-server-names', NAME, '-o', 'text', ...(m ? ['-m', m] : [])], env: { GEMINI_CLI_TRUST_WORKSPACE: 'true' }, own: OWN, before: () => { fs.mkdirSync(path.join(f.room, '.gemini')); fs.writeFileSync(path.join(f.room, '.gemini', 'settings.json'), JSON.stringify({ mcpServers: { [NAME]: { command: process.execPath, args: [...f.server, OWN], trust: false } } })); fs.writeFileSync(f.policy, `[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 900\n\n[[rule]]\nmcpName = "${NAME}"\ntoolName = "*"\ndecision = "allow"\npriority = 999\n`); } }),
  opencode: (f, m) => ({ args: ['run', '--pure', ...(m ? ['-m', m] : [])], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { '*': 'deny', [`${NAME}_*`]: 'allow' }, tools: { '*': false, [`${NAME}_*`]: true }, share: 'disabled', mcp: { [NAME]: { type: 'local', command: [process.execPath, ...f.server], enabled: true } } }) } }),
};
const can = c => !!(c && c.agent && Object.hasOwn(HOW, c.agent));

async function run(c, job, { tell = () => {}, signal } = {}) { // one run of one test
  if (!c) throw MD.fail('no_model', 'No model is set. Run: node skill-wiring.cjs model');
  const t0 = Date.now(), stop = () => !!(signal && signal.aborted);
  if (!can(c)) { const r = await LV.talk(job, async q => (await MD.ask(c, q)).text, tell, stop); return { ...r, took: Math.round((Date.now() - t0) / 1000), by: 'turns' }; }
  const A = MD.AGENTS[c.agent], bin = MD.find(A.bin); if (!bin) throw MD.fail('not_found', `${A.name} is not on this computer.`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-wiring-live-')), f = { room: path.join(dir, 'room'), job: path.join(dir, 'job.json'), log: path.join(dir, 'log.jsonl'), mcp: path.join(dir, 'mcp.json'), policy: path.join(dir, 'policy.toml') };
  try {
    fs.mkdirSync(f.room); f.server = [...MAIN(), 'hands', f.job, f.log]; fs.writeFileSync(f.job, JSON.stringify(job), { mode: 0o600 }); fs.writeFileSync(f.log, '', { mode: 0o600 }); fs.writeFileSync(f.mcp, JSON.stringify({ mcpServers: { [NAME]: { type: 'stdio', command: process.execPath, args: f.server, tools: ['*'] } } }));
    const how = HOW[c.agent](f, c.model); if (how.before) how.before(); const env = { ...process.env, ...how.env }; delete env.CLAUDECODE; let seen = 0;
    const steps = () => fs.readFileSync(f.log, 'utf8').split('\n').filter(Boolean).flatMap(x => { try { return [JSON.parse(x)]; } catch { return []; } }), peek = setInterval(() => { try { const s = steps(); while (seen < s.length) tell(s[seen++]); } catch { /* next time */ } }, 400);
    let r = null, ended = 'done', why = ''; try { r = await MD.run(bin, how.args, { input: MD.plain(how.own ? LV.TOOLS.reduce((x, k) => x.replace(new RegExp(`\\b${k.name}\\b`, 'g'), how.own + k.name), job.prompt) : job.prompt), cwd: f.room, env, wait: LV.LIMIT.minutes * 60000, signal }); } catch (e) { ended = stop() ? 'stopped' : e.code === 'timeout' ? 'time' : 'lost'; why = e.message; } finally { clearInterval(peek); }
    const all = steps(); while (seen < all.length) tell(all[seen++]); let final = '', used = null;
    if (r) { const text = r.out.replace(/\x1b\[[0-9;]*m/g, '').trim(); try { const q = how.read ? how.read(text) : { final: text }; final = q.final; used = q.used || null; if (q.bad) { ended = 'lost'; why = q.final; } } catch { final = text; } if (r.code && ended === 'done') { ended = 'lost'; why = why || r.err || r.out; } }
    if (ended === 'done' && all.length >= (job.steps || LV.LIMIT.steps)) ended = 'steps'; if (ended === 'lost' && !all.length) ended = 'failed'; if (ended === 'done' && !final && !all.length) ended = 'failed';
    return { steps: all, final: PR.clean(PR.redact(final).text).slice(0, 4000), ended, why: why ? PR.redact(PR.clean(why)).text.replace(/\s+/g, ' ').slice(0, 240) : undefined, used, took: Math.round((Date.now() - t0) / 1000), by: 'agent' };
  } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows can hold a file for a moment */ } }
}
const MAIN = () => [path.resolve(process.argv[1])]; // the one-file checker, or cli.cjs

// ---------- the practice tools, as a server that speaks MCP over its own input and output ----------
function serveHands(jobFile, logFile, own = '') {
  const job = JSON.parse(fs.readFileSync(jobFile, 'utf8')), H = LV.hands(job, s => fs.appendFileSync(logFile, JSON.stringify(s) + '\n')), send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); let buf = '';
  process.stdin.setEncoding('utf8').on('data', d => { buf += d; if (buf.length > 2e7) process.exit(1); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); let m; try { m = JSON.parse(line); } catch { continue; } if (m) one(m); } }).on('end', () => process.exit(0));
  function one(m) {
    if (m.id === undefined) return; const p = m.params || {};
    if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: typeof p.protocolVersion === 'string' ? p.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: NAME, version: '1.0.0' } } });
    if (m.method === 'ping') return send({ id: m.id, result: {} }); if (m.method === 'tools/list') return send({ id: m.id, result: { tools: LV.TOOLS.map(t => ({ ...t, name: own + t.name })) } });
    if (m.method === 'tools/call') { let text; try { text = H.call(String(p.name).slice(own && String(p.name).startsWith(own) ? own.length : 0), JSON.parse(JSON.stringify(p.arguments || {}).replace(/\u2060/g, ''))); } catch { text = 'That did not work.'; } return send({ id: m.id, result: { content: [{ type: 'text', text }] } }); }
    send({ id: m.id, error: { code: -32601, message: 'Not here.' } });
  }
}
module.exports = { run, can, serveHands, HOW, NAME };
