# VT Rank Tracker — рабочий план

**Repository:** `brusvv/vt_sheets_filters`  
**Working branch:** `fix/rank-scroller-next-rank-window`  
**Baseline:** `e400f03feb4777aab43b7fac0570fcf4f2441e9f`  
**Updated:** 2026-11-30

Этот документ объединяет две независимые приёмки: фильтрацию модов и последующее влияние фильтрации на Energy / Rank Scroller. Результаты одной задачи не засчитываются как доказательство другой.

Все live-проверки Google Sheets выполняются только в отдельной копии книги. Исходную рабочую таблицу не использовать.

## 1. Задача A — фильтрация модов

### 1.1. Контракт

- `BEST SCORES`: одна лучшая попытка на сценарий.
- `TOP-N`: N наибольших High Score на сценарий.
- `BOTTOM-N`: N наименьших High Score на сценарий.
- Числовой режим N сохраняет прежнюю семантику и не смешивается с BOTTOM-N.
- Группировка и отбор выполняются отдельно для каждого сценария.
- Пустые и нечисловые High Score не участвуют в ранжировании; скрытие пустых строк регулируется существующим `hideEmptyScores`.
- При одинаковом Score применяется детерминированный tie-break по номеру исходной строки по возрастанию.
- Фильтр оставляет строго не более N строк, а не N уникальных значений Score.

### 1.2. Уже подтверждено пользователем

| Проверка | Статус | Примечание |
|---|---|---|
| BOTTOM-2 | PASS | В каждом сценарии остаются два наименьших результата |
| TOP-2 | PASS | Остаются два лучших результата |
| TOP-3 | PASS | Остаются три лучших результата |
| Равенство в TOP | PASS | При равных результатах выбирается более ранняя строка |
| Равные минимумы BOTTOM-2 | PARTIAL | Наблюдавшийся случай корректен; случай трёх одинаковых минимумов ещё не проверен |
| Переключение J1 | PASS | Таблица обновляется |
| Dots вместе с TOP/BOTTOM | DEFERRED | Отдельная UX-задача, не входит в базовую приёмку |

### 1.3. Оставшиеся live-тесты

**A-01 — tie-break на границе BOTTOM-N**

1. В одном тестовом сценарии временно задать четыре High Score в порядке строк: 100, 100, 100, 200.
2. Выбрать BOTTOM-2.
3. Ожидание: видимы ровно первые две строки со Score 100; третья строка со Score 100 и строка 200 скрыты.
4. Переставить тестовые значения между физическими строками и повторить.
5. Ожидание: среди равных значений снова остаются две строки с меньшими номерами строк.
6. Восстановить данные и зафиксировать результат.

**A-02 — меньше N / ровно N / больше N**

1. Проверить сценарий с одной допустимой числовой попыткой при TOP-2 и BOTTOM-2.
2. Проверить сценарий ровно с двумя допустимыми попытками.
3. Проверить сценарий с тремя и более попытками.
4. Если TOP-3/BOTTOM-3 доступны, повторить для N=3.
5. Ожидание: видимы min(N, число допустимых попыток) строк.
6. Восстановить данные.

**A-03 — пустые и нечисловые High Score**

1. Подготовить в тестовом сценарии числовые значения, пустую ячейку и текст в High Score.
2. Проверить TOP-2 и BOTTOM-2.
3. Убедиться, что пустое/текстовое значение не вытесняет числовую попытку из ранжирования.
4. Если можно переключать `hideEmptyScores`, проверить оба состояния.
5. Восстановить данные.

**A-04 — независимость сценариев**

1. Подготовить два сценария с разными наборами результатов.
2. Проверить BOTTOM-2 и TOP-2.
3. Убедиться, что N рассчитывается отдельно внутри каждой группы, а не глобально по листу.
4. Проверить группу, в которой допустимых попыток меньше N.

**A-05 — регрессия режимов**

1. Последовательно переключить BEST SCORES → TOP-2 → BOTTOM-2 → TOP-3 → числовой режим.
2. Проверить результат каждого режима.
3. Убедиться, что не остаётся видимость от предыдущего режима.
4. Проверить Reset Filters.

### 1.4. Автоматизированная регрессия

На точном SHA проверить:

- `getTopN()`: BEST SCORES, TOP-N, числовой режим; BOTTOM-N не должен распознаваться как TOP-N.
- `getBottomN()`: BOTTOM-N возвращает N; остальные режимы — null; невалидные N отклоняются.
- `buildFilterVisibility_()`: TOP сортирует по убыванию, BOTTOM — по возрастанию; tie-break стабилен; отбор раздельный по сценарию.
- Старые вызовы `buildFilterVisibility_()` без аргумента bottomN остаются совместимыми.
- Полный Node.js regression suite запускается и фиксируется вместе с SHA и числом тестов.

### 1.5. Отдельная UX-задача: Dots + TOP/BOTTOM

Пока не менять это поведение в рамках текущей приёмки. Отдельно согласовать, должен ли выбор Dots сбрасывать J1 в нейтральный режим или показывать явное предупреждение.

### 1.6. Критерии завершения A

A-01–A-05 пройдены или помечены BLOCKED/NOT APPLICABLE с причиной; Node suite запущен на зафиксированном SHA; прежние режимы не регрессировали; тестовые данные восстановлены.

---

## 2. Задача B — Energy и Rank Scroller

### 2.1. Разделение ответственности

- Фильтр определяет, какие строки считаются допустимыми в FilterState.
- Формулы Energy выбирают лучшую попытку среди строк, которые формула считает допустимыми, затем агрегируют Energy сценариев и групп.
- `getRank` сопоставляет Energy с ранговыми порогами.
- Rank Scroller использует Energy и пороги для позиционирования окна колонок.

Поэтому изменение видимых строк само по себе ещё не доказывает корректность Energy. Необходимо отдельно сверить FilterState, формулы Energy, Rank и окно Rank Scroller.

### 2.2. Уже проверено

На Intermediate при Energy=630, Rank Tiers=TRUE проверены следующие параметры:

| Columns Behind | Columns Ahead | Ожидаемое окно | Статус |
|---:|---:|---|---|
| 2 | 1 | S:V | PASS |
| 0 | 1 | U:V | PASS |
| 1 | 1 | T:V | PASS |
| 3 | 1 | R:V | PASS |

Также пользователь наблюдал обновление таблицы после переключения J1. Это не заменяет отдельную контролируемую проверку пересчёта Energy после изменения High Score.

### 2.3. Live-тесты Energy

Все тесты выполнять на копии Intermediate. До принятия формул Novice/Advanced не считать их проверенными.

**B-01 — контрольная точка без изменений**

1. Записать M2 (Energy), D1 (Rank), видимое окно Rank Scroller.
2. Сохранить формулу M2 и формулы групповых Energy-ячеек.
3. Выполнить штатное обновление без изменения данных.
4. Ожидание: M2, D1 и окно не меняются.
5. Повторить обновление и проверить отсутствие побочных изменений.

**B-02 — изменение High Score**

1. Выбрать сценарий с двумя или более допустимыми попытками.
2. Записать Score каждой попытки и исходные Energy.
3. Изменить лучшую попытку так, чтобы другая попытка стала лучшей допустимой.
4. Выполнить штатное обновление фильтров/рангов.
5. Проверить выбранную формулой попытку, Energy сценария, Energy группы, M2 и D1.
6. Вернуть исходный Score и проверить восстановление результатов.

**B-03 — влияние режима фильтрации на Energy**

1. Установить Dots в All/пустое состояние, чтобы Dots не ограничивал выборку.
2. Записать M2, D1, окно Rank Scroller и набор допустимых строк.
3. Выбрать TOP-2; дождаться обновления и записать FilterState, M2, D1 и окно.
4. Выбрать BOTTOM-2; повторить фиксацию.
5. Сверить строки, отмеченные допустимыми в FilterState, с теми строками, которые реально использует формула Energy.
6. Проверить, что M2 пересчитался по актуальному FilterState, D1 соответствует M2, а Rank Scroller использует новое значение.
7. Вернуть исходный режим.

**Важная семантика:** если формула Energy выбирает MAX Score среди строк с FilterState=TRUE, то при BOTTOM-2 она выберет более высокий Score из двух оставленных минимальных попыток. Это ожидаемое следствие текущей формулы, но его нужно подтвердить в живой таблице, а не предполагать по одному скриншоту.

