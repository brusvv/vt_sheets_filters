# A1 — AST Inventory

**Статус:** начальная реализация; диагностический результат, не полный доказательный call graph.  
**Инструмент:** `tools/ast-inventory.cjs`  
**Parser:** Acorn 8.15.0 (devDependency)  
**Runtime:** Apps Script source files are parsed only; no project code is executed.

## Запуск

```bash
npm ci
npm run inventory:ast
npm run inventory:ast:write
```

`inventory:ast:write` сохраняет полный снимок в `analysis/ast-inventory.json`. Обычный запуск печатает краткую диагностику. CI выполняет `npm ci`, существующий Node test suite и AST parse/inventory.

## Первичный результат

Первый успешный прогон CI #297, commit `b0a23b58e6114da0a58983aae4ca7fd8bb1a3c30`:

| Метрика | Значение |
|---|---:|
| Parsed `.gs` files | 35 |
| Global definitions (records) | 261 |
| Unique global names | 260 |
| Direct identifier calls | 1,091 |
| Calls matched to a project global name | 662 |
| Unresolved identifier calls | 429 |
| Dynamic calls | 1 |
| String callbacks (`addItem` / `newTrigger`) | 19 |
| Strongly connected components (direct call graph) | 0 |

### Подтверждённые наблюдения

1. **Duplicate global:** `auditRichTextMatrix_` объявлена дважды в `performance/jsonAudit.gs`, строки 227 и 287. Это соответствует ранее зарегистрированной AUD-002.
2. **Missing menu callback — AUD-015:** `core/githubUpdater.gs` регистрирует `showGitHubBootstrapGuide` для пункта `First Install / Bootstrap Guide`, но среди всех 35 `.gs`-файлов глобального определения нет. Standalone `bootstrap/VT_RANK_BOOTSTRAP.gs` также не содержит эту функцию. Выбор этого пункта меню не имеет реализованного обработчика.
3. **No direct-call cycles detected:** результат относится только к графу, построенному по прямым вызовам Identifier, и не исключает циклы через callbacks, свойства объектов, строки или динамическую диспетчеризацию.

## Проверка анализатора

CI #309 для PR #17 завершился **Success** на merge-коммите `18fb967a710d81a444ccb31508fc0313a0d3bffb`, включающем branch HEAD `4c06b37a828dcd6448cd7f9419f12d7cfdc0a5c9`.

- Node.js 22.23.5; Acorn dependency установлена через `npm ci`.
- **258/258 тестов прошли**, включая четыре теста AST inventory.
- Шаг `Validate Apps Script AST inventory` завершился успешно.
- AST output сохранил исходные метрики: 35 файлов, 261 definition record, 260 unique names, 1,091 direct calls, 662 name-matched calls, 429 unresolved calls, 1 dynamic call, 19 callbacks, 0 direct-call SCC.
- Run: https://github.com/brusvv/vt_sheets_filters/actions/runs/46803274055

Это CI PR merge ref, а не live acceptance Google Sheets. Тесты подтверждают работу парсера/анализатора на репозитории и текущие ожидаемые сигналы; они не подтверждают runtime-поведение Apps Script.

## Ограничения текущей версии

- 429 unresolved identifier calls **не являются списком дефектов**. Текущий алгоритм не разрешает лексические области видимости, локальные функции, параметры, shadowing и встроенные/Apps Script globals. Поэтому возможны ложные unresolved и ложные edges.
- Вызовы через MemberExpression не связываются с глобальными функциями; Apps Script services и object methods требуют отдельной классификации.
- Dynamic call detection фиксирует вычисляемые callee, но не восстанавливает их фактические цели.
- Callback registry пока распознаёт только строковые аргументы `addItem()` и `newTrigger()`. Требуется расширить его на другие menu APIs, trigger constructors и прочие callback registration patterns.
- Сопоставление entrypoints с тестами — простое упоминание имени в текстах тестов, а не доказательство выполнения или покрытия.
- Поиск custom functions ограничен файлами fixtures; реальные формулы пользовательской книги недоступны.
- Глобальные переменные сейчас учитываются как определения, но read/write references и точные scope-aware symbol bindings ещё не построены.

