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
  assert.ok(types.has('MEMBER_CALL'));
  assert.ok(graph.edges.some(edge =>
    edge.type === 'MEMBER_CALL' &&
    edge.confidence === 'static-member-path' &&
    edge.resolution === 'unresolved-target-kind'
  ));
  assert.ok(graph.nodes.some(node => node.type === 'UNRESOLVED_CALLBACK' && node.label === 'showGitHubBootstrapGuide'));
  assert.ok(graph.edges.some(edge => edge.type === 'CALLBACK' && edge.callbackKind === 'INSTALLABLE_TRIGGER' && edge.resolved));
});

test('member-expression inventory preserves static paths without claiming API resolution', () => {
  const inventory = buildInventory();
  assert.ok(inventory.memberCalls.length > 0);
  assert.ok(inventory.memberCalls.every(call =>
    typeof call.calleePath === 'string' &&
    call.calleePath.includes('.') &&
    typeof call.file === 'string' &&
    Number.isInteger(call.line)
  ));
  assert.ok(inventory.memberCalls.some(call => call.calleePath.startsWith('SpreadsheetApp.')));
  const graph = buildGraph(inventory);
  const memberNodes = graph.nodes.filter(node => node.type === 'MEMBER_EXPRESSION_TARGET');
  assert.ok(memberNodes.length > 0);
  assert.ok(memberNodes.every(node => node.id.startsWith('member:')));
});

test('graph generator keeps test-name evidence explicitly low confidence', () => {
  const graph = buildGraph(buildInventory());
  const testEdges = graph.edges.filter(edge => edge.type === 'TESTS');
  assert.ok(Array.isArray(testEdges));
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

test('graph report CLI emits parseable diagnostic JSON', () => {
  const {spawnSync} = require('node:child_process');
  const path = require('node:path');
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '../tools/graph-generator.cjs'), '--report'], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.ok(report.graph.nodes > 0);
  assert.ok(report.graph.edges > 0);
  assert.equal(report.unresolvedIdentifierCalls, 0);
});

test('Mermaid graph declares nodes once and uses collision-safe IDs', () => {
  const {safeId} = require('../tools/graph-generator.cjs');
  assert.notEqual(safeId('a/b'), safeId('a_b'));
  assert.notEqual(safeId('x'.repeat(80) + 'A'), safeId('x'.repeat(80) + 'B'));

  const graph = buildGraph(buildInventory());
  const markdown = buildMarkdown(graph);
  for (const section of markdown.split(/^### /m).slice(1)) {
    const body = section.split('```mermaid')[1]?.split('```')[0] || '';
    const declarations = [...body.matchAll(/^  (n_[a-f0-9_]+)\[/gm)].map(match => match[1]);
    assert.equal(new Set(declarations).size, declarations.length, 'duplicate Mermaid node declaration');
    if (section.includes('member-expression')) {
      assert.match(body, /\["[^"]+"\]/);
    } else {
      assert.ok(body.split('\n').some(line => line.includes(' -->|')), 'graph edges should be emitted');
    }
  }
  assert.match(markdown, /MEMBER_CALL/);
});
