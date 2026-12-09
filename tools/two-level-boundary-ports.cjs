'use strict';

const {buildTwoLevelRoutingPlan, stableEdgeKey} = require('./two-level-routing-plan.cjs');

const DEFAULT_INSET = 12;
const DEFAULT_MIN_SPACING = 6;

function center(rect) {
  return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
}

function facingSide(fromRect, toRect) {
  const a = center(fromRect);
  const b = center(toRect);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) {
    throw new Error('cannot allocate ports between coincident subsystem containers');
  }
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

function portCoordinate(rect, side, index, count, inset) {
  if (side === 'left' || side === 'right') {
    const span = Math.max(0, rect.height - inset * 2);
    return {
      x: side === 'left' ? rect.x : rect.x + rect.width,
      y: rect.y + inset + span * (index + 1) / (count + 1)
    };
  }
  const span = Math.max(0, rect.width - inset * 2);
  return {
    x: rect.x + inset + span * (index + 1) / (count + 1),
    y: side === 'top' ? rect.y : rect.y + rect.height
  };
}

function allocateBoundaryPorts(graph, placement, options = {}) {
  const inset = options.inset ?? DEFAULT_INSET;
  const minSpacing = options.minSpacing ?? DEFAULT_MIN_SPACING;
  if (!Number.isFinite(inset) || inset < 0) throw new RangeError('inset must be a non-negative finite number');
  if (!Number.isFinite(minSpacing) || minSpacing <= 0) throw new RangeError('minSpacing must be a positive finite number');
  if (!placement || !Array.isArray(placement.nodes) || !Array.isArray(placement.subsystemContainers)) {
    throw new TypeError('placement must contain nodes[] and subsystemContainers[]');
  }

  const plan = buildTwoLevelRoutingPlan(graph);
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  const placedNodeById = new Map(placement.nodes.map(node => [node.id, node]));
  if (placedNodeById.size !== graph.nodes.length || graph.nodes.some(node => !placedNodeById.has(node.id))) {
    throw new Error('placement node inventory does not match graph');
  }
  const containerBySubsystem = new Map(placement.subsystemContainers.map(box => [box.subsystem, box]));
  if (containerBySubsystem.size !== plan.groups.length || plan.groups.some(group => !containerBySubsystem.has(group.subsystem))) {
    throw new Error('placement subsystem container inventory does not match graph');
  }

  const pending = [];
  for (const bundle of plan.bundles) {
    const sourceBox = containerBySubsystem.get(bundle.fromSubsystem);
    const targetBox = containerBySubsystem.get(bundle.toSubsystem);
    const sourceSide = facingSide(sourceBox, targetBox);
    const targetSide = facingSide(targetBox, sourceBox);
    for (const item of bundle.edges) {
      const sourceNode = placedNodeById.get(item.edge.from);
      const targetNode = placedNodeById.get(item.edge.to);
      pending.push({
        edgeRef: item.edgeRef,
        originalIndex: item.originalIndex,
        edgeType: item.edge.type || 'UNKNOWN',
        edgeKey: stableEdgeKey(item.edge),
        source: {
          role: 'source', subsystem: bundle.fromSubsystem, nodeId: item.edge.from,
          rect: sourceBox, endpoint: center(sourceNode), side: sourceSide,
          neighborSubsystem: bundle.toSubsystem, neighbor: center(targetBox)
        },
        target: {
          role: 'target', subsystem: bundle.toSubsystem, nodeId: item.edge.to,
          rect: targetBox, endpoint: center(targetNode), side: targetSide,
          neighborSubsystem: bundle.fromSubsystem, neighbor: center(sourceBox)
        }
      });
    }
  }

  const groups = new Map();
  for (const edge of pending) {
    for (const endpoint of [edge.source, edge.target]) {
      const key = endpoint.subsystem + '\u0000' + endpoint.side;
      if (!groups.has(key)) groups.set(key, {subsystem: endpoint.subsystem, side: endpoint.side, rect: endpoint.rect, items: []});
      groups.get(key).items.push({edge, endpoint});
    }
  }

  const ports = [];
  const sideMetrics = [];
  for (const group of [...groups.values()].sort((a, b) =>
    (a.subsystem + '\u0000' + a.side).localeCompare(b.subsystem + '\u0000' + b.side))) {
    const verticalSide = group.side === 'left' || group.side === 'right';
    group.items.sort((a, b) => {
      const neighborA = verticalSide ? a.endpoint.neighbor.y : a.endpoint.neighbor.x;
      const neighborB = verticalSide ? b.endpoint.neighbor.y : b.endpoint.neighbor.x;
      const endpointA = verticalSide ? a.endpoint.endpoint.y : a.endpoint.endpoint.x;
      const endpointB = verticalSide ? b.endpoint.endpoint.y : b.endpoint.endpoint.x;
      return neighborA - neighborB ||
        endpointA - endpointB ||
        a.edge.edgeType.localeCompare(b.edge.edgeType) ||
        a.edge.edgeKey.localeCompare(b.edge.edgeKey) ||
        a.endpoint.role.localeCompare(b.endpoint.role);
    });
    const count = group.items.length;
    const length = verticalSide ? group.rect.height : group.rect.width;
    const available = Math.max(0, length - inset * 2);
    const spacing = available / (count + 1);
    group.items.forEach(({edge, endpoint}, index) => {
      const point = portCoordinate(group.rect, group.side, index, count, inset);
      ports.push({
        edgeRef: edge.edgeRef,
        originalIndex: edge.originalIndex,
        role: endpoint.role,
        subsystem: endpoint.subsystem,
        nodeId: endpoint.nodeId,
        neighborSubsystem: endpoint.neighborSubsystem,
        edgeType: edge.edgeType,
        side: group.side,
        x: point.x,
        y: point.y,
        slot: index + 1,
        sidePortCount: count
      });
    });
    sideMetrics.push({
      subsystem: group.subsystem,
      side: group.side,
      portCount: count,
      availableLength: available,
      spacing,
      congested: spacing < minSpacing
    });
  }

  const sourceRefs = ports.filter(port => port.role === 'source').map(port => port.edgeRef);
  const targetRefs = ports.filter(port => port.role === 'target').map(port => port.edgeRef);
  const expectedRefs = plan.bundles.flatMap(bundle => bundle.edges.map(item => item.edgeRef));
  if (sourceRefs.length !== expectedRefs.length || targetRefs.length !== expectedRefs.length ||
      new Set(sourceRefs).size !== expectedRefs.length || new Set(targetRefs).size !== expectedRefs.length ||
      expectedRefs.some(ref => !sourceRefs.includes(ref) || !targetRefs.includes(ref))) {
    throw new Error('boundary port allocation did not preserve every cross-subsystem edge endpoint');
  }

  ports.sort((a, b) => a.edgeRef.localeCompare(b.edgeRef) || a.role.localeCompare(b.role));
  return {
    schemaVersion: 1,
    allocationKind: 'deterministic-subsystem-boundary-ports',
    completeOriginalEdgeRouting: false,
    ports,
    sideMetrics,
    metrics: {
      crossSubsystemEdges: expectedRefs.length,
      sourcePorts: sourceRefs.length,
      targetPorts: targetRefs.length,
      sideGroups: sideMetrics.length,
      congestedSideGroups: sideMetrics.filter(item => item.congested).length,
      minimumSpacing: sideMetrics.length ? Math.min(...sideMetrics.map(item => item.spacing)) : null
    }
  };
}

module.exports = {allocateBoundaryPorts, facingSide, portCoordinate};

if (require.main === module) {
  const fs = require('node:fs');
  const path = require('node:path');
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const placementPath = process.argv[3];
  if (!placementPath) {
    console.error('Usage: node tools/two-level-boundary-ports.cjs <graph.json> <placement.json>');
    process.exitCode = 2;
  } else {
    const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
    const placement = JSON.parse(fs.readFileSync(placementPath, 'utf8'));
    console.log(JSON.stringify(allocateBoundaryPorts(graph, placement).metrics, null, 2));
  }
}
