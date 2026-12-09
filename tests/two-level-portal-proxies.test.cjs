'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {buildInnerPortalProxies, validateInnerPortalConnectors} = require('../tools/two-level-portal-proxies.cjs');

function placement() {
  return {
    nodes: [
      {id: 'a', subsystem: 'alpha', x: 20, y: 40, width: 40, height: 20},
      {id: 'b', subsystem: 'beta', x: 220, y: 40, width: 40, height: 20}
    ],
    subsystemContainers: [
      {subsystem: 'alpha', x: 0, y: 0, width: 100, height: 100},
      {subsystem: 'beta', x: 200, y: 0, width: 100, height: 100}
    ]
  };
}

const ports = [
  {edgeRef: 'e1', originalIndex: 0, role: 'source', subsystem: 'alpha', nodeId: 'a', side: 'right', x: 100, y: 50},
  {edgeRef: 'e1', originalIndex: 0, role: 'target', subsystem: 'beta', nodeId: 'b', side: 'left', x: 200, y: 50}
];

test('inner proxies are buffered inside real subsystem bounds and preserve edge endpoint identity', () => {
  const result = buildInnerPortalProxies(placement(), ports);
  assert.equal(result.proxies.length, 2);
  assert.equal(result.metrics.uniquePortalIdentities, 2);
  assert.equal(result.metrics.nodeProxyOverlapPairs, 0);
  assert.equal(result.metrics.proxyOverlapPairs, 0);
  assert.deepEqual(result.proxies.map(proxy => proxy.id), [
    'inner-proxy:e1:source', 'inner-proxy:e1:target'
  ]);
  const source = result.proxies[0];
  assert.equal(source.facePoint.x, source.rect.x + source.rect.width);
  assert.equal(source.facePoint.y, 50);
  assert.ok(source.rect.x + source.rect.width < 98);
  const target = result.proxies[1];
  assert.equal(target.facePoint.x, target.rect.x);
  assert.equal(target.facePoint.y, 50);
  assert.ok(target.rect.x > 202);
});

test('inner proxy placement is deterministic regardless of input port order', () => {
  const first = buildInnerPortalProxies(placement(), ports);
  const second = buildInnerPortalProxies(placement(), ports.slice().reverse());
  assert.deepEqual(first, second);
});

test('inner proxy placement rejects a proxy overlapping an actual graph node', () => {
  const crowded = placement();
  crowded.nodes[0] = {...crowded.nodes[0], x: 94, y: 48, width: 5, height: 5};
  assert.throws(() => buildInnerPortalProxies(crowded, ports), /inner proxy placement collisions/);
});

test('inner proxy placement rejects duplicate endpoint identity', () => {
  assert.throws(() => buildInnerPortalProxies(placement(), [...ports, ports[0]]), /duplicate portal proxy identity/);
});

test('inner proxy placement rejects a port not on its declared wall', () => {
  assert.throws(() => buildInnerPortalProxies(placement(), [{...ports[0], x: 99}]), /not on its declared subsystem boundary/);
});

test('inner proxy placement fails closed when the buffered interior is too small', () => {
  const small = {
    nodes: [],
    subsystemContainers: [{subsystem: 'alpha', x: 0, y: 0, width: 8, height: 8}]
  };
  assert.throws(() => buildInnerPortalProxies(small, [{
    edgeRef: 'e', role: 'source', subsystem: 'alpha', side: 'right', x: 8, y: 4
  }]), /does not fit inside the buffered subsystem interior/);
});


test('inner proxy connectors cross only their exact buffered portal', () => {
  const placed = placement();
  const proxies = buildInnerPortalProxies(placed, ports);
  const result = validateInnerPortalConnectors(placed, ports, proxies.proxies);
  assert.equal(result.connectorCount, 2);
  assert.equal(result.portalGeometryCount, 2);
  assert.equal(result.wallObstructionPairs, 0);
  assert.equal(result.wallCrossingsOutsidePortals, 0);
  assert.equal(result.portalIdentityMismatches, 0);
  assert.equal(result.portalBufferClearanceFailures, 0);
  assert.equal(result.portalCrossingCountMismatch, 0);
  assert.equal(result.wallCoverageGaps, 0);
  assert.equal(result.wallCoverageUnexpectedBlocks, 0);
});

test('inner proxy connector geometry rejects openings that violate adjacent-port clearance', () => {
  const placed = placement();
  const crowdedPorts = [
    {...ports[0], edgeRef: 'e1', y: 47},
    {...ports[0], edgeRef: 'e2', originalIndex: 1, y: 53},
    ports[1]
  ];
  const proxies = buildInnerPortalProxies(placed, crowdedPorts);
  assert.throws(
    () => validateInnerPortalConnectors(placed, crowdedPorts, proxies.proxies, {portalWidth: 5}),
    /portal clearance envelopes overlap/
  );
});
