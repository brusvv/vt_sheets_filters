'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {analyze} = require('./helpers/segmentGeometry.cjs');

const edge = (id, points, group = id) => ({id, group, points});
const card = {id: 'c', x: 0, y: 0, w: 100, h: 40};

test('horizontal and vertical segments crossing are reported in either order', () => {
  const h = edge('h', [[0, 10], [20, 10]]), v = edge('v', [[10, 0], [10, 20]]);
  for (const pair of [[h, v], [v, h]]) assert.equal(analyze(pair).crossingPoints, 1);
});
test('parallel segments are clean', () => {
  const r = analyze([edge('a', [[0, 0], [20, 0]]), edge('b', [[0, 5], [20, 5]])]);
  assert.equal(r.crossingPoints + r.overlapsBetweenGroups + r.touches + r.duplicateSegments, 0);
});
test('coincident and partly overlapping segments are reported', () => {
  const same = analyze([edge('a', [[0, 0], [20, 0]]), edge('b', [[20, 0], [0, 0]])]);
  assert.equal(same.overlapsBetweenGroups, 1);
  assert.equal(same.duplicateSegments, 1);
  assert.equal(analyze([edge('a', [[0, 0], [20, 0]]), edge('b', [[10, 0], [30, 0]])]).overlapsBetweenGroups, 1);
});
test('a shared anchor inside one bundle is allowed, between bundles it is a touch', () => {
  const a = [[0, 0], [10, 0], [10, 20]], b = [[0, 0], [10, 0], [10, 40]];
  const bundle = analyze([edge('a', a, 'g'), edge('b', b, 'g')]);
  assert.equal(bundle.touches + bundle.crossingPoints + bundle.overlapsBetweenGroups, 0);
  assert.ok(bundle.bundledOverlaps > 0);
  assert.ok(analyze([edge('a', a), edge('b', b)]).overlapsBetweenGroups > 0);
});
test('card border attachment is allowed, interior and border runs are not', () => {
  assert.equal(analyze([edge('a', [[100, 20], [150, 20]])], [card]).cardIntrusions, 0);
  assert.equal(analyze([edge('a', [[99, 20], [150, 20]])], [card]).cardIntrusions, 1);
  assert.equal(analyze([edge('a', [[-10, 39.5], [110, 39.5]])], [card]).cardIntrusions, 1);
  assert.equal(analyze([edge('a', [[-10, 40], [110, 40]])], [card]).borderRuns, 1);
  assert.equal(analyze([edge('a', [[-10, 40.5], [110, 40.5]])], [card]).cardIntrusions, 0);
});
test('one edge with several segments can cross itself', () => {
  assert.equal(analyze([edge('a', [[0, 10], [20, 10], [20, 30], [10, 30], [10, 0]])]).crossingPoints, 1);
});
test('several edges between the same two cards are checked against each other', () => {
  const r = analyze([edge('a', [[0, 10], [30, 10], [30, 50], [60, 50]]), edge('b', [[0, 20], [40, 20], [40, 40], [60, 40]])]);
  assert.equal(r.crossingPoints, 1);
  assert.equal(r.crossingPairs, 1);
  assert.equal(r.overlapsBetweenGroups, 0);
});
