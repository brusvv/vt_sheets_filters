# Реестр статического аудита кода

- Ветка: `fix/rank-scroller-next-rank-window`
- Базовый commit аудита: `8cf70af940880b1c702409560ada122322111c15`
- Дата фиксации: 2026-12-01
- Статус: аудит продолжается; документ пополняется по мере проверки.

## Архитектурная карта зависимостей

Сквозная схема компонентов, потоков вызовов, shared state, coupling hotspots и интеграционных пробелов: [A0 Dependency Graph & Coupling Register](./A0_DEPENDENCY_GRAPH_AND_COUPLING_REGISTER.md). Это source-inspection карта, а не полный AST call graph и не инструкция по рефакторингу.

## Назначение

Здесь ведётся единый реестр подтверждённых проблем, рисков и вопросов, требующих проверки. Это документ учёта, а не утверждение, что все перечисленные пункты уже исправлены. Детальные локальные списки находятся в `BUGS.md` соответствующих папок.

## Правила ведения

1. Каждая проблема получает постоянный ID вида `AUD-###`.
2. В общий реестр попадают только находки с воспроизводимым основанием в коде или тестах. Предположения отмечаются как гипотезы.
3. Статусы: `OPEN`, `IN_PROGRESS`, `FIXED`, `WONT_FIX`, `NEEDS_LIVE_TEST`.
4. Исправление не считается подтверждённым до добавления/обновления теста и проверки CI. Для Google Apps Script/Sheets отдельно отмечается необходимость live-проверки.
5. При переносе пункта в локальный BUGS.md сохраняется тот же ID.
6. В ходе аудита исходный код не меняется без отдельного согласованного этапа исправлений.

## Подтверждённые находки

### AUD-001 — Миграция старого FilterState оставляет старые значения в блоке A:B

- **Приоритет:** High
- **Статус:** OPEN
- **Файл:** `filtering/filterState.gs`, `ensureFilterStateLayout()`
- **Суть:** при миграции старого состояния Intermediate из A:B в D:E значения видимости копируются в D, а метаданные записываются в D1:E2. Старые данные A2:B2 и A3:A… не очищаются. Затем заголовки A1:B1 переименовываются в `Novice Visible` / `LastRow`.
- **Дополнительный сценарий сбоя:** миграция сначала записывает `D1:E2` с заголовком `Intermediate Visible`, затем отдельно записывает массив видимости в D3:D…. Условие повторного запуска требует, чтобы `intermediateHeader` (D1) был пустым. Если выполнение прервётся после записи D1:E2, но до полного копирования D3:D…, следующий запуск уже пропустит миграцию и перейдёт к обычной проверке заголовков. Частично перенесённый блок будет принят за штатную схему; повторного копирования не произойдёт.
- **Риск:** `getPreviousVisibility()` для листа Novice читает LastRow из B2 и значения видимости из A3:A…, то есть может принять прежнее состояние Intermediate за состояние Novice. Отдельно, прерывание между записью метаданных и данных может оставить неполное состояние Intermediate, которое последующий запуск не восстановит.
- **Что сделать:** спроектировать безопасную миграцию с явным сбросом/инициализацией блока Novice и очисткой старых метаданных после успешного копирования. Сделать этап миграции возобновляемым: не использовать только D1 как признак завершения; проверять целостность целевого блока и повторять/откатывать перенос при неполном состоянии.
- **Нужные тесты:** миграция старой схемы; раздельные состояния Novice/Intermediate; повторный запуск; fault injection после записи D1:E2 и посреди D3:D…; восстановление после частично выполненной миграции; сохранность исходных данных при ошибке.
- **Проверка:** Node mock-тесты и отдельная live-проверка на копии Google Spreadsheet.

### AUD-002 — Дублирующееся объявление auditRichTextMatrix_ и неполный экспорт conditional formatting

- **Приоритет:** Medium
- **Статус:** OPEN
- **Файл:** `performance/jsonAudit.gs`
- **Суть:** функция `auditRichTextMatrix_()` объявлена дважды. Второе объявление перекрывает первое. Кроме того, `auditConditionalRule_()` сохраняет Boolean criteria, но для gradient condition экспортирует только флаг наличия градиента; параметры градиента не сериализуются. Оформление Boolean-правил также представлено не полностью.
- **Риск:** JSON-снимок не является полным представлением форматирования и может вводить в заблуждение при сравнении/восстановлении.
- **Что сделать:** оставить одну реализацию Rich Text-сериализатора; определить поддерживаемую полноту экспорта conditional formatting и сериализовать доступные параметры обоих типов.
- **Нужные тесты:** несколько Rich Text runs, ссылки на уровне ячейки и run, Boolean rules, gradient rules, пустые/неподдерживаемые условия.

