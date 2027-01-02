'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {buildSubsystemPortalGeometry, validateRouteAgainstWallGeometry, measureWallCoverage} = require('../tools/two-level-portal-geometry.cjs');

const box = {x: 0, y: 0, width: 100, height: 80};

function portal(edgeRef, side, center, width = 4, role = 'source', originalIndex = 0) {
  return {edgeRef, originalIndex, role, side, center, width, subsystem: 'alpha'};
}

test('builds a single portal while keeping the rest of the wall blocked', () => {
  const result = buildSubsystemPortalGeometry(box, [
    portal('e1', 'right', {x: 100, y: 40})
  ]);
  assert.equal(result.metrics.portalCount, 1);
  assert.equal(result.metrics.wallRectangleOverlapPairs, 0);
  assert.equal(result.metrics.wallCoverageGaps, 0);
  assert.equal(result.metrics.openingArea, 8);
  assert.equal(result.metrics.obstacleArea + result.metrics.openingArea, result.metrics.wallArea);
  assert.ok(result.wallObstacles.some(wall => wall.side === 'right' && wall.y < 38));
  assert.ok(result.wallObstacles.some(wall => wall.side === 'right' && wall.y >= 42));
});

test('splits a wall around multiple separated portals deterministically', () => {
  const input = [
    portal('e2', 'top', {x: 35, y: 0}, 4, 'source', 2),
    portal('e1', 'top', {x: 65, y: 0}, 4, 'target', 1)
  ];
  const first = buildSubsystemPortalGeometry(box, input);
  const second = buildSubsystemPortalGeometry(box, input);
  assert.deepEqual(first, second);
  assert.equal(first.portals[0].edgeRef, 'e1');
  assert.equal(first.metrics.portalCount, 2);
  assert.equal(first.metrics.wallCoverageGaps, 0);
});

test('allows minimum spacing only when both portal clearances fit', () => {
  const accepted = buildSubsystemPortalGeometry(box, [
    portal('e1', 'left', {x: 0, y: 30}, 3),
    portal('e2', 'left', {x: 0, y: 36}, 3, 'target', 1)
  ], {wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05});
  assert.equal(accepted.metrics.portalCount, 2);
  assert.throws(() => buildSubsystemPortalGeometry(box, [
    portal('e1', 'left', {x: 0, y: 30}, 4),
    portal('e2', 'left', {x: 0, y: 36}, 4, 'target', 1)
  ], {wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05}), /clearance envelopes overlap/);
});

test('rejects portal centers that are not on the declared boundary', () => {
  assert.throws(() => buildSubsystemPortalGeometry(box, [
    portal('e1', 'right', {x: 99, y: 40})
  ]), /not on its declared wall/);
});

test('rejects portals that intrude into a corner or exceed wall bounds', () => {
  assert.throws(() => buildSubsystemPortalGeometry(box, [
    portal('e1', 'top', {x: 1, y: 0}, 4)
  ]), /exceeds usable wall span/);
});

test('reserves obstacle-buffer clearance between portal openings and wall corners', () => {
  assert.throws(() => buildSubsystemPortalGeometry(box, [
    portal('e1', 'top', {x: 4, y: 0}, 3)
  ], {wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05}), /exceeds usable wall span/);
});

test('rejects non-positive widths and duplicate edgeRef/role identities', () => {
  assert.throws(() => buildSubsystemPortalGeometry(box, [
    portal('e1', 'bottom', {x: 50, y: 80}, 0)
  ]), /positive width/);
  assert.throws(() => buildSubsystemPortalGeometry(box, [
    portal('e1', 'bottom', {x: 40, y: 80}),
    portal('e1', 'bottom', {x: 60, y: 80})
  ]), /duplicate edgeRef\/role/);
});

test('frame corners remain covered and wall strips do not overlap', () => {
  const result = buildSubsystemPortalGeometry(box, []);
  assert.equal(result.metrics.wallRectangleOverlapPairs, 0);
  assert.equal(result.metrics.wallCoverageGaps, 0);
  assert.equal(result.metrics.wallObstacleCount, 8);
});

test('rejects invalid containers and wall thickness', () => {
  assert.throws(() => buildSubsystemPortalGeometry({...box, width: 0}, []), /container/);
  assert.throws(() => buildSubsystemPortalGeometry(box, [], {wallThickness: 50}), /wallThickness/);
});


test('route validator rejects a closed-wall crossing and accepts a portal crossing', () => {
  const closed = buildSubsystemPortalGeometry(box, [], {
    wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05
  });
  const open = buildSubsystemPortalGeometry(box, [
    portal('e1', 'right', {x: 100, y: 40}, 12)
  ], {wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05});
  const crossing = [{x: 94, y: 40}, {x: 104, y: 40}];
  const closedResult = validateRouteAgainstWallGeometry(crossing, closed);
  const openResult = validateRouteAgainstWallGeometry(crossing, open);
  assert.equal(closedResult.valid, false);
  assert.ok(closedResult.wallObstructionPairs > 0);
  assert.equal(openResult.valid, true);
  assert.equal(openResult.wallObstructionPairs, 0);
});

