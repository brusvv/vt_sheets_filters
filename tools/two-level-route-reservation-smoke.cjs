'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {buildTwoLevelRoutingPlan} = require('./two-level-routing-plan.cjs');
const {layoutTwoLevelSubsystems} = require('./two-level-subsystem-layout.cjs');
const {allocateBoundaryPorts} = require('./two-level-boundary-ports.cjs');
const {
  analyzeOuterProxyCorridors,
  buildAlternateSideAssignment
} = require('./two-level-outer-proxy-corridors.cjs');
const {
  selectBundleRepresentatives,
  buildCorridorMatrixRoutingGraph,
  pointOnRectBoundary,
  pointOnOutwardFace,
  segmentHitsRectInterior
} = require('./two-level-outer-proxy-corridor-matrix-smoke.cjs');
const {measureRoutePairs} = require('./validate-two-level-routing-geometry.cjs');
const {
  buildReservationObstacles,
  routesHaveProperCrossing,
  findProperCrossingSegments,
  measureRoute
} = require('./two-level-route-reservation-geometry.cjs');

const BOOTSTRAP_SELECTOR = Object.freeze({
  subsystem: 'bootstrap',
  neighborSubsystem: 'member-expression',
  currentSide: 'top',
  role: 'source'
});
const EPSILON = 1e-6;
const ROUTING_PARAMETERS = Object.freeze({
  routingType: 'orthogonal',
  shapeBufferDistance: 1,
  idealNudgingDistance: 1.5,
  segmentPenalty: 10,
  crossingPenalty: 1000,
  nudgeOrthogonalSegmentsConnectedToShapes: true,
  nudgeOrthogonalTouchingColinearSegments: true,
  performUnifyingNudgingPreprocessingStep: true,
  nudgeSharedPathsWithCommonEndPoint: true
});
function routeIdFor(edgeRef) {
  return 'outer-corridor-matrix-edge:' + encodeURIComponent(edgeRef);
}

function rectanglesOverlapInterior(left, right) {
  return left.x < right.x + right.width - EPSILON &&
    left.x + left.width > right.x + EPSILON &&
    left.y < right.y + right.height - EPSILON &&
    left.y + left.height > right.y + EPSILON;
}

function routePoints(route) {
  return [route && route.sourcePoint, ...((route && route.bendPoints) || []),
    route && route.targetPoint];
}

function toRouteRecord(item, route) {
  return {
    edgeRef: item.edgeRef,
    originalIndex: item.originalIndex,
    from: item.edge.from,
    to: item.edge.to,
    type: item.edge.type || 'UNKNOWN',
    fromSubsystem: item.fromSubsystem,
    toSubsystem: item.toSubsystem,
    bundleId: item.bundleId,
    points: routePoints(route)
  };
}

function validateReroutedPath(route, sourceProxy, targetProxy, placement, proxies,
  reservationObstacles, obstacleBuffer) {
  const points = route.points;
  if (points.length < 2 || !points.every(point =>
    point && Number.isFinite(point.x) && Number.isFinite(point.y)
  )) throw new Error('reserved route contains non-finite points');
  const routeMeasures = measureRoute(route);
  if (routeMeasures.nonOrthogonalSegments) {
    throw new Error('reserved route contains non-orthogonal segments');
  }
  if (routeMeasures.length <= 0 || routeMeasures.segments < 1 ||
      points.some((point, index) => index > 0 &&
        Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y) <= EPSILON)) {
    throw new Error('reserved route contains a zero-length segment');
  }
  if (!pointOnRectBoundary(points[0], sourceProxy.rect) ||
      !pointOnRectBoundary(points[points.length - 1], targetProxy.rect) ||
      !pointOnOutwardFace(points[0], sourceProxy) ||
      !pointOnOutwardFace(points[points.length - 1], targetProxy)) {
    throw new Error('reserved route lost its exact outward proxy attachment');
  }

  const expanded = rect => ({
    x: rect.x - obstacleBuffer,
    y: rect.y - obstacleBuffer,
    width: rect.width + obstacleBuffer * 2,
    height: rect.height + obstacleBuffer * 2
  });
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index];
    for (const box of placement.subsystemContainers) {
      if (segmentHitsRectInterior(a, b, expanded(box))) {
        throw new Error('reserved route intersects subsystem container: ' + box.subsystem);
      }
    }
    for (const proxy of proxies) {
      if (proxy.id === sourceProxy.id || proxy.id === targetProxy.id) continue;
      if (segmentHitsRectInterior(a, b, proxy.rect)) {
        throw new Error('reserved route intersects unrelated outer proxy: ' + proxy.id);
      }
    }
    for (const obstacle of reservationObstacles) {
      if (segmentHitsRectInterior(a, b, expanded(obstacle))) {
        throw new Error('reserved route crossed a reserved route segment: ' + obstacle.id);
      }
    }
  }
}

