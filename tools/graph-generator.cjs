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
const MD_OUT = path.join(ROOT, 'docs', 'GENERATED_DEPENDENCY_GRAPH.md');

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
      const identityFields = ['type', 'label', 'subsystem', 'resourceKind', 'receiverPath', 'method'];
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

  for (const call of inventory.memberCalls || []) {
    const from = callerNode(call.from, call.file);
    const to = addNode('member:' + call.calleePath, {
      type: 'MEMBER_EXPRESSION_TARGET',
      label: call.calleePath,
      subsystem: 'member-expression',
      receiverPath: call.receiverPath,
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
      confidence: 'static-member-path',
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
    const to = addNode('dynamic:' + dynamic.file + ':' + dynamic.line + ':' + dynamic.column + ':' + dynamic.start, {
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
      sourceFiles: inventory.counts.sourceFiles,
      globalDefinitions: inventory.counts.globalDefinitions,
      directCalls: inventory.counts.directCalls,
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
      duplicateNodeIdExamples: nodeIdCollisions.slice(0, 12).map(item => ({
        id: item.id,
        existing: {type: item.existing.type, label: item.existing.label, subsystem: item.existing.subsystem, file: item.existing.file},
        incoming: {type: item.incoming.type, label: item.incoming.label, subsystem: item.incoming.subsystem, file: item.incoming.file}
      })),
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
  // Mermaid's quoted-label parser is not consistent about backslash-escaped quotes.
  // Use HTML entities for parser-sensitive characters; graph.json retains the exact label.
  return shortened.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\\/g, '&#92;');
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

function buildMarkdown(graph) {
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  // Group by edge source: member-expression targets belong beside their callers.
  const sourceSubsystems = [...new Set(graph.edges.map(edge => {
    const source = nodeById.get(edge.from);
    return source ? source.subsystem : 'unknown';
  }))].sort();
  const lines = [
    '# Generated Dependency Graph', '',
    '> Generated by npm run graph:build. Do not edit manually. This is a static graph; see A1 limitations and A0 for conceptual/data-contract relationships.',
    '',
    '**Rendering strategy:** the complete graph is preserved in analysis/graph.json. Mermaid diagrams below are split into small chunks to stay within conservative renderer limits. Each distinct relationship appears in exactly one chunk; only fully identical records with the same source-site identity are coalesced and marked with an occurrence count. Long node labels are shortened for display only.',
    '',
    '- Nodes in JSON: ' + graph.counts.nodes,
    '- Edges in JSON: ' + graph.counts.edges,
    '- Edge types: ' + Object.entries(graph.counts.byType).map(function(pair) { return pair[0] + ' ' + pair[1]; }).join(', '),
    '- Distinct relationships: ' + graph.counts.edges + '; source occurrences: ' + graph.counts.edgeOccurrences,
    '- Coalesced exact edge groups: ' + graph.diagnostics.coalescedEdgeGroups + ' (' + graph.diagnostics.coalescedEdgeOccurrences + ' extra occurrences)',
    '- Mermaid limits: ' + MAX_DIAGRAM_EDGES + ' edges, ' + MAX_DIAGRAM_NODES + ' nodes, ' + MAX_DIAGRAM_CHARS + ' characters per diagram',
    '',
    '## Diagram index', '',
    '| Subsystem | Diagrams | Edges |', '|---|---:|---:|'
  ];
  const groups = [];
  for (const group of sourceSubsystems) {
    const groupEdges = graph.edges.filter(edge => {
      const source = nodeById.get(edge.from);
      return (source ? source.subsystem : 'unknown') === group;
    });
    const chunks = splitIntoDiagramChunks(groupEdges, nodeById);
    groups.push({group, groupEdges, chunks});
    lines.push('|' + group + '|' + chunks.length + '|' + groupEdges.length + '|');
  }
  const fence = String.fromCharCode(96).repeat(3);
  lines.push('', '## Graphs by subsystem', '');
  for (const item of groups) {
    lines.push('### ' + item.group, '', 'Edges: ' + item.groupEdges.length + '; diagrams: ' + item.chunks.length + '.', '');
    item.chunks.forEach((chunk, index) => {
      lines.push('#### ' + item.group + ' — part ' + (index + 1) + '/' + item.chunks.length + ' (' + chunk.length + ' edges)', '', fence + 'mermaid');
      lines.push(renderDiagram(chunk, nodeById));
      lines.push(fence, '');
    });
  }
  lines.push('## Portable summary', '',
    'Markdown hosts without Mermaid support cannot render Mermaid code fences as diagrams. The complete portable representation is analysis/graph.json; the summary below remains readable in any Markdown renderer.',
    '',
    '| Edge type | Count |',
    '|---|---:|');
  for (const [type, count] of Object.entries(graph.counts.byType)) {
    lines.push('|' + type + '|' + count + '|');
  }
  lines.push('', 'The JSON contains all node metadata, source locations, confidence values, and edges. Use a Mermaid-enabled Markdown host for the diagrams above.', '');

  lines.push('', '## Interpretation notes', '',
    '- CALL represents resolved direct Identifier calls only.',
    '- CALLBACK represents statically recognized registration/declaration sites; unresolved targets remain explicit nodes.',
    '- CONFIG records static CONFIG member-path accesses; it does not infer read/write direction.',
    '- TESTS uses name-mention heuristics only and is not proof of test execution.',
    '- DYNAMIC records computed or otherwise non-static call targets.',
    '- MEMBER_CALL records a statically readable member-expression path; it does not assert that the target is an Apps Script API or resolve project methods.',
    '- Workbook formulas outside checked-in fixtures are not a complete part of this graph.',
    '- READS and WRITES are intentionally absent until state/data-flow evidence is modeled; do not infer them from naming.',
    '');
  return lines.join('\n');
}

function outputs() {
  const inventory = buildInventory();
  const graph = buildGraph(inventory);
  return new Map([
    [JSON_OUT, JSON.stringify(graph, null, 2) + '\n'],
    [MD_OUT, buildMarkdown(graph)]
  ]);
}

function main() {
  const inventory = buildInventory();
  if (process.argv.includes('--report')) {
    const graph = buildGraph(inventory);
    process.stdout.write(JSON.stringify({graph: graph.counts, diagnostics: graph.diagnostics, inventory: inventory.counts, duplicateGlobals: inventory.duplicateGlobals, unresolvedCallbacks: inventory.callbackTargetsUnresolved, unresolvedIdentifierCalls: inventory.unresolvedCalls.length, dynamicCalls: inventory.dynamicCalls.length}, null, 2) + '\n');
    return;
  }
  const expected = outputs();
  if (process.argv.includes('--check')) {
    const stale = [];
    for (const [file, content] of expected) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) stale.push(path.relative(ROOT, file));
    }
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
  const graph = JSON.parse(fs.readFileSync(JSON_OUT, 'utf8'));
  process.stdout.write(JSON.stringify({counts: graph.counts}, null, 2) + '\n');
}

if (require.main === module) main();
module.exports = {buildGraph, buildMarkdown, safeId, stableDigest, mermaidLabel, renderDiagram, splitIntoDiagramChunks, MAX_DIAGRAM_CHARS, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_NODES};
