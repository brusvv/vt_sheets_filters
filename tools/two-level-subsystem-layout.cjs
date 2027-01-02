'use strict';

const {buildTwoLevelRoutingPlan} = require('./two-level-routing-plan.cjs');
const {facingSide} = require('./two-level-boundary-ports.cjs');

const LAYOUT_OPTIONS = Object.freeze({
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.spacing.nodeNode': '4',
  'elk.layered.spacing.nodeNodeBetweenLayers': '4',
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  'elk.layered.thoroughness': '1',
  'elk.layered.layering.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.unnecessaryBendpoints': 'true',
  'elk.spacing.edgeNode': '4',
  'elk.spacing.edgeEdge': '3',
  'elk.padding': '[top=24,left=24,bottom=24,right=24]'
});

const CONTAINER = Object.freeze({left: 18, top: 34, right: 18, bottom: 18});

function nodeSize(node) {
  const raw = String(node.label || node.name || node.id);
  const label = raw.length > 36 ? raw.slice(0, 35) + '…' : raw;
  return {width: Math.max(92, Math.min(230, label.length * 6.4 + 22)), height: 34};
}

function pointsFromSections(sections, offsetX = 0, offsetY = 0) {
  return (sections || []).flatMap(section => [
    {x: section.startPoint.x + offsetX, y: section.startPoint.y + offsetY},
    ...(section.bendPoints || []).map(point => ({x: point.x + offsetX, y: point.y + offsetY})),
    {x: section.endPoint.x + offsetX, y: section.endPoint.y + offsetY}
  ]);
}

function boundsOf(items) {
  if (!items.length) return {x: 0, y: 0, width: 0, height: 0};
  const minX = Math.min(...items.map(item => item.x));
  const minY = Math.min(...items.map(item => item.y));
  const maxX = Math.max(...items.map(item => item.x + item.width));
  const maxY = Math.max(...items.map(item => item.y + item.height));
  return {x: minX, y: minY, width: maxX - minX, height: maxY - minY};
}

function reserveBoundaryPortSpace(children, metaLayout, plan, inset, minSpacing) {
  const boxById = new Map((metaLayout.children || []).map(child => [child.id, child]));
  const demand = new Map(children.map(child => [child.id, {left: 0, right: 0, top: 0, bottom: 0}]));
  const groupId = new Map(plan.groups.map(group => [group.subsystem, group.id]));
  for (const bundle of plan.bundles) {
    const sourceId = groupId.get(bundle.fromSubsystem);
    const targetId = groupId.get(bundle.toSubsystem);
    const sourceBox = boxById.get(sourceId);
    const targetBox = boxById.get(targetId);
    if (!sourceBox || !targetBox) throw new Error('meta layout lost a container while reserving ports');
    demand.get(sourceId)[facingSide(sourceBox, targetBox)] += bundle.edges.length;
    demand.get(targetId)[facingSide(targetBox, sourceBox)] += bundle.edges.length;
  }

  let changed = false;
  const expanded = children.map(child => {
    const sides = demand.get(child.id);
    const requiredHeight = Math.max(
      sides.left ? 2 * inset + (sides.left + 1) * minSpacing : 0,
      sides.right ? 2 * inset + (sides.right + 1) * minSpacing : 0
    );
    const requiredWidth = Math.max(
      sides.top ? 2 * inset + (sides.top + 1) * minSpacing : 0,
      sides.bottom ? 2 * inset + (sides.bottom + 1) * minSpacing : 0
    );
    const width = Math.max(child.width, requiredWidth);
    const height = Math.max(child.height, requiredHeight);
    if (width > child.width + 1e-9 || height > child.height + 1e-9) changed = true;
    return {...child, width, height};
  });
  return {children: expanded, changed};
}

/**
 * Experimental two-level placement:
 * 1) independently lay out each subsystem and its internal edges;
 * 2) lay out subsystem containers connected by one meta-edge per lossless bundle;
 * 3) translate local node/internal-edge geometry into global coordinates.
 *
 * Cross-subsystem meta routes are intentionally NOT expanded into original
 * edge routes. The result is a placement experiment, not a complete router.
 */