### AUD-003 — Legacy helpers восстановления видимости остаются рядом с новым sorter pipeline

- **Приоритет:** Low
- **Статус:** OPEN
- **Файлы:** `sorting/sortOperations.gs`, `sorting/sorting.gs`
- **Суть:** в коде остаются `getSortRowKey_()`, `buildSortVisibilityQueues_()`, `restoreSortedRowVisibility_()` и `inspectScenarioBlockOrder_()`; текущий путь `runManualSortOperation_()` использует Resolver/Planner pipeline и не вызывает восстановление через эти helpers.
- **Риск:** будущие изменения могут случайно подключить устаревшую альтернативную логику. Сам факт отсутствия вызова в одном активном пути ещё не доказывает глобальную недоступность функций.
- **Что сделать:** завершить поиск всех ссылок, проверить menu/triggers/custom functions и тестовые/диагностические вызовы. Затем удалить или явно маркировать legacy API.
- **Нужные тесты:** статическая проверка ссылок и регрессия ручной/автоматической сортировки после возможного удаления.

### AUD-004 — Push CI не включает текущую рабочую ветку

- **Приоритет:** Medium
- **Статус:** FIXED — push и pull_request подтверждены на одном HEAD
- **Файл:** `.github/workflows/node-tests.yml`
- **Суть:** прежний push-фильтр перечислял только `chore/organize-repository` и `github-updater`.
- **Исправление:** branch allowlist удалён; workflow запускается на push в любую ветку. `pull_request` trigger сохранён.
- **Проверка:** push run #285 — Success; pull_request run #286 — Success; оба на HEAD `78d748c0f56295c1921dcbfe7753d845221cda23`. Workflow: https://github.com/brusvv/vt_sheets_filters/actions/workflows/node-tests.yml. Это подтверждает оба event triggers на указанном HEAD; текущий workflow YAML также использует Node.js 22.

### AUD-005 — createTriggers() может удалить не принадлежащие ему installable triggers

- **Приоритет:** High
- **Статус:** OPEN
- **Файл:** `core/triggers.gs`, `createTriggers()`
- **Суть:** удаляются все project triggers с handler `onEdit`, `handleEdit`, `rankScroller`, без проверки event source / spreadsheet ID и ownership. После этого создаётся один installable `handleEdit`.
- **Риск:** setup может затронуть триггеры других сценариев/таблиц в том же Apps Script project. Если создание нового триггера после удаления завершится ошибкой, прежняя конфигурация уже потеряна.
- **Что сделать:** определить ownership policy, фильтровать только принадлежащие модулю триггеры, проверить target spreadsheet и предусмотреть безопасный порядок замены/проверку результата.
- **Тесты:** чужой trigger с совпадающим handler, другой spreadsheet, ошибка create после удаления, повторная установка, exactly-one managed trigger.
- **Доказательство:** source inspection; live acceptance не выполнялась.

### AUD-006 — GitHub Updater может перезаписать пользовательский Apps Script файл с совпадающим basename

- **Приоритет:** High
- **Статус:** OPEN
- **Файл:** `core/githubUpdater.gs`, `previewGitHubUpdate()`, `githubUpdaterApplyFilesAtomically_()`
- **Суть:** проверка `githubUpdaterAssertUniqueAppsScriptNames_()` выявляет совпадения только между файлами удалённого managed tree. Затем Preview строит `localByName` по всем локальным Apps Script-файлам и считает любой совпавший basename обычным UPDATE/UNCHANGED, не проверяя, что локальный файл принадлежит предыдущей установке updater.
- **Риск:** пользовательский файл, например локальный `triggers.gs`, не связанный с managed manifest, будет включён в обновление вместо сохранения. В `githubUpdaterApplyFilesAtomically_()` запись `merged[parsed.name]` заменит содержимое одноимённого файла.
- **Что сделать:** сравнивать remote managed basenames с локальными файлами, подтверждёнными предыдущим install manifest; при конфликте с неуправляемым файлом останавливать Preview/Install и сообщать точное имя конфликта.
- **Нужные тесты:** локальный unmanaged basename collision; managed file from previous manifest; сохранение custom scripts без конфликтов; проверка, что конфликт блокирует запись до backup/write.
- **Доказательство:** source inspection Preview → apply; отдельного теста на collision с локальным unmanaged file нет.

### AUD-007 — duplicateScenario() оставляет частично изменённый лист при ошибке посреди операции

