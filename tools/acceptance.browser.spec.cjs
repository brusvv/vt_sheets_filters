'use strict';
// Acceptance checks that compare the page with analysis/graph.json.
const {test, expect} = require('@playwright/test');
const graph = require('../analysis/graph.json');

const open = async page => { await page.goto('/tools/interactive-graph.html'); await page.locator('.node').first().waitFor(); };
const find = async (page, id) => { await page.fill('#search', id); await page.locator(`[data-search-node=${JSON.stringify(id)}]`).click(); };
const key = e => JSON.stringify([e.type, e.from, e.to]);

for (const grouping of ['grouped', 'unified']) {
  test(`full graph (${grouping}) draws exactly the nodes and edges of graph.json, per type`, async ({page}) => {
    await open(page);
    await page.selectOption('#grouping', grouping);
    await page.selectOption('#view', 'full');
    const drawn = () => page.$$eval('path.edge', es => es.map(e => JSON.stringify([e.dataset.type, e.dataset.from, e.dataset.to])).sort());
    expect(await page.$$eval('#graph .node', ns => ns.map(n => n.dataset.id).sort())).toEqual(graph.nodes.map(n => n.id).sort());
    expect(await drawn()).toEqual(graph.edges.map(key).sort());
    await page.uncheck('#types input[value="MEMBER_CALL"]');
    expect(await drawn()).toEqual(graph.edges.filter(e => e.type !== 'MEMBER_CALL').map(key).sort());
  });
}

test('a connection to a node hidden by the view reveals and selects that exact node', async ({page}) => {
  await open(page);
  await page.selectOption('#view', 'project');
  await page.locator('.node[data-id="fn:applyFilters"]').dispatchEvent('click');
  const button = page.locator('#details [data-node^="member:"]').first();
  const id = await button.getAttribute('data-node');
  await button.click();
  await expect(page.locator('#view')).toHaveValue('full');
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', id);
  await page.locator('#back').click();
  await expect(page.locator('#view')).toHaveValue('project');
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', 'fn:applyFilters');
});

test('all connections of the busiest node are reachable', async ({page}) => {
  await open(page);
  await find(page, 'member:Date.now');
  const total = graph.edges.filter(e => e.to === 'member:Date.now').length;
  await expect(page.locator('#details [data-node]')).toHaveCount(80);
  await page.locator('[data-show-all="from"]').click();
  await expect(page.locator('#details [data-node]')).toHaveCount(total);
});

test('subsystem, file, function, call site, API and Back keep each level', async ({page}) => {
  await open(page);
  const scene = () => page.$$eval('#graph .node', ns => ns.map(n => n.dataset.id).sort().join('\n'));
  const levels = [await scene()];
  await page.locator('.node[data-id="subsystem:filtering"]').dispatchEvent('click');
  levels.push(await scene());
  await page.locator('.node[data-id="file:filtering:filtering/filters.gs"]').dispatchEvent('click');
  levels.push(await scene());
  await page.locator('.node[data-id="fn:applyFilters"]').dispatchEvent('click');
  await page.locator('[data-focus]').click();
  const link = page.locator('.flink[data-type="MEMBER_CALL"]').first();
  const api = await link.getAttribute('data-other');
  await link.locator('xpath=following-sibling::*[1]').dispatchEvent('click');
  const sites = graph.edges.filter(e => e.from === 'fn:applyFilters' && e.to === api && e.type === 'MEMBER_CALL');
  const hrefs = await page.locator('#details .source-link').evaluateAll(a => a.map(x => x.getAttribute('href')));
  expect(hrefs.map(h => h.split('/blob/')[1].replace(/^[0-9a-f]{40}\//, '')).sort()).toEqual(sites.map(e => e.file + '#L' + e.line).sort());
  await page.locator('[data-open-target]').click();
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', api);
  await page.locator('#back').click();
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', 'fn:applyFilters');
  await page.locator('#back').click();
  expect(await scene()).toBe(levels[2]);
  await expect(page.locator('.node.selected')).toHaveAttribute('data-id', 'fn:applyFilters');
  // Selecting the function was its own step: Back clears it before leaving the file.
  await page.locator('#back').click();
  expect(await scene()).toBe(levels[2]);
  await expect(page.locator('.node.selected')).toHaveCount(0);
  await page.locator('#back').click();
  expect(await scene()).toBe(levels[1]);
  await page.locator('#back').click();
  expect(await scene()).toBe(levels[0]);
  await expect(page.locator('#back')).toBeHidden();
});

for (const size of [{width: 390, height: 844}, {width: 1920, height: 1080}]) {
  test(`dense Focus stays usable at ${size.width}x${size.height}`, async ({page}) => {
    await page.setViewportSize(size);
    await open(page);
    for (const id of ['member:Date.now', 'fn:transferVisibleSortPlan_']) {
      await find(page, id);
      await page.locator('[data-focus]').click();
      const report = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('#graph .node')];
        const boxes = cards.map(c => c.querySelector('rect').getBoundingClientRect());
        let overlaps = 0;
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => { if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlaps++; }));
        const clipped = cards.flatMap(c => [...c.querySelectorAll('text')].filter(t => t.getBBox().x + t.getBBox().width > c.querySelector('rect').getBBox().width).map(t => t.textContent + ' ' + Math.round(t.getBBox().width)));
        return {overlaps, clipped, stageHeight: document.querySelector('#stage').clientHeight};
      });
      expect(report.overlaps).toBe(0);
      expect(report.clipped).toEqual([]);
      expect(report.stageHeight).toBeGreaterThan(200);
    }
  });
}

