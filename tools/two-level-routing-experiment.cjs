'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ELK = require('elkjs');
const {layoutTwoLevelSubsystems} = require('./two-level-subsystem-layout.cjs');
const {allocateBoundaryPorts} = require('./two-level-boundary-ports.cjs');

async function runTwoLevelPlacementAndPorts(graph, elk, options = {}) {
  const started = Date.now();
  const placement = await layoutTwoLevelSubsystems(graph, elk);
  const ports = allocateBoundaryPorts(graph, placement, options);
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
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  runTwoLevelPlacementAndPorts(graph, new ELK({algorithms: ['layered']})).then(result => {
    console.log(JSON.stringify(result, null, 2));
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