- **Приоритет:** Medium
- **Статус:** OPEN
- **Файл:** `scenarios/scenarioOperations.gs`, `duplicateScenario()`; `scenarios/scenarios.gs`, `extendCategoryMerges()`
- **Суть:** операция сначала вставляет строку, затем последовательно копирует диапазоны, проверки данных, высоту строки и изменяет объединения категорий. Ошибка на любом последующем шаге выбрасывается наружу, но компенсационного удаления вставленной строки/восстановления объединений нет. Внутренний `catch` только фиксирует ошибку и повторно её выбрасывает.
- **Риск:** сбой после `insertRowAfter()` может оставить пустую или частично скопированную строку. Сбой после `breakApart()` в `extendCategoryMerges()` может оставить категорию разъединённой.
- **Что сделать:** определить безопасную стратегию восстановления: предварительный снимок необходимых значений/форматов/валидаций/объединений и rollback либо поэтапный компенсирующий сценарий с явной диагностикой неполного восстановления.
- **Нужные тесты:** fault injection после insert, каждого copyTo, setRowHeight, breakApart и merge; проверка исходного состояния после rollback; явное сообщение, если rollback сам завершился ошибкой.
- **Доказательство:** source inspection; в текущем списке tests нет отдельного scenarioOperations fault-injection suite.

### AUD-008 — GitHub Updater performs an N+1 Apps Script Projects API read for unchanged files

- **Приоритет:** Medium
- **Статус:** OPEN
- **Файл:** `core/githubUpdater.gs`, `installPreviewedGitHubUpdate()`, `githubUpdaterGetExistingSource_()`
- **Суть:** при сборке массива `installed` каждый элемент с действием `UNCHANGED` вызывает `githubUpdaterGetExistingSource_()`. Эта функция каждый раз заново вызывает `githubUpdaterGetLocalFiles_()`, которая делает полный GET `projects/{scriptId}/content`.
- **Риск:** при большом числе неизменённых .gs-файлов одна установка повторно загружает весь проект много раз. Это увеличивает время, сетевые вызовы и вероятность упереться в Apps Script execution/API quotas.
- **Что сделать:** прочитать локальный проект один раз после захвата lock и построить Map по имени файла; использовать её для всех unchanged-файлов. Перед записью сохранить текущий preflight read в одном месте, не размножая запросы.
- **Нужные тесты:** несколько unchanged-файлов должны вызывать один Projects API GET; missing unchanged file должен блокировать update до `projects.updateContent`.
- **Доказательство:** source inspection; тесты updater сейчас проверяют отдельные helper-функции, но не количество Projects API reads в полном install path.

### AUD-009 — Пользовательская сортировка полностью заблокирована до live round-trip staging transfer

- **Приоритет:** High (функциональный блокер)
- **Статус:** NEEDS_LIVE_TEST
- **Файлы:** `config/config.gs`, `sorting/sorting.gs`, `sorting/sortOperations.gs`, `sorting/visibleSortTransfer.gs`
- **Суть:** `CONFIG.visibleSortTransferEnabled` установлен в `false`. При таком значении `sortScenarioBlocksDetailed_()` возвращает `TRANSFER_NOT_VERIFIED` вместо применения рассчитанного плана, а `runManualSortOperation_()` показывает toast: `Sorting not applied: full C:L staging transfer has not passed real Google Sheets round-trip verification.` Поэтому для пользователя ручная сортировка фактически не работает: план может быть рассчитан, но данные не перемещаются.
- **Подтверждение:** поведение совпадает с предоставленным пользователем скриншотом; проверено по текущим значениям конфигурации и веткам обработки `TRANSFER_NOT_VERIFIED` в исходном коде.
- **Важно:** fail-closed gate является намеренной защитой от неподтверждённого переноса, а не доказательством ошибки Planner/Resolver. Нельзя устранять симптом простым включением флага без приёмки.
- **Что сделать:** выполнить полный round-trip на отдельной disposable-копии Google Spreadsheet: проверить перенос C:L, формул, значений, заметок, Data Validation, Rich Text и форматирования; проверить скрытые строки и восстановление staging после ошибок. После успешной приёмки включить feature flag и проверить ручную и автоматическую сортировку в реальной таблице.
- **Критерий закрытия:** round-trip acceptance пройден и задокументирован; `visibleSortTransferEnabled` включён только после этого; пользователь подтверждает, что сортировка реально применяется.
- **Нужные тесты:** тест, подтверждающий блокировку при выключенном флаге; integration acceptance с настоящим Google Sheets API; успешная сортировка и post-write snapshot verification; fault injection до/после записи и проверка восстановления.

