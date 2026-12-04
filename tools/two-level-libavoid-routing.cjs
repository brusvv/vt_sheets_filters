'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {buildTwoLevelRoutingPlan} = require('./two-level-routing-plan.cjs');
const {layoutTwoLevelSubsystems} = require('./two-level-subsystem-layout.cjs');

const DEFAULT_ROUTING_OPTIONS = Object.freeze({
  routingType: 'orthogonal',
  shapeBufferDistance: 1,
  idealNudgingDistance: 2,
  segmentPenalty: 10,
  crossingPenalty: 0
});

function finitePoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function pointOnBoundary(point, rect, epsilon = 0.05) {
  if (!finitePoint(point) || !rect) return false;
  const withinX = point.x >= rect.x - epsilon && point.x <= rect.x + rect.width + epsilon;
  const withinY = point.y >= rect.y - epsilon && point.y <= rect.y + rect.height + epsilon;
  if (!withinX || !withinY) return false;
  return Math.abs(point.x - rect.x) <= epsilon ||
    Math.abs(point.x - (rect.x + rect.width)) <= epsilon ||
    Math.abs(point.y - rect.y) <= epsilon ||
    Math.abs(point.y - (rect.y + rect.height)) <= epsilon;
}

function segmentHitsRectInterior(a, b, rect, epsilon = 1e-6) {
  if (Math.abs(a.y - b.y) <= epsilon) {
    const y = (a.y + b.y) / 2;
    return y > rect.y + epsilon && y < rect.y + rect.height - epsilon &&
      Math.max(a.x, b.x) > rect.x + epsilon &&
      Math.min(a.x, b.x) < rect.x + rect.width - epsilon;
  }
  if (Math.abs(a.x - b.x) <= epsilon) {
    const x = (a.x + b.x) / 2;
    return x > rect.x + epsilon && x < rect.x + rect.width - epsilon &&
      Math.max(a.y, b.y) > rect.y + epsilon &&
      Math.min(a.y, b.y) < rect.y + rect.height - epsilon;
  }
  // Non-orthogonal segments use a conservative bounding-box test.
  return Math.max(a.x, b.x) > rect.x + epsilon &&
    Math.min(a.x, b.x) < rect.x + rect.width - epsilon &&
    Math.max(a.y, b.y) > rect.y + epsilon &&
    Math.min(a.y, b.y) < rect.y + rect.height - epsilon;
}

function routePoints(route) {
  return [route.sourcePoint, ...(route.bendPoints || []), route.targetPoint];
}

function measureRoute(points) {
  let length = 0;
  let nonOrthogonalSegments = 0;
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1];
    const b = points[index];
    length += Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(a.x - b.x) > 1e-6 && Math.abs(a.y - b.y) > 1e-6) {
      nonOrthogonalSegments++;
    }
  }
  return {length, segments: Math.max(0, points.length - 1), bends: Math.max(0, points.length - 2), nonOrthogonalSegments};
}

function buildExternalRoutingGraph(plan, placement, bundle = null, edgeItems = null) {
  const includedSubsystems = bundle
    ? new Set([bundle.fromSubsystem, bundle.toSubsystem])
    : null;
  const children = placement.nodes
    .filter(node => !includedSubsystems || includedSubsystems.has(node.subsystem))
    .map(node => ({
      id: node.id, x: node.x, y: node.y, width: node.width, height: node.height
    }));

  // A non-endpoint subsystem is represented by its full container rectangle.
  // This is a conservative obstacle: routes cannot cut through a third
  // subsystem, while all individual cards remain obstacles in the two
  // endpoint subsystems.
  if (bundle) {
    for (const box of placement.subsystemContainers) {
      if (includedSubsystems.has(box.subsystem)) continue;
      children.push({
        id: 'obstacle-subsystem:' + encodeURIComponent(box.subsystem),
        x: box.x, y: box.y, width: box.width, height: box.height
      });
    }
  }

  const items = edgeItems || (bundle
    ? bundle.edges
    : plan.bundles.flatMap(item => item.edges));
  return {
    id: 'two-level-libavoid-routing' + (bundle ? ':' + bundle.id : ''),
    children,
    edges: items.map(item => ({
      id: 'external-edge:' + item.originalIndex,
      source: item.edge.from,
      target: item.edge.to
    }))
  };
}

