'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {buildInventory} = require('../tools/ast-inventory.cjs');
const {buildGraph, buildMarkdown} = require('../tools/graph-generator.cjs');

test('graph generator emits typed direct-call, callback, and config edges', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const types = new Set(graph.edges.map(edge => edge.type));
  assert.ok(types.has('CALL'));
  assert.ok(types.has('CALLBACK'));
  assert.ok(types.has('CONFIG'));
  assert.ok(graph.nodes.some(node => node.type === 'UNRESOLVED_CALLBACK' && node.label === 'showGitHubBootstrapGuide'));
  assert.ok(graph.edges.some(edge => edge.type === 'CALLBACK' && edge.callbackKind === 'INSTALLABLE_TRIGGER' && edge.resolved));
});

test('graph generator keeps test-name evidence explicitly low confidence', () => {
  const graph = buildGraph(buildInventory());
  const testEdges = graph.edges.filter(edge => edge.type === 'TESTS');
  assert.ok(testEdges.length > 0);
  assert.ok(testEdges.every(edge => edge.confidence === 'name-mention-only'));
  assert.ok(testEdges.every(edge => edge.evidence.includes('not proof')));
});

test('graph Markdown is deterministic and documents omitted data-flow edges', () => {
  const graph = buildGraph(buildInventory());
  const first = buildMarkdown(graph);
  const second = buildMarkdown(graph);
  assert.equal(first, second);
  assert.match(first, /## Graphs by subsystem/);
  assert.match(first, /READS.*WRITES/);
});
