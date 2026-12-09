'use strict';

const SIDES = new Set(['left', 'right', 'top', 'bottom']);

function finiteRect(rect) {
  return rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
    rect.width > 0 && rect.height > 0;
}

function rectanglesOverlap(a, b, epsilon = 1e-7) {
  return a.x < b.x + b.width - epsilon &&
    a.x + a.width > b.x + epsilon &&
    a.y < b.y + b.height - epsilon &&
    a.y + a.height > b.y + epsilon;
}

function rectClearance(a, b) {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(dx, dy);
}

function bufferedRectClearance(a, b, buffer) {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(Math.max(0, dx - 2 * buffer), Math.max(0, dy - 2 * buffer));
}

function pairKey(a, b) {
  return [a, b].sort((x, y) => x.localeCompare(y)).join(' <-> ');
}

/**
 * Diagnostic-only placement of one outer proxy per allocated endpoint.
 * Proxies are placed outside their owning subsystem wall, at the same
 * buffer-aware offset used by the inner proxy experiment.
 *
 * This function deliberately reports collisions instead of throwing for
 * insufficient inter-container space. It does not route any edges.
 */
function analyzeOuterProxyCorridors(placement, ports, options = {}) {
  if (!placement || !Array.isArray(placement.subsystemContainers) || !Array.isArray(ports)) {
    throw new TypeError('placement containers and ports are required');
  }
  const proxySize = options.proxySize ?? 4;
  const wallThickness = options.wallThickness ?? 2;
  const obstacleBuffer = options.obstacleBuffer ?? 1;
  const epsilon = options.epsilon ?? 0.05;
  for (const [name, value] of Object.entries({proxySize, wallThickness, obstacleBuffer, epsilon})) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(name + ' must be positive and finite');
  }

  const containers = new Map();
  for (const box of placement.subsystemContainers) {
    if (!box || typeof box.subsystem !== 'string' || !finiteRect(box)) {
      throw new TypeError('each subsystem container must have a subsystem and finite positive bounds');
    }
    if (containers.has(box.subsystem)) throw new Error('duplicate subsystem container: ' + box.subsystem);
    containers.set(box.subsystem, box);
  }

  const offset = wallThickness + obstacleBuffer + epsilon;
  const proxies = [];
  const identities = new Set();
  for (const port of ports) {
    if (!port || typeof port.edgeRef !== 'string' ||
        !['source', 'target'].includes(port.role) || !SIDES.has(port.side) ||
        !Number.isFinite(port.x) || !Number.isFinite(port.y) ||
        typeof port.subsystem !== 'string') {
      throw new TypeError('each port must have edgeRef, role, subsystem, side, and finite coordinates');
    }
    const identity = port.edgeRef + '\u0000' + port.role;
    if (identities.has(identity)) throw new Error('duplicate outer proxy identity: ' + identity);
    identities.add(identity);
    const box = containers.get(port.subsystem);
    if (!box) throw new Error('missing subsystem container for outer proxy: ' + port.subsystem);
    const right = box.x + box.width;
    const bottom = box.y + box.height;
    const onBoundary = port.side === 'left' ? Math.abs(port.x - box.x) <= epsilon :
      port.side === 'right' ? Math.abs(port.x - right) <= epsilon :
      port.side === 'top' ? Math.abs(port.y - box.y) <= epsilon :
      Math.abs(port.y - bottom) <= epsilon;
    if (!onBoundary) throw new Error('outer proxy port is not on its declared wall: ' + identity);

    let x, y;
    if (port.side === 'left') {
      x = box.x - offset - proxySize;
      y = port.y - proxySize / 2;
    } else if (port.side === 'right') {
      x = right + offset;
      y = port.y - proxySize / 2;
    } else if (port.side === 'top') {
      x = port.x - proxySize / 2;
      y = box.y - offset - proxySize;
    } else {
      x = port.x - proxySize / 2;
      y = bottom + offset;
    }
    proxies.push({
      id: 'outer-proxy:' + encodeURIComponent(port.edgeRef) + ':' + port.role,
      edgeRef: port.edgeRef,
      role: port.role,
      subsystem: port.subsystem,
      neighborSubsystem: port.neighborSubsystem || null,
      side: port.side,
      port: {x: port.x, y: port.y},
      rect: {x, y, width: proxySize, height: proxySize}
    });
  }

  let containerOverlapPairs = 0;
  let minimumContainerClearance = Infinity;
  let tightestContainerPair = null;
  for (let i = 0; i < placement.subsystemContainers.length; i++) {
    for (let j = i + 1; j < placement.subsystemContainers.length; j++) {
      const a = placement.subsystemContainers[i], b = placement.subsystemContainers[j];
      const clearance = rectClearance(a, b);
      if (clearance < minimumContainerClearance) {
        minimumContainerClearance = clearance;
        tightestContainerPair = pairKey(a.subsystem, b.subsystem);
      }
      if (rectanglesOverlap(a, b)) containerOverlapPairs++;
    }
  }

  let foreignContainerOverlapPairs = 0;
  let foreignContainerBufferConflictPairs = 0;
  let minimumForeignContainerClearance = Infinity;
  let minimumBufferedForeignContainerClearance = Infinity;
  let tightestProxyContainer = null;
  let tightestBufferedProxyContainer = null;
  const proxyContainerCollisionsByPair = {};
  const proxyContainerCollisionDetailsByPair = {};
  for (const proxy of proxies) {
    for (const box of containers.values()) {
      if (box.subsystem === proxy.subsystem) continue;
      const clearance = rectClearance(proxy.rect, box);
      const bufferedClearance = bufferedRectClearance(proxy.rect, box, obstacleBuffer);
      const key = pairKey(proxy.subsystem, box.subsystem);
      if (clearance < minimumForeignContainerClearance) {
        minimumForeignContainerClearance = clearance;
        tightestProxyContainer = {subsystemPair: key, proxyId: proxy.id, foreignSubsystem: box.subsystem};
      }
      if (bufferedClearance < minimumBufferedForeignContainerClearance) {
        minimumBufferedForeignContainerClearance = bufferedClearance;
        tightestBufferedProxyContainer = {
          subsystemPair: key, proxyId: proxy.id, foreignSubsystem: box.subsystem
        };
      }
      if (bufferedClearance <= 1e-7) foreignContainerBufferConflictPairs++;
      if (rectanglesOverlap(proxy.rect, box)) {
        foreignContainerOverlapPairs++;
        proxyContainerCollisionsByPair[key] = (proxyContainerCollisionsByPair[key] || 0) + 1;
        const detail = proxyContainerCollisionDetailsByPair[key] ||
          (proxyContainerCollisionDetailsByPair[key] = {
            count: 0, proxySideCounts: {}, neighborSubsystemCounts: {}, samples: []
          });
        detail.count++;
        detail.proxySideCounts[proxy.side] = (detail.proxySideCounts[proxy.side] || 0) + 1;
        const neighbor = proxy.neighborSubsystem || 'unknown';
        detail.neighborSubsystemCounts[neighbor] =
          (detail.neighborSubsystemCounts[neighbor] || 0) + 1;
        if (detail.samples.length < 3) {
          detail.samples.push({
            proxyId: proxy.id, side: proxy.side, neighborSubsystem: proxy.neighborSubsystem
          });
        }
      }
    }
  }

  let proxyOverlapPairs = 0;
  let proxyBufferConflictPairs = 0;
  let sameSubsystemProxyBufferConflictPairs = 0;
  let crossSubsystemProxyBufferConflictPairs = 0;
  let minimumProxyClearance = Infinity;
  let minimumBufferedProxyClearance = Infinity;
  let minimumCrossSubsystemProxyClearance = Infinity;
  let minimumBufferedCrossSubsystemProxyClearance = Infinity;
  let tightestProxyPair = null;
  let tightestBufferedProxyPair = null;
  let tightestCrossSubsystemProxyPair = null;
  let tightestBufferedCrossSubsystemProxyPair = null;
  for (let i = 0; i < proxies.length; i++) {
    for (let j = i + 1; j < proxies.length; j++) {
      const a = proxies[i], b = proxies[j];
      const clearance = rectClearance(a.rect, b.rect);
      const bufferedClearance = bufferedRectClearance(a.rect, b.rect, obstacleBuffer);
      if (clearance < minimumProxyClearance) {
        minimumProxyClearance = clearance;
        tightestProxyPair = {first: a.id, second: b.id, subsystemPair: pairKey(a.subsystem, b.subsystem)};
      }
      if (bufferedClearance < minimumBufferedProxyClearance) {
        minimumBufferedProxyClearance = bufferedClearance;
        tightestBufferedProxyPair = {
          first: a.id, second: b.id, subsystemPair: pairKey(a.subsystem, b.subsystem)
        };
      }
      if (a.subsystem !== b.subsystem && clearance < minimumCrossSubsystemProxyClearance) {
        minimumCrossSubsystemProxyClearance = clearance;
        tightestCrossSubsystemProxyPair = {
          first: a.id, second: b.id, subsystemPair: pairKey(a.subsystem, b.subsystem)
        };
      }
      if (a.subsystem !== b.subsystem &&
          bufferedClearance < minimumBufferedCrossSubsystemProxyClearance) {
        minimumBufferedCrossSubsystemProxyClearance = bufferedClearance;
        tightestBufferedCrossSubsystemProxyPair = {
          first: a.id, second: b.id, subsystemPair: pairKey(a.subsystem, b.subsystem)
        };
      }
      if (bufferedClearance <= 1e-7) {
        proxyBufferConflictPairs++;
        if (a.subsystem === b.subsystem) sameSubsystemProxyBufferConflictPairs++;
        else crossSubsystemProxyBufferConflictPairs++;
      }
      if (rectanglesOverlap(a.rect, b.rect)) proxyOverlapPairs++;
    }
  }

  const corridorsBySubsystemPair = {};
  for (const proxy of proxies) {
    if (!proxy.neighborSubsystem) continue;
    const key = pairKey(proxy.subsystem, proxy.neighborSubsystem);
    if (!corridorsBySubsystemPair[key]) {
      corridorsBySubsystemPair[key] = {endpointCount: 0, sideCounts: {}};
    }
    const corridor = corridorsBySubsystemPair[key];
    corridor.endpointCount++;
    corridor.sideCounts[proxy.subsystem + '/' + proxy.side] =
      (corridor.sideCounts[proxy.subsystem + '/' + proxy.side] || 0) + 1;
  }

  return {
    schemaVersion: 1,
    diagnosticOnly: true,
    completeOriginalEdgeRouting: false,
    proxies,
    metrics: {
      containerOverlapPairs,
      minimumContainerClearance: Number.isFinite(minimumContainerClearance)
        ? minimumContainerClearance : null,
      tightestContainerPair,
      outerProxyCount: proxies.length,
      uniqueEndpointIdentities: identities.size,
      foreignContainerOverlapPairs,
      foreignContainerBufferConflictPairs,
      minimumForeignContainerClearance: Number.isFinite(minimumForeignContainerClearance)
        ? minimumForeignContainerClearance : null,
      minimumBufferedForeignContainerClearance: Number.isFinite(minimumBufferedForeignContainerClearance)
        ? minimumBufferedForeignContainerClearance : null,
      tightestProxyContainer,
      tightestBufferedProxyContainer,
      proxyOverlapPairs,
      proxyBufferConflictPairs,
      sameSubsystemProxyBufferConflictPairs,
      crossSubsystemProxyBufferConflictPairs,
      minimumProxyClearance: Number.isFinite(minimumProxyClearance) ? minimumProxyClearance : null,
      minimumBufferedProxyClearance: Number.isFinite(minimumBufferedProxyClearance)
        ? minimumBufferedProxyClearance : null,
      tightestProxyPair,
      tightestBufferedProxyPair,
      minimumCrossSubsystemProxyClearance: Number.isFinite(minimumCrossSubsystemProxyClearance)
        ? minimumCrossSubsystemProxyClearance : null,
      minimumBufferedCrossSubsystemProxyClearance:
        Number.isFinite(minimumBufferedCrossSubsystemProxyClearance)
          ? minimumBufferedCrossSubsystemProxyClearance : null,
      tightestCrossSubsystemProxyPair,
      tightestBufferedCrossSubsystemProxyPair
    },
    proxyContainerCollisionsByPair,
    proxyContainerCollisionDetailsByPair,
    corridorsBySubsystemPair
  };
}


