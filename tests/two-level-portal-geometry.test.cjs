'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {buildSubsystemPortalGeometry, validateRouteAgainstWallGeometry} = require('../tools/two-level-portal-geometry.cjs');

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
    portal('e1', 'left', {x: 0, y: 30}, 2),
    portal('e2', 'left', {x: 0, y: 36}, 2, 'target', 1)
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
    portal('e1', 'top', {x: 4, y: 0}, 2)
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
