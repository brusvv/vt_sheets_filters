# config/

## Назначение

Единая конфигурация проекта VT Rank Tracker и чистые функции преобразования координат Google Sheets. Модули этой папки не должны выполнять операции чтения/записи таблицы и не должны содержать бизнес-логику фильтрации или прокрутки.

## Файлы

| Файл | Ответственность |
|---|---|
| `config.gs` | Глобальный объект `CONFIG` и список `RANK_TRACKED_SHEETS` |
| `configUtils.gs` | Преобразование номера столбца, A1-адресов и диапазонов |

## API и функции

### `config.gs`

- `CONFIG` — глобальный объект настроек: координаты игровых данных и фильтров, параметры сортировки, Options, Energy Mask, Rank Scroller, триггеры и режим Performance Tracer.
- `RANK_TRACKED_SHEETS` — список игровых листов: Novice, Intermediate, Advanced.

### `configUtils.gs`

| Функция | Назначение |
|---|---|
| `columnToLetter_(column)` | Номер столбца → буквенное обозначение A1 |
| `columnToIndex_(letters)` | Буквенное обозначение → номер столбца |
| `columnLetterToIndex(letter)` | Совместимый wrapper старого имени |
| `getColumnDataRange_(column, firstRow)` | Диапазон столбца от первой строки данных |
| `getCellAddress_(row, column)` | Адрес одной ячейки |
| `getA1Range_(rangeConfig)` | A1-диапазон по объекту с границами строк и столбцов |

## Ключевые настройки CONFIG

- Данные: `firstRow`, `scenarioCol`, `scoreCol`, `dotsCol`, `dataWidth`.
- Фильтры: `dotsFilterCell` (I1), `modeFilterCell` (J1).
- Сортировка: `sortStartCol`, `sortWidth`, offsets Score/Dots и feature flags.
- Energy Mask: `enabled`, `sheets`, версия схемы, имя служебного листа, колонки и статусы.
- Rank Scroller: Energy cell, начало/количество порогов и ключ Script Properties отдельно для каждого уровня.
- Триггеры: диапазоны RankReqs и области, изменения в которых должны запускать Rank Scroller.
- Options и Performance Tracer: адреса настроек и режим по умолчанию.

## Зависимости и контракты

- Все остальные подсистемы читают глобальный `CONFIG`; Apps Script не создаёт из папок модульные области видимости.
- `getColumnDataRange_` по умолчанию использует `CONFIG.firstRow`.
- `getA1Range_` ожидает объект с `firstRow`, `lastRow`, `firstCol`, `lastCol`.
- `RANK_TRACKED_SHEETS` дублирует перечень листов из `CONFIG.rankScroller.sheets`. Это известное дублирование; менять источник истины можно только после поиска всех потребителей и проверки порядка инициализации.

## Ограничения и безопасные изменения

1. Не переименовывать ключи CONFIG без глобального поиска по репозиторию: обращения к объекту разбросаны по всем подсистемам.
2. Не менять номера столбцов, строки и offsets без проверки формул и структуры рабочей книги.
3. Не включать `energyMask.enabled` и не заполнять `energyMask.sheets` до отдельной live-приёмки R5.2.
4. Не включать `visibleSortTransferEnabled` до успешного интеграционного теста на отдельной Google Spreadsheet.
5. Сохранять `columnLetterToIndex` как compatibility wrapper, пока не доказано отсутствие внешних callers.

## Проверки

Чистые преобразования координат следует покрывать unit-тестами: A/Z/AA, некорректные значения, адреса и диапазоны. Проверка конфигурации Rank Scroller находится в `rankscroller/rankScrollerState.gs`. Node-тесты не подтверждают фактическую структуру или именованные диапазоны live-книги.
