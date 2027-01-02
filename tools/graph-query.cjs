#!/usr/bin/env node
'use strict';

/**
 * Bounded, read-only queries over analysis/graph.json.
 * This tool never executes Apps Script sources.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_GRAPH = path.join(ROOT, 'analysis', 'graph.json');
const MAX_LIMIT = 200;
const MAX_DEPTH = 8;
const DEFAULT_LIMIT = 30;
const PROVEN_CALL_CONFIDENCE = new Set(['static-identifier', 'static-local-binding']);

function isProvenDependency(edge, nodes) {
  if (edge.type === 'CALL') return PROVEN_CALL_CONFIDENCE.has(edge.confidence);
  if (edge.type !== 'CALLBACK' || edge.confidence !== 'static-registration' || edge.resolved === false) return false;
  const target = nodes.get(edge.to);
  return !!target && ['GLOBAL_SYMBOL', 'FUNCTION_SCOPE'].includes(target.type);
}
const ALL_RELATION_TYPES = new Set(['CALL', 'CALLBACK', 'CONFIG', 'DYNAMIC', 'MEMBER_CALL', 'READS', 'WRITES', 'TESTS']);

function loadGraph(file = DEFAULT_GRAPH) {
  const graph = JSON.parse(fs.readFileSync(file, 'utf8'));
  validateGraph(graph);
  return graph;
}

function validateGraph(graph) {
  if (!graph || graph.schemaVersion !== 1 || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new Error('Unsupported or malformed graph: expected schemaVersion 1 with nodes and edges arrays.');
  }
  const ids = new Set();
  for (const node of graph.nodes) {
    if (!node || typeof node.id !== 'string' || ids.has(node.id)) throw new Error('Graph contains an invalid or duplicate node ID.');
    ids.add(node.id);
  }
  for (const edge of graph.edges) {
    if (!edge || typeof edge.from !== 'string' || typeof edge.to !== 'string' ||
        !ids.has(edge.from) || !ids.has(edge.to) || typeof edge.type !== 'string') {
      throw new Error('Graph contains an edge with an invalid endpoint or type.');
    }
  }
}

function indexes(graph) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const outgoing = new Map(), incoming = new Map();
  for (const edge of graph.edges) {
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    if (!incoming.has(edge.to)) incoming.set(edge.to, []);
    outgoing.get(edge.from).push(edge);
    incoming.get(edge.to).push(edge);
  }
  for (const list of [...outgoing.values(), ...incoming.values()]) {
    list.sort((a, b) => a.type.localeCompare(b.type) ||
      String(a.file || '').localeCompare(String(b.file || '')) ||
      (a.line || 0) - (b.line || 0) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  }
  return {nodes, outgoing, incoming};
}

function projectFileNodes(graph) {
  const inventory = graph.sourceInventory?.projectFileInventory || {};
  const categories = ['javascriptFiles', 'configurationFiles', 'testFiles', 'documentationFiles'];
  const byFile = new Map();
  for (const category of categories) {
    for (const file of inventory[category] || []) {
      if (!byFile.has(file)) byFile.set(file, []);
      byFile.get(file).push(category);
    }
  }
  return [...byFile.entries()].map(([file, sourceKinds]) => ({
    id: 'project-file:' + file,
    type: 'PROJECT_FILE',
    label: file,
    file,
    sourceKind: sourceKinds[0],
    sourceKinds,
    analysisStatus: 'inventory-only'
  })).sort((a, b) => a.id.localeCompare(b.id));
}

function resolveNode(graph, selector) {
  const {nodes} = indexes(graph);
  if (nodes.has(selector)) return nodes.get(selector);
  const matches = [...graph.nodes, ...projectFileNodes(graph)].filter(node =>
    node.label === selector || node.file === selector || node.id.endsWith(':' + selector));
  const preferred = matches.filter(node => node.type !== 'PROJECT_FILE' ||
    !matches.some(candidate => candidate.type === 'MODULE_FILE' && candidate.file === node.file));
  if (preferred.length === 1 && preferred[0].type === 'PROJECT_FILE') {
    throw new Error('"' + selector + '" is inventory-only and has no dependency edges. Use the file command for its file record.');
  }
  if (preferred.length === 1) return preferred[0];
  if (!preferred.length) throw new Error('No graph node matches "' + selector + '". Use search to find a node ID.');
  throw new Error('Ambiguous selector "' + selector + '". Use one of these IDs: ' +
    preferred.slice(0, 20).map(node => node.id).join(', '));
}

function sortedNode(node) {
  return node ? {...node} : null;
}

function edgeSummary(edge) {
  return {
    type: edge.type, from: edge.from, to: edge.to,
    file: edge.file ?? null, line: edge.line ?? null, column: edge.column ?? null,
    start: edge.start ?? null, end: edge.end ?? null,
    confidence: edge.confidence ?? null,
    resolution: edge.resolution ?? null,
    evidence: edge.evidence ?? null
  };
}

function parseOptions(args) {
  const positional = [];
  const options = {format: 'json', limit: DEFAULT_LIMIT, depth: 3, allRelations: false, mode: 'summary'};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--format') options.format = args[++i];
    else if (arg === '--limit') options.limit = Number(args[++i]);
    else if (arg === '--depth') options.depth = Number(args[++i]);
    else if (arg === '--all-relations') options.allRelations = true;
    else if (arg === '--mode') options.mode = args[++i];
    else if (arg.startsWith('--')) throw new Error('Unknown option: ' + arg);
    else positional.push(arg);
  }
  if (!['json', 'text'].includes(options.format)) throw new Error('--format must be json or text.');
  if (!['summary', 'full'].includes(options.mode)) throw new Error('--mode must be summary or full.');
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_LIMIT) {
    throw new Error('--limit must be an integer from 1 to ' + MAX_LIMIT + '.');
  }
  if (!Number.isInteger(options.depth) || options.depth < 0 || options.depth > MAX_DEPTH) {
    throw new Error('--depth must be an integer from 0 to ' + MAX_DEPTH + '.');
  }
  return {positional, options};
}

function querySearch(graph, query, options) {
  const needle = query.toLowerCase();
  const matches = [...graph.nodes, ...projectFileNodes(graph)].filter(node =>
    [node.id, node.label, node.file, node.subsystem, node.type, node.sourceKind].some(value =>
      typeof value === 'string' && value.toLowerCase().includes(needle)));
  return {command: 'search', query, total: matches.length, truncated: matches.length > options.limit,
    nodes: matches.slice(0, options.limit).map(sortedNode)};
}

function queryConnections(graph, selector, direction, options) {
  const index = indexes(graph), node = resolveNode(graph, selector);
  const edges = (direction === 'callers' ? index.incoming : index.outgoing).get(node.id) || [];
  const selected = options.allRelations ? edges : edges.filter(edge => isProvenDependency(edge, index.nodes));
  return {command: direction, node: sortedNode(node), total: selected.length,
    truncated: selected.length > options.limit,
    connections: selected.slice(0, options.limit).map(edge => ({
      edge: edgeSummary(edge), node: sortedNode(index.nodes.get(direction === 'callers' ? edge.from : edge.to))
    }))};
}

function queryFile(graph, file, options) {
  const index = indexes(graph);
  const edges = graph.edges.filter(edge => edge.file === file);
  const nodeIds = new Set();
  for (const edge of edges) { nodeIds.add(edge.from); nodeIds.add(edge.to); }
  const inventoryNodes = projectFileNodes(graph).filter(node => node.file === file);
  const sourceNodes = graph.nodes.filter(node => node.file === file);
  const relatedNodes = [...new Map([
    ...[...nodeIds].map(id => index.nodes.get(id)).filter(Boolean),
    ...sourceNodes,
    ...inventoryNodes
  ].map(node => [node.id, node])).values()].sort((a, b) => a.id.localeCompare(b.id));
  const nodesTruncated = relatedNodes.length > options.limit;
  const edgesTruncated = edges.length > options.limit;
  return {command: 'file', file, totalEdges: edges.length, totalNodes: relatedNodes.length,
    inventoryOnly: inventoryNodes.length > 0 && !edges.length,
    nodesTruncated, edgesTruncated, truncated: nodesTruncated || edgesTruncated,
    nodes: relatedNodes.slice(0, options.limit).map(sortedNode),
    edges: edges.slice(0, options.limit).map(edgeSummary)};
}

// Relation-aware impact. A path is only as certain as its weakest relation.
const IMPACT_RANK = {potential: 1, contract: 2, proven: 3}; const IMPACT_CATEGORY = ['', 'potential', 'contract', 'proven']; const isContract = edge => (edge.type === 'READS' || edge.type === 'WRITES') && edge.confidence === 'explicit-data-contract'; const edgeKey = edge => [edge.type, edge.from, edge.to, edge.file || '', edge.line ?? '', edge.column ?? '', edge.start ?? '', edge.end ?? ''].join('|'); const byEdge = (a, b) => edgeKey(a).localeCompare(edgeKey(b));  // Rule for walking one relation backwards from a changed node to what uses it.
function reverseRule(edge, node, isTarget, index) {   if ((edge.type === 'CALL' || edge.type === 'CALLBACK') && isProvenDependency(edge, index.nodes)) {     return {rank: IMPACT_RANK.proven, reason: edge.type === 'CALL'       ? 'statically resolved call'       : 'static callback registration: the platform or UI invokes the target; not a code call'};   }   if (!isTarget) return null;   if (edge.type === 'MEMBER_CALL' && node.type === 'MEMBER_EXPRESSION_TARGET') {     return {rank: IMPACT_RANK.potential, reason: 'member expression with this path; the implementation it reaches is unresolved'};   }   if (edge.type === 'DYNAMIC' && node.type === 'DYNAMIC_CALL_SITE') {     return {rank: IMPACT_RANK.potential, reason: 'dynamic call site; the callee is unknown'};   }   if (isContract(edge) && node.type === 'DATA_RESOURCE') {     return {rank: IMPACT_RANK.contract, reason: 'curated data contract ' + edge.type + ' on this resource (function-level evidence)'};   }   if (edge.type === 'CONFIG' && node.type === 'CONFIG_KEY' && edge.confidence === 'static-member-path') {     return {rank: IMPACT_RANK.proven, terminal: true,       reason: 'static CONFIG member path in this file; file-level, not attributed to a function and not a call'};   }   return null; }  function classifyImpact(graph, index, target, maxDepth, limit) {   const findings = new Map();   const best = new Map([[target.id, IMPACT_RANK.proven]]);   const provenNodes = new Set([target.id]);   let frontier = [{id: target.id, rank: IMPACT_RANK.proven, path: [], seen: new Set([target.id])}];    for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {     const next = [];     frontier.sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id));     for (const item of frontier) {       const node = index.nodes.get(item.id), isTarget = item.id === target.id;       const steps = [];       for (const edge of (index.incoming.get(item.id) || []).slice().sort(byEdge)) {         const rule = reverseRule(edge, node, isTarget, index);         if (rule) steps.push({affected: edge.from, edges: [edge], direction: 'dependent', ...rule});       }       // Writer -> resource -> reader, applied once: only to the target and its
      // proven dependents, never to a node that was itself reached through data.
      if (item.rank === IMPACT_RANK.proven) {         for (const write of (index.outgoing.get(item.id) || []).filter(e => e.type === 'WRITES' && isContract(e)).sort(byEdge)) {           for (const read of (index.incoming.get(write.to) || []).filter(e => e.type === 'READS' && isContract(e)).sort(byEdge)) {             steps.push({affected: read.from, edges: [read, write], direction: 'dependent',               rank: isTarget ? IMPACT_RANK.contract : IMPACT_RANK.potential,               reason: isTarget                 ? 'reads a resource that the target writes (curated contracts on both sides)'                 : 'reads a resource written by a dependent; data flow from the target to that write is not established'});           }         }       }       if (isTarget) {         for (const edge of (index.outgoing.get(item.id) || []).slice().sort(byEdge)) {           const reason = edge.type === 'DYNAMIC' ? 'the target makes a dynamic call with an unknown callee'             : edge.type === 'MEMBER_CALL' && edge.resolution === 'unresolved-target-kind'               ? 'the target calls a member expression whose implementation is unresolved'               : edge.type === 'CALLBACK' && !isProvenDependency(edge, index.nodes)                 ? 'the target registers a callback that cannot be resolved statically' : null;           if (reason) steps.push({affected: edge.to, edges: [edge], direction: 'outgoing', rank: IMPACT_RANK.potential, terminal: true, reason});         }       }       for (const step of steps) {         if (item.seen.has(step.affected)) continue;
        // simple paths only
        const rank = Math.min(item.rank, step.rank);         const category = IMPACT_CATEGORY[rank];         const path = [...step.edges, ...item.path];         const connecting = step.edges[0];         const key = [category, step.affected, ...step.edges.map(edgeKey)].join('~');         if (!findings.has(key)) {           findings.set(key, {category, source: target.id, affected: step.affected, relation: connecting.type,             confidence: connecting.confidence ?? null, direction: step.direction, depth,             path: path.map(edgeSummary),             evidence: {file: connecting.file ?? null, line: connecting.line ?? null, column: connecting.column ?? null,               start: connecting.start ?? null, end: connecting.end ?? null, text: connecting.evidence ?? null},             reason: rank < step.rank ? step.reason + '; reached through a ' + IMPACT_CATEGORY[item.rank] + ' relation' : step.reason});         }         if (step.terminal || (best.get(step.affected) || 0) >= rank) continue;         best.set(step.affected, rank);         if (rank === IMPACT_RANK.proven) provenNodes.add(step.affected);         next.push({id: step.affected, rank, path, seen: new Set([...item.seen, step.affected])});       }     }     frontier = next;   }    // Relations pointing at the proven set that cannot be used as evidence.
  if (maxDepth > 0) {     for (const id of [...provenNodes].sort()) {       for (const edge of (index.incoming.get(id) || []).slice().sort(byEdge)) {         if (reverseRule(edge, index.nodes.get(id), id === target.id, index) ||             (isContract(edge) && edge.type === 'WRITES')) continue;         const reason = edge.type === 'TESTS' ? 'test name mention is not execution evidence'           : edge.type === 'CALL' ? 'CALL without a proven confidence'           : edge.type === 'CALLBACK' ? 'callback registration without a statically resolved target'           : edge.type === 'READS' || edge.type === 'WRITES' ? 'data relation without an explicit contract'           : 'no propagation rule for ' + edge.type + ' into a ' + index.nodes.get(id).type;         findings.set(['excluded', edgeKey(edge)].join('~'), {category: 'excluded', source: target.id, affected: edge.from,           relation: edge.type, confidence: edge.confidence ?? null, direction: 'dependent', depth: null,           path: [edgeSummary(edge)],           evidence: {file: edge.file ?? null, line: edge.line ?? null, column: edge.column ?? null,             start: edge.start ?? null, end: edge.end ?? null, text: edge.evidence ?? null},           reason});       }     }   }    const text = f => [f.affected, f.relation, f.evidence.file || '', String(f.evidence.line ?? '').padStart(8, '0'),     String(f.evidence.start ?? '').padStart(10, '0'), f.path.map(edgeKey).join('~')].join('|');   const section = category => {     const items = [...findings.values()].filter(f => f.category === category)       .sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0) || text(a).localeCompare(text(b)));     return {total: items.length, affectedNodes: new Set(items.map(f => f.affected)).size,       truncated: items.length > limit, items: items.slice(0, limit)};   };   return {proven: section('proven'), contract: section('contract'),     potential: section('potential'), excluded: section('excluded')}; }  function queryImpact(graph, selector, options) {
  const index = indexes(graph), target = resolveNode(graph, selector);
  const visited = new Map([[target.id, {depth: 0, path: []}]]);
  let frontier = [target.id];
  const layers = [];
  for (let depth = 1; depth <= options.depth && frontier.length; depth++) {
    const next = [];
    const layer = [];
    for (const id of frontier) {
      for (const edge of index.incoming.get(id) || []) {
        if (!isProvenDependency(edge, index.nodes) || visited.has(edge.from)) continue;
        const pathToTarget = [edge, ...visited.get(id).path];
        visited.set(edge.from, {depth, path: pathToTarget});
        next.push(edge.from);
        layer.push({node: sortedNode(index.nodes.get(edge.from)), path: pathToTarget.map(edgeSummary)});
      }
    }
    layer.sort((a, b) => a.node.id.localeCompare(b.node.id));
    layers.push({depth, count: layer.length, items: layer.slice(0, options.limit)});
    frontier = next;
  }
  const impacted = [...visited.entries()].map(([id, info]) => ({
    node: index.nodes.get(id), depth: info.depth,
    impactPath: info.path.map(edgeSummary)
  }));
  const resources = [], fileConfig = [], testHints = [], uncertain = [];
  for (const {node, depth, impactPath} of impacted) {
    for (const edge of index.outgoing.get(node.id) || []) {
      if (edge.type === 'READS' || edge.type === 'WRITES') {
        resources.push({owner: sortedNode(node), depth, impactPath, edge: edgeSummary(edge), resource: sortedNode(index.nodes.get(edge.to))});
      }
      if (edge.type === 'DYNAMIC' ||
          (edge.type === 'CALLBACK' && !isProvenDependency(edge, index.nodes)) ||
          (edge.type === 'MEMBER_CALL' && edge.resolution === 'unresolved-target-kind')) {
        uncertain.push({owner: sortedNode(node), depth, impactPath, edge: edgeSummary(edge)});
      }
    }
    if (node.file) {
      const fileNode = index.nodes.get('file:' + node.file);
      if (fileNode) {
        for (const edge of index.outgoing.get(fileNode.id) || []) {
          if (edge.type === 'CONFIG') {
            fileConfig.push({owner: sortedNode(fileNode), impactedNode: sortedNode(node), depth, impactPath,
              scope: 'file-level', edge: edgeSummary(edge), config: sortedNode(index.nodes.get(edge.to))});
          }
        }
      }
    }
    for (const edge of index.incoming.get(node.id) || []) {
      if (edge.type === 'TESTS') {
        testHints.push({testedNode: sortedNode(node), test: sortedNode(index.nodes.get(edge.from)),
          depth, impactPath, edge: edgeSummary(edge), evidenceKind: edge.confidence || 'unspecified'});
      }
    }
  }
  const byKey = items => {
    const seen = new Set();
    return items.filter(item => {
      const key = [item.edge.from, item.edge.to, item.edge.type, item.edge.file || '',
        item.edge.line ?? '', item.edge.column ?? '', item.edge.start ?? '', item.edge.end ?? ''].join('|');
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).sort((a, b) => a.owner?.id?.localeCompare(b.owner?.id || '') ||
      a.testedNode?.id?.localeCompare(b.testedNode?.id || '') ||
      a.edge.type.localeCompare(b.edge.type) || (a.edge.file || '').localeCompare(b.edge.file || '') ||
      (a.edge.line || 0) - (b.edge.line || 0));
  };
  const bounded = items => ({total: items.length, truncated: items.length > options.limit,
    items: items.slice(0, options.limit)});
  const total = [...visited.keys()].length - 1;
  const subsystemGroups = new Map();
  for (const {node, depth, impactPath} of impacted) {
    const name = node.subsystem || 'unknown';
    if (!subsystemGroups.has(name)) subsystemGroups.set(name, {subsystem: name, count: 0, nodes: []});
    const group = subsystemGroups.get(name);
    group.count++;
    group.nodes.push({id: node.id, label: node.label, depth, impactPath});
  }
  const subsystems = [...subsystemGroups.values()].sort((a, b) => a.subsystem.localeCompare(b.subsystem))
    .map(group => ({...group, nodes: group.nodes.sort((a, b) => a.id.localeCompare(b.id)).slice(0, options.limit),
      truncated: group.nodes.length > options.limit}));
  return {command: 'impact', target: sortedNode(target),
    traversal: 'reverse proven CALL/CALLBACK dependencies',
    maxDepth: options.depth, totalDependents: total, dependentsTruncated: total > options.limit,
    layers: layers.map(layer => ({depth: layer.depth, count: layer.count,
      truncated: layer.count > options.limit, items: layer.items.slice(0, options.limit)})),
    subsystems: {total: subsystems.length, items: subsystems.slice(0, options.limit), truncated: subsystems.length > options.limit},
    resources: bounded(byKey(resources)),
    fileConfig: {...bounded(byKey(fileConfig)), scope: 'file-level; not proof of per-symbol access'},
    testHints: bounded(byKey(testHints)), uncertain: bounded(byKey(uncertain)),
    classification: classifyImpact(graph, index, target, options.depth, options.limit),
    // Nothing links these to a target, so an empty result never proves independence.
    blindSpots: {dynamicCallSites: graph.edges.filter(edge => edge.type === 'DYNAMIC').length,
      unresolvedMemberCalls: graph.edges.filter(edge => edge.type === 'MEMBER_CALL' && edge.resolution === 'unresolved-target-kind').length}};
}

function queryContext(graph, selector, options) {
  const node = resolveNode(graph, selector);
  const incoming = queryConnections(graph, node.id, 'callers', options);
  const outgoing = queryConnections(graph, node.id, 'callees', options);
  const impact = queryImpact(graph, node.id, options);
  const result = {
    command: 'context', mode: options.mode, node: sortedNode(node),
    direct: {callers: incoming.connections, callees: outgoing.connections},
    counts: {callers: incoming.total, callees: outgoing.total,
      dependents: impact.totalDependents, resources: impact.resources.total,
      fileConfig: impact.fileConfig.total, testHints: impact.testHints.total,
      uncertain: impact.uncertain.total,
      impact: Object.fromEntries(Object.entries(impact.classification).map(([name, value]) => [name, value.total]))},
    bounds: {limit: options.limit, depth: options.depth}
  };
  if (options.mode === 'full') result.impact = impact;
  else result.impactSummary = {
    layers: impact.layers.map(layer => ({depth: layer.depth, count: layer.count})),
    resourceCount: impact.resources.total, configCount: impact.fileConfig.total,
    testHintCount: impact.testHints.total, uncertainCount: impact.uncertain.total
  };
  return result;
}

function queryPath(graph, fromSelector, toSelector, options) {
  const index = indexes(graph), start = resolveNode(graph, fromSelector), goal = resolveNode(graph, toSelector);
  const maxDepth = options.depth ?? MAX_DEPTH;
  const queue = [start.id], previous = new Map([[start.id, null]]);
  const depths = new Map([[start.id, 0]]);
  let depthLimited = false;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor];
    if (id === goal.id) break;
    const depth = depths.get(id);
    const outgoing = index.outgoing.get(id) || [];
    const eligible = outgoing.filter(edge =>
      options.allRelations ? ALL_RELATION_TYPES.has(edge.type) : isProvenDependency(edge, index.nodes));
    if (depth >= maxDepth) {
      if (eligible.some(edge => !previous.has(edge.to))) depthLimited = true;
      continue;
    }
    for (const edge of eligible) {
      if (previous.has(edge.to)) continue;
      previous.set(edge.to, {id, edge});
      depths.set(edge.to, depth + 1);
      queue.push(edge.to);
    }
  }
  if (!previous.has(goal.id)) return {command: 'path', from: sortedNode(start), to: sortedNode(goal),
    found: false, path: [], maxDepth, depthLimited, searchComplete: !depthLimited,
    reason: depthLimited ? 'depth-limit' : 'no-path'};
  const path = [];
  let cursor = goal.id;
  while (previous.get(cursor)) {
    const step = previous.get(cursor);
    path.unshift(edgeSummary(step.edge));
    cursor = step.id;
  }
  return {command: 'path', from: sortedNode(start), to: sortedNode(goal), found: true,
    length: path.length, maxDepth, depthLimited: false, searchComplete: true,
    path: path.slice(0, options.limit), truncated: path.length > options.limit};
}

function queryCycles(graph, options) {
  const index = indexes(graph);
  const ids = graph.nodes.filter(node => node.type === 'GLOBAL_SYMBOL' || node.type === 'FUNCTION_SCOPE')
    .map(node => node.id).sort();
  let nextIndex = 0;
  const stack = [], onStack = new Set(), number = new Map(), low = new Map(), components = [];
  function visit(id) {
    number.set(id, nextIndex); low.set(id, nextIndex); nextIndex++;
    stack.push(id); onStack.add(id);
    for (const edge of index.outgoing.get(id) || []) {
      if (edge.type !== 'CALL' || !isProvenDependency(edge, index.nodes) || !index.nodes.has(edge.to)) continue;
      if (!number.has(edge.to)) { visit(edge.to); low.set(id, Math.min(low.get(id), low.get(edge.to))); }
      else if (onStack.has(edge.to)) low.set(id, Math.min(low.get(id), number.get(edge.to)));
    }
    if (low.get(id) === number.get(id)) {
      const component = [];
      let item;
      do { item = stack.pop(); onStack.delete(item); component.push(item); } while (item !== id);
      if (component.length > 1 || (index.outgoing.get(id) || []).some(edge => edge.type === 'CALL' && edge.to === id)) {
        components.push(component.sort());
      }
    }
  }
  for (const id of ids) if (!number.has(id)) visit(id);
  components.sort((a, b) => a[0].localeCompare(b[0]));
  return {command: 'cycles', relation: 'proven CALL only', total: components.length,
    truncated: components.length > options.limit,
    cycles: components.slice(0, options.limit).map(component => ({
      nodes: component.map(id => sortedNode(index.nodes.get(id))),
      internalEdges: graph.edges.filter(edge => edge.type === 'CALL' &&
        component.includes(edge.from) && component.includes(edge.to) &&
        isProvenDependency(edge, index.nodes)).map(edgeSummary)
    }))};
}

function runQuery(graph, command, positional, options) {
  switch (command) {
    case 'search':
      if (!positional[0]) throw new Error('search requires a query.');
      return querySearch(graph, positional.join(' '), options);
    case 'callers':
    case 'callees':
      if (!positional[0]) throw new Error(command + ' requires a node ID or unique label.');
      return queryConnections(graph, positional[0], command, options);
    case 'file':
      if (!positional[0]) throw new Error('file requires a repository-relative path.');
      return queryFile(graph, positional[0], options);
    case 'impact':
      if (!positional[0]) throw new Error('impact requires a node ID or unique label.');
      return queryImpact(graph, positional[0], options);
    case 'context':
      if (!positional[0]) throw new Error('context requires a node ID or unique label.');
      return queryContext(graph, positional[0], options);
    case 'path':
      if (positional.length < 2) throw new Error('path requires a from selector and a to selector.');
      return queryPath(graph, positional[0], positional[1], options);
    case 'cycles':
      return queryCycles(graph, options);
    default:
      throw new Error('Unknown command "' + command + '". Run graph-query help.');
  }
}

function renderText(result) {
  const lines = ['Command: ' + result.command];
  if (result.target) lines.push('Target: ' + result.target.id + ' (' + result.target.label + ')');
  if (result.node) lines.push('Node: ' + result.node.id + ' (' + result.node.label + ')');
  if (result.total !== undefined) lines.push('Total: ' + result.total);
  if (result.totalDependents !== undefined) lines.push('Dependents: ' + result.totalDependents);
  if (result.found !== undefined) lines.push('Found: ' + result.found);
  const rows = result.nodes || result.connections || result.edges || result.cycles || [];
  for (const item of rows) {
    if (item.node) lines.push('- ' + item.node.id + ' [' + item.edge.type + '] ' + (item.edge.file || '') + ':' + (item.edge.line || ''));
    else if (item.id) lines.push('- ' + item.id + ' ' + (item.label || ''));
    else lines.push('- ' + JSON.stringify(item));
  }
  if (result.layers) for (const layer of result.layers) lines.push('Depth ' + layer.depth + ': ' + layer.count + ' dependents');
  if (result.uncertain) lines.push('Uncertain relations requiring review: ' + result.uncertain.total);
  if (result.classification) {
    lines.push('Impact findings: ' + Object.entries(result.classification).map(([name, value]) => name + ' ' + value.total).join(', '));
    for (const name of ['proven', 'contract', 'potential']) {
      for (const item of result.classification[name].items) lines.push('- [' + name + '] ' + item.affected + ' ' + item.relation + ' ' + (item.evidence.file || '') + ':' + (item.evidence.line || ''));
    }
  }
  if (result.path) for (const edge of result.path) lines.push('- ' + edge.from + ' --' + edge.type + '--> ' + edge.to);
  if (result.truncated) lines.push('Output truncated by --limit.');
  return lines.join('\n') + '\n';
}

function usage() {
  return [
    'Usage: node tools/graph-query.cjs <command> [arguments] [options]',
    '',
    'Commands:',
    '  search <text>          Find nodes by ID, label, file, subsystem or type',
    '  callers <node>         Find proven incoming CALL/CALLBACK dependencies',
    '  callees <node>         Find proven outgoing CALL/CALLBACK dependencies',
    '  file <path>            Show graph nodes and edges originating in a source file',
    '  impact <node>          Find proven dependents, data/config effects, test hints and uncertainty',
    '  context <node>         Build bounded AI-agent context (--mode summary|full)',
    '  path <from> <to>       Find a directed dependency path',
    '  cycles                 Find strongly connected components of proven CALL edges',
    '',
    'Options:',
    '  --format json|text     Output format (default: json)',
    '  --limit N              Maximum displayed items, 1..' + MAX_LIMIT,
    '  --depth N              Impact/path depth, 0..' + MAX_DEPTH,
    '  --mode summary|full     Agent context detail level (default: summary)',
    '  --all-relations        Include non-CALL/CALLBACK relations in path/connection queries',
    '',
    'Selectors accept an exact node ID or a unique label. Use search first when uncertain.'
  ].join('\n');
}

function main(argv = process.argv.slice(2)) {
  try {
    if (!argv.length || argv[0] === 'help' || argv[0] === '--help') {
      process.stdout.write(usage() + '\n'); return;
    }
    const command = argv[0];
    const {positional, options} = parseOptions(argv.slice(1));
    const graph = loadGraph();
    const result = runQuery(graph, command, positional, options);
    process.stdout.write(options.format === 'text' ? renderText(result) : JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    process.stderr.write('graph-query: ' + error.message + '\n');
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = {loadGraph, validateGraph, indexes, projectFileNodes, resolveNode, parseOptions, isProvenDependency, querySearch, queryConnections, queryFile, queryImpact, queryContext, queryPath, queryCycles, runQuery, renderText, MAX_LIMIT, MAX_DEPTH};
