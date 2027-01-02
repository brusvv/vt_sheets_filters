'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {buildInventory} = require('../tools/ast-inventory.cjs');
const {DATA_RESOURCES, DATA_CONTRACTS} = require('../tools/data-contracts.cjs');
const {buildGraph, buildMarkdown, buildGraphDocuments, mermaidLabel, safeId, MAX_DIAGRAM_CHARS, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_NODES, DIAGRAMS_PER_PAGE} = require('../tools/graph-generator.cjs');

test('graph generator emits typed direct-call, callback, config, and member-call edges', () => {
  const graph = buildGraph(buildInventory());
  const types = new Set(graph.edges.map(edge => edge.type));
  for (const type of ['CALL', 'CALLBACK', 'CONFIG', 'MEMBER_CALL', 'MODULE_IMPORTS', 'READS', 'WRITES']) assert.ok(types.has(type));
  assert.ok(graph.nodes.some(node => node.type === 'UNRESOLVED_CALLBACK' && node.label === 'showGitHubBootstrapGuide'));
  assert.ok(graph.edges.some(edge => edge.type === 'CALLBACK' && edge.callbackKind === 'INSTALLABLE_TRIGGER' && edge.resolved));
});

test('MODULE_IMPORTS edges cover resolved local imports without becoming CALL edges', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const expected = inventory.moduleInventory.imports.filter(item => item.resolution === 'resolved-local' && item.to);
  const actual = graph.edges.filter(edge => edge.type === 'MODULE_IMPORTS');
  assert.equal(actual.length, expected.length);
  const expectedKey = item => [item.from, item.to, item.specifier, item.line, item.column, item.start, item.end, item.kind].join('|');
  const actualKey = edge => [edge.from.slice('module:'.length), edge.to.slice('module:'.length), edge.specifier, edge.line, edge.column, edge.start, edge.end, edge.importKind].join('|');
  assert.deepEqual(actual.map(actualKey).sort(), expected.map(expectedKey).sort());
  assert.ok(actual.every(edge => edge.from.startsWith('module:') && edge.to.startsWith('module:')));
  assert.ok(actual.every(edge => edge.confidence === 'static-local-module-resolution' && edge.resolution === 'resolved-local'));
  assert.ok(!actual.some(edge => edge.type === 'CALL'));
  assert.ok(inventory.moduleInventory.modules.every(module =>
    graph.nodes.some(node => node.type === 'MODULE_FILE' && node.file === module.file)
  ));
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

test('member-call graph nodes retain receiver expressions without resolving target identity', () => {
  const inventory = buildInventory();
  assert.ok(inventory.memberCalls.every(call => typeof call.receiverExpression === 'string'));
  const graph = buildGraph(inventory);
  const memberNodes = graph.nodes.filter(node => node.type === 'MEMBER_EXPRESSION_TARGET');
  assert.ok(memberNodes.some(node => node.receiverExpression));
  const memberEdges = graph.edges.filter(edge => edge.type === 'MEMBER_CALL');
  assert.ok(memberEdges.every(edge => edge.confidence === 'static-member-name'));
  assert.ok(memberEdges.every(edge => edge.resolution === 'unresolved-target-kind'));
});

test('READS and WRITES edges come only from explicit source-inspected data contracts', () => {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const resources = graph.nodes.filter(node => node.type === 'DATA_RESOURCE');
  assert.equal(resources.length, DATA_RESOURCES.length);

  for (const contract of DATA_CONTRACTS) {
    const edge = graph.edges.find(item =>
      item.type === contract.type &&
      item.from === 'fn:' + contract.function &&
      item.to === contract.resource &&
      item.file === contract.file &&
      item.line === contract.line
    );
    assert.ok(edge, 'missing explicit data contract: ' + contract.function + ' ' + contract.type);
    assert.equal(edge.confidence, 'explicit-data-contract');
    assert.equal(edge.evidence, contract.evidence);
  }

  assert.ok(graph.edges.some(edge =>
    edge.type === 'READS' &&
    edge.from === 'fn:saveManualHiddenRows' &&
    edge.to === 'resource:sheet:_FilterState:filter-visibility'
  ));
  assert.ok(graph.edges.some(edge =>
    edge.type === 'WRITES' &&
    edge.from === 'fn:showRowsInGroups' &&
    edge.to === 'resource:spreadsheet:physical-row-visibility'
  ));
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
  assert.match(first, /## Subsystem diagrams/);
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
  const documents = buildGraphDocuments(graph);
  const markdown = [...documents.values()].join('\n');
  const blocks = markdown.split('\n\`\`\`mermaid\n').slice(1).map(block => block.split('\n\`\`\`')[0]);
  assert.ok(blocks.length > 10, 'large subsystem graphs should be split into bounded chunks');
  let edgeCount = 0;
  for (const body of blocks) {
    assert.ok(body.length <= MAX_DIAGRAM_CHARS, 'diagram exceeds text-size limit');
    assert.ok(body.startsWith('flowchart LR'));
    assert.doesNotMatch(body, /&(?:quot|amp|lt|gt);|&#\d+;/, 'labels must not contain HTML entities');
    const declarations = [...body.matchAll(/^  (n_[A-Za-z0-9_]+)\[/gm)].map(match => match[1]);
    assert.ok(declarations.length > 0, 'diagram must declare at least one node');
    assert.equal(new Set(declarations).size, declarations.length, 'duplicate node declaration');

    for (const line of body.split('\n').slice(1)) {
      if (line.includes(' -->|')) {
        assert.match(line,
          /^  n_[A-Za-z0-9_]+ -->\|[A-Z_]+(?::[A-Z_]+)?(?: ×\d+)?\| n_[A-Za-z0-9_]+$/,
          'diagram contains an invalid edge');
      } else {
        assert.match(line, /^  n_[A-Za-z0-9_]+\[.*\]$/, 'invalid node declaration');
        const labelStart = line.indexOf('[') + 1;
        assert.equal(typeof JSON.parse(line.slice(labelStart, -1)), 'string',
          'node label must be a valid JSON string');
      }
    }
    const edges = body.split('\n').filter(line => line.includes(' -->|'));
    assert.ok(edges.length > 0);
    assert.ok(edges.length <= MAX_DIAGRAM_EDGES);
    assert.ok(declarations.length <= MAX_DIAGRAM_NODES);
    edgeCount += edges.length;
  }
  assert.equal(edgeCount, graph.edges.length, 'every distinct relationship must be rendered exactly once');
  assert.equal(graph.edges.reduce((sum, edge) => sum + (edge.occurrences || 1), 0), graph.counts.edgeOccurrences);
  assert.equal(graph.diagnostics.duplicateEdges, 0);
  assert.equal(graph.diagnostics.coalescedEdgeOccurrences, graph.counts.edgeOccurrences - graph.counts.edges);
  assert.match(markdown, /MEMBER_CALL/);
  assert.match(markdown, /SpreadsheetApp/);
});

test('Mermaid labels preserve punctuation, replace quotes, and render synthetic angle-bracket placeholders', () => {
  assert.equal(mermaidLabel({label: '<anonymous:bootstrap/file.gs:10>'}), '‹anonymous:bootstrap/file.gs:10›');
  assert.equal(mermaidLabel({label: '<platform-event>'}), '‹platform-event›');
  assert.equal(mermaidLabel({label: '<top-level>'}), '‹top-level›');
  const source = 'files.map({ name: "blob", path: "a\\\\b" }) & value < limit > floor [x] | y';
  const label = mermaidLabel({label: source});
  assert.equal(label, 'files.map({ name: ＂blob＂, path: ＂a\\\\b＂ }) & value < limit > floor [x] | y');
  assert.match(label, /[(){}\[\]]/);
  assert.match(label, /&/);
  assert.match(label, /</);
  assert.match(label, />/);
  assert.match(label, /[＂|]/);

  const graph = buildGraph(buildInventory());
  const markdown = [...buildGraphDocuments(graph).values()].join('\n');
  assert.doesNotMatch(markdown, /&quot;|&amp;|&lt;|&gt;|&#92;/);
});

test('graph documentation uses lightweight subsystem indexes and bounded diagram pages', () => {
  const graph = buildGraph(buildInventory()), documents = buildGraphDocuments(graph);
  const subsystemCount = new Set(graph.edges.map(edge => { const node = graph.nodes.find(item => item.id === edge.from); return node ? node.subsystem : 'unknown'; })).size;
  assert.ok(documents.size > subsystemCount + 2);
  const path = require('node:path'), root = path.resolve(__dirname, '..');
  assert.ok(documents.has(path.join(root, 'docs', 'GENERATED_DEPENDENCY_GRAPH.md')));
  assert.ok(documents.has(path.join(root, 'docs', 'graphs', 'README.md')));
  const allDocs = [...documents.values()].join('\n');
  assert.match(allDocs, /# Dependency Graphs/);
  assert.match(allDocs, /# Dependency Graph — bootstrap/);
  assert.match(allDocs, /\[← Graph index\]/);
  for (const [file, content] of documents) {
    if (!/-part-\d+\.md$/.test(file)) continue;
    const blocks = (content.match(/^\s*```mermaid\s*$/gm) || []).length;
    assert.ok(blocks > 0 && blocks <= DIAGRAMS_PER_PAGE, file + ' has ' + blocks + ' Mermaid blocks');
  }
  for (const [file, content] of documents) {
    if (!/\/graphs\/[^/]+\.md$/.test(file) || /-part-\d+\.md$/.test(file) || file.endsWith('/README.md')) continue;
    assert.doesNotMatch(content, /^\s*```mermaid\s*$/m, 'subsystem landing pages must not embed diagrams');
    assert.match(content, /-part-01\.md/);
  }
});



test('graph keeps same-line call sites separate by column and AST offsets', () => {
  const graph = buildGraph(buildInventory());
  const sameLine = graph.edges.filter(edge => edge.type === 'CALL' && edge.file === 'filtering/energyMask.gs' && edge.line === 204 && edge.to === 'fn:isEmptyCellValue_');
  assert.equal(sameLine.length, 2);
  assert.equal(new Set(sameLine.map(edge => edge.start)).size, 2);
  assert.ok(sameLine.every(edge => Number.isInteger(edge.column) && edge.occurrences === undefined));
});


test('callback entrypoint nodes are scoped to their registration source file', () => {
  const inventory = buildInventory();
  inventory.callbacks = inventory.callbacks.concat({
    kind: 'MENU', target: 'onOpen', from: 'onOpen',
    file: 'another/menu.gs', line: 1, column: 0, start: 0, end: 10
  });
  const graph = buildGraph(inventory);
  assert.equal(graph.diagnostics.duplicateNodeIds, 0);
  const owners = graph.nodes.filter(node =>
    node.type === 'EXTERNAL_ENTRYPOINT' && node.label === 'onOpen'
  );
  assert.equal(owners.length, 2);
  assert.ok(owners.some(node => node.file === 'core/triggers.gs'));
  assert.ok(owners.some(node => node.file === 'another/menu.gs'));
});


test('nested statically named member calls sharing a start offset retain distinct end offsets', () => {
  const graph = buildGraph(buildInventory());
  const nested = graph.edges.filter(edge =>
    edge.type === 'MEMBER_CALL' &&
    edge.file === 'core/githubUpdater.gs' &&
    edge.line === 68 && edge.column === 2 && edge.start === 2070
  );
  assert.ok(nested.length > 1);
  assert.equal(new Set(nested.map(edge => edge.end)).size, nested.length);
  assert.equal(graph.diagnostics.duplicateNodeIds, 0);
});


test('graph edges have valid endpoints, source locations, and complete call-site coverage', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const nodeIds = new Set(graph.nodes.map(node => node.id));

  assert.equal(nodeIds.size, graph.nodes.length, 'node IDs must be unique');

  const sourceFiles = [...new Set([...inventory.files, ...inventory.moduleInventory.modules.map(item => item.file)])];
  const sourceByFile = new Map(sourceFiles.map(file => [
    file,
    fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')
  ]));

  const edgeKeys = new Set();
  for (const edge of graph.edges) {
    assert.ok(nodeIds.has(edge.from), 'missing source node: ' + edge.from);
    assert.ok(nodeIds.has(edge.to), 'missing target node: ' + edge.to);

    const key = [edge.type, edge.from, edge.to, edge.file || '', edge.start ?? '', edge.end ?? '', edge.line ?? '', edge.column ?? ''].join('|');
    assert.ok(!edgeKeys.has(key), 'duplicate edge: ' + key);
    edgeKeys.add(key);

    if (edge.type === 'TESTS') {
      assert.equal(edge.confidence, 'name-mention-only');
      assert.match(edge.evidence, /not proof/i);
      continue;
    }

    assert.ok(sourceByFile.has(edge.file), 'unknown source file: ' + edge.file);
    const source = sourceByFile.get(edge.file);
    assert.ok(Number.isInteger(edge.line) && edge.line >= 1, 'invalid source line: ' + edge.file);
    assert.ok(edge.line <= source.split('\n').length, 'source line outside file: ' + edge.file);

    if (edge.start !== undefined || edge.end !== undefined) {
      assert.ok(Number.isInteger(edge.start) && Number.isInteger(edge.end), 'incomplete source offsets: ' + key);
      assert.ok(edge.start >= 0 && edge.end > edge.start && edge.end <= source.length, 'invalid source offsets: ' + key);
      const prefix = source.slice(0, edge.start);
      const actualLine = prefix.split('\n').length;
      const actualColumn = edge.start - (prefix.lastIndexOf('\n') + 1);
      assert.equal(edge.line, actualLine, 'line mismatch: ' + key);
      assert.equal(edge.column, actualColumn, 'column mismatch: ' + key);
    } else {
      assert.ok(edge.type === 'READS' || edge.type === 'WRITES', 'only curated data contracts may omit AST offsets: ' + key);
      assert.equal(edge.confidence, 'explicit-data-contract');
      assert.ok(typeof edge.evidence === 'string' && edge.evidence.length > 0, 'data contract requires evidence: ' + key);
    }

    if (edge.type === 'CALL') {
      assert.ok(['static-identifier', 'static-local-binding'].includes(edge.confidence), 'CALL must be statically proven: ' + key);
    } else if (edge.type === 'MEMBER_CALL') {
      assert.equal(edge.confidence, 'static-member-name');
      assert.equal(edge.resolution, 'unresolved-target-kind');
    } else if (edge.type === 'CONFIG') {
      assert.equal(edge.confidence, 'static-member-path');
    } else if (edge.type === 'CALLBACK') {
      assert.ok(['static-registration', 'dynamic-target'].includes(edge.confidence));
    } else if (edge.type === 'DYNAMIC') {
      assert.equal(edge.confidence, 'unresolved-callee');
    } else if (edge.type === 'MODULE_IMPORTS') {
      assert.equal(edge.confidence, 'static-local-module-resolution');
      assert.equal(edge.resolution, 'resolved-local');
      assert.ok(edge.specifier && edge.importKind);
      assert.match(edge.from, /^module:/);
      assert.match(edge.to, /^module:/);
    } else if (edge.type === 'READS' || edge.type === 'WRITES') {
      assert.equal(edge.confidence, 'explicit-data-contract');
    } else {
      assert.fail('unknown graph edge type: ' + edge.type);
    }
  }

  const expectedCallSites = [
    ...inventory.calls.map(call => ({type: 'CALL', call})),
    ...inventory.localCalls.map(call => ({type: 'CALL', call})),
    ...inventory.memberCalls.map(call => ({type: 'MEMBER_CALL', call})),
    ...inventory.dynamicCalls.map(call => ({type: 'DYNAMIC', call}))
  ].map(({type, call}) => type + '|' + call.file + '|' + call.start + '|' + call.end).sort();

  const actualCallSites = graph.edges
    .filter(edge => ['CALL', 'MEMBER_CALL', 'DYNAMIC'].includes(edge.type))
    .map(edge => edge.type + '|' + edge.file + '|' + edge.start + '|' + edge.end)
    .sort();

  assert.deepEqual(actualCallSites, expectedCallSites, 'every classified AST call site must have exactly one matching graph edge');
  assert.equal(new Set(actualCallSites).size, actualCallSites.length, 'call-site graph edges must be unique');
  assert.equal(graph.diagnostics.duplicateNodeIds, 0);
  assert.equal(graph.diagnostics.duplicateEdges, 0);
});

test('graph records a deterministic source-content fingerprint and explicit source scope', () => {
  const first = buildInventory();
  const second = buildInventory();
  assert.match(first.sourceFingerprint, /^[a-f0-9]{32}$/);
  assert.equal(first.sourceFingerprint, second.sourceFingerprint);
  assert.match(first.moduleInventory.sourceFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(first.moduleInventory.sourceFingerprint, second.moduleInventory.sourceFingerprint);
  assert.deepEqual(first.sourceExtensions, ['.gs']);
  const graph = buildGraph(first);
  assert.equal(graph.sourceInventory.sourceFingerprint, first.sourceFingerprint);
  assert.equal(graph.sourceInventory.sourceRevision, require('../analysis/graph-regression-baseline.json').sourceRevision);
  assert.deepEqual(graph.sourceInventory.sourceExtensions, ['.gs']);
});

test('project inventory exposes JS, configuration, test, and documentation files without claiming AST links', () => {
  const inventory = buildInventory();
  const project = inventory.projectFileInventory;
  assert.ok(project.javascriptFiles.includes('tools/graph-query.cjs'));
  assert.ok(project.testFiles.includes('tests/graphQuery.test.cjs'));
  assert.ok(project.configurationFiles.includes('package.json'));
  assert.ok(project.documentationFiles.includes('docs/AI_ARCHITECTURE_INTELLIGENCE_BASELINE.md'));
  assert.match(project.mode, /inventory-only/);
  const graph = buildGraph(inventory);
  assert.deepEqual(graph.sourceInventory.projectFileInventory, project);
  assert.deepEqual(graph.sourceInventory.moduleInventory, inventory.moduleInventory);
  assert.match(graph.sourceInventory.moduleInventory.scope, /no cross-module CALL edges/);
});
