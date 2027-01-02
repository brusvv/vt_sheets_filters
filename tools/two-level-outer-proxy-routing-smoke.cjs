'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {layoutTwoLevelSubsystems} = require('./two-level-subsystem-layout.cjs');
const {allocateBoundaryPorts} = require('./two-level-boundary-ports.cjs');
const {buildTwoLevelRoutingPlan} = require('./two-level-routing-plan.cjs');
const {
  analyzeOuterProxyCorridors,
  buildAlternateSideAssignment
} = require('./two-level-outer-proxy-corridors.cjs');

const SELECTOR = Object.freeze({
  subsystem: 'bootstrap',
  neighborSubsystem: 'member-expression',
  currentSide: 'top'
});

function routePoints(route) {
  return [route.sourcePoint, ...(route.bendPoints || []), route.targetPoint];
}

function pointOnRectBoundary(point, rect, epsilon = 0.05) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const withinX = point.x >= rect.x - epsilon && point.x <= rect.x + rect.width + epsilon;
  const withinY = point.y >= rect.y - epsilon && point.y <= rect.y + rect.height + epsilon;
  if (!withinX || !withinY) return false;
  return Math.abs(point.x - rect.x) <= epsilon ||
    Math.abs(point.x - (rect.x + rect.width)) <= epsilon ||
    Math.abs(point.y - rect.y) <= epsilon ||
    Math.abs(point.y - (rect.y + rect.height)) <= epsilon;
}

function expandRect(rect, buffer) {
  return {
    x: rect.x - buffer,
    y: rect.y - buffer,
    width: rect.width + buffer * 2,
    height: rect.height + buffer * 2
  };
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
  return Math.max(a.x, b.x) > rect.x + epsilon &&
    Math.min(a.x, b.x) < rect.x + rect.width - epsilon &&
    Math.max(a.y, b.y) > rect.y + epsilon &&
    Math.min(a.y, b.y) < rect.y + rect.height - epsilon;
}

function buildCorridorRoutingGraph(placement, proxyDiagnostic, selectedEdgeRefs) {
  const proxiesByIdentity = new Map(proxyDiagnostic.proxies.map(proxy => [
    proxy.edgeRef + '\u0000' + proxy.role, proxy
  ]));
  const selected = new Set(selectedEdgeRefs);
  const children = [
    ...placement.subsystemContainers.map(box => ({
      id: 'corridor-obstacle:subsystem:' + encodeURIComponent(box.subsystem),
      x: box.x, y: box.y, width: box.width, height: box.height
    })),
    ...proxyDiagnostic.proxies.map(proxy => ({
      id: proxy.id,
      x: proxy.rect.x, y: proxy.rect.y,
      width: proxy.rect.width, height: proxy.rect.height
    }))
  ];
  const edges = [];
  for (const edgeRef of selected) {
    const source = proxiesByIdentity.get(edgeRef + '\u0000source');
    const target = proxiesByIdentity.get(edgeRef + '\u0000target');
    if (!source || !target) throw new Error('missing outer proxy pair for ' + edgeRef);
    edges.push({
      id: 'corridor-edge:' + encodeURIComponent(edgeRef),
      source: source.id,
      target: target.id
    });
  }
  return {id: 'bootstrap-bottom-exit-corridor', children, edges};
}

