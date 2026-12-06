'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {analyzeOuterProxyCorridors, buildAlternateSideAssignment, evaluateAlternateSideAssignments} = require('../tools/two-level-outer-proxy-corridors.cjs');

function fixture() {
  const placement = {subsystemContainers: [
    {subsystem: 'A', x: 0, y: 0, width: 10, height: 10},
    {subsystem: 'B', x: 30, y: 0, width: 10, height: 10}
  ]};
  const ports = [
    {edgeRef: 'e1', role: 'source', subsystem: 'A', neighborSubsystem: 'B',
      side: 'right', x: 10, y: 5},
    {edgeRef: 'e1', role: 'target', subsystem: 'B', neighborSubsystem: 'A',
      side: 'left', x: 30, y: 5}
  ];
  return {placement, ports};
}

test('outer proxies are placed outside the declared wall with buffer-aware offset', () => {
  const {placement, ports} = fixture();
  const result = analyzeOuterProxyCorridors(placement, ports);
  assert.equal(result.proxies.length, 2);
  assert.deepEqual(result.proxies[0].rect, {x: 13.05, y: 3, width: 4, height: 4});
  assert.deepEqual(result.proxies[1].rect, {x: 22.95, y: 3, width: 4, height: 4});
  assert.equal(result.metrics.foreignContainerOverlapPairs, 0);
  assert.equal(result.metrics.proxyOverlapPairs, 0);
  assert.ok(Math.abs(result.metrics.minimumProxyClearance - 5.9) < 1e-9);
  assert.ok(Math.abs(result.metrics.minimumBufferedProxyClearance - 3.9) < 1e-9);
  assert.equal(result.metrics.proxyBufferConflictPairs, 0);
  assert.equal(result.diagnosticOnly, true);
});

test('diagnostic reports outer proxy collisions with foreign subsystem containers', () => {
  const {placement, ports} = fixture();
  placement.subsystemContainers.push({subsystem: 'C', x: 14, y: 0, width: 5, height: 10});
  const result = analyzeOuterProxyCorridors(placement, ports);
  assert.ok(result.metrics.foreignContainerOverlapPairs > 0);
  assert.ok(result.proxyContainerCollisionsByPair['A <-> C'] > 0);
  assert.ok(result.proxyContainerCollisionDetailsByPair['A <-> C'].proxySideCounts.right > 0);
  assert.equal(result.metrics.containerOverlapPairs, 0);
});

test('diagnostic reports proxy-to-proxy collisions and tightest subsystem pair', () => {
  const {placement, ports} = fixture();
  placement.subsystemContainers[1].x = 20;
  ports[1].x = 20;
  const result = analyzeOuterProxyCorridors(placement, ports);
  assert.equal(result.metrics.proxyOverlapPairs, 1);
  assert.equal(result.metrics.tightestCrossSubsystemProxyPair.subsystemPair, 'A <-> B');
});

test('diagnostic validates port identity, wall side, and geometry inputs', () => {
  const {placement, ports} = fixture();
  assert.throws(() => analyzeOuterProxyCorridors(placement, [...ports, ports[0]]), /duplicate outer proxy identity/);
  assert.throws(() => analyzeOuterProxyCorridors(placement, [{...ports[0], x: 9}]), /not on its declared wall/);
  assert.throws(() => analyzeOuterProxyCorridors(placement, ports, {proxySize: 0}), /proxySize must be positive/);
});

test('outer proxy offsets are correct on all four subsystem sides', () => {
  const box = {subsystem: 'S', x: 10, y: 20, width: 30, height: 40};
  const cases = [
    {side: 'left', x: 10, y: 40, expected: {x: 2.95, y: 38, width: 4, height: 4}},
    {side: 'right', x: 40, y: 40, expected: {x: 43.05, y: 38, width: 4, height: 4}},
    {side: 'top', x: 25, y: 20, expected: {x: 23, y: 12.95, width: 4, height: 4}},
    {side: 'bottom', x: 25, y: 60, expected: {x: 23, y: 63.05, width: 4, height: 4}}
  ];
  for (const [index, item] of cases.entries()) {
    const result = analyzeOuterProxyCorridors({subsystemContainers: [box]}, [{
      edgeRef: 'side-' + index, role: 'source', subsystem: 'S',
      side: item.side, x: item.x, y: item.y
    }]);
    const actual = result.proxies[0].rect;
    for (const key of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(actual[key] - item.expected[key]) < 1e-9, item.side + ' ' + key);
    }
  }
});

