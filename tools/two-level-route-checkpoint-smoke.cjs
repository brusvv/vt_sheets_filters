'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {buildTwoLevelRoutingPlan} = require('./two-level-routing-plan.cjs');
const {
  selectBundleRepresentatives,
  runOuterProxyCorridorMatrixSmoke
} = require('./two-level-outer-proxy-corridor-matrix-smoke.cjs');
const {findProperCrossingSegments} = require('./two-level-route-reservation-geometry.cjs');

const ROUTE_PREFIX = 'outer-corridor-matrix-edge:';
const CHECKPOINT_X_VALUES = [10600, 10800, 11000];
const CHECKPOINT_Y = 7014.3;
const ROUTING_PARAMETER_KEYS = [
  'segmentPenalty', 'anglePenalty', 'crossingPenalty', 'clusterCrossingPenalty',
  'fixedSharedPathPenalty', 'portDirectionPenalty', 'shapeBufferDistance',
  'idealNudgingDistance', 'reverseDirectionPenalty'
];
const ROUTING_OPTION_KEYS = [
  'nudgeOrthogonalSegmentsConnectedToShapes',
  'nudgeOrthogonalTouchingColinearSegments',
  'performUnifyingNudgingPreprocessingStep',
  'nudgeSharedPathsWithCommonEndPoint'
];

function dispose(value) {
  if (value && typeof value.delete === 'function') value.delete();
}

function sideDirection(side) {
  return ({NORTH: 1, SOUTH: 2, WEST: 4, EAST: 8})[side] ?? 15;
}

function applyOptions(router, Avoid, options) {
  for (const key of ROUTING_PARAMETER_KEYS) {
    if (typeof options[key] === 'number') {
      router.setRoutingParameter(Avoid.RoutingParameter[key], options[key]);
    }
  }
  for (const key of ROUTING_OPTION_KEYS) {
    if (typeof options[key] === 'boolean') {
      router.setRoutingOption(Avoid.RoutingOption[key], options[key]);
    }
  }
}

async function routeEdgesWithCheckpoints(graph, options, targetRouteId, checkpoint) {
  const {AvoidLib} = await import('libavoid-js');
  await AvoidLib.load();
  const Avoid = AvoidLib.getInstance();
  const router = new Avoid.Router(Avoid.RouterFlag.OrthogonalRouting.value);
  const shapes = new Map();
  const pinClasses = new Map();
  const portSides = new Map();
  const connectors = new Map();

  try {
    applyOptions(router, Avoid, options);

    for (const node of graph.children || []) {
      const topLeft = new Avoid.Point(node.x, node.y);
      const bottomRight = new Avoid.Point(node.x + node.width, node.y + node.height);
      const rectangle = new Avoid.Rectangle(topLeft, bottomRight);
      let shape;
      try {
        shape = new Avoid.ShapeRef(router, rectangle);
      } finally {
        dispose(topLeft);
        dispose(bottomRight);
        dispose(rectangle);
      }
      shapes.set(node.id, shape);

      for (const port of node.ports || []) {
        const classId = 2;
        const proportionX = Math.max(0, Math.min(1,
          (port.x + port.width / 2) / node.width));
        const proportionY = Math.max(0, Math.min(1,
          (port.y + port.height / 2) / node.height));
        const side = String(port.properties?.['port.side'] || '').toUpperCase();
        const pin = new Avoid.ShapeConnectionPin(
          shape, classId, proportionX, proportionY, true, 0, sideDirection(side)
        );
        pin.setExclusive(false);
        pinClasses.set(port.id, classId);
        portSides.set(port.id, side.toLowerCase());
      }
    }

    for (const edge of graph.edges || []) {
      const sourceShape = shapes.get(edge.source);
      const targetShape = shapes.get(edge.target);
      const sourcePin = pinClasses.get(edge.sourcePort);
      const targetPin = pinClasses.get(edge.targetPort);
      if (!sourceShape || !targetShape || sourcePin === undefined || targetPin === undefined) {
        throw new Error('checkpoint router could not resolve endpoint shapes/pins for ' + edge.id);
      }
      const sourceEnd = new Avoid.ConnEnd(sourceShape, sourcePin);
      const targetEnd = new Avoid.ConnEnd(targetShape, targetPin);
      let connector;
      try {
        connector = new Avoid.ConnRef(router, sourceEnd, targetEnd);
      } finally {
        dispose(sourceEnd);
        dispose(targetEnd);
      }
      if (edge.id === targetRouteId && checkpoint) {
        // libavoid-js@0.5.0-beta.5 exposes the generated embind method
        // _setCheckpoints(packedVector), while the ergonomic JS adapter
        // setRoutingCheckpoints([...]) is not installed in this pinned build.
        if (typeof connector._setCheckpoints !== 'function') {
          throw new Error('installed libavoid-js ConnRef does not expose _setCheckpoints');
        }
        // Packed layout: [x, y, arrivalDirections, departureDirections].
        // 15 is ConnDirAll, matching the adapter's default for both directions.
        connector._setCheckpoints([checkpoint.x, checkpoint.y, 15, 15]);
      }
      connectors.set(edge.id, connector);
    }

    router.processTransaction();
    const routes = new Map();
    for (const [edgeId, connector] of connectors) {
      const displayRoute = connector.displayRoute();
      const points = [];
      try {
        for (let index = 0; index < displayRoute.size(); index++) {
          const point = displayRoute.at(index);
          try {
            points.push({x: point.x, y: point.y});
          } finally {
            dispose(point);
          }
        }
      } finally {
        dispose(displayRoute);
      }
      if (points.length < 2) throw new Error('Libavoid returned an incomplete route: ' + edgeId);
      const edge = graph.edges.find(item => item.id === edgeId);
      routes.set(edgeId, {
        sourcePoint: points[0],
        targetPoint: points[points.length - 1],
        bendPoints: points.slice(1, -1),
        sourceSide: portSides.get(edge.sourcePort),
        targetSide: portSides.get(edge.targetPort)
      });
    }
    return routes;
  } finally {
    dispose(router);
  }
}

