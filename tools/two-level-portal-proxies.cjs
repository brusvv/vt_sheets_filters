'use strict';

const {
  buildSubsystemPortalGeometry,
  validateRouteAgainstWallGeometry
} = require('./two-level-portal-geometry.cjs');


const SIDES = new Set(['left', 'right', 'top', 'bottom']);

function finiteRect(rect) {
  return rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
    rect.width > 0 && rect.height > 0;
}

function overlaps(a, b, epsilon = 1e-7) {
  return a.x < b.x + b.width - epsilon &&
    a.x + a.width > b.x + epsilon &&
    a.y < b.y + b.height - epsilon &&
    a.y + a.height > b.y + epsilon;
}

function buildInnerPortalProxies(placement, ports, options = {}) {
  if (!placement || !Array.isArray(placement.nodes) ||
      !Array.isArray(placement.subsystemContainers) || !Array.isArray(ports)) {
    throw new TypeError('placement nodes, subsystemContainers, and ports are required');
  }
  const proxySize = options.proxySize ?? 4;
  const wallThickness = options.wallThickness ?? 2;
  const obstacleBuffer = options.obstacleBuffer ?? 1;
  const epsilon = options.epsilon ?? 0.05;
  for (const [name, value] of Object.entries({
    proxySize, wallThickness, obstacleBuffer, epsilon
  })) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(name + ' must be a positive finite number');
    }
  }

  const containers = new Map();
  for (const box of placement.subsystemContainers) {
    if (!box || typeof box.subsystem !== 'string' || !finiteRect(box)) {
      throw new TypeError('every subsystem container must have a subsystem and positive finite bounds');
    }
    if (containers.has(box.subsystem)) throw new Error('duplicate subsystem container: ' + box.subsystem);
    containers.set(box.subsystem, box);
  }
  const nodeIds = new Set();
  for (const node of placement.nodes) {
    if (!node || typeof node.id !== 'string' || !finiteRect(node)) {
      throw new TypeError('every placed node must have an id and positive finite bounds');
    }
    if (nodeIds.has(node.id)) throw new Error('duplicate placed node: ' + node.id);
    nodeIds.add(node.id);
  }

  const identities = new Set();
  const proxies = [];
  for (const port of ports) {
    if (!port || typeof port.edgeRef !== 'string' ||
        !['source', 'target'].includes(port.role) || !SIDES.has(port.side) ||
        !Number.isFinite(port.x) || !Number.isFinite(port.y)) {
      throw new TypeError('each port must have edgeRef, role, side, and finite coordinates');
    }
    const identity = port.edgeRef + '\u0000' + port.role;
    if (identities.has(identity)) throw new Error('duplicate portal proxy identity: ' + port.edgeRef + '/' + port.role);
    identities.add(identity);
    const box = containers.get(port.subsystem);
    if (!box) throw new Error('missing subsystem container for portal: ' + port.subsystem);

    const right = box.x + box.width;
    const bottom = box.y + box.height;
    const onBoundary = port.side === 'left' ? Math.abs(port.x - box.x) <= epsilon :
      port.side === 'right' ? Math.abs(port.x - right) <= epsilon :
      port.side === 'top' ? Math.abs(port.y - box.y) <= epsilon :
      Math.abs(port.y - bottom) <= epsilon;
    if (!onBoundary) throw new Error('portal is not on its declared subsystem boundary: ' + identity);

    const offset = wallThickness + obstacleBuffer + epsilon;
    let x, y;
    if (port.side === 'left') {
      x = box.x + offset;
      y = port.y - proxySize / 2;
    } else if (port.side === 'right') {
      x = right - offset - proxySize;
      y = port.y - proxySize / 2;
    } else if (port.side === 'top') {
      x = port.x - proxySize / 2;
      y = box.y + offset;
    } else {
      x = port.x - proxySize / 2;
      y = bottom - offset - proxySize;
    }
    const rect = {x, y, width: proxySize, height: proxySize};
    const interior = {
      x: box.x + offset,
      y: box.y + offset,
      width: box.width - 2 * offset,
      height: box.height - 2 * offset
    };
    if (!finiteRect(interior) || rect.x < interior.x - epsilon ||
        rect.y < interior.y - epsilon ||
        rect.x + rect.width > interior.x + interior.width + epsilon ||
        rect.y + rect.height > interior.y + interior.height + epsilon) {
      throw new Error('inner proxy does not fit inside the buffered subsystem interior: ' + identity);
    }

    const facePoint = port.side === 'left' ? {x: rect.x, y: port.y} :
      port.side === 'right' ? {x: rect.x + rect.width, y: port.y} :
      port.side === 'top' ? {x: port.x, y: rect.y} :
      {x: port.x, y: rect.y + rect.height};
    proxies.push({
      id: 'inner-proxy:' + encodeURIComponent(port.edgeRef) + ':' + port.role,
      edgeRef: port.edgeRef,
      originalIndex: port.originalIndex,
      role: port.role,
      subsystem: port.subsystem,
      nodeId: port.nodeId,
      side: port.side,
      port: {x: port.x, y: port.y},
      rect,
      facePoint
    });
  }

  let nodeProxyOverlapPairs = 0;
  for (const proxy of proxies) {
    for (const node of placement.nodes) {
      if (overlaps(proxy.rect, node)) nodeProxyOverlapPairs++;
    }
  }
  let proxyOverlapPairs = 0;
  for (let i = 0; i < proxies.length; i++) {
    for (let j = i + 1; j < proxies.length; j++) {
      if (overlaps(proxies[i].rect, proxies[j].rect)) proxyOverlapPairs++;
    }
  }
  if (nodeProxyOverlapPairs || proxyOverlapPairs) {
    throw new Error('inner proxy placement collisions: node=' + nodeProxyOverlapPairs +
      ', proxy=' + proxyOverlapPairs);
  }

  const sideCounts = {};
  for (const proxy of proxies) {
    const key = proxy.subsystem + '/' + proxy.side;
    sideCounts[key] = (sideCounts[key] || 0) + 1;
  }
  return {
    schemaVersion: 1,
    placementKind: 'buffered-inner-portal-proxies',
    completeOriginalEdgeRouting: false,
    proxies: proxies.sort((a, b) =>
      a.edgeRef.localeCompare(b.edgeRef) || a.role.localeCompare(b.role)),
    metrics: {
      proxies: proxies.length,
      uniquePortalIdentities: identities.size,
      nodeProxyOverlapPairs,
      proxyOverlapPairs,
      sideGroups: Object.keys(sideCounts).length,
      minimumProxySize: proxySize,
      wallThickness,
      obstacleBuffer,
      epsilon
    },
    sideCounts
  };
}


