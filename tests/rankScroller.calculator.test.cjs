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

function calculate(
  energy,
  values,
  visibleColumns = 4,
  columnsBehind = 2
) {
  return context.calculateRankScrollerTargetColumn_(
    energy,
    values,
    START_COLUMN,
    values.length,
    visibleColumns,
    columnsBehind
  );
}

function expectedStartIndex(energy, thresholds, visibleColumns, columnsBehind) {
  let nextRankIndex = thresholds.findIndex(value => energy < value);
  if (nextRankIndex === -1) nextRankIndex = thresholds.length - 1;
  return Math.max(
    0,
    Math.min(
      nextRankIndex - columnsBehind,
      thresholds.length - visibleColumns
    )
  );
}

test('Rank Scroller uses the next rank threshold, not the achieved-rank floor', () => {
  const thresholds = LEVEL_THRESHOLDS.Intermediate;

  // Energy 630: next rank is 633.333 (Diamond II).
  // Two columns behind and one ahead => S:V (indices 5..8).
  assert.deepEqual(
    JSON.parse(JSON.stringify(calculate(630, thresholds, 4, 2))),
    {success: true, currentColumn: START_COLUMN + 5}
  );

  // The window must remain stable throughout the same rank interval.
  assert.equal(calculate(601, thresholds, 4, 2).currentColumn, START_COLUMN + 5);
  assert.equal(calculate(632.999, thresholds, 4, 2).currentColumn, START_COLUMN + 5);
});

test('exact threshold advances the next-rank anchor to the following threshold', () => {
  const thresholds = LEVEL_THRESHOLDS.Intermediate;

  assert.equal(
    calculate(600, thresholds, 4, 2).currentColumn,
    START_COLUMN + 5
  );
  assert.equal(
    calculate(thresholds[7], thresholds, 4, 2).currentColumn,
    START_COLUMN + 6
  );
});

test('Columns Behind controls the exact number of columns before the next rank', () => {
  const thresholds = LEVEL_THRESHOLDS.Intermediate;
  const energy = 630;

  assert.equal(calculate(energy, thresholds, 4, 0).currentColumn, START_COLUMN + 7);
  assert.equal(calculate(energy, thresholds, 4, 1).currentColumn, START_COLUMN + 6);
  assert.equal(calculate(energy, thresholds, 4, 2).currentColumn, START_COLUMN + 5);
  assert.equal(calculate(energy, thresholds, 4, 3).currentColumn, START_COLUMN + 4);
});

test('window clamps at the first and last available columns', () => {
  const thresholds = LEVEL_THRESHOLDS.Intermediate;

  assert.equal(calculate(0, thresholds, 4, 2).currentColumn, START_COLUMN);
  assert.equal(
    calculate(10000, thresholds, 4, 2).currentColumn,
    START_COLUMN + thresholds.length - 4
  );
});

test('all three workbook threshold sets follow the same next-rank window semantics', () => {
  for (const [level, thresholds] of Object.entries(LEVEL_THRESHOLDS)) {
    const visibleColumns = 4;

    for (const energy of [
      thresholds[0] - 0.001,
      ...thresholds,
      ...thresholds.slice(0, -1).map((value, index) =>
        (value + thresholds[index + 1]) / 2
      ),
      thresholds[thresholds.length - 1] + 100
    ]) {
      const result = calculate(energy, thresholds, visibleColumns, 2);

      assert.equal(result.success, true, `${level}: Energy ${energy}`);
      assert.equal(
        result.currentColumn,
        START_COLUMN + expectedStartIndex(
          energy,
          thresholds,
          visibleColumns,
          2
        ),
        `${level}: Energy ${energy}`
      );
    }
  }
});

test('invalid, unordered, or duplicate thresholds fail closed', () => {
  assert.equal(
    calculate(500, Array(16).fill(''), 4, 2).success,
    false
  );
  assert.equal(
    calculate(500, [100, 200, 150, ...Array(13).fill(300)], 4, 2).success,
    false
  );
  assert.equal(
    calculate(500, [100, 200, 200, ...Array(13).fill(300)], 4, 2).success,
    false
  );
});

test('invalid window settings fail closed', () => {
  const thresholds = LEVEL_THRESHOLDS.Intermediate;

  assert.equal(calculate(630, thresholds, 0, 2).success, false);
  assert.equal(calculate(630, thresholds, 17, 2).success, false);
  assert.equal(calculate(630, thresholds, 4, -1).success, false);
  assert.equal(calculate(NaN, thresholds, 4, 2).success, false);
});