/**
 * Build a hypothetical port inventory with one selected endpoint group moved
 * to a candidate side. This remains separate from the production allocator.
 */
function buildAlternateSideAssignment(placement, ports, selector, side, options = {}) {
  if (!selector || typeof selector.subsystem !== 'string' ||
      typeof selector.neighborSubsystem !== 'string' ||
      !SIDES.has(selector.currentSide)) {
    throw new TypeError('selector requires subsystem, neighborSubsystem, and currentSide');
  }
  if (!SIDES.has(side) || side === selector.currentSide) {
    throw new TypeError('candidate side must be a different valid wall side');
  }
  const selected = ports.filter(port =>
    port.subsystem === selector.subsystem &&
    port.neighborSubsystem === selector.neighborSubsystem &&
    port.side === selector.currentSide &&
    (!selector.role || port.role === selector.role) &&
    (selector.originalIndex == null || port.originalIndex === selector.originalIndex)
  );
  if (!selected.length) throw new Error('alternate-side selector matched no ports');

  const container = placement.subsystemContainers.find(box => box.subsystem === selector.subsystem);
  if (!container) throw new Error('missing selected subsystem container');
  const inset = options.inset ?? 12;
  const minSpacing = options.minSpacing ?? 6;
  if (!Number.isFinite(inset) || inset < 0) throw new RangeError('inset must be non-negative and finite');
  if (!Number.isFinite(minSpacing) || minSpacing <= 0) throw new RangeError('minSpacing must be positive and finite');

  const candidateIds = new Set(selected.map(port => port.edgeRef + '\\u0000' + port.role));
  const affected = ports.filter(port =>
    (port.subsystem === selector.subsystem && port.side === side) ||
    candidateIds.has(port.edgeRef + '\\u0000' + port.role)
  );
  const sidePorts = affected.slice().sort((a, b) =>
    a.neighborSubsystem.localeCompare(b.neighborSubsystem) ||
    a.edgeRef.localeCompare(b.edgeRef) || a.role.localeCompare(b.role)
  );
  const vertical = side === 'left' || side === 'right';
  const length = vertical ? container.height : container.width;
  const available = Math.max(0, length - 2 * inset);
  const spacing = available / (sidePorts.length + 1);
  const replacements = new Map();
  sidePorts.forEach((port, index) => {
    const moved = candidateIds.has(port.edgeRef + '\\u0000' + port.role);
    if (!moved && port.side !== side) return;
    const coordinate = inset + available * (index + 1) / (sidePorts.length + 1);
    const x = vertical ? (side === 'left' ? container.x : container.x + container.width)
      : container.x + coordinate;
    const y = vertical ? container.y + coordinate
      : (side === 'top' ? container.y : container.y + container.height);
    replacements.set(port.edgeRef + '\\u0000' + port.role, {
      ...port, side, x, y, slot: index + 1, sidePortCount: sidePorts.length
    });
  });
  const candidatePorts = ports.map(port =>
    replacements.get(port.edgeRef + '\\u0000' + port.role) || port
  );
  return {
    ports: candidatePorts,
    movedEndpointCount: selected.length,
    resultingSidePortCount: sidePorts.length,
    availableSideLength: available,
    resultingPortSpacing: spacing,
    congested: spacing < minSpacing
  };
}

