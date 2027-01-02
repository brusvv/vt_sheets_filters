#!/usr/bin/env node
'use strict';

/**
 * Deterministic dependency graph generator.
 * Reads the static AST inventory; never executes Apps Script project sources.
 */
const fs = require('node:fs');
const path = require('node:path');
const {buildInventory} = require('./ast-inventory.cjs');
const {DATA_RESOURCES, DATA_CONTRACTS} = require('./data-contracts.cjs');

const ROOT = path.resolve(__dirname, '..');
const JSON_OUT = path.join(ROOT, 'analysis', 'graph.json');
const GRAPH_DOCS_DIR = path.join(ROOT, 'docs', 'graphs');
const LEGACY_MD_OUT = path.join(ROOT, 'docs', 'GENERATED_DEPENDENCY_GRAPH.md');
const REGRESSION_BASELINE = require('../analysis/graph-regression-baseline.json');

function subsystem(file) {
  return file.split('/')[0] || 'root';
}

function stableDigest(value) {
  // Two independent 64-bit FNV-1a passes provide a deterministic 128-bit suffix.
  const mask = 0xffffffffffffffffn;
  const seeds = [0xcbf29ce484222325n, 0x84222325cbf29ce4n];
  return seeds.map(seed => {
    let hash = seed;
    for (let i = 0; i < value.length; i++) {
      hash ^= BigInt(value.charCodeAt(i));
      hash = (hash * 0x100000001b3n) & mask;
    }
    return hash.toString(16).padStart(16, '0');
  }).join('');
}

function safeId(value) {
  // Readable prefix plus a stable 128-bit digest prevents truncation/punctuation collisions.
  const readable = value.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'node';
  return 'n_' + readable + '_' + stableDigest(value);
}

