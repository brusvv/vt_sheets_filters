'use strict';

const {test, expect} = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const graph = JSON.parse(fs.readFileSync(path.join(__dirname, '../analysis/graph.json'), 'utf8'));
const subsystemCount = new Set(graph.nodes.filter(node => node.type === 'GLOBAL_SYMBOL').map(node => node.subsystem || 'unknown')).size;

function assertNoNodeCollisions(boxes) {
  // Use a cell size based on rendered node dimensions. A fixed 320px cell
  // collapses the entire zoom-to-fit graph into one bucket and degenerates
  // the audit into a quadratic scan.
  const cellSize = Math.max(1, ...boxes.map(box =>
    Math.max(box.right - box.x, box.bottom - box.y)
  )) + 1;
  const buckets = new Map();
  for (const box of boxes) {
    const minX = Math.floor(box.x / cellSize);
    const maxX = Math.floor((box.right - 0.01) / cellSize);
    const minY = Math.floor(box.y / cellSize);
    const maxY = Math.floor((box.bottom - 0.01) / cellSize);
    const candidates = new Set();
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (const other of buckets.get(x + ':' + y) || []) candidates.add(other);
      }
    }
    for (const other of candidates) {
      const overlapX = Math.min(box.right, other.right) - Math.max(box.x, other.x);
      const overlapY = Math.min(box.bottom, other.bottom) - Math.max(box.y, other.y);
      if (overlapX > 0.5 && overlapY > 0.5) {
        throw new Error('node rectangles overlap: ' + JSON.stringify({box, other}));
      }
    }
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const key = x + ':' + y;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(box);
      }
    }
  }
}
test('overview automatically fits all subsystem nodes inside the visible stage', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');
  const stage = await page.locator('#stage').boundingBox();
  const boxes = await page.locator('#graph .node.subsystem').evaluateAll(nodes =>
    nodes.map(node => {
      const r = node.getBoundingClientRect();
      return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};
    })
  );
  expect(boxes).toHaveLength(subsystemCount);
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(stage.x - 1);
    expect(box.y).toBeGreaterThanOrEqual(stage.y - 1);
    expect(box.right).toBeLessThanOrEqual(stage.x + stage.width + 1);
    expect(box.bottom).toBeLessThanOrEqual(stage.y + stage.height + 1);
  }
});

test('overview edge-type filters remove aggregated edges', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');
  await page.locator('#types input').evaluateAll(inputs => {
    inputs.forEach(input => {
      input.checked = false;
      input.dispatchEvent(new Event('change', {bubbles:true}));
    });
  });
  await expect(page.locator('#status')).toContainText(subsystemCount + ' nodes · 0 visible edges');
});

test('overview preserves the original type of aggregated cross-subsystem edges', async ({page}) => {
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  const globalSubsystems = new Set(graph.nodes.filter(node => node.type === 'GLOBAL_SYMBOL').map(node => node.subsystem || 'unknown'));
  const typesWithCrossSubsystemEdges = [...new Set(graph.edges.filter(edge => {
    const from = nodeById.get(edge.from), to = nodeById.get(edge.to);
    return from && to &&
      (from.subsystem || 'unknown') !== (to.subsystem || 'unknown') &&
      globalSubsystems.has(from.subsystem || 'unknown') &&
      globalSubsystems.has(to.subsystem || 'unknown');
  }).map(edge => edge.type))];
  expect(typesWithCrossSubsystemEdges.length).toBeGreaterThan(0);

  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');
  for (const type of typesWithCrossSubsystemEdges) {
    await page.locator('#types input').evaluateAll((inputs, selectedType) => {
      for (const input of inputs) {
        input.checked = input.value === selectedType;
        input.dispatchEvent(new Event('change', {bubbles:true}));
      }
    }, type);
    const renderedTypes = await page.locator('.edge').evaluateAll(edges => edges.map(edge => edge.dataset.type));
    expect(renderedTypes.length, 'expected overview edges for ' + type).toBeGreaterThan(0);
    expect(renderedTypes.every(renderedType => renderedType === type),
      'overview must not relabel ' + type + ' dependencies as another edge type').toBeTruthy();
  }
});

