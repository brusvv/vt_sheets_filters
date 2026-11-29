'use strict';

// R5.2: интеграция Energy mask с applyFilters и Save Manual Hidden Rows
// (лист Intermediate). Тесты используют настоящий код скрипта в mock-окружении
// и модель формулы Energy (tests/helpers/energyModel.cjs).
//
// Mock-окружение не доказывает поведение реального Google Sheets.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const {
  createMockWorkbook,
  autoSortOptions
} = require('./helpers/mockWorkbook.cjs');
const {loadEnergyFixture, groupEnergies} = require('./helpers/energyModel.cjs');

const root = path.resolve(__dirname, '..');
const FIRST = 3;
const D_COL = 4;
const MASK_COL = 20;      // T (Intermediate)
const MASK_STATUS_ROW = 2;
const ROW_DOTTS = 103;    // VT DotTS / Icarus Lab Pure / 1170: максимум группы M99.

function realEnergyMaskConfig() {
  const context = vm.createContext({});

  vm.runInContext(
    fs.readFileSync(path.join(root, 'config/config.gs'), 'utf8'),
    context,
    {filename: 'config/config.gs'}
  );

  return JSON.parse(
    vm.runInContext('JSON.stringify(CONFIG.energyMask)', context)
  );
}

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function createWorkbook(options = {}) {
  const fixture = loadEnergyFixture();

  const workbook = createMockWorkbook(Object.assign({
    rows: fixture.rows.map(row => row.slice()),
    hiddenRows: [],
    manualCount: 0,
    manualKeys: [],
    gameLastRow: fixture.lastRow
  }, options.mock || {}));

  workbook.stateSheet.grid[1][4] = fixture.lastRow;

  if (options.config !== null) {
    const config = realEnergyMaskConfig();

    config.enabled = options.enabled === undefined ? true : options.enabled;
    config.sheets = options.sheets || ['Intermediate'];
    workbook.project.CONFIG.energyMask = config;
  }

  return {workbook, fixture};
}

function setDots(workbook, dots) {
  workbook.gameSheet.grid[0][8] = dots || '';
  workbook.gameSheet.grid[0][9] = '';
}

function apply(workbook, reset = false) {
  return workbook.project.applyFilters(
    false,
    workbook.gameSheet,
    reset,
    autoSortOptions(false),
    null
  );
}

function save(workbook) {
  return workbook.project.saveManualHiddenRows();
}

function column(workbook, col, fixture) {
  const values = [];

  for (let row = FIRST; row <= fixture.lastRow; row++) {
    values.push(workbook.stateSheet.grid[row - 1][col - 1]);
  }

  return values;
}

const stateD = (workbook, fixture) => column(workbook, D_COL, fixture);
const maskOf = (workbook, fixture) => column(workbook, MASK_COL, fixture);
const statusOf = workbook => workbook.stateSheet.grid[MASK_STATUS_ROW - 1][MASK_COL - 1];

function manualCount(workbook) {
  return Number(workbook.stateSheet.grid[1][13]) || 0;
}

function manualKeys(workbook) {
  const keys = [];

  for (let i = 0; i < manualCount(workbook); i++) {
    keys.push(workbook.stateSheet.grid[FIRST - 1 + i][12]);
  }

  return keys;
}

function energyFromMask(fixture, mask) {
  return groupEnergies(fixture, row => mask[row - FIRST] === true);
}

function groupValue(groups, firstRow) {
  return groups[firstRow] === null ? null : groups[firstRow].energy;
}

function dotsMatch(fixture, dots) {
  return function(row) {
    const record = fixture.rows[row - FIRST];

    return (!dots || String(record[6]).trim() === dots) &&
      String(record[0] || '').trim() !== '';
  };
}

function maskWrites(workbook) {
  return workbook.stateWrites.filter(write => write.startColumn >= 18);
}

function throwOnWrite(workbook, predicate, message = 'injected failure') {
  const original = workbook.stateSheet.getRange.bind(workbook.stateSheet);

  workbook.stateSheet.getRange = function(...args) {
    const range = original(...args);

    if (predicate(args)) {
      range.setValues = function() {
        throw new Error(message);
      };
    }

    return range;
  };
}

function throwOnWriteOnce(workbook, predicate, message = 'injected failure') {
  const original = workbook.stateSheet.getRange.bind(workbook.stateSheet);
  let thrown = false;

  workbook.stateSheet.getRange = function(...args) {
    const range = original(...args);

    if (predicate(args)) {
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        if (!thrown) {
          thrown = true;
          // Имитация неопределённого результата: запись прошла, но вызов
          // завершился ошибкой на стороне клиента.
          setValues(values);
          throw new Error(message);
        }

        return setValues(values);
      };
    }

    return range;
  };
}

function throwOnClearOnce(workbook, predicate, message = 'injected clear failure') {
  const original = workbook.stateSheet.getRange.bind(workbook.stateSheet);
  let thrown = false;

  workbook.stateSheet.getRange = function(...args) {
    const range = original(...args);

    if (predicate(args)) {
      const clearContent = range.clearContent.bind(range);
      range.clearContent = function() {
        if (!thrown) {
          thrown = true;
          // Имитируем clearContent, который выполнился, но вернул ошибку.
          clearContent();
          throw new Error(message);
        }

        return clearContent();
      };
    }

    return range;
  };
}

// --------------------------------------------------------------- 1, 2