async function layoutTwoLevelSubsystems(graph, elk) {
  if (!elk || typeof elk.layout !== 'function') throw new TypeError('elk.layout is required');
  const plan = buildTwoLevelRoutingPlan(graph);
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  const internalBySubsystem = new Map();
  for (const item of plan.internalEdges) {
    if (!internalBySubsystem.has(item.subsystem)) internalBySubsystem.set(item.subsystem, []);
    internalBySubsystem.get(item.subsystem).push(item);
  }

  const localLayouts = new Map();
  for (const group of plan.groups) {
    const nodes = group.nodeIds.map(id => {
      const node = nodeById.get(id);
      return {id, ...nodeSize(node)};
    });
    const edges = (internalBySubsystem.get(group.subsystem) || []).map(item => ({
      id: 'internal-edge:' + item.originalIndex,
      sources: [item.edge.from],
      targets: [item.edge.to]
    }));
    const layout = await elk.layout({
      id: group.id + ':local',
      layoutOptions: {...LAYOUT_OPTIONS},
      children: nodes,
      edges
    });
    const byId = new Map((layout.children || []).map(child => [child.id, child]));
    if (byId.size !== nodes.length || nodes.some(node => !byId.has(node.id))) {
      throw new Error('local layout lost nodes in subsystem: ' + group.subsystem);
    }
    const edgeById = new Map((layout.edges || []).map(edge => [edge.id, edge]));
    for (const item of internalBySubsystem.get(group.subsystem) || []) {
      if (!edgeById.has('internal-edge:' + item.originalIndex)) {
        throw new Error('local layout lost internal edge: ' + item.originalIndex);
      }
    }
    const width = layout.width || Math.max(0, ...layout.children.map(child => child.x + child.width));
    const height = layout.height || Math.max(0, ...layout.children.map(child => child.y + child.height));
    localLayouts.set(group.subsystem, {layout, byId, edgeById, width, height});
  }

  let metaChildren = plan.groups.map(group => {
    const local = localLayouts.get(group.subsystem);
    return {
      id: group.id,
      width: local.width + CONTAINER.left + CONTAINER.right,
      height: local.height + CONTAINER.top + CONTAINER.bottom
    };
  });
  const metaEdges = plan.bundles.map(bundle => ({
    id: bundle.id,
    sources: [plan.groups.find(group => group.subsystem === bundle.fromSubsystem).id],
    targets: [plan.groups.find(group => group.subsystem === bundle.toSubsystem).id]
  }));
  const portInset = 12;
  const minPortSpacing = 6;
  const maxPortReservationPasses = 8;
  let metaLayout;
  let portReservationPasses = 0;
  let reservationConverged = false;
  for (let pass = 0; pass < maxPortReservationPasses; pass++) {
    portReservationPasses = pass + 1;
    metaLayout = await elk.layout({
      id: 'two-level-meta-graph',
      layoutOptions: {...LAYOUT_OPTIONS, 'elk.padding': '[top=40,left=40,bottom=40,right=40]'},
      children: metaChildren,
      edges: metaEdges
    });
    const currentIds = new Map((metaLayout.children || []).map(child => [child.id, child]));
    if (currentIds.size !== metaChildren.length || metaChildren.some(child => !currentIds.has(child.id))) {
      throw new Error('meta layout lost subsystem containers');
    }
    const reservation = reserveBoundaryPortSpace(metaChildren, metaLayout, plan, portInset, minPortSpacing);
    if (!reservation.changed) {
      reservationConverged = true;
      break;
    }
    metaChildren = reservation.children;
  }
  if (!reservationConverged) {
    throw new Error('meta layout port reservation did not converge within ' + maxPortReservationPasses + ' passes');
  }

  const metaById = new Map((metaLayout.children || []).map(child => [child.id, child]));
  if (metaById.size !== metaChildren.length || metaChildren.some(child => !metaById.has(child.id))) {
    throw new Error('meta layout lost subsystem containers');
  }
  const nodes = [];
  const internalRoutes = [];
  for (const group of plan.groups) {
    const container = metaById.get(group.id);
    const local = localLayouts.get(group.subsystem);
    for (const nodeId of group.nodeIds) {
      const child = local.byId.get(nodeId);
      nodes.push({
        id: nodeId,
        subsystem: group.subsystem,
        x: container.x + CONTAINER.left + child.x,
        y: container.y + CONTAINER.top + child.y,
        width: child.width,
        height: child.height
      });
    }
    for (const item of internalBySubsystem.get(group.subsystem) || []) {
      const route = local.edgeById.get('internal-edge:' + item.originalIndex);
      internalRoutes.push({
        originalIndex: item.originalIndex,
        edgeRef: item.edgeRef,
        points: pointsFromSections(route.sections,
          container.x + CONTAINER.left, container.y + CONTAINER.top)
      });
    }
  }

  const metaEdgeById = new Map((metaLayout.edges || []).map(edge => [edge.id, edge]));
  const bundleRoutes = plan.bundles.map(bundle => {
    const edge = metaEdgeById.get(bundle.id);
    if (!edge) throw new Error('meta layout lost bundle: ' + bundle.id);
    return {
      bundleId: bundle.id,
      originalEdgeRefs: bundle.edges.map(item => item.edgeRef),
      points: pointsFromSections(edge.sections)
    };
  });
  const nodeBounds = boundsOf(nodes);
  return {
    schemaVersion: 1,
    layoutKind: 'two-level-subsystem-placement',
    completeOriginalEdgeRouting: false,
    nodes: nodes.sort((a, b) => a.id.localeCompare(b.id)),
    internalRoutes: internalRoutes.sort((a, b) => a.originalIndex - b.originalIndex),
    bundleRoutes,
    subsystemContainers: plan.groups.map(group => {
      const box = metaById.get(group.id);
      return {
        id: group.id,
        subsystem: group.subsystem,
        x: box.x, y: box.y, width: box.width, height: box.height
      };
    }),
    metrics: {
      nodes: nodes.length,
      originalEdges: graph.edges.length,
      internalEdges: plan.inventory.internalEdges,
      internalEdgesRouted: internalRoutes.filter(route => route.points.length >= 2).length,
      crossSubsystemEdges: plan.inventory.crossSubsystemEdges,
      crossSubsystemBundles: plan.inventory.bundles,
      bundlesPlaced: bundleRoutes.filter(route => route.points.length >= 2).length,
      nodeBoundsWidth: nodeBounds.width,
      nodeBoundsHeight: nodeBounds.height,
      metaGraphWidth: metaLayout.width,
      metaGraphHeight: metaLayout.height,
      portReservationPasses
    }
  };
}

module.exports = {layoutTwoLevelSubsystems, nodeSize, pointsFromSections, reserveBoundaryPortSpace};

if (require.main === module) {
  const fs = require('node:fs');
  const path = require('node:path');
  const ELK = require('elkjs');
  const graphPath = process.argv[2] || path.join(__dirname, '../analysis/graph.json');
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  const started = Date.now();
  layoutTwoLevelSubsystems(graph, new ELK({algorithms: ['layered']})).then(result => {
    console.log(JSON.stringify({...result.metrics, layoutMs: Date.now() - started,
      completeOriginalEdgeRouting: result.completeOriginalEdgeRouting}, null, 2));
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