**B-04 — исключение лучшей попытки**

1. Исключить лучшую попытку сценария штатным фильтром.
2. Проверить, что следующая допустимая попытка становится кандидатом формулы.
3. Проверить Energy сценария, группы, M2 и D1.
4. Снять фильтр и проверить возврат прежнего результата.

**B-05 — пустой сценарий и пустая подгруппа**

1. Исключить все допустимые попытки одного сценария, оставив другие сценарии группы.
2. Проверить, что пустой сценарий получает предусмотренное формулой значение и не обнуляет группу, если в ней есть другие валидные результаты.
3. Затем исключить все допустимые попытки всей подгруппы.
4. Проверить поведение групповой формулы и M2 при нулевом значении / ошибке HARMEAN.
5. Проверить D1 и Rank Scroller при Energy=0 / Unranked.
6. Восстановить данные.

**B-06 — переход через порог ранга**

1. Подготовить Energy ниже порога и точно на/выше порога.
2. Проверить D1 до и после перехода.
3. Проверить позиционирование Rank Scroller относительно нового ранга и следующего порога.
4. Повторить на границе подранга и на границе целого ранга.
5. Восстановить данные.

**B-07 — изоляция листов**

1. Зафиксировать Energy, Rank и окно Novice, Intermediate, Advanced.
2. Изменить данные только на Intermediate и выполнить обновление.
3. Убедиться, что другие листы не изменились.
4. Не подключённые или неготовые уровни помечать BLOCKED, не PASS.

### 2.4. Live-тесты Rank Scroller

**B-08 — Columns Behind / Ahead**

1. Повторить уже проверенные четыре комбинации на стабильном Energy.
2. Дополнительно проверить начало и конец диапазона рангов.
3. Проверить ограничение окна доступными колонками.
4. Проверить пустые/некорректные настройки и предусмотренный fallback.

**B-09 — Rank Tiers**

1. При Rank Tiers=TRUE проверить окно по подрангам.
2. Переключить Rank Tiers=FALSE и проверить окно по целым рангам.
3. Вернуть TRUE и убедиться, что подранги восстановились.

**B-10 — триггеры**

1. Изменить High Score и проверить маршрут обновления.
2. Изменить J1 и проверить маршрут обновления.
3. Изменить Columns Behind/Ahead.
4. Сверить порядок: обновление фильтра/рангов → Rank Scroller.
5. Проверить, что нерелевантные изменения не запускают лишнюю работу.

**B-11 — границы и Unranked**

1. Проверить Energy ниже первого порога.
2. Проверить точное значение первого порога.
3. Проверить границы подрангов и целых рангов.
4. Проверить последний порог и Energy выше максимума.
5. Проверить Energy=0 / Unranked.
6. Убедиться, что Scroller не обращается к несуществующим колонкам.

### 2.5. Граница Energy Mask R5

Проверки FilterState, ManualState, STALE/OK, Resolver, LockService, rollback и миграций остаются отдельными задачами R5. Node/mock-тесты не являются доказательством поведения реальной Google Sheets или LockService.

До отдельного принятия R5:
- `energyMask.enabled` остаётся false;
- миграции не выполнять на основной книге;
- для каждого листа сохранять отдельный live acceptance;
- Rank Scroller не должен считать старое или невалидное Energy актуальным.

### 2.6. Критерии завершения B

Подтверждён пересчёт Energy после изменения High Score и режима; D1 соответствует M2; Rank Scroller использует актуальный Energy; проверены пороги, подранги, Unranked, границы окна и изоляция листов; все live-тесты выполнены в копии книги.

---

## 3. Статус на 2026-11-30

### Задача A

- BOTTOM-2, TOP-2 и TOP-3 проверены пользователем.
- Tie-break для равных результатов TOP проверен.
- Tie-break для трёх одинаковых минимальных значений в BOTTOM-2 — NOT RUN.
- Dots + TOP/BOTTOM — DEFERRED.
- Полный Node.js regression suite на текущем HEAD должен быть подтверждён отдельно.

### Задача B

- Четыре комбинации Columns Behind/Ahead на Intermediate — PASS.
- Реакция на переключение J1 наблюдалась.
- Контролируемый тест связи FilterState → Energy → Rank → Rank Scroller — NOT RUN.
- B-01–B-11 остаются планом приёмки, кроме явно отмеченных PASS.

## 4. Правила отчётности

Каждому тесту присваивать один статус: `NOT RUN`, `PASS`, `FAIL`, `BLOCKED` или `DEFERRED`.

Для каждого результата фиксировать:
- дату и лист;
- исходные и тестовые значения;
- выбранный режим фильтрации;
- наблюдаемые строки и FilterState;
- Energy M2 и Rank D1;
- видимое окно Rank Scroller;
- скриншот или журнал, если доступны.

Скриншот подтверждает только видимое поведение конкретного сценария. Он не заменяет проверку формул, FilterState, кода или автоматизированного набора.

---

## 5. Задача C — архитектурный аудит и автоматическое построение Dependency Graph

Эта задача дополняет приёмку фильтрации и цепочки Energy / Rank Scroller. Она не заменяет live acceptance и не является разрешением на runtime-рефакторинг.

### 5.1. Текущий результат A0

- Создана ручная архитектурная карта в `docs/A0_DEPENDENCY_GRAPH_AND_COUPLING_REGISTER.md`.
- Зафиксированы основные entrypoints, execution paths, shared state и связи между подсистемами.
- Отдельно отражены меню Sheets, installable triggers, AutoSort и взаимодействие FilterState / ManualState / физической видимости.
- Карта является проверяемой документацией, но пока не генерируется из полного AST и не гарантирует обнаружение всех динамических связей Apps Script.

### 5.2. План автоматизации

**A1 — AST Inventory (следующий этап)**

Построить статический инвентарь на зафиксированном Git SHA:
- определения глобальных функций и переменных во всех `.gs`-файлах;
- прямые вызовы функций и межфайловые зависимости;
- дублирующиеся глобальные определения;
- неразрешённые вызовы и динамические вызовы;
- strongly connected components (циклы прямых вызовов);
- публичные entrypoints и их тестовое покрытие;
- строковые callbacks меню и installable triggers;
- custom functions, вызываемые из формул, насколько это можно извлечь из доступных исходников и fixtures;
- обращения к CONFIG и feature flags.

Использовать JavaScript AST parser вместо регулярных выражений. Предварительный выбор — `acorn` с закреплённой версией как `devDependency`: CI уже использует Node.js 22, а репозиторий не имеет `package.json` и production dependency graph. Добавление parser dependency должно сопровождаться `package.json` и lockfile; текущий `node --test tests/*.test.cjs` оставить без изменений. Парсить `.gs` как script с явно зафиксированным `ecmaVersion`; при синтаксической ошибке останавливать inventory, а не выдавать частичный граф. Анализатор должен учитывать, что Apps Script объединяет `.gs`-файлы в глобальное пространство имён: каталоги не создают module isolation, а суффикс `_` не является механизмом приватности.

**A2 — Graph Generator**

На основе инвентаря генерировать:
- `graph.json` — машиночитаемые узлы и рёбра с типом связи, источником и confidence;
- Mermaid-графы по подсистемам и основным execution paths;
- coupling register;
- отчёт о дубликатах, циклах, unresolved references и entrypoints без тестов.

Типы связей как минимум: `CALL`, `CALLBACK`, `READS`, `WRITES`, `CONFIG`, `TESTS`, `DYNAMIC`. Не смешивать прямые вызовы с косвенными зависимостями и чтением/записью состояния.

**A3 — CI Integration**

Добавить команды:
- `npm run graph:build` — пересоздать артефакты;
- `npm run graph:check` — проверить актуальность сгенерированных файлов;
- `npm run graph:report` — вывести диагностический отчёт.

Подключить `graph:check` к PR workflow. CI должен обнаруживать устаревшие артефакты, новые циклы и новые неразрешённые ссылки. Новые предупреждения не должны автоматически считаться дефектами без классификации.

### 5.3. Ограничения и правила доказательности

Статический анализ не всегда может восстановить:
- вызовы из формул пользовательской Google Sheets, если формулы не представлены в репозитории;
- внешние вызовы Apps Script API;
- динамически сформированные имена функций;
- runtime-поведение триггеров и интеграций.

