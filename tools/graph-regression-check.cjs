'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {buildInventory} = require('./ast-inventory.cjs');
const {buildGraph} = require('./graph-generator.cjs');

const ROOT = path.resolve(__dirname, '..');
const BASELINE = path.join(ROOT, 'analysis', 'graph-regression-baseline.json');

function callbackKey(item) {
  return [item.kind, item.target, item.file].join('|');
}

function checkRegression(baseline, inventory, graph) {
  const failures = [];
  const allowedCallbacks = new Set(
    (baseline.allowedUnresolvedCallbacks || []).map(callbackKey)
  );
  const unresolvedCallbacks = inventory.callbackTargetsUnresolved || [];
  const unexpectedCallbacks = unresolvedCallbacks.filter(item =>
    !allowedCallbacks.has(callbackKey(item))
  );

  if (!baseline.sourceRevision) {
    failures.push('Baseline sourceRevision is missing; exact source snapshot SHA is required.');
  }
  if (graph.sourceInventory?.sourceRevision !== baseline.sourceRevision) {
    failures.push('Graph source revision does not match the regression baseline.');
  }
  if (baseline.sourceFingerprint && inventory.sourceFingerprint !== baseline.sourceFingerprint) {
    failures.push('Source content fingerprint changed: ' + inventory.sourceFingerprint +
      ' !== baseline ' + baseline.sourceFingerprint);
  }
  if (baseline.moduleSourceFingerprint &&
      inventory.moduleInventory?.sourceFingerprint !== baseline.moduleSourceFingerprint) {
    failures.push('Module source content fingerprint changed: ' +
      inventory.moduleInventory?.sourceFingerprint + ' !== baseline ' + baseline.moduleSourceFingerprint);
  }
  if (baseline.sourceExtensions &&
      JSON.stringify(inventory.sourceExtensions || []) !== JSON.stringify(baseline.sourceExtensions)) {
    failures.push('Source extension scope changed: ' + JSON.stringify(inventory.sourceExtensions || []) +
      ' !== baseline ' + JSON.stringify(baseline.sourceExtensions));
  }
  if (baseline.projectFileInventoryCounts) {
    const current = Object.fromEntries(Object.entries(inventory.projectFileInventory || {})
      .filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, value.length]));
    if (JSON.stringify(current) !== JSON.stringify(baseline.projectFileInventoryCounts)) {
      failures.push('Project file inventory counts changed: ' + JSON.stringify(current) +
        ' !== baseline ' + JSON.stringify(baseline.projectFileInventoryCounts));
    }
  }
  if (inventory.cycles.length > baseline.maxDirectCallCycles) {
    failures.push('Direct Identifier call cycles: ' + inventory.cycles.length +
      ' > allowed ' + baseline.maxDirectCallCycles);
  }
  if (inventory.unresolvedCalls.length > baseline.maxUnresolvedIdentifierCalls) {
    failures.push('Unresolved direct Identifier calls: ' + inventory.unresolvedCalls.length +
      ' > allowed ' + baseline.maxUnresolvedIdentifierCalls);
  }
  if (unexpectedCallbacks.length) {
    failures.push('New unresolved callbacks: ' + unexpectedCallbacks.map(item =>
      callbackKey(item)
    ).join(', '));
  }
  if (graph.diagnostics.unresolvedCallbackNodes > baseline.maxUnresolvedCallbackNodes) {
    failures.push('Unresolved callback nodes: ' + graph.diagnostics.unresolvedCallbackNodes +
      ' > allowed ' + baseline.maxUnresolvedCallbackNodes);
  }
  if (graph.diagnostics.duplicateNodeIds > baseline.maxDuplicateNodeIds) {
    failures.push('Duplicate graph node IDs: ' + graph.diagnostics.duplicateNodeIds +
      ' > allowed ' + baseline.maxDuplicateNodeIds);
  }
  if (graph.diagnostics.duplicateEdges > baseline.maxDuplicateEdges) {
    failures.push('Duplicate graph edges: ' + graph.diagnostics.duplicateEdges +
      ' > allowed ' + baseline.maxDuplicateEdges);
  }
  if (graph.diagnostics.coalescedEdgeGroups > baseline.maxCoalescedEdgeGroups) {
    failures.push('Coalesced edge groups: ' + graph.diagnostics.coalescedEdgeGroups +
      ' > allowed ' + baseline.maxCoalescedEdgeGroups);
  }

  return {
    ok: failures.length === 0,
    failures,
    metrics: {
      directCallCycles: inventory.cycles.length,
      unresolvedIdentifierCalls: inventory.unresolvedCalls.length,
      unresolvedCallbacks: unresolvedCallbacks.map(callbackKey),
      unexpectedCallbacks: unexpectedCallbacks.map(callbackKey),
      duplicateNodeIds: graph.diagnostics.duplicateNodeIds,
      duplicateEdges: graph.diagnostics.duplicateEdges,
      coalescedEdgeGroups: graph.diagnostics.coalescedEdgeGroups
    }
  };
}

function main() {
  const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  if (baseline.schemaVersion !== 1) {
    throw new Error('Unsupported graph regression baseline schema.');
  }
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const result = checkRegression(baseline, inventory, graph);
  process.stdout.write(JSON.stringify({
    baseline: path.relative(ROOT, BASELINE),
    status: result.ok ? 'PASS' : 'FAIL',
    metrics: result.metrics,
    failures: result.failures
  }, null, 2) + '\n');
  if (!result.ok) process.exitCode = 1;
}

if (require.main === module) main();
module.exports = {checkRegression, callbackKey};
