/**
 * @OnlyCurrentDoc
 */

/**
 * RANK SCROLLER CALCULATOR
 *
 * Выбирает окно относительно следующего рангового порога:
 * - Energy ниже порога -> следующий порог выше Energy;
 * - точное совпадение с порогом -> следующий, более высокий порог;
 * - Columns Behind определяет число колонок перед следующим рангом;
 * - Columns Ahead задаётся через общую ширину visibleColumns.
 *
 * Файл содержит только вычисления.
 */

/**
 * Возвращает первую отображаемую колонку окна Rank Scroller.
 *
 * @param {number} energyValue Текущая Energy без искусственной корректировки.
 * @param {Array} energyValues Пороги EnergyThreshold.
 * @param {number} startColumn Первая колонка порогов.
 * @param {number} totalColumns Количество пороговых колонок.
 * @param {number} visibleColumns Полная ширина отображаемого окна.
 * @param {number} columnsBehind Количество колонок перед следующим рангом.
 *
 * @return {{success:boolean, currentColumn?:number}}
 */
function calculateRankScrollerTargetColumn_(
  energyValue,
  energyValues,
  startColumn,
  totalColumns,
  visibleColumns,
  columnsBehind = 0
) {
  if (
    !Number.isFinite(energyValue) ||
    !Array.isArray(energyValues) ||
    !Number.isInteger(startColumn) ||
    !Number.isInteger(totalColumns) ||
    !Number.isInteger(visibleColumns) ||
    !Number.isInteger(columnsBehind) ||
    totalColumns < 1 ||
    visibleColumns < 1 ||
    visibleColumns > totalColumns ||
    columnsBehind < 0 ||
    energyValues.length < totalColumns
  ) {
    return {success: false};
  }

  const thresholds = energyValues
    .slice(0, totalColumns)
    .map(value => parseFloat(value));

  if (
    thresholds.some(value => !Number.isFinite(value)) ||
    thresholds.some((value, index) =>
      index > 0 && value <= thresholds[index - 1]
    )
  ) {
    return {success: false};
  }

  // Строго следующий порог: при точном совпадении Energy
  // целевым становится следующий ранг, как в showNextRank().
  let nextRankIndex = thresholds.findIndex(
    threshold => energyValue < threshold
  );

  // Если Energy достигла или превысила последний порог,
  // последняя колонка остаётся целевой.
  if (nextRankIndex === -1) {
    nextRankIndex = totalColumns - 1;
  }

  const maxStartIndex = totalColumns - visibleColumns;
  const requestedStartIndex = nextRankIndex - columnsBehind;
  const startIndex = Math.max(
    0,
    Math.min(requestedStartIndex, maxStartIndex)
  );

  return {
    success: true,
    currentColumn: startColumn + startIndex
  };
}
