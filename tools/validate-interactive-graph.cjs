'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, 'interactive-graph.html'), 'utf8');
const open = html.indexOf('<script>');
const close = html.lastIndexOf('</script>');
if (open < 0 || close <= open) throw new Error('Inline graph script not found');

const source = html.slice(open + '<script>'.length, close);
new vm.Script(source, {filename: 'interactive-graph.html'});
process.stdout.write('Interactive graph JavaScript syntax is valid.\n');
