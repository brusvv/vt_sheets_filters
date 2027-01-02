'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {buildTwoLevelRoutingPlan} = require('../tools/two-level-routing-plan.cjs');

const graph = JSON.parse(fs.readFileSync(path.join(__dirname, '../analysis/graph.json'), 'utf8'));

test('two-level decomposition preserves every original node and edge', () => {
  const plan = buildTwoLevelRoutingPlan(graph);
  assert.equal(plan.inventory.nodes, graph.nodes.length);
  assert.equal(plan.inventory.edges, graph.edges.length);
  assert.equal(plan.inventory.routedEdgeRefs, graph.edges.length);
  assert.equal(plan.inventory.uniqueRoutedEdgeRefs, graph.edges.length);
  const routed = [...plan.internalEdges, ...plan.bundles.flatMap(bundle => bundle.edges)];
  assert.equal(routed.length, graph.edges.length);
  assert.equal(new Set(routed.map(item => item.originalIndex)).size, graph.edges.length);
  for (const item of routed) assert.equal(graph.edges[item.originalIndex], item.edge);
});

test('two-level bundles are deterministic and retain direction and edge type', () => {
  const first = buildTwoLevelRoutingPlan(graph);
  assert.deepEqual(first, buildTwoLevelRoutingPlan(graph));
  for (const bundle of first.bundles) {
    assert.notEqual(bundle.fromSubsystem, bundle.toSubsystem);
    assert.ok(bundle.type);
    assert.ok(bundle.edges.length > 0);
    for (const item of bundle.edges) {
      assert.equal(item.edge.type, bundle.type);
      assert.equal(graph.nodes.find(node => node.id === item.edge.from).subsystem, bundle.fromSubsystem);
      assert.equal(graph.nodes.find(node => node.id === item.edge.to).subsystem, bundle.toSubsystem);
    }
  }
});

test('current graph decomposition has a stable inventory baseline', () => {
  const plan = buildTwoLevelRoutingPlan(graph);
  assert.equal(plan.inventory.nodes, 1318);
  assert.equal(plan.inventory.edges, 2997);
  assert.equal(plan.groups.length, 11);
  assert.equal(plan.inventory.internalEdges, 593); // +79 local CALL, +2 DYNAMIC
  assert.equal(plan.inventory.crossSubsystemEdges, 2404);
  assert.equal(plan.inventory.bundles, 40);
  assert.equal(plan.inventory.directedSubsystemPairs, 35);
});

test('invalid endpoints and duplicate node IDs fail closed', () => {
  assert.throws(() => buildTwoLevelRoutingPlan({nodes: [{id: 'same'}, {id: 'same'}], edges: []}), /duplicate node id/);
  assert.throws(() => buildTwoLevelRoutingPlan({nodes: [{id: 'a'}], edges: [{from: 'a', to: 'missing', type: 'CALL'}]}), /missing endpoint/);
});

test('parallel original edges remain separate members of their bundle', () => {
  const fixture = {
    nodes: [{id: 'a', subsystem: 'alpha'}, {id: 'b', subsystem: 'beta'}],
    edges: [
      {from: 'a', to: 'b', type: 'CALL', line: 1},
      {from: 'a', to: 'b', type: 'CALL', line: 2},
      {from: 'a', to: 'b', type: 'MEMBER_CALL', line: 3}
    ]
  };
  const plan = buildTwoLevelRoutingPlan(fixture);
  assert.equal(plan.bundles.length, 2);
  assert.deepEqual(plan.bundles.map(bundle => bundle.edges.length).sort((a, b) => a - b), [1, 2]);
  assert.equal(plan.inventory.routedEdgeRefs, 3);
});
