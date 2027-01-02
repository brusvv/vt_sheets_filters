'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateGraph, resolveNode, parseOptions, querySearch, queryConnections,
  queryFile, queryImpact, queryContext, queryPath, queryCycles, runQuery, loadGraph
} = require('../tools/graph-query.cjs');

function fixture() {
  const nodes = [
    {id: 'fn:a', type: 'GLOBAL_SYMBOL', label: 'alpha', file: 'a.gs', subsystem: 'core'},
    {id: 'fn:b', type: 'GLOBAL_SYMBOL', label: 'beta', file: 'b.gs', subsystem: 'core'},
    {id: 'fn:c', type: 'GLOBAL_SYMBOL', label: 'gamma', file: 'c.gs', subsystem: 'ui'},
    {id: 'fn:x', type: 'GLOBAL_SYMBOL', label: 'cycleX', file: 'x.gs', subsystem: 'test'},
    {id: 'fn:y', type: 'GLOBAL_SYMBOL', label: 'cycleY', file: 'y.gs', subsystem: 'test'},
    {id: 'dyn:c:9', type: 'DYNAMIC_CALL_SITE', label: 'handler()', file: 'c.gs', subsystem: 'ui'},
    {id: 'member:obj.save', type: 'MEMBER_EXPRESSION_TARGET', label: 'obj.save', subsystem: 'member-expression'},
    {id: 'file:b.gs', type: 'SOURCE_FILE', label: 'b.gs', file: 'b.gs'},
    {id: 'config:CONFIG.mode', type: 'CONFIG_KEY', label: 'CONFIG.mode', subsystem: 'config'},
    {id: 'resource:sheet:state', type: 'RESOURCE', label: 'state sheet', subsystem: 'resource'},
    {id: 'test:beta', type: 'TEST', label: 'beta test', file: 'tests/beta.test.cjs'},
    {id: 'entry:unknown', type: 'ENTRY_POINT', label: 'unknown callback'},
    {id: 'entry:static', type: 'ENTRY_POINT', label: 'registered callback'}
  ];
  const edges = [
    {type: 'CALL', from: 'fn:a', to: 'fn:b', file: 'a.gs', line: 2, column: 0, start: 5, end: 9, confidence: 'static-identifier'},
    {type: 'CALL', from: 'fn:b', to: 'fn:c', file: 'b.gs', line: 3, column: 2, start: 10, end: 14, confidence: 'static-local-binding'},
    {type: 'DYNAMIC', from: 'fn:c', to: 'dyn:c:9', file: 'c.gs', line: 9, column: 1, start: 40, end: 50, confidence: 'unresolved-callee'},
    {type: 'MEMBER_CALL', from: 'fn:b', to: 'member:obj.save', file: 'b.gs', line: 4, column: 0, start: 15, end: 25, confidence: 'static-member-name', resolution: 'unresolved-target-kind'},
    {type: 'CALLBACK', from: 'fn:c', to: 'dyn:c:9', file: 'c.gs', line: 10, confidence: 'dynamic-target'},
    {type: 'CALLBACK', from: 'entry:static', to: 'fn:c', file: 'c.gs', line: 11, confidence: 'static-registration', resolved: true},
    {type: 'READS', from: 'fn:b', to: 'resource:sheet:state', file: 'b.gs', line: 5, confidence: 'explicit-data-contract', evidence: 'Reads shared state.'},
    {type: 'CONFIG', from: 'file:b.gs', to: 'config:CONFIG.mode', file: 'b.gs', line: 6, confidence: 'static-member-path'},
    {type: 'TESTS', from: 'test:beta', to: 'fn:b', file: 'tests/beta.test.cjs', line: 8, confidence: 'name-mention-only'},
    {type: 'CALL', from: 'fn:x', to: 'fn:y', file: 'x.gs', line: 1, confidence: 'static-identifier'},
    {type: 'CALL', from: 'fn:y', to: 'fn:x', file: 'y.gs', line: 1, confidence: 'static-identifier'}
  ];
  return {schemaVersion: 1, nodes, edges};
}

test('graph query validates schema and rejects dangling or duplicate node IDs', () => {
  const graph = fixture();
  assert.doesNotThrow(() => validateGraph(graph));
  assert.throws(() => validateGraph({...graph, edges: [...graph.edges, {type: 'CALL', from: 'missing', to: 'fn:a'}]}), /invalid endpoint/);
  assert.throws(() => validateGraph({...graph, nodes: [...graph.nodes, graph.nodes[0]]}), /duplicate node ID/);
});

