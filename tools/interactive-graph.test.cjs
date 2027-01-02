'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const graph = JSON.parse(fs.readFileSync(path.join(root, 'analysis/graph.json'), 'utf8'));
const html = fs.readFileSync(path.join(__dirname, 'interactive-graph.html'), 'utf8');

test('interactive graph fixture matches generated graph schema', () => {
  assert.equal(graph.schemaVersion, 1);
  assert.equal(graph.counts.nodes, graph.nodes.length);
  assert.equal(graph.counts.edges, graph.edges.length);
  const ids = new Set(graph.nodes.map(node => node.id));
  assert.equal(ids.size, graph.nodes.length);
  for (const edge of graph.edges) {
    assert.ok(ids.has(edge.from), 'missing source node: ' + edge.from);
    assert.ok(ids.has(edge.to), 'missing target node: ' + edge.to);
  }
});

test('interactive graph exposes overview, project-only, and full graph modes', () => {
  assert.match(html, /value="overview"/);
  assert.match(html, /value="project"/);
  assert.match(html, /value="full"/);
  assert.match(html, /function makeOverview\(/);
  assert.match(html, /function visibleGraph\(/);
  assert.match(html, /MEMBER_EXPRESSION_TARGET/);
});

test('subsystem overview aggregates only visible subsystem-to-subsystem edges', () => {
  assert.ok(html.includes('const groupSet=new Set(groups)'));
  assert.ok(html.includes('!groupSet.has(x)||!groupSet.has(y)'));
  assert.ok(html.includes('if(!state.types.has(e.type))continue;'));
  assert.match(html, /value="subsystem"/);
});

test('subsystem overview supports hierarchical subsystem and file drilldown', () => {
  assert.ok(html.includes('function makeSubsystemFiles('));
  assert.ok(html.includes('function showHierarchyDetails('));
  assert.ok(html.includes('state.drillSubsystem'));
  assert.ok(html.includes('state.drillFile'));
  assert.match(html, /id="back"/);
  assert.ok(html.includes("n.type==='FILE_GROUP'"));
});

test('interactive graph supports all edge type filters and node search', () => {
  for (const type of Object.keys(graph.counts.byType)) {
    assert.ok(html.includes(type), 'missing edge type control: ' + type);
  }
  assert.match(html, /id="search"/);
  assert.match(html, /state\.query/);
  assert.match(html, /state\.types\.has\(e\.type\)/);
});

test('file drilldown includes direct cross-subsystem dependencies and secondary definitions', () => {
  assert.ok(html.includes('if(state.view===\'subsystem\'&&state.drillSubsystem&&state.drillFile)'));
  assert.ok(html.includes('(n.definitions||[]).some(d=>d.file===state.drillFile)'));
  assert.ok(html.includes('const coreIds=new Set(core.map(n=>n.id))'));
  assert.ok(html.includes('if(coreIds.has(e.from)||coreIds.has(e.to))'));
  assert.ok(html.includes('(n.definitions||[]).map(d=>d.file)'));
});

test('file drilldown uses layered node placement and source links', () => {
  assert.ok(html.includes('if(state.drillFile){'));
  assert.ok(html.includes("new Set(['GLOBAL_SYMBOL'])"));
  assert.ok(html.includes('function sourceUrl(file,line)'));
  assert.ok(html.includes('function sourceLink(file,line,label)'));
  assert.ok(html.includes("const GRAPH_SOURCE_REVISION='4071a8f31a2fdf9d5511aa86099a28dae316aed0';"));
  assert.ok(html.includes("GRAPH_SOURCE_REVISION+'/"));
  assert.ok(html.includes('target="_blank" rel="noopener noreferrer"'));
});

test('selected node supports incoming and outgoing edge direction filters', () => {
  assert.ok(html.includes("direction:'both'"));
  assert.ok(html.includes("state.direction==='outgoing'"));
  assert.ok(html.includes("state.direction==='incoming'"));
  assert.match(html, /data-direction="both"/);
  assert.match(html, /data-direction="outgoing"/);
  assert.match(html, /data-direction="incoming"/);
});

test('full graph preserves every source node even when edge filters leave it isolated', () => {
  assert.ok(html.includes("if(state.view==='full')return{nodes:allNodes,edges}"));
  assert.ok(html.includes('// Full graph is a data-completeness mode'));
});

test('full graph offers grouped and unified layouts without changing graph membership', () => {
  assert.match(html, /id="grouping"/);
  assert.match(html, /value="grouped"/);
  assert.match(html, /value="unified"/);
  assert.ok(html.includes("if(state.view==='full'&&state.grouping==='unified')"));
  assert.ok(html.includes("(state.view==='full'?state.grouping:'')"));
  assert.ok(html.includes("if(state.view==='full'&&state.grouping==='grouped')"));
});

test('subsystem layout reserves measured non-overlapping cells and packs group bounds', () => {
  assert.ok(html.includes('const CELL_W=272,CELL_H=72'));
  assert.ok(html.includes('PAD_X=34,PAD_TOP=54,PAD_BOTTOM=28,GAP_X=76,GAP_Y=76'));
  assert.ok(html.includes('state.groupBoxes.push({name:block.name,x,y,w:block.w,h:block.h})'));
  assert.ok(html.includes('x+=block.w+GAP_X;rowH=Math.max(rowH,block.h)'));
  assert.ok(html.includes('y+=rowH+GAP_Y'));
});

test('full graph exposes fit-all and edge type counts', () => {
  assert.match(html, /id="fit"/);
  assert.ok(html.includes("$('#fit').addEventListener('click'"));
  assert.ok(html.includes("state.graph.counts.byType[t]"));
});

test('interactive graph contains no external runtime dependencies', () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+href=/i);
  assert.match(html, /fetch\('\.\.\/analysis\/graph\.json'\)/);
});