## Scope-aware resolution — первый этап

В `tools/ast-inventory.cjs` добавлен локальный lexical-scope resolver для прямых вызовов Identifier. Он строит scope tree для Program, функций, блоков, циклов и catch clauses; учитывает параметры, function declarations, переменные и destructuring patterns. Вызов, имя которого разрешается в локальный binding (например, параметр `getRank`), отделяется в `localShadowedCalls` и не попадает в project-global call graph.

Ограничения этой итерации:
- Program scope исключён из local-shadowing, поскольку Apps Script использует общий global namespace проекта.
- Межфайловое разрешение глобальных имён по-прежнему name-based; дублирующие globals остаются отдельным finding.
- Built-ins и Apps Script services ещё не классифицированы как отдельные категории.
- Это scope-aware фильтрация прямых Identifier calls, а не полноценный ECMAScript binding/reference analyzer.

Добавлены unit tests для parameter shadowing, локального function binding и изоляции block-scoped `let`. Результаты CI для этого изменения будут добавлены после завершения workflow.

## Результат scope-aware этапа

CI #333 завершился **Success** на PR merge ref, содержащем branch commit `6f43ca62b1fea8016c2b366206d4d070d7ee28f6`.

- **260/260 тестов прошли**, включая два новых теста scope resolver.
- `npm run inventory:ast` завершился успешно.
- 35 Apps Script файлов; 261 definition record; 260 уникальных глобальных имён.
- Прямые Identifier calls сократились с 1,091 до **1,010**.
- **81 вызов** классифицирован как затенённый локальным binding и перенесён в `localShadowedCalls`.
- Проектные глобальные вызовы: 662 resolved.
- Осталось **348 unresolved Identifier calls**; они всё ещё не являются списком дефектов.
- 1 dynamic call; 19 string callbacks; 0 direct-call SCC.
- Run: https://github.com/brusvv/vt_sheets_filters/actions/runs/46805324560

Снижение unresolved с 429 до 348 объясняется исключением 81 локально затенённого вызова из межфайлового сопоставления. Это устраняет конкретный класс ложных unresolved/graph edges, но не классифицирует оставшиеся 348 имён.

## Классификация unresolved Identifier calls

CI #343 добавил allowlist известных JavaScript global constructors/helpers и подтвердил **0 unclassified Identifier calls** в текущем дереве. Последующий CI #349 после расширения тестов scope resolver также завершился Success: **263/263 тестов**.

- CI #343: **261/261 тестов прошли**, AST inventory успешно завершился.
- Всего прямых Identifier calls: 1,010.
- Локально затенённые вызовы: 81.
- Ссылки на project globals: 662.
- Вызовы известных JavaScript globals: **348**.
- Не классифицированных Identifier calls: **0**.
- 35 файлов; 261 definition record; 260 уникальных глобальных имён; 1 dynamic call; 19 string callbacks; 0 direct-call SCC.
- CI #343 run: https://github.com/brusvv/vt_sheets_filters/actions/runs/46805546268
- CI #349 run (scope edge cases): https://github.com/brusvv/vt_sheets_filters/actions/runs/46805652642

Все 348 вызовов в текущем снимке распределились по 11 известным именам:

| JavaScript global | Вызовов |
|---|---:|
| `Error` | 139 |
| `String` | 76 |
| `Number` | 50 |
| `Set` | 18 |
| `Date` | 15 |
| `Boolean` | 14 |
| `encodeURIComponent` | 14 |
| `parseFloat` | 8 |
| `Map` | 7 |
| `TypeError` | 4 |
| `Array` | 3 |
| **Всего** | **348** |

