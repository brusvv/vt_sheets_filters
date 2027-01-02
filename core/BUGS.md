# Баглист: core

Связанный реестр: [docs/CODE_AUDIT.md](../docs/CODE_AUDIT.md).

## Подтверждённые проблемы

### AUD-005 — createTriggers() удаляет триггеры по имени handler без подтверждения ownership

- **Приоритет:** High
- **Файл:** `triggers.gs`, `createTriggers()`.
- Удаляются все триггеры с handler `onEdit`, `handleEdit`, `rankScroller`, после чего создаётся новый `handleEdit`.
- Это может затронуть чужие installable triggers в том же Apps Script project; ошибка создания после удаления оставляет триггерную конфигурацию частично разрушенной.
- Требуются ownership check, безопасная последовательность замены и тест на сбой создания.

### AUD-006 — Updater может перезаписать локальный unmanaged файл при совпадении basename

- **Приоритет:** High
- **Файлы:** `githubUpdater.gs`, `previewGitHubUpdate()`, `githubUpdaterApplyFilesAtomically_()`.
- Remote basename collision check не сравнивает remote-файлы с локальными пользовательскими файлами вне предыдущего install manifest. Preview принимает одноимённый local file за обычный UPDATE, а apply заменяет запись в merged project content по basename.
- Требуется ownership check по manifest и блокировка конфликтов до записи; добавить тест на custom local `triggers.gs`/другой совпадающий basename.

### AUD-008 — Updater повторно читает полный Apps Script project для каждого unchanged-файла

- **Приоритет:** Medium
- **Файл:** `githubUpdater.gs`, `installPreviewedGitHubUpdate()`, `githubUpdaterGetExistingSource_()`.
- Каждый unchanged-файл вызывает `githubUpdaterGetExistingSource_()`, который заново делает полный `projects/{scriptId}/content` GET. Это N+1 чтение при установке с большим количеством неизменённых файлов.
- Требуется один локальный read + Map по basename; тестировать количество API-вызовов и fail-closed при отсутствии unchanged source.

## Что проверять дальше

- Создание, удаление и повторную установку триггеров.
- Обработку ошибок в onEdit/onOpen и связанных entrypoints.
- Жизненный цикл ScriptLock/DocumentLock и освобождение блокировки при исключениях.
- Поведение при параллельном запуске фильтрации, сортировки и Rank Scroller.
- Custom functions: входные данные, кэш, лимиты времени и побочные эффекты.
- GitHub updater: доверие к источнику, проверка версии, частичная ошибка загрузки и откат.

Отсутствие зарегистрированных проблем не означает завершённый аудит.

### AUD-011 — custom function energy() использует активный лист как скрытый источник данных

- **Приоритет:** Medium
- **Файл:** customFunctions.gs, energy(score, requirements).
- Функция читает ранговую шкалу из J2:… активного листа, хотя этот диапазон не передан аргументом. Результат может зависеть от того, какой лист активен при вычислении; изменение J2:… не является объявленной зависимостью формулы.
- Проверить реальные формулы в книге. Предпочтительно передавать rank values явным аргументом; не использовать getActiveSheet() как источник шкалы.
- Нужны проверки нескольких листов, пересчёта при изменении шкалы, смены active sheet, пустого/одноэлементного/несортированного requirements.

### Пробелы покрытия Lock Manager

- Для withProjectLock() не обнаружено отдельного тестового файла/набора.
- Добавить тесты: waitLock timeout (callback не запускается); callback success/error; releaseLock вызывается ровно один раз после успешного acquire; ошибка release не маскирует исходную ошибку callback; сбой Performance Tracer не мешает release; parentTrace не закрывается внутри Lock Manager.
- В просмотренных цепочках фильтрации, сортировки, сценариев и Rank Scroller повторного захвата ScriptLock внутри callback не обнаружено; live-конкурентная приёмка всё равно остаётся необходимой.

### AUD-013 — multi-cell edit in Options can run full filter refresh twice

- **Приоритет:** Low
- **Статус:** OPEN
- **Файл:** `core/triggers.gs`, `handleEdit(e)`, ветки `AUTO SORT` и `HIDE EMPTY SCORES`.
- **Суть:** флаги `autoSortChanged` и `hideEmptyScoresChanged` вычисляются независимо. Если пользователь вставляет/изменяет диапазон, пересекающий одновременно `Options!A6` и `Options!A7`, обработчик последовательно вызывает `refreshAllFiltersAndRanks()` и `refreshAllFiltersOnly()`. Обе операции проходят по всем трём игровым листам; первая уже применяет актуальные значения Options, поэтому второй полный проход повторяет фильтрацию без необходимости.
- **Последствие:** лишние Spreadsheet service calls и увеличение времени обработки одного edit event; дополнительная последовательность операций усложняет диагностику трассировки. По исходнику не доказано повреждение данных.
- **Рекомендация:** агрегировать изменения Options в один план действий: один проход фильтрации по всем листам, AutoSort включать/пропускать по текущему значению A6, Rank Scroller запускать при необходимости.
- **Тест:** эмулировать edit range `A6:A7`; ожидать один вызов all-sheet filter pipeline и один Rank Scroller run, без повторного `applyFilters` для тех же листов.


### AUD-015 — GitHub Updater menu callback не определён

- **Приоритет:** Medium
- **Статус:** OPEN — проектное решение определено, runtime fix не внесён
- **Файл:** `core/githubUpdater.gs`, `onOpenGitHubUpdater_()`.
- Пункт меню `First Install / Bootstrap Guide` зарегистрирован со строковым callback `showGitHubBootstrapGuide`, но такой глобальной функции нет среди 35 Apps Script `.gs`-файлов репозитория. Standalone `bootstrap/VT_RANK_BOOTSTRAP.gs` не содержит этой функции и не является частью обычного managed source set.
- При выборе пункта меню обработчик не будет найден.
- Автор подтвердил, что пункт задумывался как справочная инструкция по первоначальной установке через standalone Bootstrap; вызов handler остался в меню, но функция не была реализована.

**Согласованное направление исправления:**
- Полная инструкция — в одном каноническом Markdown-документе (`docs/GITHUB_UPDATER.md` либо `docs/BOOTSTRAP_GUIDE.md`).
- Компактный глобальный `showGitHubBootstrapGuide()` — отдельным файлом в `core/`; показывает краткие шаги и ссылку на документацию.
- Handler только справочный: не запускает Bootstrap/Install Update, не меняет настройки и не работает с токеном.
- Инструкция должна покрыть Google Apps Script API и Drive API, GCP binding, standalone Bootstrap и разрешения, Fine-grained PAT (`Contents: Read-only` для `brusvv/vt_sheets_filters`), сохранение токена и выбор ветки, Check for Updates / What's New / Install Update, резервную копию и восстановление через Apps Script API.
- Перед публикацией сверить каждый шаг с текущим кодом; перечисленное выше — заявленный автором замысел guide, а не подтверждение текущего поведения всех шагов.
- Не дублировать установочную логику standalone Bootstrap в managed source.

**Тесты:** общий callback registry должен разрешать каждый статический menu callback; отрицательный тест неизвестного handler; mock-тест guide handler без side effects; live click test в копии Google Spreadsheet.