### AUD-010 — saveManualHiddenRows() принимает потенциально устаревший FilterState после сокращения/перестройки листа

- **Приоритет:** Medium
- **Статус:** OPEN — требуется регрессионный тест и уточнение контракта актуальности
- **Файл:** `filtering/manualState.gs`, `saveManualHiddenRows()`
- **Суть:** функция проверяет только `savedLastRow < lastRow`. Если сохранённый FilterState длиннее текущего листа (`savedLastRow > lastRow`), он принимается. При удалении строк из середины или иной структурной перестройке первые N значений старой маски уже не обязательно соответствуют текущим строкам, но функция использует их по прежним индексам для решения, какие физически скрытые строки исключить из ManualState.
- **Сценарий:** FilterState сохранён для старого порядка строк; пользователь удаляет/перемещает строки и до повторного применения фильтров вызывает Save ManualState. При этом старый LastRow больше текущего lastRow, поэтому проверка проходит, а старые позиции маски применяются к новому порядку записей. Возможны пропуск реально вручную скрытой строки или ошибочное сохранение строки, которая фактически скрыта фильтром.
- **Риск:** некорректная запись ручных исключений; последующие фильтрации могут скрывать/показывать не те записи, поскольку ManualState привязан к ключам C:L, но решение о том, какие строки записывать, принято по устаревшей позиционной маске.
- **Что сделать:** определить проверяемый критерий свежести FilterState (например, fingerprint/версия структуры и snapshot строк, а не только LastRow); при сомнении блокировать Save и требовать повторного Apply Filters. Не считать `savedLastRow >= lastRow` достаточным подтверждением актуальности.
- **Нужные тесты:** старый LastRow больше текущего после удаления строк; удаление строк из середины с изменением порядка; вставка/перемещение строк; проверка, что Save не меняет ManualState при stale FilterState; успешный Save после повторного Apply Filters.
- **Доказательство:** source inspection: manualState.gs сравнивает только нижнюю границу LastRow и читает FilterState по текущим индексам; тестового сценария stale FilterState с savedLastRow > lastRow в filterStateGolden/Energy Mask integration suite не обнаружено. Требуется воспроизводящий regression test.

### AUD-011 — custom function energy() зависит от активного листа и скрытого диапазона J2:…

- **Приоритет:** Medium
- **Статус:** OPEN — подтвердить фактическое использование формул и проверить в Google Sheets
- **Файл:** core/customFunctions.gs, energy(score, requirements)
- **Суть:** функция получает requirements аргументом, но ранговые значения читает отдельно через SpreadsheetApp.getActiveSpreadsheet().getActiveSheet().getRange(2, 10, 1, reqs.length). Следовательно, результат зависит от UI active sheet, а не от листа/диапазона, однозначно заданного аргументами формулы. Диапазон J2:… также не объявлен среди аргументов custom function.
- **Риск:** при вызове формулы на нескольких листах или при смене активного листа функция может использовать ранговую шкалу не того листа. Изменение ячеек J2:… не является явной зависимостью формулы; пересчёт при их изменении нельзя надёжно гарантировать по графу зависимостей формулы.
- **Что сделать:** проверить реальные формулы, использующие energy(), и определить требуемую модель. Предпочтительно передавать диапазон рангов явным аргументом (например, energy(score, requirements, rankValues)) либо передавать однозначный sheet/range input согласно ограничениям custom functions; не опираться на getActiveSheet().
- **Нужные тесты:** несколько листов с разными J2:…; изменение переданного rank range вызывает пересчёт; смена active sheet не меняет результат для неизменных аргументов; пустой/одноэлементный/несортированный requirements range; длины requirements и rankValues должны совпадать.
- **Доказательство:** source inspection; README проекта прямо описывает чтение из активного листа. В tests/getRank.boundaries.test.cjs проверяется getRank(), но тестов для energy() не обнаружено. Наличие фактических формул с energy() в пользовательской книге ещё не проверено.

### AUD-012 — Read-only JSON audit выполняет RPC-вызов для каждой строки и каждого столбца

