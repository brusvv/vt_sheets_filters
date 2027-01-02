# rankscroller/

## Назначение

Управление окном видимых ранговых колонок на листах Novice, Intermediate и Advanced. Подсистема читает общую Energy из M2 и пороги строки 2, определяет окно по следующему рангу и применяет физическую видимость колонок.

Rank Scroller не рассчитывает Energy подкатегорий: он использует итоговую Energy, уже вычисленную формулами книги.

## Файлы

| Файл | Ответственность |
|---|---|
| `rankOperations.gs` | Публичные защищённые операции запуска и принудительной синхронизации |
| `rankScroller.gs` | Оркестрация, пропуск NOT_DIRTY, диагностика и тестовые entry points |
| `rankScrollerEngine.gs` | Чтение данных листа, проверка Energy и обновление окна |
| `rankScrollerCalculator.gs` | Чистый расчёт целевой колонки |
| `rankScrollerVisibility.gs` | Скрытие и отображение колонок |
| `rankScrollerState.gs` | Script Properties, dirty-флаги и проверка конфигурации |

## Функции

### Оркестрация — `rankOperations.gs`

- `runRankScroller(force, parentTrace)` — запускает обработку под общей блокировкой.
- `forceRankScroller()` — публичный принудительный запуск с пометкой всех листов dirty.

### Основной runner — `rankScroller.gs`

- `rankScroller(...)` — обрабатывает допустимые игровые листы и сохраняет состояние.
- `testRankScrollerNoChanges()` — проверка повторного запуска без изменений.
- `testRankScrollerCalculator()` — проверка калькулятора.
- `testRankScrollerIntermediate()` — диагностический запуск для Intermediate.

### Engine — `rankScrollerEngine.gs`

- `readRankScrollerSheetData_(...)` — читает M2 и набор порогов конкретного листа.
- `checkRankScrollerEnergy_(...)` — проверяет пригодность Energy.
- `updateRankScrollerVisibility_(...)` — выбирает и применяет целевое окно.
- `hideUnhideColumnsForNamedRange(...)` — общий механизм видимости именованных диапазонов.

Engine также проверяет Energy Mask status/schema, когда маска включена для конкретного листа. При невалидном источнике нельзя использовать старую Energy как свежую. В текущей конфигурации маска выключена и список листов пуст.

### Calculator — `rankScrollerCalculator.gs`

- `calculateRankScrollerTargetColumn_(...)` — чистая функция расчёта целевой колонки по Energy, порогам и параметрам окна.

Алгоритм якорится на следующем пороге, который строго больше Energy; Columns Behind применяется как точное смещение по индексам порогов, а не как фиксированное приращение Energy. Границы окна ограничиваются доступным диапазоном.

### Видимость — `rankScrollerVisibility.gs`

- `showRankScrollerColumns_(...)` — показывает требуемое окно колонок.
- `showRankScrollerTierColumns_(...)` — обрабатывает режим отображения Rank Tiers.

### State — `rankScrollerState.gs`

- `getRankScrollerProperties_()`, `saveRankScrollerProperties_(...)` — чтение/запись сохранённого состояния.
- `getRankScrollerSheetNames_()` — список настроенных листов.
- `isRankSheetDirty_(...)`, `markRankSheetDirty(...)`, `markAllRankSheetsDirty()` — dirty-state API.
- `markRankSheetDirtyLocked_(...)`, `markAllRankSheetsDirtyLocked_()` — внутренние варианты под уже взятой блокировкой.
- `resetRankSheetDirty_(...)` — сброс dirty после успешной обработки.
- `isRankScrollerSheetAllowed_(...)`, `validateRankScrollerConfiguration_(...)` — проверка листа и конфигурации.

## Поток выполнения

1. Изменение входа помечает соответствующий лист dirty.
2. Runner захватывает ScriptLock через `withProjectLock`.
3. Обрабатываются только разрешённые и dirty-листы (если не запрошен force).
4. Engine читает Energy/thresholds, валидирует вход и рассчитывает окно.
5. Visibility применяет скрытие/показ колонок.
6. State обновляется только после успешной обработки; при отказе входа dirty должен позволить повторную попытку.

## Зависимости

- `config/CONFIG.rankScroller.sheets` — индивидуальные координаты и ключи свойств каждого уровня.
- `config/RANK_TRACKED_SHEETS` — список листов.
- `core/lock.gs` — сериализация запуска и dirty writes.
- `core/utils.gs` — Options.
- `core/operations.gs` и `performance/perf.gs` — диагностика.
- `core/customFunctions.gs` содержит `showNextRank`, семантика которой согласована с выбором следующего порога.

## Проверки

Unit coverage PR #17: точные пороги, значения между порогами, первый/последний порог, clamp окна, все три уровня, неверные входы, Energy Mask freshness и retry, проверка видимости. На момент текущей ветки зафиксировано 230/230 Node-тестов для PR #17. Это не live acceptance.

Обязательные live-проверки: фактическая видимость колонок, Options A5/A10/A11, dirty-state после ошибок, повторный запуск, изменения формул/порогов в реальной книге. Не повторять уже проверенные комбинации окна без необходимости; сверяться с `docs/TEST_LOG.md`.

## Важные ограничения

- Не переносить расчёт подкатегорий Energy в Rank Scroller.
- Не менять индивидуальные параметры Novice/Intermediate/Advanced при унификации алгоритма.
- Не включать Energy Mask до прохождения отдельной приёмки.