test('hierarchy and dependency navigation restore the previous node, details, and graph state', async ({page}) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(subsystemCount);

  await page.locator('#graph .node.subsystem').filter({hasText: 'filtering'}).click();
  await expect(page.locator('#view')).toHaveValue('subsystem');
  await expect(page.locator('#details')).toContainText('Source files');
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(10);

  await page.locator('#graph .node.subsystem').filter({hasText: 'filters.gs'}).click();
  await expect(page.locator('#details')).toContainText('Source file');
  await expect(page.locator('#back')).toHaveText('← Back to filtering');
  const fileNodeCount = await page.locator('#graph .node').count();
  expect(fileNodeCount).toBeGreaterThan(1);
  expect(fileNodeCount).toBeLessThan(250);

  const filePath = graph.nodes.find(n => n.type === 'GLOBAL_SYMBOL' &&
    (n.file === 'filtering/filters.gs' || (n.definitions || []).some(d => d.file === 'filtering/filters.gs')) &&
    graph.edges.some(e => e.from === n.id || e.to === n.id));
  expect(filePath).toBeTruthy();
  await page.locator('.node[data-id="' + filePath.id + '"]').click();
  await expect(page.locator('#details h2')).toContainText(filePath.label);

  const connection = page.locator('#details [data-node]').first();
  await expect(connection).toBeVisible();
  const linkedId = await connection.getAttribute('data-node');
  await connection.click();
  const linkedNode = graph.nodes.find(n => n.id === linkedId);
  await expect(page.locator('#details h2')).toContainText(linkedNode.label);

  // Back restores the selected function after following one of its dependencies.
  await page.locator('#back').click();
  await expect(page.locator('#details h2')).toContainText(filePath.label);
  await expect(page.locator('.node[data-id="' + filePath.id + '"]')).toHaveClass(/selected/);

  // Then restore the file list, subsystem overview, and global overview in order.
  await page.locator('#back').click();
  await expect(page.locator('#details')).toContainText('Source file');
  await expect(page.locator('#graph .node')).toHaveCount(fileNodeCount);
  await page.locator('#back').click();
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(10);
  await page.locator('#back').click();
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(subsystemCount);
  await expect(page.locator('#back')).toBeHidden();

  expect(pageErrors).toEqual([]);
});

test('zoom is cursor-centered and pan updates the existing SVG scene', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');

  const scene = page.locator('#graph > g').last();
  const before = await scene.getAttribute('transform');
  const stage = await page.locator('#stage').boundingBox();
  await page.mouse.move(stage.x + stage.width * 0.75, stage.y + stage.height * 0.25);
  await page.mouse.wheel(0, -250);
  await expect.poll(() => scene.getAttribute('transform')).not.toBe(before);

  const zoomed = await scene.getAttribute('transform');
  await page.mouse.move(stage.x + stage.width - 30, stage.y + stage.height - 30);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width - 90, stage.y + stage.height - 80);
  await page.mouse.up();
  await expect.poll(() => scene.getAttribute('transform')).not.toBe(zoomed);
});

test('full graph renders every generated node and edge without node collisions', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');
  const start = Date.now();
  await page.locator('#view').selectOption('full');
  await expect(page.locator('#status')).toContainText(graph.counts.nodes.toLocaleString('en-US') + ' nodes');
  await expect(page.locator('#status')).toContainText(graph.counts.edges.toLocaleString('en-US') + ' visible edges');
  await expect(page.locator('#graph .node')).toHaveCount(graph.nodes.length);
  await expect(page.locator('#graph .edge')).toHaveCount(graph.edges.length);
  const stage = await page.locator('#stage').boundingBox();
  const boxes = await page.locator('#graph .node').evaluateAll(nodes =>
    nodes.map(node => {
      const r = node.getBoundingClientRect();
      return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};
    })
  );
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(stage.x - 1);
    expect(box.y).toBeGreaterThanOrEqual(stage.y - 1);
    expect(box.right).toBeLessThanOrEqual(stage.x + stage.width + 1);
    expect(box.bottom).toBeLessThanOrEqual(stage.y + stage.height + 1);
  }
  assertNoNodeCollisions(boxes);
  expect(Date.now() - start).toBeLessThan(60000);
});

test('grouped and unified full graph modes preserve identical node and edge inventories', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  await expect(page.locator('#graph .node')).toHaveCount(graph.nodes.length);
  await expect(page.locator('#graph .edge')).toHaveCount(graph.edges.length);
  await expect(page.locator('#graph .group-box')).not.toHaveCount(0);
  await page.locator('#grouping').selectOption('unified');
  await expect(page.locator('#graph .node')).toHaveCount(graph.nodes.length);
  await expect(page.locator('#graph .edge')).toHaveCount(graph.edges.length);
  await expect(page.locator('#graph .group-box')).toHaveCount(0);
  const boxes = await page.locator('#graph .node').evaluateAll(nodes =>
    nodes.map(node => {
      const r = node.getBoundingClientRect();
      return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};
    })
  );
  assertNoNodeCollisions(boxes);
});

