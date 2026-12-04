'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {layoutTwoLevelSubsystems} = require('../tools/two-level-subsystem-layout.cjs');

function createDeterministicFakeElk() {
  const calls = [];
  return {
    calls,
    async layout(graph) {
      calls.push(graph);
      const children = (graph.children || []).map((child, index) => ({
        ...child, x: index * 180, y: 0
      }));
      const byId = new Map(children.map(child => [child.id, child]));
      const edges = (graph.edges || []).map(edge => {
        const source = byId.get(edge.sources[0]);
        const target = byId.get(edge.targets[0]);
        const startPoint = {x: source.x + source.width, y: source.y + source.height / 2};
        const endPoint = {x: target.x, y: target.y + target.height / 2};
        return {id: edge.id, sections: [{startPoint, endPoint, bendPoints: []}]};
      });
      return {
        id: graph.id,
        width: children.length ? Math.max(...children.map(child => child.x + child.width)) : 0,
        height: children.length ? Math.max(...children.map(child => child.y + child.height)) : 0,
        children,
        edges
      };
    }
  };
}

test('two-level placement lays out subsystem internals and the meta graph separately', async () => {
  const graph = {
    nodes: [
      {id: 'a1', subsystem: 'alpha', label: 'Alpha one'},
      {id: 'a2', subsystem: 'alpha', label: 'Alpha two'},
      {id: 'b1', subsystem: 'beta', label: 'Beta one'},
      {id: 'c1', subsystem: 'gamma', label: 'Gamma one'}
    ],
    edges: [
      {from: 'a1', to: 'a2', type: 'CALL', line: 1},
      {from: 'a2', to: 'b1', type: 'CALL', line: 2},
      {from: 'a1', to: 'b1', type: 'CALL', line: 3},
      {from: 'b1', to: 'c1', type: 'CONFIG', line: 4}
    ]
  };
  const elk = createDeterministicFakeElk();
  const result = await layoutTwoLevelSubsystems(graph, elk);

  assert.equal(elk.calls.length, 4); // three local layouts + one meta layout
  assert.equal(result.nodes.length, graph.nodes.length);
  assert.deepEqual(result.nodes.map(node => node.id).sort(), graph.nodes.map(node => node.id).sort());
  assert.equal(result.internalRoutes.length, 1);
  assert.equal(result.internalRoutes[0].originalIndex, 0);
  assert.equal(result.internalRoutes[0].points.length, 2);
  assert.equal(result.bundleRoutes.length, 2);
  assert.ok(result.bundleRoutes.every(route => route.originalEdgeRefs.length > 0));
  assert.equal(result.metrics.originalEdges, 4);
  assert.equal(result.metrics.internalEdgesRouted, 1);
  assert.equal(result.metrics.crossSubsystemEdges, 3);
  assert.equal(result.metrics.bundlesPlaced, 2);
  assert.equal(result.completeOriginalEdgeRouting, false);
  assert.equal(result.layoutKind, 'two-level-subsystem-placement');
});

test('two-level placement fails closed when ELK omits a local node', async () => {
  const graph = {
    nodes: [{id: 'a', subsystem: 'alpha'}],
    edges: []
  };
  const elk = {layout: async () => ({children: [], edges: [], width: 0, height: 0})};
  await assert.rejects(() => layoutTwoLevelSubsystems(graph, elk), /local layout lost nodes/);
});

test('two-level placement requires an ELK layout adapter', async () => {
  await assert.rejects(() => layoutTwoLevelSubsystems({nodes: [], edges: []}, null), /elk.layout is required/);
});

test('two-level placement expands container height to reserve dense boundary port lanes', async () => {
  const graph = {
    nodes: [{id: 'source', subsystem: 'alpha'}, {id: 'target', subsystem: 'beta'}],
    edges: Array.from({length: 40}, (_, index) => ({
      from: 'source', to: 'target', type: 'CALL', line: index + 1
    }))
  };
  const elk = createDeterministicFakeElk();
  const result = await layoutTwoLevelSubsystems(graph, elk);
  assert.equal(result.metrics.portReservationPasses, 2);
  assert.equal(elk.calls.length, 4); // two local layouts, then two meta layouts
  assert.ok(result.subsystemContainers.every(box => box.height >= 2 * 12 + 41 * 6));
});
