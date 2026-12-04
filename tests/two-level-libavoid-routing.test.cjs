'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  runTwoLevelLibavoidRouting,
  buildExternalRoutingGraph,
  pointOnBoundary,
  segmentHitsRectInterior
} = require('../tools/two-level-libavoid-routing.cjs');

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

function fixture() {
  return {
    nodes: [
      {id: 'source', subsystem: 'alpha'},
      {id: 'target', subsystem: 'beta'}
    ],
    edges: [{from: 'source', to: 'target', type: 'CALL'}]
  };
}

function fakeRouteEdges(graph) {
  const byId = new Map(graph.children.map(node => [node.id, node]));
  return new Map(graph.edges.map(edge => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    return [edge.id, {
      sourcePoint: {x: source.x + source.width, y: source.y + source.height / 2},
      targetPoint: {x: target.x, y: target.y + target.height / 2},
      bendPoints: [],
      sourceSide: 'east',
      targetSide: 'west'
    }];
  }));
}

test('Libavoid graph keeps all placed nodes as obstacles and original external edge identities', () => {
  const graph = fixture();
  const placement = {
    nodes: [
      {id: 'source', x: 0, y: 0, width: 100, height: 34},
      {id: 'target', x: 300, y: 0, width: 100, height: 34}
    ]
  };
  const plan = require('../tools/two-level-routing-plan.cjs').buildTwoLevelRoutingPlan(graph);
  const elkGraph = buildExternalRoutingGraph(plan, placement);
  assert.deepEqual(elkGraph.children.map(node => node.id), ['source', 'target']);
  assert.deepEqual(elkGraph.edges.map(edge => edge.id), ['external-edge:0']);
  assert.equal(elkGraph.edges[0].source, 'source');
  assert.equal(elkGraph.edges[0].target, 'target');
});


test('bundle routing keeps endpoint cards and blocks every other subsystem by its container', () => {
  const graph = {
    nodes: [
      {id: 'source', subsystem: 'alpha'},
      {id: 'target', subsystem: 'beta'},
      {id: 'other', subsystem: 'gamma'}
    ],
    edges: [{from: 'source', to: 'target', type: 'CALL'}]
  };
  const plan = require('../tools/two-level-routing-plan.cjs').buildTwoLevelRoutingPlan(graph);
  const placement = {
    nodes: [
      {id: 'source', subsystem: 'alpha', x: 0, y: 0, width: 100, height: 34},
      {id: 'target', subsystem: 'beta', x: 300, y: 0, width: 100, height: 34},
      {id: 'other', subsystem: 'gamma', x: 150, y: 0, width: 100, height: 34}
    ],
    subsystemContainers: [
      {subsystem: 'alpha', x: -20, y: -20, width: 140, height: 80},
      {subsystem: 'beta', x: 280, y: -20, width: 140, height: 80},
      {subsystem: 'gamma', x: 130, y: -20, width: 140, height: 80}
    ]
  };
  const bundle = plan.bundles[0];
  const built = buildExternalRoutingGraph(plan, placement, bundle, bundle.edges);
  assert.deepEqual(built.children.map(node => node.id).sort(), [
    'obstacle-subsystem:gamma', 'source', 'target'
  ]);
  assert.equal(built.edges.length, 1);
});

test('endpoint attachment checks require points on the node boundary', () => {
  const rect = {x: 10, y: 20, width: 100, height: 40};
  assert.equal(pointOnBoundary({x: 10, y: 40}, rect), true);
  assert.equal(pointOnBoundary({x: 110, y: 40}, rect), true);
  assert.equal(pointOnBoundary({x: 60, y: 40}, rect), false);
  assert.equal(pointOnBoundary({x: 110.5, y: 40}, rect), false);
});

test('obstruction predicate detects segment crossings through unrelated card interiors', () => {
  const rect = {x: 10, y: 10, width: 20, height: 20};
  assert.equal(segmentHitsRectInterior({x: 0, y: 20}, {x: 40, y: 20}, rect), true);
  assert.equal(segmentHitsRectInterior({x: 0, y: 5}, {x: 40, y: 5}, rect), false);
  assert.equal(segmentHitsRectInterior({x: 20, y: 0}, {x: 20, y: 40}, rect), true);
});

test('Libavoid experiment preserves one complete route for every original edge', async () => {
  const result = await runTwoLevelLibavoidRouting(fixture(), fakeElk(), fakeRouteEdges);
  assert.equal(result.completeOriginalEdgeRouting, true);
  assert.equal(result.metrics.routeInventoryComplete, true);
  assert.equal(result.metrics.totalRoutes, 1);
  assert.equal(result.metrics.crossSubsystemRoutes, 1);
  assert.equal(result.metrics.endpointAttachmentFailures, 0);
  assert.equal(result.metrics.nonFiniteRoutes, 0);
});


test('smoke sample routes a balanced subset without claiming full route coverage', async () => {
  const graph = {
    nodes: [
      {id: 'source-a', subsystem: 'alpha'},
      {id: 'source-b', subsystem: 'alpha'},
      {id: 'target-a', subsystem: 'beta'},
      {id: 'target-b', subsystem: 'beta'}
    ],
    edges: [
      {from: 'source-a', to: 'target-a', type: 'CALL'},
      {from: 'source-b', to: 'target-b', type: 'CALL'},
      {from: 'source-a', to: 'target-b', type: 'MEMBER_CALL'}
    ]
  };
  const result = await runTwoLevelLibavoidRouting(graph, fakeElk(), fakeRouteEdges, {
    maxExternalEdges: 2
  });
  assert.equal(result.completeOriginalEdgeRouting, false);
  assert.equal(result.metrics.sampled, true);
  assert.equal(result.metrics.crossSubsystemRoutes, 2);
  assert.equal(result.metrics.routeInventoryComplete, false);
  assert.equal(result.metrics.sampleRouteInventoryComplete, true);
});

test('full routing validates concurrency bounds', async () => {
  await assert.rejects(
    () => runTwoLevelLibavoidRouting(fixture(), fakeElk(), fakeRouteEdges, {concurrency: 9}),
    /concurrency must be an integer between 1 and 8/
  );
});

test('Libavoid experiment fails closed when an external route is missing', async () => {
  await assert.rejects(
    () => runTwoLevelLibavoidRouting(fixture(), fakeElk(), async () => new Map()),
    /route inventory mismatch/
  );
});

test('Libavoid experiment fails closed when a route endpoint is not attached to its node', async () => {
  const invalid = () => new Map([['external-edge:0', {
    sourcePoint: {x: 12, y: 12},
    targetPoint: {x: 300, y: 17},
    bendPoints: []
  }]]);
  await assert.rejects(
    () => runTwoLevelLibavoidRouting(fixture(), fakeElk(), invalid),
    /endpoint failures=1/
  );
});