test('graph nodes can be activated with the keyboard', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  const subsystem = page.locator('#graph .node.subsystem').filter({hasText: 'filtering'});
  await subsystem.focus();
  await subsystem.press('Enter');
  await expect(page.locator('#details')).toContainText('Source files');
});

test('full graph minimap tracks the viewport and supports navigation', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#minimap')).toBeHidden();
  await page.locator('#view').selectOption('full');
  const minimap = page.locator('#minimap');
  await expect(minimap).toBeVisible();
  const scene = page.locator('#graph > g').last();
  const before = await scene.getAttribute('transform');
  const box = await minimap.boundingBox();
  await page.mouse.click(box.x + box.width * 0.72, box.y + box.height * 0.68);
  await expect.poll(() => scene.getAttribute('transform')).not.toBe(before);
  await expect(minimap).toHaveAttribute('aria-label', 'Graph minimap');
});

test('search finds a function hidden below the current hierarchy and opens it in full graph', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');
  const target = graph.nodes.find(node => node.type === 'GLOBAL_SYMBOL' && node.label && node.file);
  expect(target).toBeTruthy();
  await page.locator('#search').fill(target.label);
  await expect(page.locator('#details')).toContainText('Search results');
  const result = page.locator('[data-search-node]').filter({hasText: target.label}).first();
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.locator('#view')).toHaveValue('full');
  await expect(page.locator('#graph .node')).toHaveCount(graph.nodes.length);
  await expect(page.locator('#details')).toContainText(target.label);
  await expect(page.locator('#graph .node.selected')).toHaveAttribute('data-id', target.id);
});

test('global search preserves multiple nodes with the same display label', async ({page}) => {
  const byLabel = new Map();
  for (const node of graph.nodes) {
    if (!node.label) continue;
    if (!byLabel.has(node.label)) byLabel.set(node.label, []);
    byLabel.get(node.label).push(node);
  }
  const duplicate = [...byLabel].find(([, nodes]) => nodes.length > 1);
  expect(duplicate, 'graph snapshot should contain at least one duplicate display label').toBeTruthy();

  await page.goto('/tools/interactive-graph.html');
  await page.locator('#search').fill(duplicate[0]);
  const resultIds = await page.locator('[data-search-node]').evaluateAll(nodes => nodes.map(node => node.dataset.searchNode));
  for (const node of duplicate[1]) expect(resultIds).toContain(node.id);
});

test('global search supports file paths, no-result feedback, and clearing the query', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  const target = graph.nodes.find(node => node.file && node.file.includes('/'));
  expect(target).toBeTruthy();

  await page.locator('#search').fill(target.file);
  await expect(page.locator('#details')).toContainText('Search results');
  await expect(page.locator('#details')).toContainText(target.file);
  await expect(page.locator('[data-search-node]').first()).toBeVisible();

  await page.locator('#search').fill('no-such-graph-node-' + Date.now());
  await expect(page.locator('#details')).toContainText('No matching nodes in the graph snapshot.');

  await page.locator('#search').fill('');
  await expect(page.locator('#details')).toContainText('Select a node to inspect its dependencies.');
});

