'use strict';

const EPSILON = 1e-7;
const SIDES = new Set(['left', 'right', 'top', 'bottom']);

function finiteRect(rect) {
  return rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
    rect.width > 0 && rect.height > 0;
}

function rectanglesOverlap(a, b, epsilon = EPSILON) {
  return a.x < b.x + b.width - epsilon &&
    a.x + a.width > b.x + epsilon &&
    a.y < b.y + b.height - epsilon &&
    a.y + a.height > b.y + epsilon;
}

function sideSpec(container, side, wallThickness, portalClearance = 0) {
  if (side === 'top') return {
    axis: 'x', min: container.x + wallThickness + portalClearance,
    max: container.x + container.width - wallThickness - portalClearance,
    boundary: container.y, inwardDirection: {x: 0, y: 1},
    outwardDirection: {x: 0, y: -1}
  };
  if (side === 'bottom') return {
    axis: 'x', min: container.x + wallThickness + portalClearance,
    max: container.x + container.width - wallThickness - portalClearance,
    boundary: container.y + container.height, inwardDirection: {x: 0, y: -1},
    outwardDirection: {x: 0, y: 1}
  };
  if (side === 'left') return {
    axis: 'y', min: container.y + wallThickness + portalClearance,
    max: container.y + container.height - wallThickness - portalClearance,
    boundary: container.x, inwardDirection: {x: 1, y: 0},
    outwardDirection: {x: -1, y: 0}
  };
  return {
    axis: 'y', min: container.y + wallThickness + portalClearance,
    max: container.y + container.height - wallThickness - portalClearance,
    boundary: container.x + container.width, inwardDirection: {x: -1, y: 0},
    outwardDirection: {x: 1, y: 0}
  };
}

function makeWallRect(container, side, start, end, wallThickness) {
  if (side === 'top') return {
    x: start, y: container.y, width: end - start, height: wallThickness
  };
  if (side === 'bottom') return {
    x: start, y: container.y + container.height - wallThickness,
    width: end - start, height: wallThickness
  };
  if (side === 'left') return {
    x: container.x, y: start, width: wallThickness, height: end - start
  };
  return {
    x: container.x + container.width - wallThickness, y: start,
    width: wallThickness, height: end - start
  };
}

function splitSide(container, side, intervals, wallThickness) {
  const spec = sideSpec(container, side, wallThickness);
  const segments = [];
  let cursor = spec.min;
  for (const interval of intervals) {
    if (interval.start > cursor + EPSILON) {
      segments.push(makeWallRect(container, side, cursor, interval.start, wallThickness));
    }
    cursor = interval.end;
  }
  if (spec.max > cursor + EPSILON) {
    segments.push(makeWallRect(container, side, cursor, spec.max, wallThickness));
  }

  // Horizontal walls own the corner blocks. Vertical walls stop at their
  // inner edges, so the four wall strips form a non-overlapping frame.
  if (side === 'top' || side === 'bottom') {
    segments.unshift(makeWallRect(container, side, container.x,
      container.x + wallThickness, wallThickness));
    segments.push(makeWallRect(container, side,
      container.x + container.width - wallThickness,
      container.x + container.width, wallThickness));
  }
  return segments;
}


function segmentHitsRectInterior(a, b, rect, epsilon = 1e-6) {
  if (!a || !b || ![a.x, a.y, b.x, b.y].every(Number.isFinite)) {
    throw new TypeError('route points must be finite');
  }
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
  // Portal geometry is orthogonal. Conservatively reject a diagonal segment
  // whose bounding box overlaps the rectangle interior.
  return Math.max(a.x, b.x) > rect.x + epsilon &&
    Math.min(a.x, b.x) < rect.x + rect.width - epsilon &&
    Math.max(a.y, b.y) > rect.y + epsilon &&
    Math.min(a.y, b.y) < rect.y + rect.height - epsilon;
}

function segmentCrossesWallSlab(a, b, side, container, wallThickness, epsilon = 1e-6) {
  const right = container.x + container.width;
  const bottom = container.y + container.height;
  if (side === 'top' || side === 'bottom') {
    if (Math.abs(a.x - b.x) > epsilon ||
        a.x < container.x - epsilon || a.x > right + epsilon) return false;
    const slabMin = side === 'top' ? container.y : bottom - wallThickness;
    const slabMax = slabMin + wallThickness;
    return Math.min(a.y, b.y) <= slabMin + epsilon &&
      Math.max(a.y, b.y) >= slabMax - epsilon;
  }
  if (Math.abs(a.y - b.y) > epsilon ||
      a.y < container.y + wallThickness - epsilon ||
      a.y > bottom - wallThickness + epsilon) return false;
  const slabMin = side === 'left' ? container.x : right - wallThickness;
  const slabMax = slabMin + wallThickness;
  return Math.min(a.x, b.x) <= slabMin + epsilon &&
    Math.max(a.x, b.x) >= slabMax - epsilon;
}