test('SVG graph nodes expose keyboard activation semantics', () => {
  assert.ok(html.includes("role:'button',tabindex:'0'"));
  assert.ok(html.includes("ev.key==='Enter'||ev.key===' '"));
  assert.ok(html.includes("new MouseEvent('click',{bubbles:true})"));
});

test('layout fitting and back navigation labels are implemented', () => {
  assert.ok(html.includes('function fitToView(nodes)'));
  assert.ok(html.includes('fitToView(nodes)'));
  assert.ok(html.includes('function restoreHistory()'));
  assert.ok(html.includes('function pushHistory()'));
  assert.ok(html.includes("$('#back').addEventListener('click',restoreHistory)"));
});

test('pan and cursor-centered zoom update the SVG transform without rebuilding the graph', () => {
  assert.ok(html.includes('function applyTransform()'));
  assert.ok(html.includes('state.scene.setAttribute'));
  assert.ok(html.includes('state.tx=px-wx*next'));
  assert.ok(html.includes('state.ty=py-wy*next'));
  assert.ok(html.includes('state.tx=state.drag.tx+e.clientX-state.drag.x'));
  assert.ok(html.includes("svg.addEventListener('pointermove',e=>{if(state.drag){state.tx=state.drag.tx+e.clientX-state.drag.x;state.ty=state.drag.ty+e.clientY-state.drag.y;applyTransform()}});"));
});

test('interactive graph renders an accessible SVG and dependency details panel', () => {
  assert.match(html, /role="img"/);
  assert.match(html, /aria-label="Interactive dependency graph"/);
  assert.match(html, /id="details"/);
  assert.match(html, /Incoming/);
  assert.match(html, /Outgoing/);
});

test('inline visualization JavaScript parses under the supported Node runtime', () => {
  const start = html.indexOf('<script>');
  const end = html.lastIndexOf('</script>');
  assert.ok(start >= 0 && end > start, 'inline script boundaries must exist');
  const source = html.slice(start + '<script>'.length, end);
  assert.doesNotThrow(() => new vm.Script(source));
});

// The slow corridor matrices once exhausted the 15-minute limit of `validate`,
// which cancelled the job before the Libavoid and browser checks could start.
test('required CI checks do not share a job timeout with the corridor matrices', () => {
  const workflow = require('node:fs').readFileSync(require('node:path').join(__dirname, '../.github/workflows/interactive-graph-check.yml'), 'utf8');
  const job = name => {
    const start = workflow.indexOf('\n  ' + name + ':\n');
    assert.notEqual(start, -1, 'missing job ' + name);
    const lines = workflow.slice(start + 1).split('\n').slice(1);
    const end = lines.findIndex(line => /^  \S/.test(line));
    return lines.slice(0, end === -1 ? lines.length : end).join('\n');
  };
  const validate = job('validate');
  assert.ok(!validate.includes('corridor-matrix-smoke'));
  assert.ok(!validate.includes('continue-on-error'));
  for (const command of ['two-level-portal-libavoid-smoke.cjs', 'two-level-libavoid-routing.cjs --sample=64',
    'playwright test --config=tools/playwright.config.cjs']) assert.ok(validate.includes(command), command);
  const diagnostic = job('corridor-matrix-diagnostic');
  assert.equal(diagnostic.split('two-level-outer-proxy-corridor-matrix-smoke.cjs').length - 1, 2);
  assert.equal(diagnostic.split('actions/upload-artifact@v4').length - 1, 2);
});
