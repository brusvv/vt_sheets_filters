'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildReservationObstacles,
  segmentHasProperCrossing,
  routesHaveProperCrossing,
  measureRoute
} = require('../tools/two-level-route-reservation-geometry.cjs');

test('reservation obstacles cover only interior orthogonal route segments', () => {
  const obstacles = buildReservationObstacles({
    points: [
      {x: 0, y: 0},
      {x: 10, y: 0},
      {x: 10, y: 20},
      {x: 30, y: 20},
      {x: 30, y: 40}
    ]
  }, 'reserved', 0.2);

  assert.equal(obstacles.length, 2);
  assert.deepEqual(obstacles.map(({id, x, y, width, height}) => ({id, x, y, width, height})), [
    {id: 'reserved:1', x: 9.9, y: 0, width: 0.2, height: 20},
    {id: 'reserved:2', x: 10, y: 19.9, width: 20, height: 0.2}
  ]);
});

test('reservation can target only the measured crossing segment', () => {
  const obstacles = buildReservationObstacles({
    points: [
      {x: 0, y: 0},
      {x: 10, y: 0},
      {x: 10, y: 20},
      {x: 30, y: 20},
      {x: 30, y: 40}
    ]
  }, 'crossing', 0.1, [2]);
  assert.deepEqual(obstacles, [{
    id: 'crossing:2', x: 10, y: 19.95, width: 20, height: 0.1
  }]);
});

test('reservation obstacle builder rejects diagonal and zero-length interior segments', () => {
  assert.throws(() => buildReservationObstacles({
    points: [{x: 0, y: 0}, {x: 1, y: 0}, {x: 2, y: 2}, {x: 3, y: 2}]
  }, 'bad'), /orthogonal/);
  assert.throws(() => buildReservationObstacles({
    points: [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 0}, {x: 2, y: 0}]
  }, 'bad'), /zero-length/);
  assert.throws(() => buildReservationObstacles({
    points: [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1}]
  }, 'bad', 0), /positive and finite/);
});

test('proper crossing detector distinguishes interior crossings from endpoint touches', () => {
  assert.equal(segmentHasProperCrossing(
    {x: 0, y: 5}, {x: 10, y: 5}, {x: 5, y: 0}, {x: 5, y: 10}
  ), true);
  assert.equal(segmentHasProperCrossing(
    {x: 0, y: 5}, {x: 5, y: 5}, {x: 5, y: 5}, {x: 5, y: 10}
  ), false);
  assert.equal(routesHaveProperCrossing(
    {points: [{x: 0, y: 5}, {x: 10, y: 5}]},
    {points: [{x: 5, y: 0}, {x: 5, y: 10}]}
  ), true);
});

test('route measurement reports length, segment count, bends, and orthogonality', () => {
  assert.deepEqual(measureRoute({points: [
    {x: 0, y: 0}, {x: 3, y: 0}, {x: 3, y: 4}, {x: 8, y: 4}
  ]}), {
    length: 12,
    segments: 3,
    bends: 2,
    nonOrthogonalSegments: 0
  });
});


test('full-route reservation includes endpoint segments but preserves a trimmed proxy escape', () => {
  const obstacles = buildReservationObstacles({
    points: [
      {x: 0, y: 0},
      {x: 10, y: 0},
      {x: 10, y: 20},
      {x: 30, y: 20},
      {x: 30, y: 40}
    ]
  }, 'full', 0.2, [0, 1, 2, 3], 2);

  assert.deepEqual(obstacles.map(({id, x, y, width, height}) => ({id, x, y, width, height})), [
    {id: 'full:0', x: 2, y: -0.1, width: 8, height: 0.2},
    {id: 'full:1', x: 9.9, y: 0, width: 0.2, height: 20},
    {id: 'full:2', x: 10, y: 19.9, width: 20, height: 0.2},
    {id: 'full:3', x: 29.9, y: 20, width: 0.2, height: 18}
  ]);
});

test('endpoint-trimmed reservation rejects a clearance that consumes an endpoint segment', () => {
  assert.throws(() => buildReservationObstacles({
    points: [{x: 0, y: 0}, {x: 5, y: 0}, {x: 5, y: 10}]
  }, 'too-large', 0.1, [0, 1], 5), /consumes/);
});


test('corridor barrier extends a selected horizontal segment along its own axis', () => {
  const obstacles = buildReservationObstacles({
    points: [
      {x: 0, y: 0},
      {x: 10, y: 0},
      {x: 10, y: 20},
      {x: 30, y: 20},
      {x: 30, y: 40}
    ]
  }, 'barrier', 0.2, [2], 0, 5);
  assert.deepEqual(obstacles, [{
    id: 'barrier:2', x: 5, y: 19.9, width: 30, height: 0.2
  }]);
});

test('corridor barrier extends a selected vertical segment along its own axis', () => {
  const obstacles = buildReservationObstacles({
    points: [
      {x: 0, y: 0},
      {x: 10, y: 0},
      {x: 10, y: 20},
      {x: 30, y: 20}
    ]
  }, 'barrier', 0.2, [1], 0, 5);
  assert.deepEqual(obstacles, [{
    id: 'barrier:1', x: 9.9, y: -5, width: 0.2, height: 30
  }]);
});

test('corridor barrier rejects negative or non-finite extensions', () => {
  const route = {points: [{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}]};
  assert.throws(() => buildReservationObstacles(route, 'bad', 0.1, [0], 0, -1), /extension/);
  assert.throws(() => buildReservationObstacles(route, 'bad', 0.1, [0], 0, Infinity), /extension/);
});
