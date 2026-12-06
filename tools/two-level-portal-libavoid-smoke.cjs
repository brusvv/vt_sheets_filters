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

function buildPortalSmokeGraph(geometry, suffix, proxyY = 48) {
  return {
    id: 'portal-libavoid-smoke:' + suffix,
    children: [
      {id: 'inner-proxy', x: 92, y: proxyY - 2, width: 4, height: 4},
      {id: 'outer-proxy', x: 102, y: proxyY - 2, width: 4, height: 4},
      ...geometry.wallObstacles.map(wall => ({
        id: suffix + ':' + wall.id,
        x: wall.x, y: wall.y, width: wall.width, height: wall.height
      }))
    ],
    edges: [{id: 'portal-smoke-edge', source: 'inner-proxy', target: 'outer-proxy'}]
  };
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
  const portalWallValidation = validateRouteAgainstWallGeometry(points, geometry);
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
    const outsideValidation = validateRouteAgainstWallGeometry(outsidePoints, geometry);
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
  const multiPortalValidation = validateRouteAgainstWallGeometry(multiPoints, multiGeometry);
  const multiPortalWallObstructions = multiPortalValidation.wallObstructionPairs;
  if (!crossedFirstPortal || crossedSecondPortal || !multiPortalValidation.valid) {
    throw new Error('multi-portal route did not use only its intended portal');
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
    wallSegments: geometry.wallObstacles.length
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