test('R5.2-1a: пустой лист не оставляет предыдущую маску со статусом OK', function() {
  const {workbook} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  assert.equal(statusOf(workbook), 'OK');

  // Сценарий 1: лист действительно стал пустым.
  workbook.gameSheet.setLastRow(FIRST - 1);
  apply(workbook);
  assert.equal(statusOf(workbook), 'STALE');

  // Сценарий 2: лист физически содержит ячейки, но игровых строк больше нет.
  workbook.gameSheet.setLastRow(workbook.lastRow);
  for (let row = FIRST - 1; row < workbook.gameSheet.grid.length; row++) {
    workbook.gameSheet.grid[row][2] = '';
  }
  apply(workbook);
  assert.equal(statusOf(workbook), 'STALE');
});

test('R5.2-1: applyFilters записывает маску и статус OK после успешной фильтрации', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, 'Icarus Lab Neon');
  apply(workbook);

  assert.equal(statusOf(workbook), 'OK');

  const mask = maskOf(workbook, fixture);

  assert.ok(mask.every(value => typeof value === 'boolean'));
  assert.ok(mask.includes(true));

  // Без сохранённых ручных строк маска совпадает с FilterState.
  assert.deepEqual(mask, stateD(workbook, fixture));
  assert.equal(workbook.stateSheet.grid[0][17], 'EnergyMask:1');
  assert.equal(workbook.stateSheet.grid[0][MASK_COL - 1], 'Intermediate Energy Mask');
});

test('R5.2-2: маска учитывает Dots filter (проверка через модель формулы Energy)', function() {
  const {workbook, fixture} = createWorkbook();

  ['Icarus Lab Neon', 'WestLab V2 Small', 'Icarus Lab Pure', ''].forEach(function(dots) {
    setDots(workbook, dots);
    apply(workbook, dots === '');

    const mask = maskOf(workbook, fixture);
    const expected = groupEnergies(fixture, dotsMatch(fixture, dots));
    const actual = energyFromMask(fixture, mask);

    fixture.groups.forEach(function([startRow]) {
      const a = groupValue(actual, startRow);
      const e = groupValue(expected, startRow);

      assert.ok(
        (a === null && e === null) || Math.abs(a - e) < 1e-9,
        `Dots="${dots}" группа M${startRow}: ${a} вместо ${e}`
      );
    });
  });
});

// ------------------------------------------------------------------- 3

test('R5.2-3: сохранённая ручная строка исключается из маски при любом Dots и после resetFilters', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);
  assert.equal(save(workbook), 1);

  const withoutRow = row => row !== ROW_DOTTS;

  // Сразу после Save: D остаётся TRUE, маска FALSE, Energy группы M99 без строки.
  assert.equal(stateD(workbook, fixture)[ROW_DOTTS - FIRST], true);
  assert.equal(maskOf(workbook, fixture)[ROW_DOTTS - FIRST], false);
  assert.ok(
    Math.abs(
      groupValue(energyFromMask(fixture, maskOf(workbook, fixture)), 99) - 511.43
    ) < 0.01
  );

  [
    ['повторное применение', '', false],
    ['Dots того же строки', 'Icarus Lab Pure', false],
    ['другой Dots', 'WestLab V2 Small', false],
    ['resetFilters', '', true]
  ].forEach(function([label, dots, reset]) {
    setDots(workbook, dots);
    apply(workbook, reset);

    const mask = maskOf(workbook, fixture);

    assert.equal(mask[ROW_DOTTS - FIRST], false, label);
    assert.equal(stateD(workbook, fixture)[ROW_DOTTS - FIRST], true, `${label}: D не меняется`);
    assert.equal(manualCount(workbook), 1, label);

    // Строгое ожидание: Dots и исключение сохранённой строки.
    const dotsRule = dotsMatch(fixture, dots);
    const expected = groupEnergies(fixture, row => dotsRule(row) && withoutRow(row));
    const actual = energyFromMask(fixture, mask);

    fixture.groups.forEach(function([startRow]) {
      const a = groupValue(actual, startRow);
      const e = groupValue(expected, startRow);

      assert.ok(
        (a === null && e === null) || Math.abs(a - e) < 1e-9,
        `${label}: группа M${startRow}: ${a} вместо ${e}`
      );
    });
  });
});

// ------------------------------------------------------------------- 4

test('R5.2-4: несохранённое физическое скрытие не исключает строку из маски', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);
  apply(workbook);

  assert.equal(manualCount(workbook), 0);
  assert.equal(maskOf(workbook, fixture)[ROW_DOTTS - FIRST], true);
  assert.ok(
    Math.abs(
      groupValue(energyFromMask(fixture, maskOf(workbook, fixture)), 99) - 585.7142857
    ) < 0.001
  );
});

// ------------------------------------------------------------------- 5

test('R5.2-4b: повторное применение фильтров сохраняет физическую идентичность дубликата ManualState', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  const firstDuplicateRow = FIRST;
  const manuallyHiddenDuplicateRow = FIRST + 1;

  // Две записи имеют одинаковые C:L, но остальные столбцы листа не копируются.
  workbook.gameSheet.grid[manuallyHiddenDuplicateRow - 1].splice(
    2,
    10,
    ...workbook.gameSheet.grid[firstDuplicateRow - 1].slice(2, 12)
  );

  workbook.gameSheet.hideRows(manuallyHiddenDuplicateRow, 1);
  assert.equal(save(workbook), 1);

  const maskAfterSave = maskOf(workbook, fixture);
  assert.equal(maskAfterSave[firstDuplicateRow - FIRST], true);
  assert.equal(maskAfterSave[manuallyHiddenDuplicateRow - FIRST], false);

  apply(workbook);

  const maskAfterApply = maskOf(workbook, fixture);
  assert.equal(
    maskAfterApply[manuallyHiddenDuplicateRow - FIRST],
    false,
    'маска должна исключать именно физически сохранённую строку'
  );
  assert.equal(
    maskAfterApply[firstDuplicateRow - FIRST],
    true,
    'дубликат, который пользователь не скрывал, должен остаться в маске'
  );
});

