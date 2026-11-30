'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sandbox = {
  CONFIG: {
    firstRow: 3,
    scenarioCol: 3,
    scoreCol: 5,
    dotsCol: 9
  },
  filterPerfStep_() {},
  consumeManualHiddenKey_() { return false; },
  console
};
vm.createContext(sandbox);
for (const file of ['filtering/filterData.gs', 'filtering/filterEngine.gs']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox, {filename:file});
}

function row(scenario, score, dots='A') {
  const values = Array(7).fill('');
  values[0] = scenario;
  values[2] = score;
  values[6] = dots;
  return values;
}

function run(mode, rows, selectedDots = new Set()) {
  return sandbox.buildFilterVisibility_(
    rows,
    selectedDots,
    sandbox.getTopN(mode),
    false,
    null,
    new Map(),
    null,
    null,
    sandbox.getBottomN(mode)
  );
}

test('BOTTOM-2 keeps two lowest scores in each scenario', () => {
  const result = run('BOTTOM-2', [
    row('A', 40), row('A', 10), row('A', 30), row('A', 20),
    row('B', 25), row('B', 5), row('B', 15)
  ]);
  assert.deepEqual(Array.from(result.filterRowsToHide).sort((a,b)=>a-b), [3,5,7,8]);
  assert.deepEqual(Array.from(result.filterVisibility), [true,false,true,false,true,true,false]);
});

test('BOTTOM-2 preserves source order for tied scores', () => {
  const result = run('BOTTOM-2', [
    row('A', 10), row('A', 10), row('A', 20), row('A', 30)
  ]);
  assert.deepEqual(Array.from(result.filterVisibility), [true,true,false,false]);
});

test('Dots selection is applied before BOTTOM-2 ranking', () => {
  const result = run('BOTTOM-2', [
    row('A', 1, 'X'), row('A', 10, 'Y'), row('A', 20, 'X'), row('A', 30, 'X')
  ], new Set(['X']));
  assert.deepEqual(Array.from(result.filterVisibility), [true,false,true,true]);
});

test('TOP modes remain unchanged and BOTTOM parser is isolated', () => {
  assert.equal(sandbox.getTopN('BEST SCORES'), 1);
  assert.equal(sandbox.getTopN('TOP-2'), 2);
  assert.equal(sandbox.getTopN('3'), 3);
  assert.equal(sandbox.getTopN('BOTTOM-2'), null);
  assert.equal(sandbox.getBottomN('BOTTOM-2'), 2);
  assert.equal(sandbox.getBottomN('TOP-2'), null);
});
