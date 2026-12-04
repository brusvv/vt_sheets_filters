'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {allocateBoundaryPorts} = require('../tools/two-level-boundary-ports.cjs');

function fixture() {
  const graph = {
    nodes: [
      {id: 'a1', subsystem: 'alpha'}, {id: 'a2', subsystem: 'alpha'},
      {id: 'b1', subsystem: 'beta'}, {id: 'b2', subsystem: 'beta'},
      {id: 'g1', subsystem: 'gamma'}
    ],
    edges: [
      {from: 'a1', to: 'b1', type: 'CALL', line: 1},
      {from: 'a2', to: 'b2', type: 'CALL', line: 2},
      {from: 'b1', to: 'a2', type: 'CALL', line: 3},
      {from: 'a1', to: 'g1', type: 'CONFIG', line: 4},
      {from: 'b2', to: 'g1', type: 'MEMBER_CALL', line: 5}
    ]
  };
  const placement = {
    nodes: [
      {id: 'a1', x: 20, y: 40, width: 40, height: 20},
      {id: 'a2', x: 20, y: 80, width: 40, height: 20},
      {id: 'b1', x: 220, y: 40, width: 40, height: 20},
      {id: 'b2', x: 220, y: 80, width: 40, height: 20},
      {id: 'g1', x: 120, y: 240, width: 40, height: 20}
    ],
    subsystemContainers: [
      {subsystem: 'alpha', x: 0, y: 0, width: 100, height: 140},
      {subsystem: 'beta', x: 200, y: 0, width: 100, height: 140},
      {subsystem: 'gamma', x: 100, y: 200, width: 100, height: 100}
    ]
  };
  return {graph, placement};
}

test('boundary ports allocate one source and target port per cross-subsystem edge', () => {
  const {graph, placement} = fixture();
  const result = allocateBoundaryPorts(graph, placement);
  assert.equal(result.metrics.crossSubsystemEdges, 5);
  assert.equal(result.metrics.sourcePorts, 5);
  assert.equal(result.metrics.targetPorts, 5);
  assert.equal(result.ports.length, 10);
  assert.equal(new Set(result.ports.filter(p => p.role === 'source').map(p => p.edgeRef)).size, 5);
  assert.equal(new Set(result.ports.filter(p => p.role === 'target').map(p => p.edgeRef)).size, 5);
  assert.equal(result.completeOriginalEdgeRouting, false);
});

test('port allocation is deterministic and assigns ports to the facing container sides', () => {
  const {graph, placement} = fixture();
  const first = allocateBoundaryPorts(graph, placement);
  assert.deepEqual(first, allocateBoundaryPorts(graph, placement));
  const byIndex = new Map(graph.edges.map((edge, index) => [index, edge]));
  for (const port of first.ports) {
    const edge = byIndex.get(port.originalIndex);
    if (port.role === 'source' && edge.to === 'b1') assert.equal(port.side, 'right');
    if (port.role === 'target' && edge.from === 'a1' && edge.to === 'b1') assert.equal(port.side, 'left');
    if (port.role === 'source' && edge.to === 'g1') assert.equal(port.side, 'bottom');
    assert.ok(Number.isFinite(port.x) && Number.isFinite(port.y));
  }
});

test('ports lie on the requested subsystem boundary and expose side congestion', () => {
  const {graph, placement} = fixture();
  const result = allocateBoundaryPorts(graph, placement, {minSpacing: 100});
  for (const port of result.ports) {
    const box = placement.subsystemContainers.find(item => item.subsystem === port.subsystem);
    if (port.side === 'left') assert.equal(port.x, box.x);
    if (port.side === 'right') assert.equal(port.x, box.x + box.width);
    if (port.side === 'top') assert.equal(port.y, box.y);
    if (port.side === 'bottom') assert.equal(port.y, box.y + box.height);
  }
  assert.ok(result.metrics.congestedSideGroups > 0);
});

test('boundary allocation fails closed for incomplete placement inventory', () => {
  const {graph, placement} = fixture();
  assert.throws(() => allocateBoundaryPorts(graph, {...placement, nodes: []}), /node inventory/);
  assert.throws(() => allocateBoundaryPorts(graph, {...placement, subsystemContainers: []}), /container inventory/);
});

test('boundary allocation rejects coincident subsystem containers', () => {
  const {graph, placement} = fixture();
  const overlapping = {
    ...placement,
    subsystemContainers: placement.subsystemContainers.map(box => ({...box, x: 0, y: 0}))
  };
  assert.throws(() => allocateBoundaryPorts(graph, overlapping), /coincident subsystem containers/);
});
