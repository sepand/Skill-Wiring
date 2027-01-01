// Opens the page on your own computer and answers for it: the folder, a pull request, a question to the model.
// It listens on this computer only, behind a random path. The page never gets the key, and nothing else can be asked of it.
const http = require('http'), crypto = require('crypto'), page = require('./page.cjs'), MD = require('./model.cjs'), LR = require('./live.cjs'), LV = require('./app/live.js'), { KNOWN } = require('./app/health.js');
const TYPE = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json' }, LINK = /^https:\/\/[\w.-]+(?::\d+)?\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const HEAD = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin' }, list = (x, f) => (Array.isArray(x) ? x : []).filter(k => k && typeof k === 'object').slice(0, 400).map(f);
function serve({ set, model, pull, port = 0, limit = 200 }) {
  const secret = crypto.randomBytes(24).toString('base64url'), root = `/${secret}/`, who = MD.about(model); let asked = 0, busy = 0, live = 0, lives = 0;
  const srv = http.createServer(async (q, r) => {
    const send = (code, body, type = 'json') => { r.writeHead(code, { ...HEAD, 'content-type': TYPE[type] || TYPE.json }); r.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    try {
      const p = srv.address().port, hosts = [`127.0.0.1:${p}`, `localhost:${p}`], given = Buffer.from(String(q.url).slice(0, root.length)), want = Buffer.from(root);
      if (!hosts.includes(q.headers.host) || given.length !== want.length || !crypto.timingSafeEqual(given, want)) return send(404, { error: 'Not here.' }); // another name for this computer, or a page that guesses
      const at = String(q.url).slice(root.length).split(/[?#]/)[0] || 'index.html';
      if (q.method === 'GET') {
        if (at === 'api/state') return send(200, { model: who, name: set.name, live: model ? { own: LR.can(model), agent: model.agent || '' } : null });
        if (at === 'api/set') return send(200, set);
        if (!page.names.includes(at)) return send(404, { error: 'Not here.' }); let b = page.get(at); if (!b) return send(404, { error: 'Not here.' });
        if (at === 'index.html') b = b.toString('utf8').replace(/<link [^>]*fonts\.googleapis[^>]*>\s*/g, '').replace('</head>', '<meta name="skill-wiring-local" content="1">\n</head>'); // no request leaves for fonts
        return send(200, b, at.split('.').pop());
      }
      if (q.method !== 'POST' || !/^api\/(?:ask|pull|have|live)$/.test(at)) return send(405, { error: 'Not here.' });
      if (!/^application\/json\b/.test(q.headers['content-type'] || '') || !hosts.map(h => 'http://' + h).includes(q.headers.origin) || q.headers['sec-fetch-site'] && q.headers['sec-fetch-site'] !== 'same-origin') return send(403, { error: 'Only this page may ask.' });
      let body = ''; q.setEncoding('utf8'); for await (const d of q) { body += d; if (body.length > (at === 'api/live' ? 9e6 : 1.5e6)) return send(413, { code: 'too_long', error: 'That is too much text.' }); }
      let j; try { j = JSON.parse(body); } catch { return send(400, { error: 'Not JSON.' }); }
      if (at === 'api/have') return send(200, Object.fromEntries((Array.isArray(j.names) ? j.names : []).filter(x => KNOWN.includes(x)).slice(0, 200).map(x => [x, !!MD.find(x)]))); // looks at the folders on PATH. Nothing is started
      if (at === 'api/live') { // one run of one test. The page sends the job, and gets each step as a line of JSON
        const x = j.job; if (!x || typeof x.prompt !== 'string' || !x.prompt.trim() || x.prompt.length > 1e6 || !x.files || typeof x.files !== 'object' || Object.values(x.files).some(v => v !== null && typeof v !== 'string')) return send(400, { error: 'No job.' });
        if (!model) return send(400, { code: 'no_model', error: 'No model is set.' }); if (live) return send(429, { code: 'rate_limited', error: 'A run is going on already.' }); if (++lives > 60) return send(429, { code: 'rate_limited', error: 'This page may start 60 runs. Start it again for more.' });
        const ac = new AbortController(), t = Date.now(); live++; r.on('close', () => ac.abort()); r.writeHead(200, { ...HEAD, 'content-type': 'application/x-ndjson' }); const line = o => { if (!r.writableEnded && !r.destroyed) r.write(JSON.stringify(o) + '\n'); }, beat = setInterval(() => line({}), 5000);
        try { const job = { about: String(x.about || ''), prompt: x.prompt, files: x.files, skills: list(x.skills, k => ({ name: String(k.name), text: String(k.text) })), scripts: list(x.scripts, k => ({ name: String(k.name), output: String(k.output) })), answers: list(x.answers, k => ({ command: String(k.command), output: String(k.output) })), replies: (Array.isArray(x.replies) ? x.replies : []).map(String).slice(0, 20), steps: Math.min(LV.LIMIT.steps, Math.max(1, +x.steps || LV.LIMIT.steps)) }; const run = await LR.run(model, job, { tell: step => line({ step }), signal: ac.signal }); line({ run }); console.log(`Live run with ${who.label}: ${run.steps.length} steps, ${((Date.now() - t) / 1000).toFixed(1)} s`); } catch (e) { line({ error: String(e.message).slice(0, 400), code: e.code }); } finally { clearInterval(beat); live--; r.end(); } return;
      }
      if (busy >= 2) return send(429, { code: 'rate_limited', error: 'Two questions are already running.' });
      busy++; try {
        if (at === 'api/pull') { if (typeof j.link !== 'string' || !LINK.test(j.link)) return send(400, { error: 'That is not the link of a pull request.' }); return send(200, await pull(j.link)); }
        if (typeof j.prompt !== 'string' || !j.prompt.trim()) return send(400, { error: 'No question.' }); if (++asked > limit) return send(429, { code: 'rate_limited', error: `This page may ask ${limit} questions. Start it again for more.` });
        const t = Date.now(), a = await MD.ask(model, j.prompt); console.log(`Asked ${who.label}: ${j.prompt.length} characters, ${((Date.now() - t) / 1000).toFixed(1)} s${a.hidden ? `, ${a.hidden} hidden` : ''}`); return send(200, a);
      } finally { busy--; }
    } catch (e) { if (!r.headersSent) send(e.code === 'rate_limited' ? 429 : 502, { code: typeof e.code === 'string' ? e.code : 'refused', error: String(e.message).slice(0, 400) }); else r.end(); }
  });
  srv.requestTimeout = 30000; srv.headersTimeout = 10000;
  return new Promise((ok, no) => { srv.on('error', no); srv.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}${root}`, close: () => srv.close(), server: srv })); });
}
module.exports = { serve };