- **Приоритет:** Medium
- **Статус:** OPEN — требуется замер на большой книге
- **Файл:** `performance/jsonAudit.gs`, `auditExportSheet_()`
- **Суть:** для каждой строки до `lastRow` отдельно вызывается `sheet.getRowHeight(row)`, а для каждого столбца до `lastColumn` — `sheet.getColumnWidth(column)`. Это до `lastRow + lastColumn` отдельных обращений к Spreadsheet service на каждый лист, сверх массового чтения значений, формул, форматов, заметок, Rich Text и validation.
- **Сценарий:** экспорт книги с десятками тысяч строк и большим количеством листов может потратить существенное время только на сбор высот/ширин, а затем превысить лимит выполнения Apps Script или завершиться неполным экспортом.
- **Риск:** диагностический экспорт может быть непригоден для больших таблиц и не завершиться; это особенно неприятно, поскольку функция создаёт JSON-файл только после формирования полного payload.
- **Что сделать:** измерить экспорт на контрольных размерах (например, 1k/10k/50k строк и нескольких листах); рассмотреть получение размеров одним Sheets API batchGet/одним Advanced Sheets API запросом на лист, либо добавить опцию исключения геометрии строк/столбцов и явный лимит экспорта.
- **Нужные тесты:** тест подсчёта вызовов getRowHeight/getColumnWidth; тест режима без геометрии; acceptance по времени/размеру JSON на большой disposable-книге; проверка, что при превышении лимита пользователь получает явную ошибку, а не файл с частичными данными.
- **Доказательство:** source inspection: вызовы находятся внутри двух `Array.from` callbacks, выполняющихся по одному разу для каждой строки/колонки. Реальный timeout пока не воспроизведён; приоритет Medium до замера.

## Области, требующие продолжения аудита

| Область | Текущий результат | Следующая проверка |
|---|---|---|
| Config | Подтверждённых дефектов пока нет | Проверить дефолты, feature flags, конфликтующие параметры |
| Core | AUD-005, AUD-006, AUD-008, AUD-011 | Trigger ownership; updater ownership/API efficiency; custom function active-sheet dependency; Lock lifecycle tests |
| Filtering | AUD-001, AUD-010 | Возобновляемость миграции; свежесть FilterState при сохранении ManualState после структурных изменений |
| Performance | AUD-002, AUD-012 | Полнота JSON snapshot, корректность метрик и масштабируемость read-only экспорта |
| Rank Scroller | Подтверждённых дефектов пока нет | Порядок вызовов, окна рангов, кэш и конкурентные изменения |
| Scenarios | AUD-007 | Сценарные блоки, fault recovery дублирования, вставка/удаление строк |
| Sorting | AUD-003 (legacy helpers); planner/resolver статически проверены, нового подтверждённого дефекта не найдено | Google Sheets round-trip, physical row visibility, locale/collation parity, legacy references |
| Bootstrap | Подтверждённых дефектов пока нет | Согласованность bootstrap с текущей конфигурацией и API |
| Tests | Покрытие неравномерно; gaps AUD-001…AUD-011 | Миграции, serializer, trigger ownership, updater collision/API call count, scenario fault injection, Lock lifecycle, energy() dependencies |

## Проверки и ограничения

- На предыдущем этапе зафиксирован успешный Node CI: 254/254 теста на commit `427801452f377a795e54bc39a9a0305cf7844341`. Это не является проверкой текущего состояния после каждого последующего документационного коммита.
- На момент базового commit `8cf70af` live-приёмка в Google Sheets не выполнялась.
- В конфигурации выключены `CONFIG.visibleSortTransferEnabled`, `CONFIG.resolverBatchVisibilityEnabled` и `CONFIG.energyMask.enabled`; их включение требует отдельной приёмки.
- Статический поиск по именам функций не доказывает неиспользуемость: Apps Script может вызывать функции через меню, триггеры, custom functions, строки/имена или внешние интеграции.

## История аудита

| Дата | Изменение |
|---|---|
| 2026-12-01 | Зафиксированы AUD-001…AUD-004; созданы локальные BUGS.md в папках проекта. |
| 2026-12-01 | Исправлен push trigger CI; подтверждён AUD-005 в createTriggers() при продолжении аудита core. |
| 2026-12-01 | Продолжен аудит Updater и Scenario Operations; добавлены AUD-006 и AUD-007. |
| 2026-12-01 | Проверен install loop Updater; добавлен AUD-008 по повторным Projects API reads. |
| 2026-12-01 | Проверены Visible Sort Resolver/Planner/Transfer и тесты; подтверждён безопасный fail-closed toast, новых дефектов алгоритма пока не подтверждено. Live Google Sheets round-trip остаётся обязательным gate. |

### AUD-013 — multi-cell edit in Options can run full filter refresh twice