function buildGraph(inventory) {
  const definitionsByName = new Map();
  for (const definition of inventory.globals) {
    if (!definitionsByName.has(definition.name)) definitionsByName.set(definition.name, []);
    definitionsByName.get(definition.name).push(definition);
  }

  const nodes = new Map();
  const edges = [];
  const nodeIdCollisions = [];
  function addNode(id, node) {
    const candidate = {id, ...node};
    if (!nodes.has(id)) {
      nodes.set(id, candidate);
    } else {
      const identityFields = ['type', 'label', 'subsystem', 'resourceKind', 'receiverPath', 'receiverExpression', 'method'];
      const identityOf = value => JSON.stringify(identityFields.map(field => value[field] ?? null));
      if (identityOf(nodes.get(id)) !== identityOf(candidate)) {
        nodeIdCollisions.push({id, existing: nodes.get(id), incoming: candidate});
      }
    }
    return id;
  }
  function globalNode(name) {
    const defs = definitionsByName.get(name) || [];
    const primary = defs[0];
    return addNode('fn:' + name, {
      type: 'GLOBAL_SYMBOL',
      label: name,
      subsystem: primary ? subsystem(primary.file) : 'unresolved',
      file: primary?.file || null,
      definitions: defs,
      duplicate: defs.length > 1
    });
  }
  function callerNode(name, file) {
    if (definitionsByName.has(name)) return globalNode(name);
    return addNode('scope:' + file + ':' + name, {
      type: name === '<top-level>' ? 'FILE_SCOPE' : 'FUNCTION_SCOPE',
      label: name,
      subsystem: subsystem(file),
      file
    });
  }

  for (const name of [...definitionsByName.keys()].sort()) globalNode(name);

  // File-level module dependencies are separate from function CALL relations.
  // Only statically resolved local imports/requires/re-exports become graph edges.
  const moduleFiles = new Set((inventory.moduleInventory?.modules || []).map(item => item.file));
  for (const item of inventory.moduleInventory?.imports || []) {
    if (item.resolution === 'resolved-local' && item.to) {
      moduleFiles.add(item.from);
      moduleFiles.add(item.to);
    }
  }
  function moduleNode(file) {
    if (!moduleFiles.has(file)) throw new Error('Module import references an unindexed file: ' + file);
    return addNode('module:' + file, {
      type: 'MODULE_FILE', label: file, subsystem: subsystem(file), file
    });
  }
  for (const file of [...moduleFiles].sort()) moduleNode(file);
  for (const item of inventory.moduleInventory?.imports || []) {
    if (item.resolution !== 'resolved-local' || !item.to) continue;
    const from = moduleNode(item.from);
    const to = moduleNode(item.to);
    edges.push({
      type: 'MODULE_IMPORTS', from, to, file: item.from,
      line: item.line, column: item.column, start: item.start, end: item.end,
      specifier: item.specifier, importKind: item.kind,
      confidence: 'static-local-module-resolution', resolution: 'resolved-local'
    });
  }

  // Add only explicitly reviewed data-flow contracts. The AST inventory does
  // not guess resource semantics from method names or Apps Script API paths.
  const resourceIds = new Set(DATA_RESOURCES.map(resource => resource.id));
  for (const resource of DATA_RESOURCES) {
    addNode(resource.id, {
      type: 'DATA_RESOURCE',
      label: resource.label,
      subsystem: resource.subsystem,
      resourceKind: resource.kind,
      description: resource.description
    });
  }
  for (const contract of DATA_CONTRACTS) {
    if (!resourceIds.has(contract.resource)) {
      throw new Error('Unknown data resource in contract: ' + contract.resource);
    }
    const definitions = definitionsByName.get(contract.function) || [];
    if (!definitions.some(definition => definition.file === contract.file)) {
      throw new Error('Data contract function/file is not defined in source: ' +
        contract.function + ' (' + contract.file + ')');
    }
    const from = globalNode(contract.function);
    edges.push({
      type: contract.type,
      from,
      to: contract.resource,
      file: contract.file,
      line: contract.line,
      confidence: 'explicit-data-contract',
      evidence: contract.evidence
    });
  }

  for (const call of inventory.calls) {
    const from = callerNode(call.from, call.file);
    const to = globalNode(call.to);
    edges.push({type: 'CALL', from, to, file: call.file, line: call.line, column: call.column, start: call.start, end: call.end, confidence: 'static-identifier'});
  }

  for (const call of inventory.localCalls || []) {
    const from = callerNode(call.from, call.file);
    const to = call.global ? globalNode(call.to) : callerNode(call.to, call.file);
    edges.push({type: 'CALL', from, to, file: call.file, line: call.line, column: call.column, start: call.start, end: call.end, confidence: 'static-local-binding'});
  }

  for (const call of inventory.memberCalls || []) {
    const from = callerNode(call.from, call.file);
    const to = addNode('member:' + call.calleePath, {
      type: 'MEMBER_EXPRESSION_TARGET',
      label: call.calleePath,
      subsystem: 'member-expression',
      receiverPath: call.receiverPath,
      receiverExpression: call.receiverExpression,
      method: call.method
    });
    edges.push({
      type: 'MEMBER_CALL',
      from,
      to,
      file: call.file,
      line: call.line,
      column: call.column,
      start: call.start,
      end: call.end,
      expression: call.expression,
      computed: call.computed,
      confidence: 'static-member-name',
      resolution: 'unresolved-target-kind'
    });
  }

  for (const callback of inventory.callbacks) {
    const from = addNode('entry:' + callback.kind + ':' + callback.file + ':' + callback.from, {
      type: 'EXTERNAL_ENTRYPOINT',
      label: callback.from,
      subsystem: subsystem(callback.file),
      file: callback.file
    });
    let to;
    if (callback.target && definitionsByName.has(callback.target)) to = globalNode(callback.target);
    else to = addNode('unresolved:' + callback.kind + ':' + callback.file + ':' + (callback.target || callback.line), {
      type: 'UNRESOLVED_CALLBACK',
      label: callback.target || '<dynamic callback>',
      subsystem: subsystem(callback.file),
      file: callback.file
    });
    edges.push({
      type: 'CALLBACK',
      from,
      to,
      callbackKind: callback.kind,
      file: callback.file,
      line: callback.line,
      column: callback.column,
      start: callback.start,
      end: callback.end,
      confidence: callback.dynamic ? 'dynamic-target' : 'static-registration',
      resolved: Boolean(callback.target && definitionsByName.has(callback.target))
    });
  }

  for (const access of inventory.configAccesses) {
    const from = addNode('file:' + access.file, {
      type: 'SOURCE_FILE',
      label: access.file,
      subsystem: subsystem(access.file),
      file: access.file
    });
    const to = addNode('config:' + access.path, {
      type: 'CONFIG_KEY',
      label: access.path,
      subsystem: 'config'
    });
    edges.push({type: 'CONFIG', from, to, file: access.file, line: access.line, column: access.column, start: access.start, end: access.end, confidence: 'static-member-path'});
  }

  for (const dynamic of inventory.dynamicCalls) {
    const from = callerNode(dynamic.caller, dynamic.file);
    const to = addNode('dynamic:' + dynamic.file + ':' + dynamic.line + ':' + dynamic.column + ':' + dynamic.start + ':' + dynamic.end, {
      type: 'DYNAMIC_CALL_SITE',
      label: dynamic.expression,
      subsystem: subsystem(dynamic.file),
      file: dynamic.file,
      line: dynamic.line,
      column: dynamic.column,
      start: dynamic.start,
      end: dynamic.end
    });
    edges.push({type: 'DYNAMIC', from, to, file: dynamic.file, line: dynamic.line, column: dynamic.column, start: dynamic.start, end: dynamic.end, confidence: 'unresolved-callee'});
  }

  for (const entry of inventory.entrypointsMentionedInTests) {
    const from = addNode('tests:node', {type: 'TEST_SUITE', label: 'Node tests', subsystem: 'tests'});
    const to = globalNode(entry.name);
    edges.push({type: 'TESTS', from, to, confidence: 'name-mention-only', evidence: 'test source contains entrypoint name; not proof of execution'});
  }

  // Coalesce identical graph relationships without discarding multiplicity.
  // Several AST call sites can share one source line; until column/offset identity is
  // modeled, keep their count explicit rather than drawing overlapping duplicate edges.
  const edgeGroups = new Map();
  for (const edge of edges) {
    const key = JSON.stringify(edge);
    const group = edgeGroups.get(key);
    if (group) group.occurrences += 1;
    else edgeGroups.set(key, {...edge, occurrences: 1});
  }
  const coalescedEdges = [...edgeGroups.values()].map(edge => {
    if (edge.occurrences === 1) {
      const {occurrences, ...single} = edge;
      return single;
    }
    return edge;
  });
  const sortedNodes = [...nodes.values()].sort((a, b) => a.id.localeCompare(b.id));
  const sortedEdges = coalescedEdges.sort((a, b) =>
    a.type.localeCompare(b.type) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to) ||
    String(a.file || '').localeCompare(String(b.file || '')) || (a.line || 0) - (b.line || 0)
  );
  const edgeOccurrences = sortedEdges.reduce((sum, edge) => sum + (edge.occurrences || 1), 0);
  const occurrencesByType = Object.fromEntries([...new Set(sortedEdges.map(edge => edge.type))].sort().map(type => [
    type, sortedEdges.filter(edge => edge.type === type).reduce((sum, edge) => sum + (edge.occurrences || 1), 0)
  ]));
  const coalescedEdgeGroups = sortedEdges.filter(edge => edge.occurrences > 1).length;
  return {
    schemaVersion: 1,
    generatedBy: 'tools/graph-generator.cjs',
    sourceInventory: {
      parser: inventory.parser,
      sourceRevision: REGRESSION_BASELINE.sourceRevision || null,
      sourceFingerprint: inventory.sourceFingerprint,
      sourceExtensions: inventory.sourceExtensions || ['.gs'],
      projectFileInventory: inventory.projectFileInventory,
      moduleInventory: inventory.moduleInventory,
      sourceFiles: inventory.counts.sourceFiles,
      globalDefinitions: inventory.counts.globalDefinitions,
      directCalls: inventory.counts.directCalls,
      localCalls: (inventory.localCalls || []).length,
      memberCalls: (inventory.memberCalls || []).length
    },
    counts: {
      nodes: sortedNodes.length,
      edges: sortedEdges.length,
      edgeOccurrences,
      byType: Object.fromEntries([...new Set(sortedEdges.map(edge => edge.type))].sort().map(type => [type, sortedEdges.filter(edge => edge.type === type).length])),
      occurrencesByType
    },
    diagnostics: {
      duplicateNodeIds: nodeIdCollisions.length,
      duplicateEdges: 0,
      coalescedEdgeGroups,
      coalescedEdgeOccurrences: edgeOccurrences - sortedEdges.length,
      unresolvedCallbackNodes: sortedNodes.filter(node => node.type === 'UNRESOLVED_CALLBACK').length
    },
    nodes: sortedNodes,
    edges: sortedEdges
  };
}