Такие зависимости заносить в отдельный реестр external / unresolved entrypoints. Не объявлять функцию неиспользуемой только потому, что AST не нашёл её вызов. Не удалять и не переименовывать символы автоматически.

### 5.4. Критерии завершения C

- A1 построен на конкретном SHA, результаты воспроизводимы.
- A0 сопоставлен с AST-инвентарём; все расхождения объяснены.
- A2 генерирует JSON и Mermaid без ручного редактирования сгенерированных блоков.
- Проверены дубликаты, циклы, callback registry и unresolved references.
- A3 проверяет актуальность графа на PR.
- Ограничения статического анализа и внешние entrypoints документированы.
- Runtime-файлы не изменяются в рамках этой задачи.

**Статус на 2026-12-02:** A0 — выполнен как ручная архитектурная карта. A1 — начальная реализация выполнена: добавлены `package.json`, lockfile с `acorn@8.15.0`, `tools/ast-inventory.cjs`, CI parse/inventory step и `docs/A1_AST_INVENTORY.md`. Первичный прогон на commit `b0a23b58e6114da0a58983aae4ca7fd8bb1a3c30`: 35 `.gs` разобраны; 261 global definition record / 260 unique names; 1,091 direct identifier calls, 662 name-matched calls, 429 unresolved identifier calls (не классифицированы, не считать дефектами), 1 dynamic call, 19 string callbacks, 0 SCC cycles. Подтверждены duplicate `auditRichTextMatrix_` (AUD-002) и отсутствующий menu handler `showGitHubBootstrapGuide` (AUD-015). CI #297 Success: 254/254 tests + AST inventory. A1 остаётся незавершённой: четыре unit tests анализатора добавлены и прошли в CI #309 (258/258); первичная проверка статических строковых callbacks уже выявляет AUD-015. Scope-aware resolution и первичная классификация завершены и прошли CI #343: 261/261 тестов; CI #349 расширил edge-case coverage до 263/263. 81 локально затенённый вызов выделен отдельно, 348 вызовов отнесены к 11 известным JavaScript globals, unclassified Identifier calls — 0. Далее — дополнительные edge cases resolver, registry Apps Script globals/services, расширение callback registry на function-expression/arrow callbacks и иные APIs, улучшение function ownership и сопоставление A0 с AST. Callback registry расширен и прошёл CI #356: 264/264; обнаружено 18 menu registrations, 1 installable trigger (`handleEdit`) и 1 simple trigger (`onOpen`), AUD-015 остаётся видимым unresolved menu target. Атрибуция анонимных функций улучшена и прошла CI #359: 265/265; покрыты function expressions/arrow functions, присвоенные переменным, callback-свойства объектов и inline callbacks. Текущие 348 вызовов классифицированы как 11 известных JavaScript globals; unclassified Identifier calls — 0. Первоначальные 429 unresolved calls распределены: 81 local-shadowed + 348 известных JavaScript globals. Неизвестных прямых Identifier calls в текущем снимке — 0; это не покрывает MemberExpression и dynamic calls. A2 начат: `tools/graph-generator.cjs` формирует типизированные JSON-узлы/рёбра и Mermaid по подсистемам. CI #364 успешно собрал 423 nodes / 901 edges (CALL 662, CALLBACK 20, CONFIG 218, DYNAMIC 1), 269/269 тестов; генерация и check прошли в runner. Сгенерированные `analysis/graph.json` и `docs/GENERATED_DEPENDENCY_GRAPH.md` зафиксированы в репозитории. Workflow переведён на check-only: `graph:check` сравнивает committed outputs с пересчитанными данными и должен выявлять drift. Следующий шаг A2 — добавить MemberExpression/API edges и сопоставить A0 execution paths; затем завершить A3 порогами регрессии по новым циклам и unresolved callbacks. `READS`/`WRITES` пока не выводятся без явной модели state/data-flow. Runtime-код Apps Script не менялся.

## A2.1 — Mermaid output portability (2026-12-02)

**Implementation status: completed and CI-verified on 2026-12-02 (source-site build run `46818610636`).**

The previous Markdown generator emitted one large Mermaid diagram per subsystem. The `core` subsystem alone contained 511 outgoing edges, which exceeded the text-size limit of some Mermaid renderers and caused errors such as `Maximum text size in diagram exceeded`.

The generator now:
- groups edges by the subsystem of their source node, so member-expression targets appear beside their callers rather than as one isolated mega-diagram;
- splits each subsystem into deterministic Mermaid chunks, capped at 16 edges, 28 nodes, and 2,400 characters per diagram;
- shortens long display labels only; the complete labels, source metadata, confidence, and relationships remain in `analysis/graph.json`;
- coalesces identical graph relationships from the same recorded source location, preserving their multiplicity in `occurrences` and displaying it on the edge;
- encodes parser-sensitive characters in Mermaid labels as HTML entities instead of relying on backslash-escaped quotes;
- emits a compact portable Markdown summary for hosts that do not render Mermaid fences;
- uses a deterministic 128-bit suffix for Mermaid node IDs.

Current graph snapshot: 1,367 JSON nodes and 2,916 source-site-distinct edges (including 11 READS and 9 WRITES edges), rendered as 300 bounded Mermaid diagrams across 9 source subsystems. The `core` subsystem is split into 54 parts. The largest diagram is 2,399 characters. The graph reports 0 duplicate edges and 0 coalesced occurrences. The member-expression target nodes remain visible in their callers' diagrams.

**Renderer compatibility note:** Markdown itself does not standardize Mermaid rendering. GitHub and Confluence installations with Mermaid support can render the diagrams; hosts without Mermaid support will show code fences and should use the portable summary or `analysis/graph.json`. Mermaid implementations also differ in parser limits and label escaping; the reduced chunk size and entity-escaped labels address the observed failures, but a host without Mermaid support still cannot render diagrams.

### A2.2 — Preserve source-site identity

**Implementation status: completed and CI-verified on 2026-12-02.**

The AST inventory now records zero-based source column plus Acorn `start` / `end` offsets for direct calls, member calls, dynamic calls, callback registrations, and CONFIG member accesses. Graph edges retain these coordinates; dynamic-call node IDs include file, line, column, start and end offsets so nested calls sharing a start position cannot collapse into one node.

Regression fixture: `filtering/energyMask.gs:204` contains two calls to `isEmptyCellValue_`. They are now represented as separate edges:
- column 6, offsets 5718–5749;
- column 41, offsets 5753–5783.

The earlier 53 repeated edge occurrences across 37 line-only groups are now differentiated by source coordinates. Current graph diagnostics report 0 duplicate edges and 0 coalesced occurrences. Exact duplicate graph records are still safely coalesced with an explicit multiplicity field as a defensive fallback, but no such groups exist in the current snapshot.

### A2.3 — Remaining A2/A3 work

