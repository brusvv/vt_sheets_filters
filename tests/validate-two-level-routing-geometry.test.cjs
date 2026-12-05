'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {stableEdgeKey} = require('../tools/two-level-routing-plan.cjs');
const {
  validateGeometry,
  measureRoutePairs,
  segmentRelation
} = require('../tools/validate-two-level-routing-geometry.cjs');

function fixture() {
  const graph = {
    nodes: [
      {id: 'source', subsystem: 'alpha'},
      {id: 'target', subsystem: 'beta'}
    ],
    edges: [{from: 'source', to: 'target', type: 'CALL'}]
  };
  const edge = graph.edges[0];
  return {
    graph,
    artifact: {
      geometryAccepted: false,
      geometry: {
        nodes: [
          {id: 'source', x: 0, y: 0, width: 10, height: 10},
          {id: 'target', x: 90, y: 0, width: 10, height: 10}
        ],
        subsystemContainers: []
      },
      routes: [{
        originalIndex: 0,
        edgeRef: 'edge:' + encodeURIComponent(stableEdgeKey(edge)),
        from: 'source',
        to: 'target',
        points: [{x: 10, y: 5}, {x: 90, y: 5}]
      }]
    }
  };
}

test('independent validator accepts complete, orthogonal and unobstructed fixture', () => {
  const {graph, artifact} = fixture();
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, true);
  assert.equal(result.metrics.graphNodes, 2);
  assert.equal(result.metrics.graphEdges, 1);
  assert.equal(result.metrics.missingRoutes, 0);
  assert.equal(result.metrics.endpointFailures, 0);
  assert.equal(result.metrics.nonOrthogonalSegments, 0);
  assert.equal(result.metrics.nodeObstructionPairs, 0);
});

test('independent validator rejects missing and duplicate route inventory', () => {
  const {graph, artifact} = fixture();
  artifact.routes.push({...artifact.routes[0]});
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.ok(result.issues.some(issue => issue.includes('duplicate')));
  assert.equal(result.metrics.missingRoutes, 0);
});

test('independent validator rejects a route through an unrelated node rectangle', () => {
  const {graph, artifact} = fixture();
  graph.nodes.push({id: 'obstacle', subsystem: 'gamma'});
  artifact.geometry.nodes.push({id: 'obstacle', x: 40, y: 0, width: 10, height: 10});
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.equal(result.metrics.nodeObstructionPairs, 1);
});

test('route-pair classifier distinguishes proper crossings, overlaps and endpoint touches', () => {
  assert.equal(segmentRelation(
    {x: 0, y: 5}, {x: 10, y: 5},
    {x: 5, y: 0}, {x: 5, y: 10}
  ), 'crossing');
  assert.equal(segmentRelation(
    {x: 0, y: 5}, {x: 10, y: 5},
    {x: 5, y: 5}, {x: 15, y: 5}
  ), 'overlap');
  assert.equal(segmentRelation(
    {x: 0, y: 5}, {x: 10, y: 5},
    {x: 10, y: 5}, {x: 10, y: 10}
  ), 'touch');
});

test('route-pair metrics exclude pairs sharing an original graph endpoint', () => {
  const metrics = measureRoutePairs([
    {from: 'a', to: 'b', points: [{x: 0, y: 5}, {x: 10, y: 5}]},
    {from: 'b', to: 'c', points: [{x: 5, y: 0}, {x: 5, y: 10}]},
    {from: 'x', to: 'y', points: [{x: 5, y: 0}, {x: 5, y: 10}]}
  ]);
  assert.equal(metrics.crossingPairs, 1);
});
