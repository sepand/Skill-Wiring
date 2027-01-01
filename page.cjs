// The files of the page. In the one-file checker, tools/bundle.mjs puts the packed files in place of this.
const fs = require('fs'), path = require('path');
exports.get = p => { try { return fs.readFileSync(path.join(__dirname, 'app', p)); } catch { return null; } };
exports.names = ['index.html', 'app.css', 'app.js', 'agents.js', 'lines.js', 'frame.js', 'control.js', 'change.js', 'prompts.js', 'engine.js', 'flow.js', 'words.js', 'health.js', 'phrases-data.js', 'phrases.js', 'qa.js', 'live.js', 'vendor/js-yaml.min.js', 'data/spec-kit.json', 'data/notes.json', 'data/lines.json', 'data/workflow.json', 'data/layers.json', 'data/pstack.json', 'data/live-tests.json', 'data/live-sample.json'];