test('every Focus link of a dense node can be clicked on its own stub', async ({page}) => {
  await page.setViewportSize({width: 1920, height: 4000});
  await open(page);
  for (const id of ['member:Date.now', 'fn:transferVisibleSortPlan_', 'fn:applyFilters']) {
    await find(page, id);
    await page.locator('[data-focus]').click();
    const missed = await page.$$eval('path.hit', hits => hits.filter(h => {
      const points = h.getAttribute('d').slice(2).split(' L ').map(p => p.split(' ').map(Number));
      const flink = h.previousElementSibling;
      const [a, b] = flink.dataset.dir === 'out' ? points.slice(-2) : points.slice(0, 2);
      const at = new DOMPoint((a[0] + b[0]) / 2, (a[1] + b[1]) / 2).matrixTransform(h.getScreenCTM());
      return document.elementFromPoint(at.x, at.y) !== h;
    }).length);
    expect(missed).toBe(0);
  }
});

test('local function calls show up in Focus, both directions, with source links', async ({page}) => {
  await open(page);
  const cases = [['scope:core/triggers.gs:columnToNumber_', 2], ['scope:rankscroller/rankScrollerEngine.gs:recordEvent@329', null], ['scope:filtering/filters.gs:getMetadataBlock', 2]];
  for (const [id, count] of cases) {
    const incoming = graph.edges.filter(e => e.to === id && e.type === 'CALL');
    if (count) expect(incoming.length).toBe(count);
    await find(page, id);
    await page.locator('[data-focus]').click();
    await page.locator('#details [data-direction="incoming"]').click();
    await expect(page.locator('.flink[data-type="CALL"][data-dir="in"]')).not.toHaveCount(0);
    await expect(page.locator('.flink[data-dir="out"]')).toHaveCount(0);
    const caller = incoming[0].from;
    const link = page.locator(`.flink[data-other=${JSON.stringify(caller)}][data-type="CALL"]`);
    await link.locator('xpath=following-sibling::*[1]').dispatchEvent('click');
    const lines = await page.locator('#details .source-link').evaluateAll(a => a.map(x => Number(x.getAttribute('href').split('#L')[1])).sort((x, y) => x - y));
    expect(lines).toEqual(incoming.filter(e => e.from === caller).map(e => e.line).sort((a, b) => a - b));
    await page.locator('[data-open-target]').click();
    await expect(page.locator('.node.selected')).toHaveAttribute('data-id', caller);
    await page.locator('#details [data-direction="outgoing"]').click();
    await expect(page.locator(`.flink[data-other=${JSON.stringify(id)}][data-dir="out"]`)).toHaveCount(1);
    await page.locator('#details [data-direction="both"]').click();
  }
});
