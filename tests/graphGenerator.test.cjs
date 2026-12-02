'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {buildInventory} = require('../tools/ast-inventory.cjs');
const {buildGraph, buildMarkdown, safeId, MAX_DIAGRAM_CHARS, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_NODES} = require('../tools/graph-generator.cjs');

test('graph generator emits typed direct-call, callback, config, and member-call edges', () => {
  const graph = buildGraph(buildInventory());
  const types = new Set(graph.edges.map(edge => edge.type));
  for (const type of ['CALL', 'CALLBACK', 'CONFIG', 'MEMBER_CALL']) assert.ok(types.has(type));
  assert.ok(graph.nodes.some(node => node.type === 'UNRESOLVED_CALLBACK' && node.label === 'showGitHubBootstrapGuide'));
  assert.ok(graph.edges.some(edge => edge.type === 'CALLBACK' && edge.callbackKind === 'INSTALLABLE_TRIGGER' && edge.resolved));
});

test('member-expression inventory preserves static paths without claiming API resolution', () => {
  const inventory = buildInventory();
  assert.ok(inventory.memberCalls.length > 0);
  assert.ok(inventory.memberCalls.some(call => call.calleePath.startsWith('SpreadsheetApp.')));
  const graph = buildGraph(inventory);
  const memberNodes = graph.nodes.filter(node => node.type === 'MEMBER_EXPRESSION_TARGET');
  assert.ok(memberNodes.length > 0);
  assert.ok(memberNodes.every(node => node.id.startsWith('member:')));
});

test('graph generator keeps test-name evidence explicitly low confidence', () => {
  const graph = buildGraph(buildInventory());
  const testEdges = graph.edges.filter(edge => edge.type === 'TESTS');
  assert.ok(testEdges.every(edge => edge.confidence === 'name-mention-only'));
  assert.ok(testEdges.every(edge => edge.evidence.includes('not proof')));
});

test('graph Markdown is deterministic and documents omitted data-flow edges', () => {
  const graph = buildGraph(buildInventory());
  const first = buildMarkdown(graph);
  assert.equal(first, buildMarkdown(graph));
  assert.match(first, /## Graphs by subsystem/);
  assert.match(first, /Portable summary/);
  assert.match(first, /READS.*WRITES/);
});

test('graph report CLI emits parseable diagnostic JSON', () => {
  const {spawnSync} = require('node:child_process');
  const path = require('node:path');
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '../tools/graph-generator.cjs'), '--report'], {cwd: path.resolve(__dirname, '..'), encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.ok(report.graph.nodes > 0);
  assert.ok(report.graph.edges > 0);
  assert.equal(report.unresolvedIdentifierCalls, 0);
});

test('Mermaid diagrams are renderer-safe, collision-safe, and preserve every edge once', () => {
  assert.notEqual(safeId('a/b'), safeId('a_b'));
  assert.notEqual(safeId('x'.repeat(80) + 'A'), safeId('x'.repeat(80) + 'B'));
  const graph = buildGraph(buildInventory());
  const markdown = buildMarkdown(graph);
  const blocks = markdown.split('\n```mermaid\n').slice(1).map(block => block.split('\n```')[0]);
  assert.ok(blocks.length > 10, 'large subsystem graphs should be split into bounded chunks');
  let edgeCount = 0;
  for (const body of blocks) {
    assert.ok(body.length <= MAX_DIAGRAM_CHARS, 'diagram exceeds text-size limit');
    assert.ok(body.startsWith('flowchart LR'));
    assert.doesNotMatch(body, /(?<!&amp;)\\\\"/, 'labels must not use backslash-escaped quotes');
    const declarations = [...body.matchAll(/^  (n_[a-f0-9_]+)\[/gm)].map(match => match[1]);
    assert.equal(new Set(declarations).size, declarations.length, 'duplicate node declaration');
    const edges = body.split('\n').filter(line => line.includes(' -->|'));
    assert.ok(edges.length > 0);
    assert.ok(edges.length <= MAX_DIAGRAM_EDGES);
    assert.ok(declarations.length <= MAX_DIAGRAM_NODES);
    edgeCount += edges.length;
  }
  assert.equal(edgeCount, graph.edges.length, 'every distinct relationship must be rendered exactly once');
  assert.equal(graph.edges.reduce((sum, edge) => sum + (edge.occurrences || 1), 0), graph.counts.edgeOccurrences);
  assert.ok(graph.diagnostics.coalescedEdgeGroups > 0);
  assert.equal(graph.diagnostics.duplicateEdges, 0);
  assert.match(markdown, /MEMBER_CALL/);
  assert.match(markdown, /SpreadsheetApp/);
});


test('Mermaid labels encode parser-sensitive characters without JSON backslash escapes', () => {
  const graph = buildGraph(buildInventory());
  const markdown = buildMarkdown(graph);
  assert.match(markdown, /&quot;/);
  assert.match(markdown, /&#92;/);
  assert.doesNotMatch(markdown, /\\\\"/);
});


test('identical source-line relationships are coalesced without losing occurrence counts', () => {
  const graph = buildGraph(buildInventory());
  const repeated = graph.edges.filter(edge => edge.occurrences > 1);
  assert.ok(repeated.length > 0);
  assert.ok(repeated.every(edge => Number.isInteger(edge.occurrences) && edge.occurrences > 1));
  const markdown = buildMarkdown(graph);
  assert.match(markdown, /×[2-9]/);
  assert.match(markdown, /source occurrences:/);
});


test('graph keeps same-line call sites separate by column and AST offsets', () => {
  const graph = buildGraph(buildInventory());
  const sameLine = graph.edges.filter(edge => edge.type === 'CALL' && edge.file === 'filtering/energyMask.gs' && edge.line === 204 && edge.to === 'fn:isEmptyCellValue_');
  assert.equal(sameLine.length, 2);
  assert.equal(new Set(sameLine.map(edge => edge.start)).size, 2);
  assert.ok(sameLine.every(edge => Number.isInteger(edge.column) && edge.occurrences === undefined));
});