test('node selectors support exact IDs and unique labels but reject ambiguity', () => {
  const graph = fixture();
  assert.equal(resolveNode(graph, 'fn:a').label, 'alpha');
  assert.equal(resolveNode(graph, 'gamma').id, 'fn:c');
  graph.nodes.push({id: 'fn:other', type: 'GLOBAL_SYMBOL', label: 'gamma'});
  assert.throws(() => resolveNode(graph, 'gamma'), /Ambiguous selector/);
});

test('search returns deterministic bounded node matches', () => {
  const result = querySearch(fixture(), 'core', {limit: 1});
  assert.equal(result.total, 2);
  assert.equal(result.nodes.length, 1);
  assert.equal(result.truncated, true);
});

test('callers and callees default to proven CALL and CALLBACK relations only', () => {
  const graph = fixture();
  const callers = queryConnections(graph, 'fn:c', 'callers', {limit: 20, allRelations: false});
  assert.deepEqual(callers.connections.map(item => item.node.id), ['fn:b', 'entry:static']);
  const callees = queryConnections(graph, 'fn:b', 'callees', {limit: 20, allRelations: false});
  assert.deepEqual(callees.connections.map(item => item.node.id), ['fn:c']);
  const all = queryConnections(graph, 'fn:b', 'callees', {limit: 20, allRelations: true});
  assert.equal(all.connections.length, 3);
});

test('file query returns source-local nodes and edges with a hard result limit', () => {
  const result = queryFile(fixture(), 'b.gs', {limit: 1});
  assert.equal(result.totalEdges, 4);
  assert.equal(result.edges.length, 1);
  assert.equal(result.nodesTruncated, true);
  assert.equal(result.edgesTruncated, true);
  assert.equal(result.truncated, true);
});

test('impact reports direct and transitive dependents with directed evidence paths', () => {
  const result = queryImpact(fixture(), 'fn:c', {depth: 3, limit: 20});
  assert.equal(result.totalDependents, 3);
  assert.deepEqual(result.layers[0].items.map(item => item.node.id), ['entry:static', 'fn:b']);
  assert.equal(result.layers[1].items[0].node.id, 'fn:a');
  assert.deepEqual(result.layers[1].items[0].path.map(edge => edge.from), ['fn:a', 'fn:b']);
  assert.ok(result.uncertain.items.some(item => item.owner.id === 'fn:c' && item.edge.type === 'DYNAMIC'));
  assert.ok(result.uncertain.items.some(item => item.owner.id === 'fn:b' && item.edge.type === 'MEMBER_CALL'));
  assert.ok(result.uncertain.items.some(item => item.edge.type === 'CALLBACK' && item.edge.confidence === 'dynamic-target'));
  assert.ok(result.resources.items.some(item => item.edge.type === 'READS' && item.resource.id === 'resource:sheet:state'));
  assert.ok(result.fileConfig.items.some(item => item.config.id === 'config:CONFIG.mode'));
  assert.equal(result.fileConfig.scope, 'file-level; not proof of per-symbol access');
  assert.ok(result.subsystems.items.some(item => item.subsystem === 'core'));
  assert.ok(result.resources.items.every(item => Array.isArray(item.impactPath)));
  assert.ok(result.fileConfig.items.every(item => item.scope === 'file-level' && Array.isArray(item.impactPath)));
  assert.ok(result.testHints.items.every(item => Array.isArray(item.impactPath)));
  assert.ok(result.uncertain.items.every(item => Array.isArray(item.impactPath)));
  assert.ok(result.testHints.items.some(item => item.test.id === 'test:beta' && item.evidenceKind === 'name-mention-only'));
});

test('dynamic callback registrations are not treated as proven dependencies', () => {
  const graph = fixture();
  const callers = queryConnections(graph, 'dyn:c:9', 'callers', {limit: 20, allRelations: false});
  assert.equal(callers.connections.some(item => item.edge.type === 'CALLBACK'), false);
  const all = queryConnections(graph, 'dyn:c:9', 'callers', {limit: 20, allRelations: true});
  assert.equal(all.connections.some(item => item.edge.confidence === 'dynamic-target'), true);
});

