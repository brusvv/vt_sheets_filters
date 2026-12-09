'use strict';

/**
 * Lossless decomposition for the experimental two-level graph router.
 * Bundles are layout hints only; each original edge retains its own reference.
 */
function stableEdgeKey(edge) {
  return [edge.from, edge.to, edge.type, edge.file || '', edge.line ?? '',
    edge.column ?? '', edge.start ?? '', edge.end ?? ''].join('\u0000');
}

function buildTwoLevelRoutingPlan(graph) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new TypeError('graph must contain nodes[] and edges[]');
  }
  const nodeById = new Map();
  const groups = new Map();
  for (const node of graph.nodes) {
    if (!node || typeof node.id !== 'string' || !node.id) throw new Error('node id is required');
    if (nodeById.has(node.id)) throw new Error('duplicate node id: ' + node.id);
    nodeById.set(node.id, node);
    const subsystem = node.subsystem || 'unknown';
    if (!groups.has(subsystem)) groups.set(subsystem, []);
    groups.get(subsystem).push(node.id);
  }

  const internalEdges = [];
  const bundleMap = new Map();
  const edgeRefs = new Set();
  graph.edges.forEach((edge, originalIndex) => {
    if (!edge || !nodeById.has(edge.from) || !nodeById.has(edge.to)) {
      throw new Error('edge ' + originalIndex + ' references a missing endpoint');
    }
    const fromSubsystem = nodeById.get(edge.from).subsystem || 'unknown';
    const toSubsystem = nodeById.get(edge.to).subsystem || 'unknown';
    const edgeRef = 'edge:' + encodeURIComponent(stableEdgeKey(edge));
    if (edgeRefs.has(edgeRef)) throw new Error('duplicate stable edge identity at index ' + originalIndex);
    edgeRefs.add(edgeRef);
    const entry = {edgeRef, originalIndex, edge};

    if (fromSubsystem === toSubsystem) {
      internalEdges.push({...entry, subsystem: fromSubsystem});
      return;
    }
    const bundleKey = JSON.stringify([fromSubsystem, toSubsystem, edge.type || 'UNKNOWN']);
    if (!bundleMap.has(bundleKey)) bundleMap.set(bundleKey, {
      key: bundleKey,
      id: 'bundle:' + [fromSubsystem, toSubsystem, edge.type || 'UNKNOWN']
        .map(value => encodeURIComponent(value)).join(':'),
      fromSubsystem, toSubsystem, type: edge.type || 'UNKNOWN', edges: []
    });
    bundleMap.get(bundleKey).edges.push(entry);
  });

  const sortedGroups = [...groups].sort(([a], [b]) => a.localeCompare(b));
  const bundles = [...bundleMap.values()].sort((a, b) => a.key.localeCompare(b.key)).map(bundle => ({
    id: bundle.id,
    fromSubsystem: bundle.fromSubsystem,
    toSubsystem: bundle.toSubsystem,
    type: bundle.type,
    edges: bundle.edges.sort((a, b) => stableEdgeKey(a.edge).localeCompare(stableEdgeKey(b.edge)))
  }));
  internalEdges.sort((a, b) => stableEdgeKey(a.edge).localeCompare(stableEdgeKey(b.edge)));

  const inventoryRefs = [
    ...internalEdges.map(item => item.edgeRef),
    ...bundles.flatMap(bundle => bundle.edges.map(item => item.edgeRef))
  ];
  if (inventoryRefs.length !== graph.edges.length || new Set(inventoryRefs).size !== graph.edges.length) {
    throw new Error('two-level decomposition did not preserve the original edge inventory');
  }

  return {
    schemaVersion: 1,
    groups: sortedGroups.map(([subsystem, nodeIds]) => ({
      id: 'subsystem:' + encodeURIComponent(subsystem),
      subsystem,
      nodeIds: nodeIds.slice().sort()
    })),
    internalEdges,
    bundles,
    inventory: {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      internalEdges: internalEdges.length,
      crossSubsystemEdges: graph.edges.length - internalEdges.length,
      bundles: bundles.length,
      directedSubsystemPairs: new Set(bundles.map(bundle =>
        JSON.stringify([bundle.fromSubsystem, bundle.toSubsystem])
      )).size,
      routedEdgeRefs: inventoryRefs.length,
      uniqueRoutedEdgeRefs: new Set(inventoryRefs).size
    }
  };
}

module.exports = {buildTwoLevelRoutingPlan, stableEdgeKey};

if (require.main === module) {
  const fs = require('node:fs');
  const path = require('node:path');
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const plan = buildTwoLevelRoutingPlan(JSON.parse(fs.readFileSync(graphPath, 'utf8')));
  console.log(JSON.stringify({
    ...plan.inventory,
    largestBundle: Math.max(0, ...plan.bundles.map(bundle => bundle.edges.length)),
    largestBundles: plan.bundles.slice().sort((a, b) => b.edges.length - a.edges.length).slice(0, 10)
      .map(bundle => ({from: bundle.fromSubsystem, to: bundle.toSubsystem,
        type: bundle.type, edges: bundle.edges.length}))
  }, null, 2));
}
