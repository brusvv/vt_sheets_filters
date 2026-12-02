# filtering/

## Назначение

Подсистема Dots/TOP/BOTTOM-фильтрации и сохранения состояния строк. Она вычисляет допустимость каждой игровой строки, сопоставляет результат с физической видимостью и сохраняет автоматические и ручные состояния. Energy Mask — производное состояние для будущего использования формулами Energy.

## Файлы и ответственность

| Файл | Ответственность |
|---|---|
| `filterData.gs` | Чтение данных, границы игровых строк, разбор TOP/BOTTOM |
| `filterEngine.gs` | Чистое построение массива фильтрационной видимости |
| `filterOptions.gs` | Настройки фильтрации и Performance Tracer adapter |
| `filterState.gs` | Служебный лист, layout и хранение FilterState |
| `manualState.gs` | Сохранение и восстановление ручных исключений |
| `filterVisibility.gs` | Согласование физической видимости и FilterState |
| `rowVisibility.gs` | Пакетное скрытие/отображение диапазонов строк |
| `filters.gs` | Оркестрация одного запуска applyFilters |
| `filterOperations.gs` | Reset и многолистовые операции |
| `energyMask.gs` | Производная маска, схема, статус и протокол публикации |

## Функции по файлам

### Данные — `filterData.gs`

- `getTopN(mode)`, `getBottomN(mode)` — разбор режимов.
- `getLastScenarioRow(sheet)`, `getLastScenarioRowFromData(data)` — определение последней строки со сценарием.
- `readFilterInputData_(sheet, sheetLastRow, perfTrace)` — пакетное чтение игрового диапазона и настроек I1/J1.

### Расчёт — `filterEngine.gs`

- `buildFilterVisibility_(...)` — вычисляет видимость по выбранным Dots, режиму TOP/BOTTOM и сохранённым ручным исключениям. Не выполняет физическое скрытие строк.

### Настройки — `filterOptions.gs`

- `filterPerfStep_(...)` — безопасная передача этапа в Performance Tracer.
- `getOptionBoolean_(...)` — чтение булевой настройки.
- `isAutoSortEnabled(...)` — определение режима AutoSort.

### FilterState — `filterState.gs`

- `getFilterStateSheet(...)`, `getFilterStateColumns(...)` — получение служебного листа и координат блока.
- `ensureFilterStateLayout(...)` — проверка/подготовка структуры.
- `getPreviousVisibility(...)` — чтение ранее сохранённой видимости.
- `updateVisibleRowsState(...)` — запись нового состояния видимости.

### ManualState — `manualState.gs`

- `getManualStateColumns(...)` — координаты блока ManualState.
- `getManualRecordKey_(row)` — ключ содержимого строки C:L.
- `loadManualHiddenKeyCounts_(...)` — загрузка частот сохранённых ключей.
- `consumeManualHiddenKey_(...)` — сопоставление одного ключа при построении результата.
- `saveManualHiddenRows()` — публичная операция сохранения вручную скрытых строк.

### Физическая видимость — `filterVisibility.gs` и `rowVisibility.gs`

- `showAllDataRows(...)`, `updateRowsVisibility(...)` — применение рассчитанного состояния к строкам.
- `resolvePreviousPhysicalVisibility_(...)`, `saveFilterVisibility_(...)` — чтение/сохранение согласованной видимости.
- `showRowsInGroups(rows)`, `hideRowsInGroups(rows)` — объединение соседних строк в минимальные группы вызовов API.

### Оркестрация — `filters.gs`, `filterOperations.gs`

- `applyFilters(...)` — полный цикл фильтрации одного листа.
- `prepareFilterState_(...)` — подготовка snapshot состояния.
- `resetFilters(...)` — сброс фильтров.
- `refreshFiltersAndRanks(...)` — обновление фильтров и, по флагу, Rank Scroller для листа.
- `refreshAllFiltersOnly(...)`, `refreshAllFiltersAndRanks(...)` — многолистовые варианты.
- `summarizeFilterOperationResults_(...)` — сводка результатов многолистовой операции.

### Energy Mask — `energyMask.gs`

Полный перечень верхнеуровневых функций: `isEnergyMaskEnabledForSheet_`, `getEnergyMaskColumn_`, `computeEnergyMask_`, `ensureEnergyMaskLayout_`, `validateEnergyMaskLayout_`, `readEnergyMaskStatus_`, `readEnergyMask_`, `writeEnergyMask_`, `markEnergyMaskStale_`, `syncEnergyMaskIfEnabled_`, `syncEnergyMaskAfterFilters_`, `markEnergyMaskStaleForSheet_`, `beginEnergyMaskManualSave_`, `finishEnergyMaskManualSave_`, `failEnergyMaskSync_`, `getEnergyMaskStateSheet_`, `emitEnergyMaskEvent_`, `notifyEnergyMaskStale_`, `getEnergyMaskSheetName_`, `getEnergyMaskVersionLabel_`, `getEnergyMaskLastColumn_`, `isEmptyCellValue_`.

Модуль управляет схемой, версией, заголовком и per-sheet статусом маски. Публикация должна идти в порядке STALE → значения → очистка старого хвоста → OK. Ошибка синхронизации не должна превращаться в ложный OK; вызывающие операции могут вернуть PARTIAL_SUCCESS.

## Модель состояния

- **FilterState** — результат автоматических фильтров.
- **ManualState** — сохранённые вручную исключения.
- Физическая видимость должна отражать оба слоя: автоматическая видимость И отсутствие ручного исключения.
- **Energy Mask** — производная маска допустимых строк; не является заменой FilterState или ManualState.

## Текущие ограничения

- В `CONFIG.energyMask` по умолчанию `enabled: false`, `sheets: []`. Не включать без отдельной live-приёмки.
- Совместимая/пустая схема, неизвестный статус и несовпадающий header/version — разные состояния; не считать неизвестное состояние валидным.
- При несовместимой схеме обычная фильтрация не должна глобально блокироваться только из-за того, что производная маска не может быть обновлена. Результат маски должен оставаться непригодным и явно сообщаться.
- ManualState хранит частоты ключей C:L; при дубликатах важна физическая идентичность строки. Energy Mask-enabled путь использует проверенный resolver; неоднозначное сопоставление не должно публиковаться как OK.
- Best-effort rollback ManualState не является полноценной транзакцией и не заменяет live fault-injection.

## Проверки

Unit-тесты должны покрывать TOP/BOTTOM, пустые строки, повторяющиеся C:L, FilterState layout, ManualState Save/rollback, схему/статус Energy Mask, порядок публикации, ошибки записи и PARTIAL_SUCCESS. См. `docs/TEST_LOG.md`.

Node mocks не подтверждают работу Apps Script LockService, физической видимости строк и реальных ошибок Google Sheets API. Live-приёмка Energy Mask на отдельной книге остаётся обязательной; до неё маска выключена.