**Completed on 2026-12-02:** A0 ↔ A2 execution-path reconciliation, callback-owner correction, first explicit data-flow model, and A3 CI regression gates. See [A0 reconciliation](./A0_DEPENDENCY_GRAPH_AND_COUPLING_REGISTER.md#106-a2-graph-reconciliation-2026-12-02), `tools/data-contracts.cjs`, and `analysis/graph-regression-baseline.json`.

Ongoing maintenance:
1. Expand the curated `READS`/`WRITES` registry only when new resource accessors have direct source evidence; do not infer edges from function names.
2. Keep external Apps Script services, formula entrypoints, dynamic dispatch limitations, branch predicates and live workbook behavior explicit.
3. Keep runtime Apps Script files unchanged during this static-analysis work.

### A3.1 — CI regression gates (2026-12-02)

**Implementation status: completed and CI-verified on HEAD `e80e867cba58ac6602f6fe654a258d5bc446565c` (run `46821625236`).**

The PR workflow now runs:
- `npm test`;
- `npm run inventory:ast`;
- `npm run graph:check` to detect stale generated `graph.json` / Mermaid artifacts;
- `npm run graph:regression` to compare current diagnostics with `analysis/graph-regression-baseline.json`;
- `npm run graph:report`.

The regression baseline allows:
- 0 direct-Identifier call-graph cycles;
- 0 unresolved direct-Identifier calls;
- 0 duplicate graph node IDs;
- 0 duplicate graph edges;
- 0 coalesced edge groups;
- one explicitly allowlisted unresolved menu callback: `showGitHubBootstrapGuide` in `core/githubUpdater.gs` (AUD-015).

A new unresolved callback not on the allowlist fails CI. The checker also has unit tests proving that a newly introduced direct-call cycle, unresolved callback, duplicate edge or coalesced edge group is rejected. Resolving AUD-015 does not fail CI; the allowlist is a ceiling for known debt, not a requirement to preserve the defect.

Current A2 graph: 1,367 nodes and 2,916 edges (CALL 662, CALLBACK 20, CONFIG 218, DYNAMIC 297, MEMBER_CALL 1,699, READS 11, WRITES 9). Five explicit data resources are modeled in `tools/data-contracts.cjs`. Current diagnostics remain within baseline: 0 duplicate node IDs, 0 duplicate edges, 0 coalesced groups, 0 direct-call cycles, 0 unresolved Identifier calls and 1 allowlisted unresolved callback. Mermaid output contains 300 bounded diagrams with a maximum size of 2,399 characters.

**Runtime Apps Script source remains unchanged.**


---

## C.4 — AST graph semantics and interactive graph readability (2026-12-03)

**Priority decision: analyzer/generator correctness before further full-graph visualization work.**

### Finding

A review of `tools/ast-inventory.cjs` and the generated `analysis/graph.json`, prompted by `core — diagram 26/56`, found that `staticCallMemberPath()` only resolves member-call chains rooted in an `Identifier`. Calls whose callee is rooted in another expression can therefore fall through to `dynamicCalls`, even when the member name is statically known. Examples include:

- `/^[a-f0-9]{40}$/i.test(...)`;
- `new Date().toISOString()`;
- `PropertiesService.getScriptProperties().getProperty(...)`;
- `previousManifest.files.filter(...)` and chained calls such as `.map(...)`.

This makes some current `DYNAMIC` labels semantically misleading. It is an analyzer/generator classification issue, not an Apps Script runtime defect. Preserve the distinction between an unknown/dynamic callee and a statically identifiable member call whose receiver is an expression.

### C.4.1 — Correctness work (do first)

1. Extend AST callee analysis to recognize statically named member calls over expression receivers, including `CallExpression`, `NewExpression`, `Literal/RegExp` and chained member/call expressions.
2. Keep truly computed/unknown callees in `DYNAMIC`; do not force a target when the method/property cannot be determined.
3. Preserve the full source expression, method name, receiver expression/path where available, and exact source coordinates (`file`, `line`, `column`, `start`, `end`).
4. Update `tools/graph-generator.cjs` so graph edge types and labels distinguish `MEMBER_CALL` from genuinely `DYNAMIC` calls.
5. Add focused AST and graph-generator fixtures for the examples above, plus negative cases such as `object[methodName]()` and unknown computed callees.
6. Regenerate `analysis/graph.json`, Mermaid artifacts, and the interactive graph data; review metric changes and ensure no source-site collisions or duplicate edges.
7. Run unit, AST inventory, graph freshness, graph regression, Mermaid validation, and browser tests on the exact commit.

**Acceptance:** known member methods in the fixtures no longer appear as `DYNAMIC`; genuinely dynamic cases remain dynamic; exact source locations are retained; graph artifacts are deterministic; all CI checks pass. No Apps Script runtime source changes.

### C.4.2 — Visualization work (after C.4.1)

**Product decision confirmed by the user (2026-12-03): provide two first-class viewing modes. The hierarchical explorer must not replace or silently simplify the full graph.**

#### Mode A — Architecture explorer (default)

Progressive navigation through the project hierarchy:

1. **Subsystem overview:** compact subsystem cards/nodes, aggregate cross-subsystem dependencies, and useful counts.
2. **Subsystem → files:** show files within the selected subsystem and dependencies between files.
3. **File → functions/call sites:** expand a file to inspect its functions, call sites, and direct dependencies.
4. **Function/API detail:** focus a selected function and inspect incoming/outgoing calls, member/API targets, configuration and data references.

Keep surrounding subsystems/files as compact context where practical. Back navigation must preserve the user's place in the hierarchy. Search should locate a node at any depth and navigate to it.

#### Mode B — Full graph

A separate first-class mode exposes the **entire generated graph**, not a sampled or hierarchy-only approximation:

1. Include every node and edge from the selected analysis/graph.json snapshot, including low-level member-expression/API targets and all edge types.
2. Do not silently omit, merge away, or hide nodes/edges merely to improve readability. Explicit user filters may hide edge types; grouping/collapse may change presentation but must not alter underlying graph membership.
3. Support two presentation options: a unified network (no visible group containers) and grouped presentation (subsystem/file containers). Grouping must be switchable.
4. Provide search, pan/zoom, fit-all, minimap, edge-type filters with counts, node details, incoming/outgoing highlighting, and source navigation.
5. Use semantic zoom: compact labels at overview scale and full labels/details when zoomed in. The full graph may be visually dense at fit-all scale; this is acceptable provided the complete graph remains present and explorable.
6. Never allow node cards to overlap. If the graph cannot fit legibly, expand the canvas, increase spacing, or rely on zoom/scroll; do not solve density by dropping graph data. Route edges to reduce avoidable crossings and keep them from obscuring labels where feasible.

#### Shared layout and interaction requirements

- Use a measured, collision-aware layout that accounts for actual node dimensions and label lengths, not only center coordinates.
- Evaluate ELK.js (layered/compound layout) for hierarchical grouping, spacing, and edge routing; select based on browser tests and readability rather than adopting it blindly.
- Keep edge semantics visually distinct: CALL, MEMBER_CALL, CALLBACK, CONFIG, READS, WRITES, and DYNAMIC. Legend and filter counts must match the loaded graph.
- Preserve exact source-site metadata and GitHub source links at every level.
- Keep the two modes independently useful; the architecture explorer is the recommended starting point, while Full graph remains available at all times.

**Acceptance criteria**

- Architecture explorer supports subsystem → file → function/call-site → member/API detail navigation.
- Full graph renders 100% of nodes and edges in the selected graph snapshot; automated tests compare rendered graph data against the source JSON, not only node totals.
- Unified and grouped full-graph presentations are both available and switching between them does not change graph membership.
- Automated layout checks detect node-rectangle collisions at all supported layout levels; browser tests cover dense labels, pan/zoom, fit-all, minimap, search, filters, and source navigation.
- Edge filters/counts and node/edge totals match the loaded graph.
- Dense full-graph fit-all may have small labels, but no overlapping node cards; zooming reveals readable labels and details.
- No Apps Script runtime source changes.

### C.4.3 — Ordering rationale

The AST/generator fix is first because incorrect edge types contaminate every downstream representation: JSON, Mermaid, HTML, counts, filters, and architectural interpretation. Layout improvements cannot compensate for incorrect semantics. Visualization work follows after the graph data contract is trustworthy.

### Status

- C.4.1: **ACCEPTED — CI verified on `b4e17f8945700ea8c77d857c15e35775d4d81cc1` (2026-12-04).** The committed graph snapshot is 1,310 nodes / 2,916 edges; edge types: MEMBER_CALL 1,993, CALL 662, CALLBACK 20, CONFIG 218, READS 11, WRITES 9, DYNAMIC 3. Both push and pull-request Node workflows passed, including deterministic regeneration, Mermaid syntax, regression baseline, artifact commit, and committed-tree equality. Both interactive-graph workflows passed; browser suite was 9/9 at this acceptance point.
- C.4.2: **IMPLEMENTED; AUTOMATED CI VERIFIED ON `d34efe2` FOR PR EVENT.** Full-graph minimap, semantic zoom, cross-hierarchy search, duplicate-label/file-path/no-result/clear-query cases, and Both / Incoming / Outgoing / Related neighborhood modes are implemented. The PR workflow passed on `d34efe27b1b8bc8d42acd27b7b4a5d5ef717bc29`; see the C.4.2 final CI section in `docs/TEST_LOG.md`. Push runs for this head were cancelled. Remaining UX acceptance is not closed: connection-list navigation, long-label stress, edge-crossing/label-obstruction review, and full deep architecture navigation remain open or partial.
- Runtime Apps Script changes: **OUT OF SCOPE**.


### C.4.2 progress update — 2026-12-04

**Accepted C.4.1 evidence**
- Branch: `feat/interactive-project-graph`
- Acceptance SHA: `b4e17f8945700ea8c77d857c15e35775d4d81cc1`
- CI runs: Node push `47105530354`, Node PR `47105543389`, interactive push `47105530309`, interactive PR `47105542786` — all Success.
- Node workflow passed unit tests, AST inventory, deterministic graph regeneration, Mermaid validation, regression baseline, artifact commit, and committed-tree verification.
- Interactive browser suite: 9/9 passed, including full graph completeness (1,310 nodes / 2,916 edges), no node-rectangle collisions, minimap navigation, and semantic zoom.

**C.4.2 implementation in progress**
- Minimap: implemented for Full graph; shows graph extent and viewport and supports click/drag navigation.
- Semantic zoom: hides dense labels below scale 0.38 and restores labels above that threshold; detail styling activates above 0.82.
- Cross-hierarchy search: now searches all graph nodes, not only nodes in the current view. Choosing a result opens Full graph, selects the exact node, and displays its details/source metadata.
- New browser test covers finding a symbol while in the overview and navigating to its exact full-graph node. CI for commits `c52359d` / `499170a` is running; do not mark this slice accepted until latest push and PR workflows pass.

**C.4.2 remaining work**
1. Verify the global search behavior on exact latest HEAD, including duplicate labels, file-path queries, no-result queries, and preserving the selected node when clearing the query.
2. Audit and test incoming/outgoing/related edge highlighting. Direction controls already exist in node details; verify the selected neighborhood, edge dimming, and connection-list navigation remain consistent.
3. Improve deterministic edge routing to reduce crossings and label obstruction; compare a lightweight router with ELK.js before adding a dependency.
4. Add dense-region and long-label browser fixtures; assert node rectangles do not overlap and source links point to exact source sites.
5. Complete architecture-explorer navigation through subsystem → file → function/call-site → member/API detail, including Back-state preservation.
6. Run full Node and browser CI on final SHA; verify all graph nodes/edges still match the source JSON and no runtime Apps Script files changed.


### C.4.2 progress update — dependency neighborhood highlighting (2026-12-04)

Implemented after global search:
- Added a `Related` direction mode alongside Both / Incoming / Outgoing.
- Related mode retains edges incident to the selected node and also displays edges connecting its direct neighbors (the induced one-hop neighborhood).
- Selected-node edges are emphasized; neighbor-to-neighbor edges use a distinct dashed style; unrelated edges and nodes are dimmed.
- Added browser coverage that chooses a graph node with incoming/outgoing edges and at least one neighbor-to-neighbor edge, then verifies all three modes.

Current code/test commits: `e2050c1`, `072769b`, `b964d09`, `9b24574`. Current HEAD at documentation update: pending CI. Do not mark this slice accepted until the latest push and pull-request interactive workflows pass, and Node workflow completes.

### Nearest execution order

1. Get current-head CI green; if Mermaid validation remains stalled, diagnose the step and runner behavior rather than treating it as a pass.
2. Validate search edge cases: duplicate labels, file paths, no results, clearing query, and exact source-site navigation.
3. Validate Both / Incoming / Outgoing / Related selection behavior and connection-list navigation.
4. Build dense/long-label fixtures and assert no node collisions at overview, file, and full-graph levels.
5. Evaluate deterministic edge routing (baseline router vs ELK.js) against crossing count, label obstruction, runtime, and graph completeness.
6. Finish architecture-explorer deep navigation and Back-state preservation.
7. Run full CI on final SHA, confirm graph.json membership parity, no runtime Apps Script changes, and update PR checklist. Keep PR #21 Draft until acceptance gates are satisfied.


### C.4.2 progress update — search edge-case coverage (2026-12-04)

Added browser cases for:
- file-path search across the full graph;
- a query with no matches and its explicit empty-state message;
- clearing the query and restoring the default details panel;
- duplicate display labels, ensuring all matching node IDs remain independently selectable.

Test commits: `aed3176`, `3c724cb`. Current CI is queued for the latest branch head; no PASS is claimed yet. These tests close the planned search-edge-case checklist once they pass. Exact-node selection/source metadata remains covered by the earlier cross-hierarchy navigation test.

Next after CI: complete the Related-neighborhood test, then proceed to dense/long-label fixtures and deterministic edge routing.


### C.4.3 progress update — preserve edge semantics in subsystem overview (2026-12-04)

The C.4.3 review identified a semantic aggregation defect in the subsystem overview: cross-subsystem edges were grouped only by source/target subsystem and then all displayed as `CALL`. This obscured the original distinction between call, configuration, callback, and data-flow relationships.

Implemented:
- `5cd4af7`: include the original edge type in the overview aggregation key and preserve it in the aggregate edge object.
- `d34efe2`: add a browser regression test that filters each cross-subsystem edge type independently and checks the rendered SVG edge `data-type`.

Verification on exact HEAD `d34efe27b1b8bc8d42acd27b7b4a5d5ef717bc29`:
- Interactive graph prototype — pull_request run `47242042545`: SUCCESS; browser interaction test step succeeded.
- Node unit tests — pull_request run `47242042458`: SUCCESS; unit tests, AST inventory, deterministic graph regeneration, Mermaid validation, regression baseline, and committed-tree verification succeeded.
- Push runs `47242065024` and `47242064878`: CANCELLED; not counted as successful verification.

**C.4.3 status: IN PROGRESS.** The edge-type aggregation correction is verified by PR CI, but final architecture acceptance is not complete. A source-link audit also found that `sourceUrl()` currently hardcodes the feature branch in GitHub URLs. Those links may stop resolving to the intended source after branch cleanup; switch to a stable commit permalink or another verified merge-safe strategy and add coverage.

Open acceptance work:
1. Replace or explicitly resolve feature-branch-dependent source links; verify generated URLs point to the exact source file and line.
2. Add/verify connection-list navigation and complete subsystem → file → function/call-site → member/API navigation, including Back-state preservation.
3. Add long-label/dense-cluster fixtures and assert no rectangle collisions at overview, file, and full-graph levels.
4. Measure edge crossings and label obstruction; improve deterministic routing where supported by evidence.
5. Confirm graph inventory parity, edge-type filter/count parity, and no Apps Script runtime source changes on the final accepted head.
6. Run final CI on the resulting exact head and record PR/push outcomes separately.

PR #21 remains Draft. Do not mark Ready or merge until the remaining C.4.2 UX and C.4.3 architecture gates are accepted.


### C.4.3 progress update — immutable source links (2026-12-04)

Fixed the source navigation URL contract:
- Before: links were built against the mutable `feat/interactive-project-graph` branch name.
- Now: `sourceUrl()` uses immutable source revision `4071a8f31a2fdf9d5511aa86099a28dae316aed0`, matching the source snapshot used by the current `analysis/graph.json`.
- Added a browser test that checks the exact commit permalink, source file path, and definition line for a selected global symbol.

Commits: `ed55e29` (implementation), `c90e3b9` (browser regression test). The suite now has 15 named tests. CI for this new code/test head is pending; this is not yet an accepted C.4.3 criterion.

When source files or the generated graph snapshot change, the pinned revision and test expectation must be advanced together to the source commit used for regeneration.

Remaining C.4.3 gates remain: connection-list navigation, full deep hierarchy/member/API navigation and Back-state restoration, long-label/dense-cluster collision tests, deterministic edge crossing/label-obstruction evaluation, and final exact-head CI. PR #21 remains Draft.


### C.4.3 progress update — connection-list navigation and CI correction (2026-12-04)

Added a browser regression test for selecting a node from the selected node's Outgoing connection list. The test verifies that the clicked connection becomes the selected graph node and that the detail panel updates to the target node. Commit: `c49cfb8`.

The first CI attempt on `c49cfb8` found a stale unit assertion that still expected source links to use the feature branch. Node tests failed 1/18 (17 passed). Commit `65b8b35` updates that assertion to the immutable `GRAPH_SOURCE_REVISION` contract. New push and PR CI for `65b8b35` is pending; do not claim acceptance yet.

Browser suite count: 16 named tests. Remaining C.4.3 work: incoming connection-list navigation (outgoing is now covered), deep member/API navigation and Back-state restoration, explicit dense/long-label stress fixtures, deterministic edge crossing/label-obstruction evaluation, and final exact-head CI.


### C.4.3 CI follow-up — fix assertion syntax (2026-12-04)

The updated source-revision unit assertion initially had an unterminated string literal. The Interactive graph prototype push run on `05194a5` failed before running the test suite because `tools/interactive-graph.test.cjs` could not be parsed. Commit `e01a489` corrects the assertion syntax. CI on the resulting exact head is pending; do not mark the immutable-source-link criterion accepted until the browser and Node PR workflows pass.


### C.4.3 exact-head verification correction — 2026-12-04

The previous notes that CI for `e01a489` was pending are superseded by successful exact-HEAD verification on `c0925b13fa558d46c009f843542b62b5f0304a25`.

- Interactive graph prototype: push run `47248658213` PASS; PR run `47248665967` PASS.
- Node unit tests: push run `47248658277` PASS; PR run `47248665913` PASS.
- Browser suite: 16/16 passed on both events.
- Node suite: 286/286 passed on both events.
- Mermaid validation: 296 diagrams rendered across 64 Markdown files.
- Graph regression baseline passed with 0 direct-call cycles, 0 unresolved Identifier calls, 0 unexpected callbacks, 0 duplicate nodes/edges, and 0 coalesced edge groups. The known AUD-015 callback remains allowlisted.
- Exact committed graph inventory: 1,310 nodes / 2,916 edges. The 1,367-node figure in the PR body is stale.
- Comparing source revision `4071a8f31a2fdf9d5511aa86099a28dae316aed0` to `c0925b13` found no changed Apps Script `.gs` files; only documentation and interactive graph HTML/test files changed.

**Revised status:** immutable source links and Outgoing connection-list navigation are now CI-verified. Do not leave them marked pending. Still open: a separate Incoming connection-list interaction test; complete subsystem → file → function/call-site → member/API navigation and Back-state restoration; dedicated long-label/dense-cluster collision tests at relevant hierarchy levels; edge-crossing/label-obstruction measurement and routing comparison. C.4.3 remains IN PROGRESS and PR #21 remains Draft.

### C.4.3 progress update — navigation history, stress coverage and layout baseline (2026-12-04)

Implemented and verified on feature branch:
- Added separate Incoming connection-list navigation coverage alongside Outgoing navigation.
- Added a long-label and dense synthetic subsystem fixture; verifies node rectangles remain collision-free and tooltip text retains the complete label.
- Added hierarchy/dependency navigation history. Back restores the prior selected node, detail panel, graph view, and viewport/layout context through subsystem → file → function → connected node.
- Added full-graph sampled edge-crossing and unrelated-card obstruction diagnostics for Grouped and Unified layouts.

Implementation/test commits include:
- 713e324 — Incoming connection-list navigation test.
- 7907a67 — long-label/dense-cluster stress test.
- 3a19960 — navigation history implementation.
- 91f3de0, 7d42776 — history browser test and unit assertion correction.
- 100f2eb, 4154fda — layout diagnostics and transform-parser correction.

Exact-head verification on 4154fda018028d3b39c289c60fb14c6c176f21bf:
- Interactive graph push 47266003291 PASS; PR 47266009937 PASS; browser 19/19 on both.
- Node unit push 47266003329 PASS; PR 47266009934 PASS; Node 286/286 on both.
- Mermaid 296 diagrams / 64 Markdown files; graph regression PASS.
- Layout baseline: Grouped 870,938 intersecting edge pairs / 54,363 edge-card pairs; Unified 839,594 / 34,412. These are sampled approximations; see docs/graphs/interactive-project-graph.md and docs/TEST_LOG.md for method and caveats.

**Remaining execution order**
1. Prototype and benchmark an alternative deterministic edge router (evaluate ELK.js) against the same committed graph and diagnostics; compare edge crossings, card obstruction, runtime, and 100% graph membership.
2. Decide whether a production dependency is justified only after the controlled comparison.
3. Review search-to-node history behavior and remaining navigation edge cases if they affect expected Back semantics.
4. Re-run all workflows on the final documentation/implementation head and record exact-head evidence.
5. Keep PR #21 Draft until routing, architecture, and final acceptance criteria are closed. No Apps Script runtime changes are intended.

### C.4.3 progress update — ELK routing benchmark and layout trade-off (2026-12-04)

Added a CI-only ELK.js 0.12.2 benchmark. The package is installed transiently for the interactive browser workflow and is not a production dependency.

Full graph: 1,310 nodes / 2,916 edges. The tested ELK layered configurations all route every edge, with zero node collisions and zero unrelated-card obstruction. NETWORK_SIMPLEX + BRANDES_KOEPF + LAYER_SWEEP + ORTHOGONAL is the best overall trade-off so far:
- 2.65 s layout time;
- 194,831 sampled crossing pairs versus 839,594 in current Unified and 870,938 in Grouped;
- zero edge/card obstruction pairs;
- node bounds 41,486 × 42,317 (16/24 spacing variant: 39,512 × 38,374).

MIN_WIDTH had the lowest measured crossings (182,132) but took 22.07 s and produced a larger 74,456 × 52,071 canvas. LONGEST_PATH, COFFMAN_GRAHAM and STRETCH_WIDTH were also tested; details are in docs/graphs/interactive-project-graph.md and docs/TEST_LOG.md.

**Important trade-off:** the best ELK layout is still roughly 29× the current Grouped node-bounds area and 59× the Unified area. Thus edge readability improves sharply, but the graph becomes much larger. Do not adopt ELK in production yet.

Latest test commit 0793c77 tightens node/layer/edge spacing to 8/8/8/6; exact-head CI is pending/in progress. Previous ELK benchmark browser run on a35802b passed 20/20. Next: verify the tighter spacing, then explore subsystem-aware compound layout and preserve graph membership while measuring crossing count, card obstruction, canvas area and runtime. Keep PR #21 Draft.

### C.4.3 progress update — compact ELK spacing verified (2026-12-04)

The current best full-graph ELK configuration is layered + NETWORK_SIMPLEX + BRANDES_KOEPF + LAYER_SWEEP + ORTHOGONAL with spacing 4/4/4/3. Exact browser workflow run 47271715585 passed **20/20**:
- 1,310 nodes / 2,916 edges; 2,916 routes returned.
- 2.25 s layout time.
- 195,035 edge crossing pairs.
- 0 edge-to-unrelated-card obstruction pairs; 0 node collisions.
- Node bounds 22,762 × 28,998.

Compared with 8/8/8/6 spacing, this reduces node-bounds area by about 16% for about 0.09% more edge crossing pairs. However, its area is still about 12.6× Grouped and 25.8× Unified, so ELK is not accepted as the final layout.

Exact-head Node/graph workflow run 47271715646 was still in progress at Mermaid validation. Next: evaluate subsystem-aware compound layout, compare compactness and routing metrics, and retain 100% graph membership. Keep PR #21 Draft.

### C.4.3 progress update — compound ELK modes evaluated (2026-12-04)

Tested subsystem-aware ELK compound layout with 11 groups:
- INCLUDE_CHILDREN: all 2,916 edges routed, zero card obstruction, but 644,013 crossing pairs and a 58,284 × 51,999 canvas in 13.87 s.
- SEPARATE_CHILDREN: compact 7,658 × 5,154 node bounds in 0.79 s, but only 512/2,916 edges routed; 2,404 missing routes and 782 edge/card obstructions.

Neither hierarchy mode is accepted. The current best candidate remains flat ELK NETWORK_SIMPLEX with 4/4/4/3 spacing: 2.25 s, 2,916/2,916 routes, 195,035 crossing pairs, zero card obstruction, zero node collisions, bounds 22,762 × 28,998.

Browser negative-control run 47272691727 passed 21/21 tests; the test explicitly asserts that SEPARATE_CHILDREN remains incomplete, rather than hiding the missing routes. Node/graph CI on that intermediate head was still pending/in progress. Continue only with a two-level routing design that preserves every original edge; do not adopt either naive compound mode.


### C.4.3 progress update — compound diagnostics and exact-head CI (2026-12-04)

On implementation/test HEAD `3bc0bbe72570048e9daa760c706d0e912414365b`, all four CI workflows passed (push and pull_request for both Node and interactive graph). Browser suite: 21 passed, 1 skipped; Node suite: 286/286 passed. The single skipped browser test is the full port-bridged compound ELK benchmark, retained for local research but excluded from the 15-minute CI budget.

Verified flat ELK benchmark: 1,310 nodes / 2,916 edges, 2,916/2,916 routed, 195,035 sampled crossing pairs, zero edge/card obstructions, zero node collisions, bounds 22,762 × 28,998. The geometry metrics match the prior exact-head benchmark; runner time varied from 2.18 to 3.38 seconds.

The naive `SEPARATE_CHILDREN` mode remains a negative control, not an accepted router: 512/2,916 routes, 2,404 unrouted edges, 782 edge/card obstruction pairs. The port-bridged experiment has not yet been validated as a successful route reconstruction and is not run in CI. Do not adopt ELK in production based on these results.

**Next:** investigate a genuine two-level routing design: compact subsystem placement plus explicit routing of intra-subsystem edges and inter-subsystem bundles/ports, then reconstruct every original edge path and validate 100% route coverage, edge-to-card obstruction, crossings, node collisions, footprint and runtime. The current tests must continue to fail if any original edge is silently dropped. Also complete the outstanding navigation/Back-state and label-overlap acceptance items. PR #21 remains Draft; Apps Script runtime files remain out of scope.



### C.4.3 exact-head CI confirmation — 2026-12-04

**Verified branch HEAD:** `2474e25fbe8d469951f0c819e52feafd088d0728`.

All four GitHub Actions runs completed successfully on this exact commit:

| Workflow | Event | Run | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47313856577 | PASS |
| Interactive graph prototype | pull_request | 47313865618 | PASS |
| Node unit tests | push | 47313856939 | PASS |
| Node unit tests | pull_request | 47313865633 | PASS |

Evidence:
- Browser suite: **21 passed, 1 skipped**. The skipped case is the expensive port-bridged compound ELK research benchmark; it is intentionally excluded from the 15-minute CI budget.
- Node suite: **286/286 passed**, no skips.
- Mermaid validation rendered **296 diagrams across 64 Markdown files**.
- Graph regeneration, deterministic artifact verification, graph regression, and committed-tree equality all passed.
- Graph inventory remains **1,310 nodes / 2,916 edges**.
- Flat ELK NETWORK_SIMPLEX benchmark: **2,916/2,916 routes**, 195,035 sampled crossings, zero unrelated-card obstructions, zero node collisions, 22,761.6 × 28,998.1 bounds, 2,137 ms on the PR runner.
- SEPARATE_CHILDREN remains a negative control: 512/2,916 routes, 2,404 missing routes, 782 edge/card obstruction pairs; it is not an accepted router.

No Apps Script `.gs` runtime files were changed. PR #21 remains Draft and is not merged.

### C.4.3 next engineering stage — genuine two-level routing (design and acceptance plan)

The next experiment is not another naive ELK hierarchy toggle. It must separate **node placement** from **original-edge route reconstruction**, while preserving the graph's full identity and edge inventory.

**Proposed pipeline**

1. **Freeze the input contract.** Use the committed `analysis/graph.json` snapshot (1,310 nodes / 2,916 edges) and stable node/edge IDs. Record the source revision and graph hash for every benchmark. Never substitute aggregated subsystem edges for original edges.
2. **Build a subsystem meta-graph.** Derive subsystem membership from the existing graph metadata. Aggregate only for placement and port allocation, keyed deterministically by source subsystem, target subsystem, and edge type. Keep a reverse index from every aggregate bundle to all original edge IDs.
3. **Place subsystem containers.** Lay out the smaller meta-graph with deterministic ELK layered settings. Container dimensions must be computed from their local contents plus explicit padding and port lanes; avoid unconstrained giant compound containers.
4. **Lay out each subsystem locally.** Run a local layout for its member nodes and internal edges. Preserve local node coordinates and internal edge sections as a separate coordinate space until container placement is final.
5. **Allocate boundary ports.** Group cross-subsystem edges by source/target container and edge type. Allocate stable ports on container boundaries; order ports deterministically using neighboring-container position, endpoint position, edge type, and stable edge ID as tie-breakers.
6. **Reconstruct every cross-subsystem edge.** Each original edge receives a complete path from its source node boundary, through its source port/corridor and target port, to its target node boundary. Bundling may share corridor geometry, but must fan out into a separately addressable path for every original edge. No edge may disappear behind a bundle count.
7. **Normalize and validate paths.** Transform local coordinates into global scene coordinates; verify finite points, endpoint attachment, route existence, and stable path serialization before rendering.

**Benchmark gates**

- Inventory parity: exactly 1,310 nodes and 2,916 original edges; every input edge ID appears exactly once in the route result.
- Route completeness: 2,916/2,916 complete paths. Missing, duplicate, malformed, or non-finite routes are hard failures.
- Geometry: zero node collisions and zero edge intersections with unrelated node rectangles. Measure intra- and inter-subsystem routes separately as well as combined.
- Readability: record sampled edge crossings, edge/card obstruction pairs, edges obstructing cards, subsystem-box overlap, port congestion, and label/card overlap. Existing 12-segment sampling metrics remain comparable but are not a substitute for a separate label-glyph metric.
- Compactness: compare total node bounds and area against Grouped, Unified, and flat ELK (22,761.6 × 28,998.1). Report the trade-off; do not claim success based on crossing count alone.
- Runtime and determinism: record cold/warm runtime, memory if available, and byte-stable output across repeated runs on the same fixture.
- Regression: retain the SEPARATE_CHILDREN negative control and add fixtures for isolated nodes, self-loops if present, parallel edges, multiple edge types between the same subsystem pair, and high-fanout/high-fanin ports.

**Proposed decision threshold for the first candidate:** require 100% route coverage, zero node/card obstruction, deterministic output, and at least 30% lower node-bounds area than flat ELK. Crossing count must not regress by more than 10% against flat ELK (195,035) without an explicitly documented readability benefit elsewhere. These are proposed experiment gates, not measured results; revise only with recorded evidence.

**Execution order**
1. Inspect and isolate the current ELK helpers and metric functions; avoid changing production rendering while the algorithm is experimental.
2. Implement a pure two-level layout/route reconstruction helper behind the existing test harness.
3. Add route-inventory and geometry unit tests before visual integration.
4. Run the fixed 1,310/2,916 graph benchmark and compare all baselines.
5. Add a browser fixture to inspect port ordering, dense cross-subsystem bundles, zoom/pan, and hierarchy navigation.
6. Update this plan, the graph design note, and TEST_LOG with measured outcomes. Only consider a production switch after the gates pass and a separate review approves it.

PR #21 stays Draft. No merge, Ready-for-review transition, production ELK dependency, or Apps Script runtime change is authorized by this plan.



### C.4.4 — Two-level decomposition foundation (2026-12-04)

**Implemented as an isolated development helper; layout/routing is not yet implemented.**

Added:
- `tools/two-level-routing-plan.cjs` — deterministic lossless decomposition of the source graph into same-subsystem edges and cross-subsystem bundles.
- `tests/two-level-routing-plan.test.cjs` — inventory parity, deterministic output, direction/type preservation, malformed input rejection, and parallel-edge retention.

Current graph decomposition:
- 1,310 nodes across 11 subsystems.
- 2,916 original edges: 512 intra-subsystem and 2,404 cross-subsystem.
- Cross-subsystem edges form 40 directed (source subsystem, target subsystem, edge type) bundles across 35 directed subsystem pairs.
- Largest bundles are concentrated on `MEMBER_CALL` edges into `member-expression`: filtering 477, sorting 454, core 356, performance 196, bootstrap 152, experiments 149, rankscroller 127.
- The largest bundle contains 477 original edges. Those edges remain separately addressable by `edgeRef` and `originalIndex`; the bundle is never substituted for its members.

**Scope boundary:** this is the first data-contract stage only. It does not place subsystem containers, allocate geometric ports, generate paths, or claim edge routing coverage. No production visualizer code or Apps Script runtime files were changed. Exact-head CI passed on commit `46dfaa101d20eae7ca0e1fdd34001d111c599ee3`; see the later C.4.5 verification entry for the subsequent placement stage.

**Next implementation slices**
1. Validate this decomposition on exact-head Node CI.
2. Add independent local ELK layouts for each subsystem, preserving internal edge IDs and sections.
3. Place subsystem boxes using a meta-graph of the 40 bundles; preserve edge-type distinctions and bundle-to-original-edge mappings.
4. Allocate boundary ports and reconstruct each cross-subsystem edge as an individual path. Measure source/target escape paths against every unrelated node rectangle.
5. Add route completeness, endpoint attachment, finite-coordinate, collision, obstruction, crossing, label overlap, footprint, runtime and deterministic-output tests.
6. Do not call the candidate a router until every original edge has one complete path and the hard geometry gates pass.


### C.4.5 — Two-level subsystem placement experiment (2026-12-04)

The next implementation slice is now present in the development tooling:

- `tools/two-level-subsystem-layout.cjs` performs 11 independent local ELK layouts, then a separate meta-graph layout of the subsystem containers using the 40 lossless bundles.
- Original node IDs are retained and local node coordinates are translated into global scene coordinates.
- All 512 intra-subsystem edges are submitted to their local ELK layout and retained as individually addressable internal routes.
- All 40 cross-subsystem bundles are represented as meta-graph edges. Each meta route carries the complete list of original edge references represented by that bundle.
- `tests/two-level-subsystem-layout.test.cjs` covers coordinate composition, edge/bundle inventory, deterministic adapter behavior, and fail-closed behavior when a local layout drops a node.
- The interactive-graph CI installs ELK transiently and now runs the full 1,310-node / 2,916-edge placement experiment.

**Important boundary:** this is a two-level *placement* experiment, not yet a complete router. Meta-graph routes are not expanded into 2,404 individual cross-subsystem paths; therefore `completeOriginalEdgeRouting` remains false by design. No production visualizer code, package runtime dependency, or Apps Script `.gs` file was changed.

**Next steps**
1. Run exact-head CI and capture actual ELK placement metrics (runtime, node bounds, meta graph dimensions, local route count, bundle route count).
2. Inspect local layouts and meta routes for disconnected/overlapping subsystem containers; add container and node geometry diagnostics.
3. Design deterministic boundary-port allocation and source/target escape corridors.
4. Reconstruct each of the 2,404 cross-subsystem original edges individually from its endpoint nodes through the bundle corridor.
5. Add full route completeness, endpoint attachment, finite-coordinate, node collision, edge/card obstruction, crossing, label overlap, footprint, runtime, and repeatability checks.
6. Keep the candidate experimental until 2,916/2,916 original routes pass the hard geometry gates.

PR #21 remains Draft. No merge or Ready-for-review transition is authorized.


**C.4.5 exact-head CI result:** implementation HEAD `d264d30fa4de5f0f64c4ce4d3886d9b642f5b186` passed all four workflows: interactive graph push `47324184859`, interactive graph PR `47324189730`, Node push `47324184814`, Node PR `47324189727`. Node tests: **294/294**; browser: **21 passed, 1 skipped**; Mermaid: **296 diagrams / 64 Markdown files**. The two-level ELK placement experiment placed 1,310 nodes, routed all 512 internal edges, placed all 40 meta bundles representing 2,404 cross-subsystem edges, and ran in 813–819 ms. Node bounds: **15,734 × 4,387.7**. This is not full routing: 2,404 original cross-subsystem paths are still missing; `completeOriginalEdgeRouting=false`. Full evidence is recorded in `docs/TEST_LOG.md`.


### C.4.6 — Deterministic boundary ports and container lane reservation (2026-12-04)

Implemented in development tooling:
- `tools/two-level-boundary-ports.cjs` allocates a stable source and target boundary port for every original cross-subsystem edge. Port records retain `edgeRef`, original index, endpoint node, direction, edge type, side, coordinate, and slot.
- `tools/two-level-routing-experiment.cjs` runs local subsystem layouts, meta placement, and boundary-port allocation as one CI experiment.
- `tools/two-level-subsystem-layout.cjs` now iterates the meta layout to reserve port capacity. Each side is sized for 12-unit inset plus at least 6 units per port spacing; the loop fails closed if it does not converge within 8 passes.
- `tests/two-level-boundary-ports.test.cjs` covers inventory, deterministic placement, facing sides, finite coordinates, side boundaries, congestion, and invalid placement inputs.
- `tests/two-level-subsystem-layout.test.cjs` adds a dense 40-edge fixture to verify container expansion for port lanes.

Measured on full graph (interactive push/PR runs `47326473110` / `47326484382`):
- 1,310 nodes / 2,916 original edges.
- 512/512 internal routes.
- 2,404/2,404 cross-subsystem edges each have source and target ports.
- 40 meta bundles; 3 port-reservation passes.
- 25 side groups, 0 congested; minimum spacing 6.
- Node bounds 15,694 × 10,832; meta graph 15,858 × 12,068; elapsed 842–876 ms.
- The node-bounds area is about 74.2% smaller than flat ELK, but larger than the previous unreserved layout because port lanes consume space.

**Scope boundary:** boundary ports are allocated but edge escape paths and corridor routes are not built. The candidate is still not a complete router and reports `completeOriginalEdgeRouting=false`. The next slice is individual path reconstruction for all 2,404 external edges, with endpoint attachment and obstacle validation. No production visualizer or Apps Script runtime was changed.


### C.4.7 — Exact-head boundary-port reservation verification (2026-12-04)

The exact implementation HEAD `5babc4b0bf781f0226e6c101c1d1c2a57631309b` passed all four CI runs: interactive push `47327329191`, interactive PR `47327340790`, Node push `47327329389`, and Node PR `47327340814`.

- Node tests: **302/302** on both Node runs; zero failures or skips.
- Browser tests: **21 passed, 1 skipped**; the skipped test is the expensive port-bridged compound ELK research benchmark.
- Mermaid: **296 diagrams / 64 Markdown files**. AST inventory, graph regeneration/determinism, graph regression, and committed-tree equality passed.
- Full graph experiment: 1,310 nodes, 2,916 edges, 512 internal routes, 2,404 cross-subsystem edges with 2,404 source and 2,404 target ports, 40 bundles placed, 3 reservation passes, 25 side groups, zero congestion, minimum spacing 6.
- Node bounds 15,694 × 10,832.0167; meta graph 15,858 × 12,068; PR experiment runtime 866 ms.

The candidate still does **not** produce complete original-edge routes (`completeOriginalEdgeRouting=false`). The next slice is path reconstruction for every one of the 2,404 cross-subsystem edges, followed by endpoint, finite-coordinate, node collision, unrelated-card obstruction, crossing, determinism, footprint and runtime checks. Keep the candidate experimental; no production renderer or Apps Script runtime changes. PR #21 remains Draft and unmerged.

### C.4.8 — Libavoid routing smoke sample and full-run separation (2026-12-05)

Added an isolated Libavoid routing adapter in tools/two-level-libavoid-routing.cjs. It retains every original cross-subsystem edge identity, uses individual node obstacles for the bounded smoke sample, validates route inventory, finite coordinates and endpoint attachment, and records unrelated-card obstruction pairs.

The regular interactive CI runs a balanced 64-edge sample against the full 1,310-node placement. Exact-head runs on dbb199d5835237e910f59ce1e27e3a75a0eee285 all passed:
- Interactive push 47383853571 and PR 47383869719.
- Node push 47383853759 and PR 47383869128.
- Node tests: 311/311; interactive tests 18/18; browser 18 passed, 1 skipped; Mermaid 296 diagrams / 64 Markdown files.
- Libavoid sample: 64/64 routes, 0 endpoint attachment failures, 0 non-finite routes, 0 unrelated-card obstruction pairs, 11.307 s routing time.

**Scope boundary:** this is a smoke sample, not full graph routing. It leaves 2,340 of 2,404 cross-subsystem edges unmeasured and does not measure global crossings (crossingsMeasured=false). The output correctly keeps completeOriginalEdgeRouting=false.

A separate manually dispatched workflow .github/workflows/interactive-graph-full-routing.yml is configured with a 60-minute timeout and uploads the full route JSON artifact. It has not yet been dispatched; therefore there is no full-run result. The full benchmark must still pass route inventory, endpoint, obstacle, crossing, determinism, footprint and runtime gates before the candidate can be considered.

PR #21 stays Draft. No production renderer or Apps Script .gs runtime change.

### C.4.3 — Final Architecture Acceptance status (2026-12-30)

C.4 stays **open**. Required before acceptance: (1) add edges for calls to local functions and regenerate artifacts; (2) run the interactive graph workflow on the accepted head (a Draft PR into `fix/graph-rendering-and-docs` triggers it); (3) decide whether full-graph and Overview readability are accepted limitations. `PROJECT_ROADMAP` is not present in this branch; this file is the current plan.

### C.4.3.6 status (2026-12-31)

Item (1) of C.4.3 is done: local function calls are in the graph. C.4 stays **open** until CI, including the interactive graph workflow, passes on the accepted head and the full-graph and Overview readability limits are decided.