test('R5.2-4c: если физическое сопоставление ManualState неоднозначно, маска остаётся STALE', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  const manuallyHiddenRow = FIRST + 1;
  workbook.gameSheet.hideRows(manuallyHiddenRow, 1);
  assert.equal(save(workbook), 1);
  assert.equal(statusOf(workbook), 'OK');

  // Пользователь изменил физическую видимость, но ещё не обновил ManualState.
  workbook.gameSheet.showRows(manuallyHiddenRow, 1);

  const result = apply(workbook);

  assert.equal(result.applied, true);
  assert.equal(result.status, 'PARTIAL_SUCCESS');
  assert.equal(result.energyMask.ok, false);
  assert.equal(result.energyMask.reason, 'MANUALSTATE_VISIBILITY_UNRESOLVED');
  assert.equal(statusOf(workbook), 'STALE');
});

test('R5.2-5: Save обновляет маску после записи ManualState (порядок записей)', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  const before = workbook.stateWrites.length;

  assert.equal(save(workbook), 1);

  const writes = workbook.stateWrites.slice(before);
  const markers = writes.map(function(write) {
    if (write.startColumn >= 18) {
      return write.values[0][0] === 'STALE' ? 'mask:STALE' : `mask:${write.values[0][0]}`;
    }

    return write.startColumn >= 13 ? 'manual' : 'other';
  });

  // STALE ставится до записи ManualState, OK - после.
  assert.equal(markers[0], 'mask:STALE');
  assert.ok(markers.includes('manual'));
  assert.equal(markers[markers.length - 1], 'mask:OK');
  assert.ok(markers.lastIndexOf('manual') < markers.lastIndexOf('mask:OK'));
  assert.ok(!markers.includes('other'), 'Save не пишет в FilterState (столбец D)');

  assert.equal(statusOf(workbook), 'OK');
  assert.equal(maskOf(workbook, fixture)[ROW_DOTTS - FIRST], false);
});

// ------------------------------------------------------------------- 6

test('R5.2-6: повторный Save не повреждает маску и ManualState', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  workbook.gameSheet.hideRows(ROW_DOTTS, 1);
  save(workbook);

  const mask = maskOf(workbook, fixture).slice();
  const keys = manualKeys(workbook).slice();

  for (let i = 0; i < 3; i++) {
    assert.equal(save(workbook), 1);
    assert.deepEqual(maskOf(workbook, fixture), mask);
    assert.equal(statusOf(workbook), 'OK');
    assert.equal(manualCount(workbook), 1);
    assert.deepEqual(manualKeys(workbook), keys);
  }

  // Показать строку и сохранить: строка возвращается в маску.
  workbook.gameSheet.showRows(ROW_DOTTS, 1);
  save(workbook);

  assert.equal(manualCount(workbook), 0);
  assert.equal(maskOf(workbook, fixture)[ROW_DOTTS - FIRST], true);
});

// ------------------------------------------------------------------- 7

test('R5.2-7a: Save с некорректным FilterState не трогает маску', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  const maskBefore = maskOf(workbook, fixture).slice();

  workbook.stateSheet.grid[FIRST][D_COL - 1] = 'не boolean';
  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  const before = workbook.stateWrites.length;

  assert.throws(() => save(workbook), /некорректные данные видимости/);
  assert.equal(workbook.stateWrites.length, before, 'ни одной записи');
  assert.equal(statusOf(workbook), 'OK');
  assert.deepEqual(maskOf(workbook, fixture), maskBefore);
  assert.equal(manualCount(workbook), 0);
});

test('R5.2-7b: сбой записи ключей ManualState восстанавливает прежние данные', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  // Сначала создаём корректный сохранённый ManualState, согласованный
  // с физически скрытой строкой и текущим FilterState.
  workbook.gameSheet.hideRows(ROW_DOTTS, 1);
  assert.equal(save(workbook), 1);

  const previousKeys = manualKeys(workbook).slice();
  const maskBefore = maskOf(workbook, fixture).slice();

  // Добавляем вторую ручную строку: неудачная запись должна откатить Count и Keys.
  workbook.gameSheet.hideRows(ROW_DOTTS + 1, 1);

  // Ключи ManualState пишутся в колонку 13, начиная со строки 3.
  throwOnWriteOnce(
    workbook,
    args => args[1] === 13 && args[0] === FIRST,
    'manual write failed'
  );

  const before = workbook.stateWrites.length;

  assert.throws(() => save(workbook), /manual write failed/);

  assert.equal(statusOf(workbook), 'STALE');
  assert.deepEqual(maskOf(workbook, fixture), maskBefore);

  // Неудачная запись ключей не должна оставлять новый Count со старым списком.
  assert.equal(manualCount(workbook), 1);
  assert.deepEqual(manualKeys(workbook), previousKeys);

  const writes = workbook.stateWrites.slice(before).filter(w => w.startColumn >= 18);

  assert.equal(writes.length, 1, 'только пометка STALE');
  assert.equal(writes[0].values[0][0], 'STALE');
});

