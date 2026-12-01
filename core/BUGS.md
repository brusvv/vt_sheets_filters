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
