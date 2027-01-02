'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const {resolveLocalCallBindings} = require('../tools/ast-inventory.cjs');
const graph = require('../analysis/graph.json');

const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// Counted from the raw text, without any parser: file, local name, call count.
const EXPECTED = [
  ['core/customFunctions.gs', 'toFlatArray', 3],
  ['core/triggers.gs', 'columnToNumber_', 2],
  ['filtering/filters.gs', 'getMetadataBlock', 2],
  ['rankscroller/rankScroller.gs', 'recordStep', 8],
  ['rankscroller/rankScroller.gs', 'recordEvent', 11],
  ['rankscroller/rankScrollerEngine.gs', 'recordStep', 8],
  ['rankscroller/rankScrollerEngine.gs', 'recordEvent', 12],
  ['sorting/sortVisibility.gs', 'getMetadataBlock', 2],
  ['sorting/visibleSortPlan.gs', 'flushBlock', 3],
  ['sorting/visibleSortTransfer.gs', 'finish', 24],
  ['sorting/visibleSortTransfer.gs', 'cleanupStages', 4]
];

test('every textual call of a known local function has a CALL edge on its line', () => {
  let total = 0;
  for (const [file, name, count] of EXPECTED) {
    const calls = [];
    source(file).split('\n').forEach((line, index) => {
      if (new RegExp('function\\s+' + name + '\\s*\\(').test(line)) return;
      for (const match of line.matchAll(new RegExp('(?<![\\w.$])' + name + '\\s*\\(', 'g'))) calls.push(index + 1);
    });
    const edges = graph.edges.filter(e => e.type === 'CALL' && e.file === file &&
      new RegExp(':' + name + '(@\\d+)?$').test(e.to));
    assert.equal(calls.length, count, file + ' ' + name);
    assert.deepEqual(edges.map(e => e.line).sort((a, b) => a - b), calls, file + ' ' + name);
    total += count;
  }
  assert.equal(total, 79);
  assert.equal(graph.edges.filter(e => e.confidence === 'static-local-binding').length, 79);
});

test('same-named nested functions keep separate nodes and each call hits its own', () => {
  const file = 'rankscroller/rankScrollerEngine.gs';
  const lines = source(file).split('\n');
  for (const edge of graph.edges.filter(e => e.file === file && e.confidence === 'static-local-binding')) {
    const [, name, declared] = /:(\w+)@(\d+)$/.exec(edge.to);
    let nearest = edge.line - 1;
    while (!new RegExp('const ' + name + ' =').test(lines[nearest])) nearest--;
    assert.equal(Number(declared), nearest + 1, 'line ' + edge.line);
  }
});

test('calls through parameters are DYNAMIC, never CALL', () => {
  for (const [line, name] of [[31, 'diagnosticCall'], [132, 'callback']]) {
    const at = graph.edges.filter(e => e.file === 'core/lock.gs' && e.line === line &&
      (e.type === 'CALL' || e.type === 'DYNAMIC') && (e.to.startsWith('dynamic:') || e.to.endsWith(':' + name)));
    assert.deepEqual(at.map(e => e.type), ['DYNAMIC'], name);
  }
});

test('local edges have existing endpoints, exact locations and no duplicates', () => {
  const ids = new Set(graph.nodes.map(n => n.id));
  const sites = new Set();
  for (const e of graph.edges.filter(x => x.confidence === 'static-local-binding')) {
    assert.ok(ids.has(e.from) && ids.has(e.to), e.to);
    assert.match(source(e.file).slice(e.start, e.end), new RegExp('^' + e.to.split(':').pop().split('@')[0] + '\\s*\\('));
    const key = e.file + ':' + e.start;
    assert.ok(!sites.has(key), key);
    sites.add(key);
  }
});

function resolve(code) {
  const ast = acorn.parse(code, {ecmaVersion: 'latest', sourceType: 'script'});
  const bindings = resolveLocalCallBindings(ast);
  const out = [];
  (function walk(node) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'CallExpression' && node.callee.name === 'x') {
      const r = bindings.get(node);
      out.push(!r ? 'global' : r.fn ? 'local' : r.global ? 'alias:' + r.global : r.reason);
    }
    for (const value of Object.values(node)) [].concat(value).forEach(v => v && typeof v === 'object' && walk(v));
  })(ast);
  return out;
}

test('each binding class resolves only when the target is provable', () => {
  const cases = {
    'function f(){ x(); function x(){} }': ['local'],
    'function f(){ const x = () => 1; x(); }': ['local'],
    'function f(){ function y(){} const x = y; x(); }': ['local'],
    'function f(){ const x = g; x(); }': ['alias:g'],
    'function f(x){ x(); }': ['parameter-binding'],
    'function f(){ let x = () => 1; x = other; x(); }': ['reassigned-binding'],
    'function f(){ function x(){} x = null; x(); }': ['reassigned-binding'],
    'function f(){ var x = () => 1; var x = 2; x(); }': ['reassigned-binding'],
    'function f(){ const x = make(); x(); }': ['unresolved-local-value'],
    'function f(o){ const {x} = o; x(); }': ['unresolved-local-value'],
    'function f(){ try {} catch (x) { x(); } }': ['unresolved-local-value'],
    'function f(){ const a = b; const b = a; const x = a; x(); }': ['unresolved-local-value'],
    'function f(){ { const x = () => 1; } x(); }': ['global']
  };
  for (const [code, expected] of Object.entries(cases)) assert.deepEqual(resolve(code), expected, code);
});