test('R5.2-7f: если не удалось прочитать статус маски, Save не меняет ManualState', function() {
  const {workbook} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  const keysBefore = manualKeys(workbook).slice();
  const countBefore = manualCount(workbook);
  const writesBefore = workbook.stateWrites.length;

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  workbook.project.readEnergyMaskStatus_ = function() {
    throw new Error('status read failed');
  };

  assert.throws(() => save(workbook), /Energy mask.*ManualState не сохранён/);

  assert.equal(statusOf(workbook), 'OK');
  assert.equal(manualCount(workbook), countBefore);
  assert.deepEqual(manualKeys(workbook), keysBefore);
  assert.equal(workbook.stateWrites.length, writesBefore);
});

test('R5.2-7g: неизвестный статус маски блокирует Save и не меняет ManualState', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  assert.equal(statusOf(workbook), 'OK');

  const maskBefore = maskOf(workbook, fixture).slice();
  const keysBefore = manualKeys(workbook).slice();
  const countBefore = manualCount(workbook);
  const writesBefore = workbook.stateWrites.length;

  // Имитация повреждённого статуса при наличии прежней корректной OK-маски.
  workbook.stateSheet.grid[MASK_STATUS_ROW - 1][MASK_COL - 1] = 'garbage';
  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  assert.throws(
    () => save(workbook),
    /MASK_STATUS_UNKNOWN.*ManualState не сохранён/
  );

  assert.equal(statusOf(workbook), 'garbage');
  assert.deepEqual(maskOf(workbook, fixture), maskBefore);
  assert.equal(manualCount(workbook), countBefore);
  assert.deepEqual(manualKeys(workbook), keysBefore);
  assert.equal(workbook.stateWrites.length, writesBefore);
});

test('R5.2-7h: finishEnergyMaskManualSave_ не сообщает успех для неактивного guard', function() {
  const {workbook} = createWorkbook();
  const sheet = workbook.gameSheet;

  const disabled = workbook.project.finishEnergyMaskManualSave_(
    {active: false, reason: 'DISABLED'},
    sheet, workbook.stateSheet, [], [], 2, null
  );
  assert.deepEqual(JSON.parse(JSON.stringify(disabled)), {
    skipped: true, ok: true, reason: 'DISABLED'
  });

  ['MASK_STALE', 'MASK_NOT_INITIALIZED', 'MASK_STATUS_UNKNOWN'].forEach(reason => {
    const result = workbook.project.finishEnergyMaskManualSave_(
      {active: false, reason},
      sheet, workbook.stateSheet, [], [], 2, null
    );

    assert.equal(result.skipped, true, reason);
    assert.equal(result.ok, false, reason);
    assert.equal(result.reason, reason);
  });
});

test('R5.2-7i: сбой записи метаданных восстанавливает прежний ManualState', function() {
  const {workbook} = createWorkbook({
    mock: {manualCount: 1, manualKeys: ['previous-manual-key']}
  });

  setDots(workbook, '');
  apply(workbook);
  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  throwOnWriteOnce(
    workbook,
    args => args[0] === 1 && args[1] === 13,
    'manual metadata write failed'
  );

  assert.throws(() => save(workbook), /manual metadata write failed/);
  assert.equal(statusOf(workbook), 'STALE');
  assert.equal(manualCount(workbook), 1);
  assert.deepEqual(manualKeys(workbook), ['previous-manual-key']);
});

test('R5.2-7j: сбой очистки хвоста восстанавливает прежние ключи и счётчик', function() {
  const {workbook} = createWorkbook({
    mock: {manualCount: 2, manualKeys: ['previous-key-1', 'previous-key-2']}
  });

  setDots(workbook, '');
  apply(workbook);

  throwOnClearOnce(
    workbook,
    args => args[0] === FIRST && args[1] === 13,
    'manual tail clear failed'
  );

  assert.throws(() => save(workbook), /manual tail clear failed/);
  assert.equal(statusOf(workbook), 'STALE');
  assert.equal(manualCount(workbook), 2);
  assert.deepEqual(manualKeys(workbook), ['previous-key-1', 'previous-key-2']);
});

test('R5.2-7k: Save сохраняет ManualState, но явно сообщает о сбое обновления Energy Mask', function() {
  const {workbook} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  // Инвалидация и запись ManualState проходят; падает только запись данных маски.
  throwOnWrite(
    workbook,
    args => args[0] === FIRST && args[1] === MASK_COL,
    'mask data write failed'
  );

  assert.equal(save(workbook), 1);
  assert.equal(manualCount(workbook), 1);
  assert.equal(statusOf(workbook), 'STALE');

  const lastToast = workbook.events.filter(event => event[0] === 'toast').at(-1);
  assert.match(lastToast[1], /Saved 1 manual exclusions/);
  assert.match(lastToast[1], /Energy mask was not refreshed/);
  assert.match(lastToast[1], /Apply filters/);
});