- **Приоритет:** Low
- **Статус:** OPEN
- **Файл:** `core/triggers.gs`, `handleEdit(e)`, ветки `AUTO SORT` и `HIDE EMPTY SCORES`.
- **Суть:** флаги `autoSortChanged` и `hideEmptyScoresChanged` вычисляются независимо. Если пользователь вставляет/изменяет диапазон, пересекающий одновременно `Options!A6` и `Options!A7`, обработчик последовательно вызывает `refreshAllFiltersAndRanks()` и `refreshAllFiltersOnly()`. Обе операции проходят по всем трём игровым листам; первая уже применяет актуальные значения Options, поэтому второй полный проход повторяет фильтрацию без необходимости.
- **Последствие:** лишние Spreadsheet service calls и увеличение времени обработки одного edit event; дополнительная последовательность операций усложняет диагностику трассировки. По исходнику не доказано повреждение данных.
- **Рекомендация:** агрегировать изменения Options в один план действий: один проход фильтрации по всем листам, AutoSort включать/пропускать по текущему значению A6, Rank Scroller запускать при необходимости.
- **Тест:** эмулировать edit range `A6:A7`; ожидать один вызов all-sheet filter pipeline и один Rank Scroller run, без повторного `applyFilters` для тех же листов.


### AUD-014 — Ограниченный transfer ledger может забыть незавершённую операцию

- **Приоритет:** Medium
- **Статус:** OPEN — защитный риск при будущем включении transfer
- **Файл:** `sorting/visibleSortTransfer.gs`, `writeVisibleSortTransferLedger_()`, `cleanupPreviousVisibleSortStages_()`
- **Суть:** ledger ограничен последними 40 записями через `next.slice(-VISIBLE_SORT_TRANSFER_LEDGER_LIMIT_)`. При этом `cleanupPreviousVisibleSortStages_()` намеренно сохраняет операции со статусами `WRITE_ATTEMPTED`, `WRITE_UNKNOWN` и `VERIFY_FAILED`, поскольку их staging нужен для ручного восстановления. Но последующие записи ledger также обрезают массив до последних 40 без приоритета для unresolved-операций.
- **Сценарий:** операция завершилась с неизвестным результатом записи или ошибкой post-write verification; затем в книге произошло более 40 других операций сортировки. Старый unresolved entry может выпасть из ledger. Если пользователь позже снова получит идентичный входной snapshot и тот же deterministic operation ID, проверка `DUPLICATE_TRANSFER_OPERATION_BLOCKED` уже не найдёт прежнюю запись и не сработает.
- **Риск:** replay guard имеет ограниченный срок жизни и не гарантирует блокировку повторного запуска всех операций, которые ранее завершились в неопределённом состоянии. Сейчас риск не активен в пользовательском потоке, поскольку `CONFIG.visibleSortTransferEnabled = false`; он становится значимым только после включения transfer.
- **Что сделать:** не удалять unresolved-записи при compaction. Разделить ledger на bounded history для завершённых/безопасно прерванных операций и отдельный набор unresolved операций, либо блокировать новые операции, если лимит достигнут и есть unresolved entries.
- **Нужные тесты:** заполнить ledger более чем 40 операциями после `WRITE_UNKNOWN` и после `VERIFY_FAILED`; подтвердить, что unresolved operation ID остаётся заблокированным; проверить очистку `COMPLETE` и `ABORTED_BEFORE_WRITE` без удаления unresolved entries.
- **Доказательство:** source inspection двух функций; в `tests/visibleSort.transfer.test.cjs` есть тест повторного запуска после `COMPLETE`, но не проверка сохранности unresolved-записей при превышении лимита.


### AUD-015 — GitHub Updater menu points to an undefined bootstrap guide handler

- **Приоритет:** Medium
- **Статус:** OPEN — решение согласовано на уровне проектирования; runtime-реализация ещё не выполнена
- **Файл:** `core/githubUpdater.gs`, `onOpenGitHubUpdater_()`, menu item `First Install / Bootstrap Guide`.
- **Суть дефекта:** меню регистрирует строковый callback `showGitHubBootstrapGuide`, но AST inventory по всем 35 `.gs`-файлам не находит глобального определения с таким именем. Поиск по репозиторию также не обнаружил реализацию. Отдельный `bootstrap/VT_RANK_BOOTSTRAP.gs` содержит самостоятельный bootstrap для нового Apps Script-проекта и не определяет этот callback.
- **Последствие:** выбор пункта меню `First Install / Bootstrap Guide` вызывает отсутствующую функцию; пользователь не может открыть заявленную инструкцию из меню.

#### Исторический замысел пункта меню (уточнение от автора реализации)

