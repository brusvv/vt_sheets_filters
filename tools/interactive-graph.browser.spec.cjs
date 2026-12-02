'use strict';

const {test, expect} = require('@playwright/test');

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
  expect(boxes).toHaveLength(9);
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
  await expect(page.locator('#status')).toContainText('9 nodes · 0 visible edges');
});

test('overview drills down through subsystem and file, then returns', async ({page}) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');

  // The overview is a compact map of all nine subsystems.
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(9);

  // Enter a subsystem, then open one of its source files.
  await page.locator('#graph .node.subsystem').filter({hasText: 'filtering'}).click();
  await expect(page.locator('#back')).toBeVisible();
  await expect(page.locator('#view')).toHaveValue('subsystem');
  await expect(page.locator('#details')).toContainText('Source files');
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(10);

  await page.locator('#graph .node.subsystem').filter({hasText: 'filters.gs'}).click();
  await expect(page.locator('#details')).toContainText('Source file');
  await expect(page.locator('#back')).toHaveText('← Back to files');
  const fileNodeCount = await page.locator('#graph .node').count();
  expect(fileNodeCount).toBeGreaterThan(1);
  expect(fileNodeCount).toBeLessThan(250);

  // The first Back returns to the file list, the second to the overview.
  await page.locator('#back').click();
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(10);
  await page.locator('#back').click();
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(9);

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

test('full graph renders the complete generated dependency set within a practical smoke-test budget', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  await expect(page.locator('#status')).toContainText('nodes');
  const start = Date.now();
  await page.locator('#view').selectOption('full');
  await expect(page.locator('#status')).toContainText('1,367 nodes');
  await expect(page.locator('#status')).toContainText('2,916 visible edges');
  await expect(page.locator('#graph .node')).toHaveCount(1367);
  await expect(page.locator('#graph .edge')).toHaveCount(2916);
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
  expect(Date.now() - start).toBeLessThan(10000);
});

test('graph nodes can be activated with the keyboard', async ({page}) => {
  await page.goto('/tools/interactive-graph.html');
  const subsystem = page.locator('#graph .node.subsystem').filter({hasText: 'filtering'});
  await subsystem.focus();
  await subsystem.press('Enter');
  await expect(page.locator('#details')).toContainText('Source files');
});
