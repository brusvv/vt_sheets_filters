'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {runTwoLevelPlacementAndPorts} = require('../tools/two-level-routing-experiment.cjs');

function fakeElk() {
  return {
    async layout(graph) {
      const children = (graph.children || []).map((child, index) => ({
        ...child, x: index * 180, y: 0
      }));
      const byId = new Map(children.map(child => [child.id, child]));
      const edges = (graph.edges || []).map(edge => {
        const source = byId.get(edge.sources[0]);
        const target = byId.get(edge.targets[0]);
        return {
          id: edge.id,
          sections: [{
            startPoint: {x: source.x + source.width, y: source.y + source.height / 2},
            endPoint: {x: target.x, y: target.y + target.height / 2},
            bendPoints: []
          }]
        };
      });
      return {
        width: children.length ? Math.max(...children.map(child => child.x + child.width)) : 0,
        height: children.length ? Math.max(...children.map(child => child.y + child.height)) : 0,
        children,
        edges
      };
    }
  };
}

function denseFixture() {
  return {
    nodes: [{id: 'source', subsystem: 'alpha'}, {id: 'target', subsystem: 'beta'}],
    edges: Array.from({length: 40}, (_, index) => ({
      from: 'source', to: 'target', type: 'CALL', line: index + 1
    }))
  };
}

test('routing experiment accepts full boundary-port inventory with zero congestion', async () => {
  const result = await runTwoLevelPlacementAndPorts(denseFixture(), fakeElk());
  assert.equal(result.placement.internalEdgesRouted, 0);
  assert.equal(result.boundaryPorts.crossSubsystemEdges, 40);
  assert.equal(result.boundaryPorts.sourcePorts, 40);
  assert.equal(result.boundaryPorts.targetPorts, 40);
  assert.equal(result.boundaryPorts.congestedSideGroups, 0);
  assert.ok(result.boundaryPorts.minimumSpacing >= 6);
  assert.equal(result.completeOriginalEdgeRouting, false);
});

test('routing experiment fails closed when a requested port spacing is not met', async () => {
  await assert.rejects(
    () => runTwoLevelPlacementAndPorts(denseFixture(), fakeElk(), {minSpacing: 100}),
    /minimum spacing gate/
  );
});
