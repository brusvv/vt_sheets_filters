'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {layoutTwoLevelSubsystems} = require('./two-level-subsystem-layout.cjs');
const {allocateBoundaryPorts} = require('./two-level-boundary-ports.cjs');
const {buildInnerPortalProxies, validateInnerPortalConnectors} = require('./two-level-portal-proxies.cjs');
const {analyzeOuterProxyCorridors, evaluateAlternateSideAssignments} = require('./two-level-outer-proxy-corridors.cjs');
const {buildTwoLevelRoutingPlan} = require('./two-level-routing-plan.cjs');

async function runPortalProxyPlacementSmoke(graph, elk, options = {}) {
  const started = Date.now();
  // Module dependencies are represented in the graph for AI impact analysis,
  // but the experimental port router is scoped to the pre-existing symbol/data
  // graph. Keep this diagnostic's geometry baseline stable and explicit.
  const moduleNodeIds = new Set(graph.nodes.filter(node => node.type === 'MODULE_FILE').map(node => node.id));
  const routingGraph = {
    ...graph,
    nodes: graph.nodes.filter(node => !moduleNodeIds.has(node.id)),
    edges: graph.edges.filter(edge => edge.type !== 'MODULE_IMPORTS' &&
      !moduleNodeIds.has(edge.from) && !moduleNodeIds.has(edge.to))
  };
  const plan = buildTwoLevelRoutingPlan(routingGraph);
  const placement = await layoutTwoLevelSubsystems(routingGraph, elk);
  const allocation = allocateBoundaryPorts(routingGraph, placement, options);
  const proxyResult = buildInnerPortalProxies(placement, allocation.ports, options);
  const connectorValidation = validateInnerPortalConnectors(
    placement, allocation.ports, proxyResult.proxies, options
  );
  const outerProxyDiagnostic = analyzeOuterProxyCorridors(
    placement, allocation.ports, options
  );
  const compactProxySize = options.compactProxySize ?? 3.5;
  const compactOuterProxyDiagnostic = analyzeOuterProxyCorridors(
    placement, allocation.ports, {...options, proxySize: compactProxySize}
  );
  const bootstrapExitAlternatives = evaluateAlternateSideAssignments(
    placement, allocation.ports,
    {subsystem: 'bootstrap', neighborSubsystem: 'member-expression', currentSide: 'top'},
    {...options, proxySize: compactProxySize}
  );
  if (proxyResult.metrics.proxies !== plan.inventory.crossSubsystemEdges * 2) {
    throw new Error('inner proxy inventory does not contain one proxy per original edge endpoint');
  }
  if (proxyResult.metrics.nodeProxyOverlapPairs !== 0 ||
      proxyResult.metrics.proxyOverlapPairs !== 0) {
    throw new Error('inner proxy placement has node or proxy collisions');
  }
  return {
    schemaVersion: 1,
    experiment: 'real-graph-inner-and-outer-portal-proxy-placement-diagnostic',
    completeOriginalEdgeRouting: false,
    graph: plan.inventory,
    placement: placement.metrics,
    boundaryPorts: allocation.metrics,
    proxies: proxyResult.metrics,
    portalConnectors: connectorValidation,
    outerProxyCorridors: {
      diagnosticOnly: true,
      metrics: outerProxyDiagnostic.metrics,
      proxyContainerCollisionsByPair: outerProxyDiagnostic.proxyContainerCollisionsByPair,
      proxyContainerCollisionDetailsByPair: outerProxyDiagnostic.proxyContainerCollisionDetailsByPair,
      corridorsBySubsystemPair: outerProxyDiagnostic.corridorsBySubsystemPair
    },
    compactOuterProxyCandidate: {
      proxySize: compactProxySize,
      metrics: compactOuterProxyDiagnostic.metrics,
      proxyContainerCollisionsByPair: compactOuterProxyDiagnostic.proxyContainerCollisionsByPair
    },
    bootstrapExitAlternatives,
    elapsedMs: Date.now() - started
  };
}

module.exports = {runPortalProxyPlacementSmoke};

if (require.main === module) {
  const ELK = require('elkjs');
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  runPortalProxyPlacementSmoke(graph, new ELK({algorithms: ['layered']})).then(result => {
    console.log(JSON.stringify(result, null, 2));
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
