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

const LEVEL_THRESHOLDS = {
  Novice: [
    33.33333333333333, 66.66666666666666, 100,
    133.33333333333331, 166.66666666666666, 200,
    233.33333333333331, 266.66666666666663, 300,
    333.3333333333333, 366.66666666666663, 400,
    433.3333333333333, 466.66666666666663, 500
  ],
  Intermediate: [
    400, 433.3333333333333, 466.66666666666663, 500,
    533.3333333333334, 566.6666666666666, 600,
    633.3333333333334, 666.6666666666666, 700,
    733.3333333333334, 766.6666666666666, 800,
    833.3333333333334, 866.6666666666666, 900
  ],
  Advanced: [
    800, 833.3333333333334, 866.6666666666666, 900,
    933.3333333333334, 966.6666666666666, 1000,
    1033.3333333333333, 1066.6666666666667, 1100,
    1133.3333333333333, 1166.6666666666667, 1200,
    1233.3333333333333, 1266.6666666666667, 1300
  ]
};

function calculate(energy, visibleColumns = 4, values = THRESHOLDS) {
  return context.calculateRankScrollerTargetColumn_(
    energy,
    values,
    START_COLUMN,
    values.length,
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

test('Rank Scroller calculator: real workbook thresholds work on all three levels', () => {
  for (const [level, values] of Object.entries(LEVEL_THRESHOLDS)) {
    const clampIndex = values.length - 4;

    assert.equal(
      calculate(values[0] - 0.001, 4, values).currentColumn,
      START_COLUMN,
      `${level}: below first threshold`
    );

    for (let index = 0; index < clampIndex; index++) {
      const exact = calculate(values[index], 4, values);
      assert.equal(exact.success, true, `${level}: exact threshold ${index}`);
      assert.equal(
        exact.currentColumn,
        START_COLUMN + index,
        `${level}: exact threshold ${index}`
      );

      const midpoint = (values[index] + values[index + 1]) / 2;
      const between = calculate(midpoint, 4, values);
      assert.equal(between.success, true, `${level}: midpoint ${index}`);
      assert.equal(
        between.currentColumn,
        START_COLUMN + index,
        `${level}: midpoint ${index}`
      );
    }

    assert.equal(
      calculate(values[clampIndex], 4, values).currentColumn,
      START_COLUMN + clampIndex,
      `${level}: first value at the right-edge window`
    );

    assert.equal(
      calculate(values[values.length - 1] + 100, 4, values).currentColumn,
      START_COLUMN + clampIndex,
      `${level}: beyond last threshold`
    );

    assert.equal(
      calculate(values[values.length - 1], 1, values).currentColumn,
      START_COLUMN + values.length - 1,
      `${level}: one-column window at final threshold`
    );
  }
});

test('Rank Scroller calculator: invalid threshold data fails when no interval can be resolved', () => {
  const invalid = Array(TOTAL_COLUMNS).fill('');

  assert.deepEqual(
    JSON.parse(JSON.stringify(calculate(500, 4, invalid))),
    {success: false}
  );
});