async function runCheckpointMatrix(graph, elk, checkpoint) {
  const plan = buildTwoLevelRoutingPlan(graph);
  const selected = selectBundleRepresentatives(plan);
  const target = selected.find(item => item.originalIndex === 831);
  if (!target) throw new Error('target route 831 is missing from the representative matrix');
  const targetRouteId = ROUTE_PREFIX + encodeURIComponent(target.edgeRef);
  const routeEdges = (routingGraph, options) =>
    routeEdgesWithCheckpoints(routingGraph, options, targetRouteId, checkpoint);
  const result = await runOuterProxyCorridorMatrixSmoke(graph, elk, routeEdges, {
    laneMoves: [{originalIndex: 683, role: 'target', side: 'top'}],
    idealNudgingDistance: 1.5,
    crossingPenalty: 1000,
    nudgeOrthogonalSegmentsConnectedToShapes: true,
    nudgeOrthogonalTouchingColinearSegments: true,
    performUnifyingNudgingPreprocessingStep: true,
    nudgeSharedPathsWithCommonEndPoint: true
  });
  const edge42 = result.routes.find(route => route.originalIndex === 42);
  const edge831 = result.routes.find(route => route.originalIndex === 831);
  if (!edge42 || !edge831) throw new Error('target pair 42 ↔ 831 is incomplete');
  const targetCrossings = findProperCrossingSegments(edge42, edge831);
  return {
    checkpoint,
    validation: result.validation,
    metrics: result.metrics,
    targetPair: {
      originalIndexes: [42, 831],
      crossingCount: targetCrossings.length,
      crossingSegments: targetCrossings,
      edge42: edge42.points,
      edge831: edge831.points
    },
    routes: result.routes
  };
}

async function main() {
  const graphPath = process.argv.slice(2).find(arg => !arg.startsWith('--')) ||
    path.join(__dirname, '../analysis/graph.json');
  const outputArg = process.argv.find(arg => arg.startsWith('--write='));
  const outputPath = outputArg ? path.resolve(outputArg.slice('--write='.length)) : null;
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  const ELK = require('elkjs');
  const elk = new ELK({algorithms: ['layered']});
  const results = [];
  results.push(await runCheckpointMatrix(graph, elk, null));
  for (const x of CHECKPOINT_X_VALUES) {
    results.push(await runCheckpointMatrix(graph, elk, {x, y: CHECKPOINT_Y}));
  }
  const output = {
    schemaVersion: 1,
    experiment: 'two-level-libavoid-routing-checkpoints-42-831',
    diagnosticOnly: true,
    completeOriginalEdgeRouting: false,
    baselineExpected: {selectedRoutes: 40, crossingPairs: 13, overlapPairs: 0, touchingPairs: 0},
    checkpointTargetOriginalIndex: 831,
    checkpointY: CHECKPOINT_Y,
    results
  };
  if (outputPath) {
    fs.mkdirSync(path.dirname(outputPath), {recursive: true});
    fs.writeFileSync(outputPath, JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify({
    experiment: output.experiment,
    results: results.map(({checkpoint, validation, metrics, targetPair}) => ({
      checkpoint,
      validation,
      selectedRoutes: metrics.selectedRoutes,
      crossingPairs: metrics.routePairMetrics.crossingPairs,
      overlapPairs: metrics.routePairMetrics.overlapPairs,
      touchingPairs: metrics.routePairMetrics.touchingPairs,
      targetPairCrossingCount: targetPair.crossingCount,
      targetPairCrossingSegments: targetPair.crossingSegments,
      averageRouteLength: metrics.averageRouteLength,
      averageBends: metrics.averageBends,
      unrelatedProxyObstructionPairs: metrics.unrelatedProxyObstructionPairs,
      subsystemContainerObstructionPairs: metrics.subsystemContainerObstructionPairs
    }))
  }, null, 2));
  if (!baselineMatchesExpected || results.some(result => !result.validation.passed)) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
