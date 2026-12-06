'use strict';

const {buildSubsystemPortalGeometry} = require('./two-level-portal-geometry.cjs');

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

  const graph = {
    id: 'portal-libavoid-smoke',
    children: [
      {id: 'inner-proxy', x: 92, y: 48, width: 4, height: 4},
      {id: 'outer-proxy', x: 102, y: 48, width: 4, height: 4},
      ...geometry.wallObstacles.map(wall => ({
        id: wall.id,
        x: wall.x, y: wall.y, width: wall.width, height: wall.height
      }))
    ],
    edges: [{id: 'portal-smoke-edge', source: 'inner-proxy', target: 'outer-proxy'}]
  };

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
    for (const wall of geometry.wallObstacles) {
      if (segmentHitsRectInterior(a, b, wall)) wallObstructionPairs++;
    }
  }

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

  return {
    routes: routes.size,
    points: points.length,
    bends: Math.max(0, points.length - 2),
    nonOrthogonalSegments,
    wallObstructionPairs,
    proxyAttachmentFailures,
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
