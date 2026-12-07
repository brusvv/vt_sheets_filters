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
const {measureRoutePairs, measureRoutePairDetails} = require('./validate-two-level-routing-geometry.cjs');

const BOOTSTRAP_SELECTOR = Object.freeze({
  subsystem: 'bootstrap',
  neighborSubsystem: 'member-expression',
  currentSide: 'top',
  role: 'source'
});
const ROUTE_PREFIX = 'outer-corridor-matrix-edge:';
const EPSILON = 1e-6;

function selectBundleRepresentatives(plan, options = {}) {
  if (!plan || !Array.isArray(plan.bundles)) {
    throw new TypeError('routing plan must contain bundles[]');
  }
  const hasPerBundle = options.perBundle !== undefined && options.perBundle !== null;
  const hasMaxExternalEdges = options.maxExternalEdges !== undefined &&
    options.maxExternalEdges !== null;
  if (hasPerBundle && hasMaxExternalEdges) {
    throw new Error('perBundle and maxExternalEdges are mutually exclusive');
  }
  const perBundle = options.perBundle ?? 1;
  const maxExternalEdges = hasMaxExternalEdges ? options.maxExternalEdges : null;
  if (maxExternalEdges !== null &&
      (!Number.isInteger(maxExternalEdges) || maxExternalEdges < plan.bundles.length)) {
    throw new RangeError('maxExternalEdges must be an integer at least equal to bundle count');
  }
  if (!hasMaxExternalEdges && (!Number.isInteger(perBundle) || perBundle < 1)) {
    throw new RangeError('perBundle must be a positive integer');
  }

  const orderedBundles = plan.bundles.map(bundle => {
    if (!bundle || typeof bundle.id !== 'string' ||
        typeof bundle.fromSubsystem !== 'string' ||
        typeof bundle.toSubsystem !== 'string' ||
        typeof bundle.type !== 'string' || !Array.isArray(bundle.edges) ||
        bundle.edges.length === 0) {
      throw new TypeError('every bundle must have identity, direction, type, and edges[]');
    }
    const ordered = bundle.edges.slice().sort((a, b) =>
      a.originalIndex - b.originalIndex || a.edgeRef.localeCompare(b.edgeRef)
    );
    for (const item of ordered) {
      if (!item || typeof item.edgeRef !== 'string' ||
          !Number.isInteger(item.originalIndex) || !item.edge ||
          item.edge.type !== bundle.type ||
          item.edge.from == null || item.edge.to == null) {
        throw new TypeError('bundle contains an invalid original edge reference');
      }
    }
    return {bundle, ordered};
  });

  const selected = [];
  const append = (bundle, item) => selected.push({
    bundleId: bundle.id,
    fromSubsystem: bundle.fromSubsystem,
    toSubsystem: bundle.toSubsystem,
    edgeType: bundle.type,
    edgeRef: item.edgeRef,
    originalIndex: item.originalIndex,
    edge: item.edge
  });
  if (maxExternalEdges !== null) {
    // Deterministic round-robin sampling retains at least one edge from every
    // directed subsystem/type bundle before deepening any bundle's sample.
    for (let depth = 0; selected.length < maxExternalEdges; depth++) {
      let added = false;
      for (const {bundle, ordered} of orderedBundles) {
        if (ordered[depth] && selected.length < maxExternalEdges) {
          append(bundle, ordered[depth]);
          added = true;
        }
      }
      if (!added) break;
    }
  } else {
    for (const {bundle, ordered} of orderedBundles) {
      for (const item of ordered.slice(0, perBundle)) append(bundle, item);
    }
  }

  selected.sort((a, b) =>
    a.originalIndex - b.originalIndex || a.edgeRef.localeCompare(b.edgeRef)
  );
  const refs = selected.map(item => item.edgeRef);
  if (new Set(refs).size !== refs.length) {
    throw new Error('bundle representative selection contains duplicate original edges');
  }
  return selected;
}

function routeIdFor(edgeRef) {
  return ROUTE_PREFIX + encodeURIComponent(edgeRef);
}

