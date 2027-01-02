'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  selectBundleRepresentatives,
  orderRouteItems,
  buildOutwardProxyPort,
  buildCorridorMatrixRoutingGraph,
  pointOnRectBoundary,
  pointOnOutwardFace
} = require('../tools/two-level-outer-proxy-corridor-matrix-smoke.cjs');

function samplePlan() {
  return {
    bundles: [
      {
        id: 'bundle:a:b:CALL',
        fromSubsystem: 'a',
        toSubsystem: 'b',
        type: 'CALL',
        edges: [
          {edgeRef: 'edge-3', originalIndex: 3, edge: {from: 'a1', to: 'b1', type: 'CALL'}},
          {edgeRef: 'edge-1', originalIndex: 1, edge: {from: 'a2', to: 'b2', type: 'CALL'}}
        ]
      },
      {
        id: 'bundle:a:b:MEMBER_CALL',
        fromSubsystem: 'a',
        toSubsystem: 'b',
        type: 'MEMBER_CALL',
        edges: [
          {edgeRef: 'edge-2', originalIndex: 2, edge: {from: 'a3', to: 'b3', type: 'MEMBER_CALL'}}
        ]
      },
      {
        id: 'bundle:b:a:CALL',
        fromSubsystem: 'b',
        toSubsystem: 'a',
        type: 'CALL',
        edges: [
          {edgeRef: 'edge-4', originalIndex: 4, edge: {from: 'b1', to: 'a1', type: 'CALL'}}
        ]
      }
    ]
  };
}

test('corridor representatives cover every directed bundle and preserve edge identity', () => {
  const plan = samplePlan();
  const selected = selectBundleRepresentatives(plan);
  assert.deepEqual(selected.map(item => item.edgeRef), ['edge-1', 'edge-2', 'edge-4']);
  assert.equal(new Set(selected.map(item => item.bundleId)).size, 3);
  assert.equal(new Set(selected.map(item =>
    JSON.stringify([item.fromSubsystem, item.toSubsystem])
  )).size, 2);
  assert.equal(selected[0].edge.from, 'a2');
});

test('corridor representative selection is deterministic and supports multiple samples per bundle', () => {
  const plan = samplePlan();
  const first = selectBundleRepresentatives(plan, {perBundle: 2});
  const second = selectBundleRepresentatives(plan, {perBundle: 2});
  assert.deepEqual(first, second);
  assert.deepEqual(first.map(item => item.edgeRef), ['edge-1', 'edge-2', 'edge-3', 'edge-4']);
});

test('balanced external-edge limit selects an exact deterministic round-robin sample across all bundles', () => {
  const plan = {
    bundles: Array.from({length: 40}, (_, bundleIndex) => ({
      id: 'bundle-' + bundleIndex,
      fromSubsystem: 'source-' + bundleIndex,
      toSubsystem: 'target-' + bundleIndex,
      type: 'CALL',
      edges: Array.from({length: 5}, (_, depth) => ({
        edgeRef: 'edge-' + bundleIndex + '-' + depth,
        originalIndex: bundleIndex * 10 + depth,
        edge: {from: 's' + bundleIndex, to: 't' + bundleIndex, type: 'CALL'}
      }))
    }))
  };
  const first = selectBundleRepresentatives(plan, {maxExternalEdges: 100});
  const second = selectBundleRepresentatives(plan, {maxExternalEdges: 100});
  assert.equal(first.length, 100);
  assert.deepEqual(first, second);
  assert.equal(new Set(first.map(item => item.bundleId)).size, 40);
  assert.equal(first.filter(item => item.edgeRef.endsWith('-0')).length, 40);
  assert.equal(first.filter(item => item.edgeRef.endsWith('-1')).length, 40);
  assert.equal(first.filter(item => item.edgeRef.endsWith('-2')).length, 20);
  assert.equal(new Set(first.map(item => item.edgeRef)).size, 100);
});