// Conservative limits for Mermaid renderers with different text-size caps.
const MAX_DIAGRAM_CHARS = 2400;
const MAX_DIAGRAM_EDGES = 16;
const MAX_DIAGRAM_NODES = 28;
const MAX_LABEL_CHARS = 80;

function mermaidLabel(node) {
  const raw = String(node.label ?? node.id).replace(/\s+/g, ' ').trim();
  const shortened = raw.length > MAX_LABEL_CHARS ? raw.slice(0, MAX_LABEL_CHARS - 1) + '…' : raw;

  // Mermaid treats angle-bracketed anonymous-scope labels as HTML and renders them blank.
  // Use single-angle quotation marks for this synthetic label; source data remains unchanged.
  // Preserve other punctuation except ASCII quotes, which break Mermaid quoted node-label syntax.
  return shortened
    .replace(/^<([^<>]+)>$/, '‹$1›')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\"/g, '＂');
}

function renderDiagram(edges, nodeById) {
  const ids = new Set();
  for (const edge of edges) { ids.add(edge.from); ids.add(edge.to); }
  const lines = ['flowchart LR'];
  for (const id of [...ids].sort()) {
    const node = nodeById.get(id);
    if (node) lines.push('  ' + safeId(id) + '[' + JSON.stringify(mermaidLabel(node)) + ']');
  }
  for (const edge of edges) {
    const baseLabel = edge.type === 'CALLBACK' ? 'CALLBACK:' + edge.callbackKind : edge.type;
    const label = edge.occurrences > 1 ? baseLabel + ' ×' + edge.occurrences : baseLabel;
    lines.push('  ' + safeId(edge.from) + ' -->|' + label + '| ' + safeId(edge.to));
  }
  return lines.join('\n');
}

