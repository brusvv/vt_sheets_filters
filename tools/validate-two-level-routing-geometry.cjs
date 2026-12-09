'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {buildTwoLevelRoutingPlan, stableEdgeKey} = require('./two-level-routing-plan.cjs');

const EPSILON = 1e-6;
const CELL_SIZE = 256;
const MAX_CROSSING_PAIRS = 214538;

function finitePoint(point) {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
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

function segmentHitsRectInterior(a, b, rect) {
  if (Math.abs(a.y - b.y) <= EPSILON) {
    return a.y > rect.y + EPSILON && a.y < rect.y + rect.height - EPSILON &&
      Math.max(a.x, b.x) > rect.x + EPSILON &&
      Math.min(a.x, b.x) < rect.x + rect.width - EPSILON;
  }
  if (Math.abs(a.x - b.x) <= EPSILON) {
    return a.x > rect.x + EPSILON && a.x < rect.x + rect.width - EPSILON &&
      Math.max(a.y, b.y) > rect.y + EPSILON &&
      Math.min(a.y, b.y) < rect.y + rect.height - EPSILON;
  }
  return true;
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.width - EPSILON &&
    a.x + a.width > b.x + EPSILON &&
    a.y < b.y + b.height - EPSILON &&
    a.y + a.height > b.y + EPSILON;
}

function segmentRelation(a, b, c, d) {
  const ah = Math.abs(a.y - b.y) <= EPSILON;
  const bh = Math.abs(c.y - d.y) <= EPSILON;
  if (ah && !bh) {
    const x = c.x;
    const y = a.y;
    const withinH = x >= Math.min(a.x, b.x) - EPSILON && x <= Math.max(a.x, b.x) + EPSILON;
    const withinV = y >= Math.min(c.y, d.y) - EPSILON && y <= Math.max(c.y, d.y) + EPSILON;
    if (!withinH || !withinV) return null;
    const proper = x > Math.min(a.x, b.x) + EPSILON && x < Math.max(a.x, b.x) - EPSILON &&
      y > Math.min(c.y, d.y) + EPSILON && y < Math.max(c.y, d.y) - EPSILON;
    return proper ? 'crossing' : 'touch';
  }
  if (!ah && bh) return segmentRelation(c, d, a, b);
  if (ah && bh) {
    if (Math.abs(a.y - c.y) > EPSILON) return null;
    const overlap = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) -
      Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
    return overlap > EPSILON ? 'overlap' : overlap >= -EPSILON ? 'touch' : null;
  }
  if (Math.abs(a.x - c.x) > EPSILON) return null;
  const overlap = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) -
    Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
  return overlap > EPSILON ? 'overlap' : overlap >= -EPSILON ? 'touch' : null;
}

function segmentTouchPoint(a, b, c, d) {
  const ah = Math.abs(a.y - b.y) <= EPSILON;
  const bh = Math.abs(c.y - d.y) <= EPSILON;
  if (ah && !bh) return {x: c.x, y: a.y};
  if (!ah && bh) return {x: a.x, y: c.y};
  if (ah && bh && Math.abs(a.y - c.y) <= EPSILON) {
    const start = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
    const end = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
    return Math.abs(end - start) <= EPSILON ? {x: (start + end) / 2, y: a.y} : null;
  }
  if (!ah && !bh && Math.abs(a.x - c.x) <= EPSILON) {
    const start = Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
    const end = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
    return Math.abs(end - start) <= EPSILON ? {x: a.x, y: (start + end) / 2} : null;
  }
  return null;
}

function isInteriorRoutePoint(point, route) {
  const same = (a, b) => Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON;
  return !same(point, route.points[0]) && !same(point, route.points[route.points.length - 1]);
}