test('balanced external-edge limit validates bundle coverage and conflicting selectors', () => {
  const plan = samplePlan();
  assert.throws(() => selectBundleRepresentatives(plan, {maxExternalEdges: 2}), /at least equal to bundle count/);
  assert.throws(() => selectBundleRepresentatives(plan, {maxExternalEdges: 3, perBundle: 1}), /mutually exclusive/);
  assert.throws(() => selectBundleRepresentatives(plan, {maxExternalEdges: 3.5}), /at least equal to bundle count/);
});

test('corridor representative selection rejects invalid plans and sample sizes', () => {
  assert.throws(() => selectBundleRepresentatives(null), /bundles/);
  assert.throws(() => selectBundleRepresentatives(samplePlan(), {perBundle: 0}), /positive integer/);
  assert.throws(() => selectBundleRepresentatives(samplePlan(), {perBundle: 1.5}), /positive integer/);
});

test('route ordering is deterministic and can prioritize longer corridors without changing identity', () => {
  const selected = [
    {edgeRef: 'short', originalIndex: 1},
    {edgeRef: 'long', originalIndex: 2},
    {edgeRef: 'middle', originalIndex: 3}
  ];
  const proxy = (edgeRef, role, x) => ({
    edgeRef, role, rect: {x, y: 0, width: 2, height: 2}
  });
  const proxies = new Map();
  for (const [edgeRef, start, end] of [
    ['short', 0, 10], ['long', 0, 100], ['middle', 0, 40]
  ]) {
    proxies.set(edgeRef + '\u0000source', proxy(edgeRef, 'source', start));
    proxies.set(edgeRef + '\u0000target', proxy(edgeRef, 'target', end));
  }
  assert.deepEqual(orderRouteItems(selected, proxies).map(item => item.edgeRef),
    ['short', 'long', 'middle']);
  assert.deepEqual(orderRouteItems(selected, proxies, 'longest-first').map(item => item.edgeRef),
    ['long', 'middle', 'short']);
  const firstLongest = orderRouteItems(selected, proxies, 'longest-first');
  const secondLongest = orderRouteItems(selected, proxies, 'longest-first');
  assert.deepEqual(firstLongest, secondLongest);
  assert.throws(() => orderRouteItems(selected, proxies, 'random'), /route order/);
});

test('routing graph preserves all container and outer-proxy obstacles with exact edge endpoints', () => {
  const placement = {
    subsystemContainers: [
      {subsystem: 'a', x: 0, y: 0, width: 10, height: 10},
      {subsystem: 'b', x: 30, y: 0, width: 10, height: 10},
      {subsystem: 'third', x: 15, y: 20, width: 8, height: 8}
    ]
  };
  const proxies = [
    {id: 'proxy:e1:source', edgeRef: 'e1', role: 'source', side: 'right',
      rect: {x: 13, y: 3, width: 3.5, height: 3.5}},
    {id: 'proxy:e1:target', edgeRef: 'e1', role: 'target', side: 'left',
      rect: {x: 22, y: 3, width: 3.5, height: 3.5}},
    {id: 'proxy:e2:source', edgeRef: 'e2', role: 'source', side: 'bottom',
      rect: {x: 13, y: 8, width: 3.5, height: 3.5}},
    {id: 'proxy:e2:target', edgeRef: 'e2', role: 'target', side: 'top',
      rect: {x: 22, y: 8, width: 3.5, height: 3.5}},
    {id: 'proxy:unselected:source', edgeRef: 'unselected', role: 'source', side: 'top',
      rect: {x: 50, y: 20, width: 3.5, height: 3.5}}
  ];
  const selected = [
    {edgeRef: 'e1'},
    {edgeRef: 'e2'}
  ];
  const result = buildCorridorMatrixRoutingGraph(placement, proxies, selected);
  assert.equal(result.children.length, 8);
  assert.equal(result.edges.length, 2);
  assert.equal(result.edges[0].source, 'proxy:e1:source');
  assert.equal(result.edges[0].sourcePort, 'proxy:e1:source:outward-port');
  assert.equal(result.edges[0].target, 'proxy:e1:target');
  assert.equal(result.edges[0].targetPort, 'proxy:e1:target:outward-port');
  assert.equal(result.edges[1].source, 'proxy:e2:source');
  assert.equal(result.edges[1].sourcePort, 'proxy:e2:source:outward-port');
  assert.equal(result.edges[1].target, 'proxy:e2:target');
  assert.equal(result.edges[1].targetPort, 'proxy:e2:target:outward-port');
  const sourcePort = result.children.find(node => node.id === 'proxy:e1:source').ports[0];
  const targetPort = result.children.find(node => node.id === 'proxy:e1:target').ports[0];
  assert.deepEqual(sourcePort, {
    id: 'proxy:e1:source:outward-port',
    x: 3.5, y: 1.75, width: 0, height: 0,
    properties: {'port.side': 'EAST'}
  });
  assert.deepEqual(targetPort, {
    id: 'proxy:e1:target:outward-port',
    x: 0, y: 1.75, width: 0, height: 0,
    properties: {'port.side': 'WEST'}
  });
  const unselectedProxy = result.children.find(node => node.id === 'proxy:unselected:source');
  assert.equal(unselectedProxy.width, 3.5);
  assert.equal(unselectedProxy.height, 3.5);
  assert.equal(unselectedProxy.ports, undefined);
});