Первоначально пункт задумывался как справочная инструкция по первоначальной установке VT Rank Tracker через standalone Bootstrap. При разработке GitHub Updater вызов `showGitHubBootstrapGuide` был оставлен в меню, но сама функция не была реализована. Автор подтвердил, что это недосмотр, а не намеренная ссылка на функцию standalone Bootstrap.

Планировавшееся содержание справки:

1. **Подготовка Google Cloud:** включить Google Apps Script API и Google Drive API; проверить привязку Apps Script к проекту GCP.
2. **Первоначальная установка:** открыть standalone Bootstrap, запустить установку, выдать необходимые разрешения, дождаться создания файлов проекта и резервной копии.
3. **Настройка GitHub Updater:** создать Fine-grained PAT с `Contents: Read-only` для `brusvv/vt_sheets_filters`; сохранить токен через меню GitHub Token; выбрать нужную ветку.
4. **Дальнейшие обновления:** Check for Updates, What's New, Install Update; перед установкой создаётся резервная копия.
5. **Восстановление:** расположение резервных копий, восстановление проекта через Apps Script API и действия при ошибке установки.

Это описание фиксирует предполагаемое содержание будущего guide, а не подтверждает текущую реализацию каждого шага. Перед публикацией инструкции команды, разрешения, API scopes, backup/restore flow и поддерживаемые варианты установки необходимо сверить с актуальным кодом Bootstrap и Updater.

#### Предлагаемое решение

Предпочтительный вариант, предложенный автором и принятый как направление реализации:

- Полную инструкцию хранить отдельно от runtime-кода: `docs/GITHUB_UPDATER.md` или `docs/BOOTSTRAP_GUIDE.md`. Предпочтительно выбрать один канонический документ, чтобы не поддерживать две конкурирующие инструкции.
- Реализовать компактную глобальную функцию `showGitHubBootstrapGuide()` в managed source set (отдельный файл в `core/`), которая показывает краткие шаги и ссылку на полную документацию.
- Справочный handler не должен запускать установку, менять настройки, запрашивать/сохранять PAT или вызывать Bootstrap. Он только отображает инструкцию.
- Не дублировать установочную логику standalone Bootstrap в managed проекте.
- В инструкции явно разделить первоначальную установку и последующие обновления через GitHub Updater; учитывать поддерживаемые архитектуры/варианты установки и не описывать неподдерживаемые пути.
- Указывать проверенные способы открытия документации из Apps Script UI. Ссылка должна вести на реальный документ/репозиторий и быть проверена при реализации.

#### Критерии закрытия

1. Каноническая Markdown-инструкция проверена по текущему коду Bootstrap/Updater: API enablement, GCP binding, разрешения, PAT scope/repository restriction, branch selection, backup, update и restore.
2. `showGitHubBootstrapGuide()` существует как глобальная функция в managed source set и безопасно отображает краткую справку со ссылкой на документ.
3. Пункт меню не выполняет никаких установочных или изменяющих действий.
4. Callback inventory подтверждает, что все статические callbacks меню разрешаются в глобальные функции.
5. Node tests проверяют наличие callback и поведение guide handler через mocks; live test в копии Google Spreadsheet подтверждает открытие справки из меню.
6. Runtime-реализация выполняется отдельным согласованным этапом; текущее документирование AUD-015 само по себе не закрывает дефект.

- **Нужные тесты:** общий callback registry test для всех статических `addItem()` callbacks; отрицательный тест неизвестного handler; тест `showGitHubBootstrapGuide()` на отображение справки без вызова Bootstrap/Updater mutation; live Sheets click test.
- **Доказательство:** source inspection `core/githubUpdater.gs`, AST inventory всех `.gs`-файлов и repository search; автор подтвердил причину пропуска и первоначальный замысел; live Sheets click test не выполнялся.


### AUD-016 — Expression-rooted member calls are misclassified as DYNAMIC in the dependency graph