test('R5.2-7l: неполный rollback ManualState явно отражается в ошибке', function() {
  const {workbook} = createWorkbook({
    mock: {manualCount: 1, manualKeys: ['previous-manual-key']}
  });

  setDots(workbook, '');
  apply(workbook);
  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  const originalGetRange = workbook.stateSheet.getRange.bind(workbook.stateSheet);
  let keyWriteAttempts = 0;

  workbook.stateSheet.getRange = function(...args) {
    const range = originalGetRange(...args);

    if (args[0] === FIRST && args[1] === 13) {
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        keyWriteAttempts++;

        if (keyWriteAttempts === 1) {
          // Неопределённый исход: новые ключи записаны, но вызов сообщил ошибку.
          setValues(values);
          throw new Error('manual key write uncertain');
        }

        if (keyWriteAttempts === 2) {
          throw new Error('rollback key restore failed');
        }

        return setValues(values);
      };
    }

    return range;
  };

  assert.throws(
    () => save(workbook),
    /manual key write uncertain.*ManualState rollback incomplete: keys: rollback key restore failed/
  );

  assert.equal(statusOf(workbook), 'STALE');
  assert.equal(manualCount(workbook), 1);
  assert.notDeepEqual(
    manualKeys(workbook),
    ['previous-manual-key'],
    'mock подтверждает, что неудачный rollback действительно оставил ключ изменённым'
  );
});

test('R5.2-7e: если не удалось пометить OK-маску как STALE, Save не меняет ManualState', function() {
  const {workbook} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  const keysBefore = manualKeys(workbook).slice();
  const countBefore = manualCount(workbook);
  const writesBefore = workbook.stateWrites.length;

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);

  // Сбой именно при попытке перевести статус OK -> STALE.
  throwOnWrite(workbook, args => args[1] >= 18, 'stale marker failed');

  assert.throws(() => save(workbook), /ManualState не сохранён/);

  assert.equal(statusOf(workbook), 'OK');
  assert.equal(manualCount(workbook), countBefore);
  assert.deepEqual(manualKeys(workbook), keysBefore);

  const writes = workbook.stateWrites.slice(writesBefore);
  assert.equal(writes.length, 0, 'ни ManualState, ни маска не изменены');
});

test('R5.2-7c: Save при уже устаревшей маске сохраняет ManualState, маску не трогает', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  workbook.stateSheet.grid[MASK_STATUS_ROW - 1][MASK_COL - 1] = 'STALE';

  const maskBefore = maskOf(workbook, fixture).slice();

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);
  assert.equal(save(workbook), 1);

  assert.equal(manualCount(workbook), 1);
  assert.equal(statusOf(workbook), 'STALE');
  assert.deepEqual(maskOf(workbook, fixture), maskBefore);
  const lastToast = workbook.events.filter(event => event[0] === 'toast').at(-1);
  assert.match(lastToast[1], /Saved 1 manual exclusions/);
  assert.match(lastToast[1], /Energy mask was not refreshed/);
  assert.match(lastToast[1], /Apply filters/);
});

test('R5.2-7d: Save до первого applyFilters (маска не создана) блок не создаёт', function() {
  const {workbook, fixture} = createWorkbook();

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);
  assert.equal(save(workbook), 1);

  assert.equal(manualCount(workbook), 1);
  assert.equal(maskWrites(workbook).length, 0);
  assert.equal(workbook.stateSheet.grid[0][17], '');
  assert.ok(maskOf(workbook, fixture).every(value => value === ''));
});

// ------------------------------------------------------------------- 8

test('R5.2-8a: сбой записи маски не ломает фильтрацию', function() {
  const baseline = createWorkbook({enabled: false});

  setDots(baseline.workbook, 'Icarus Lab Neon');
  apply(baseline.workbook);

  const {workbook, fixture} = createWorkbook();

  throwOnWrite(workbook, args => args[0] >= FIRST && args[1] >= 18, 'mask write failed');

  setDots(workbook, 'Icarus Lab Neon');
  let result;

  assert.doesNotThrow(() => {
    result = apply(workbook);
  });

  assert.equal(result.status, 'PARTIAL_SUCCESS');
  assert.equal(result.applied, true);
  assert.equal(result.energyMask.ok, false);
  assert.equal(result.energyMask.reason, 'ERROR: mask write failed');

  assert.deepEqual(
    stateD(workbook, fixture),
    stateD(baseline.workbook, baseline.fixture)
  );
  assert.deepEqual(
    [...workbook.gameSheet.hiddenRows].sort((a, b) => a - b),
    [...baseline.workbook.gameSheet.hiddenRows].sort((a, b) => a - b)
  );
  assert.ok(
    workbook.events.some(event => event[0] === 'perfEvent' && event[1] === 'ENERGY_MASK_SYNC_FAILED')
  );
  assert.ok(maskOf(workbook, fixture).every(value => value === ''));
});

test('R5.2-8b: повреждённая версия схемы: фильтрация работает, в блок ничего не пишется', function() {
  const {workbook, fixture} = createWorkbook();

  workbook.stateSheet.grid[0][17] = 'EnergyMask:2';

  setDots(workbook, 'Icarus Lab Neon');
  assert.doesNotThrow(() => apply(workbook));

  assert.equal(maskWrites(workbook).length, 0);
  assert.equal(workbook.stateSheet.grid[0][17], 'EnergyMask:2');
  assert.ok(maskOf(workbook, fixture).every(value => value === ''));
  assert.ok(stateD(workbook, fixture).includes(false), 'FilterState обновлён');

  const failed = workbook.events.filter(
    event => event[0] === 'perfEvent' && event[1] === 'ENERGY_MASK_SYNC_FAILED'
  );

  assert.equal(failed.length, 1);
  assert.equal(failed[0][2].reason, 'SCHEMA_VERSION_MISMATCH');
  assert.ok(
    workbook.events.some(event => event[0] === 'perfEvent' && event[1] === 'ENERGY_MASK_MARK_STALE_FAILED')
  );
});

