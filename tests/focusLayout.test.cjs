'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {build, labels} = require('./helpers/loadFocusLayout.cjs')();
const graph = require('../analysis/graph.json');

const ALL = new Set(Object.keys(graph.counts.byType));
const layouts = graph.nodes.map(n => build(graph, n.id, ALL, 'both'));
const segments = l => l.points.slice(1).map((b, i) => [l.points[i], b]);
// Strict interior test: touching a card border is how an edge attaches.
const enters = ([a, b], c) => Math.max(a[0], b[0]) > c.x && Math.min(a[0], b[0]) < c.x + c.w &&
  Math.max(a[1], b[1]) > c.y && Math.min(a[1], b[1]) < c.y + c.h;

test('every node: focus layout keeps exactly the incident edges of graph.json', () => {
  for (const [i, layout] of layouts.entries()) {
    const id = graph.nodes[i].id;
    const expected = graph.edges.filter(e => e.from === id || e.to === id);
    const actual = layout.links.flatMap(l => l.sites);
    assert.equal(actual.length, expected.length, id);
    assert.equal(new Set(actual).size, expected.length, id);
    assert.equal(layout.hidden, 0, id);
  }
});

test('every node: cards never overlap and edges never enter a card', () => {
  for (const layout of layouts) {
    layout.cards.forEach((a, i) => layout.cards.slice(i + 1).forEach(b => assert.ok(
      a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, a.id + ' / ' + b.id)));
    for (const link of layout.links) for (const seg of segments(link)) {
      assert.ok(seg[0][0] === seg[1][0] || seg[0][1] === seg[1][1], 'orthogonal');
      for (const card of layout.cards) assert.ok(!enters(seg, card), layout.center.id + ' -> ' + card.id);
    }
  }
});

test('every node: differently typed or directed edges never run along the same line', () => {
  for (const layout of layouts) {
    const all = layout.links.flatMap(l => segments(l).map(s => ({s, group: l.self ? l.key : l.side + l.dir + l.type})));
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (a.group === b.group) continue;
      for (const axis of [0, 1]) {
        const other = 1 - axis;
        if (a.s[0][axis] !== a.s[1][axis] || b.s[0][axis] !== b.s[1][axis] || a.s[0][axis] !== b.s[0][axis]) continue;
        const overlap = Math.min(Math.max(a.s[0][other], a.s[1][other]), Math.max(b.s[0][other], b.s[1][other])) -
          Math.max(Math.min(a.s[0][other], a.s[1][other]), Math.min(b.s[0][other], b.s[1][other]));
        assert.ok(overlap <= 0, layout.center.id + ' collinear overlap');
      }
    }
  }
});

test('type filters report how many edges they hide and layout is deterministic', () => {
  const id = 'fn:applyFilters';
  const total = graph.edges.filter(e => e.from === id || e.to === id).length;
  const only = build(graph, id, new Set(['CALL']), 'both');
  assert.equal(only.hidden + only.links.flatMap(l => l.sites).length, total);
  assert.deepEqual(build(graph, id, ALL, 'both'), build(graph, id, ALL, 'both'));
});

test('card text tells all nodes apart', () => {
  const text = labels(graph);
  const seen = new Set([...text.values()].map(t => t.title + '\n' + t.sub));
  assert.equal(seen.size, graph.nodes.length);
});

test('every node: independent checker finds no overlap or card intrusion, and few crossings', () => {
  const {analyze, focusEdges} = require('./helpers/segmentGeometry.cjs');
  const sum = {};
  for (const layout of layouts) for (const [k, v] of Object.entries(analyze(focusEdges(layout), layout.cards))) sum[k] = (sum[k] || 0) + v;
  for (const key of ['nonOrthogonal', 'touches', 'overlapsBetweenGroups', 'cardIntrusions', 'borderRuns', 'cardOverlaps']) assert.equal(sum[key], 0, key);
  // Nodes linked to one neighbour by several lanes can still cross.
  assert.ok(sum.crossingPoints <= 4, 'crossing points: ' + sum.crossingPoints);
});
