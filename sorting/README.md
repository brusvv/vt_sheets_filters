# sorting/

## Назначение

Подсистема сортировки сценарных блоков. В ней сосуществуют ручные операции сортировки и более строгий Visible Sort path, который сначала разрешает/проверяет физическую видимость и строит перестановку только видимых строк. Отдельная стадия transfer защищена feature flag и не должна считаться принятой без live-проверки.

## Файлы

| Файл | Ответственность |
|---|---|
| `sortOperations.gs` | Публичные ручные команды и сохранение видимости |
| `sorting.gs` | Проверка порядка и построение/передача плана сортировки |
| `sortVisibility.gs` | Read-only resolver FilterState, ManualState и физической видимости |
| `visibleSortPlan.gs` | Чистое построение и проверка плана перестановки |
| `visibleSortTransfer.gs` | Стадирование, перенос, проверка результата и журнал transfer |

## Функции

### Команды и orchestration — `sortOperations.gs`

- `manualSortByScoreDesc()`, `manualSortByScoreAsc()`, `manualSortByDots()` — публичные команды.
- `getSortRowKey_(...)`, `buildSortVisibilityQueues_(...)` — сопоставление строк и очередей видимости.
- `restoreSortedRowVisibility_(...)` — восстановление физической видимости.
- `runManualSortOperation_(...)` — общий сценарий ручной сортировки.

### Планирование — `sorting.gs`

- `inspectScenarioBlockOrder_(...)` — диагностика порядка внутри блока.
- `sortScenarioBlocksDetailed_(...)` — подробный результат проверки/сортировки.
- `sortScenarioBlocks(...)` — совместимая Boolean-точка входа; структурный отказ или неподтверждённый transfer не должен маскироваться под обычный no-op.

### Resolver — `sortVisibility.gs`

- `normalizeSortSnapshotValue_(...)` — нормализация значения snapshot.
- `buildSortVisibilityStateFingerprint_(...)` — fingerprint состояния.
- `buildSortVisibilityContextFromSnapshots_(...)` — построение контекста из snapshot.
- `readSortPhysicalVisibilityFromSheetsApi_(...)` — чтение rowMetadata через Advanced Sheets API.
- `sortManualCountsEqual_(...)` — проверка частот ключей ManualState.
- `readSortVisibilityContext_(...)` — read-only сбор состояния.
- `validateSortVisibilityContext_(...)`, `validateSortVisibilityContextFresh_(...)` — проверка согласованности и актуальности контекста.

Resolver проверяет FilterState, ManualState, физическую видимость и идентичность строк. Неоднозначные дубликаты C:L и рассогласование метаданных должны приводить к отказу, а не к предположительному сопоставлению.

### План — `visibleSortPlan.gs`

- `sortPerfStep_(...)` — диагностический helper.
- `validateVisibleSortMask_(...)` — проверка маски видимости.
- `makeVisibleSortRecord_(...)`, `compareVisibleSortRecords_(...)` — подготовка и сравнение записей.
- `buildVisibleScenarioSortPlan_(...)` — чистое построение перестановки.
- `assertVisibleSortPlan_(...)` — проверка уникальности, диапазона и сохранения набора видимых позиций.

Сравнение: Score desc/asc с Dots tie-breaker, либо Dots; порядок исходных строк используется для стабильности. Невидимые физические позиции не должны попадать в план.

### Transfer — `visibleSortTransfer.gs`

Полный перечень верхнеуровневых helpers: `transferVisibleSortPlan_`, `visibleSortTransferErrorMessage_`, `flattenVisibleSortMoves_`, `buildVisibleSortCopyRuns_`, `buildVisibleSortCopyPasteRequests_`, `ensureVisibleSortStageGrid_`, `buildVisibleSortOperationId_`, `readVisibleSortTransferLedger_`, `cleanupPreviousVisibleSortStages_`, `writeVisibleSortTransferLedger_`, `captureVisibleSortRangeSnapshot_`, `normalizeVisibleSortTransferValue_`, `describeVisibleSortValidation_`, `describeVisibleSortTextStyle_`, `describeVisibleSortRichText_`, `findVisibleSortCellMismatch_`, `findVisibleSortSnapshotMismatch_`, `buildVisibleSortExpectedSnapshot_`. Внутри `transferVisibleSortPlan_` также определены локальные callbacks `finish` и `cleanupStages`; они не являются глобальными API.

## Зависимости и поток

1. Команда ручной сортировки получает рабочий лист и запускается под ScriptLock.
2. Resolver читает FilterState, ManualState и физическую видимость; он не должен создавать/мигрировать состояние или менять строки.
3. Planner строит детерминированный план только для видимых строк.
4. Transfer выполняется только при разрешённом feature flag и успешной валидации контекста; затем результат сравнивается со snapshot.
5. После операции проверяется согласованность физической видимости и сохранённого состояния.

Основные зависимости: `filtering/filterState.gs`, `filtering/manualState.gs`, `filtering/filterVisibility.gs`, `filtering/rowVisibility.gs`, `config/`, `core/lock.gs`, Performance Tracer и Advanced Sheets service.

## Feature flags и безопасность

- `CONFIG.visibleSortTransferEnabled = false` — transfer остаётся выключенным до live disposable-workbook acceptance.
- `CONFIG.resolverBatchVisibilityEnabled = false` — batch physical visibility path не включать без отдельной проверки.
- Не возвращать `Range.sort()` как fallback для неподтверждённого transfer.
- Не сортировать скрытые строки и не менять их физические позиции.
- При preflight/validation отказе не менять C:L, физическую видимость, FilterState или ManualState.
- ScriptLock не блокирует ручные UI-изменения; строгая optimistic revalidation и восстановление после неопределённой записи остаются отдельными рисками.

## Проверки

Node suite использует `node --test tests/*.test.cjs`. Важно покрывать resolver invalid/stale layouts, физическую видимость, дублирующиеся C:L, стабильную сортировку, уникальность плана, границы сценарных блоков, staging, rich text/notes/validation и ошибки/неопределённый результат transfer. Точные live-проверки transfer выполняются только на отдельной книге; до их успешного завершения feature flag остаётся false.
