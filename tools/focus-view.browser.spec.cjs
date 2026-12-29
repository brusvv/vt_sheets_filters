'use strict';
const {test, expect} = require('@playwright/test');

const open = async page => { await page.goto('/tools/interactive-graph.html'); await page.locator('.node').first().waitFor(); };
const transform = page => page.locator('#graph > g').getAttribute('transform');
const pick = async (page, id) => { await page.fill('#search', id.split(':')[1]); await page.locator(`[data-search-node="${id}"]`).click(); };

test('edge types are visually distinct', async ({page}) => {
  await open(page);
  await page.selectOption('#view', 'full');
  const styles = await page.$$eval('path.edge', es => [...new Set(es.map(e => getComputedStyle(e).stroke + '|' + getComputedStyle(e).strokeDasharray))]);
  expect(styles.length).toBe(7);
  // Dense graph drops dashes for frame time; a small graph keeps them.
  await page.selectOption('#view', 'overview');
  const dashes = await page.$$eval('path.edge', es => es.filter(e => e.dataset.type !== 'CALL').map(e => getComputedStyle(e).strokeDasharray));
  expect(dashes.every(d => d !== 'none')).toBe(true);
});

test('zooming out of a full-graph fit zooms out', async ({page}) => {
  await open(page);
  await page.selectOption('#view', 'full');
  const scale = async () => Number(/scale\(([^)]+)/.exec(await transform(page))[1]);
  const before = await scale();
  await page.locator('#graph').hover({position: {x: 300, y: 300}});
  await page.mouse.wheel(0, 100);
  await expect.poll(scale).toBeLessThan(before);
});

test('panning the background keeps the selection', async ({page}) => {
  await open(page);
  await page.selectOption('#view', 'project');
  await page.locator('.node').first().dispatchEvent('click');
  const box = await page.locator('#graph').boundingBox();
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 90, {steps: 4});
  await page.mouse.up();
  await expect(page.locator('.node.selected')).toHaveCount(1);
});

test('search to focus to call site to API, then Back restores every level', async ({page}) => {
  await open(page);
  await pick(page, 'fn:applyFilters');
  await page.uncheck('#types input[value="CALL"]');
  await pick(page, 'fn:applyFilters');
  const full = await transform(page);
  await page.locator('[data-focus]').click();
  await expect(page.locator('#view')).toHaveValue('focus');
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', 'fn:applyFilters');
  await expect(page.locator('#status')).toContainText('hidden by filters');
  const focus = await transform(page);

  const link = page.locator('.flink[data-type="MEMBER_CALL"]').first();
  const api = await link.getAttribute('data-other');
  await link.locator('xpath=following-sibling::*[1]').dispatchEvent('click');
  await expect(page.locator('#details h2')).toHaveText('MEMBER_CALL call sites');
  await expect(page.locator('#details .source-link').first()).toHaveAttribute('href', /#L\d+$/);
  await page.locator('[data-open-target]').click();
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', api);

  await page.locator('#back').click();
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', 'fn:applyFilters');
  expect(await transform(page)).toBe(focus);
  await page.locator('#back').click();
  await expect(page.locator('#view')).toHaveValue('full');
  expect(await transform(page)).toBe(full);
  await expect(page.locator('#types input[value="CALL"]')).not.toBeChecked();
});

test('overview, search, grouped graph, focus, API and Back keep the exact context', async ({page}) => {
  await open(page);
  await page.selectOption('#view', 'full');
  await page.uncheck('#types input[value="CONFIG"]');
  await pick(page, 'fn:applyFilters');
  await page.locator('#graph').hover({position: {x: 300, y: 300}});
  await page.mouse.wheel(0, -100);
  const box = await page.locator('#graph').boundingBox();
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + 50, {steps: 4});
  await page.mouse.up();
  const snapshot = async () => ({
    view: await page.inputValue('#view'),
    grouping: await page.inputValue('#grouping'),
    search: await page.inputValue('#search'),
    selected: await page.locator('.node.selected').getAttribute('data-id'),
    config: await page.isChecked('#types input[value="CONFIG"]'),
    transform: await transform(page),
    groups: await page.locator('.group-box').count()
  });
  const before = await snapshot();
  expect(before.groups).toBeGreaterThan(0);
  await page.locator('[data-focus]').click();
  await page.uncheck('#types input[value="CALL"]');
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', 'fn:applyFilters');
  const api = await page.locator('.flink[data-type="MEMBER_CALL"]').first().getAttribute('data-other');
  await page.locator(`.node[data-id=${JSON.stringify(api)}]`).dispatchEvent('click');
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', api);
  await page.locator('#back').click();
  await page.locator('#back').click();
  expect(await snapshot()).toEqual(before);
});

test('densest nodes render every neighbour with distinct card text', async ({page}) => {
  await open(page);
  for (const id of ['member:Date.now', 'fn:transferVisibleSortPlan_', 'fn:applyFilters']) {
    await pick(page, id);
    await page.locator('[data-focus]').click();
    const texts = await page.locator('#graph .node').evaluateAll(ns => ns.map(n => [...n.querySelectorAll('text')].map(t => t.textContent).join('|')));
    expect(texts.length).toBeGreaterThan(30);
    expect(new Set(texts).size).toBe(texts.length);
  }
});