test('node selection distinguishes incoming, outgoing, and related dependency paths', async ({page}) => {
  const incoming = new Map();
  const outgoing = new Map();
  for (const edge of graph.edges) {
    if (!incoming.has(edge.to)) incoming.set(edge.to, []);
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    incoming.get(edge.to).push(edge.from);
    outgoing.get(edge.from).push(edge.to);
  }
  const edgePairs = new Set(graph.edges.map(edge => edge.from + '|' + edge.to));
  const candidate = graph.nodes.find(node => {
    const ins = incoming.get(node.id) || [];
    const outs = outgoing.get(node.id) || [];
    if (!ins.length || !outs.length) return false;
    const neighbors = [...new Set([...ins, ...outs])];
    return neighbors.some(a => neighbors.some(b => a !== b && edgePairs.has(a + '|' + b)));
  });
  expect(candidate, 'fixture should contain a node with incoming, outgoing and neighbor-to-neighbor edges').toBeTruthy();

  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  const node = page.locator('.node[data-id="' + candidate.id + '"]');
  await node.click();
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', candidate.id);

  await page.locator('[data-direction="incoming"]').click();
  const incomingEdges = await page.locator('.edge').evaluateAll(edges => edges.map(edge => ({from:edge.dataset.from,to:edge.dataset.to,active:edge.classList.contains('active')})));
  expect(incomingEdges.length).toBeGreaterThan(0);
  expect(incomingEdges.every(edge => edge.to === candidate.id && edge.active)).toBeTruthy();

  await page.locator('[data-direction="outgoing"]').click();
  const outgoingEdges = await page.locator('.edge').evaluateAll(edges => edges.map(edge => ({from:edge.dataset.from,to:edge.dataset.to,active:edge.classList.contains('active')})));
  expect(outgoingEdges.length).toBeGreaterThan(0);
  expect(outgoingEdges.every(edge => edge.from === candidate.id && edge.active)).toBeTruthy();

  await page.locator('[data-direction="related"]').click();
  await expect.poll(() => page.locator('.edge.related').count()).toBeGreaterThan(0);
  await expect.poll(() => page.locator('.node.related-node').count()).toBeGreaterThan(0);
  await expect(page.locator('[data-direction="related"]')).toHaveAttribute('aria-pressed', 'true');
});

test('connection-list navigation selects the linked node and refreshes its details', async ({page}) => {
  const outgoing = new Map();
  for (const edge of graph.edges) {
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    outgoing.get(edge.from).push(edge.to);
  }
  const source = graph.nodes.find(node => (outgoing.get(node.id) || []).length > 0);
  expect(source, 'fixture should contain a node with an outgoing connection').toBeTruthy();
  const targetId = outgoing.get(source.id)[0];
  const target = graph.nodes.find(node => node.id === targetId);
  expect(target).toBeTruthy();

  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  await page.locator('.node[data-id="' + source.id + '"]').click();
  await expect(page.locator('#details')).toContainText('Outgoing');
  const connection = page.locator('#details [data-node="' + targetId + '"]').first();
  await expect(connection).toBeVisible();
  await connection.click();

  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', targetId);
  await expect(page.locator('#details h2')).toContainText(target.label);
});


test('incoming connection-list navigation selects the linked node and refreshes its details', async ({page}) => {
  const incoming = new Map();
  for (const edge of graph.edges) {
    if (!incoming.has(edge.to)) incoming.set(edge.to, []);
    incoming.get(edge.to).push(edge.from);
  }
  const targetNode = graph.nodes.find(node => (incoming.get(node.id) || []).length > 0);
  expect(targetNode, 'fixture should contain a node with an incoming connection').toBeTruthy();
  const sourceId = incoming.get(targetNode.id)[0];
  const sourceNode = graph.nodes.find(node => node.id === sourceId);
  expect(sourceNode).toBeTruthy();

  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  await page.locator('.node[data-id="' + targetNode.id + '"]').click();
  await expect(page.locator('#details')).toContainText('Incoming');
  const connection = page.locator('#details [data-node="' + sourceId + '"]').first();
  await expect(connection).toBeVisible();
  await connection.click();

  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', sourceId);
  await expect(page.locator('#details h2')).toContainText(sourceNode.label);
});

test('source links use an immutable revision matching the graph snapshot', async ({page}) => {
  const target = graph.nodes.find(node =>
    node.type === 'GLOBAL_SYMBOL' && node.file && node.definitions && node.definitions.length
  );
  expect(target, 'fixture should contain a source-backed global symbol').toBeTruthy();
  const definition = target.definitions[0];

  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  await page.locator('.node[data-id="' + target.id + '"]').click();

  const link = page.locator('#details a.source-link').filter({hasText: definition.file + ':' + definition.line}).first();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href',
    'https://github.com/brusvv/vt_sheets_filters/blob/4071a8f31a2fdf9d5511aa86099a28dae316aed0/' +
    definition.file + '#L' + definition.line
  );
});

test('semantic zoom suppresses dense labels at fit-all and restores them when zoomed in', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  const scene = page.locator('#graph > g').last();
  await expect(scene).toHaveClass(/semantic-compact/);
  const stage = await page.locator('#stage').boundingBox();
  for (let i = 0; i < 12; i++) {
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.wheel(0, -500);
    if (!(await scene.evaluate(node => node.classList.contains('semantic-compact')))) break;
  }
  await expect(scene).not.toHaveClass(/semantic-compact/);
  await expect(page.locator('#graph .node text').first()).toBeVisible();
});


