# Баглист: tests

Связанный реестр: [docs/CODE_AUDIT.md](../docs/CODE_AUDIT.md).

## Подтверждённые проблемы

На дату 2026-12-01 отдельный дефект тестового раннера не подтверждён. Зафиксированы пробелы в покрытии, связанные с AUD-001 и AUD-002.

## Пробелы покрытия

- **AUD-001:** нет отдельного теста миграции старой схемы FilterState из A:B в D:E и проверки независимого состояния Novice. Нужен fault injection после записи D1:E2 и во время копирования D3:D…: следующий запуск должен обнаруживать неполный перенос и безопасно завершать/повторять миграцию.
- **AUD-002:** нет специализированных тестов JSON serializer для Rich Text и conditional formatting, включая gradient rules.
- **AUD-003:** нет статической проверки, которая выявляет оставшиеся legacy helpers и их реальные точки использования.
- **AUD-004:** после изменения workflow требуется push-trigger verification на ветке; конфигурация теперь настроена на все ветки.

- **AUD-005:** отсутствуют тесты ownership/scope для `createTriggers()` и сбоя создания триггера после удаления предыдущего.
- **AUD-006:** нет теста конфликта basename между managed remote source и локальным unmanaged Apps Script файлом; такой конфликт может привести к перезаписи пользовательского файла.
- **AUD-007:** нет fault-injection тестов `duplicateScenario()` и восстановления после ошибок `copyTo()`, `breakApart()` и `merge()`.
- **AUD-008:** нет интеграционного теста install loop, который гарантирует один Projects API read для набора unchanged-файлов вместо повторного полного чтения проекта.
- **AUD-011:** нет тестов для custom function `energy()`: зависимость от active sheet и J2:… неявная; проверить несколько листов, пересчёт после изменения ранговой шкалы, смену active sheet, пустой/одноэлементный/несортированный набор порогов и mismatch размеров.
- **Lock Manager:** нет отдельного набора тестов `withProjectLock()`. Нужны проверки timeout, callback success/error, release после acquire, приоритет исходной ошибки над release error, изоляция от ошибок Performance Tracer и владение parentTrace.
- **AUD-010:** нет теста, который проверяет, что `saveManualHiddenRows()` отклоняет stale FilterState при `savedLastRow > lastRow` и после удаления/перестановки строк; проверить, что ManualState остаётся неизменным до повторного Apply Filters.
- **AUD-009:** Node mocks недостаточны для подтверждения C:L staging round-trip. Нужна live-приёмка на disposable Google Spreadsheet с формулами, форматами, Data Validation, Rich Text, заметками, скрытыми строками, post-write snapshot и fault injection; отдельно проверить, что выключенный флаг блокирует перенос, а после успешной приёмки включённый флаг действительно позволяет сортировать.

## Что проверять дальше

- Наличие тестов для каждого публичного entrypoint.
- Ошибочные входные данные, пустые наборы и граничные значения.
- Проверки побочных эффектов и порядка операций.
- Различия между Node mocks и реальным Apps Script runtime.
- Регрессионные тесты для миграций, блокировок и конкурентных изменений.

- **AUD-012:** нет проверки количества `getRowHeight()`/`getColumnWidth()` вызовов в read-only JSON export и live acceptance для больших листов; проверить timeout/явный лимит и вариант без геометрии.
- **Performance Tracer metrics:** нет unit-тестов `perfMergeIntervals_()`, `perfGetRootIntervals_()` и `perfCalculateStepMetrics_()` на вложенные/пересекающиеся/одинаковые/нулевые/out-of-trace интервалы и временные инварианты.

- **AUD-013:** нет теста multi-cell edit в Options, пересекающего A6 и A7. Проверить, что `handleEdit(e)` агрегирует оба изменения и не запускает два полных прохода фильтрации по Novice/Intermediate/Advanced.


- **AUD-014:** нет теста на compaction transfer ledger при более чем 40 записях. Нужно подтвердить, что `WRITE_UNKNOWN` и `VERIFY_FAILED` записи не вытесняются завершёнными операциями и соответствующий operation ID продолжает блокировать replay.


- **AUD-015:** нет проверки соответствия строковых callback-имён из `ui.createMenu().addItem()` глобальным функциям Apps Script. Сейчас `First Install / Bootstrap Guide` ссылается на отсутствующий `showGitHubBootstrapGuide`. Автор подтвердил, что пункт задумывался как справочная инструкция по standalone Bootstrap, но handler не был реализован. После реализации нужны: общий callback registry test с отрицательным тестом неизвестного handler; mock-тест, что `showGitHubBootstrapGuide()` только показывает краткую справку/ссылку и не запускает установку или изменяющие операции; live click test в копии Google Spreadsheet. Содержимое полной инструкции должно быть сверено с актуальными шагами Google Cloud API enablement/GCP binding, Bootstrap, PAT `Contents: Read-only`, обновлениями и backup/restore.