test('path finds directed proven paths and excludes unresolved member targets by default', () => {
  const graph = fixture();
  const found = queryPath(graph, 'fn:a', 'fn:c', {limit: 10, allRelations: false});
  assert.equal(found.found, true);
  assert.deepEqual(found.path.map(edge => edge.type), ['CALL', 'CALL']);
  assert.equal(queryPath(graph, 'fn:b', 'member:obj.save', {limit: 10, allRelations: false}).found, false);
  assert.equal(queryPath(graph, 'fn:b', 'member:obj.save', {limit: 10, allRelations: true}).found, true);
});

test('cycles reports strongly connected proven CALL components only', () => {
  const result = queryCycles(fixture(), {limit: 10});
  assert.equal(result.total, 1);
  assert.deepEqual(result.cycles[0].nodes.map(node => node.id), ['fn:x', 'fn:y']);
});

test('CLI argument parser enforces bounded depth and result limits', () => {
  assert.deepEqual(parseOptions(['alpha', '--limit', '5', '--depth', '2']).positional, ['alpha']);
  assert.throws(() => parseOptions(['--limit', '201']), /--limit/);
  assert.throws(() => parseOptions(['--depth', '9']), /--depth/);
  assert.throws(() => parseOptions(['--mode', 'verbose']), /--mode/);
  assert.throws(() => runQuery(fixture(), 'unknown', [], {limit: 10}), /Unknown command/);
});


test('query CLI can search and inspect the committed project graph', () => {
  const {loadGraph} = require('../tools/graph-query.cjs');
  const graph = loadGraph();
  const search = querySearch(graph, 'applyFilters', {limit: 10});
  assert.ok(search.nodes.some(node => node.id === 'fn:applyFilters'));
  const testFileSearch = querySearch(graph, 'graphQuery.test.cjs', {limit: 10});
  assert.ok(testFileSearch.nodes.some(node => node.id === 'project-file:tests/graphQuery.test.cjs'));
  const callees = queryConnections(graph, 'fn:applyFilters', 'callees', {limit: 100, allRelations: false});
  assert.ok(callees.total > 0);
  assert.ok(callees.connections.every(item => ['CALL', 'CALLBACK'].includes(item.edge.type)));
  const file = queryFile(graph, 'filtering/filters.gs', {limit: 100});
  assert.ok(file.totalEdges > 0);
});

test('query CLI impact and path work on committed project graph', () => {
  const {loadGraph} = require('../tools/graph-query.cjs');
  const graph = loadGraph();
  const impact = queryImpact(graph, 'fn:buildFilterVisibility_', {depth: 3, limit: 100});
  assert.ok(impact.totalDependents > 0);
  assert.ok(impact.layers.every(layer => layer.items.every(item => item.path.length === layer.depth)));
  assert.ok(impact.resources && impact.fileConfig && impact.testHints && impact.uncertain);
  assert.ok([impact.resources, impact.fileConfig, impact.testHints, impact.uncertain]
    .every(section => section.items.length <= 100));
  const path = queryPath(graph, 'fn:applyFilters', 'fn:buildFilterVisibility_', {limit: 20, allRelations: false});
  assert.equal(path.found, true);
  assert.ok(path.path.every(edge => ['CALL', 'CALLBACK'].includes(edge.type)));
});

test('agent context supports bounded summary and full evidence modes', () => {
  const graph = fixture();
  const summary = queryContext(graph, 'fn:c', {depth: 2, limit: 1, allRelations: false, mode: 'summary'});
  assert.equal(summary.command, 'context');
  assert.equal(summary.mode, 'summary');
  assert.equal(summary.node.id, 'fn:c');
  assert.ok(summary.counts.callers >= 1);
  assert.equal(summary.impact, undefined);
  const full = queryContext(graph, 'fn:c', {depth: 2, limit: 1, allRelations: false, mode: 'full'});
  assert.equal(full.mode, 'full');
  assert.ok(full.impact);
  assert.ok(full.impact.uncertain.items.length <= 1);
});