test('buffer-aware diagnostic detects clearance conflicts without raw rectangle overlap', () => {
  const box = {subsystem: 'S', x: 0, y: 0, width: 40, height: 20};
  const ports = [
    {edgeRef: 'e1', role: 'source', subsystem: 'S', side: 'right', x: 40, y: 7},
    {edgeRef: 'e2', role: 'source', subsystem: 'S', side: 'right', x: 40, y: 13}
  ];
  const result = analyzeOuterProxyCorridors({subsystemContainers: [box]}, ports);
  assert.equal(result.metrics.proxyOverlapPairs, 0);
  assert.equal(result.metrics.proxyBufferConflictPairs, 1);
  assert.equal(result.metrics.sameSubsystemProxyBufferConflictPairs, 1);
  assert.equal(result.metrics.crossSubsystemProxyBufferConflictPairs, 0);
  assert.equal(result.metrics.minimumBufferedProxyClearance, 0);
});

test('foreign-container buffer conflict is reported before raw overlap', () => {
  const placement = {subsystemContainers: [
    {subsystem: 'A', x: 0, y: 0, width: 10, height: 10},
    {subsystem: 'C', x: 18, y: 0, width: 5, height: 10}
  ]};
  const ports = [{
    edgeRef: 'e1', role: 'source', subsystem: 'A', neighborSubsystem: 'C',
    side: 'right', x: 10, y: 5
  }];
  const result = analyzeOuterProxyCorridors(placement, ports);
  assert.equal(result.metrics.foreignContainerOverlapPairs, 0);
  assert.equal(result.metrics.foreignContainerBufferConflictPairs, 1);
  assert.ok(result.metrics.minimumForeignContainerClearance > 0);
  assert.equal(result.metrics.minimumBufferedForeignContainerClearance, 0);
});

test('container overlaps and the tightest container pair are reported', () => {
  const placement = {subsystemContainers: [
    {subsystem: 'A', x: 0, y: 0, width: 10, height: 10},
    {subsystem: 'B', x: 9, y: 0, width: 10, height: 10}
  ]};
  const result = analyzeOuterProxyCorridors(placement, []);
  assert.equal(result.metrics.containerOverlapPairs, 1);
  assert.equal(result.metrics.minimumContainerClearance, 0);
  assert.equal(result.metrics.tightestContainerPair, 'A <-> B');
});

test('3.5-unit outer proxies retain positive buffered spacing at six-unit centers', () => {
  const box = {subsystem: 'S', x: 0, y: 0, width: 40, height: 20};
  const ports = [
    {edgeRef: 'e1', role: 'source', subsystem: 'S', side: 'right', x: 40, y: 7},
    {edgeRef: 'e2', role: 'source', subsystem: 'S', side: 'right', x: 40, y: 13}
  ];
  const result = analyzeOuterProxyCorridors({subsystemContainers: [box]}, ports, {proxySize: 3.5});
  assert.equal(result.metrics.proxyBufferConflictPairs, 0);
  assert.ok(Math.abs(result.metrics.minimumBufferedProxyClearance - 0.5) < 1e-9);
});

test('alternate-side evaluation re-slots moved and existing endpoints without mutating input', () => {
  const placement = {subsystemContainers: [
    {subsystem: 'A', x: 0, y: 0, width: 100, height: 100},
    {subsystem: 'B', x: 180, y: 0, width: 30, height: 30},
    {subsystem: 'C', x: 0, y: 180, width: 30, height: 30}
  ]};
  const ports = [
    {edgeRef: 'move-1', role: 'source', subsystem: 'A', neighborSubsystem: 'B',
      side: 'top', x: 50, y: 0},
    {edgeRef: 'stay-1', role: 'source', subsystem: 'A', neighborSubsystem: 'C',
      side: 'right', x: 100, y: 50}
  ];
  const before = JSON.stringify(ports);
  const result = evaluateAlternateSideAssignments(placement, ports, {
    subsystem: 'A', neighborSubsystem: 'B', currentSide: 'top'
  }, {proxySize: 3.5});
  assert.equal(result.selectedEndpointCount, 1);
  assert.deepEqual(result.candidates.map(item => item.side), ['left', 'right', 'bottom']);
  assert.equal(result.candidates.find(item => item.side === 'right').resultingSidePortCount, 2);
  assert.ok(result.candidates.every(item => item.movedEndpointCount === 1));
  assert.equal(JSON.stringify(ports), before);
});

