'use strict';
const fs = require('node:fs');
const path = require('node:path');

// FocusLayout lives inside the self-contained page, between two markers.
module.exports = function loadFocusLayout(file = path.join(__dirname, '../../tools/interactive-graph.html')) {
  if (!file.endsWith('.html')) return require(path.resolve(file));
  const source = fs.readFileSync(file, 'utf8').split('/* focus-layout:begin */')[1].split('/* focus-layout:end */')[0];
  const module_ = {exports: {}};
  new Function('module', source)(module_);
  return module_.exports;
};
