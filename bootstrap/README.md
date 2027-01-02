# bootstrap/

## Назначение

Standalone bootstrap для первоначальной установки VT Rank Tracker в новый container-bound Apps Script project. Это отдельный установщик, а не обычный модуль runtime-проекта и не замена GitHub Updater для уже существующей установки.

## Файл

| Файл | Ответственность |
|---|---|
| `VT_RANK_BOOTSTRAP.gs` | Проверка проекта и ветки, получение исходников из GitHub, создание резервной копии и установка/проверка файлов |

## Точки входа и функции

- `vtRankTrackerBootstrap()` — единственная пользовательская точка входа bootstrap.
- `vtRankBootstrapInspectExistingFiles_(files)` — анализ текущего содержимого проекта перед изменениями.
- `vtRankBootstrapValidateBranch_(branch)` — проверка выбранной ветки.
- `vtRankBootstrapSelectSourceFiles_(entries)` и `vtRankBootstrapAssertRequiredFiles_(files)` — отбор и проверка обязательных исходников.
- `vtRankBootstrapDownloadAndVerify_(commit, entries)` — загрузка и проверка исходников.
- `vtRankBootstrapGetProjectContent_(scriptId)`, `vtRankBootstrapUpdateProjectContent_(scriptId, files)` — чтение и обновление Apps Script project content.
- `vtRankBootstrapCreateAndVerifyBackup_(content, scriptId)` — создание и проверка backup.
- `vtRankBootstrapFingerprint_(files)`, `vtRankBootstrapVerifyInstalled_(files, expected)` — контроль состава и результата установки.
- `vtRankBootstrapGitBlobSha_(source)`, `vtRankBootstrapSha256_(source)` — проверка целостности.
- `vtRankBootstrapFetchJson_(path)` — вспомогательный GitHub API fetch.

## Порядок работы

Bootstrap следует запускать только после создания отдельного нового Apps Script project и проверки требуемых разрешений. Он инспектирует существующее содержимое, проверяет целевую ветку и обязательные файлы, загружает исходники и проверяет результат установки. Перед обновлением создаётся backup; результат должен пройти fingerprint/verification.

Точные параметры ветки, commit и API-запросов задаются кодом bootstrap. Не подменять их предположениями из этого README; перед запуском сверять актуальный исходник и инструкцию `docs/GITHUB_UPDATER.md`.

## Безопасность

- Не запускать на рабочем Apps Script project без отдельной резервной копии и подтверждённого плана восстановления.
- Не вставлять в репозиторий реальные Script ID, OAuth tokens или секреты.
- Не считать успешную загрузку файлов достаточной: проверять fingerprint установленного набора.
- Не использовать bootstrap для обычного обновления уже установленной книги; для этого предусмотрен GitHub Updater Preview → confirmed install.
- Не включать feature flags Energy Mask или Visible Sort Transfer в рамках установки без прохождения их собственных acceptance gates.

## Проверки и ограничения

Проверять пустой проект, проект с существующими файлами, неподдерживаемую ветку, отсутствие обязательного файла, ошибку GitHub API, ошибку backup, неполное обновление и mismatch fingerprint. Установщик использует Apps Script API и GitHub API; Node mocks не подтверждают права доступа, реальные API scopes и восстановление в живом Apps Script. Использовать disposable project для интеграционных проверок.