test('alternate-side evaluation rejects selectors that match no endpoints', () => {
  const placement = {subsystemContainers: [
    {subsystem: 'A', x: 0, y: 0, width: 100, height: 100}
  ]};
  assert.throws(() => evaluateAlternateSideAssignments(placement, [], {
    subsystem: 'A', neighborSubsystem: 'B', currentSide: 'top'
  }), /matched no ports/);
});


test('alternate-side candidate materializes a separate port inventory without mutating production ports', () => {
  const placement = {subsystemContainers: [
    {subsystem: 'A', x: 0, y: 0, width: 100, height: 100},
    {subsystem: 'B', x: 180, y: 0, width: 30, height: 30},
    {subsystem: 'C', x: 0, y: 180, width: 30, height: 30}
  ]};
  const ports = [
    {edgeRef: 'move-1', role: 'source', subsystem: 'A', neighborSubsystem: 'B',
      side: 'top', x: 50, y: 0},
    {edgeRef: 'stay-1', role: 'source', subsystem: 'A', neighborSubsystem: 'C',
      side: 'right', x: 100, y: 50}
  ];
  const before = JSON.stringify(ports);
  const candidate = buildAlternateSideAssignment(placement, ports, {
    subsystem: 'A', neighborSubsystem: 'B', currentSide: 'top'
  }, 'bottom', {inset: 12, minSpacing: 6});
  assert.equal(candidate.movedEndpointCount, 1);
  assert.equal(candidate.resultingSidePortCount, 1);
  assert.equal(candidate.resultingPortSpacing, 38);
  const moved = candidate.ports.find(port => port.edgeRef === 'move-1');
  const unchanged = candidate.ports.find(port => port.edgeRef === 'stay-1');
  assert.equal(moved.side, 'bottom');
  assert.equal(moved.y, 100);
  assert.equal(unchanged.side, 'right');
  assert.equal(unchanged.x, 100);
  assert.equal(JSON.stringify(ports), before);
  assert.notEqual(candidate.ports, ports);
});

test('alternate-side candidate rejects current or invalid side', () => {
  const {placement, ports} = fixture();
  const selector = {subsystem: 'A', neighborSubsystem: 'B', currentSide: 'right'};
  assert.throws(() => buildAlternateSideAssignment(placement, ports, selector, 'right'), /different valid wall side/);
  assert.throws(() => buildAlternateSideAssignment(placement, ports, selector, 'diagonal'), /different valid wall side/);
});

test('targeted alternate-side assignment moves only the selected original edge endpoint', () => {
  const placement = {subsystemContainers: [
    {subsystem: 'A', x: 0, y: 0, width: 100, height: 100},
    {subsystem: 'B', x: 180, y: 0, width: 30, height: 30},
    {subsystem: 'C', x: 0, y: 180, width: 30, height: 30}
  ]};
  const ports = [
    {edgeRef: 'move-683', originalIndex: 683, role: 'target', subsystem: 'A',
      neighborSubsystem: 'B', side: 'left', x: 0, y: 30},
    {edgeRef: 'keep-684', originalIndex: 684, role: 'target', subsystem: 'A',
      neighborSubsystem: 'B', side: 'left', x: 0, y: 70},
    {edgeRef: 'existing-900', originalIndex: 900, role: 'source', subsystem: 'A',
      neighborSubsystem: 'C', side: 'top', x: 50, y: 0}
  ];
  const before = JSON.stringify(ports);
  const result = buildAlternateSideAssignment(placement, ports, {
    subsystem: 'A', neighborSubsystem: 'B', currentSide: 'left',
    role: 'target', originalIndex: 683
  }, 'top', {inset: 12, minSpacing: 6});
  assert.equal(result.movedEndpointCount, 1);
  assert.equal(result.resultingSidePortCount, 2);
  assert.ok(Math.abs(result.resultingPortSpacing - 76 / 3) < 1e-9);
  assert.equal(result.ports.find(port => port.originalIndex === 683).side, 'top');
  assert.equal(result.ports.find(port => port.originalIndex === 684).side, 'left');
  assert.equal(result.ports.find(port => port.originalIndex === 900).side, 'top');
  assert.equal(JSON.stringify(ports), before);
});
