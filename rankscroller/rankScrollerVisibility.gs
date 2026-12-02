
/**
 * @OnlyCurrentDoc
 */

/**
 * RANK SCROLLER VISIBILITY
 *
 * Ответственность:
 * - скрытие диапазона пороговых колонок;
 * - отображение целевого диапазона;
 * - отображение групп колонок для режима Rank Tiers = false.
 *
 * Файл не выполняет расчёты Energy.
 * Не обращается к Script Properties.
 * Получает необязательную трассировку только для измерения операций.
 */


/**
 * Скрывает все пороговые колонки и показывает
 * рассчитанный диапазон.
 *
 * @param {Sheet} sheet Рабочий лист.
 * @param {number} startColumn Первая колонка диапазона.
 * @param {number} totalColumns Количество колонок диапазона.
 * @param {number} currentColumn Первая отображаемая колонка.
 * @param {number} visibleColumns Количество отображаемых колонок.
 *
 * @return {{
 *   success: boolean,
 *   currentColumn: number,
 *   visibleColumns: number
 * }}
 */
function showRankScrollerColumns_(
  sheet,
  startColumn,
  totalColumns,
  currentColumn,
  visibleColumns,
  perfTrace = null
) {
  if (
    !isRankScrollerSheetAllowed_(sheet) ||
    !Number.isInteger(startColumn) ||
    !Number.isInteger(totalColumns) ||
    !Number.isInteger(currentColumn) ||
    !Number.isInteger(visibleColumns) ||
    totalColumns < 1 ||
    visibleColumns < 1 ||
    visibleColumns > totalColumns ||
    currentColumn < startColumn ||
    currentColumn + visibleColumns - 1 >
      startColumn + totalColumns - 1
  ) {
    return {
      success: false
    };
  }

  let stepStarted = perfTrace ? Date.now() : 0;
  sheet.hideColumns(
    startColumn,
    totalColumns
  );
  if (perfTrace) {
    triggerPerfStep_(perfTrace, 'Rank Scroller: hideColumns', stepStarted, {
      sheet: sheet.getName(),
      calls: 1,
      columns: totalColumns
    });
  }

  stepStarted = perfTrace ? Date.now() : 0;
  sheet.showColumns(
    currentColumn,
    visibleColumns
  );
  if (perfTrace) {
    triggerPerfStep_(perfTrace, 'Rank Scroller: showColumns', stepStarted, {
      sheet: sheet.getName(),
      calls: 1,
      columns: visibleColumns
    });
  }

  return {
    success: true,
    currentColumn: currentColumn,
    visibleColumns: visibleColumns
  };
}


/**
 * Скрывает все пороговые колонки и показывает
 * только группы, значения которых делятся на 100.
 *
 * Соседние подходящие колонки объединяются в группы,
 * чтобы минимизировать количество вызовов showColumns().
 *
 * @param {Sheet} sheet Рабочий лист.
 * @param {number} startColumn Первая колонка диапазона.
 * @param {number} totalColumns Количество колонок диапазона.
 * @param {Array} energyValues Значения EnergyThreshold.
 *
 * @return {{
 *   success: boolean,
 *   groupsCount: number,
 *   groups: Array
 * }}
 */
function showRankScrollerTierColumns_(
  sheet,
  startColumn,
  totalColumns,
  energyValues,
  perfTrace = null
) {
  if (
    !isRankScrollerSheetAllowed_(sheet) ||
    !Number.isInteger(startColumn) ||
    !Number.isInteger(totalColumns) ||
    totalColumns < 1 ||
    !Array.isArray(energyValues) ||
    energyValues.length < totalColumns
  ) {
    return {
      success: false,
      groupsCount: 0,
      groups: []
    };
  }

  // Resolve and validate the complete threshold set before changing visibility.
  const thresholds = energyValues
    .slice(0, totalColumns)
    .map(value => {
      if (value === '' || value === null || value === undefined) return NaN;
      return Number(value);
    });

  if (!thresholds.every(Number.isFinite)) {
    return {
      success: false,
      groupsCount: 0,
      groups: []
    };
  }

  const visibleGroups = [];
  let groupStart = -1;
  let groupLength = 0;

  for (let i = 0; i < totalColumns; i++) {
    const value = thresholds[i];
    const hundredMultiple =
      Math.abs(value / 100 - Math.round(value / 100)) < 1e-9;

    if (hundredMultiple) {
      if (groupStart === -1) {
        groupStart = startColumn + i;
        groupLength = 1;
      } else {
        groupLength++;
      }
    } else if (groupStart !== -1) {
      visibleGroups.push({
        start: groupStart,
        length: groupLength
      });
      groupStart = -1;
      groupLength = 0;
    }
  }

  if (groupStart !== -1) {
    visibleGroups.push({
      start: groupStart,
      length: groupLength
    });
  }

  // Never hide the entire threshold range if no valid tier group was found.
  if (visibleGroups.length === 0) {
    return {
      success: false,
      groupsCount: 0,
      groups: []
    };
  }

  let stepStarted = perfTrace ? Date.now() : 0;
  sheet.hideColumns(startColumn, totalColumns);
  if (perfTrace) {
    triggerPerfStep_(perfTrace, 'Rank Scroller: hideColumns', stepStarted, {
      sheet: sheet.getName(),
      calls: 1,
      columns: totalColumns
    });
  }

  stepStarted = perfTrace ? Date.now() : 0;
  visibleGroups.forEach(function(group) {
    sheet.showColumns(group.start, group.length);
  });
  if (perfTrace) {
    triggerPerfStep_(perfTrace, 'Rank Scroller: showColumns groups', stepStarted, {
      sheet: sheet.getName(),
      calls: visibleGroups.length,
      groups: visibleGroups.length
    });
  }

  return {
    success: true,
    groupsCount: visibleGroups.length,
    groups: visibleGroups
  };
}