function segmentTouchesWallSlab(a, b, side, container, wallThickness) {
  const right = container.x + container.width;
  const bottom = container.y + container.height;
  const rect = side === 'top'
    ? {x: container.x, y: container.y, width: container.width, height: wallThickness}
    : side === 'bottom'
      ? {x: container.x, y: bottom - wallThickness, width: container.width, height: wallThickness}
      : side === 'left'
        ? {x: container.x, y: container.y + wallThickness, width: wallThickness,
          height: container.height - 2 * wallThickness}
        : {x: right - wallThickness, y: container.y + wallThickness, width: wallThickness,
          height: container.height - 2 * wallThickness};
  return segmentHitsRectInterior(a, b, rect);
}


function measureWallCoverage(container, wallThickness, portals, wallObstacles) {
  const inner = {
    left: container.x + wallThickness,
    right: container.x + container.width - wallThickness,
    top: container.y + wallThickness,
    bottom: container.y + container.height - wallThickness
  };
  const xs = new Set([container.x, container.x + container.width, inner.left, inner.right]);
  const ys = new Set([container.y, container.y + container.height, inner.top, inner.bottom]);
  for (const rect of wallObstacles) {
    xs.add(rect.x); xs.add(rect.x + rect.width);
    ys.add(rect.y); ys.add(rect.y + rect.height);
  }
  for (const portal of portals) {
    if (portal.side === 'top' || portal.side === 'bottom') {
      xs.add(portal.start); xs.add(portal.end);
    } else {
      ys.add(portal.start); ys.add(portal.end);
    }
  }
  const x = [...xs].filter(Number.isFinite).sort((a, b) => a - b);
  const y = [...ys].filter(Number.isFinite).sort((a, b) => a - b);
  let gapCells = 0, gapArea = 0;
  let unexpectedBlockCells = 0, unexpectedBlockArea = 0;

  for (let xi = 1; xi < x.length; xi++) {
    for (let yi = 1; yi < y.length; yi++) {
      const width = x[xi] - x[xi - 1], height = y[yi] - y[yi - 1];
      if (width <= EPSILON || height <= EPSILON) continue;
      const px = (x[xi] + x[xi - 1]) / 2;
      const py = (y[yi] + y[yi - 1]) / 2;
      if (px < container.x || px > container.x + container.width ||
          py < container.y || py > container.y + container.height) continue;
      const inExpectedWall = px < inner.left || px > inner.right ||
        py < inner.top || py > inner.bottom;
      if (!inExpectedWall) continue;

      const inPortalOpening = portals.some(portal => {
        if (portal.side === 'top') {
          return py >= container.y && py <= inner.top &&
            px > portal.start && px < portal.end;
        }
        if (portal.side === 'bottom') {
          return py >= inner.bottom && py <= container.y + container.height &&
            px > portal.start && px < portal.end;
        }
        if (portal.side === 'left') {
          return px >= container.x && px <= inner.left &&
            py > portal.start && py < portal.end;
        }
        return px >= inner.right && px <= container.x + container.width &&
          py > portal.start && py < portal.end;
      });
      const coveredByObstacle = wallObstacles.some(rect =>
        px > rect.x - EPSILON && px < rect.x + rect.width + EPSILON &&
        py > rect.y - EPSILON && py < rect.y + rect.height + EPSILON
      );
      const cellArea = width * height;
      if (inPortalOpening && coveredByObstacle) {
        unexpectedBlockCells++;
        unexpectedBlockArea += cellArea;
      } else if (!inPortalOpening && !coveredByObstacle) {
        gapCells++;
        gapArea += cellArea;
      }
    }
  }
  return {gapCells, gapArea, unexpectedBlockCells, unexpectedBlockArea};
}

