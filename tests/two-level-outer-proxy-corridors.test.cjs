'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {analyzeOuterProxyCorridors} = require('../tools/two-level-outer-proxy-corridors.cjs');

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
  assert.equal(result.diagnosticOnly, true);
});

test('diagnostic reports outer proxy collisions with foreign subsystem containers', () => {
  const {placement, ports} = fixture();
  placement.subsystemContainers.push({subsystem: 'C', x: 14, y: 0, width: 5, height: 10});
  const result = analyzeOuterProxyCorridors(placement, ports);
  assert.ok(result.metrics.foreignContainerOverlapPairs > 0);
  assert.ok(result.proxyContainerCollisionsByPair['A <-> C'] > 0);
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
