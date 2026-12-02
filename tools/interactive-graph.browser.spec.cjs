'use strict';

const {test, expect} = require('@playwright/test');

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
  await expect(page.locator('#details')).toContainText('Source files');
  await expect(page.locator('#graph .node.subsystem')).toHaveCount(10);

  await page.locator('#graph .node.subsystem').filter({hasText: 'filters.gs'}).click();
  await expect(page.locator('#details')).toContainText('Source file');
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