function buildNodeRectIndex(nodes) {
  return new Map(nodes.map(node => [node.id, node]));
}

function countUnrelatedNodeObstructions(route, nodeById) {
  const {points, from, to} = route;
  const minX = Math.min(...points.map(point => point.x));
  const maxX = Math.max(...points.map(point => point.x));
  const minY = Math.min(...points.map(point => point.y));
  const maxY = Math.max(...points.map(point => point.y));
  let hits = 0;
  for (const node of nodeById.values()) {
    if (node.id === from || node.id === to) continue;
    if (node.x + node.width <= minX || node.x >= maxX ||
        node.y + node.height <= minY || node.y >= maxY) continue;
    if (points.slice(1).some((point, index) =>
      segmentHitsRectInterior(points[index], point, node))) hits++;
  }
  return hits;
}

async function runTwoLevelLibavoidRouting(graph, elk, routeEdges, options = {}) {
  if (typeof routeEdges !== 'function') throw new TypeError('routeEdges function is required');
  const started = Date.now();
  const plan = buildTwoLevelRoutingPlan(graph);
  const placement = await layoutTwoLevelSubsystems(graph, elk);
  const routingStarted = Date.now();
  // Route one lossless bundle at a time. This bounds the Libavoid routing
  // problem size while retaining every original edge as an independent route.
  // Cross-bundle intersections are measured separately; batches do not claim
  // global crossing minimization.
  const routedMap = new Map();
  const maxBatchSize = options.maxBatchSize ?? 64;
  if (!Number.isInteger(maxBatchSize) || maxBatchSize < 1) {
    throw new RangeError('maxBatchSize must be a positive integer');
  }
  let maxBatchEdges = 0;
  let routingBatches = 0;
  for (const bundle of plan.bundles) {
    for (let offset = 0; offset < bundle.edges.length; offset += maxBatchSize) {
      const items = bundle.edges.slice(offset, offset + maxBatchSize);
      const batchEdges = items.map(item => ({
        id: 'external-edge:' + item.originalIndex,
        source: item.edge.from,
        target: item.edge.to
      }));
      routingBatches++;
      maxBatchEdges = Math.max(maxBatchEdges, batchEdges.length);
      const batchGraph = buildExternalRoutingGraph(plan, placement, bundle, items);
      const batchRoutes = await routeEdges(batchGraph, {
        ...DEFAULT_ROUTING_OPTIONS,
        ...(options.routing || {})
      });
      if (!(batchRoutes instanceof Map)) throw new TypeError('routeEdges must return a Map');
      for (const [edgeId, route] of batchRoutes) {
        if (routedMap.has(edgeId)) throw new Error('Libavoid returned a duplicate edge route: ' + edgeId);
        routedMap.set(edgeId, route);
      }
      if (batchRoutes.size !== batchEdges.length) {
        throw new Error('Libavoid chunk route inventory mismatch for ' + bundle.id);
      }
    }
  }
  const routingMs = Date.now() - routingStarted;

  const nodeById = buildNodeRectIndex(placement.nodes);
  const edgeByIndex = new Map();
  for (const bundle of plan.bundles) {
    for (const item of bundle.edges) edgeByIndex.set(item.originalIndex, item);
  }
  if (routedMap.size !== plan.inventory.crossSubsystemEdges) {
    throw new Error('Libavoid route inventory mismatch: expected ' +
      plan.inventory.crossSubsystemEdges + ', received ' + routedMap.size);
  }

  const externalRoutes = [];
  let endpointAttachmentFailures = 0;
  let nonFiniteRoutes = 0;
  let nonOrthogonalSegments = 0;
  let nodeObstructionPairs = 0;
  let totalLength = 0;
  let totalSegments = 0;
  let totalBends = 0;
  for (const [edgeId, route] of routedMap) {
    const match = /^external-edge:(\d+)$/.exec(edgeId);
    if (!match) throw new Error('unexpected Libavoid edge id: ' + edgeId);
    const originalIndex = Number(match[1]);
    const item = edgeByIndex.get(originalIndex);
    if (!item) throw new Error('Libavoid returned an unknown original edge index: ' + originalIndex);
    const points = routePoints(route);
    const finite = points.length >= 2 && points.every(finitePoint);
    if (!finite) nonFiniteRoutes++;
    const sourceNode = nodeById.get(item.edge.from);
    const targetNode = nodeById.get(item.edge.to);
    const attached = finite &&
      pointOnBoundary(route.sourcePoint, sourceNode) &&
      pointOnBoundary(route.targetPoint, targetNode);
    if (!attached) endpointAttachmentFailures++;
    const measured = finite ? measureRoute(points) :
      {length: 0, segments: 0, bends: 0, nonOrthogonalSegments: 0};
    nonOrthogonalSegments += measured.nonOrthogonalSegments;
    totalLength += measured.length;
    totalSegments += measured.segments;
    totalBends += measured.bends;
    const record = {
      edgeRef: item.edgeRef,
      originalIndex,
      from: item.edge.from,
      to: item.edge.to,
      type: item.edge.type || 'UNKNOWN',
      points,
      sourceSide: route.sourceSide || null,
      targetSide: route.targetSide || null
    };
    if (finite) nodeObstructionPairs += countUnrelatedNodeObstructions(record, nodeById);
    externalRoutes.push(record);
  }

  externalRoutes.sort((a, b) => a.originalIndex - b.originalIndex);
  const internalRoutes = placement.internalRoutes.map(route => {
    const item = plan.internalEdges.find(candidate => candidate.originalIndex === route.originalIndex);
    if (!item) throw new Error('internal route references an unknown original edge');
    return {
      edgeRef: item.edgeRef,
      originalIndex: item.originalIndex,
      from: item.edge.from,
      to: item.edge.to,
      type: item.edge.type || 'UNKNOWN',
      points: route.points
    };
  });
  const routes = [...internalRoutes, ...externalRoutes].sort((a, b) => a.originalIndex - b.originalIndex);
  const routeRefs = routes.map(route => route.edgeRef);
  const routeInventoryComplete = routes.length === graph.edges.length &&
    new Set(routeRefs).size === graph.edges.length &&
    routeRefs.length === plan.inventory.routedEdgeRefs;
  if (!routeInventoryComplete) throw new Error('combined route inventory does not preserve every original edge');
  if (endpointAttachmentFailures || nonFiniteRoutes) {
    throw new Error('Libavoid returned incomplete or unattached external routes: endpoint failures=' +
      endpointAttachmentFailures + ', non-finite=' + nonFiniteRoutes);
  }

  const metrics = {
    nodes: placement.metrics.nodes,
    originalEdges: plan.inventory.edges,
    internalRoutes: internalRoutes.length,
    crossSubsystemRoutes: externalRoutes.length,
    totalRoutes: routes.length,
    routeInventoryComplete,
    endpointAttachmentFailures,
    nonFiniteRoutes,
    nonOrthogonalSegments,
    nodeObstructionPairs,
    totalSegments,
    totalBends,
    totalRouteLength: Number(totalLength.toFixed(2)),
    averageExternalRouteLength: externalRoutes.length
      ? Number((totalLength / externalRoutes.length).toFixed(2)) : 0,
    crossingPairs: null,
    crossingsMeasured: false,
    routingBatches,
    maxBatchEdges,
    routingStrategy: 'per-lossless-bundle-chunks',
    obstacleModel: 'endpoint-subsystem-nodes-plus-other-subsystem-containers',
    maxBatchSize,
    routingMs,
    totalElapsedMs: Date.now() - started
  };

  return {
    schemaVersion: 1,
    experiment: 'two-level-placement-with-libavoid-cross-subsystem-routing',
    completeOriginalEdgeRouting: routeInventoryComplete &&
      endpointAttachmentFailures === 0 && nonFiniteRoutes === 0,
    geometryAccepted: false,
    metrics,
    placement: placement.metrics,
    routes
  };
}

module.exports = {
  runTwoLevelLibavoidRouting,
  buildExternalRoutingGraph,
  pointOnBoundary,
  segmentHitsRectInterior,
  measureRoute
};

if (require.main === module) {
  const ELK = require('elkjs');
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  import('@mr_mint/elkjs-libavoid').then(({routeEdges}) =>
    runTwoLevelLibavoidRouting(graph, new ELK({algorithms: ['layered']}), routeEdges)
  ).then(result => {
    const {routes, ...summary} = result;
    console.log(JSON.stringify(summary, null, 2));
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
