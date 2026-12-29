'use strict';
// Geometry and layout time of the Focus view over every node of graph.json.
// Usage: node tools/measure-focus-geometry.cjs [module-or-html]
const {analyze, focusEdges} = require('../tests/helpers/segmentGeometry.cjs');
const loadFocusLayout = require('../tests/helpers/loadFocusLayout.cjs');
const graph = require('../analysis/graph.json');

const {build} = loadFocusLayout(process.argv[2]);
const types = new Set(Object.keys(graph.counts.byType));
const total = {nodes: graph.nodes.length};
let worst = {crossingPoints: 0};
for (const node of graph.nodes) {
  const layout = build(graph, node.id, types, 'both');
  const r = analyze(focusEdges(layout), layout.cards);
  for (const [k, v] of Object.entries(r)) total[k] = (total[k] || 0) + v;
  total.nodesWithCrossings = (total.nodesWithCrossings || 0) + (r.crossingPoints > 0 ? 1 : 0);
  if (r.crossingPoints > worst.crossingPoints) worst = {id: node.id, crossingPoints: r.crossingPoints};
}
const times = Array.from({length: 5}, () => {
  const start = performance.now();
  for (const node of graph.nodes) build(graph, node.id, types, 'both');
  return (performance.now() - start) / graph.nodes.length;
}).sort((a, b) => a - b);
console.log(JSON.stringify({...total, worst, layoutMsPerNode: {median: +times[2].toFixed(3), min: +times[0].toFixed(3), max: +times[4].toFixed(3)}}));