- **Приоритет:** Medium — точность архитектурного анализа и всех производных графов
- **Статус:** IMPLEMENTATION COMPLETE; GENERATED ARTIFACTS SYNCHRONIZED AND CI-VERIFIED on PR #21 HEAD `3bc0bbe` (2026-12-04). Clean-checkout regeneration, deterministic output, Mermaid validation, graph regression, and committed-tree equality all pass. The committed snapshot is 1,310 nodes / 2,916 edges (1,993 `MEMBER_CALL`, 3 `DYNAMIC`).
- **Компоненты:** `tools/ast-inventory.cjs`, `tools/graph-generator.cjs`, `analysis/graph.json`, Mermaid и HTML-визуализатор
- **Суть:** `staticCallMemberPath()` распознаёт member-call цепочки, заканчивающиеся на корневом `Identifier`. Если receiver начинается с выражения (`CallExpression`, `NewExpression`, RegExp literal и т. п.), helper возвращает `null`, после чего вызов записывается в `dynamicCalls`. При этом имя метода может быть известно статически.
- **Примеры:** `/^[a-f0-9]{40}$/i.test(...)`, `new Date().toISOString()`, `PropertiesService.getScriptProperties().getProperty(...)`, chained `.filter(...).map(...)`.
- **Последствие:** часть связей получает вводящий в заблуждение тип/label `DYNAMIC`. Это искажает интерпретацию типов связей, фильтры, статистику и визуализации. Это не доказывает ошибку выполнения Apps Script и не означает, что метод является функцией проекта или известным API.
- **Ожидаемое исправление:** классифицировать вызовы с известным статическим именем метода как `MEMBER_CALL` независимо от формы receiver; сохранять исходное выражение и source coordinates; оставлять `DYNAMIC` для действительно вычисляемых/неизвестных callee. Не угадывать receiver identity и цель динамической диспетчеризации.
- **Проверки:** positive AST/graph fixtures для RegExp, `new`, call-result receiver и chained calls; negative fixtures для `object[methodName]()`; deterministic graph build, source-site uniqueness, graph freshness/regression, Mermaid validation и browser suite.
- **Граница:** tooling-only. Не менять Apps Script runtime files в рамках устранения AUD-016.
- **Связанные документы:** [рабочий план, C.4](./VT_RANK_TRACKER_WORK_PLAN.md#c4--ast-graph-semantics-and-interactive-graph-readability-2026-12-03), [план выполнения A0, §10.7](./A0_DEPENDENCY_GRAPH_AND_COUPLING_REGISTER.md#107-ast-graph-semantics-follow-up-and-execution-order-2026-12-03), [AST inventory](./A1_AST_INVENTORY.md#expression-rooted-member-call-classification-gap-2026-12-03).


### AUD-017 — Graph freshness check was masked by regeneration in CI

- **Приоритет:** High — доверие к проверкам и актуальности архитектурной документации
- **Статус:** FIXED AND VERIFIED on PR #21 HEAD `3bc0bbe` (2026-12-04); generated artifacts match the committed tree.
- **Компонент:** `.github/workflows/node-tests.yml`
- **Суть:** workflow выполнял `npm run graph:build` до `npm run graph:check`. Поскольку build перезаписывал `analysis/graph.json` и Mermaid-файлы в рабочем каталоге, последующий check сравнивал генерацию с самой собой, а не с committed tree. Поэтому CI мог быть зелёным при устаревших закоммиченных артефактах.
- **Подтверждение:** на HEAD `dea133d` workflow заново сгенерировал graph с 1,310 узлами / 2,916 рёбрами (1,993 `MEMBER_CALL`, 3 `DYNAMIC`), тогда как committed `analysis/graph.json` содержал 1,367 узлов / 2,916 рёбер (1,699 `MEMBER_CALL`, 297 `DYNAMIC`). `git diff --exit-code -- analysis/graph.json docs/graphs/` завершился с ошибкой после успешного `graph:check`.
- **Исправление:** workflow теперь загружает regenerated artifacts как Actions artifact и отдельно сравнивает generated working tree с committed files через `git diff --exit-code`. Это превращает drift в явный CI failure и сохраняет ZIP для review.
- **Проверка закрытия:** на чистом checkout `graph:build`, `graph:check`, Mermaid validation и `git diff --exit-code -- analysis/graph.json docs/graphs/` завершились успешно на обоих событиях (push и pull_request). Generated artifact ZIP также загружен для review. Синхронизация подтверждена; ручная замена из ZIP не требуется.
- **Критерий закрытия выполнен:** clean checkout проходит генерацию, Mermaid validation, deterministic check и committed-tree diff без изменений.



### Dependency graph tooling — latest exact-head verification (2026-12-04)

AUD-016 and AUD-017 remain closed as documented above. Their generated-graph/tooling guarantees were re-exercised on PR #21 HEAD `2474e25fbe8d469951f0c819e52feafd088d0728`:
- Push and pull_request Node workflows both passed (runs `47313856939` and `47313865633`).
- AST inventory, deterministic graph regeneration, Mermaid rendering, graph regression, and committed-tree equality all passed.
- The committed graph remains 1,310 nodes / 2,916 edges.

This is a reaffirmation of the existing fixes, not a new source-level audit finding. No Apps Script runtime `.gs` files were changed by the graph prototype work.