function validateInnerPortalConnectors(placement, ports, proxies, options = {}) {
  if (!placement || !Array.isArray(placement.subsystemContainers) ||
      !Array.isArray(ports) || !Array.isArray(proxies)) {
    throw new TypeError('placement containers, ports, and proxies are required');
  }
  const portalWidth = options.portalWidth ?? 3.5;
  if (!Number.isFinite(portalWidth) || portalWidth <= 0) {
    throw new RangeError('portalWidth must be a positive finite number');
  }
  const proxyByIdentity = new Map(proxies.map(proxy =>
    [proxy.edgeRef + '\u0000' + proxy.role, proxy]));
  if (proxyByIdentity.size !== proxies.length || proxies.length !== ports.length) {
    throw new Error('inner proxy inventory does not match portal endpoint inventory');
  }
  const portsBySubsystem = new Map();
  for (const port of ports) {
    if (!portsBySubsystem.has(port.subsystem)) portsBySubsystem.set(port.subsystem, []);
    portsBySubsystem.get(port.subsystem).push(port);
  }
  const containerBySubsystem = new Map(
    placement.subsystemContainers.map(box => [box.subsystem, box])
  );
  let connectorCount = 0;
  let wallObstructionPairs = 0;
  let wallCrossingsOutsidePortals = 0;
  let portalIdentityMismatches = 0;
  let portalBufferClearanceFailures = 0;
  let portalCrossingCountMismatch = 0;
  let wallCoverageGaps = 0;
  let wallCoverageUnexpectedBlocks = 0;
  let portalGeometryCount = 0;

  for (const [subsystem, subsystemPorts] of portsBySubsystem) {
    const container = containerBySubsystem.get(subsystem);
    if (!container) throw new Error('missing subsystem container for connector geometry: ' + subsystem);
    const portalInputs = subsystemPorts.map(port => ({
      edgeRef: port.edgeRef,
      originalIndex: port.originalIndex,
      role: port.role,
      subsystem,
      side: port.side,
      center: {x: port.x, y: port.y},
      width: portalWidth
    }));
    const geometry = buildSubsystemPortalGeometry(container, portalInputs, options);
    portalGeometryCount++;
    wallCoverageGaps += geometry.metrics.wallCoverageGaps;
    wallCoverageUnexpectedBlocks += geometry.metrics.wallCoverageUnexpectedBlocks;
    const geometryPortalByIdentity = new Map(geometry.portals.map(portal =>
      [portal.edgeRef + '\u0000' + portal.role, portal]));

    for (const port of subsystemPorts) {
      const identity = port.edgeRef + '\u0000' + port.role;
      const proxy = proxyByIdentity.get(identity);
      const expectedPortal = geometryPortalByIdentity.get(identity);
      if (!proxy || !expectedPortal) throw new Error('missing proxy or portal geometry for ' + identity);
      const validation = validateRouteAgainstWallGeometry(
        [proxy.facePoint, proxy.port], geometry, expectedPortal
      );
      wallObstructionPairs += validation.wallObstructionPairs;
      wallCrossingsOutsidePortals += validation.wallCrossingsOutsidePortals;
      portalIdentityMismatches += validation.portalIdentityMismatches;
      portalBufferClearanceFailures += validation.portalBufferClearanceFailures;
      portalCrossingCountMismatch += validation.portalCrossingCountMismatch;
      if (!validation.valid) {
        throw new Error('inner proxy portal connector failed geometry validation for ' +
          identity + ': ' + JSON.stringify(validation));
      }
      connectorCount++;
    }
  }

  const metrics = {
    connectorCount,
    portalGeometryCount,
    portalWidth,
    wallObstructionPairs,
    wallCrossingsOutsidePortals,
    portalIdentityMismatches,
    portalBufferClearanceFailures,
    portalCrossingCountMismatch,
    wallCoverageGaps,
    wallCoverageUnexpectedBlocks
  };
  if (connectorCount !== ports.length || wallObstructionPairs ||
      wallCrossingsOutsidePortals || portalIdentityMismatches ||
      portalBufferClearanceFailures || portalCrossingCountMismatch ||
      wallCoverageGaps || wallCoverageUnexpectedBlocks) {
    throw new Error('inner portal connector acceptance failed: ' + JSON.stringify(metrics));
  }
  return metrics;
}

module.exports = {buildInnerPortalProxies, validateInnerPortalConnectors, overlaps};