Это классификация по явному allowlist, а не универсальная проверка всех сред Apps Script. Если в проекте появится новый встроенный global, он снова попадёт в unclassified до добавления в соответствующий registry. Вызовы через MemberExpression, динамическая диспетчеризация и callbacks остаются отдельными зонами анализа.

## Callback / trigger registry

В CI #356 расширен реестр точек регистрации callbacks. Теперь inventory отдельно собирает:

- `MENU` — второй аргумент `Menu.addItem(title, functionName)`;
- `INSTALLABLE_TRIGGER` — первый аргумент `ScriptApp.newTrigger(functionName)`;
- `SIMPLE_TRIGGER` — глобальные объявления `onOpen`, `onEdit`, `onChange`, `onFormSubmit`, `onSelectionChange`, `onInstall`;
- `WEB_APP_ENTRYPOINT` — глобальные `doGet` и `doPost`;
- `ASYNC_SUCCESS` / `ASYNC_FAILURE` — callbacks `google.script.run.withSuccessHandler()` и `withFailureHandler()`.

Фактический результат текущего дерева:
- `MENU`: 18 registrations;
- `INSTALLABLE_TRIGGER`: 1 registration (`handleEdit`);
- `SIMPLE_TRIGGER`: 1 declaration (`onOpen`).
- `showGitHubBootstrapGuide` продолжает корректно отображаться как unresolved menu target (AUD-015).
- CI #356: **264/264 тестов**, AST inventory — PASS.
- Run: https://github.com/brusvv/vt_sheets_filters/actions/runs/46806067715

Важно: `addSubMenu()` не регистрирует функцию-обработчик, а только вкладывает объект Menu, поэтому он не трактуется как callback. Реестр ограничен явно перечисленными API и пока не является универсальным обнаружением всех возможных callback conventions в Apps Script.

## Function ownership labels

В CI #359 улучшена атрибуция caller для анонимных функций. Вместо общего `<top-level>` анализатор теперь определяет имя функции, если она:
- присвоена переменной (`const refreshRanks = () => ...`);
- объявлена как callback-свойство объекта (`onSuccess: function () ...`);
- передана inline в callback API (`callback:api.withSuccessHandler@line`);
- присвоена через обычное выражение присваивания.

Если надёжное имя вывести нельзя, используется стабильная метка с файлом и строкой: `<anonymous:file:line>`. Добавлен focused unit test на три типовых случая. CI #359: **265/265 тестов**, AST inventory — PASS.

Run: https://github.com/brusvv/vt_sheets_filters/actions/runs/46806249826

## A2 — first graph generator milestone

The first deterministic graph generator is implemented in `tools/graph-generator.cjs`. It transforms the AST inventory into:
- `analysis/graph.json` — typed nodes and edges with source file, line, confidence and resolution metadata;
- `docs/GENERATED_DEPENDENCY_GRAPH.md` — Mermaid graphs grouped by source subsystem.

The graph currently includes:
- `CALL`: resolved direct Identifier calls;
- `CALLBACK`: menu, installable trigger, simple trigger registration/declaration edges;
- `CONFIG`: source-file to static CONFIG member-path edges;
- `DYNAMIC`: unresolved/dynamic call-site edges.

CI #364 successfully generated and checked both artifacts in the runner:
- **423 nodes, 901 edges**;
- `CALL`: 662;
- `CALLBACK`: 20 (18 menu, 1 installable trigger, 1 simple trigger);
- `CONFIG`: 218;
- `DYNAMIC`: 1;
- unresolved callback: `showGitHubBootstrapGuide` (AUD-015);
- duplicate global: `auditRichTextMatrix_` (AUD-002).

CI #364: **267/267 tests**, AST inventory, graph build, graph check and graph report all PASS.
Run: https://github.com/brusvv/vt_sheets_filters/actions/runs/46806648601

