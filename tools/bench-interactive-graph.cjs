'use strict';
// Before/after frame timings for the interactive graph.
// Usage: node tools/bench-interactive-graph.cjs [baseRef=e9f6eb5] [runs=5]
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('@playwright/test');

const root = path.resolve(__dirname, '..');
const baseRef = process.argv[2] || 'e9f6eb5';
const runs = Number(process.argv[3] || 5);
const baseHtml = execFileSync('git', ['show', baseRef + ':tools/interactive-graph.html'], {cwd: root});

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const file = path.join(root, url);
  const body = url === '/tools/__base.html' ? baseHtml : fs.existsSync(file) ? fs.readFileSync(file) : null;
  const type = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json'}[path.extname(url)];
  res.writeHead(body ? 200 : 404, {'content-type': type || 'text/plain'});
  res.end(body || '');
});

async function sample(page) {
  return page.evaluate(async () => {
    const paint = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const time = async f => { await paint(); const t = performance.now(); f(); await paint(); return performance.now() - t; };
    const view = v => { const s = document.querySelector('#view'); s.value = v; s.dispatchEvent(new Event('change')); };
    const out = {};
    out.fullRender = await time(() => view('full'));
    out.zoomFrame = await time(() => document.querySelector('#graph').dispatchEvent(new WheelEvent('wheel', {deltaY: -100, clientX: 500, clientY: 400, cancelable: true})));
    const q = document.querySelector('#search');
    out.search = await time(() => { q.value = 'apply'; q.dispatchEvent(new Event('input')); });
    q.value = ''; q.dispatchEvent(new Event('input'));
    out.select = await time(() => document.querySelector('.node[data-id="fn:applyFilters"]').dispatchEvent(new MouseEvent('click', {bubbles: true})));
    const focus = document.querySelector('[data-focus]');
    if (focus) out.focus = await time(() => focus.click());
    return out;
  });
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  console.log(JSON.stringify({baseRef, runs, node: process.version, browser: browser.version(), cpus: os.cpus().length, viewport: '1440x900', unit: 'ms'}));
  const results = {before: [], after: []};
  // Alternate the two builds so that machine drift affects both equally.
  for (let i = 0; i < runs; i++) {
    for (const [name, file] of [['before', '/tools/__base.html'], ['after', '/tools/interactive-graph.html']]) {
      const page = await browser.newPage({viewport: {width: 1440, height: 900}});
      await page.goto(origin + file);
      await page.locator('.node').first().waitFor();
      results[name].push(await sample(page));
      await page.close();
    }
  }
  for (const [name, list] of Object.entries(results)) {
    for (const key of Object.keys(list[0])) {
      const v = list.map(s => s[key]).sort((a, b) => a - b);
      console.log(name.padEnd(7), key.padEnd(11), 'median', Math.round(v[v.length >> 1]), 'min', Math.round(v[0]), 'max', Math.round(v.at(-1)));
    }
  }
  await browser.close();
  server.close();
})().catch(e => { console.error(e); process.exit(1); });
