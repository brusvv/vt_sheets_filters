'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const context = vm.createContext({
  console: {log() {}, warn() {}, error() {}}
});

vm.runInContext(
  fs.readFileSync(
    path.join(root, 'core/customFunctions.gs'),
    'utf8'
  ),
  context,
  {filename: 'core/customFunctions.gs'}
);

// These arrays are the cached row-1 labels and row-2 Energy thresholds
// from the current Voltaic x KovaaKs Benchmarks S5.5 workbook.
const LEVELS = {
  Novice: {
    headers: [
      'Plastic I', 'Plastic II', 'Iron I', 'Iron II', 'Iron III',
      'Bronze I', 'Bronze II', 'Bronze III', 'Silver I', 'Silver II',
      'Silver III', 'Gold I', 'Gold II', 'Gold III', 'Gold+'
    ],
    energy: [
      33.33333333333333, 66.66666666666666, 100,
      133.33333333333331, 166.66666666666666, 200,
      233.33333333333331, 266.66666666666663, 300,
      333.3333333333333, 366.66666666666663, 400,
      433.3333333333333, 466.66666666666663, 500
    ]
  },
  Intermediate: {
    headers: [
      'Gold I', 'Gold II', 'Gold III', 'Platinum I', 'Platinum II',
      'Platinum III', 'Diamond I', 'Diamond II', 'Diamond III',
      'Jade I', 'Jade II', 'Jade III', 'Master I', 'Master II',
      'Master III', 'Master+'
    ],
    energy: [
      400, 433.3333333333333, 466.66666666666663, 500,
      533.3333333333334, 566.6666666666666, 600,
      633.3333333333334, 666.6666666666666, 700,
      733.3333333333334, 766.6666666666666, 800,
      833.3333333333334, 866.6666666666666, 900
    ]
  },
  Advanced: {
    headers: [
      'Master I', 'Master II', 'Master III', 'Grandmaster I',
      'Grandmaster II', 'Grandmaster III', 'Nova I', 'Nova II',
      'Nova III', 'Astra I', 'Astra II', 'Astra III',
      'Celestial I', 'Celestial II', 'Celestial III', 'Celestial+'
    ],
    energy: [
      800, 833.3333333333334, 866.6666666666666, 900,
      933.3333333333334, 966.6666666666666, 1000,
      1033.3333333333333, 1066.6666666666667, 1100,
      1133.3333333333333, 1166.6666666666667, 1200,
      1233.3333333333333, 1266.6666666666667, 1300
    ]
  }
};

function getRank(energy, level) {
  const scoreThresholds = [
    Array(level.headers.length).fill(Number.MAX_SAFE_INTEGER)
  ];

  return context.getRank(
    energy,
    [0],
    level.energy,
    scoreThresholds,
    level.headers,
    false,
    'boundary-test'
  );
}

for (const [levelName, level] of Object.entries(LEVELS)) {
  test(`getRank: ${levelName} returns Unranked below its first Energy threshold`, () => {
    assert.equal(
      getRank(level.energy[0] - 0.000001, level),
      'Unranked'
    );
  });

  test(`getRank: ${levelName} selects each exact Energy threshold`, () => {
    level.energy.forEach((threshold, index) => {
      assert.equal(
        getRank(threshold, level),
        level.headers[index] + ' ',
        `${levelName} threshold ${index} at Energy ${threshold}`
      );
    });
  });

  test(`getRank: ${levelName} stays in the previous rank immediately below each threshold`, () => {
    level.energy.forEach((threshold, index) => {
      const expected = index === 0
        ? 'Unranked'
        : level.headers[index - 1] + ' ';

      assert.equal(
        getRank(threshold - 0.000001, level),
        expected,
        `${levelName} below threshold ${index}`
      );
    });
  });

  test(`getRank: ${levelName} keeps the final rank above the last threshold`, () => {
    assert.equal(
      getRank(level.energy[level.energy.length - 1] + 100, level),
      level.headers[level.headers.length - 1] + ' '
    );
  });
}


test('getRank: empty score input never marks a rank Complete', () => {
  const level = LEVELS.Intermediate;
  const thresholds = [Array(level.headers.length).fill(0)];

  assert.equal(
    context.getRank(630, [], level.energy, thresholds, level.headers, false, 'empty-scores'),
    'Diamond I '
  );
  assert.equal(
    context.getRank(630, [], level.energy, thresholds, level.headers, true, 'empty-scores-complete'),
    'Unranked'
  );
});

test('getRank: missing or misaligned score threshold rows fail closed for Complete', () => {
  const level = LEVELS.Intermediate;
  const scores = [100, 200];

  assert.equal(
    context.getRank(630, scores, level.energy, [[0, 0, 0]], level.headers, false, 'short-matrix'),
    'Diamond I '
  );
  assert.equal(
    context.getRank(630, scores, level.energy, [[0, 0, 0]], level.headers, true, 'short-matrix-complete'),
    'Unranked'
  );

  assert.equal(
    context.getRank(630, scores, level.energy, [[0], [0]], level.headers, false, 'short-rows'),
    'Diamond I '
  );
});

test('getRank: complete rank requires every supplied score to meet every subgroup threshold', () => {
  const headers = ['Rank I', 'Rank II', 'Rank III'];
  const energy = [100, 200, 300];
  const scoreThresholds = [
    [10, 20, 30],
    [5, 15, 25]
  ];

  assert.equal(
    context.getRank(250, [30, 25], energy, scoreThresholds, headers, false, 'complete-current'),
    'Rank II  Complete'
  );
  assert.equal(
    context.getRank(250, [30, 25], energy, scoreThresholds, headers, true, 'complete-highest'),
    'Rank III Complete'
  );
  assert.equal(
    context.getRank(250, [30, 24], energy, scoreThresholds, headers, true, 'not-complete'),
    'Rank II Complete'
  );
});

test('getRank: malformed Energy/header dimensions return Unranked', () => {
  assert.equal(
    context.getRank(100, [10], [100, 200], [[1, 2]], ['Rank I'], false, 'energy-mismatch'),
    'Unranked'
  );
  assert.equal(
    context.getRank('not-a-number', [10], [100], [[1]], ['Rank I'], false, 'invalid-energy'),
    'Unranked'
  );
});
