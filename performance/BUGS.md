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