test('long labels and a dense synthetic subsystem remain collision-free and expose full tooltip text', async ({page}) => {
  const stressGraph = structuredClone(graph);
  const stressSubsystem = 'synthetic-layout-stress';
  const stressNodes = Array.from({length:32}, (_, index) => ({
    id: 'stress:node:' + index,
    type: 'GLOBAL_SYMBOL',
    label: index === 0
      ? 'syntheticExtremelyLongFunctionNameForTooltipAndLabelTruncationRegression_' + 'x'.repeat(36)
      : 'denseClusterFunction_' + String(index).padStart(2, '0'),
    subsystem: stressSubsystem,
    file: 'stress/layout-fixture.gs',
    definitions: [{file:'stress/layout-fixture.gs', line:index + 1}]
  }));
  const stressEdges = [];
  for (let index = 0; index < stressNodes.length; index++) {
    stressEdges.push({
      from: stressNodes[index].id,
      to: stressNodes[(index + 1) % stressNodes.length].id,
      type: 'CALL'
    });
    if (index + 2 < stressNodes.length) {
      stressEdges.push({
        from: stressNodes[index].id,
        to: stressNodes[index + 2].id,
        type: 'MEMBER_CALL'
      });
    }
  }
  stressGraph.nodes.push(...stressNodes);
  stressGraph.edges.push(...stressEdges);
  stressGraph.counts = {
    ...stressGraph.counts,
    nodes: stressGraph.nodes.length,
    edges: stressGraph.edges.length
  };

  await page.route('**/analysis/graph.json', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(stressGraph)
  }));
  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  await expect(page.locator('#graph .node')).toHaveCount(stressGraph.nodes.length);

  const boxes = await page.locator('#graph .node').evaluateAll(nodes =>
    nodes.map(node => {
      const r = node.getBoundingClientRect();
      return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};
    })
  );
  assertNoNodeCollisions(boxes);

  const longLabel = stressNodes[0].label;
  const stressNode = page.locator('.node[data-id="stress:node:0"]');
  await stressNode.hover();
  await expect(page.locator('#tooltip')).toContainText(longLabel);
  const renderedLabel = await stressNode.locator('text').textContent();
  expect(renderedLabel.length).toBeLessThan(longLabel.length);
});