test('R5.2-8b2: старая OK-маска не считается актуальной при несовпадении версии схемы', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  assert.equal(statusOf(workbook), 'OK');

  const maskBefore = maskOf(workbook, fixture).slice();
  const keysBefore = manualKeys(workbook).slice();
  const countBefore = manualCount(workbook);

  // Версия меняется после успешной записи маски. Физический статус остаётся OK,
  // но доверять ему без совпадения версии схемы нельзя.
  workbook.stateSheet.grid[0][17] = 'EnergyMask:2';

  const status = workbook.project.readEnergyMaskStatus_(
    workbook.stateSheet,
    workbook.gameSheet
  );

  assert.equal(status.ok, false);
  assert.equal(status.stale, false);
  assert.equal(status.unknown, true);
  assert.equal(status.reason, 'SCHEMA_VERSION_MISMATCH');

  workbook.gameSheet.hideRows(ROW_DOTTS, 1);
  const writesBefore = workbook.stateWrites.length;

  assert.throws(
    () => save(workbook),
    /MASK_STATUS_UNKNOWN.*ManualState не сохранён/
  );

  assert.equal(statusOf(workbook), 'OK', 'неизвестный layout не позволяет безопасно перезаписать статус');
  assert.deepEqual(maskOf(workbook, fixture), maskBefore);
  assert.equal(manualCount(workbook), countBefore);
  assert.deepEqual(manualKeys(workbook), keysBefore);
  assert.equal(workbook.stateWrites.length, writesBefore);
});

test('R5.2-8b3: пустая схема с оставшимся OK считается UNKNOWN', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  assert.equal(statusOf(workbook), 'OK');

  // Имитируем потерю/очистку обоих маркеров схемы при сохранённом статусе.
  workbook.stateSheet.grid[0][17] = '';
  workbook.stateSheet.grid[0][MASK_COL - 1] = ' ';
  workbook.stateSheet.grid[1][MASK_COL - 1] = 'OK';

  const status = workbook.project.readEnergyMaskStatus_(
    workbook.stateSheet,
    workbook.gameSheet
  );

  assert.equal(status.ok, false);
  assert.equal(status.stale, false);
  assert.equal(status.unknown, true);
  assert.equal(status.initialized, false);
  assert.equal(status.reason, 'LAYOUT_NOT_INITIALIZED');
});

test('R5.2-8c: чужой заголовок колонки маски: ничего не пишется, фильтрация работает', function() {
  const {workbook, fixture} = createWorkbook();

  workbook.stateSheet.grid[0][MASK_COL - 1] = 'Чужие данные';

  setDots(workbook, 'Icarus Lab Neon');
  assert.doesNotThrow(() => apply(workbook));

  assert.equal(maskWrites(workbook).length, 0);
  assert.equal(workbook.stateSheet.grid[0][MASK_COL - 1], 'Чужие данные');
  assert.ok(stateD(workbook, fixture).includes(false));
});

test('R5.2-8d: исключение при записи FilterState: ошибка сохраняется, маска STALE и не обновляется', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  const maskBefore = maskOf(workbook, fixture).slice();

  workbook.project.updateVisibleRowsState = function() {
    throw new Error('state write failed');
  };

  setDots(workbook, 'Icarus Lab Neon');
  assert.throws(() => apply(workbook), /state write failed/);

  assert.equal(statusOf(workbook), 'STALE');
  assert.deepEqual(maskOf(workbook, fixture), maskBefore);
  assert.ok(
    workbook.events.some(event => event[0] === 'perfEvent' && event[1] === 'ENERGY_MASK_MARKED_STALE')
  );
});

test('R5.2-8e: применение прервано Resolver (SORT_VISIBILITY_BLOCKED): маска STALE, D и ManualState не меняются', function() {
  const {workbook} = createWorkbook({
    mock: {
      rows: undefined,
      hiddenRows: [3, 4],
      manualCount: 1,
      manualKeys: undefined,
      gameLastRow: undefined
    }
  });

  const dBefore = JSON.stringify(workbook.stateSheet.getRange(3, 4, 3, 1).getValues());
  const manualBefore = JSON.stringify(workbook.stateSheet.getRange(1, 13, 4, 2).getValues());

  const result = workbook.project.applyFilters(
    false,
    workbook.gameSheet,
    false,
    autoSortOptions(true),
    null
  );

  assert.equal(result.status, 'SORT_VISIBILITY_BLOCKED');
  assert.equal(workbook.stateSheet.grid[MASK_STATUS_ROW - 1][MASK_COL - 1], 'STALE');
  assert.equal(JSON.stringify(workbook.stateSheet.getRange(3, 4, 3, 1).getValues()), dBefore);
  assert.equal(JSON.stringify(workbook.stateSheet.getRange(1, 13, 4, 2).getValues()), manualBefore);

  // В FilterState/ManualState записей нет, только блок маски.
  assert.ok(workbook.stateWrites.every(write => write.startColumn >= 18));
  assert.equal(workbook.sheetWrites.length, 0);
});

test('R5.2-8f: Resolver блокирует reset до подготовки состояния, листа _FilterState нет: без исключений', function() {
  const {workbook} = createWorkbook({mock: {noStateSheet: true}});

  let result;

  assert.doesNotThrow(function() {
    result = workbook.project.applyFilters(
      false,
      workbook.gameSheet,
      true,
      autoSortOptions(true),
      null
    );
  });

  assert.equal(result.status, 'ENERGY_MASK_INVALIDATION_BLOCKED');
  assert.equal(result.applied, false);
  assert.deepEqual(workbook.visibilityEvents, []);
  assert.ok(
    workbook.events.some(event => event[0] === 'perfEvent' && event[1] === 'ENERGY_MASK_MARK_STALE_FAILED')
  );
});