const scaleOf = async page => Number(/scale\(([^)]+)/.exec(await transform(page))[1]);
const offsetY = async page => Number(/translate\([^ ]+ ([^)]+)/.exec(await transform(page))[1]);
const focusOn = async (page, id) => { await pick(page, id); await page.locator('[data-focus]').click(); };
const hoverStage = page => page.locator('#graph').hover({position: {x: 300, y: 300}});

test('zoom has a constant lower bound and recovers from it', async ({page}) => {
  await open(page);
  await page.selectOption('#view', 'full');
  await hoverStage(page);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 400);
  await expect.poll(() => scaleOf(page)).toBe(0.05);
  await page.mouse.wheel(0, 400);
  expect(await scaleOf(page)).toBe(0.05);
  await page.mouse.wheel(0, -100);
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(0.05);
  await page.click('#fit');
  expect(await scaleOf(page)).toBeGreaterThanOrEqual(0.05);
  await focusOn(page, 'fn:applyFilters');
  for (let i = 0; i < 30; i++) await page.click('#zoomOut');
  expect(await scaleOf(page)).toBe(0.05);
  await page.click('#zoomIn');
  expect(await scaleOf(page)).toBeCloseTo(0.0625, 6);
  await page.locator('#back').click();
  await expect(page.locator('#view')).toHaveValue('full');
  expect(await scaleOf(page)).toBeGreaterThanOrEqual(0.05);
});

// Neighbour counts around 1, 10, 25 and 50.
for (const size of [1, 10, 25, 50]) {
  test(`focus with about ${size} neighbours: wheel reaches the last card`, async ({page}) => {
    await open(page);
    const id = await page.evaluate(async want => {
      const g = await (await fetch('/analysis/graph.json')).json();
      const near = new Map(g.nodes.map(n => [n.id, new Set()]));
      for (const e of g.edges) if (e.from !== e.to) { near.get(e.from).add(e.to); near.get(e.to).add(e.from); }
      return g.nodes.filter(n => /^(fn|member):[\w.]+$/.test(n.id))
        .sort((a, b) => Math.abs(near.get(a.id).size - want) - Math.abs(near.get(b.id).size - want) || a.id.localeCompare(b.id))[0].id;
    }, size);
    await focusOn(page, id);
    const scale = await scaleOf(page);
    await hoverStage(page);
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 600);
    await expect.poll(async () => page.evaluate(() => {
      const stage = document.querySelector('#graph').getBoundingClientRect();
      return Math.max(...[...document.querySelectorAll('#graph .node')].map(n => n.getBoundingClientRect().bottom)) <= stage.bottom + 1;
    })).toBe(true);
    expect(await scaleOf(page)).toBe(scale);
    await expect(page.locator('.node.selected')).toHaveAttribute('data-id', id);
  });
}

test('focus scrolls by wheel, keyboard and scrollbar without rebuilding, and Back restores it', async ({page}) => {
  await open(page);
  await focusOn(page, 'member:Date.now');
  await page.evaluate(() => { window.firstScene = document.querySelector('#graph > g'); });
  const top = await offsetY(page);
  await hoverStage(page);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => offsetY(page)).toBeLessThan(top);
  expect(await page.evaluate(() => window.firstScene === document.querySelector('#graph > g'))).toBe(true);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Home');
  expect(await offsetY(page)).toBeCloseTo(top, 3);
  const thumb = await page.locator('#focusScroll div').boundingBox();
  await page.mouse.move(thumb.x + 4, thumb.y + 8);
  await page.mouse.down();
  await page.mouse.move(thumb.x + 4, thumb.y + 208, {steps: 4});
  await page.mouse.up();
  expect(await offsetY(page)).toBeLessThan(top - 200);
  await page.setViewportSize({width: 1300, height: 800});
  const scrolled = await transform(page);
  expect(await offsetY(page)).toBeLessThan(top - 200);
  await page.locator('#graph .node:not(.selected)').last().dispatchEvent('click');
  await page.locator('#back').click();
  expect(await transform(page)).toBe(scrolled);
});

test('filter change keeps position, and Back returns to the open call-site panel', async ({page}) => {
  await open(page);
  await focusOn(page, 'fn:applyFilters');
  await hoverStage(page);
  await page.mouse.wheel(0, 300);
  const before = await offsetY(page);
  await page.uncheck('#types input[value="CONFIG"]');
  expect(await offsetY(page)).toBeCloseTo(before, 3);
  await page.locator('.flink[data-type="MEMBER_CALL"]').first().locator('xpath=following-sibling::*[1]').dispatchEvent('click');
  const panel = await page.locator('#details').innerText();
  const view = await transform(page);
  await page.locator('[data-open-target]').click();
  await page.locator('#back').click();
  expect(await page.locator('#details').innerText()).toBe(panel);
  expect(await transform(page)).toBe(view);
});

test('card text stays inside its card and full ids are available', async ({page}) => {
  await open(page);
  for (const id of ['member:Date.now', 'fn:transferVisibleSortPlan_', 'fn:applyFilters']) {
    await focusOn(page, id);
    const bad = await page.locator('#graph .node').evaluateAll(ns => ns.filter(n => {
      const width = n.querySelector('rect').getBBox().width;
      return [...n.querySelectorAll('text')].some(t => t.getBBox().x + t.getBBox().width > width) || n.querySelector('title').textContent !== n.dataset.id;
    }).map(n => n.dataset.id));
    expect(bad).toEqual([]);
  }
});