function measureRoutePairs(routes) {
  // Index individual segments, not whole route bounding boxes. A long L-shaped
  // route can enclose a large empty rectangle; indexing that rectangle creates
  // many false candidate pairs and can dominate the full-graph validation.
  const cells = new Map();
  const candidatePairs = new Map();
  routes.forEach((route, routeIndex) => {
    for (let segmentIndex = 1; segmentIndex < route.points.length; segmentIndex++) {
      const a = route.points[segmentIndex - 1];
      const b = route.points[segmentIndex];
      const minX = Math.floor(Math.min(a.x, b.x) / CELL_SIZE);
      const maxX = Math.floor(Math.max(a.x, b.x) / CELL_SIZE);
      const minY = Math.floor(Math.min(a.y, b.y) / CELL_SIZE);
      const maxY = Math.floor(Math.max(a.y, b.y) / CELL_SIZE);
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const key = x + ':' + y;
          const bucket = cells.get(key) || [];
          for (const other of bucket) {
            if (other.routeIndex === routeIndex) continue;
            const left = Math.min(routeIndex, other.routeIndex);
            const right = Math.max(routeIndex, other.routeIndex);
            const pairKey = left + ':' + right;
            let segments = candidatePairs.get(pairKey);
            if (!segments) {
              segments = new Map();
              candidatePairs.set(pairKey, segments);
            }
            const leftSegment = routeIndex === left ? segmentIndex : other.segmentIndex;
            const rightSegment = routeIndex === left ? other.segmentIndex : segmentIndex;
            segments.set(leftSegment + ':' + rightSegment, [leftSegment, rightSegment]);
          }
          bucket.push({routeIndex, segmentIndex});
          cells.set(key, bucket);
        }
      }
    }
  });

  const metrics = {candidateRoutePairs: candidatePairs.size, candidateSegmentPairs: 0,
    crossingPairs: 0, overlapPairs: 0, touchingPairs: 0};
  for (const [key, segmentPairs] of candidatePairs) {
    const [left, right] = key.split(':').map(Number);
    const a = routes[left];
    const b = routes[right];
    let hasCrossing = false;
    let hasOverlap = false;
    let hasTouch = false;
    metrics.candidateSegmentPairs += segmentPairs.size;
    for (const [i, j] of segmentPairs.values()) {
      const found = segmentRelation(a.points[i - 1], a.points[i], b.points[j - 1], b.points[j]);
      if (found === 'crossing') hasCrossing = true;
      else if (found === 'overlap') hasOverlap = true;
      else if (found === 'touch') {
        const point = segmentTouchPoint(a.points[i - 1], a.points[i], b.points[j - 1], b.points[j]);
        if (point && isInteriorRoutePoint(point, a) && isInteriorRoutePoint(point, b)) hasCrossing = true;
        else hasTouch = true;
      }
    }
    if (hasCrossing) metrics.crossingPairs++;
    if (hasOverlap) metrics.overlapPairs++;
    if (hasTouch) metrics.touchingPairs++;
  }
  return metrics;
}

function measureRoutePairDetails(routes) {
  if (!Array.isArray(routes)) throw new TypeError('routes must be an array');
  const details = [];
  for (let left = 0; left < routes.length; left++) {
    const a = routes[left];
    for (let right = left + 1; right < routes.length; right++) {
      const b = routes[right];
      const overlaps = [];
      const crossings = [];
      const touches = [];
      for (let i = 1; i < a.points.length; i++) {
        const a1 = a.points[i - 1], a2 = a.points[i];
        for (let j = 1; j < b.points.length; j++) {
          const b1 = b.points[j - 1], b2 = b.points[j];
          const relation = segmentRelation(a1, a2, b1, b2);
          if (!relation) continue;
          if (relation === 'crossing') {
            crossings.push({leftSegment: i, rightSegment: j});
          } else if (relation === 'touch') {
            const point = segmentTouchPoint(a1, a2, b1, b2);
            if (point && isInteriorRoutePoint(point, a) && isInteriorRoutePoint(point, b)) {
              crossings.push({leftSegment: i, rightSegment: j, at: point, kind: 'interior-touch'});
            } else {
              touches.push({leftSegment: i, rightSegment: j, at: point});
            }
          } else if (relation === 'overlap') {
            const horizontal = Math.abs(a1.y - a2.y) <= EPSILON;
            const start = horizontal
              ? {x: Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x)), y: a1.y}
              : {x: a1.x, y: Math.max(Math.min(a1.y, a2.y), Math.min(b1.y, b2.y))};
            const end = horizontal
              ? {x: Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x)), y: a1.y}
              : {x: a1.x, y: Math.min(Math.max(a1.y, a2.y), Math.max(b1.y, b2.y))};
            overlaps.push({
              leftSegment: i,
              rightSegment: j,
              start,
              end,
              length: Number((horizontal ? end.x - start.x : end.y - start.y).toFixed(3))
            });
          }
        }
      }
      if (overlaps.length) {
        details.push({
          leftRoute: {
            edgeRef: a.edgeRef || null, originalIndex: a.originalIndex ?? null,
            bundleId: a.bundleId || null, fromSubsystem: a.fromSubsystem || null,
            toSubsystem: a.toSubsystem || null, edgeType: a.type || null
          },
          rightRoute: {
            edgeRef: b.edgeRef || null, originalIndex: b.originalIndex ?? null,
            bundleId: b.bundleId || null, fromSubsystem: b.fromSubsystem || null,
            toSubsystem: b.toSubsystem || null, edgeType: b.type || null
          },
          overlapSegments: overlaps,
          crossingSegmentPairs: crossings,
          touchingSegmentPairs: touches
        });
      }
    }
  }
  return details;
}

