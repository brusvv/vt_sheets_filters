# Реестр статического аудита кода

- Ветка: `fix/rank-scroller-next-rank-window`
- Базовый commit аудита: `8cf70af940880b1c702409560ada122322111c15`
- Дата фиксации: 2026-12-01
- Статус: аудит продолжается; документ пополняется по мере проверки.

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
- **Риск:** `getPreviousVisibility()` для листа Novice читает LastRow из B2 и значения видимости из A3:A…, то есть может принять прежнее состояние Intermediate за состояние Novice. Это создаёт неверное восстановление видимости после миграции.
- **Что сделать:** спроектировать безопасную миграцию с явным сбросом/инициализацией блока Novice и очисткой старых метаданных после успешного копирования. Учесть повторный запуск и прерывание между операциями.
- **Нужные тесты:** миграция старой схемы; раздельные состояния Novice/Intermediate; повторный запуск; частично выполненная миграция; сохранность исходных данных при ошибке.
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
- **Статус:** FIXED (push run pending)
- **Файл:** `.github/workflows/node-tests.yml`
- **Суть:** прежний push-фильтр перечислял только `chore/organize-repository` и `github-updater`.
- **Исправление:** branch allowlist удалён; workflow запускается на push в любую ветку. `pull_request` trigger сохранён.
- **Проверка:** обновлённый YAML перечитан; фактический push-run требуется подтвердить после коммита.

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

## Области, требующие продолжения аудита

| Область | Текущий результат | Следующая проверка |
|---|---|---|
| Config | Подтверждённых дефектов пока нет | Проверить дефолты, feature flags, конфликтующие параметры |
| Core | AUD-005, AUD-006, AUD-008 | Lock lifecycle, updater manifest ownership, collision safety and API call efficiency |
| Filtering | AUD-001 | Полные переходы FilterState/ManualState, fallback и очистка |
| Performance | AUD-002 | Полнота JSON snapshot и корректность метрик |
| Rank Scroller | Подтверждённых дефектов пока нет | Порядок вызовов, окна рангов, кэш и конкурентные изменения |
| Scenarios | AUD-007 | Сценарные блоки, fault recovery дублирования, вставка/удаление строк |
| Sorting | AUD-003 | Внешние вызовы legacy helpers, transfer safety, сортировка блоков |
| Bootstrap | Подтверждённых дефектов пока нет | Согласованность bootstrap с текущей конфигурацией и API |
| Tests | Покрытие неравномерно; gaps AUD-005…AUD-008 | Миграции, serializer, trigger ownership, updater collision/API call count, scenario fault injection |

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
