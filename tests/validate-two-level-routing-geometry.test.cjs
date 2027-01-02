'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {stableEdgeKey} = require('../tools/two-level-routing-plan.cjs');
const {
  validateGeometry,
  measureRoutePairs,
  measureRoutePairDetails,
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
          {id: 'source', subsystem: 'alpha', x: 0, y: 0, width: 10, height: 10},
          {id: 'target', subsystem: 'beta', x: 90, y: 0, width: 10, height: 10}
        ],
        subsystemContainers: [
          {id: 'alpha-box', subsystem: 'alpha', x: -5, y: -5, width: 20, height: 20},
          {id: 'beta-box', subsystem: 'beta', x: 85, y: -5, width: 20, height: 20}
        ]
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

test('independent validator rejects node geometry assigned to the wrong subsystem', () => {
  const {graph, artifact} = fixture();
  artifact.geometry.nodes[0].subsystem = 'beta';
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.equal(result.metrics.nodeSubsystemMismatches, 1);
});

test('independent validator rejects a route through an unrelated node rectangle', () => {
  const {graph, artifact} = fixture();
  graph.nodes.push({id: 'obstacle', subsystem: 'gamma'});
  artifact.geometry.nodes.push({id: 'obstacle', subsystem: 'gamma', x: 40, y: 0, width: 10, height: 10});
  artifact.geometry.subsystemContainers.push({id: 'gamma-box', subsystem: 'gamma', x: 35, y: -5, width: 20, height: 20});
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.equal(result.metrics.nodeObstructionPairs, 1);
});

test('independent validator rejects non-orthogonal route segments', () => {
  const {graph, artifact} = fixture();
  artifact.routes[0].points = [{x: 10, y: 5}, {x: 50, y: 20}, {x: 90, y: 5}];
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.equal(result.metrics.nonOrthogonalSegments, 2);
});

test('independent validator reports diagonal segments without crashing the card-obstruction scan', () => {
  const {graph, artifact} = fixture();
  graph.nodes.push({id: 'obstacle', subsystem: 'gamma'});
  artifact.geometry.nodes.push({id: 'obstacle', subsystem: 'gamma', x: 40, y: 0, width: 10, height: 10});
  artifact.geometry.subsystemContainers.push({id: 'gamma-box', subsystem: 'gamma', x: 35, y: -5, width: 20, height: 20});
  artifact.routes[0].points = [{x: 10, y: 5}, {x: 50, y: 20}, {x: 90, y: 5}];
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.equal(result.metrics.nonOrthogonalSegments, 2);
  assert.ok(result.issues.some(issue => issue.includes('non-orthogonal')));
});

test('independent validator rejects overlapping subsystem containers', () => {
  const {graph, artifact} = fixture();
  graph.nodes.push({id: 'extra', subsystem: 'gamma'});
  artifact.geometry.nodes.push({id: 'extra', subsystem: 'gamma', x: 40, y: 20, width: 10, height: 10});
  artifact.geometry.subsystemContainers.push({
    id: 'gamma-box', subsystem: 'gamma', x: 10, y: 10, width: 40, height: 20
  });
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.equal(result.metrics.subsystemOverlapPairs, 1);
});

test('independent validator rejects duplicate subsystem container identities', () => {
  const {graph, artifact} = fixture();
  artifact.geometry.subsystemContainers.push({
    id: 'duplicate-alpha-box', subsystem: 'alpha', x: -5, y: -5, width: 20, height: 20
  });
  const result = validateGeometry(artifact, graph);
  assert.equal(result.geometryAccepted, false);
  assert.equal(result.metrics.containerInventoryComplete, false);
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

test('segment spatial index does not pair routes whose bounding boxes overlap only in empty space', () => {
  const metrics = measureRoutePairs([
    {from: 'a', to: 'b', points: [{x: 0, y: 0}, {x: 1000, y: 0}, {x: 1000, y: 1000}]},
    {from: 'c', to: 'd', points: [{x: 0, y: 1000}, {x: 0, y: 500}, {x: 500, y: 500}]}
  ]);
  assert.equal(metrics.candidateRoutePairs, 0);
  assert.equal(metrics.crossingPairs, 0);
});

test('route-pair metrics count both a crossing and a shared segment for one route pair', () => {
  const metrics = measureRoutePairs([
    {from: 'a', to: 'b', points: [{x: 0, y: 5}, {x: 10, y: 5}, {x: 10, y: 10}]},
    {from: 'x', to: 'y', points: [{x: 5, y: 5}, {x: 15, y: 5}, {x: 15, y: 0}, {x: 7, y: 0}, {x: 7, y: 10}]}
  ]);
  assert.equal(metrics.overlapPairs, 1);
  assert.equal(metrics.crossingPairs, 1);
});

test('route-pair metrics count a crossing that occurs exactly at an internal bend', () => {
  const metrics = measureRoutePairs([
    {from: 'a', to: 'b', points: [{x: 0, y: 5}, {x: 10, y: 5}, {x: 10, y: 10}]},
    {from: 'x', to: 'y', points: [{x: 10, y: 0}, {x: 10, y: 5}, {x: 20, y: 5}]}
  ]);
  assert.equal(metrics.crossingPairs, 1);
});

test('route-pair metrics still detect shared path overlap for edges with a common endpoint', () => {
  const metrics = measureRoutePairs([
    {from: 'a', to: 'b', points: [{x: 0, y: 5}, {x: 10, y: 5}]},
    {from: 'a', to: 'c', points: [{x: 0, y: 5}, {x: 10, y: 5}]}
  ]);
  assert.equal(metrics.overlapPairs, 1);
});

test('route-pair metrics exclude only the shared endpoint touch, not unrelated crossings', () => {
  const metrics = measureRoutePairs([
    {from: 'a', to: 'b', points: [{x: 0, y: 5}, {x: 10, y: 5}]},
    {from: 'b', to: 'c', points: [{x: 10, y: 5}, {x: 10, y: 10}]},
    {from: 'x', to: 'y', points: [{x: 5, y: 0}, {x: 5, y: 10}]}
  ]);
  assert.equal(metrics.crossingPairs, 1);
});


test('route-pair diagnostics identify exact overlapping edge pairs and segment geometry', () => {
  const routes = [
    {
      edgeRef: 'edge-a', originalIndex: 7, bundleId: 'bundle:a:b:CALL',
      fromSubsystem: 'a', toSubsystem: 'b', type: 'CALL',
      points: [{x: 0, y: 5}, {x: 10, y: 5}]
    },
    {
      edgeRef: 'edge-b', originalIndex: 9, bundleId: 'bundle:c:d:READS',
      fromSubsystem: 'c', toSubsystem: 'd', type: 'READS',
      points: [{x: 4, y: 5}, {x: 14, y: 5}]
    },
    {
      edgeRef: 'edge-c', originalIndex: 11,
      points: [{x: 0, y: 20}, {x: 10, y: 20}]
    }
  ];
  const details = measureRoutePairDetails(routes);
  assert.equal(details.length, 1);
  assert.equal(details[0].leftRoute.edgeRef, 'edge-a');
  assert.equal(details[0].rightRoute.edgeRef, 'edge-b');
  assert.equal(details[0].leftRoute.bundleId, 'bundle:a:b:CALL');
  assert.deepEqual(details[0].overlapSegments, [{
    leftSegment: 1,
    rightSegment: 1,
    start: {x: 4, y: 5},
    end: {x: 10, y: 5},
    length: 6
  }]);
});