function buildOutwardProxyPort(proxy) {
  const size = proxy.rect.width;
  const height = proxy.rect.height;
  const sides = {
    left: {x: 0, y: height / 2, side: 'WEST'},
    right: {x: size, y: height / 2, side: 'EAST'},
    top: {x: size / 2, y: 0, side: 'NORTH'},
    bottom: {x: size / 2, y: height, side: 'SOUTH'}
  };
  const position = sides[proxy.side];
  if (!position) throw new Error('unknown outer proxy side: ' + proxy.side);
  return {
    id: proxy.id + ':outward-port',
    x: position.x,
    y: position.y,
    width: 0,
    height: 0,
    properties: {'port.side': position.side}
  };
}

function buildCorridorMatrixRoutingGraph(placement, proxies, selectedItems) {
  if (!placement || !Array.isArray(placement.subsystemContainers) ||
      !Array.isArray(proxies) || !Array.isArray(selectedItems)) {
    throw new TypeError('placement, proxies, and selectedItems are required');
  }
  const proxyByIdentity = new Map();
  for (const proxy of proxies) {
    const identity = proxy.edgeRef + '\u0000' + proxy.role;
    if (proxyByIdentity.has(identity)) {
      throw new Error('duplicate outer proxy identity: ' + identity);
    }
    proxyByIdentity.set(identity, proxy);
  }

  const routedEndpointRefs = new Set(selectedItems.map(item => item.edgeRef));
  const children = [
    ...placement.subsystemContainers.map(box => ({
      id: 'corridor-matrix-obstacle:subsystem:' + encodeURIComponent(box.subsystem),
      x: box.x, y: box.y, width: box.width, height: box.height
    })),
    ...proxies.map(proxy => {
      const node = {
        id: proxy.id,
        x: proxy.rect.x, y: proxy.rect.y,
        width: proxy.rect.width, height: proxy.rect.height
      };
      // Only routed endpoints need a directional pin. The remaining 4,728
      // outer proxies stay full rectangular obstacles without unused pins.
      if (routedEndpointRefs.has(proxy.edgeRef)) {
        node.ports = [buildOutwardProxyPort(proxy)];
      }
      return node;
    })
  ];
  const edges = [];
  const seenRefs = new Set();
  for (const item of selectedItems) {
    if (seenRefs.has(item.edgeRef)) {
      throw new Error('duplicate selected original edge: ' + item.edgeRef);
    }
    seenRefs.add(item.edgeRef);
    const source = proxyByIdentity.get(item.edgeRef + '\u0000source');
    const target = proxyByIdentity.get(item.edgeRef + '\u0000target');
    if (!source || !target) {
      throw new Error('missing outer proxy pair for ' + item.edgeRef);
    }
    edges.push({
      id: routeIdFor(item.edgeRef),
      source: source.id,
      sourcePort: buildOutwardProxyPort(source).id,
      target: target.id,
      targetPort: buildOutwardProxyPort(target).id
    });
  }
  return {id: 'inter-subsystem-corridor-matrix', children, edges};
}

function orderRouteItems(selectedItems, proxyByIdentity, order = 'original') {
  if (!Array.isArray(selectedItems) || !(proxyByIdentity instanceof Map)) {
    throw new TypeError('selectedItems and proxyByIdentity are required');
  }
  if (!['original', 'longest-first'].includes(order)) {
    throw new RangeError('route order must be original or longest-first');
  }
  const result = selectedItems.slice();
  if (order === 'original') return result;
  const distance = item => {
    const source = proxyByIdentity.get(item.edgeRef + '\u0000source');
    const target = proxyByIdentity.get(item.edgeRef + '\u0000target');
    if (!source || !target) throw new Error('missing proxy for route-order item: ' + item.edgeRef);
    const sx = source.rect.x + source.rect.width / 2;
    const sy = source.rect.y + source.rect.height / 2;
    const tx = target.rect.x + target.rect.width / 2;
    const ty = target.rect.y + target.rect.height / 2;
    return Math.abs(tx - sx) + Math.abs(ty - sy);
  };
  const distances = new Map(result.map(item => [item.edgeRef, distance(item)]));
  result.sort((a, b) =>
    distances.get(b.edgeRef) - distances.get(a.edgeRef) ||
    a.originalIndex - b.originalIndex ||
    a.edgeRef.localeCompare(b.edgeRef)
  );
  return result;
}

