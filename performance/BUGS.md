# Баглист: performance

Связанный реестр: [docs/CODE_AUDIT.md](../docs/CODE_AUDIT.md).

## AUD-002 — Дублирующийся Rich Text serializer и неполный conditional formatting snapshot

- **Приоритет:** Medium
- **Статус:** OPEN
- **Файл:** `jsonAudit.gs`
- **Описание:** `auditRichTextMatrix_()` объявлена дважды; второе объявление перекрывает первое. `auditConditionalRule_()` сохраняет только наличие gradient condition, но не его параметры. Экспорт Boolean rules также не включает все параметры оформления.
- **Ожидаемое поведение:** одна реализация Rich Text serializer и документированная полнота сериализации conditional formatting.
- **Проверки:** Rich Text runs и ссылки; Boolean conditions; gradient conditions; значения/цвета; отсутствие правил.
- **Источник:** [общий реестр](../docs/CODE_AUDIT.md).

## Что проверять дальше

- Корректность измерения длительности и вложенности perf spans.
- Завершение trace при исключениях и ранних возвратах.
- Отсутствие тяжёлых операций логирования в горячих циклах.
- Согласованность JSON snapshot с реальным содержимым Google Sheets.

## AUD-012 — Read-only audit export делает O(rows + columns) отдельных вызовов Spreadsheet service

- **Приоритет:** Medium (до live-замера)
- **Статус:** OPEN
- **Файл:** `jsonAudit.gs`, `auditExportSheet_()`
- В циклах `rows` и `columns` отдельно вызываются `getRowHeight(row)` и `getColumnWidth(column)`. На каждый лист получается до `lastRow + lastColumn` отдельных service-вызовов сверх пакетных чтений диапазонов.
- На больших листах сбор геометрии может стать узким местом и привести к timeout до создания итогового JSON-файла.
- Проверить 1k/10k/50k строк; рассмотреть batchGet Sheets API или опциональное исключение row/column geometry; предусмотреть явный лимит и сообщение об ошибке.
- Нужны тесты количества вызовов, режима без геометрии и live acceptance на большой disposable-книге.
- Подробности: [общий реестр](../docs/CODE_AUDIT.md).

## Performance Tracer — пробелы тестирования

- `tests/performance.tracer.test.cjs` покрывает совместимость wrappers и взаимодействие с Lock Manager, но не тестирует непосредственно `perfMergeIntervals_()`, `perfGetRootIntervals_()` и `perfCalculateStepMetrics_()`.
- Нужны детерминированные тесты вложенных, пересекающихся, одинаковых, нулевых и выходящих за границы trace интервалов; проверка инварианта `exclusiveStepTimeMs + unaccountedTimeMs === durationMs` для валидных интервалов; проверка `totalStepTimeMs`, `overlapTimeMs`, `rootStepTimeMs` и `stepsOutsideTraceCount`.