function validateGeometry(artifact, graph) {
  const plan = buildTwoLevelRoutingPlan(graph);
  const geometry = artifact.geometry;
  if (!geometry || !Array.isArray(geometry.nodes) || !Array.isArray(geometry.subsystemContainers)) {
    throw new Error('artifact.geometry must include nodes[] and subsystemContainers[]');
  }
  const nodeById = new Map(geometry.nodes.map(node => [node.id, node]));
  const graphNodeIds = new Set(graph.nodes.map(node => node.id));
  const graphNodeById = new Map(graph.nodes.map(node => [node.id, node]));
  let nodeSubsystemMismatches = 0;
  for (const node of geometry.nodes) {
    const source = graphNodeById.get(node.id);
    if (!source || (node.subsystem || 'unknown') !== (source.subsystem || 'unknown')) {
      nodeSubsystemMismatches++;
    }
  }
  const nodeIdsMatch = nodeById.size === graph.nodes.length &&
    geometry.nodes.length === graph.nodes.length &&
    [...graphNodeIds].every(id => nodeById.has(id));
  const expectedSubsystems = new Set(graph.nodes.map(node => node.subsystem || 'unknown'));
  const containers = geometry.subsystemContainers;
  const containerBySubsystem = new Map(containers.map(box => [box.subsystem, box]));
  const containerInventoryComplete = containers.length === expectedSubsystems.size &&
    containerBySubsystem.size === expectedSubsystems.size &&
    containers.every(box => expectedSubsystems.has(box.subsystem)) &&
    [...expectedSubsystems].every(subsystem => containerBySubsystem.has(subsystem));
  let invalidContainerGeometry = 0;
  let invalidNodeGeometry = 0;
  let nodesOutsideContainers = 0;
  let subsystemOverlapPairs = 0;
  for (const box of containers) {
    if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) {
      invalidContainerGeometry++;
    }
  }
  for (let i = 0; i < containers.length; i++) {
    for (let j = i + 1; j < containers.length; j++) {
      if (rectsOverlap(containers[i], containers[j])) subsystemOverlapPairs++;
    }
  }
  for (const node of geometry.nodes) {
    if (![node.x, node.y, node.width, node.height].every(Number.isFinite) || node.width <= 0 || node.height <= 0) {
      invalidNodeGeometry++;
    }
    const box = containerBySubsystem.get(node.subsystem || 'unknown');
    if (!box || node.x < box.x - EPSILON || node.y < box.y - EPSILON ||
        node.x + node.width > box.x + box.width + EPSILON ||
        node.y + node.height > box.y + box.height + EPSILON) nodesOutsideContainers++;
  }
  const expectedByIndex = new Map();
  for (const item of [...plan.internalEdges, ...plan.bundles.flatMap(bundle => bundle.edges)]) {
    expectedByIndex.set(item.originalIndex, item);
  }

  const issues = [];
  if (!nodeIdsMatch) issues.push('node geometry inventory does not match graph');
  const routes = Array.isArray(artifact.routes) ? artifact.routes : [];
  const seenIndices = new Set();
  const seenRefs = new Set();
  let endpointFailures = 0;
  let nonFiniteRoutes = 0;
  let nonOrthogonalSegments = 0;
  let nodeObstructionPairs = 0;
  const validRoutes = [];

  for (const route of routes) {
    const item = expectedByIndex.get(route.originalIndex);
    if (!item || seenIndices.has(route.originalIndex) || seenRefs.has(route.edgeRef) ||
        route.edgeRef !== item.edgeRef || route.from !== item.edge.from || route.to !== item.edge.to) {
      issues.push('unknown, duplicate, or mismatched route identity at originalIndex ' + route.originalIndex);
      continue;
    }
    seenIndices.add(route.originalIndex);
    seenRefs.add(route.edgeRef);
    const points = route.points;
    if (!Array.isArray(points) || points.length < 2 || !points.every(finitePoint)) {
      nonFiniteRoutes++;
      continue;
    }
    const source = nodeById.get(route.from);
    const target = nodeById.get(route.to);
    if (!source || !target || !pointOnBoundary(points[0], source) ||
        !pointOnBoundary(points[points.length - 1], target)) endpointFailures++;
    let malformedSegments = 0;
    for (let i = 1; i < points.length; i++) {
      const dx = Math.abs(points[i - 1].x - points[i].x);
      const dy = Math.abs(points[i - 1].y - points[i].y);
      if (dx > EPSILON && dy > EPSILON) {
        nonOrthogonalSegments++;
        malformedSegments++;
      }
    }
    const record = {...route, points};
    if (malformedSegments === 0) {
      for (const node of geometry.nodes) {
        if (node.id === route.from || node.id === route.to) continue;
        if (points.slice(1).some((point, index) =>
          segmentHitsRectInterior(points[index], point, node))) nodeObstructionPairs++;
      }
    }
    validRoutes.push(record);
  }

  const missingRoutes = graph.edges.length - seenIndices.size;
  const nodeCollisions = [];
  for (let i = 0; i < geometry.nodes.length; i++) {
    for (let j = i + 1; j < geometry.nodes.length; j++) {
      if (rectsOverlap(geometry.nodes[i], geometry.nodes[j])) nodeCollisions.push([
        geometry.nodes[i].id, geometry.nodes[j].id
      ]);
    }
  }
  const crossings = measureRoutePairs(validRoutes);
  const nodeBounds = geometry.nodes.reduce((bounds, node) => ({
    minX: Math.min(bounds.minX, node.x),
    minY: Math.min(bounds.minY, node.y),
    maxX: Math.max(bounds.maxX, node.x + node.width),
    maxY: Math.max(bounds.maxY, node.y + node.height)
  }), {minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity});
  const width = nodeBounds.maxX - nodeBounds.minX;
  const height = nodeBounds.maxY - nodeBounds.minY;
  const metrics = {
    graphNodes: graph.nodes.length,
    geometryNodes: geometry.nodes.length,
    graphEdges: graph.edges.length,
    routes: routes.length,
    uniqueRouteIndices: seenIndices.size,
    uniqueRouteRefs: seenRefs.size,
    missingRoutes,
    endpointFailures,
    nonFiniteRoutes,
    nonOrthogonalSegments,
    nodeObstructionPairs,
    nodeCollisionPairs: nodeCollisions.length,
    invalidNodeGeometry,
    nodeSubsystemMismatches,
    containerInventoryComplete,
    invalidContainerGeometry,
    nodesOutsideContainers,
    subsystemOverlapPairs,
    nodeBoundsWidth: Number(width.toFixed(2)),
    nodeBoundsHeight: Number(height.toFixed(2)),
    nodeBoundsArea: Number((width * height).toFixed(2)),
    ...crossings
  };
  if (!containerInventoryComplete) issues.push('subsystem container inventory does not match graph');
  if (invalidNodeGeometry > 0) issues.push('invalid node rectangles: ' + invalidNodeGeometry);
  if (nodeSubsystemMismatches > 0) issues.push('node subsystem identities do not match graph: ' + nodeSubsystemMismatches);
  if (missingRoutes > 0) issues.push('missing original routes: ' + missingRoutes);
  if (endpointFailures > 0) issues.push('route endpoint attachment failures: ' + endpointFailures);
  if (nonFiniteRoutes > 0) issues.push('routes with invalid coordinates: ' + nonFiniteRoutes);
  if (nonOrthogonalSegments > 0) issues.push('non-orthogonal segments: ' + nonOrthogonalSegments);
  if (nodeObstructionPairs > 0) issues.push('route/card obstruction pairs: ' + nodeObstructionPairs);
  if (nodeCollisions.length > 0) issues.push('node collision pairs: ' + nodeCollisions.length);
  if (invalidContainerGeometry > 0 || invalidNodeGeometry > 0 || nodesOutsideContainers > 0 || subsystemOverlapPairs > 0) {
    issues.push('invalid subsystem/node placement geometry');
  }
  if (crossings.overlapPairs > 0 || crossings.crossingPairs > MAX_CROSSING_PAIRS) {
    issues.push('route intersections exceed acceptance limits');
  }
  const accepted = nodeIdsMatch && invalidNodeGeometry === 0 && nodeSubsystemMismatches === 0 && containerInventoryComplete && invalidContainerGeometry === 0 &&
    nodesOutsideContainers === 0 && subsystemOverlapPairs === 0 && missingRoutes === 0 && routes.length === graph.edges.length &&
    endpointFailures === 0 && nonFiniteRoutes === 0 && nonOrthogonalSegments === 0 &&
    nodeObstructionPairs === 0 && nodeCollisions.length === 0 &&
    crossings.overlapPairs === 0 && crossings.crossingPairs <= MAX_CROSSING_PAIRS;
  return {schemaVersion: 1, geometryAccepted: accepted, metrics, issues, nodeCollisions};
}

module.exports = {validateGeometry, measureRoutePairs, measureRoutePairDetails, segmentRelation, segmentTouchPoint, pointOnBoundary};

if (require.main === module) {
  const args = process.argv.slice(2);
  const artifactPath = args[0] || path.join(__dirname, '../artifacts/two-level-libavoid-routing.json');
  const graphPath = args[1] || path.join(__dirname, '../analysis/graph.json');
  try {
    const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
    const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
    const result = validateGeometry(artifact, graph);
    console.log(JSON.stringify(result, null, 2));
    if (!result.geometryAccepted) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({
      schemaVersion: 1,
      geometryAccepted: false,
      fatalError: error && error.message ? error.message : String(error)
    }, null, 2));
    process.exitCode = 1;
  }
}
