function energy(score, requirements) {
  const reqs = requirements[0]; // Already a 2D array, get the first row

  const rankRow = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet()
    .getRange(2, 10, 1, reqs.length)
    .getValues()[0]; // Fetch rank values once

  // --- Early out for score outside the bounds ---
  if (score < reqs[0]) {
    return interpolate(score, 0, reqs[0], 0, rankRow[0]);
  }

  if (score >= reqs[reqs.length - 1]) {
    const lastIndex = reqs.length - 1;

    return interpolate(
      score,
      reqs[lastIndex - 1],
      reqs[lastIndex],
      rankRow[lastIndex - 1],
      rankRow[lastIndex]
    );
  }

  // --- Optimized Binary Search (direct access of ranges) ---
  let low = 0;
  let high = reqs.length - 2;

  while (low <= high) {
    const mid = (low + high) >>> 1;

    if (score >= reqs[mid] && score < reqs[mid + 1]) {
      return interpolate(
        score,
        reqs[mid],
        reqs[mid + 1],
        rankRow[mid],
        rankRow[mid + 1]
      );

    } else if (score < reqs[mid]) {
      high = mid - 1;

    } else {
      low = mid + 1;
    }
  }

  return 'Error: No valid thresholds or ranks found.';
}


/**
 * Интерполяция между двумя порогами.
 */
function interpolate(
  score,
  currentThreshold,
  nextThreshold,
  currentRank,
  nextRank
) {
  return currentRank +
    (score - currentThreshold) /
    (nextThreshold - currentThreshold) *
    (nextRank - currentRank);
}



function getRank(
  energy,
  userScores,
  energyRequirements,
  scoreThresholds,
  headers,
  showCompleteRank,
  sourceLabel = 'UNKNOWN'
) {
  const started = Date.now();

  const inputInfo = {
    source: sourceLabel,
    userScores: Array.isArray(userScores)
      ? userScores.length + 'x' + (userScores[0]?.length || 0)
      : 'scalar',
    energyRequirements: Array.isArray(energyRequirements)
      ? energyRequirements.length + 'x' + (energyRequirements[0]?.length || 0)
      : 'scalar',
    scoreThresholds: Array.isArray(scoreThresholds)
      ? scoreThresholds.length + 'x' + (scoreThresholds[0]?.length || 0)
      : 'scalar',
    headers: Array.isArray(headers)
      ? headers.length + 'x' + (headers[0]?.length || 0)
      : 'scalar',
    showCompleteRank: showCompleteRank,
    energy: energy
  };

  let rank = 'Unranked';
  let energyIndex = -1;
  let highestCompleteRank = 'Unranked';

  // Google Sheets can pass ranges as 2D arrays; normalize to rows/columns.
  const toFlatArray = value => {
    if (!Array.isArray(value)) return null;
    return value.flat();
  };

  const normalizedScores = toFlatArray(userScores);
  const normalizedEnergy = toFlatArray(energyRequirements);
  const normalizedHeaders = toFlatArray(headers);

  const normalizedScoreThresholds = Array.isArray(scoreThresholds)
    ? scoreThresholds.map(row =>
        Array.isArray(row) ? row.flat() : [row]
      )
    : null;

  const energyInputValid =
    Number.isFinite(Number(energy)) &&
    normalizedEnergy !== null &&
    normalizedHeaders !== null &&
    normalizedEnergy.length > 0 &&
    normalizedEnergy.length === normalizedHeaders.length &&
    normalizedEnergy.every(value =>
      value !== '' && value !== null && Number.isFinite(Number(value))
    ) &&
    normalizedHeaders.every(value =>
      value !== '' && value !== null && value !== undefined
    );

  if (!energyInputValid) {
    console.log('[GETRANK DIAGNOSTICS]', JSON.stringify({
      ...inputInfo,
      result: 'Unranked',
      reason: 'INVALID_ENERGY_INPUT',
      durationMs: Date.now() - started
    }));
    return 'Unranked';
  }

  // Keep the existing rank-selection rule: highest reached Energy threshold.
  for (let i = 0; i < normalizedEnergy.length; i++) {
    if (Number(energy) >= Number(normalizedEnergy[i])) {
      rank = normalizedHeaders[i] + ' ';
      energyIndex = i;
    }
  }

  const scoreMatrixValid =
    normalizedScores !== null &&
    normalizedScoreThresholds !== null &&
    normalizedScores.length > 0 &&
    normalizedScoreThresholds.length === normalizedScores.length &&
    normalizedScoreThresholds.every(row =>
      row.length === normalizedHeaders.length &&
      row.every(value =>
        value !== '' &&
        value !== null &&
        value !== undefined &&
        Number.isFinite(Number(value))
      )
    ) &&
    normalizedScores.every(value =>
      value !== '' &&
      value !== null &&
      value !== undefined &&
      Number.isFinite(Number(value))
    );

  let scoreChecks = 0;
  let completeRankChecks = 0;
  let isComplete = false;

  // Missing/misaligned score data must never produce a false Complete result.
  if (scoreMatrixValid && energyIndex !== -1) {
    isComplete = true;

    for (let i = 0; i < normalizedScores.length; i++) {
      scoreChecks++;

      if (
        Number(normalizedScores[i]) <
        Number(normalizedScoreThresholds[i][energyIndex])
      ) {
        isComplete = false;
        break;
      }
    }
  }

  if (showCompleteRank === true && scoreMatrixValid) {
    for (let i = 0; i < normalizedHeaders.length; i++) {
      let complete = true;

      for (let j = 0; j < normalizedScores.length; j++) {
        completeRankChecks++;

        if (
          Number(normalizedScores[j]) <
          Number(normalizedScoreThresholds[j][i])
        ) {
          complete = false;
          break;
        }
      }

      if (complete) {
        highestCompleteRank = normalizedHeaders[i];
      }
    }
  }

  let result;

  if (showCompleteRank === true) {
    result = highestCompleteRank !== 'Unranked'
      ? highestCompleteRank + ' Complete'
      : 'Unranked';
  } else if (isComplete && rank !== 'Unranked') {
    result = rank + ' Complete';
  } else if (rank !== 'Unranked') {
    result = rank;
  } else {
    result = 'Unranked';
  }

  console.log('[GETRANK DIAGNOSTICS]', JSON.stringify({
    ...inputInfo,
    result: result,
    scoreChecks: scoreChecks,
    completeRankChecks: completeRankChecks,
    scoreMatrixValid: scoreMatrixValid,
    durationMs: Date.now() - started
  }));

  return result;
}

/**
 * Определяет цвет на основе значения Energy и порогов.
 */
function matchColor(
  energyVal,
  firstThreshold,
  lastThreshold,
  divisor,
  colorList,
  fallbackColor
) {
  if (energyVal < firstThreshold) {
    return fallbackColor;
  }

  // Google Sheets передаёт массив цветов как двумерный массив.
  const flatColors = colorList.flat();

  const diff = Math.min(energyVal, lastThreshold) - firstThreshold;
  let index = Math.floor(diff / divisor);

  // Ограничиваем индекс границами массива.
  if (index >= flatColors.length) {
    index = flatColors.length - 1;
  }

  if (index < 0) {
    index = 0;
  }

  return flatColors[index];
}


/**
 * Возвращает следующий применимый порог из горизонтального диапазона.
 * Если значение превышает все пороги, возвращает последний.
 */
function showNextRank(value, rankRange) {
  const ranks = rankRange[0];

  for (let i = 0; i < ranks.length; i++) {
    if (value < ranks[i]) {
      return ranks[i];
    }
  }

  return ranks[ranks.length - 1];
}