function validateRouteAgainstWallGeometry(points, geometry, expectedPortal = null) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new TypeError('route must contain at least two points');
  }
  if (!geometry || !Array.isArray(geometry.wallObstacles) ||
      !finiteRect(geometry.container) || !Number.isFinite(geometry.wallThickness)) {
    throw new TypeError('portal wall geometry is required');
  }
  if (expectedPortal && (!expectedPortal.edgeRef ||
      !['source', 'target'].includes(expectedPortal.role))) {
    throw new TypeError('expected portal identity must include edgeRef and role');
  }
  if (expectedPortal && !geometry.portals?.some(portal =>
      portal.edgeRef === expectedPortal.edgeRef && portal.role === expectedPortal.role)) {
    throw new RangeError('expected portal identity is not present in the geometry');
  }

  let wallObstructionPairs = 0;
  let wallCrossingsOutsidePortals = 0;
  let portalIdentityMismatches = 0;
  let portalBufferClearanceFailures = 0;
  const portalCrossings = [];
  let expectedPortalCrossingCount = 0;
  const sides = ['top', 'right', 'bottom', 'left'];

  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index];
    for (const wall of geometry.wallObstacles) {
      if (segmentHitsRectInterior(a, b, wall)) {
        wallObstructionPairs++;
      }
    }

    for (const side of sides) {
      if (!segmentTouchesWallSlab(a, b, side, geometry.container, geometry.wallThickness)) {
        continue;
      }
      const completeCrossing = segmentCrossesWallSlab(
        a, b, side, geometry.container, geometry.wallThickness
      );
      const horizontalWall = side === 'top' || side === 'bottom';
      const coordinate = horizontalWall ? (a.x + b.x) / 2 : (a.y + b.y) / 2;
      const rawPortal = completeCrossing && geometry.portals.find(portal =>
        portal.side === side && coordinate >= portal.start - 1e-6 &&
        coordinate <= portal.end + 1e-6);
      const clearance = geometry.obstacleBuffer + geometry.epsilon;
      const bufferClearanceSatisfied = Boolean(rawPortal &&
        coordinate >= rawPortal.start + clearance - 1e-6 &&
        coordinate <= rawPortal.end - clearance + 1e-6);
      const matchingPortal = bufferClearanceSatisfied ? rawPortal : null;
      const identityMatches = matchingPortal && (!expectedPortal ||
        (matchingPortal.edgeRef === expectedPortal.edgeRef &&
          matchingPortal.role === expectedPortal.role));
      if (identityMatches && expectedPortal) expectedPortalCrossingCount++;
      portalCrossings.push({
        segmentIndex: index - 1,
        side,
        coordinate,
        edgeRef: rawPortal?.edgeRef ?? null,
        role: rawPortal?.role ?? null,
        complete: completeCrossing,
        bufferClearanceSatisfied,
        allowed: Boolean(identityMatches)
      });
      if (!identityMatches) {
        wallCrossingsOutsidePortals++;
        if (rawPortal && !bufferClearanceSatisfied) portalBufferClearanceFailures++;
        if (matchingPortal && expectedPortal) portalIdentityMismatches++;
      }
    }
  }

  const portalCrossingCountMismatch = expectedPortal && expectedPortalCrossingCount !== 1 ? 1 : 0;
  return {
    valid: wallObstructionPairs === 0 && wallCrossingsOutsidePortals === 0 &&
      portalCrossingCountMismatch === 0 && portalBufferClearanceFailures === 0,
    wallObstructionPairs,
    wallCrossingsOutsidePortals,
    portalIdentityMismatches,
    portalBufferClearanceFailures,
    portalCrossingCountMismatch,
    expectedPortalCrossingCount,
    portalCrossings
  };
}