test('file query reports node truncation independently from edge truncation', () => {
  const graph = fixture();
  graph.edges = [
    {type: 'CALL', from: 'fn:a', to: 'fn:b', file: 'b.gs', line: 1, confidence: 'static-identifier'},
    {type: 'READS', from: 'fn:b', to: 'extra:one', file: 'b.gs', line: 2},
    {type: 'WRITES', from: 'fn:b', to: 'extra:two', file: 'b.gs', line: 3}
  ];
  graph.nodes.push({id: 'extra:one', type: 'GLOBAL_SYMBOL', label: 'extra one'});
  graph.nodes.push({id: 'extra:two', type: 'GLOBAL_SYMBOL', label: 'extra two'});
  graph.nodes.push({id: 'fn:unused', type: 'GLOBAL_SYMBOL', label: 'unused', file: 'b.gs'});
  const result = queryFile(graph, 'b.gs', {limit: 2});
  assert.equal(result.totalEdges, 3);
  assert.equal(result.totalNodes, 6);
  assert.equal(result.nodesTruncated, true);
  assert.equal(result.edgesTruncated, true);
  assert.equal(result.truncated, true);
  const complete = queryFile(graph, 'b.gs', {limit: 20});
  assert.ok(complete.nodes.some(node => node.id === 'fn:unused'));
});

test('impact preserves same-line evidence at distinct columns and offsets', () => {
  const graph = fixture();
  graph.edges.push(
    {type: 'READS', from: 'fn:b', to: 'resource:sheet:state', file: 'b.gs', line: 5, column: 8, start: 80, end: 91, confidence: 'explicit-data-contract'},
    {type: 'READS', from: 'fn:b', to: 'resource:sheet:state', file: 'b.gs', line: 5, column: 24, start: 96, end: 107, confidence: 'explicit-data-contract'}
  );
  const result = queryImpact(graph, 'fn:c', {depth: 3, limit: 20});
  const evidence = result.resources.items.filter(item => item.owner.id === 'fn:b');
  assert.equal(evidence.length, 3);
  assert.equal(new Set(evidence.map(item => item.edge.start)).size, 3);
});

test('path traversal respects depth and distinguishes incomplete search from no path', () => {
  const graph = fixture();
  const limited = queryPath(graph, 'fn:a', 'fn:c', {depth: 1, limit: 20, allRelations: false});
  assert.equal(limited.found, false);
  assert.equal(limited.depthLimited, true);
  assert.equal(limited.searchComplete, false);
  assert.equal(limited.reason, 'depth-limit');
  const complete = queryPath(graph, 'fn:a', 'fn:c', {depth: 2, limit: 20, allRelations: false});
  assert.equal(complete.found, true);
  assert.equal(complete.length, 2);
  assert.equal(complete.searchComplete, true);
});

test('cycles excludes CALL edges without proven confidence', () => {
  const graph = fixture();
  graph.edges.push(
    {type: 'CALL', from: 'fn:x', to: 'fn:y', file: 'x.gs', line: 2, confidence: 'unknown'},
    {type: 'CALL', from: 'fn:y', to: 'fn:x', file: 'y.gs', line: 2, confidence: 'unknown'}
  );
  const result = queryCycles(graph, {limit: 10});
  assert.equal(result.total, 1);
  assert.ok(result.cycles[0].internalEdges.every(edge => edge.confidence === 'static-identifier'));
});

test('module-backed project files resolve to dependency nodes while inventory-only files remain searchable', () => {
  const {loadGraph} = require('../tools/graph-query.cjs');
  const graph = loadGraph();
  const search = querySearch(graph, 'graphQuery.test.cjs', {limit: 10});
  const fileNode = search.nodes.find(node => node.id === 'project-file:tests/graphQuery.test.cjs');
  assert.equal(fileNode.sourceKind, 'javascriptFiles');
  assert.ok(fileNode.sourceKinds.includes('testFiles'));
  assert.equal(fileNode.analysisStatus, 'inventory-only');
  const resolved = resolveNode(graph, 'tests/graphQuery.test.cjs');
  assert.equal(resolved.id, 'module:tests/graphQuery.test.cjs');
  const result = queryFile(graph, 'tests/graphQuery.test.cjs', {limit: 20});
  assert.equal(result.inventoryOnly, false);
  assert.ok(result.nodes.some(node => node.id === 'project-file:tests/graphQuery.test.cjs'));
  assert.ok(result.nodes.some(node => node.id === 'module:tests/graphQuery.test.cjs'));
});