test('builds and validates portal crossings on all four wall sides', () => {
  const cases = [
    {side: 'top', center: {x: 50, y: 0}, route: [{x: 50, y: -4}, {x: 50, y: 4}]},
    {side: 'right', center: {x: 100, y: 40}, route: [{x: 96, y: 40}, {x: 104, y: 40}]},
    {side: 'bottom', center: {x: 50, y: 80}, route: [{x: 50, y: 76}, {x: 50, y: 84}]},
    {side: 'left', center: {x: 0, y: 40}, route: [{x: -4, y: 40}, {x: 4, y: 40}]}
  ];
  for (const [index, fixture] of cases.entries()) {
    const geometry = buildSubsystemPortalGeometry(box, [
      portal('side-' + fixture.side, fixture.side, fixture.center, 12)
    ]);
    const result = validateRouteAgainstWallGeometry(fixture.route, geometry, {
      edgeRef: 'side-' + fixture.side, role: 'source'
    });
    assert.equal(result.valid, true, fixture.side + ' portal should permit its crossing');
    assert.equal(result.wallObstructionPairs, 0, fixture.side + ' crossing must not hit solid wall');
    assert.equal(geometry.metrics.wallRectangleOverlapPairs, 0);
    assert.equal(geometry.metrics.wallCoverageGaps, 0);
  }
});

test('portals near each of the four corners preserve corner wall coverage', () => {
  const fixtures = [
    {side: 'top', center: {x: 6, y: 0}},
    {side: 'top', center: {x: 94, y: 0}},
    {side: 'bottom', center: {x: 6, y: 80}},
    {side: 'bottom', center: {x: 94, y: 80}},
    {side: 'left', center: {x: 0, y: 6}},
    {side: 'left', center: {x: 0, y: 74}},
    {side: 'right', center: {x: 100, y: 6}},
    {side: 'right', center: {x: 100, y: 74}}
  ];
  for (const fixture of fixtures) {
    const geometry = buildSubsystemPortalGeometry(box, [
      portal('corner-' + fixture.side + '-' + fixture.center.x + '-' + fixture.center.y,
        fixture.side, fixture.center, 4)
    ]);
    assert.equal(geometry.metrics.wallRectangleOverlapPairs, 0,
      fixture.side + ' portal must not overlap corner wall pieces');
    assert.equal(geometry.metrics.wallCoverageGaps, 0,
      fixture.side + ' portal must preserve wall coverage');
    assert.equal(
      geometry.metrics.obstacleArea + geometry.metrics.openingArea,
      geometry.metrics.wallArea
    );
  }
});

test('route just outside portal clearance is counted as a solid-wall crossing', () => {
  const geometry = buildSubsystemPortalGeometry(box, [
    portal('edge-clearance', 'right', {x: 100, y: 40}, 12)
  ], {wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05});
  const route = [{x: 96, y: 47}, {x: 104, y: 47}];
  const result = validateRouteAgainstWallGeometry(route, geometry);
  assert.equal(result.valid, false);
  assert.ok(result.wallObstructionPairs > 0);
  assert.equal(result.wallCrossingsOutsidePortals, 1);
});

test('route validator enforces the exact allocated portal identity', () => {
  const portals = [
    portal('edge-a', 'right', {x: 100, y: 30}, 12, 'source', 0),
    portal('edge-b', 'right', {x: 100, y: 70}, 12, 'source', 1)
  ];
  const geometry = buildSubsystemPortalGeometry(
    {x: 0, y: 0, width: 100, height: 100}, portals
  );
  const routeThroughA = [{x: 96, y: 30}, {x: 104, y: 30}];
  const routeThroughB = [{x: 96, y: 70}, {x: 104, y: 70}];

  const accepted = validateRouteAgainstWallGeometry(routeThroughA, geometry, portals[0]);
  assert.equal(accepted.valid, true);
  assert.equal(accepted.portalCrossings.length, 1);
  assert.equal(accepted.portalCrossings[0].edgeRef, 'edge-a');

  const wrongPortal = validateRouteAgainstWallGeometry(routeThroughB, geometry, portals[0]);
  assert.equal(wrongPortal.valid, false);
  assert.equal(wrongPortal.wallCrossingsOutsidePortals, 1);
  assert.equal(wrongPortal.portalIdentityMismatches, 1);
  assert.equal(wrongPortal.portalCrossings[0].edgeRef, 'edge-b');
});

test('rejects portal widths consumed by obstacle buffering', () => {
  assert.throws(() => buildSubsystemPortalGeometry(
    {x: 0, y: 0, width: 100, height: 100},
    [portal('too-narrow', 'right', {x: 100, y: 50}, 2)],
    {wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05}
  ), /leaves no usable opening after obstacle buffer/);
});