/**
 * Compare alternate wall-side assignments for a narrowly selected endpoint set.
 * Existing ports on each candidate side are re-slotted together with moved
 * endpoints so spacing and outer-proxy collisions are measured on one layout.
 */
function evaluateAlternateSideAssignments(placement, ports, selector, options = {}) {
  if (!selector || typeof selector.subsystem !== 'string' ||
      typeof selector.neighborSubsystem !== 'string' ||
      !SIDES.has(selector.currentSide)) {
    throw new TypeError('selector requires subsystem, neighborSubsystem, and currentSide');
  }
  const selected = ports.filter(port =>
    port.subsystem === selector.subsystem &&
    port.neighborSubsystem === selector.neighborSubsystem &&
    port.side === selector.currentSide &&
    (!selector.role || port.role === selector.role) &&
    (selector.originalIndex == null || port.originalIndex === selector.originalIndex)
  );
  if (!selected.length) throw new Error('alternate-side selector matched no ports');

  const candidates = [];
  for (const side of ['left', 'right', 'top', 'bottom']) {
    if (side === selector.currentSide) continue;
    const assignment = buildAlternateSideAssignment(placement, ports, selector, side, options);
    const diagnostic = analyzeOuterProxyCorridors(placement, assignment.ports, options);
    const candidateIds = new Set(selected.map(port => port.edgeRef + '\\u0000' + port.role));
    candidates.push({
      side,
      movedEndpointCount: assignment.movedEndpointCount,
      resultingSidePortCount: assignment.resultingSidePortCount,
      availableSideLength: assignment.availableSideLength,
      resultingPortSpacing: assignment.resultingPortSpacing,
      congested: assignment.congested,
      metrics: diagnostic.metrics,
      proxyContainerCollisionsByPair: diagnostic.proxyContainerCollisionsByPair,
      selectedEndpointCollisions: diagnostic.proxies.filter(proxy =>
        candidateIds.has(proxy.edgeRef + '\\u0000' + proxy.role) &&
        placement.subsystemContainers.some(box =>
          box.subsystem !== proxy.subsystem && rectanglesOverlap(proxy.rect, box)
        )
      ).length
    });
  }
  return {selector: {...selector}, selectedEndpointCount: selected.length, candidates};
}

module.exports = {analyzeOuterProxyCorridors, buildAlternateSideAssignment, evaluateAlternateSideAssignments, rectClearance, rectanglesOverlap};
