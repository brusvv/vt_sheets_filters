'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {layoutTwoLevelSubsystems} = require('./two-level-subsystem-layout.cjs');
const {allocateBoundaryPorts} = require('./two-level-boundary-ports.cjs');
const {buildTwoLevelRoutingPlan} = require('./two-level-routing-plan.cjs');

async function runTwoLevelPlacementAndPorts(graph, elk, options = {}) {
  const started = Date.now();
  const plan = buildTwoLevelRoutingPlan(graph);
  const placement = await layoutTwoLevelSubsystems(graph, elk);
  const ports = allocateBoundaryPorts(graph, placement, options);
  if (placement.metrics.nodes !== plan.inventory.nodes ||
      placement.metrics.internalEdgesRouted !== plan.inventory.internalEdges) {
    throw new Error('two-level placement did not preserve all nodes and internal routes');
  }
  if (ports.metrics.sourcePorts !== plan.inventory.crossSubsystemEdges ||
      ports.metrics.targetPorts !== plan.inventory.crossSubsystemEdges) {
    throw new Error('boundary port inventory does not cover every original cross-subsystem edge');
  }
  if (ports.metrics.congestedSideGroups !== 0 ||
      ports.metrics.minimumSpacing === null || ports.metrics.minimumSpacing < 6 - 1e-9) {
    throw new Error('boundary port allocation failed the minimum spacing gate');
  }
  return {
    schemaVersion: 1,
    experiment: 'two-level-subsystem-placement-and-boundary-ports',
    completeOriginalEdgeRouting: false,
    placement: placement.metrics,
    boundaryPorts: ports.metrics,
    elapsedMs: Date.now() - started
  };
}

module.exports = {runTwoLevelPlacementAndPorts};

if (require.main === module) {
  const ELK = require('elkjs');
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  runTwoLevelPlacementAndPorts(graph, new ELK({algorithms: ['layered']})).then(result => {
    console.log(JSON.stringify(result, null, 2));
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