Important scope limits:
- The graph generator has not yet modeled `READS` / `WRITES`; CONFIG edges deliberately do not guess direction.
- `TESTS` edges are emitted only when a name-mention heuristic matches. Current report found no such matches, so no TESTS edges are emitted.
- MemberExpression calls are not yet represented as resolved API/function edges.
- Generated outputs are now committed as tracked files: `analysis/graph.json` and `docs/GENERATED_DEPENDENCY_GRAPH.md`. The workflow has been changed to check-only (`npm run graph:check`) so PR CI compares committed artifacts against freshly computed output and fails on drift. The graph generator itself remains available locally via `npm run graph:build`.

## Следующие задачи A1

1. Продолжить проверку редких binding edge cases (class scopes, loop/catch semantics, destructuring assignment, block function declarations); var hoisting и named function-expression self-binding покрыты тестами CI #349.
2. Добавить реестр Apps Script globals/services и проверять его отдельно; текущие 348 Identifier calls классифицированы как JavaScript globals, unclassified calls — 0.
3. Расширить callback registry на другие APIs и добавить обнаружение регистрации обработчиков, передаваемых как function expressions/arrow callbacks. и проверять разрешение каждого статического callback на глобальный символ.
3. Добавить отдельные registry для trigger strings, custom function references и внешних entrypoints.
4. Улучшить function ownership для вложенных/анонимных функций, чтобы рёбра не сливались в условный узел `<top-level>`.
5. Вывести частотный список unresolved имён и классифицировать их; только после этого формировать actionable diagnostics.
6. Добавить unit tests самого анализатора на duplicate declarations, local shadowing, direct calls, callbacks, dynamic calls и SCC.

## CI

Workflow `.github/workflows/node-tests.yml` устанавливает зависимости через `npm ci`, запускает `npm test` и `npm run inventory:ast`. Run #297 завершился Success: 254/254 теста прошли, AST inventory завершился успешно. Run #309 также завершился Success: 258/258 тестов прошли, включая четыре теста анализатора; AST inventory завершился успешно.

Это проверка Node/Acorn и статического анализа исходников. Она не является live acceptance в Google Apps Script и не проверяет поведение меню в реальной таблице.


## Source-site identity (2026-12-02)

The AST inventory now attaches exact source coordinates to call and access records:

- `column` — zero-based starting column from Acorn locations;
- `start` / `end` — source character offsets for the complete call expression or member expression.

These fields are recorded for direct Identifier calls, MemberExpression calls, dynamic calls, callback registration calls/declarations, and static `CONFIG.*` accesses. The graph propagates them to edges, and dynamic-call node IDs include both source start and end offsets, including nested calls that share the same starting token. This prevents distinct expressions on one line from collapsing into the same graph site.

Regression case: the two `isEmptyCellValue_` calls in `filtering/energyMask.gs:204` are represented separately at columns 6 and 41. Exact source offsets are asserted in `tests/astInventory.test.cjs` and `tests/graphGenerator.test.cjs`.


## Expanded A2 cross-check (2026-12-02)

The expanded graph now records 1,367 nodes and 2,916 edges: 662 direct project-global calls, 20 callback/platform-entrypoint edges, 218 CONFIG accesses, 297 dynamic callee sites, 1,699 static MemberExpression call paths, 11 READS edges and 9 WRITES edges. It reports 0 duplicate node IDs, 0 duplicate edges, 0 coalesced occurrences, and 1 unresolved callback (`showGitHubBootstrapGuide`, AUD-015).

A source-site regression fix also corrected function ownership for calls nested in inline callbacks. Calls inside `withProjectLock(function() { ... })` are now attributed to the callback scope rather than to a local result variable initialized by the call. Nested dynamic member-call chains sharing a start offset are distinguished by their end offsets. For example, `applyFilters` inside `refreshFiltersAndRanks` is owned by `callback:withProjectLock@172`, while `readSortVisibilityContext_` and `sortScenarioBlocksDetailed_` inside manual sorting are owned by `callback:withProjectLock@197`. This is important for execution-path reconciliation; it does not change runtime Apps Script behavior.

