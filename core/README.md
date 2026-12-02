# core/

## Назначение

Общая инфраструктура проекта: пользовательские функции Google Sheets, единая блокировка ScriptLock, маршрутизация событий, меню, общие операции и вспомогательные функции работы с таблицей.

## Файлы

| Файл | Ответственность |
|---|---|
| `customFunctions.gs` | Функции, вызываемые из формул Google Sheets |
| `lock.gs` | Централизованный ScriptLock и его диагностика |
| `operations.gs` | Общие обёртки Performance Tracer для операций |
| `triggers.gs` | Меню, onEdit-маршрутизация, установка installable trigger |
| `utils.gs` | Выбор рабочего листа, чтение Options и общие helpers |

## Функции

### Пользовательские функции — `customFunctions.gs`

- `energy(score, requirements)` — перевод Score в Energy по переданным порогам и ранговым значениям активного листа.
- `interpolate(...)` — линейная интерполяция между двумя точками.
- `getRank(energy, userScores, energyRequirements, scoreThresholds, headers, showCompleteRank, sourceLabel)` — определение ранга и признака Complete; проверяет согласованность входных массивов и пишет диагностический лог.
- `matchColor(...)` — выбор цвета по диапазону Energy.
- `showNextRank(value, rankRange)` — возвращает первый порог, строго превышающий значение, либо последний порог, если все пройдены.

Эти функции являются глобальными custom functions. Изменение сигнатуры или результата может повлиять на формулы в книге.

### Блокировки — `lock.gs`

- `lockPerfSafe_(diagnosticCall)` — не позволяет сбою диагностики нарушить жизненный цикл блокировки.
- `withProjectLock(callback, parentTrace)` — выполняет callback под ScriptLock, измеряет ожидание/выполнение/освобождение, сохраняет исходную ошибку и освобождает lock.

### Операции — `operations.gs`

- `operationPerfStep_(trace, label, startedAt, metadata)`
- `operationPerfEnd_(trace, status, error)`

Это адаптеры общего уровня; реализация Performance Tracer находится в `performance/perf.gs`.

### GitHub Updater — `githubUpdater.gs`

- `onOpenGitHubUpdater_()` — добавляет меню обновления в таблицу.
- `configureGitHubUpdaterToken()`, `showGitHubUpdaterTokenStatus()`, `removeGitHubUpdaterToken()` — управление необязательным GitHub token.
- `selectGitHubUpdaterBranch()`, `githubUpdaterGetSelectedBranch_()` — выбор и чтение выбранной ветки.
- `checkGitHubUpdaterUpdates()` — проверка наличия обновлений.
- `previewGitHubUpdate()` — построение и сохранение плана обновления без записи исходников.
- `installPreviewedGitHubUpdate()` — подтверждённая установка сохранённого preview.
- `showGitHubUpdaterStatus()` — отображение состояния updater.
- Внутренние API helpers: `githubUpdaterBuildGitHubHeaders_`, `githubUpdaterFetchJson_`, `githubUpdaterFetchRaw_`, `githubUpdaterGetToken_`, `githubUpdaterManagedTree_`, `githubUpdaterGetManagedChanges_`, `githubUpdaterAssertUniqueAppsScriptNames_`, `githubUpdaterIsManagedPath_`, `githubUpdaterGetLocalFiles_`, `githubUpdaterGetExistingSource_`, `githubUpdaterCreateBackup_`, `githubUpdaterGetBackupFolder_`, `githubUpdaterPruneBackups_`, `githubUpdaterApplyFilesAtomically_`, `githubUpdaterParsePath_`, `githubUpdaterVerifyInstalled_`, `githubUpdaterGitBlobSha_`, `githubUpdaterSha256_`.

Updater управляет только managed source directories, сверяет Git tree/commit, проверяет уникальность имён после flattening директорий Apps Script, создаёт Drive backup и проверяет установленный проект read-back. Он не мигрирует саму таблицу и не заменяет bootstrap для первого запуска. Ограничения и точная процедура описаны в `docs/GITHUB_UPDATER.md`.

### Триггеры — `triggers.gs`

- `noopMenuSpacer_()` — технический обработчик пункта-разделителя меню.
- `onOpen()` — строит меню фильтров, сортировки и Rank Scroller; вызывает интеграцию GitHub Updater.
- `rankEditIntersects_(e, a1Notation)` — определяет пересечение edit-range с A1-диапазоном.
- `handleEdit(e)` — классифицирует изменения RankReqs, Options и игровых листов, затем направляет их в фильтры, сортировку и/или Rank Scroller.
- `createTriggers()` — удаляет управляемые старые триггеры и создаёт installable onEdit для `handleEdit`.

### Общие утилиты — `utils.gs`

- `getTargetSheet(sheetName, spreadsheet)` — выбирает и проверяет один из игровых листов.
- `logFilterTiming(label, startedAt)` — пишет длительность этапа фильтрации.
- `rangeIntersectsCell(range, a1Notation)` — проверяет пересечение диапазона с ячейкой.
- `getRankScrollerOptions_(spreadsheet)` — одним чтением получает параметры Options A5:A11 и возвращает совместимый массив из пяти элементов.

## Основные маршруты событий

- Изменение RankReqs в настроенном диапазоне помечает все листы Rank Scroller dirty и запускает синхронизацию.
- Изменение Options маршрутизируется отдельно для AutoSort, Hide Empty Scores, ManualState Sync и параметров Rank Scroller.
- Изменение I1/J1 и данных игровых строк классифицируется отдельно; итоговый путь может обновлять фильтры и Rank Scroller.
- Изменения, не относящиеся к поддерживаемым диапазонам, игнорируются.

Точная матрица маршрутов определяется текущим кодом `handleEdit`; при её изменении синхронно обновлять тесты и `docs/TEST_LOG.md`.

## Межмодульные зависимости

- `CONFIG`, `RANK_TRACKED_SHEETS`, координатные helpers — `config/`.
- Lock wrappers — `withProjectLock` используется фильтрацией, сортировкой и Rank Scroller.
- Диагностика — `triggerPerf*` из `performance/perf.gs`.
- `handleEdit` вызывает API фильтрации, сортировки и Rank Scroller.
- `onOpen` вызывает `onOpenGitHubUpdater_()`; реализация GitHub Updater должна оставаться доступной в полном Apps Script-проекте, даже если её источник находится вне перечисленных файлов этой папки.

## Риски и проверки

- Изменение custom function может затронуть десятки формул и требует проверки граничных значений и размеров входных массивов.
- `energy()` и `getRank()` используют разные наборы входов и решают разные задачи; не объединять их без отдельной спецификации.
- `handleEdit` — центральная точка маршрутизации: проверять одиночные ячейки, многоклеточные paste, диапазоны пересечений и отсутствие лишнего запуска.
- ScriptLock сериализует сотрудничающие выполнения скрипта, но не блокирует ручное редактирование пользователем.
- Node mocks не заменяют проверку installable trigger и поведения в живой Google Sheets.