test('routing graph rejects duplicate or missing endpoint proxy identities', () => {
  const placement = {subsystemContainers: []};
  const item = {edgeRef: 'e1'};
  const source = {id: 'source', edgeRef: 'e1', role: 'source', side: 'right',
    rect: {x: 0, y: 0, width: 2, height: 2}};
  const target = {id: 'target', edgeRef: 'e1', role: 'target', side: 'left',
    rect: {x: 3, y: 0, width: 2, height: 2}};
  assert.throws(() => buildCorridorMatrixRoutingGraph(
    placement, [source, source, target], [item]
  ), /duplicate outer proxy identity/);
  assert.throws(() => buildCorridorMatrixRoutingGraph(
    placement, [source], [item]
  ), /missing outer proxy pair/);
});

test('outer proxy attachment can be constrained to the outward wall face', () => {
  const cases = [
    {side: 'left', rect: {x: 0, y: 0, width: 4, height: 4}, point: {x: 0, y: 2}},
    {side: 'right', rect: {x: 0, y: 0, width: 4, height: 4}, point: {x: 4, y: 2}},
    {side: 'top', rect: {x: 0, y: 0, width: 4, height: 4}, point: {x: 2, y: 0}},
    {side: 'bottom', rect: {x: 0, y: 0, width: 4, height: 4}, point: {x: 2, y: 4}}
  ];
  for (const item of cases) {
    const proxy = {side: item.side, rect: item.rect};
    assert.equal(pointOnRectBoundary(item.point, item.rect), true);
    assert.equal(pointOnOutwardFace(item.point, proxy), true);
    const wrongSide = {left: 'right', right: 'left', top: 'bottom', bottom: 'top'}[item.side];
    const wrongPoint = wrongSide === 'left' ? {x: 0, y: 2} :
      wrongSide === 'right' ? {x: 4, y: 2} :
      wrongSide === 'top' ? {x: 2, y: 0} : {x: 2, y: 4};
    assert.equal(pointOnOutwardFace(wrongPoint, proxy), false);
  }
});

test('outward proxy ports pin exact side and boundary coordinates on all four sides', () => {
  const cases = [
    {side: 'left', x: 0, y: 1.75, expected: 'WEST'},
    {side: 'right', x: 3.5, y: 1.75, expected: 'EAST'},
    {side: 'top', x: 1.75, y: 0, expected: 'NORTH'},
    {side: 'bottom', x: 1.75, y: 3.5, expected: 'SOUTH'}
  ];
  for (const item of cases) {
    const port = buildOutwardProxyPort({
      id: 'proxy:' + item.side,
      side: item.side,
      rect: {x: 10, y: 20, width: 3.5, height: 3.5}
    });
    assert.equal(port.x, item.x);
    assert.equal(port.y, item.y);
    assert.equal(port.width, 0);
    assert.equal(port.height, 0);
    assert.equal(port.properties['port.side'], item.expected);
  }
  assert.throws(() => buildOutwardProxyPort({
    id: 'proxy:invalid',
    side: 'diagonal',
    rect: {x: 0, y: 0, width: 3.5, height: 3.5}
  }), /unknown outer proxy side/);
});
