'use strict';

const EPSILON = 1e-6;

function buildReservationObstacles(route, reservationPrefix, thickness = 0.1, segmentIndices = null, endpointClearance = 0, segmentExtension = 0) {
  if (!route || !Array.isArray(route.points) || route.points.length < 3) {
    throw new TypeError('route with at least one interior segment is required');
  }
  if (typeof reservationPrefix !== 'string' || !reservationPrefix) {
    throw new TypeError('reservationPrefix is required');
  }
  if (!Number.isFinite(thickness) || thickness <= 0) {
    throw new RangeError('reservation thickness must be positive and finite');
  }

  if (!Number.isFinite(endpointClearance) || endpointClearance < 0) {
    throw new RangeError('endpoint clearance must be finite and non-negative');
  }
  if (!Number.isFinite(segmentExtension) || segmentExtension < 0) {
    throw new RangeError('segment extension must be finite and non-negative');
  }

  const obstacles = [];
  // By default, reserve only interior segments. An explicit segment list may
  // include endpoint-adjacent segments; endpointClearance trims a small escape
  // window at the actual proxy attachment point on the first/last segment.
  const indices = segmentIndices || Array.from(
    {length: Math.max(0, route.points.length - 3)}, (_, index) => index + 1
  );
  const lastSegmentIndex = route.points.length - 2;
  if (!Array.isArray(indices) || !indices.length ||
      indices.some(index => !Number.isInteger(index) || index < 0 ||
        index > lastSegmentIndex) || new Set(indices).size !== indices.length) {
    throw new RangeError('reservation segment indexes must be unique valid route segment indexes');
  }
  for (const index of indices) {
    const originalA = route.points[index];
    const originalB = route.points[index + 1];
    if (!originalA || !originalB ||
        ![originalA.x, originalA.y, originalB.x, originalB.y].every(Number.isFinite)) {
      throw new TypeError('reservation route contains a non-finite point');
    }
    const a = {...originalA};
    const b = {...originalB};
    if (!a || !b || ![a.x, a.y, b.x, b.y].every(Number.isFinite)) {
      throw new TypeError('reservation route contains a non-finite point');
    }
    if (Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON) {
      throw new Error('reservation route contains a zero-length segment');
    }
    const horizontal = Math.abs(a.y - b.y) <= EPSILON;
    const vertical = Math.abs(a.x - b.x) <= EPSILON;
    if (horizontal === vertical) {
      throw new Error('reservation route must contain non-zero orthogonal segments');
    }
    const segmentLength = Math.hypot(b.x - a.x, b.y - a.y);
    if ((index === 0 || index === lastSegmentIndex) &&
        endpointClearance * (index === 0 && index === lastSegmentIndex ? 2 : 1) >= segmentLength) {
      throw new RangeError('endpoint clearance consumes the reserved endpoint segment');
    }
    if (index === 0 && endpointClearance > 0) {
      const ratio = endpointClearance / segmentLength;
      a.x += (b.x - a.x) * ratio;
      a.y += (b.y - a.y) * ratio;
    }
    if (index === lastSegmentIndex && endpointClearance > 0) {
      const ratio = endpointClearance / segmentLength;
      b.x += (a.x - b.x) * ratio;
      b.y += (a.y - b.y) * ratio;
    }
    if (segmentExtension > 0) {
      const dx = (b.x - a.x) / segmentLength;
      const dy = (b.y - a.y) / segmentLength;
      a.x -= dx * segmentExtension;
      a.y -= dy * segmentExtension;
      b.x += dx * segmentExtension;
      b.y += dy * segmentExtension;
    }
    const rect = horizontal
      ? {
          x: Math.min(a.x, b.x),
          y: a.y - thickness / 2,
          width: Math.abs(b.x - a.x),
          height: thickness
        }
      : {
          x: a.x - thickness / 2,
          y: Math.min(a.y, b.y),
          width: thickness,
          height: Math.abs(b.y - a.y)
        };
    if (rect.width <= 0 || rect.height <= 0) {
      throw new Error('reservation route contains a zero-length segment');
    }
    obstacles.push({
      id: reservationPrefix + ':' + index,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height
    });
  }
  if (!obstacles.length) throw new Error('route has no interior segments to reserve');
  return obstacles;
}

function segmentHasProperCrossing(a, b, c, d) {
  const firstHorizontal = Math.abs(a.y - b.y) <= EPSILON;
  const secondHorizontal = Math.abs(c.y - d.y) <= EPSILON;
  if (firstHorizontal === secondHorizontal) return false;
  const h1 = firstHorizontal ? a : c;
  const h2 = firstHorizontal ? b : d;
  const v1 = firstHorizontal ? c : a;
  const v2 = firstHorizontal ? d : b;
  const x = v1.x;
  const y = h1.y;
  return x > Math.min(h1.x, h2.x) + EPSILON &&
    x < Math.max(h1.x, h2.x) - EPSILON &&
    y > Math.min(v1.y, v2.y) + EPSILON &&
    y < Math.max(v1.y, v2.y) - EPSILON;
}

function findProperCrossingSegments(left, right) {
  const crossings = [];
  for (let i = 1; i < left.points.length; i++) {
    for (let j = 1; j < right.points.length; j++) {
      if (segmentHasProperCrossing(
        left.points[i - 1], left.points[i], right.points[j - 1], right.points[j]
      )) crossings.push({leftSegmentIndex: i - 1, rightSegmentIndex: j - 1});
    }
  }
  return crossings;
}

function routesHaveProperCrossing(left, right) {
  return findProperCrossingSegments(left, right).length > 0;
}

function measureRoute(route) {
  let length = 0;
  let nonOrthogonalSegments = 0;
  for (let index = 1; index < route.points.length; index++) {
    const a = route.points[index - 1];
    const b = route.points[index];
    length += Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(a.x - b.x) > EPSILON && Math.abs(a.y - b.y) > EPSILON) {
      nonOrthogonalSegments++;
    }
  }
  return {
    length: Number(length.toFixed(2)),
    segments: route.points.length - 1,
    bends: Math.max(0, route.points.length - 2),
    nonOrthogonalSegments
  };
}

module.exports = {
  buildReservationObstacles,
  segmentHasProperCrossing,
  routesHaveProperCrossing,
  findProperCrossingSegments,
  measureRoute
};