function routePoints(route) {
  return [route && route.sourcePoint, ...((route && route.bendPoints) || []),
    route && route.targetPoint];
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

function pointOnOutwardFace(point, proxy, epsilon = 0.05) {
  if (!pointOnRectBoundary(point, proxy.rect, epsilon)) return false;
  const rect = proxy.rect;
  if (proxy.side === 'left') return Math.abs(point.x - rect.x) <= epsilon;
  if (proxy.side === 'right') return Math.abs(point.x - (rect.x + rect.width)) <= epsilon;
  if (proxy.side === 'top') return Math.abs(point.y - rect.y) <= epsilon;
  if (proxy.side === 'bottom') return Math.abs(point.y - (rect.y + rect.height)) <= epsilon;
  return false;
}

function expandRect(rect, buffer) {
  return {
    x: rect.x - buffer,
    y: rect.y - buffer,
    width: rect.width + buffer * 2,
    height: rect.height + buffer * 2
  };
}

function segmentHitsRectInterior(a, b, rect, epsilon = EPSILON) {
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

async function runOuterProxyCorridorMatrixSmoke(graph, elk, routeEdges, options = {}) {
  if (typeof routeEdges !== 'function') {
    throw new TypeError('routeEdges function is required');
  }
  const started = Date.now();
  const plan = buildTwoLevelRoutingPlan(graph);
  const placement = await layoutTwoLevelSubsystems(graph, elk);
  const allocation = allocateBoundaryPorts(graph, placement, options);

  const expectedBootstrapMoves = options.expectedBootstrapMoves ?? 152;
  const selector = options.bootstrapSelector || BOOTSTRAP_SELECTOR;
  const assignment = buildAlternateSideAssignment(
    placement, allocation.ports, selector, 'bottom', options
  );
  if (assignment.congested) throw new Error('bootstrap bottom-side candidate is congested');
  if (assignment.movedEndpointCount !== expectedBootstrapMoves) {
    throw new Error('bootstrap bottom-side endpoint inventory mismatch: expected ' +
      expectedBootstrapMoves + ', received ' + assignment.movedEndpointCount);
  }

  // Optional diagnostic-only lane experiment: move one exact original-edge
  // endpoint to another wall side, re-slotting it with the destination side's
  // existing ports. The production allocator and graph layout remain untouched.
  let routePorts = assignment.ports;
  const laneMoves = options.laneMoves || (options.laneMove ? [options.laneMove] : []);
  const laneSeparations = [];
  for (const move of laneMoves) {
    const port = routePorts.find(item =>
      item.originalIndex === move.originalIndex && item.role === move.role
    );
    if (!port) throw new Error('targeted lane move did not match an allocated endpoint');
    const laneAssignment = buildAlternateSideAssignment(placement, routePorts, {
      subsystem: port.subsystem,
      neighborSubsystem: port.neighborSubsystem,
      currentSide: port.side,
      role: port.role,
      originalIndex: port.originalIndex
    }, move.side, options);
    if (laneAssignment.congested) {
      throw new Error('targeted lane move would congest destination side: spacing ' +
        laneAssignment.resultingPortSpacing);
    }
    routePorts = laneAssignment.ports;
    laneSeparations.push({
      originalIndex: move.originalIndex,
      role: move.role,
      subsystem: port.subsystem,
      neighborSubsystem: port.neighborSubsystem,
      fromSide: port.side,
      toSide: move.side,
      movedEndpointCount: laneAssignment.movedEndpointCount,
      resultingSidePortCount: laneAssignment.resultingSidePortCount,
      availableSideLength: laneAssignment.availableSideLength,
      resultingPortSpacing: laneAssignment.resultingPortSpacing
    });
  }
  // Keep the singular field for existing artifact consumers; expose the full
  // ordered sequence separately when multiple diagnostic moves are applied.
  const laneSeparation = laneSeparations.length === 1 ? laneSeparations[0] : null;

  const proxySize = options.proxySize ?? 3.5;
  const obstacleBuffer = options.obstacleBuffer ?? 1;
  const proxyDiagnostic = analyzeOuterProxyCorridors(
    placement, routePorts, {...options, proxySize, obstacleBuffer}
  );
  const expectedProxyCount = plan.inventory.crossSubsystemEdges * 2;
  if (proxyDiagnostic.metrics.outerProxyCount !== expectedProxyCount ||
      proxyDiagnostic.metrics.uniqueEndpointIdentities !== expectedProxyCount) {
    throw new Error('outer proxy inventory mismatch: expected ' + expectedProxyCount +
      ', received ' + proxyDiagnostic.metrics.outerProxyCount);
  }

  const placementMetrics = proxyDiagnostic.metrics;
  const placementBlockers = {
    containerOverlapPairs: placementMetrics.containerOverlapPairs,
    foreignContainerOverlapPairs: placementMetrics.foreignContainerOverlapPairs,
    foreignContainerBufferConflictPairs: placementMetrics.foreignContainerBufferConflictPairs,
    proxyOverlapPairs: placementMetrics.proxyOverlapPairs,
    proxyBufferConflictPairs: placementMetrics.proxyBufferConflictPairs
  };
  if (Object.values(placementBlockers).some(value => value !== 0)) {
    throw new Error('full proxy inventory is not corridor-clear: ' +
      JSON.stringify(placementBlockers));
  }
  if (!(placementMetrics.minimumBufferedForeignContainerClearance > 0) ||
      !(placementMetrics.minimumBufferedProxyClearance > 0)) {
    throw new Error('full proxy inventory has no positive buffer-aware clearance');
  }

  const perBundle = options.perBundle ?? 1;
  const selectedItems = selectBundleRepresentatives(plan, options.maxExternalEdges !== undefined
    ? {maxExternalEdges: options.maxExternalEdges} : {perBundle});
  const selectedBundleCount = new Set(selectedItems.map(item => item.bundleId)).size;
  const selectedPairCount = new Set(selectedItems.map(item =>
    JSON.stringify([item.fromSubsystem, item.toSubsystem])
  )).size;
  if (selectedBundleCount !== plan.bundles.length ||
      selectedPairCount !== plan.inventory.directedSubsystemPairs) {
    throw new Error('corridor matrix does not cover every directed bundle and subsystem pair');
  }

  const proxyByIdentity = new Map(proxyDiagnostic.proxies.map(proxy => [
    proxy.edgeRef + '\u0000' + proxy.role, proxy
  ]));
  const routeOrder = options.routeOrder || 'original';
  const routeItems = orderRouteItems(selectedItems, proxyByIdentity, routeOrder);

  const bootstrapSamples = selectedItems.filter(item =>
    item.fromSubsystem === selector.subsystem &&
    item.toSubsystem === selector.neighborSubsystem
  );
  if (bootstrapSamples.length === 0) {
    throw new Error('corridor matrix did not select a bootstrap exit representative');
  }
  for (const item of bootstrapSamples) {
    const sourceProxy = proxyByIdentity.get(item.edgeRef + '\u0000source');
    if (!sourceProxy || sourceProxy.side !== 'bottom') {
      throw new Error('bootstrap representative does not use the candidate bottom exit');
    }
  }

  // Route the whole representative matrix in one Libavoid transaction by
  // default. Splitting it into independent batches prevents Libavoid from
  // seeing previous routes and was the source of all measured route overlaps.
  const maxBatchSize = options.maxBatchSize ?? selectedItems.length;
  if (!Number.isInteger(maxBatchSize) || maxBatchSize < 1) {
    throw new RangeError('maxBatchSize must be a positive integer');
  }
  const routesById = new Map();
  const routingBatchByEdgeRef = new Map();
  let routingBatches = 0;
  for (let offset = 0; offset < routeItems.length; offset += maxBatchSize) {
    const batch = routeItems.slice(offset, offset + maxBatchSize);
    for (const item of batch) routingBatchByEdgeRef.set(item.edgeRef, routingBatches);
    const expectedIds = new Set(batch.map(item => routeIdFor(item.edgeRef)));
    const routingGraph = buildCorridorMatrixRoutingGraph(
      placement, proxyDiagnostic.proxies, batch
    );
    if (routingGraph.children.length !== placement.subsystemContainers.length +
        proxyDiagnostic.proxies.length) {
      throw new Error('routing obstacle inventory is incomplete');
    }
    const routingParameters = {
      routingType: 'orthogonal',
      shapeBufferDistance: obstacleBuffer,
      idealNudgingDistance: options.idealNudgingDistance ?? 6,
      segmentPenalty: 10,
      crossingPenalty: options.crossingPenalty ?? 1000,
      nudgeOrthogonalSegmentsConnectedToShapes:
        options.nudgeOrthogonalSegmentsConnectedToShapes ?? true,
      nudgeOrthogonalTouchingColinearSegments:
        options.nudgeOrthogonalTouchingColinearSegments ?? true,
      performUnifyingNudgingPreprocessingStep:
        options.performUnifyingNudgingPreprocessingStep ?? true,
      nudgeSharedPathsWithCommonEndPoint:
        options.nudgeSharedPathsWithCommonEndPoint ?? true
    };
    const batchRoutes = await routeEdges(routingGraph, routingParameters);
    if (!(batchRoutes instanceof Map) || batchRoutes.size !== expectedIds.size) {
      throw new Error('corridor matrix batch inventory mismatch: expected ' +
        expectedIds.size + ', received ' +
        (batchRoutes instanceof Map ? batchRoutes.size : 'non-Map'));
    }
    for (const [routeId, route] of batchRoutes) {
      if (!expectedIds.has(routeId)) {
        throw new Error('route returned for the wrong corridor batch: ' + routeId);
      }
      if (routesById.has(routeId)) {
        throw new Error('duplicate corridor matrix route: ' + routeId);
      }
      routesById.set(routeId, route);
    }
    for (const expectedId of expectedIds) {
      if (!batchRoutes.has(expectedId)) {
        throw new Error('missing route in corridor batch: ' + expectedId);
      }
    }
    routingBatches++;
  }

  const obstacleRects = placement.subsystemContainers.map(box =>
    ({subsystem: box.subsystem, rect: expandRect(box, obstacleBuffer)})
  );
  const routeRecords = [];
  const corridorResults = [];
  let boundaryAttachmentFailures = 0;
  let outwardFaceAttachmentFailures = 0;
  const outwardFaceAttachmentIssues = [];
  let nonFiniteRoutes = 0;
  let nonOrthogonalSegments = 0;
  let zeroLengthSegments = 0;
  let subsystemContainerObstructionPairs = 0;
  let unrelatedProxyObstructionPairs = 0;
  let totalRouteLength = 0;
  let totalSegments = 0;
  let totalBends = 0;

  for (const item of routeItems) {
    const route = routesById.get(routeIdFor(item.edgeRef));
    const sourceProxy = proxyByIdentity.get(item.edgeRef + '\u0000source');
    const targetProxy = proxyByIdentity.get(item.edgeRef + '\u0000target');
    if (!route || !sourceProxy || !targetProxy) {
      throw new Error('missing routed item or endpoint proxy: ' + item.edgeRef);
    }
    const points = routePoints(route);
    const finite = points.length >= 2 && points.every(point =>
      point && Number.isFinite(point.x) && Number.isFinite(point.y)
    );
    if (!finite) {
      nonFiniteRoutes++;
      continue;
    }
    if (!pointOnRectBoundary(route.sourcePoint, sourceProxy.rect) ||
        !pointOnRectBoundary(route.targetPoint, targetProxy.rect)) {
      boundaryAttachmentFailures++;
    }
    const sourceOutwardFaceOk = pointOnOutwardFace(route.sourcePoint, sourceProxy);
    const targetOutwardFaceOk = pointOnOutwardFace(route.targetPoint, targetProxy);
    const expectedRouteSourceSide = {
      left: 'west', right: 'east', top: 'north', bottom: 'south'
    }[sourceProxy.side];
    const expectedRouteTargetSide = {
      left: 'west', right: 'east', top: 'north', bottom: 'south'
    }[targetProxy.side];
    const sourceSideMatches = !route.sourceSide ||
      route.sourceSide === expectedRouteSourceSide;
    const targetSideMatches = !route.targetSide ||
      route.targetSide === expectedRouteTargetSide;
    if (!sourceOutwardFaceOk || !targetOutwardFaceOk ||
        !sourceSideMatches || !targetSideMatches) {
      outwardFaceAttachmentFailures++;
      outwardFaceAttachmentIssues.push({
        edgeRef: item.edgeRef,
        originalIndex: item.originalIndex,
        fromSubsystem: item.fromSubsystem,
        toSubsystem: item.toSubsystem,
        edgeType: item.edgeType,
        source: {
          outwardFaceOk: sourceOutwardFaceOk,
          routeSide: route.sourceSide || null,
          routeSideMatches: sourceSideMatches,
          expectedRouteSide: expectedRouteSourceSide,
          expectedSide: sourceProxy.side,
          attachmentPoint: route.sourcePoint,
          proxyRect: sourceProxy.rect
        },
        target: {
          outwardFaceOk: targetOutwardFaceOk,
          routeSide: route.targetSide || null,
          routeSideMatches: targetSideMatches,
          expectedRouteSide: expectedRouteTargetSide,
          expectedSide: targetProxy.side,
          attachmentPoint: route.targetPoint,
          proxyRect: targetProxy.rect
        }
      });
    }

    let routeLength = 0;
    let routeSegments = 0;
    for (let index = 1; index < points.length; index++) {
      const a = points[index - 1], b = points[index];
      const segmentLength = Math.hypot(b.x - a.x, b.y - a.y);
      routeSegments++;
      if (segmentLength <= EPSILON) zeroLengthSegments++;
      if (Math.abs(a.x - b.x) > EPSILON && Math.abs(a.y - b.y) > EPSILON) {
        nonOrthogonalSegments++;
      }
      routeLength += segmentLength;
      if (Math.abs(a.x - b.x) <= EPSILON || Math.abs(a.y - b.y) <= EPSILON) {
        for (const obstacle of obstacleRects) {
          if (segmentHitsRectInterior(a, b, obstacle.rect)) {
            subsystemContainerObstructionPairs++;
          }
        }
        const endpointProxyIds = new Set([sourceProxy.id, targetProxy.id]);
        for (const proxy of proxyDiagnostic.proxies) {
          if (endpointProxyIds.has(proxy.id)) continue;
          if (segmentHitsRectInterior(a, b, expandRect(proxy.rect, obstacleBuffer))) {
            unrelatedProxyObstructionPairs++;
          }
        }
      }
    }
    totalRouteLength += routeLength;
    totalSegments += routeSegments;
    totalBends += Math.max(0, points.length - 2);
    const record = {
      edgeRef: item.edgeRef,
      originalIndex: item.originalIndex,
      from: item.edge.from,
      to: item.edge.to,
      type: item.edgeType,
      fromSubsystem: item.fromSubsystem,
      toSubsystem: item.toSubsystem,
      bundleId: item.bundleId,
      sourceProxySide: sourceProxy.side,
      targetProxySide: targetProxy.side,
      routeSourceSide: route.sourceSide || null,
      routeTargetSide: route.targetSide || null,
      sourcePortId: buildOutwardProxyPort(sourceProxy).id,
      targetPortId: buildOutwardProxyPort(targetProxy).id,
      routingBatch: routingBatchByEdgeRef.get(item.edgeRef),
      points,
      length: Number(routeLength.toFixed(2)),
      segments: routeSegments,
      bends: Math.max(0, points.length - 2)
    };
    routeRecords.push(record);
    corridorResults.push({
      bundleId: item.bundleId,
      fromSubsystem: item.fromSubsystem,
      toSubsystem: item.toSubsystem,
      edgeType: item.edgeType,
      edgeRef: item.edgeRef,
      originalIndex: item.originalIndex,
      sourceSide: sourceProxy.side,
      targetSide: targetProxy.side,
      routingBatch: record.routingBatch,
      length: record.length,
      segments: routeSegments,
      bends: record.bends
    });
  }

  const routePairMetrics = measureRoutePairs(routeRecords);
  const routePairOverlapDetails = measureRoutePairDetails(routeRecords);
  const expectedRouteCount = selectedItems.length;
  if (routesById.size !== expectedRouteCount || routeRecords.length !== expectedRouteCount) {
    throw new Error('corridor matrix route inventory is incomplete');
  }

  const metrics = {
    graphNodes: plan.inventory.nodes,
    originalEdges: plan.inventory.edges,
    internalEdges: plan.inventory.internalEdges,
    externalEdges: plan.inventory.crossSubsystemEdges,
    directedSubsystemPairs: plan.inventory.directedSubsystemPairs,
    edgeTypeBundles: plan.inventory.bundles,
    outerProxies: proxyDiagnostic.metrics.outerProxyCount,
    bootstrapMovedEndpoints: assignment.movedEndpointCount,
    bootstrapCandidateSide: 'bottom',
    laneSeparation,
    laneSeparations,
    proxySize,
    selectionStrategy: options.maxExternalEdges !== undefined ? 'round-robin-max-external-edges' : 'per-bundle',
    selectedPerBundle: options.maxExternalEdges !== undefined ? null : perBundle,
    requestedExternalEdgeLimit: options.maxExternalEdges ?? null,
    selectedRoutes: selectedItems.length,
    routeOrder,
    coveredBundles: selectedBundleCount,
    coveredDirectedSubsystemPairs: selectedPairCount,
    routingBatches,
    maxBatchSize,
    routingParameters: {
      crossingPenalty: options.crossingPenalty ?? 1000,
      idealNudgingDistance: options.idealNudgingDistance ?? 6,
      nudgeOrthogonalSegmentsConnectedToShapes:
        options.nudgeOrthogonalSegmentsConnectedToShapes ?? true,
      nudgeOrthogonalTouchingColinearSegments:
        options.nudgeOrthogonalTouchingColinearSegments ?? true,
      performUnifyingNudgingPreprocessingStep:
        options.performUnifyingNudgingPreprocessingStep ?? true,
      nudgeSharedPathsWithCommonEndPoint:
        options.nudgeSharedPathsWithCommonEndPoint ?? true,
      portDirectionPenalty: 'library-default'
    },
    boundaryAttachmentFailures,
    outwardFaceAttachmentFailures,
    nonFiniteRoutes,
    nonOrthogonalSegments,
    zeroLengthSegments,
    subsystemContainerObstructionPairs,
    unrelatedProxyObstructionPairs,
    totalRouteLength: Number(totalRouteLength.toFixed(2)),
    averageRouteLength: routeRecords.length
      ? Number((totalRouteLength / routeRecords.length).toFixed(2)) : 0,
    totalSegments,
    averageBends: routeRecords.length
      ? Number((totalBends / routeRecords.length).toFixed(2)) : 0,
    routePairMetrics,
    proxyPlacement: {
      containerOverlapPairs: placementMetrics.containerOverlapPairs,
      foreignContainerOverlapPairs: placementMetrics.foreignContainerOverlapPairs,
      foreignContainerBufferConflictPairs: placementMetrics.foreignContainerBufferConflictPairs,
      proxyOverlapPairs: placementMetrics.proxyOverlapPairs,
      proxyBufferConflictPairs: placementMetrics.proxyBufferConflictPairs,
      minimumBufferedForeignContainerClearance:
        placementMetrics.minimumBufferedForeignContainerClearance,
      minimumBufferedProxyClearance: placementMetrics.minimumBufferedProxyClearance
    },
    elapsedMs: Date.now() - started
  };

  const validationIssues = [];
  if (boundaryAttachmentFailures) validationIssues.push(
    'proxy boundary attachment failures: ' + boundaryAttachmentFailures
  );
  if (outwardFaceAttachmentFailures) validationIssues.push(
    'proxy outward-face attachment failures: ' + outwardFaceAttachmentFailures
  );
  if (nonFiniteRoutes) validationIssues.push('non-finite routes: ' + nonFiniteRoutes);
  if (nonOrthogonalSegments) validationIssues.push(
    'non-orthogonal segments: ' + nonOrthogonalSegments
  );
  if (zeroLengthSegments) validationIssues.push('zero-length segments: ' + zeroLengthSegments);
  if (subsystemContainerObstructionPairs) validationIssues.push(
    'buffer-expanded subsystem-container obstructions: ' + subsystemContainerObstructionPairs
  );
  if (unrelatedProxyObstructionPairs) validationIssues.push(
    'unrelated outer-proxy obstructions: ' + unrelatedProxyObstructionPairs
  );
  if (routePairMetrics.overlapPairs) validationIssues.push(
    'overlapping route pairs: ' + routePairMetrics.overlapPairs
  );

  return {
    schemaVersion: 1,
    experiment: 'inter-subsystem-outer-proxy-corridor-matrix-smoke',
    diagnosticOnly: true,
    completeOriginalEdgeRouting: false,
    geometryAccepted: false,
    validation: {passed: validationIssues.length === 0, issues: validationIssues},
    metrics,
    outwardFaceAttachmentIssues,
    routePairDiagnostics: {overlapPairs: routePairOverlapDetails},
    corridors: corridorResults,
    routes: routeRecords
  };
}

module.exports = {
  selectBundleRepresentatives,
  orderRouteItems,
  buildOutwardProxyPort,
  buildCorridorMatrixRoutingGraph,
  pointOnRectBoundary,
  pointOnOutwardFace,
  segmentHitsRectInterior,
  runOuterProxyCorridorMatrixSmoke
};

if (require.main === module) {
  const ELK = require('elkjs');
  const args = process.argv.slice(2);
  let graphPath = path.join(__dirname, '../analysis/graph.json');
  let outputPath = null;
  const options = {};
  for (const arg of args) {
    if (arg.startsWith('--max-external-edges=')) {
      options.maxExternalEdges = Number(arg.slice('--max-external-edges='.length));
    } else if (arg.startsWith('--per-bundle=')) {
      options.perBundle = Number(arg.slice('--per-bundle='.length));
    } else if (arg.startsWith('--max-batch-size=')) {
      options.maxBatchSize = Number(arg.slice('--max-batch-size='.length));
    } else if (arg.startsWith('--crossing-penalty=')) {
      options.crossingPenalty = Number(arg.slice('--crossing-penalty='.length));
    } else if (arg.startsWith('--ideal-nudging-distance=')) {
      options.idealNudgingDistance = Number(arg.slice('--ideal-nudging-distance='.length));
    } else if (arg.startsWith('--route-order=')) {
      options.routeOrder = arg.slice('--route-order='.length);
    } else if (arg.startsWith('--lane-move=')) {
      const [originalIndex, role, side, ...extra] = arg.slice('--lane-move='.length).split(':');
      if (extra.length || !/^\d+$/.test(originalIndex)) {
        throw new Error('--lane-move must use originalIndex:role:side');
      }
      options.laneMoves = options.laneMoves || [];
      options.laneMoves.push({originalIndex: Number(originalIndex), role, side});
    } else if (arg.startsWith('--lane-move-original-index=')) {
      options.laneMove = options.laneMove || {};
      options.laneMove.originalIndex = Number(arg.slice('--lane-move-original-index='.length));
    } else if (arg.startsWith('--lane-move-role=')) {
      options.laneMove = options.laneMove || {};
      options.laneMove.role = arg.slice('--lane-move-role='.length);
    } else if (arg.startsWith('--lane-move-side=')) {
      options.laneMove = options.laneMove || {};
      options.laneMove.side = arg.slice('--lane-move-side='.length);
    } else if (arg.startsWith('--nudging=')) {
      const mode = arg.slice('--nudging='.length);
      if (mode !== 'on' && mode !== 'off') {
        throw new Error('--nudging must be on or off');
      }
      const enabled = mode === 'on';
      options.nudgeOrthogonalSegmentsConnectedToShapes = enabled;
      options.nudgeOrthogonalTouchingColinearSegments = enabled;
      options.performUnifyingNudgingPreprocessingStep = enabled;
      options.nudgeSharedPathsWithCommonEndPoint = enabled;
    } else if (arg.startsWith('--write=')) {
      outputPath = path.resolve(arg.slice('--write='.length));
    } else if (!arg.startsWith('--')) {
      graphPath = arg;
    } else {
      throw new Error('Unknown argument: ' + arg);
    }
  }
  const requestedLaneMoves = [
    ...(options.laneMoves || []),
    ...(options.laneMove ? [options.laneMove] : [])
  ];
  if (requestedLaneMoves.some(move => !Number.isInteger(move.originalIndex) ||
      !['source', 'target'].includes(move.role) ||
      !['left', 'right', 'top', 'bottom'].includes(move.side))) {
    throw new Error('lane moves require valid originalIndex, role, and side values');
  }
  if (new Set(requestedLaneMoves.map(move => move.originalIndex + ':' + move.role)).size !==
      requestedLaneMoves.length) {
    throw new Error('lane moves must target unique originalIndex + role endpoints');
  }
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  import('@mr_mint/elkjs-libavoid').then(({routeEdges}) =>
    runOuterProxyCorridorMatrixSmoke(
      graph, new ELK({algorithms: ['layered']}), routeEdges, options
    )
  ).then(result => {
    if (outputPath) {
      fs.mkdirSync(path.dirname(outputPath), {recursive: true});
      fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
    }
    const {routes, ...summary} = result;
    console.log(JSON.stringify(summary, null, 2));
    if (!result.validation.passed) process.exitCode = 1;
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