async function runRouteReservationSmoke(graph, elk, routeEdges, options = {}) {
  if (typeof routeEdges !== 'function') throw new TypeError('routeEdges function is required');
  const plan = buildTwoLevelRoutingPlan(graph);
  const placement = await layoutTwoLevelSubsystems(graph, elk);
  const allocation = allocateBoundaryPorts(graph, placement, options);
  const bootstrap = buildAlternateSideAssignment(
    placement, allocation.ports, BOOTSTRAP_SELECTOR, 'bottom', options
  );
  if (bootstrap.congested || bootstrap.movedEndpointCount !== 152) {
    throw new Error('bootstrap bottom-side endpoint assignment is not reproducible');
  }
  const edge683 = bootstrap.ports.find(port =>
    port.originalIndex === 683 && port.role === 'target'
  );
  if (!edge683) throw new Error('edge 683 target endpoint is missing');
  const top = buildAlternateSideAssignment(placement, bootstrap.ports, {
    subsystem: edge683.subsystem,
    neighborSubsystem: edge683.neighborSubsystem,
    currentSide: edge683.side,
    role: edge683.role,
    originalIndex: edge683.originalIndex
  }, 'top', options);
  if (top.congested) throw new Error('edge 683 top-side assignment is congested');

  const proxyDiagnostic = analyzeOuterProxyCorridors(placement, top.ports, {
    ...options,
    proxySize: 3.5,
    obstacleBuffer: 1
  });
  const blockers = proxyDiagnostic.metrics;
  const expectedProxyCount = plan.inventory.crossSubsystemEdges * 2;
  if (blockers.outerProxyCount !== expectedProxyCount ||
      blockers.uniqueEndpointIdentities !== expectedProxyCount) {
    throw new Error('outer proxy inventory mismatch');
  }
  if (!(blockers.minimumBufferedForeignContainerClearance > 0) ||
      !(blockers.minimumBufferedProxyClearance > 0)) {
    throw new Error('baseline proxy placement has no positive buffer-aware clearance');
  }
  if (blockers.containerOverlapPairs || blockers.foreignContainerOverlapPairs ||
      blockers.foreignContainerBufferConflictPairs || blockers.proxyOverlapPairs ||
      blockers.proxyBufferConflictPairs) {
    throw new Error('baseline proxy placement is not corridor-clear');
  }

  const selectedItems = selectBundleRepresentatives(plan);
  const baselineGraph = buildCorridorMatrixRoutingGraph(
    placement, proxyDiagnostic.proxies, selectedItems
  );
  const baselineMap = await routeEdges(baselineGraph, ROUTING_PARAMETERS);
  if (!(baselineMap instanceof Map) || baselineMap.size !== selectedItems.length) {
    throw new Error('baseline route inventory mismatch');
  }
  const baselineRoutes = selectedItems.map(item => {
    const route = baselineMap.get(routeIdFor(item.edgeRef));
    if (!route) throw new Error('baseline route missing for edge ' + item.originalIndex);
    return toRouteRecord(item, route);
  });
  const baselineMetrics = measureRoutePairs(baselineRoutes);
  if (baselineMetrics.crossingPairs !== 13 || baselineMetrics.overlapPairs !== 0 ||
      baselineMetrics.touchingPairs !== 0) {
    throw new Error('reservation baseline does not match the accepted 683-top geometry: ' +
      JSON.stringify(baselineMetrics));
  }
  const reservedItem = selectedItems.find(item => item.originalIndex === 42);
  const rerouteItem = selectedItems.find(item => item.originalIndex === 831);
  if (!reservedItem || !rerouteItem) {
    throw new Error('the selected corridor pair 42 ↔ 831 is not present in the matrix');
  }
  const baselineReservedRoute = baselineRoutes.find(route => route.originalIndex === 42);
  const baselineRerouteRoute = baselineRoutes.find(route => route.originalIndex === 831);
  const baselineCrossingSegments = findProperCrossingSegments(
    baselineReservedRoute, baselineRerouteRoute
  );
  if (!baselineCrossingSegments.length) {
    throw new Error('baseline no longer reproduces the 42 ↔ 831 crossing');
  }

  const proxyByIdentity = new Map(proxyDiagnostic.proxies.map(proxy => [
    proxy.edgeRef + '\u0000' + proxy.role, proxy
  ]));
  async function runDirection(reservedRoute, rerouteRoute, rerouteItem, label, segmentIndices, reservationScope, endpointClearance = 0, segmentExtension = 0) {
    const effectiveSegmentIndices = segmentIndices || Array.from(
      {length: Math.max(0, reservedRoute.points.length - 3)}, (_, index) => index + 1
    );
    const reservationObstacles = buildReservationObstacles(
      reservedRoute, 'reserved-route:' + label, 0.1, effectiveSegmentIndices, endpointClearance, segmentExtension
    );
    const graphForReroute = buildCorridorMatrixRoutingGraph(
      placement, proxyDiagnostic.proxies, [rerouteItem]
    );
    graphForReroute.children.push(...reservationObstacles);
    const resultMap = await routeEdges(graphForReroute, ROUTING_PARAMETERS);
    if (!(resultMap instanceof Map) || resultMap.size !== 1) {
      throw new Error('reserved reroute inventory mismatch for ' + label);
    }
    const result = resultMap.get(routeIdFor(rerouteItem.edgeRef));
    if (!result) throw new Error('Libavoid did not return the reserved reroute for ' + label);
    const rerouted = toRouteRecord(rerouteItem, result);
    const sourceProxy = proxyByIdentity.get(rerouteItem.edgeRef + '\u0000source');
    const targetProxy = proxyByIdentity.get(rerouteItem.edgeRef + '\u0000target');
    validateReroutedPath(rerouted, sourceProxy, targetProxy, placement,
      proxyDiagnostic.proxies, reservationObstacles, 1);
    const candidateRoutes = baselineRoutes.map(route =>
      route.originalIndex === rerouteItem.originalIndex ? rerouted : route
    );
    const candidateMetrics = measureRoutePairs(candidateRoutes);
    const reservedPairCrossing = routesHaveProperCrossing(
      candidateRoutes.find(route => route.originalIndex === reservedRoute.originalIndex),
      candidateRoutes.find(route => route.originalIndex === rerouteItem.originalIndex)
    );
    const reservationObstacleRouteConflicts = [];
    for (const route of baselineRoutes) {
      if (route.originalIndex === reservedRoute.originalIndex ||
          route.originalIndex === rerouteItem.originalIndex) continue;
      for (let index = 1; index < route.points.length; index++) {
        if (reservationObstacles.some(obstacle => segmentHitsRectInterior(
          route.points[index - 1], route.points[index], obstacle
        ))) {
          reservationObstacleRouteConflicts.push({
            originalIndex: route.originalIndex,
            segmentIndex: index - 1
          });
        }
      }
    }
    const expandedContainers = placement.subsystemContainers.map(box => ({
      x: box.x - 1, y: box.y - 1, width: box.width + 2, height: box.height + 2,
      subsystem: box.subsystem
    }));
    const reservationObstacleContainerConflicts = reservationObstacles.flatMap(obstacle =>
      expandedContainers.filter(box => rectanglesOverlapInterior(obstacle, box)).map(box => ({
        obstacleId: obstacle.id, subsystem: box.subsystem
      }))
    );
    const reservationObstacleProxyConflicts = reservationObstacles.flatMap(obstacle =>
      proxyDiagnostic.proxies.filter(proxy => rectanglesOverlapInterior(obstacle, proxy.rect)).map(proxy => ({
        obstacleId: obstacle.id, proxyId: proxy.id
      }))
    );
    const before = measureRoute(rerouteRoute);
    const after = measureRoute(rerouted);
    return {
      direction: label,
      reservationScope,
      endpointClearance,
      segmentExtension,
      reservationObstacleGeometry: reservationObstacles.map(({id, x, y, width, height}) => ({id, x, y, width, height})),
      reservedOriginalIndex: reservedRoute.originalIndex,
      reroutedOriginalIndex: rerouteItem.originalIndex,
      reservedSegmentIndexes: effectiveSegmentIndices,
      reservationObstacleCount: reservationObstacles.length,
      reservationObstacleRouteConflicts,
      reservationObstacleRouteConflictCount: reservationObstacleRouteConflicts.length,
      reservationObstacleContainerConflicts,
      reservationObstacleContainerConflictCount: reservationObstacleContainerConflicts.length,
      reservationObstacleProxyConflicts,
      reservationObstacleProxyConflictCount: reservationObstacleProxyConflicts.length,
      targetPairCrossingRemains: reservedPairCrossing,
      targetPairCrossingRemoved: !reservedPairCrossing,
      routeBefore: before,
      routeAfter: after,
      reroutedRoutePoints: rerouted.points,
      routeLengthDelta: Number((after.length - before.length).toFixed(2)),
      routeBendDelta: after.bends - before.bends,
      routePairMetricsBefore: baselineMetrics,
      routePairMetricsAfter: candidateMetrics,
      newCrossingPairs: candidateMetrics.crossingPairs - baselineMetrics.crossingPairs,
      newOverlapPairs: candidateMetrics.overlapPairs - baselineMetrics.overlapPairs,
      newTouchingPairs: candidateMetrics.touchingPairs - baselineMetrics.touchingPairs
    };
  }

  const crossingSegment42 = baselineCrossingSegments.map(item => item.leftSegmentIndex);
  const crossingSegment831 = baselineCrossingSegments.map(item => item.rightSegmentIndex);
  const reserve42Crossing = await runDirection(
    baselineReservedRoute, baselineRerouteRoute, rerouteItem, 'reserve-42-crossing-segment-reroute-831',
    crossingSegment42, 'crossing-segment'
  );
  const reserve831Crossing = await runDirection(
    baselineRerouteRoute, baselineReservedRoute, reservedItem, 'reserve-831-crossing-segment-reroute-42',
    crossingSegment831, 'crossing-segment'
  );
  const reserve42Full = await runDirection(
    baselineReservedRoute, baselineRerouteRoute, rerouteItem, 'reserve-42-full-interior-reroute-831',
    null, 'full-interior-route'
  );
  const reserve831Full = await runDirection(
    baselineRerouteRoute, baselineReservedRoute, reservedItem, 'reserve-831-full-interior-reroute-42',
    null, 'full-interior-route'
  );
  const all42Segments = Array.from(
    {length: baselineReservedRoute.points.length - 1}, (_, index) => index
  );
  const all831Segments = Array.from(
    {length: baselineRerouteRoute.points.length - 1}, (_, index) => index
  );
  const reserve42Trimmed = await runDirection(
    baselineReservedRoute, baselineRerouteRoute, rerouteItem,
    'reserve-42-full-route-trim-10-reroute-831',
    all42Segments, 'full-route-trimmed-endpoints', 10
  );
  const reserve831Trimmed = await runDirection(
    baselineRerouteRoute, baselineReservedRoute, reservedItem,
    'reserve-831-full-route-trim-10-reroute-42',
    all831Segments, 'full-route-trimmed-endpoints', 10
  );

  // Corridor-barrier experiment: extend only the measured crossing segment
  // along its own axis. This tests whether the rerouted edge can still bypass
  // the reservation around a finite segment endpoint.
  const barrierExtensions = [500, 1000, 1500, 2000];
  const corridorBarrierResults = [];
  for (const extension of barrierExtensions) {
    corridorBarrierResults.push(await runDirection(
      baselineReservedRoute, baselineRerouteRoute, rerouteItem,
      'corridor-barrier-42-segment-3-extend-' + extension,
      crossingSegment42, 'crossing-segment-corridor-barrier', 0, extension
    ));
    corridorBarrierResults.push(await runDirection(
      baselineRerouteRoute, baselineReservedRoute, reservedItem,
      'corridor-barrier-831-segment-4-extend-' + extension,
      crossingSegment831, 'crossing-segment-corridor-barrier', 0, extension
    ));
  }

  return {
    schemaVersion: 1,
    experiment: 'two-level-local-route-reservation-smoke',
    diagnosticOnly: true,
    completeOriginalEdgeRouting: false,
    baseline: {
      selectedRoutes: baselineRoutes.length,
      coveredBundles: new Set(baselineRoutes.map(route => route.bundleId)).size,
      routePairMetrics: baselineMetrics,
      routeGeometry: baselineRoutes.map(route => ({originalIndex: route.originalIndex, points: route.points})),
      targetPair: [42, 831],
      targetPairCrossing: true,
      targetPairCrossingSegments: baselineCrossingSegments,
      edge42: {from: baselineReservedRoute.fromSubsystem, to: baselineReservedRoute.toSubsystem,
        points: baselineReservedRoute.points},
      edge831: {from: baselineRerouteRoute.fromSubsystem, to: baselineRerouteRoute.toSubsystem,
        points: baselineRerouteRoute.points}
    },
    routingParameters: ROUTING_PARAMETERS,
    results: [reserve42Crossing, reserve831Crossing, reserve42Full, reserve831Full, reserve42Trimmed, reserve831Trimmed, ...corridorBarrierResults]
  };
}

module.exports = {
  buildReservationObstacles,
  routesHaveProperCrossing,
  findProperCrossingSegments,
  measureRoute,
  runRouteReservationSmoke
};

if (require.main === module) {
  const ELK = require('elkjs');
  const args = process.argv.slice(2);
  let graphPath = path.join(__dirname, '../analysis/graph.json');
  let outputPath = null;
  for (const arg of args) {
    if (arg.startsWith('--write=')) outputPath = path.resolve(arg.slice('--write='.length));
    else if (!arg.startsWith('--')) graphPath = arg;
    else throw new Error('Unknown argument: ' + arg);
  }
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  import('@mr_mint/elkjs-libavoid').then(({ routeEdges }) =>
    runRouteReservationSmoke(graph, new ELK({algorithms: ['layered']}), routeEdges)
  ).then(result => {
    if (outputPath) {
      fs.mkdirSync(path.dirname(outputPath), {recursive: true});
      fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
    }
    console.log(JSON.stringify(result, null, 2));
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
