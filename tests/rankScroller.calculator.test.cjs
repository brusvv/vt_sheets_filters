'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const context = vm.createContext({});

vm.runInContext(
  fs.readFileSync(
    path.join(root, 'rankscroller/rankScrollerCalculator.gs'),
    'utf8'
  ),
  context,
  {filename: 'rankscroller/rankScrollerCalculator.gs'}
);

const START_COLUMN = 14;
const TOTAL_COLUMNS = 16;
const THRESHOLDS = Array.from(
  {length: TOTAL_COLUMNS},
  (_, index) => 100 + index * 100
);

function calculate(energy, visibleColumns = 4, values = THRESHOLDS) {
  return context.calculateRankScrollerTargetColumn_(
    energy,
    values,
    START_COLUMN,
    TOTAL_COLUMNS,
    visibleColumns
  );
}

test('Rank Scroller calculator: below first threshold and first exact boundary', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(calculate(99))),
    {success: true, currentColumn: START_COLUMN}
  );

  assert.deepEqual(
    JSON.parse(JSON.stringify(calculate(100))),
    {success: true, currentColumn: START_COLUMN}
  );

  assert.deepEqual(
    JSON.parse(JSON.stringify(calculate(199.999))),
    {success: true, currentColumn: START_COLUMN}
  );
});

test('Rank Scroller calculator: exact intermediate thresholds select their own column', () => {
  for (let index = 0; index <= 11; index++) {
    const energy = THRESHOLDS[index];
    const result = calculate(energy);

    assert.equal(result.success, true, `Energy ${energy}`);
    assert.equal(
      result.currentColumn,
      START_COLUMN + index,
      `Energy ${energy}`
    );
  }
});

test('Rank Scroller calculator: values between thresholds stay in the lower interval', () => {
  for (let index = 0; index < 12; index++) {
    const energy = THRESHOLDS[index] + 50;
    const result = calculate(energy);

    assert.equal(result.success, true, `Energy ${energy}`);
    assert.equal(result.currentColumn, START_COLUMN + index);
  }
});

test('Rank Scroller calculator: right edge clamps the visible window', () => {
  // With four visible columns, the last valid window starts at threshold index 12.
  assert.equal(calculate(1299.999).currentColumn, START_COLUMN + 11);
  assert.equal(calculate(1300).currentColumn, START_COLUMN + 12);
  assert.equal(calculate(1600).currentColumn, START_COLUMN + 12);
  assert.equal(calculate(5000).currentColumn, START_COLUMN + 12);
});

test('Rank Scroller calculator: one visible column reaches the final threshold', () => {
  assert.equal(calculate(1599.999, 1).currentColumn, START_COLUMN + 14);
  assert.equal(calculate(1600, 1).currentColumn, START_COLUMN + 15);
  assert.equal(calculate(5000, 1).currentColumn, START_COLUMN + 15);
});

test('Rank Scroller calculator: when all columns are visible, the window stays at the start', () => {
  assert.equal(calculate(99, TOTAL_COLUMNS).currentColumn, START_COLUMN);
  assert.equal(calculate(100, TOTAL_COLUMNS).currentColumn, START_COLUMN);
  assert.equal(calculate(5000, TOTAL_COLUMNS).currentColumn, START_COLUMN);
});

test('Rank Scroller calculator: invalid threshold data fails when no interval can be resolved', () => {
  const invalid = Array(TOTAL_COLUMNS).fill('');

  assert.deepEqual(
    JSON.parse(JSON.stringify(calculate(500, 4, invalid))),
    {success: false}
  );
});