function buildSubsystemPortalGeometry(container, inputPortals, options = {}) {
  const wallThickness = options.wallThickness ?? 2;
  const obstacleBuffer = options.obstacleBuffer ?? 1;
  const epsilon = options.epsilon ?? 0.05;
  if (!finiteRect(container)) throw new TypeError('container must be a finite positive rectangle');
  if (!Array.isArray(inputPortals)) throw new TypeError('portals must be an array');
  if (!Number.isFinite(wallThickness) || wallThickness <= 0 ||
      container.width <= wallThickness * 2 || container.height <= wallThickness * 2) {
    throw new RangeError('wallThickness must be positive and fit inside the container');
  }
  if (!Number.isFinite(obstacleBuffer) || obstacleBuffer < 0) {
    throw new RangeError('obstacleBuffer must be a non-negative finite number');
  }
  if (!Number.isFinite(epsilon) || epsilon <= 0) {
    throw new RangeError('epsilon must be a positive finite number');
  }

  const identities = new Set();
  const portalsBySide = new Map([...SIDES].map(side => [side, []]));
  const portals = inputPortals.map(portal => {
    if (!portal || typeof portal.edgeRef !== 'string' || !portal.edgeRef ||
        !Number.isInteger(portal.originalIndex) || portal.originalIndex < 0 ||
        !['source', 'target'].includes(portal.role) || !SIDES.has(portal.side)) {
      throw new TypeError('portal identity, role, or side is invalid');
    }
    const identity = portal.edgeRef + '\u0000' + portal.role;
    if (identities.has(identity)) throw new Error('duplicate edgeRef/role portal: ' + identity);
    identities.add(identity);
    if (!portal.center || !Number.isFinite(portal.center.x) ||
        !Number.isFinite(portal.center.y) || !Number.isFinite(portal.width) || portal.width <= 0) {
      throw new TypeError('portal center and positive width must be finite');
    }

    const spec = sideSpec(container, portal.side, wallThickness, obstacleBuffer + epsilon);
    const centerOnBoundary = spec.axis === 'x'
      ? Math.abs(portal.center.y - spec.boundary) <= epsilon
      : Math.abs(portal.center.x - spec.boundary) <= epsilon;
    if (!centerOnBoundary) throw new RangeError('portal center is not on its declared wall: ' + portal.edgeRef);

    const coordinate = portal.center[spec.axis];
    const start = coordinate - portal.width / 2;
    const end = coordinate + portal.width / 2;
    if (portal.width <= 2 * (obstacleBuffer + epsilon)) {
      throw new RangeError('portal width leaves no usable opening after obstacle buffer: ' + portal.edgeRef);
    }
    if (start < spec.min - EPSILON || end > spec.max + EPSILON) {
      throw new RangeError('portal interval exceeds usable wall span: ' + portal.edgeRef);
    }
    const enriched = {
      edgeRef: portal.edgeRef,
      originalIndex: portal.originalIndex,
      role: portal.role,
      subsystem: portal.subsystem || null,
      side: portal.side,
      center: {x: portal.center.x, y: portal.center.y},
      width: portal.width,
      start,
      end,
      inwardDirection: spec.inwardDirection,
      outwardDirection: spec.outwardDirection,
      wallId: 'wall:' + portal.side
    };
    portalsBySide.get(portal.side).push(enriched);
    return enriched;
  });

  for (const [side, sidePortals] of portalsBySide) {
    sidePortals.sort((a, b) => a.start - b.start || a.end - b.end ||
      a.edgeRef.localeCompare(b.edgeRef) || a.role.localeCompare(b.role));
    for (let index = 1; index < sidePortals.length; index++) {
      const previous = sidePortals[index - 1];
      const current = sidePortals[index];
      const requiredGap = 2 * obstacleBuffer + 2 * epsilon;
      if (current.start - previous.end < requiredGap - EPSILON) {
        throw new RangeError('portal clearance envelopes overlap on ' + side +
          ': ' + previous.edgeRef + ' / ' + current.edgeRef);
      }
    }
  }

  const wallObstacles = [];
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const sidePortals = portalsBySide.get(side);
    const segments = splitSide(container, side, sidePortals, wallThickness);
    segments.forEach((rect, index) => {
      wallObstacles.push({
        id: 'wall-segment:' + side + ':' + index,
        side,
        ...rect
      });
    });
  }

  const wallArea = 2 * wallThickness *
    (container.width + container.height - 2 * wallThickness);
  const openingArea = portals.reduce((sum, portal) => sum + portal.width * wallThickness, 0);
  const obstacleArea = wallObstacles.reduce((sum, rect) => sum + rect.width * rect.height, 0);
  const wallRectangleOverlapPairs = wallObstacles.reduce((count, rect, index) =>
    count + wallObstacles.slice(index + 1).filter(other =>
      rectanglesOverlap(rect, other)).length, 0);
  const wallCoverage = measureWallCoverage(container, wallThickness, portals, wallObstacles);

  if (wallRectangleOverlapPairs !== 0 || wallCoverage.gapCells !== 0 ||
      wallCoverage.unexpectedBlockCells !== 0) {
    throw new Error('generated wall geometry has overlap, uncovered wall cells, or blocked portal cells');
  }

  return {
    schemaVersion: 1,
    geometryKind: 'subsystem-wall-portals',
    container: {...container},
    wallThickness,
    obstacleBuffer,
    epsilon,
    portals: portals.sort((a, b) => a.edgeRef.localeCompare(b.edgeRef) ||
      a.role.localeCompare(b.role)),
    wallObstacles,
    metrics: {
      portalCount: portals.length,
      wallObstacleCount: wallObstacles.length,
      invalidPortalWidths: 0,
      portalOverlapPairs: 0,
      portalsOutsideWallBounds: 0,
      wallRectangleOverlapPairs,
      wallCoverageGaps: wallCoverage.gapCells,
      wallCoverageGapArea: wallCoverage.gapArea,
      wallCoverageUnexpectedBlocks: wallCoverage.unexpectedBlockCells,
      wallCoverageUnexpectedBlockArea: wallCoverage.unexpectedBlockArea,
      wallArea,
      openingArea,
      obstacleArea
    }
  };
}

module.exports = {buildSubsystemPortalGeometry, validateRouteAgainstWallGeometry, measureWallCoverage};