function splitIntoDiagramChunks(edges, nodeById) {
  const chunks = [];
  let current = [];
  for (const edge of edges) {
    const candidate = current.concat(edge);
    const ids = new Set();
    for (const item of candidate) { ids.add(item.from); ids.add(item.to); }
    const exceeds = candidate.length > MAX_DIAGRAM_EDGES ||
      ids.size > MAX_DIAGRAM_NODES ||
      renderDiagram(candidate, nodeById).length > MAX_DIAGRAM_CHARS;
    if (current.length && exceeds) {
      chunks.push(current);
      current = [edge];
    } else current = candidate;
    const currentIds = new Set();
    for (const item of current) { currentIds.add(item.from); currentIds.add(item.to); }
    if (current.length > MAX_DIAGRAM_EDGES || currentIds.size > MAX_DIAGRAM_NODES ||
        renderDiagram(current, nodeById).length > MAX_DIAGRAM_CHARS) {
      throw new Error('A single graph edge exceeds Mermaid chunk limits: ' + edge.from + ' -> ' + edge.to);
    }
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function graphGroups(graph) {
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  const sourceSubsystems = [...new Set(graph.edges.map(edge => {
    const source = nodeById.get(edge.from);
    return source ? source.subsystem : 'unknown';
  }))].sort();

  return sourceSubsystems.map(group => {
    const groupEdges = graph.edges.filter(edge => {
      const source = nodeById.get(edge.from);
      return (source ? source.subsystem : 'unknown') === group;
    });
    return {
      group,
      slug: group.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''),
      groupEdges,
      chunks: splitIntoDiagramChunks(groupEdges, nodeById)
    };
  });
}

function buildLandingMarkdown() {
  return [
    '<!-- Generated by tools/graph-generator.cjs. Do not edit manually. -->',
    '# Generated Dependency Graph',
    '',
    '> Stable entry point for the generated source-dependency diagrams.',
    '',
    'The diagrams are split by subsystem so that GitHub and other Mermaid-enabled Markdown hosts can render them independently.',
    '',
    '- [Graph index and interpretation notes](./graphs/README.md)',
    '- [Complete machine-readable graph](../analysis/graph.json)',
    '',
    'Regenerate with `npm run graph:build`; verify committed output with `npm run graph:check`.',
    ''
  ].join('\n');
}

function buildMarkdown(graph, groups = graphGroups(graph)) {
  const lines = [
    '<!-- Generated by tools/graph-generator.cjs. Do not edit manually. -->',
    '# Dependency Graphs',
    '',
    '> Generated from the static AST inventory. These diagrams describe source-level relationships, not runtime execution or Apps Script module isolation.',
    '',
    'The full node/edge metadata, source locations and confidence fields are in [analysis/graph.json](../../analysis/graph.json).',
    '',
    '- Nodes: ' + graph.counts.nodes,
    '- Distinct edges: ' + graph.counts.edges,
    '- Source-site occurrences: ' + graph.counts.edgeOccurrences,
    '- Edge types: ' + Object.entries(graph.counts.byType).map(pair => pair[0] + ' ' + pair[1]).join(', '),
    '- Unresolved callback nodes: ' + graph.diagnostics.unresolvedCallbackNodes,
    '',
    '## Subsystem diagrams',
    '',
    '| Subsystem | Diagrams | Edges |',
    '|---|---:|---:|'
  ];

  for (const item of groups) {
    lines.push('|' + item.group + '|[' + item.chunks.length + ' diagrams](./' + item.slug + '.md)|' + item.groupEdges.length + '|');
  }

  lines.push(
    '',
    '## Mermaid label rendering',
    '',
    'Mermaid node labels preserve source punctuation, including ASCII pipes (`|`), parentheses, square and curly brackets, ampersands, and angle brackets. ASCII double quotes are replaced with the visually similar full-width form (`＂`) because raw quotes break Mermaid quoted node-label syntax. Control characters are replaced with spaces and long labels are truncated for readability. These transformations affect diagram labels only; source files and `analysis/graph.json` retain the original text. Use the source file and its line/column/offset metadata for exact source text.',
    '',
    '## Portable summary',
    '',
    'Markdown hosts without Mermaid support can still use the table and the complete JSON graph. Each subsystem file contains bounded Mermaid blocks.',
    '',
    '| Edge type | Count |',
    '|---|---:|'
  );

  for (const [type, count] of Object.entries(graph.counts.byType)) {
    lines.push('|' + type + '|' + count + '|');
  }

  lines.push(
    '',
    '## Interpretation notes',
    '',
    '- CALL represents resolved direct Identifier calls, including calls to local functions (confidence static-local-binding).',
    '- CALLBACK represents statically recognized registration/declaration sites; unresolved targets remain explicit nodes.',
    '- CONFIG records static CONFIG member-path accesses; it does not infer read/write direction.',
    '- DYNAMIC records computed or otherwise non-static call targets, including calls through parameters.',
    '- MEMBER_CALL records a statically readable member-expression path; it does not assert that the target is an Apps Script API or resolve project methods.',
    '- READS and WRITES come only from explicitly reviewed data contracts; they are not inferred from naming.',
    '- Workbook formulas outside checked-in fixtures are not a complete part of this graph.',
    '- Directory names are graph labels only; Apps Script files still share a project-wide global namespace.',
    ''
  );
  return lines.join('\n');
}

const DIAGRAMS_PER_PAGE = 6;
function buildSubsystemMarkdown(graph, item) {
  const pageCount = Math.ceil(item.chunks.length / DIAGRAMS_PER_PAGE);
  const lines = ['<!-- Generated by tools/graph-generator.cjs. Do not edit manually. -->', '# Dependency Graph — ' + item.group, '', '[← Graph index](./README.md)', '', 'Edges: ' + item.groupEdges.length + '; diagrams: ' + item.chunks.length + '.', '', 'Диаграммы вынесены на отдельные страницы: каждая содержит не более ' + DIAGRAMS_PER_PAGE + ' Mermaid-блоков. Открытие оглавления не запускает рендеринг всех диаграмм.', '', '| Страница | Диаграммы | Рёбра |', '|---|---:|---:|'];
  for (let page = 0; page < pageCount; page++) {
    const start = page * DIAGRAMS_PER_PAGE, end = Math.min(start + DIAGRAMS_PER_PAGE, item.chunks.length);
    const name = item.slug + '-part-' + String(page + 1).padStart(2, '0') + '.md';
    const edges = item.chunks.slice(start, end).reduce((sum, chunk) => sum + chunk.length, 0);
    lines.push('| [' + (page + 1) + '](./' + name + ') | ' + (end - start) + ' | ' + edges + ' |');
  }
  lines.push('', 'Точные исходные подписи и метаданные доступны в [полном графе JSON](../../analysis/graph.json).', '');
  return lines.join('\n');
}
function buildDiagramPage(graph, item, pageIndex) {
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  const start = pageIndex * DIAGRAMS_PER_PAGE, chunks = item.chunks.slice(start, start + DIAGRAMS_PER_PAGE);
  const lines = ['<!-- Generated by tools/graph-generator.cjs. Do not edit manually. -->', '# Dependency Graph — ' + item.group + ' — page ' + (pageIndex + 1), '', '[← ' + item.group + ' index](./' + item.slug + '.md) · [← Graph index](./README.md)', '', 'Diagrams ' + (start + 1) + '–' + (start + chunks.length) + ' of ' + item.chunks.length + '.', ''];
  const fence = String.fromCharCode(96).repeat(3);
  chunks.forEach((chunk, index) => { lines.push('## ' + item.group + ' — diagram ' + (start + index + 1) + '/' + item.chunks.length + ' (' + chunk.length + ' edges)', '', fence + 'mermaid'); lines.push(renderDiagram(chunk, nodeById), fence, ''); });
  return lines.join('\n');
}
function buildGraphDocuments(graph) {
  const groups = graphGroups(graph), documents = new Map([[LEGACY_MD_OUT, buildLandingMarkdown()], [path.join(GRAPH_DOCS_DIR, 'README.md'), buildMarkdown(graph, groups)]]);
  for (const item of groups) {
    documents.set(path.join(GRAPH_DOCS_DIR, item.slug + '.md'), buildSubsystemMarkdown(graph, item));
    for (let page = 0; page < Math.ceil(item.chunks.length / DIAGRAMS_PER_PAGE); page++) {
      const pageName = item.slug + '-part-' + String(page + 1).padStart(2, '0') + '.md';
      documents.set(path.join(GRAPH_DOCS_DIR, pageName), buildDiagramPage(graph, item, page));
    }
  }
  return documents;
}
function outputs() {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  const result = new Map([[JSON_OUT, JSON.stringify(graph, null, 2) + '\n']]);
  for (const [file, content] of buildGraphDocuments(graph)) result.set(file, content);
  return result;
}

function main() {
  const inventory = buildInventory();
  if (process.argv.includes('--report')) {
    const graph = buildGraph(inventory);
    process.stdout.write(JSON.stringify({graph: graph.counts, diagnostics: graph.diagnostics, inventory: inventory.counts, duplicateGlobals: inventory.duplicateGlobals, unresolvedCallbacks: inventory.callbackTargetsUnresolved, unresolvedIdentifierCalls: inventory.unresolvedCalls.length, dynamicCalls: inventory.dynamicCalls.length}, null, 2) + '\n');
    return;
  }
  const expected = outputs();
  const expectedPaths = new Set([...expected.keys()].map(file => path.resolve(file)));
  function findGeneratedMarkdown(directory) {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return findGeneratedMarkdown(file);
      if (!entry.isFile() || !entry.name.endsWith('.md')) return [];
      return fs.readFileSync(file, 'utf8').startsWith('<!-- Generated by tools/graph-generator.cjs. Do not edit manually. -->') ? [file] : [];
    });
  }
  const staleGenerated = findGeneratedMarkdown(GRAPH_DOCS_DIR).filter(file => !expectedPaths.has(path.resolve(file)));

  if (process.argv.includes('--check')) {
    const stale = [];
    for (const [file, content] of expected) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) stale.push(path.relative(ROOT, file));
    }
    stale.push(...staleGenerated.map(file => path.relative(ROOT, file) + ' (stale generated file)'));
    if (stale.length) {
      process.stderr.write('Generated graph artifacts are stale: ' + stale.join(', ') + '\n');
      process.exitCode = 1;
    } else process.stdout.write('Generated graph artifacts are up to date.\n');
    return;
  }
  for (const [file, content] of expected) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, content);
    process.stdout.write('Wrote ' + path.relative(ROOT, file) + '\n');
  }
  for (const file of staleGenerated) {
    fs.unlinkSync(file);
    process.stdout.write('Removed stale ' + path.relative(ROOT, file) + '\n');
  }
  const graph = JSON.parse(fs.readFileSync(JSON_OUT, 'utf8'));
  process.stdout.write(JSON.stringify({counts: graph.counts}, null, 2) + '\n');
}

if (require.main === module) main();
module.exports = {buildGraph, buildMarkdown, buildGraphDocuments, buildSubsystemMarkdown, buildDiagramPage, safeId, stableDigest, mermaidLabel, renderDiagram, splitIntoDiagramChunks, MAX_DIAGRAM_CHARS, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_NODES, DIAGRAMS_PER_PAGE};