The A2 graph models a conservative first set of five data resources through explicit contracts in `tools/data-contracts.cjs`: FilterState, ManualState, physical row visibility, physical column visibility, and Script Properties. It does not infer unlisted resource accesses, branch predicates, live formula callers or deployed trigger state.


## A3 CI regression gate (2026-12-02)

The PR workflow runs `npm run graph:regression` after the generated-artifact freshness check. The checked-in baseline is `analysis/graph-regression-baseline.json`; the checker is `tools/graph-regression-check.cjs`.

The gate rejects:
- new direct-Identifier call-graph cycles;
- unresolved direct-Identifier calls;
- unresolved callbacks not on the explicit allowlist;
- duplicate node IDs, duplicate edges or coalesced edge groups.

The only current unresolved callback allowlisted is `MENU:showGitHubBootstrapGuide` in `core/githubUpdater.gs` (AUD-015). The allowlist does not prevent the callback from being fixed; if it resolves, the gate remains green. `npm run graph:check` separately ensures the generated JSON and Mermaid artifacts are current.

The new regression tests verify the passing baseline and rejection of a synthetic cycle, new unresolved callback, and duplicate/coalesced graph relationship. Latest CI run `46821625236` passed on HEAD `e80e867cba58ac6602f6fe654a258d5bc446565c`.


## Mermaid diagram labels are sanitized

The AST inventory and generated graph JSON preserve source-location metadata. The Mermaid renderer applies a separate display-safety transformation in `tools/graph-generator.cjs` (`mermaidLabel()`): characters that can conflict with Mermaid syntax or GitHub HTML-entity decoding are replaced with visually similar Unicode characters. For example, ordinary parentheses, square brackets, quotes, vertical bars and ampersands may appear as `（ ）`, `［ ］`, `＂`, `¦` and `＆` in diagram labels.

This transformation affects only rendered Mermaid labels. It does not alter parsed source, AST inventory records, or `analysis/graph.json`. Therefore a diagram label is a readable visual hint, not a lossless/copyable JavaScript expression. Follow the source file and source coordinates/offsets for exact code.


## Expression-rooted member-call classification gap (2026-12-03)

A review of the generated `core` diagram found that some statically identifiable member calls are currently emitted as `DYNAMIC`. In `tools/ast-inventory.cjs`, `staticCallMemberPath()` only walks a `MemberExpression` chain until it reaches an `Identifier`. If the receiver root is another expression (for example a `CallExpression`, `NewExpression`, or RegExp literal), the helper returns `null` and the call is added to `dynamicCalls`.

Examples requiring regression coverage:

- `/^[a-f0-9]{40}$/i.test(value)` — statically named method `test`;
- `new Date().toISOString()` — statically named method `toISOString`;
- `PropertiesService.getScriptProperties().getProperty(name)` — statically named method `getProperty` on a call-result receiver;
- `previousManifest.files.filter(predicate).map(mapper)` — statically named methods on a member/call-result chain.

Expected semantics:

- Emit a member-call inventory record when the callee's member name is statically known, even if its receiver is an expression.
- Preserve the exact callee/source expression and source coordinates. Record a receiver path only when one can be represented without guessing.
- Keep computed/unknown callees such as `object[methodName]()` in the dynamic category unless the property can be statically resolved.
- Do not infer that a member target is a project function or a particular Apps Script service. This is classification of invocation syntax, not dynamic dispatch resolution.

Implementation scope: update `tools/ast-inventory.cjs`, `tools/graph-generator.cjs`, focused AST/graph tests, generated graph artifacts and regression expectations. This is a tooling-only change; Apps Script runtime source must remain unchanged.

**Status:** IN PROGRESS — initial implementation is committed: `staticMemberCallInfo()` now classifies expression-rooted member calls with statically known property names and preserves receiver expression metadata. Focused AST tests pass. Full CI and regenerated artifact review are still pending.