async function runOuterProxyRoutingSmoke(graph, elk, routeEdges, options = {}) {
  if (typeof routeEdges !== 'function') throw new TypeError('routeEdges function is required');
  const started = Date.now();
  // MODULE_IMPORTS are retained in the architecture graph but excluded from
  // the experimental symbol/data routing geometry to preserve its declared scope.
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
  const assignment = buildAlternateSideAssignment(
    placement, allocation.ports, SELECTOR, 'bottom', options
  );
  if (assignment.congested) throw new Error('bottom-side candidate is congested');
  if (assignment.movedEndpointCount !== 152) {
    throw new Error('expected 152 bootstrap endpoints to move, received ' +
      assignment.movedEndpointCount);
  }

  const proxySize = options.proxySize ?? 3.5;
  const proxyDiagnostic = analyzeOuterProxyCorridors(
    placement, assignment.ports, {...options, proxySize}
  );
  const selectedEdgeRefs = assignment.ports
    .filter(port => port.subsystem === SELECTOR.subsystem &&
      port.neighborSubsystem === SELECTOR.neighborSubsystem &&
      port.role === 'source' && port.side === 'bottom')
    .map(port => port.edgeRef);
  if (selectedEdgeRefs.length !== assignment.movedEndpointCount) {
    throw new Error('selected source endpoint inventory does not match moved endpoint count');
  }
  const maxBatchSize = options.maxBatchSize ?? 16;
  if (!Number.isInteger(maxBatchSize) || maxBatchSize < 1) {
    throw new RangeError('maxBatchSize must be a positive integer');
  }
  const routes = new Map();
  let routingBatches = 0;
  for (let offset = 0; offset < selectedEdgeRefs.length; offset += maxBatchSize) {
    const batchRefs = selectedEdgeRefs.slice(offset, offset + maxBatchSize);
    const graphForRouting = buildCorridorRoutingGraph(
      placement, proxyDiagnostic, batchRefs
    );
    const batchRoutes = await routeEdges(graphForRouting, {
      routingType: 'orthogonal',
      shapeBufferDistance: options.obstacleBuffer ?? 1,
      idealNudgingDistance: 2,
      segmentPenalty: 10,
      crossingPenalty: 0
    });
    if (!(batchRoutes instanceof Map) || batchRoutes.size !== batchRefs.length) {
      throw new Error('outer corridor batch route inventory mismatch: expected ' +
        batchRefs.length + ', received ' + (batchRoutes instanceof Map ? batchRoutes.size : 'non-Map'));
    }
    for (const [routeId, route] of batchRoutes) {
      if (routes.has(routeId)) throw new Error('duplicate outer corridor route: ' + routeId);
      routes.set(routeId, route);
    }
    routingBatches++;
  }

  const edgeRefSet = new Set(selectedEdgeRefs);
  const obstacleBuffer = options.obstacleBuffer ?? 1;
  let attachmentFailures = 0;
  let nonFiniteRoutes = 0;
  let nonOrthogonalSegments = 0;
  let subsystemContainerObstructionPairs = 0;
  let unrelatedProxyObstructionPairs = 0;
  let totalLength = 0;
  let totalBends = 0;
  for (const [routeId, route] of routes) {
    const prefix = 'corridor-edge:';
    if (!routeId.startsWith(prefix)) throw new Error('unexpected corridor route id: ' + routeId);
    const edgeRef = decodeURIComponent(routeId.slice(prefix.length));
    if (!edgeRefSet.has(edgeRef)) throw new Error('unknown corridor edge returned: ' + edgeRef);
    const sourceProxy = proxyDiagnostic.proxies.find(proxy =>
      proxy.edgeRef === edgeRef && proxy.role === 'source');
    const targetProxy = proxyDiagnostic.proxies.find(proxy =>
      proxy.edgeRef === edgeRef && proxy.role === 'target');
    const endpointProxyIds = new Set([sourceProxy.id, targetProxy.id]);
    const points = routePoints(route);
    const finite = points.length >= 2 && points.every(point =>
      point && Number.isFinite(point.x) && Number.isFinite(point.y));
    if (!finite) {
      nonFiniteRoutes++;
      continue;
    }
    if (!pointOnRectBoundary(route.sourcePoint, sourceProxy.rect) ||
        !pointOnRectBoundary(route.targetPoint, targetProxy.rect)) {
      attachmentFailures++;
    }
    let length = 0;
    for (let index = 1; index < points.length; index++) {
      const a = points[index - 1], b = points[index];
      if (Math.abs(a.x - b.x) > 1e-6 && Math.abs(a.y - b.y) > 1e-6) {
        nonOrthogonalSegments++;
      }
      length += Math.hypot(b.x - a.x, b.y - a.y);
      for (const box of placement.subsystemContainers) {
        if (segmentHitsRectInterior(a, b, expandRect(box, obstacleBuffer))) {
          subsystemContainerObstructionPairs++;
        }
      }
      for (const proxy of proxyDiagnostic.proxies) {
        if (endpointProxyIds.has(proxy.id)) continue;
        if (segmentHitsRectInterior(a, b, expandRect(proxy.rect, obstacleBuffer))) {
          unrelatedProxyObstructionPairs++;
        }
      }
    }
    totalLength += length;
    totalBends += Math.max(0, points.length - 2);
  }

  const metrics = {
    candidateSide: 'bottom',
    movedEndpointCount: assignment.movedEndpointCount,
    sidePortCount: assignment.resultingSidePortCount,
    portSpacing: Number(assignment.resultingPortSpacing.toFixed(3)),
    proxySize,
    outerProxyCount: proxyDiagnostic.metrics.outerProxyCount,
    selectedExternalEdges: selectedEdgeRefs.length,
    routedExternalEdges: routes.size,
    routingBatches,
    maxBatchSize,
    attachmentFailures,
    nonFiniteRoutes,
    nonOrthogonalSegments,
    subsystemContainerObstructionPairs,
    unrelatedProxyObstructionPairs,
    totalRouteLength: Number(totalLength.toFixed(2)),
    averageRouteLength: routes.size ? Number((totalLength / routes.size).toFixed(2)) : 0,
    averageBends: routes.size ? Number((totalBends / routes.size).toFixed(2)) : 0,
    foreignContainerOverlapPairs: proxyDiagnostic.metrics.foreignContainerOverlapPairs,
    foreignContainerBufferConflictPairs: proxyDiagnostic.metrics.foreignContainerBufferConflictPairs,
    proxyBufferConflictPairs: proxyDiagnostic.metrics.proxyBufferConflictPairs,
    minimumBufferedForeignContainerClearance:
      proxyDiagnostic.metrics.minimumBufferedForeignContainerClearance,
    minimumBufferedProxyClearance: proxyDiagnostic.metrics.minimumBufferedProxyClearance,
    elapsedMs: Date.now() - started
  };
  if (attachmentFailures || nonFiniteRoutes || nonOrthogonalSegments ||
      subsystemContainerObstructionPairs || unrelatedProxyObstructionPairs ||
      proxyDiagnostic.metrics.foreignContainerOverlapPairs ||
      proxyDiagnostic.metrics.foreignContainerBufferConflictPairs ||
      proxyDiagnostic.metrics.proxyBufferConflictPairs) {
    throw new Error('outer proxy corridor validation failed: ' + JSON.stringify(metrics));
  }
  return {
    schemaVersion: 1,
    experiment: 'bootstrap-bottom-outer-proxy-corridor-routing-smoke',
    diagnosticOnly: true,
    completeOriginalEdgeRouting: false,
    metrics
  };
}

module.exports = {
  runOuterProxyRoutingSmoke,
  buildCorridorRoutingGraph,
  pointOnRectBoundary,
  segmentHitsRectInterior
};

if (require.main === module) {
  const ELK = require('elkjs');
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  import('@mr_mint/elkjs-libavoid').then(({routeEdges}) =>
    runOuterProxyRoutingSmoke(graph, new ELK({algorithms: ['layered']}), routeEdges)
  ).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