// Fixture for relation-aware classification. Expectations are written by hand.
function impactFixture() {   const fn = name => ({id: 'fn:' + name, type: 'GLOBAL_SYMBOL', label: name});   const call = (from, to, line, extra = {}) => ({type: 'CALL', from: 'fn:' + from, to: 'fn:' + to, file: from + '.gs', line, confidence: 'static-identifier', ...extra});   const data = (type, from, line, extra = {}) => ({type, from: 'fn:' + from, to: 'res:state', file: from + '.gs', line, confidence: 'explicit-data-contract', evidence: type + ' state', ...extra});   return {schemaVersion: 1,     nodes: [...['t', 'd1', 'd2', 'top', 'writer', 'reader', 'readerCaller', 'unrelated', 'reader2'].map(fn),       {id: 'res:state', type: 'DATA_RESOURCE', label: 'state'},       {id: 'cfg:key', type: 'CONFIG_KEY', label: 'CONFIG.key'},       {id: 'file:a.gs', type: 'SOURCE_FILE', label: 'a.gs'},       {id: 'entry:menu', type: 'EXTERNAL_ENTRYPOINT', label: 'menu'},       {id: 'member:x.t', type: 'MEMBER_EXPRESSION_TARGET', label: 'x.t'},       {id: 'dyn:1', type: 'DYNAMIC_CALL_SITE', label: 'h()'},       {id: 'test:t', type: 'TEST', label: 't test'}],     edges: [       call('d1', 't', 1), call('d2', 't', 2), call('top', 'd1', 3), call('top', 'd2', 4),       {type: 'CALLBACK', from: 'entry:menu', to: 'fn:t', file: 'm.gs', line: 5, confidence: 'static-registration', resolved: true},       data('WRITES', 'writer', 6), data('READS', 'reader', 7), data('READS', 'reader2', 8, {confidence: 'guessed'}),       call('readerCaller', 'reader', 9),       {type: 'CONFIG', from: 'file:a.gs', to: 'cfg:key', file: 'a.gs', line: 10, confidence: 'static-member-path'},       {type: 'MEMBER_CALL', from: 'fn:unrelated', to: 'member:x.t', file: 'u.gs', line: 11, confidence: 'static-member-name', resolution: 'unresolved-target-kind'},       {type: 'DYNAMIC', from: 'fn:t', to: 'dyn:1', file: 't.gs', line: 12, confidence: 'unresolved-callee'},       {type: 'TESTS', from: 'test:t', to: 'fn:t', file: 't.test.cjs', line: 13, confidence: 'name-mention-only'},       call('unrelated', 't', 14, {confidence: 'text-match'})     ]}; } const classify = (selector, extra = {}, graph = impactFixture()) =>   queryImpact(graph, selector, {depth: 3, limit: 100, ...extra}).classification; const affected = section => [...new Set(section.items.map(item => item.affected))].sort();  test('proven impact: direct, transitive and registered callback', () => {   const c = classify('fn:t');   assert.deepEqual(affected(c.proven), ['entry:menu', 'fn:d1', 'fn:d2', 'fn:top']);   const direct = c.proven.items.find(item => item.affected === 'fn:d1');   assert.deepEqual([direct.depth, direct.relation, direct.confidence, direct.source], [1, 'CALL', 'static-identifier', 'fn:t']);   assert.deepEqual(direct.evidence, {file: 'd1.gs', line: 1, column: null, start: null, end: null, text: null});   assert.match(c.proven.items.find(item => item.affected === 'entry:menu').reason, /registration/); });  test('several independent paths to one node are each reported with their own evidence', () => {   const routes = classify('fn:t').proven.items.filter(item => item.affected === 'fn:top');   assert.deepEqual(routes.map(item => item.path.map(edge => edge.from)), [['fn:top', 'fn:d1'], ['fn:top', 'fn:d2']]);   assert.equal(classify('fn:t').proven.affectedNodes, 4); });  test('WRITES affects readers and their callers as contract impact; READS does not affect writers', () => {   const writes = classify('fn:writer');   assert.deepEqual(affected(writes.contract), ['fn:reader', 'fn:readerCaller']);   assert.equal(writes.proven.total, 0);   const reader = writes.contract.items.find(item => item.affected === 'fn:reader');   assert.deepEqual(reader.path.map(edge => edge.type), ['READS', 'WRITES']);   const reads = classify('fn:reader');   assert.equal(reads.contract.total, 0);   assert.deepEqual(affected(reads.proven), ['fn:readerCaller']); });  test('a resource target reports contract accessors and rejects unconfirmed data relations', () => {   const c = classify('res:state');   assert.deepEqual(affected(c.contract), ['fn:reader', 'fn:readerCaller', 'fn:writer']);   assert.equal(c.proven.total, 0);   assert.deepEqual(affected(c.excluded), ['fn:reader2']); });  test('a write made by a dependent is only potential impact on readers', () => {   const graph = impactFixture();   graph.edges.push({type: 'CALL', from: 'fn:writer', to: 'fn:t', file: 'writer.gs', line: 20, confidence: 'static-identifier'});   const c = classify('fn:t', {}, graph);   assert.deepEqual(affected(c.potential), ['dyn:1', 'fn:reader', 'fn:readerCaller']);   assert.equal(c.contract.total, 0);   assert.ok(!affected(c.proven).includes('fn:reader')); });  test('CONFIG stays a file-level reference and does not propagate like a call', () => {   const c = classify('cfg:key');   assert.deepEqual(affected(c.proven), ['file:a.gs']);   assert.match(c.proven.items[0].reason, /not a call/);   assert.equal(c.proven.items[0].relation, 'CONFIG'); });  test('DYNAMIC and unresolved MEMBER_CALL are never proven', () => {   
  assert.deepEqual(affected(classify('dyn:1').potential), ['entry:menu', 'fn:d1', 'fn:d2', 'fn:t', 'fn:top']);   assert.deepEqual(affected(classify('member:x.t').potential), ['fn:unrelated']);   for (const selector of ['dyn:1', 'member:x.t']) assert.equal(classify(selector).proven.total, 0);   const c = classify('fn:t');   assert.deepEqual(affected(c.potential), ['dyn:1']);   assert.equal(c.potential.items[0].direction, 'outgoing'); });  test('names that merely match, unproven calls and test mentions create no proven relation', () => {   const c = classify('fn:t');   assert.ok(!affected(c.proven).includes('fn:unrelated'));   assert.deepEqual(c.excluded.items.map(item => item.relation).sort(), ['CALL', 'TESTS']); });  test('classification respects depth and limit', () => {   assert.deepEqual(affected(classify('fn:t', {depth: 1}).proven), ['entry:menu', 'fn:d1', 'fn:d2']);   const none = classify('fn:t', {depth: 0});   assert.deepEqual(Object.values(none).map(section => section.total), [0, 0, 0, 0]);   assert.deepEqual(affected(classify('fn:writer', {depth: 1}).contract), ['fn:reader']);   const one = classify('fn:t', {limit: 1}).proven;   assert.deepEqual([one.items.length, one.total, one.truncated], [1, 5, true]); });  test('duplicate evidence collapses but distinct call sites remain', () => {   const graph = impactFixture();   graph.edges.push({...graph.edges[0]}, {...graph.edges[0], line: 1, column: 9, start: 30, end: 33});   assert.equal(classify('fn:t', {}, graph).proven.items.filter(item => item.affected === 'fn:d1').length, 2); });  test('classification JSON does not depend on node or edge order', () => {   const graph = impactFixture();   const reversed = {...graph, nodes: [...graph.nodes].reverse(), edges: [...graph.edges].reverse()};   for (const selector of ['fn:t', 'fn:writer', 'res:state']) {     assert.equal(JSON.stringify(classify(selector, {}, reversed)), JSON.stringify(classify(selector, {}, graph)), selector);   } });  test('cycles do not report the target as affected by itself', () => {   for (const item of classify('fn:x', {}, fixture()).proven.items) assert.notEqual(item.affected, 'fn:x'); });

 test('committed graph: one-step contract impact equals the contract edges in graph.json', () => {   const graph = loadGraph();   const contracts = graph.edges.filter(edge => edge.confidence === 'explicit-data-contract');   assert.equal(contracts.length, 20);   const direct = selector => affected({items: classify(selector, {depth: 1, limit: 200}, graph).contract.items});   for (const resource of new Set(contracts.map(edge => edge.to))) {     assert.deepEqual(direct(resource), [...new Set(contracts.filter(e => e.to === resource).map(e => e.from))].sort(), resource);   }   for (const writer of new Set(contracts.filter(e => e.type === 'WRITES').map(e => e.from))) {     const written = new Set(contracts.filter(e => e.type === 'WRITES' && e.from === writer).map(e => e.to));     const readers = contracts.filter(e => e.type === 'READS' && written.has(e.to) && e.from !== writer).map(e => e.from);     assert.deepEqual(direct(writer), [...new Set(readers)].sort(), writer);   } }); 
