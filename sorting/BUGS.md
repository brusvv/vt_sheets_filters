# Баглист: sorting

Связанный реестр: [docs/CODE_AUDIT.md](../docs/CODE_AUDIT.md).

## AUD-003 — Legacy helpers восстановления видимости остаются рядом с новым pipeline

- **Приоритет:** Low
- **Статус:** OPEN
- **Файлы:** `sortOperations.gs`, `sorting.gs`
- **Функции:** `getSortRowKey_()`, `buildSortVisibilityQueues_()`, `restoreSortedRowVisibility_()`, `inspectScenarioBlockOrder_()`
- **Описание:** текущий `runManualSortOperation_()` использует Resolver/Planner pipeline, но перечисленные helpers не входят в этот активный путь. Полная неиспользуемость пока не доказана.
- **Ожидаемое поведение:** одна ясно обозначенная реализация сортировки; legacy-код либо удалён после проверки всех точек входа, либо документирован как намеренно сохранённый.
- **Проверки:** поиск вызовов во всём проекте, меню, триггеры, custom functions, тесты; регрессия ручной и автоматической сортировки.
- **Источник:** [общий реестр](../docs/CODE_AUDIT.md).


## Проверка сортировки — 2026-12-01

- **Результат:** в проверенных `sortVisibility.gs`, `visibleSortPlan.gs`, `sorting.gs` и `visibleSortTransfer.gs` нового подтверждённого дефекта алгоритма не найдено.
- **Resolver:** отклоняет несогласованность FilterState/ManualState/физической видимости и внешние filter-hidden строки; не пытается автоматически чинить состояние перед сортировкой.
- **Planner:** тестируются скрытые строки в начале/середине/конце блока, несколько видимых островков, границы сценариев, дубликаты, стабильность равных ключей, пустые Score и невалидные Score/Dots. Скрытые физические позиции не используются как source/destination.
- **Transfer:** перед записью проверяет staging source и output, повторно валидирует свежий контекст, затем делает одну batch-запись и сравнивает полный C:L snapshot. При неизвестном результате записи сохраняет staging для ручного восстановления.
- **Скриншот:** сообщение `Sorting not applied: full C:L staging transfer has not passed real Google Sheets round-trip verification.` соответствует намеренному fail-closed поведению при `CONFIG.visibleSortTransferEnabled = false`; это не свидетельство поломки сортировки и не должно обходиться включением флага.
- **Ограничение:** Node mocks не подтверждают поведение настоящего Google Sheets API, в частности перенос формул, форматирования, data validation, rich text и точное поведение row metadata. Нужен disposable-workbook acceptance.
- **Открытые вопросы:** AUD-003 (legacy helpers); дополнительно проверить parity Dots A-Z с сортировкой Google Sheets для реальных значений и ручное скрытие строки, которая одновременно исключается фильтром.
- **Функциональный блокер AUD-009:** ручная сортировка сейчас не применяется, потому что `CONFIG.visibleSortTransferEnabled = false`. Рассчитанный план отклоняется со статусом `TRANSFER_NOT_VERIFIED`, пользователь получает toast о непроверенном C:L round-trip. Это намеренный fail-closed gate, но для пользователя функция сортировки недоступна до live-приёмки. Не включать флаг без disposable-workbook проверки.

## Что проверять дальше

- Сохранение соответствия строк и всех столбцов C:L при перемещении.
- Стабильность порядка одинаковых значений и дубликатов.
- Разделение физически скрытых, скрытых фильтром и вручную скрытых строк.
- Поведение при изменении листа между чтением snapshot и применением плана.
- Полнота staging round-trip и условия безопасного включения transfer feature flag.
- Обработку пустых блоков и строк вне сценарных блоков.


## AUD-009 — Сортировка не применяется до подтверждения staging round-trip

- **Приоритет:** High (функциональный блокер)
- **Статус:** NEEDS_LIVE_TEST
- **Файлы:** `config/config.gs`, `sorting/sorting.gs`, `sorting/sortOperations.gs`, `sorting/visibleSortTransfer.gs`
- **Наблюдаемое поведение:** пользователь нажимает сортировку, но строки не перемещаются; появляется toast `Sorting not applied: full C:L staging transfer has not passed real Google Sheets round-trip verification.`
- **Причина:** `CONFIG.visibleSortTransferEnabled` равен `false`; `sortScenarioBlocksDetailed_()` возвращает `TRANSFER_NOT_VERIFIED`, а операция завершается без записи данных.
- **Классификация:** защитный gate работает намеренно, но сортировка для пользователя функционально недоступна. Ошибка Planner/Resolver этим сообщением не доказана.
- **Решение:** провести live round-trip на отдельной копии таблицы, проверить целостность C:L и сценарии восстановления, затем включить флаг и выполнить пользовательскую приёмку. Не обходить gate простым изменением boolean.
- **Критерий закрытия:** документированная live-приёмка пройдена, флаг включён после проверки, ручная и автоматическая сортировка реально применяются.


## AUD-014 — Transfer ledger может вытеснить unresolved operation

- **Приоритет:** Medium
- **Статус:** OPEN (риск при включении transfer)
- **Файлы:** `visibleSortTransfer.gs`, `tests/visibleSort.transfer.test.cjs`
- **Причина:** ledger всегда обрезается до последних 40 записей. Незавершённые `WRITE_UNKNOWN` / `VERIFY_FAILED` намеренно не удаляются функцией cleanup, но могут быть вытеснены следующими вызовами записи ledger.
- **Последствие:** после вытеснения старый deterministic operation ID перестаёт защищаться от replay guard.
- **Исправление:** сохранять unresolved-записи отдельно от bounded history; если unresolved entries превышают допустимый предел — fail closed.
- **Тесты:** >40 новых операций после WRITE_UNKNOWN и VERIFY_FAILED; unresolved ID должен оставаться заблокированным.
- **Ограничение:** feature flag сейчас выключен, поэтому это не объясняет текущий пользовательский симптом «сортировка не работает».
