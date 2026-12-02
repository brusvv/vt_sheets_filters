'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname, 'interactive-graph.html'), 'utf8');
const match = html.match(/<script>([\\s\\S]*?)<\\/script>/);
if (!match) throw new Error('Inline graph script not found');
new vm.Script(match[1], {filename: 'interactive-graph.html'});
process.stdout.write('Interactive graph JavaScript syntax is valid.\\n');
