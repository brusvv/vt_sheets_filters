'use strict';

const {buildSubsystemPortalGeometry, validateRouteAgainstWallGeometry} = require('./two-level-portal-geometry.cjs');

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
  return true;
}

function buildPortalSmokeGraph(geometry, suffix, proxyY = 48, proxyRects = null) {
  const proxies = proxyRects || {
    inner: {x: 92, y: proxyY - 2, width: 4, height: 4},
    outer: {x: 102, y: proxyY - 2, width: 4, height: 4}
  };
  return {
    id: 'portal-libavoid-smoke:' + suffix,
    children: [
      {id: 'inner-proxy', ...proxies.inner},
      {id: 'outer-proxy', ...proxies.outer},
      ...geometry.wallObstacles.map(wall => ({
        id: suffix + ':' + wall.id,
        x: wall.x, y: wall.y, width: wall.width, height: wall.height
      }))
    ],
    edges: [{id: 'portal-smoke-edge', source: 'inner-proxy', target: 'outer-proxy'}]
  };
}

function sideProxyRects(side, coordinate) {
  if (side === 'top') return {
    inner: {x: coordinate - 2, y: 4, width: 4, height: 4},
    outer: {x: coordinate - 2, y: -6, width: 4, height: 4}
  };
  if (side === 'bottom') return {
    inner: {x: coordinate - 2, y: 92, width: 4, height: 4},
    outer: {x: coordinate - 2, y: 102, width: 4, height: 4}
  };
  if (side === 'left') return {
    inner: {x: 4, y: coordinate - 2, width: 4, height: 4},
    outer: {x: -6, y: coordinate - 2, width: 4, height: 4}
  };
  return {
    inner: {x: 92, y: coordinate - 2, width: 4, height: 4},
    outer: {x: 102, y: coordinate - 2, width: 4, height: 4}
  };
}

function routeCrossesPortal(points, portal, container, wallThickness) {
  const horizontalWall = portal.side === 'top' || portal.side === 'bottom';
  const coordinate = horizontalWall ? portal.center.x : portal.center.y;
  const boundary = portal.side === 'top' ? container.y :
    portal.side === 'bottom' ? container.y + container.height :
    portal.side === 'left' ? container.x : container.x + container.width;
  const slabMin = portal.side === 'top' || portal.side === 'left'
    ? boundary : boundary - wallThickness;
  const slabMax = slabMin + wallThickness;
  return points.slice(1).some((point, index) => {
    const a = points[index], b = point;
    if (horizontalWall) {
      return Math.abs(a.x - b.x) <= 1e-6 &&
        Math.min(a.x, b.x) <= portal.center.x + portal.width / 2 &&
        Math.max(a.x, b.x) >= portal.center.x - portal.width / 2 &&
        Math.min(a.y, b.y) <= slabMin + wallThickness + 1e-6 &&
        Math.max(a.y, b.y) >= slabMin - 1e-6 &&
        a.x >= portal.center.x - portal.width / 2 - 1e-6 &&
        a.x <= portal.center.x + portal.width / 2 + 1e-6;
    }
    return Math.abs(a.y - b.y) <= 1e-6 &&
      Math.min(a.x, b.x) <= slabMax + 1e-6 &&
      Math.max(a.x, b.x) >= slabMin - 1e-6 &&
      a.y >= portal.center.y - portal.width / 2 - 1e-6 &&
      a.y <= portal.center.y + portal.width / 2 + 1e-6;
  });
}

function countWallObstructionPairs(points, wallObstacles) {
  let count = 0;
  for (let index = 1; index < points.length; index++) {
    for (const wall of wallObstacles) {
      if (segmentHitsRectInterior(points[index - 1], points[index], wall)) count++;
    }
  }
  return count;
}