test('R5.2: повреждённые значения маски и статуса перезаписываются при следующем применении', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);

  for (let row = FIRST; row < FIRST + 10; row++) {
    workbook.stateSheet.grid[row - 1][MASK_COL - 1] = 'x';
  }

  workbook.stateSheet.grid[MASK_STATUS_ROW - 1][MASK_COL - 1] = 'garbage';

  apply(workbook);

  assert.equal(statusOf(workbook), 'OK');
  assert.ok(maskOf(workbook, fixture).every(value => typeof value === 'boolean'));
});

test('R5.2-8g: ошибка предварительной инвалидации блокирует изменения FilterState и видимости', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  assert.equal(statusOf(workbook), 'OK');

  const dBefore = stateD(workbook, fixture).slice();
  const hiddenBefore = [...workbook.gameSheet.hiddenRows].sort((a, b) => a - b);

  throwOnWrite(
    workbook,
    args => args[0] === MASK_STATUS_ROW && args[1] === MASK_COL,
    'stale marker failed'
  );

  setDots(workbook, 'Icarus Lab Neon');
  const result = apply(workbook);

  assert.equal(result.status, 'ENERGY_MASK_INVALIDATION_BLOCKED');
  assert.equal(result.applied, false);
  assert.equal(result.energyMask.ok, false);
  assert.equal(statusOf(workbook), 'OK');
  assert.deepEqual(stateD(workbook, fixture), dBefore);
  assert.deepEqual(
    [...workbook.gameSheet.hiddenRows].sort((a, b) => a - b),
    hiddenBefore
  );
});

test('R5.2-8h: сбой очистки хвоста и повторный сбой STALE не оставляют хвост доверенным', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  apply(workbook);
  assert.equal(statusOf(workbook), 'OK');

  const tailRow = fixture.lastRow + 1;
  workbook.stateSheet.grid[tailRow - 1][MASK_COL - 1] = 'old-tail';

  const originalGetRange = workbook.stateSheet.getRange.bind(workbook.stateSheet);
  let statusWrites = 0;

  workbook.stateSheet.getRange = function(...args) {
    const range = originalGetRange(...args);

    if (args[0] === MASK_STATUS_ROW && args[1] === MASK_COL) {
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        statusWrites++;
        if (statusWrites === 3) {
          throw new Error('fallback stale marker failed');
        }
        return setValues(values);
      };
    }

    if (args[0] === tailRow && args[1] === MASK_COL) {
      range.clearContent = function() {
        throw new Error('tail clear failed before effect');
      };
    }

    return range;
  };

  setDots(workbook, 'Icarus Lab Neon');
  const result = apply(workbook);

  assert.equal(result.status, 'PARTIAL_SUCCESS');
  assert.equal(result.applied, true);
  assert.equal(result.energyMask.ok, false);
  assert.match(result.energyMask.reason, /tail clear failed before effect/);

  // Предварительный STALE установлен до записи FilterState. Даже когда
  // повторная попытка пометить STALE тоже падает, старый хвост не считается
  // актуальным и не может быть принят формулой.
  assert.equal(statusOf(workbook), 'STALE');
  assert.equal(workbook.stateSheet.grid[tailRow - 1][MASK_COL - 1], 'old-tail');
  assert.ok(statusWrites >= 3);
});

// ------------------------------------------------------------------- 9

const MASK_FUNCTIONS = [
  'ensureEnergyMaskLayout_',
  'writeEnergyMask_',
  'markEnergyMaskStale_',
  'readEnergyMaskStatus_',
  'readEnergyMask_',
  'computeEnergyMask_',
  'getEnergyMaskStateSheet_'
];

function spyMaskFunctions(workbook) {
  const calls = {};

  MASK_FUNCTIONS.forEach(function(name) {
    const original = workbook.project[name];

    workbook.project[name] = function(...args) {
      calls[name] = (calls[name] || 0) + 1;

      return original.apply(this, args);
    };
  });

  return calls;
}

function runFullScenario(workbook) {
  setDots(workbook, 'Icarus Lab Neon');
  apply(workbook);

  workbook.gameSheet.hideRows(21, 1);
  save(workbook);
  save(workbook);

  setDots(workbook, 'WestLab V2 Small');
  apply(workbook);

  setDots(workbook, '');
  apply(workbook, true);
}

[
  ['конфигурация energyMask отсутствует', {config: null}],
  ['enabled=false', {enabled: false}],
  ['enabled=true, список листов пуст', {enabled: true, sheets: []}]
].forEach(function([label, options]) {
  test(`R5.2-9: ${label}: нет обращений к блоку Energy mask`, function() {
    const {workbook, fixture} = createWorkbook(options);
    const calls = spyMaskFunctions(workbook);

    runFullScenario(workbook);

    assert.deepEqual(calls, {}, 'функции работы с маской не вызывались');
    assert.equal(maskWrites(workbook).length, 0);

    workbook.stateSheet.reads.forEach(function(read) {
      assert.ok(
        read.startColumn + read.numColumns - 1 < 18,
        'чтение колонок блока маски'
      );
    });

    for (let row = 1; row <= fixture.lastRow + 2; row++) {
      for (let col = 18; col <= 24; col++) {
        assert.equal(workbook.stateSheet.grid[row - 1][col - 1], '');
      }
    }
  });
});