test('route validator enforces the buffered usable interval inside an opening', () => {
  const geometry = buildSubsystemPortalGeometry(
    {x: 0, y: 0, width: 100, height: 100},
    [portal('buffered-edge', 'right', {x: 100, y: 50}, 12)],
    {wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05}
  );
  const insideUsableInterval = validateRouteAgainstWallGeometry(
    [{x: 96, y: 50}, {x: 104, y: 50}], geometry,
    {edgeRef: 'buffered-edge', role: 'source'}
  );
  assert.equal(insideUsableInterval.valid, true);
  assert.equal(insideUsableInterval.portalCrossings[0].bufferClearanceSatisfied, true);

  const insideRawButOutsideBufferedInterval = validateRouteAgainstWallGeometry(
    [{x: 96, y: 44.5}, {x: 104, y: 44.5}], geometry,
    {edgeRef: 'buffered-edge', role: 'source'}
  );
  assert.equal(insideRawButOutsideBufferedInterval.valid, false);
  assert.equal(insideRawButOutsideBufferedInterval.portalBufferClearanceFailures, 1);
});

test('route validator requires exactly one crossing of the expected portal', () => {
  const expected = portal('required-edge', 'right', {x: 100, y: 50}, 20);
  const geometry = buildSubsystemPortalGeometry(
    {x: 0, y: 0, width: 100, height: 100}, [expected]
  );
  const noCrossing = validateRouteAgainstWallGeometry(
    [{x: 90, y: 40}, {x: 90, y: 60}], geometry, expected
  );
  assert.equal(noCrossing.valid, false);
  assert.equal(noCrossing.expectedPortalCrossingCount, 0);
  assert.equal(noCrossing.portalCrossingCountMismatch, 1);

  assert.throws(() => validateRouteAgainstWallGeometry(
    [{x: 96, y: 50}, {x: 104, y: 50}], geometry,
    portal('missing-edge', 'right', {x: 100, y: 50}, 20)
  ), /not present in the geometry/);
});

test('route validator rejects partial wall entry and diagonal portal shortcuts', () => {
  const geometry = buildSubsystemPortalGeometry(
    {x: 0, y: 0, width: 100, height: 100},
    [portal('edge-a', 'right', {x: 100, y: 50}, 20)]
  );
  const partial = validateRouteAgainstWallGeometry(
    [{x: 96, y: 50}, {x: 99, y: 50}], geometry, {edgeRef: 'edge-a', role: 'source'}
  );
  assert.equal(partial.valid, false);
  assert.equal(partial.wallCrossingsOutsidePortals, 1);
  assert.equal(partial.portalCrossings[0].complete, false);

  const diagonal = validateRouteAgainstWallGeometry(
    [{x: 96, y: 44}, {x: 104, y: 56}], geometry, {edgeRef: 'edge-a', role: 'source'}
  );
  assert.equal(diagonal.valid, false);
  assert.ok(diagonal.wallCrossingsOutsidePortals > 0);
});

test('portal geometry reports zero unexpected blocks in every declared opening', () => {
  for (const fixture of [
    {side: 'top', center: {x: 50, y: 0}},
    {side: 'right', center: {x: 100, y: 40}},
    {side: 'bottom', center: {x: 50, y: 80}},
    {side: 'left', center: {x: 0, y: 40}}
  ]) {
    const geometry = buildSubsystemPortalGeometry(box, [
      portal('metric-' + fixture.side, fixture.side, fixture.center, 12)
    ]);
    assert.equal(geometry.metrics.wallCoverageUnexpectedBlocks, 0);
  }
});


test('wall coverage validator detects a missing wall obstacle rectangle', () => {
  const geometry = buildSubsystemPortalGeometry(box, [
    portal('coverage-gap', 'right', {x: 100, y: 40}, 4)
  ]);
  const incomplete = geometry.wallObstacles.filter((wall, index) =>
    !(wall.side === 'right' && index === geometry.wallObstacles.findIndex(item => item.side === 'right'))
  );
  const measured = measureWallCoverage(
    geometry.container, geometry.wallThickness, geometry.portals, incomplete
  );
  assert.ok(measured.gapCells > 0);
  assert.ok(measured.gapArea > 0);
  assert.equal(measured.unexpectedBlockCells, 0);
});

test('wall coverage validator detects an obstacle placed inside a declared portal', () => {
  const geometry = buildSubsystemPortalGeometry(box, [
    portal('coverage-block', 'right', {x: 100, y: 40}, 4)
  ]);
  const blockedOpening = [
    ...geometry.wallObstacles,
    {id: 'unexpected-opening-block', side: 'right', x: 98, y: 38, width: 2, height: 4}
  ];
  const measured = measureWallCoverage(
    geometry.container, geometry.wallThickness, geometry.portals, blockedOpening
  );
  assert.equal(measured.gapCells, 0);
  assert.ok(measured.unexpectedBlockCells > 0);
  assert.ok(measured.unexpectedBlockArea > 0);
});
