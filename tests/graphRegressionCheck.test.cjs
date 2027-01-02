'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {buildInventory} = require('../tools/ast-inventory.cjs');
const {buildGraph} = require('../tools/graph-generator.cjs');
const {checkRegression} = require('../tools/graph-regression-check.cjs');

const baseline = JSON.parse(fs.readFileSync(
  path.resolve(__dirname, '../analysis/graph-regression-baseline.json'),
  'utf8'
));

test('current graph satisfies the committed regression baseline', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const result = checkRegression(baseline, inventory, graph);
  assert.equal(result.ok, true, result.failures.join('\n'));
  assert.deepEqual(result.failures, []);
});

test('regression gate rejects newly introduced direct-call cycles', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const changed = {...inventory, cycles: [['fn:a', 'fn:b']]};
  const result = checkRegression(baseline, changed, graph);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /Direct Identifier call cycles/);
});

test('regression gate allows only the documented unresolved callback', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const changed = {
    ...inventory,
    callbackTargetsUnresolved: inventory.callbackTargetsUnresolved.concat({
      kind: 'MENU',
      target: 'newMissingMenuHandler',
      file: 'core/triggers.gs'
    })
  };
  const result = checkRegression(baseline, changed, graph);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /New unresolved callbacks/);
});

test('regression gate rejects duplicate and coalesced graph relationships', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const changed = {
    ...graph,
    diagnostics: {
      ...graph.diagnostics,
      duplicateEdges: 1,
      coalescedEdgeGroups: 1
    }
  };
  const result = checkRegression(baseline, inventory, changed);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /Duplicate graph edges/);
  assert.match(result.failures.join('\n'), /Coalesced edge groups/);
});


test('regression gate rejects newly unresolved dynamic callback nodes', () => {
  const inventory = buildInventory();
  inventory.callbacks = inventory.callbacks.concat({
    kind: 'MENU', target: null, dynamic: true, from: 'onOpen',
    file: 'core/triggers.gs', line: 999, column: 0, start: 0, end: 1
  });
  const graph = buildGraph(inventory);
  const result = checkRegression(baseline, inventory, graph);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\\n'), /Unresolved callback nodes/);
});

test('regression gate rejects source changes until the provenance baseline is refreshed', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const changedBaseline = {...baseline, sourceFingerprint: '00000000000000000000000000000000'};
  const result = checkRegression(changedBaseline, inventory, graph);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /Source content fingerprint changed/);
});

test('regression gate rejects module source changes until baseline refresh', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const changedBaseline = {...baseline, moduleSourceFingerprint: '0'.repeat(64)};
  const result = checkRegression(changedBaseline, inventory, graph);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /Module source content fingerprint changed/);
});

test('regression gate rejects project file inventory drift until baseline refresh', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const changedBaseline = {
    ...baseline,
    projectFileInventoryCounts: {...baseline.projectFileInventoryCounts, javascriptFiles: 999}
  };
  const result = checkRegression(changedBaseline, inventory, graph);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /Project file inventory counts changed/);
});

test('regression gate requires the graph to declare the exact baseline source revision', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const changedGraph = {...graph, sourceInventory: {...graph.sourceInventory, sourceRevision: '0'.repeat(40)}};
  const result = checkRegression(baseline, inventory, changedGraph);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /Graph source revision does not match/);
});