test('full graph records edge crossings and label-obstruction baseline for both layouts', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await page.locator('#view').selectOption('full');
  await expect(page.locator('#graph .node')).toHaveCount(graph.nodes.length);
  await expect(page.locator('#graph .edge')).toHaveCount(graph.edges.length);

  async function measureLayout(layout) {
    if (layout === 'unified') await page.locator('#grouping').selectOption('unified');
    else await page.locator('#grouping').selectOption('grouped');

    return page.locator('#graph').evaluate(svg => {
      const cellSize = 180;
      const key = (x, y) => Math.floor(x / cellSize) + ':' + Math.floor(y / cellSize);
      const cellsFor = box => {
        const keys = [];
        for (let x = Math.floor(box.minX / cellSize); x <= Math.floor(box.maxX / cellSize); x++) {
          for (let y = Math.floor(box.minY / cellSize); y <= Math.floor(box.maxY / cellSize); y++) keys.push(x + ':' + y);
        }
        return keys;
      };
      const nodeBoxes = [...svg.querySelectorAll('.node')].map(node => {
        const match = node.getAttribute('transform').match(/translate\\(([-\\d.]+)\\s+([-\\d.]+)\\)/);
        const rect = node.querySelector('rect');
        const x = Number(match[1]), y = Number(match[2]);
        const halfW = Number(rect.getAttribute('width')) / 2;
        const halfH = Number(rect.getAttribute('height')) / 2;
        return {
          id: node.dataset.id,
          minX: x - halfW, maxX: x + halfW,
          minY: y - halfH, maxY: y + halfH
        };
      });
      const nodeGrid = new Map();
      for (const box of nodeBoxes) {
        for (const cell of cellsFor(box)) {
          if (!nodeGrid.has(cell)) nodeGrid.set(cell, []);
          nodeGrid.get(cell).push(box);
        }
      }
      const edges = [...svg.querySelectorAll('.edge')].map((path, id) => {
        const length = path.getTotalLength();
        const points = Array.from({length: 13}, (_, index) => {
          const p = path.getPointAtLength(length * index / 12);
          return {x:p.x, y:p.y};
        });
        const box = {
          minX: Math.min(...points.map(p => p.x)), maxX: Math.max(...points.map(p => p.x)),
          minY: Math.min(...points.map(p => p.y)), maxY: Math.max(...points.map(p => p.y))
        };
        const segments = points.slice(1).map((point, index) => ({a:points[index], b:point}));
        return {id, from:path.dataset.from, to:path.dataset.to, box, segments};
      });
      const orient = (a, b, c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
      const crosses = (a, b, c, d) => {
        const ab1=orient(a,b,c),ab2=orient(a,b,d),cd1=orient(c,d,a),cd2=orient(c,d,b);
        return ((ab1>0&&ab2<0)||(ab1<0&&ab2>0))&&((cd1>0&&cd2<0)||(cd1<0&&cd2>0));
      };
      const segmentHitsBox = (a,b,box) => {
        let t0=0,t1=1,dx=b.x-a.x,dy=b.y-a.y;
        const clip=(p,q)=>{if(p===0)return q>=0;const r=q/p;if(p<0){if(r>t1)return false;if(r>t0)t0=r}else{if(r<t0)return false;if(r<t1)t1=r}return true};
        return clip(-dx,a.x-box.minX)&&clip(dx,box.maxX-a.x)&&clip(-dy,a.y-box.minY)&&clip(dy,box.maxY-a.y)&&t0<=t1;
      };

      const segmentGrid = new Map();
      for (const edge of edges) {
        for (let index=0; index<edge.segments.length; index++) {
          const segment=edge.segments[index],box={
            minX:Math.min(segment.a.x,segment.b.x),maxX:Math.max(segment.a.x,segment.b.x),
            minY:Math.min(segment.a.y,segment.b.y),maxY:Math.max(segment.a.y,segment.b.y)
          };
          for (const cell of cellsFor(box)) {
            if(!segmentGrid.has(cell))segmentGrid.set(cell,[]);
            segmentGrid.get(cell).push({edgeId:edge.id,index,segment});
          }
        }
      }
      const crossingPairs = new Set();
      for (const bucket of segmentGrid.values()) {
        for (let i=0;i<bucket.length;i++) for(let j=i+1;j<bucket.length;j++) {
          const a=bucket[i],b=bucket[j];
          if(a.edgeId===b.edgeId)continue;
          const ea=edges[a.edgeId],eb=edges[b.edgeId];
          if(ea.from===eb.from||ea.from===eb.to||ea.to===eb.from||ea.to===eb.to)continue;
          const pair=Math.min(a.edgeId,b.edgeId)+':'+Math.max(a.edgeId,b.edgeId);
          if(crossingPairs.has(pair))continue;
          if(crosses(a.segment.a,a.segment.b,b.segment.a,b.segment.b))crossingPairs.add(pair);
        }
      }

      const obstructionPairs = new Set();
      for (const edge of edges) for (const segment of edge.segments) {
        const segmentBox={
          minX:Math.min(segment.a.x,segment.b.x),maxX:Math.max(segment.a.x,segment.b.x),
          minY:Math.min(segment.a.y,segment.b.y),maxY:Math.max(segment.a.y,segment.b.y)
        };
        const candidates=new Set();
        for(const cell of cellsFor(segmentBox))for(const node of nodeGrid.get(cell)||[])candidates.add(node);
        for(const node of candidates) {
          if(node.id===edge.from||node.id===edge.to)continue;
          if(segmentHitsBox(segment.a,segment.b,node))obstructionPairs.add(edge.id+':'+node.id);
        }
      }
      return {
        nodes:nodeBoxes.length,
        edges:edges.length,
        edgeCrossingPairs:crossingPairs.size,
        obstructedEdgeNodePairs:obstructionPairs.size,
        obstructedEdges:new Set([...obstructionPairs].map(pair=>pair.split(':')[0])).size
      };
    });
  }

  const grouped = await measureLayout('grouped');
  const unified = await measureLayout('unified');
  console.log('LAYOUT_METRICS ' + JSON.stringify({grouped, unified, method:'12-segment quadratic-path sampling; spatial hash 180 scene units; shared-endpoint edge pairs excluded'}));
  for (const metrics of [grouped, unified]) {
    expect(metrics.nodes).toBe(graph.nodes.length);
    expect(metrics.edges).toBe(graph.edges.length);
    expect(metrics.edgeCrossingPairs).toBeGreaterThanOrEqual(0);
    expect(metrics.obstructedEdgeNodePairs).toBeGreaterThanOrEqual(0);
  }
});