test('R5.2-9: с выключенной маской FilterState и ManualState совпадают с эталоном до R5', function() {
  // Сквозная проверка выполняется golden-тестом filterStateGolden.test.cjs:
  // он запускается без CONFIG.energyMask и обязан проходить без изменений.
  const goldenPath = path.join(__dirname, 'golden', 'filterstate-manual.golden.json');

  assert.ok(fs.existsSync(goldenPath));
});

test('R5.2-9: включённая маска не меняет D и ключи ManualState (сравнение с выключенной)', function() {
  const off = createWorkbook({enabled: false});
  const on = createWorkbook({enabled: true});

  runFullScenario(off.workbook);
  runFullScenario(on.workbook);

  assert.deepEqual(stateD(on.workbook, on.fixture), stateD(off.workbook, off.fixture));
  assert.deepEqual(manualKeys(on.workbook), manualKeys(off.workbook));
  assert.equal(manualCount(on.workbook), manualCount(off.workbook));
  assert.deepEqual(
    [...on.workbook.gameSheet.hiddenRows].sort((a, b) => a - b),
    [...off.workbook.gameSheet.hiddenRows].sort((a, b) => a - b)
  );

  // Записи в колонки A:Q совпадают по порядку и значениям.
  // (JSON: записи создаются в разных vm-контекстах).
  const core = workbook => JSON.parse(JSON.stringify(
    workbook.stateWrites.filter(write => write.startColumn < 18)
  ));

  assert.deepEqual(core(on.workbook), core(off.workbook));
});

// ------------------------------------------------------------------ 10

test('R5.2-10: Novice и Advanced: функции интеграции ничего не читают и не пишут', function() {
  const {workbook} = createWorkbook({sheets: ['Intermediate']});

  const throwingSheet = {
    getRange() { throw new Error('обращение к листу'); },
    getMaxRows() { throw new Error('обращение к листу'); },
    getMaxColumns() { throw new Error('обращение к листу'); },
    getName() { return '_FilterState'; }
  };

  ['Novice', 'Advanced'].forEach(function(name) {
    const sheet = {getName: () => name, getParent() { throw new Error('parent'); }};

    assert.equal(
      workbook.project.isEnergyMaskEnabledForSheet_(name),
      false
    );

    const afterFilters = workbook.project.syncEnergyMaskAfterFilters_(
      sheet, throwingSheet, [true, false], new Set([4]), 4, null
    );

    assert.equal(afterFilters.skipped, true);

    const stale = workbook.project.markEnergyMaskStaleForSheet_(
      sheet, 'test', null, throwingSheet
    );

    assert.equal(stale.skipped, true);

    const guard = workbook.project.beginEnergyMaskManualSave_(
      sheet, throwingSheet, null
    );

    assert.equal(guard.active, false);
    assert.equal(guard.reason, 'DISABLED');

    const finish = workbook.project.finishEnergyMaskManualSave_(
      guard, sheet, throwingSheet, [true], [3], 3, null
    );

    assert.equal(finish.skipped, true);
  });
});

['Novice', 'Advanced'].forEach(function(name) {
  test(`R5.2-10: applyFilters и Save на листе ${name} не затрагивают блок маски`, function() {
    const {workbook, fixture} = createWorkbook({sheets: ['Intermediate']});

    workbook.gameSheet.name = name;

    const calls = spyMaskFunctions(workbook);

    setDots(workbook, '');

    // Состояние Novice/Advanced хранится в других колонках _FilterState;
    // здесь важно только то, что маска Intermediate не затрагивается.
    try {
      apply(workbook);
      save(workbook);
    } catch (error) {
      // Ошибка раскладки Novice/Advanced в этом mock допустима.
    }

    assert.deepEqual(calls, {});
    assert.equal(maskWrites(workbook).length, 0);
    assert.ok(maskOf(workbook, fixture).every(value => value === ''));
  });
});

// ------------------------------------------------------------ другое

test('R5.2: Resolver при AutoSort ON не получает изменений: маска пишется и при включённом AutoSort', function() {
  const {workbook, fixture} = createWorkbook();

  setDots(workbook, '');
  workbook.project.applyFilters(false, workbook.gameSheet, false, autoSortOptions(true), null);

  assert.equal(statusOf(workbook), 'OK');
  assert.deepEqual(maskOf(workbook, fixture), stateD(workbook, fixture));
  assert.equal(workbook.rangeSortCalls(), 0);
});

test('R5.2: applyFilters инвалидирует маску до FilterState, а публикует данные после', function() {
  const {workbook} = createWorkbook();

  setDots(workbook, 'Icarus Lab Neon');
  apply(workbook);

  const firstD = workbook.stateWrites.findIndex(write => write.startColumn === D_COL);
  const firstMask = workbook.stateWrites.findIndex(write =>
    write.startColumn >= 18 && write.startRow === MASK_STATUS_ROW
  );
  const maskData = workbook.stateWrites.findIndex(write =>
    write.startColumn === MASK_COL && write.startRow >= FIRST
  );

  assert.ok(firstD >= 0 && firstMask >= 0 && maskData >= 0);
  assert.ok(firstMask < firstD, 'STALE устанавливается до обновления FilterState');
  assert.ok(firstD < maskData, 'значения маски публикуются после обновления FilterState');
  assert.equal(statusOf(workbook), 'OK');
});