async function runPortalLibavoidSmoke(routeEdges) {
  const container = {x: 0, y: 0, width: 100, height: 100};
  const portal = {
    edgeRef: 'smoke-edge',
    originalIndex: 0,
    role: 'source',
    subsystem: 'smoke',
    side: 'right',
    center: {x: 100, y: 50},
    width: 24
  };
  const geometry = buildSubsystemPortalGeometry(container, [portal], {
    wallThickness: 2,
    obstacleBuffer: 1,
    epsilon: 0.05
  });

  const graph = buildPortalSmokeGraph(geometry, 'single', 50);

  const routes = await routeEdges(graph, {
    routingType: 'orthogonal',
    shapeBufferDistance: 1,
    idealNudgingDistance: 2,
    segmentPenalty: 10,
    crossingPenalty: 0
  });
  if (!(routes instanceof Map) || routes.size !== 1 || !routes.has('portal-smoke-edge')) {
    throw new Error('Libavoid did not return exactly one route for the portal smoke edge');
  }

  const route = routes.get('portal-smoke-edge');
  const points = routePoints(route);
  if (points.length < 2 || points.some(point =>
    !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error('Libavoid returned non-finite or incomplete portal route points');
  }

  const proxyRects = {
    source: {x: 92, y: 48, width: 4, height: 4},
    target: {x: 102, y: 48, width: 4, height: 4}
  };
  const proxyAttachmentFailures =
    Number(!pointOnRectBoundary(route.sourcePoint, proxyRects.source)) +
    Number(!pointOnRectBoundary(route.targetPoint, proxyRects.target));
  if (proxyAttachmentFailures !== 0) {
    throw new Error('Libavoid route endpoints are not attached to the expected proxy boundaries');
  }

  let nonOrthogonalSegments = 0;
  let wallObstructionPairs = 0;
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index];
    if (Math.abs(a.x - b.x) > 1e-6 && Math.abs(a.y - b.y) > 1e-6) {
      nonOrthogonalSegments++;
    }
  }
  const portalWallValidation = validateRouteAgainstWallGeometry(points, geometry, portal);
  wallObstructionPairs = portalWallValidation.wallObstructionPairs;

  const portalMin = portal.center.y - portal.width / 2;
  const portalMax = portal.center.y + portal.width / 2;
  const crossesWall = points.slice(1).some((point, index) => {
    const a = points[index], b = point;
    return Math.abs(a.y - b.y) <= 1e-6 &&
      Math.min(a.x, b.x) <= 98 + 1e-6 &&
      Math.max(a.x, b.x) >= 100 - 1e-6 &&
      a.y >= portalMin - 1e-6 && a.y <= portalMax + 1e-6;
  });

  if (nonOrthogonalSegments !== 0) throw new Error('portal route is not orthogonal');
  if (wallObstructionPairs !== 0) throw new Error('portal route intersects a solid wall segment');
  if (!crossesWall) throw new Error('route did not cross the subsystem wall through the allocated portal');

  // Negative control: with no portal, the closed subsystem frame must not
  // admit a route from the inside proxy to the outside proxy.
  const closedGeometry = buildSubsystemPortalGeometry(container, [], {
    wallThickness: 2,
    obstacleBuffer: 1,
    epsilon: 0.05
  });
  let closedWallRouteRejected = false;
  let closedWallRouterReturnedInvalidRoute = false;
  let closedRoutes = null;
  closedRoutes = await routeEdges(
      buildPortalSmokeGraph(closedGeometry, 'closed-wall', 50),
      {
        routingType: 'orthogonal',
        shapeBufferDistance: 1,
        idealNudgingDistance: 2,
        segmentPenalty: 10,
        crossingPenalty: 0
      }
    );
  if (!(closedRoutes instanceof Map)) {
    throw new TypeError('Libavoid closed-wall control must return a Map');
  }
  if (closedRoutes.size > 1 || (closedRoutes.size === 1 && !closedRoutes.has('portal-smoke-edge'))) {
    throw new Error('Libavoid closed-wall control returned an unexpected route inventory');
  }
  const closedRoute = closedRoutes.get('portal-smoke-edge');
    if (!closedRoute) {
      closedWallRouteRejected = true;
    } else {
      const closedPoints = routePoints(closedRoute);
      if (closedPoints.some(point => !point ||
          !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
        throw new Error('closed-wall control returned non-finite route points');
      }
      const closedValidation = validateRouteAgainstWallGeometry(
        closedPoints, closedGeometry
      );
      // Libavoid can return a direct fallback through an obstacle when the
      // endpoint pair is impossible. The geometry validator must reject it.
      closedWallRouterReturnedInvalidRoute = !closedValidation.valid;
      closedWallRouteRejected = closedWallRouterReturnedInvalidRoute;
    }
  if (!closedWallRouteRejected) {
    const diagnosticRoute = closedRoutes.get('portal-smoke-edge');
    const diagnosticPoints = diagnosticRoute ? routePoints(diagnosticRoute) : [];
    throw new Error('Closed-wall route was not rejected by the geometry guard: ' +
      JSON.stringify({
        points: diagnosticPoints,
        wallObstructionPairs: diagnosticPoints.length
          ? countWallObstructionPairs(diagnosticPoints, closedGeometry.wallObstacles) : null,
        wallObstacles: closedGeometry.wallObstacles
      }));
  }

  // Clearance negative control: align both proxies just outside the opening.
  // A direct fallback through the adjacent wall is acceptable only if the
  // shared geometry validator classifies it as invalid; a missing route is
  // also a valid fail-closed outcome.
  const outsideClearanceY = portalMax + 1;
  const outsideClearanceRoutes = await routeEdges(
    buildPortalSmokeGraph(geometry, 'outside-clearance', outsideClearanceY),
    {
      routingType: 'orthogonal',
      shapeBufferDistance: 1,
      idealNudgingDistance: 2,
      segmentPenalty: 10,
      crossingPenalty: 0
    }
  );
  if (!(outsideClearanceRoutes instanceof Map) || outsideClearanceRoutes.size > 1 ||
      (outsideClearanceRoutes.size === 1 && !outsideClearanceRoutes.has('portal-smoke-edge'))) {
    throw new Error('outside-clearance control returned an unexpected route inventory');
  }
  const outsideClearanceRoute = outsideClearanceRoutes.get('portal-smoke-edge');
  let outsideClearanceRouteRejected = !outsideClearanceRoute;
  let outsideClearanceReroutedThroughPortal = false;
  let outsideClearanceObstructionPairs = 0;
  if (outsideClearanceRoute) {
    const outsidePoints = routePoints(outsideClearanceRoute);
    if (outsidePoints.some(point => !point ||
        !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      throw new Error('outside-clearance control returned non-finite route points');
    }
    const outsideValidation = validateRouteAgainstWallGeometry(outsidePoints, geometry, portal);
    outsideClearanceObstructionPairs = outsideValidation.wallObstructionPairs;
    outsideClearanceRouteRejected = !outsideValidation.valid;
    const crossesAllocatedPortal = outsidePoints.slice(1).some((point, index) => {
      const a = outsidePoints[index], b = point;
      return Math.abs(a.y - b.y) <= 1e-6 &&
        Math.min(a.x, b.x) <= 98 + 1e-6 &&
        Math.max(a.x, b.x) >= 100 - 1e-6 &&
        a.y >= portalMin - 1e-6 && a.y <= portalMax + 1e-6;
    });
    if (outsideValidation.valid && !crossesAllocatedPortal) {
      throw new Error('outside-clearance route avoided wall intersections without using the allocated portal');
    }
    outsideClearanceReroutedThroughPortal = outsideValidation.valid && crossesAllocatedPortal;
  }
  // Either Libavoid refuses the route, the post-route guard rejects a wall
  // crossing, or Libavoid bends the route back through the allocated portal.
  // All three outcomes prevent an unintended crossing of the solid wall.

  // Buffer-boundary integration control. One route is aligned just inside
  // the usable interval; the second is aligned inside the raw opening but
  // outside the interval left after Libavoid buffers adjacent wall shapes.
  const bufferSafeY = portalMin + geometry.obstacleBuffer + geometry.epsilon + 0.5;
  const bufferSafeRoutes = await routeEdges(
    buildPortalSmokeGraph(geometry, 'buffer-safe', bufferSafeY),
    {
      routingType: 'orthogonal',
      shapeBufferDistance: geometry.obstacleBuffer,
      idealNudgingDistance: 2,
      segmentPenalty: 10,
      crossingPenalty: 0
    }
  );
  const bufferSafeRoute = bufferSafeRoutes instanceof Map
    ? bufferSafeRoutes.get('portal-smoke-edge') : null;
  if (!bufferSafeRoute) {
    throw new Error('Libavoid did not route through the buffer-safe portal interval');
  }
  const bufferSafePoints = routePoints(bufferSafeRoute);
  const bufferSafeValidation = validateRouteAgainstWallGeometry(
    bufferSafePoints, geometry, portal
  );
  if (!bufferSafeValidation.valid) {
    throw new Error('Libavoid route at the buffer-safe boundary failed validation: ' +
      JSON.stringify(bufferSafeValidation));
  }

  const bufferUnsafeY = portalMin + geometry.obstacleBuffer + geometry.epsilon - 0.5;
  const bufferUnsafeRoutes = await routeEdges(
    buildPortalSmokeGraph(geometry, 'buffer-unsafe', bufferUnsafeY),
    {
      routingType: 'orthogonal',
      shapeBufferDistance: geometry.obstacleBuffer,
      idealNudgingDistance: 2,
      segmentPenalty: 10,
      crossingPenalty: 0
    }
  );
  if (!(bufferUnsafeRoutes instanceof Map) || bufferUnsafeRoutes.size > 1 ||
      (bufferUnsafeRoutes.size === 1 && !bufferUnsafeRoutes.has('portal-smoke-edge'))) {
    throw new Error('buffer-boundary control returned an unexpected route inventory');
  }
  const bufferUnsafeRoute = bufferUnsafeRoutes.get('portal-smoke-edge');
  let bufferUnsafeRouteRejected = !bufferUnsafeRoute;
  let bufferUnsafeReroutedIntoSafeOpening = false;
  let bufferUnsafeObstructionPairs = 0;
  if (bufferUnsafeRoute) {
    const bufferUnsafePoints = routePoints(bufferUnsafeRoute);
    if (bufferUnsafePoints.some(point => !point ||
        !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      throw new Error('buffer-boundary control returned non-finite route points');
    }
    const bufferUnsafeValidation = validateRouteAgainstWallGeometry(
      bufferUnsafePoints, geometry, portal
    );
    bufferUnsafeObstructionPairs = bufferUnsafeValidation.wallObstructionPairs;
    bufferUnsafeRouteRejected = !bufferUnsafeValidation.valid;
    bufferUnsafeReroutedIntoSafeOpening = bufferUnsafeValidation.valid;
  }

  // Multi-portal control: the same wall has two independent openings. A route
  // whose proxies are aligned with the first portal must use that opening and
  // must not leak through the second one.
  const multiPortals = [
    {...portal, edgeRef: 'smoke-edge-a', originalIndex: 0,
      center: {x: 100, y: 30}, width: 18},
    {...portal, edgeRef: 'smoke-edge-b', originalIndex: 1,
      center: {x: 100, y: 70}, width: 18}
  ];
  const multiGeometry = buildSubsystemPortalGeometry(container, multiPortals, {
    wallThickness: 2,
    obstacleBuffer: 1,
    epsilon: 0.05
  });
  const multiRoutes = await routeEdges(
    buildPortalSmokeGraph(multiGeometry, 'multi-portal', 30),
    {
      routingType: 'orthogonal',
      shapeBufferDistance: 1,
      idealNudgingDistance: 2,
      segmentPenalty: 10,
      crossingPenalty: 0
    }
  );
  const multiRoute = multiRoutes instanceof Map
    ? multiRoutes.get('portal-smoke-edge') : null;
  if (!multiRoute) throw new Error('Libavoid did not route the multi-portal fixture');
  const multiPoints = routePoints(multiRoute);
  if (multiPoints.some(point => !point ||
      !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error('multi-portal fixture returned non-finite route points');
  }
  const firstPortal = multiPortals[0];
  const secondPortal = multiPortals[1];
  const crossedFirstPortal = multiPoints.slice(1).some((point, index) => {
    const a = multiPoints[index], b = point;
    return Math.abs(a.y - b.y) <= 1e-6 &&
      Math.min(a.x, b.x) <= 98 + 1e-6 &&
      Math.max(a.x, b.x) >= 100 - 1e-6 &&
      a.y >= firstPortal.center.y - firstPortal.width / 2 &&
      a.y <= firstPortal.center.y + firstPortal.width / 2;
  });
  const crossedSecondPortal = multiPoints.slice(1).some((point, index) => {
    const a = multiPoints[index], b = point;
    return Math.abs(a.y - b.y) <= 1e-6 &&
      Math.min(a.x, b.x) <= 98 + 1e-6 &&
      Math.max(a.x, b.x) >= 100 - 1e-6 &&
      a.y >= secondPortal.center.y - secondPortal.width / 2 &&
      a.y <= secondPortal.center.y + secondPortal.width / 2;
  });
  const multiPortalValidation = validateRouteAgainstWallGeometry(multiPoints, multiGeometry, firstPortal);
  const multiPortalWallObstructions = multiPortalValidation.wallObstructionPairs;
  if (!crossedFirstPortal || crossedSecondPortal || !multiPortalValidation.valid) {
    throw new Error('multi-portal route did not use only its intended portal');
  }

  // Exercise the real Libavoid wrapper on every wall side and at both
  // corner-adjacent portal positions on each side. These are integration
  // fixtures, not only pure geometry/validator assertions.
  const sideIntegrationFixtures = [
    {side: 'top', coordinate: 6}, {side: 'top', coordinate: 94},
    {side: 'right', coordinate: 6}, {side: 'right', coordinate: 94},
    {side: 'bottom', coordinate: 6}, {side: 'bottom', coordinate: 94},
    {side: 'left', coordinate: 6}, {side: 'left', coordinate: 94}
  ];
  let sideIntegrationRouteCount = 0;
  let sideIntegrationWallObstructions = 0;
  let sideIntegrationPortalMisses = 0;
  for (const [index, fixture] of sideIntegrationFixtures.entries()) {
    const center = fixture.side === 'top' ? {x: fixture.coordinate, y: 0} :
      fixture.side === 'bottom' ? {x: fixture.coordinate, y: 100} :
      fixture.side === 'left' ? {x: 0, y: fixture.coordinate} :
      {x: 100, y: fixture.coordinate};
    const sidePortal = {
      edgeRef: 'side-integration-' + index,
      originalIndex: index,
      role: 'source',
      subsystem: 'smoke',
      side: fixture.side,
      center,
      width: 4
    };
    const sideGeometry = buildSubsystemPortalGeometry(container, [sidePortal], {
      wallThickness: 2, obstacleBuffer: 1, epsilon: 0.05
    });
    const proxies = sideProxyRects(fixture.side, fixture.coordinate);
    const sideRoutes = await routeEdges(
      buildPortalSmokeGraph(sideGeometry, 'side-' + index, 48, proxies),
      {
        routingType: 'orthogonal',
        shapeBufferDistance: 1,
        idealNudgingDistance: 2,
        segmentPenalty: 10,
        crossingPenalty: 0
      }
    );
    if (!(sideRoutes instanceof Map) || sideRoutes.size !== 1 ||
        !sideRoutes.has('portal-smoke-edge')) {
      throw new Error('Libavoid did not route side/corner fixture ' +
        fixture.side + ':' + fixture.coordinate);
    }
    const sideRoute = sideRoutes.get('portal-smoke-edge');
    const sidePoints = routePoints(sideRoute);
    if (sidePoints.some(point => !point ||
        !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      throw new Error('side/corner fixture returned non-finite route points');
    }
    const sideValidation = validateRouteAgainstWallGeometry(sidePoints, sideGeometry, sidePortal);
    sideIntegrationWallObstructions += sideValidation.wallObstructionPairs;
    if (!sideValidation.valid ||
        !routeCrossesPortal(sidePoints, sidePortal, container, 2)) {
      sideIntegrationPortalMisses++;
      throw new Error('Libavoid route did not use its sole allocated ' +
        fixture.side + ' portal at ' + fixture.coordinate + ': ' +
        JSON.stringify({points: sidePoints, validation: sideValidation}));
    }
    const attachmentFailures =
      Number(!pointOnRectBoundary(sideRoute.sourcePoint, proxies.inner)) +
      Number(!pointOnRectBoundary(sideRoute.targetPoint, proxies.outer));
    if (attachmentFailures !== 0) {
      throw new Error('side/corner fixture proxy attachment failed: ' +
        fixture.side + ':' + fixture.coordinate);
    }
    sideIntegrationRouteCount++;
  }

  return {
    routes: routes.size,
    points: points.length,
    bends: Math.max(0, points.length - 2),
    nonOrthogonalSegments,
    wallObstructionPairs,
    proxyAttachmentFailures,
    closedWallRouteRejected,
    closedWallRouterReturnedInvalidRoute,
    multiPortalCount: multiGeometry.portals.length,
    multiPortalWallObstructions,
    multiPortalUsedIntendedOpening: crossedFirstPortal && !crossedSecondPortal,
    portalCrossingY: points.find((point, index) => index > 0 &&
      Math.abs(point.y - points[index - 1].y) <= 1e-6 &&
      Math.min(point.x, points[index - 1].x) <= 98 + 1e-6 &&
      Math.max(point.x, points[index - 1].x) >= 100 - 1e-6)?.y ?? null,
    portalWidth: portal.width,
    wallSegments: geometry.wallObstacles.length,
    sideIntegrationFixtureCount: sideIntegrationFixtures.length,
    sideIntegrationRouteCount,
    sideIntegrationWallObstructions,
    sideIntegrationPortalMisses,
    portalIdentityMismatches: portalWallValidation.portalIdentityMismatches,
    bufferSafeRouteAccepted: bufferSafeValidation.valid,
    bufferUnsafeRouteRejected,
    bufferUnsafeReroutedIntoSafeOpening,
    bufferUnsafeObstructionPairs
  };
}

module.exports = {runPortalLibavoidSmoke};

if (require.main === module) {
  import('@mr_mint/elkjs-libavoid').then(({routeEdges}) =>
    runPortalLibavoidSmoke(routeEdges)
  ).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
