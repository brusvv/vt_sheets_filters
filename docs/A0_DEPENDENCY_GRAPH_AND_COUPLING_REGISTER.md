# A0 — Dependency Graph & Coupling Register

- Repository: `brusvv/vt_sheets_filters`
- Branch: `fix/rank-scroller-next-rank-window`
- Source baseline: `509e44b385a92c9be1e0d7f415b71d6177771902`
- Date: 2026-12-02
- Scope: production Apps Script modules around entrypoints, filters, physical row visibility, sorting, Rank Scroller, locking and diagnostics.
- Change policy: this document is a source-inspection artifact. No runtime source was changed.

## 1. Purpose, confidence and limits

This document maps the runtime responsibilities and the contracts shared by modules. It is intentionally not presented as a complete compiler-generated call graph.

Confidence labels:

- **Confirmed direct edge** — the caller and callee are visible in the inspected source.
- **Confirmed data contract** — modules demonstrably read/write the same sheet region, property namespace, or lock.
- **Conceptual edge** — responsibility-level relationship inferred from the workflow, not necessarily a direct function call.
- **Unverified** — depends on live Apps Script / Google Sheets behavior, trigger installation, or workbook formulas not available in this repository snapshot.

The graph is not a refactoring manifest. It must not be used alone to move files, delete helpers, or change global function names. Apps Script functions are global, menu/trigger-addressable and may also be called from formulas or external integrations.

## 2. System context graph

```mermaid
flowchart TD
    EDIT["Spreadsheet edit event"]
    TRIG["Installable onEdit trigger<br/>handleEdit(e)"]
    MENU["Custom menus in Sheets UI"]
    CFG["CONFIG and tracked-sheet constants"]

    OPS["Filter operations<br/>reset / refresh one / refresh all"]
    FILT["Filter pipeline<br/>applyFilters"]
    DATA["Filter data and engine<br/>read inputs / calculate visibility"]
    FV["Filter visibility<br/>show or hide rows"]
    FS[("_FilterState<br/>FilterState: A:B / D:E / G:H")]
    MS[("_FilterState<br/>ManualState: J:K / M:N / P:Q")]
    SAVE["Menu command<br/>saveManualHiddenRows"]
    MAN["ManualState save/load<br/>content keys and counts"]

    SORTCMD["Sorting menu commands"]
    SORTOP["runManualSortOperation_"]
    RES["Sort visibility resolver<br/>FilterState + ManualState + physical state"]
    PLAN["Visible-row sort planner"]
    TRANS["Staging transfer<br/>C:L snapshot and verification"]

    RANK["Rank Scroller orchestrator"]
    RSTATE[("Script Properties<br/>Energy cache and dirty flags")]
    RENGINE["Rank Scroller engine"]
    RCALC["Rank Scroller calculator"]
    RVIS["Rank Scroller visibility<br/>threshold columns"]

    LOCK["Shared ScriptLock<br/>withProjectLock"]
    PERF["Performance Tracer"]
    SHEETS[("Google Spreadsheet<br/>Novice / Intermediate / Advanced<br/>Options / RankReqs")]

    EDIT --> TRIG
    MENU --> SAVE
    MENU --> SORTCMD
    SAVE --> MAN
    TRIG --> OPS
    TRIG --> RANK
    TRIG -. reads .-> CFG
    OPS --> FILT
    FILT --> DATA
    FILT -. AutoSort when enabled .-> RES
    FILT --> FV
    FILT -. reads/writes .-> FS
    FV --> SHEETS
    FV -. persists visibility .-> FS
    MAN -. reads/writes .-> MS
    MAN -. reads visibility metadata .-> FS
    SORTCMD --> SORTOP
    SORTOP --> RES
    RES -. reads .-> FS
    RES -. reads .-> MS
    RES -. reads physical visibility .-> SHEETS
    SORTOP --> PLAN
    PLAN --> TRANS
    TRANS --> SHEETS
    OPS --> RANK
    RANK --> RSTATE
    RANK --> RENGINE
    RENGINE --> RCALC
    RENGINE --> RVIS
    RENGINE --> SHEETS
    OPS -. lock .-> LOCK
    SORTOP -. lock .-> LOCK
    MAN -. lock .-> LOCK
    RANK -. state-operation lock .-> LOCK
    LOCK -. instrumentation .-> PERF
    TRIG -. instrumentation .-> PERF
    OPS -. instrumentation .-> PERF
    FILT -. instrumentation .-> PERF
    SORTOP -. instrumentation .-> PERF
    RANK -. instrumentation .-> PERF
    CFG -. configures .-> OPS
    CFG -. configures .-> FILT
    CFG -. configures .-> SORTOP
    CFG -. configures .-> RANK

    LEGEND["Solid arrows: execution / delegation<br/>Dashed arrows: shared data, configuration or cross-cutting dependency"]
```

Solid arrows show execution or delegation paths. Dashed arrows show shared data, configuration, locking or instrumentation dependencies; they are not necessarily direct function calls. The diagram groups source files by responsibility and does not imply a separate runtime namespace or class boundary.



### 2.1 Event and menu boundary correction

The spreadsheet edit event and custom menu invocation are separate entry mechanisms. The installable edit trigger invokes `handleEdit(e)`; menu callbacks invoke the selected public menu function directly. The graph therefore models `EDIT → TRIG` and `MENU → SAVE/SORTCMD` rather than treating the entire Sheets UI as a direct caller of the edit handler. This is an execution-boundary distinction, not a runtime-code change.



### 2.2 AutoSort is embedded in the filter pipeline

The manual sort menu is not the only caller of the visibility resolver and planner. When AutoSort is enabled, `applyFilters()` reads C:L, resolves FilterState + ManualState + physical visibility, and invokes `sortScenarioBlocksDetailed_()` before preparing and applying the new filter visibility. The graph now includes this second entry path: `FILT → RES → PLAN → TRANS`. The transfer feature flag is shared by ManualSort and AutoSort. With the flag disabled, a changed plan returns `TRANSFER_NOT_VERIFIED`; `applyFilters()` records `sortChanged = false` and continues its filtering pipeline, unless visibility resolution itself fails and requires a fail-closed abort. This is intentional current behavior, but it means “AutoSort enabled” does not mean row order will actually change while the transfer gate is closed.

## 3. Confirmed execution paths

### 3.1 Spreadsheet edit → filtering → Rank Scroller

For tracked gameplay sheets:

1. Installable trigger invokes `handleEdit(e)`.
2. `handleEdit` classifies the edit against `CONFIG`: filter settings (`I1`, `J1`), scenario name (C), score (E), Dots (I), and Rank Scroller-specific threshold/data ranges.
3. Rank-relevant edits mark the sheet dirty via `markRankSheetDirty(sheetName)`.
4. When a filter-relevant edit is detected, `handleEdit` invokes `refreshFiltersAndRanks(...)`, with auto-sort skipping determined by whether the edit is a scenario/score change, and Rank Scroller update requested only when classified as relevant.
5. `refreshFiltersAndRanks` acquires `ScriptLock`, reads Options, calls `applyFilters`, flushes Spreadsheet changes, then calls `rankScroller` when requested.
6. `rankScroller` validates configured sheet names, loads Script Properties and Options, selects all/dirty/target sheets, delegates each selected sheet to `hideUnhideColumnsForNamedRange`, and saves changed Energy properties / clears dirty markers after successful processing.
7. Engine reads Energy and threshold values; Calculator selects the threshold window; Visibility applies column show/hide operations.

Important: an edit can be filter-relevant without requiring Rank Scroller, or Rank-Scroller-relevant without requiring filtering. Options edits have their own route in `handleEdit`.

### 3.2 Menu reset → filtering → Rank Scroller

`resetFilters()` acquires the shared lock, clears `I1:J1`, calls `applyFilters`, flushes, then calls `rankScroller` for the active tracked sheet. This is a separate user-command route from the edit handler.

### 3.3 Manual sort → resolver → planner → transfer gate

1. Menu actions `manualSortByScoreDesc`, `manualSortByScoreAsc`, and `manualSortByDots` call `runManualSortOperation_`.
2. The operation acquires `withProjectLock`, reads C:L and identifies the last scenario row.
3. `readSortVisibilityContext_` resolves filter-hidden, manually hidden, and physical visibility state.
4. `sortScenarioBlocksDetailed_` creates a visible-row plan through `buildVisibleScenarioSortPlan_`.
5. Before transfer, `CONFIG.visibleSortTransferEnabled` must be exactly `true`. Current config sets it to `false`; therefore the operation returns `TRANSFER_NOT_VERIFIED` and displays a blocking toast. The staging transfer is not executed.
6. The transfer implementation, if enabled, has staging, snapshot and verification/recovery logic, but Node tests do not establish Google Sheets live round-trip fidelity.

### 3.4 Auto-sort inside filtering

`applyFilters` reads inputs and, when Auto Sort is enabled and not skipped, resolves sort visibility and enters the scenario sorting path. This is distinct from the explicit manual sort menu path, although the visible-row sorting components are shared. Because the transfer feature flag is globally disabled, the automatic sorting route also requires careful review of its handling of a blocked transfer result; live behavior is not inferred beyond inspected branches.

### 3.5 Save Manual Hidden Rows

`saveManualHiddenRows()` is a direct menu command. It reads C:L, reads FilterState metadata and the filter-visibility vector, then inspects physical row-hidden state to determine which rows should be stored as ManualState content keys. ManualState stores content-derived keys/counts, not row numbers.

## 4. Shared state and persistence contracts

| Resource | Owner / writer | Readers | Contract / risk |
|---|---|---|---|
| `CONFIG` | `config/config.gs` | entrypoints, filtering, sorting, Rank Scroller | Global static workbook schema and feature flags; changes have cross-module impact |
| `_FilterState!A:B` | FilterState / FilterVisibility | filter restore and sort resolver | Novice visibility + LastRow metadata |
| `_FilterState!D:E` | FilterState / FilterVisibility | filter restore and sort resolver | Intermediate visibility + LastRow metadata |
| `_FilterState!G:H` | FilterState / FilterVisibility | filter restore and sort resolver | Advanced visibility + LastRow metadata |
| `_FilterState!J:K`, `M:N`, `P:Q` | ManualState | filtering and sorting resolver | Content-key + count lists, with duplicate-key multiplicity |
| `_FilterState!R:U` | Energy Mask (feature disabled) | potential formula consumers | Derived visibility/mask block; currently disabled and no production sheets configured |
| Script Properties `rankDirty_*` | RankScrollerState | Rank Scroller orchestrator | Dirty flags are cleared only after successful sheet processing |
| Script Properties Energy cache/options snapshot | Rank Scroller | Rank Scroller | Cached Energy and previous option values used to avoid unnecessary work |
| Physical row visibility | FilterVisibility / user actions | ManualState and sort visibility resolver | External workbook state; must agree with the saved FilterState/ManualState interpretation |
| Physical column visibility | Rank Scroller Visibility | workbook UI | Rank threshold presentation state |
| ScriptLock | `withProjectLock` | filter operations, sorting, ManualState, Rank Scroller state writes | Project-wide serialization boundary |
| Performance Tracer | `performance/perf.gs` | cross-cutting callers | Diagnostic-only; lock lifecycle deliberately protects against tracer errors |

### Visibility contract

Visibility is a three-source contract, not one boolean:

- **FilterState** represents rows that pass the automatic filtering rules.
- **ManualState** represents content-keyed user exclusions and duplicate multiplicity.
- **Physical row visibility** is the actual Google Sheets row hidden/shown state.

The sort resolver compares/reconciles these inputs before planning a move and can fail closed when it cannot establish a consistent mapping. Filtering applies visibility and updates FilterState without treating ManualState as disposable state. ManualState Save uses the current FilterState to avoid saving filter-hidden rows as manual exclusions.

A structural row change (insert/delete/reorder) can invalidate positional FilterState even when LastRow appears plausible. This is the contract behind AUD-010.

## 5. Coupling register

| ID | Coupling hotspot | Evidence | Risk / consequence | Required guard or test |
|---|---|---|---|---|
| C-01 | `handleEdit` is a multi-domain router | Direct branches for RankReqs, Options, tracked sheets; invokes filtering and Rank Scroller routes | Small changes in edit classification can silently skip or over-trigger downstream work | Table-driven tests over edited sheet/range → expected routed operations |
| C-02 | FilterState ↔ ManualState ↔ physical row visibility | Shared _FilterState sheet; filter engine reads/writes; ManualState saves content keys; sort resolver reads both and physical state | Stale or ambiguous mapping can hide/show or sort the wrong physical records | End-to-end matrix for filter-hidden, manually hidden, user-unhidden, duplicate rows and structural edits |
| C-03 | Sorting shares the filtering visibility model | Manual and AutoSort paths call `readSortVisibilityContext_`; sort resolver depends on the state produced by filtering | Sorting can be blocked when state snapshots are stale or inconsistent; visibility semantics duplicated across flows | One source-of-truth contract and shared integration tests |
| C-04 | Sorting has two execution front doors | Menu command and AutoSort inside `applyFilters` | A fix to one entry path may leave the other path broken or inconsistent | Verify manual and automatic sort with the same fixture and transfer result contract |
| C-05 | Global ScriptLock is a broad shared resource | Filter operations, manual sort, ManualState Save, Rank Scroller state writes use `withProjectLock` | Contention/timeout affects otherwise unrelated user actions; future nested acquisition could deadlock/timeout | Lock lifecycle tests + concurrent integration tests; document locked vs already-locked helper contracts |
| C-06 | Rank Scroller orchestration/state/engine are split across files | `rankScroller`, `rankScrollerState`, `rankScrollerEngine`, calculator and visibility modules share arguments/properties | Signature/config/property changes require coordinated updates | Contract tests for options, dirty markers, energy cache and target-sheet validation |
| C-07 | Edit handler dirty-mark precedes filter refresh | `handleEdit` marks dirty then calls filter refresh; both operations use the same project lock but as separate lock transactions | A time window exists between dirty write and refresh; concurrency behavior requires explicit verification | Simulate concurrent edit / rank run / refresh around the transition |
| C-08 | Performance Tracer is wired into most orchestration paths | Parent trace threaded through trigger, filter, sort and rank operations; lock wrapper can own a trace | Diagnostic changes can create noisy or misleading timings if parent ownership or intervals are wrong | Unit-test interval merge/root/exclusive accounting; diagnostics must never change business outcome |
| C-09 | Feature flags gate incomplete/experimental flows | `visibleSortTransferEnabled=false`, `resolverBatchVisibilityEnabled=false`, Energy Mask disabled | User-facing feature may be intentionally unavailable; enabling a flag without integration acceptance can risk workbook data | Explicit feature-gate matrix and documented live acceptance per flag |
| C-10 | Custom function `energy()` reads active-sheet state | See AUD-011 in central audit | Formula output may depend on active UI sheet and hidden J2 range | Explicit formula input dependency + multi-sheet recalculation test |

### Hotspots requiring particular care

#### H1 — Visibility state as a distributed invariant

FilterVisibility, FilterState, ManualState and SortVisibility all participate in what "visible row" means. Their responsibilities are distinct but the invariant crosses module boundaries. Do not consolidate by simply deleting one layer: the three state sources have different semantics.

#### H2 — Sorting pipeline is safer than currently usable

Resolver and planner are designed to reject ambiguous state, and transfer has a verification gate. At the inspected baseline, the gate is disabled. Thus the user-facing result is no movement even when planning succeeds. This is tracked as AUD-009, not as evidence that the planner itself is defective.

#### H3 — Rank Scroller uses a separate state plane

Filter/Manual state is stored in the hidden spreadsheet sheet; Rank Scroller state uses Script Properties. The lock is shared, but the persistence stores and consistency protocols differ. Do not treat Energy cache or dirty markers as substitutes for FilterState.

## 6. Dependency rules and module ownership

| Layer / cluster | Owns | Should not become responsible for |
|---|---|---|
| Config | Workbook coordinates, sheet names, feature flags, trigger ranges | Runtime orchestration or mutable state |
| Entrypoints / Triggers | Menus and routing of onEdit events | Business rules or persistence implementation |
| Filter Operations | Locked multi-step filter workflows and orchestration | Low-level row hide/show implementation |
| Filter Engine / Data | Pure/near-pure rule calculation and normalized input reads | Script Properties or menu routing |
| Filter Visibility | Applying row visibility and publishing FilterState | Editing ManualState content keys |
| FilterState | Filter visibility snapshots, layout/migration | Manual exclusion identity policy |
| ManualState | Content identity, duplicate counts, explicit user save | Calculating Dots/TOP filter decisions |
| Sort Visibility | Validating state snapshots and physical visibility | Performing row data transfer |
| Sort Planner | Ordering visible rows within scenario blocks | Google Sheets API writes |
| Sort Transfer | Staging, batch writes, verification and recovery | Choosing sort semantics |
| Rank Scroller Orchestrator | Dirty selection, options, cached Energy, orchestration | Implementing threshold-window calculation |
| Rank Scroller Engine | Sheet read, energy freshness checks, orchestration per sheet | Owning Script Properties persistence |
| Rank Scroller Calculator | Pure threshold-window target calculation | Spreadsheet I/O |
| Rank Scroller Visibility | Applying show/hide columns | Deciding whether a sheet is dirty |
| Lock Manager | Lock acquire/release and lock lifecycle diagnostics | Feature-specific business decisions |
| Performance Tracer | Timings/events and aggregation | Affecting success/failure of business operations |

## 7. Test topology and missing integration coverage

Existing focused Node suites include:

- Filter modes and filter-state golden tests.
- Energy Mask unit/integration tests (the production feature is disabled by configuration).
- Sort visibility API, visible sort planner, transfer and integration suites.
- Rank Scroller calculator and dirty-state/isolation tests.
- Performance Tracer wrapper tests.
- Updater and bootstrap tests.

The current test topology is feature-oriented. From the inspected tree there is no single suite that exercises the full workbook workflow from edit event through filter visibility, ManualState preservation, sort and Rank Scroller column visibility.

Recommended cross-module acceptance matrix:

1. Edit Dots filter cell → correct filter refresh, unchanged ManualState, Rank Scroller refresh as configured.
2. Edit Mode filter cell → filtering only, no unintended Rank Scroller work.
3. Edit Score/Scenario → filtering + auto-sort route + Rank Scroller dirty/refresh path.
4. Save ManualState after filtering → filter-hidden rows excluded, manually hidden visible-to-filter rows recorded by content key.
5. Delete/insert/reorder rows before Save ManualState → stale FilterState rejected (AUD-010).
6. Manual sort with filter-hidden and manual-hidden rows, including duplicate C:L keys → only intended visible rows move and hidden records remain stable.
7. AutoSort enabled vs manual sort menu → same ordering semantics and transfer result contract.
8. Transfer disabled → explicit no-op, no source mutation; transfer enabled only after live round-trip acceptance.
9. Concurrent edit, dirty marker update, filter refresh and Rank Scroller run → no lost dirty state or stale Energy commit.
10. RankReqs or Options changes → exact target sheet set, no unrelated handler execution.

Node mocks are not proof of actual Apps Script event delivery, Google Sheets row/column visibility, formula recalculation, staging copy semantics or concurrent trigger scheduling. These require a disposable Google Spreadsheet.

## 8. Open questions / next audit steps

- Complete call-reference analysis for legacy sort helpers and determine whether any are reachable through menu, trigger, tests or dynamic invocation.
- Verify AutoSort behavior when transfer is gated off: confirm whether the filter operation reports partial/non-success, and ensure it does not falsely imply that sorting occurred.
- Inspect all direct SpreadsheetApp and Advanced Sheets API operations in the visibility and transfer paths.
- Inspect the precise filter mode rules and how ManualState keys are consumed in AutoSort vs manual sort.
- Add a combined handler-routing test for all sheet/range categories.
- Add project-wide lock timeout/contention and dirty-marker concurrency tests.
- Perform live disposable-workbook acceptance before enabling any experimental flags.

## 9. Related audit records

- [Central code audit](./CODE_AUDIT.md)
- [Sorting bugs](../sorting/BUGS.md) — AUD-003 and AUD-009
- [Filtering bugs](../filtering/BUGS.md) — AUD-001 and AUD-010
- [Core bugs](../core/BUGS.md) — AUD-005, AUD-006, AUD-008 and AUD-011
- [Test gaps](../tests/BUGS.md) — missing regression and integration coverage
- [Visible sort transfer acceptance notes](./visible-sort-transfer.md)
- [Visibility probe](./visibility-probe.md)


## 10. A0.1 — static entrypoint and global-namespace audit

### 10.1 Entrypoint inventory

| Entry point | Registered by / invoked from | Downstream path | Notes |
|---|---|---|---|
| `onOpen()` | Google Sheets open event | Builds Dots Filter, Sorting, Rank Scrolling Setup menus; calls `onOpenGitHubUpdater_()` | Menu construction is separate from edit routing |
| `handleEdit(e)` | Installable trigger created by `createTriggers()` | Routes RankReqs, Options and tracked gameplay sheet edits | Main multi-domain event router |
| `resetFilters()` | Dots Filter menu | Lock → `applyFilters` → flush → `rankScroller` | Active tracked sheet only |
| `saveManualHiddenRows()` | Dots Filter menu | ManualState save path | Uses filter/physical visibility context |
| `duplicateScenario()` | Dots Filter menu | Scenario operations | Separate mutation workflow |
| `manualSortByScoreDesc()`, `manualSortByScoreAsc()`, `manualSortByDots()` | Sorting menu | `runManualSortOperation_` → resolver → planner → transfer gate | Transfer currently disabled |
| `createTriggers()` | Rank Scrolling Setup menu | Deletes selected handler-name triggers and creates installable `handleEdit` | Ownership risk AUD-005 |
| `forceRankScroller()` | Rank Scrolling Setup menu | Forces Rank Scroller synchronization | Public manual maintenance action |
| `energy()`, `getRank()`, `matchColor()`, `showNextRank()` | Google Sheets formulas | Custom-function calculations | Formula entrypoints are not covered by onEdit tests |

### 10.2 Global namespace coupling

Apps Script source files are concatenated into a shared project namespace; directory boundaries do not provide module isolation. The codebase uses global function declarations, global `const CONFIG` and `RANK_TRACKED_SHEETS`, and helper functions ending in `_` as a naming convention rather than an access-control boundary.

Consequences:

- Renaming a global function can break menu strings, trigger handler names, spreadsheet formulas, or external callers even if local references are updated.
- A file move does not create an import boundary.
- Duplicate global declarations can override/compete according to Apps Script project semantics; serializer duplicate declaration is already recorded as AUD-002.
- Static call-graph scans must separately account for string-based callbacks (menu/trigger), formula names, and indirect/dynamic calls.

### 10.3 Confirmed multi-cell Options routing overlap — AUD-013

In `handleEdit(e)`, `autoSortChanged` and `hideEmptyScoresChanged` are evaluated independently. A single pasted/edited range intersecting both `Options!A6` and `Options!A7` enters both branches:

1. `refreshAllFiltersAndRanks()` filters all tracked sheets and then runs Rank Scroller.
2. `refreshAllFiltersOnly()` filters all tracked sheets again.

Both operations read the already-updated Options values. The second full filter pass is redundant for this event. This is a confirmed duplicate-work path, not evidence of incorrect workbook data. See AUD-013 in the central audit and `core/BUGS.md`.

### 10.4 Static scan limitations and unresolved cycles

This pass confirms the explicit entrypoint strings and the major direct orchestration calls inspected above. It does **not** certify the absence of all call cycles: a complete machine-generated call graph requires retrieving and parsing every source file in one local snapshot, including string-based callbacks and formula references. Dynamic dispatch, Apps Script services and external formula callers cannot be inferred from direct-call edges alone.

Recommended next validation:
- Export a pinned branch snapshot and run AST-based symbol definition/reference analysis over all `.gs` files.
- Add a separate registry for menu callback strings, trigger handler strings and custom function names.
- Check duplicate global function/constant definitions.
- Detect strongly connected components among direct function calls, then manually review intentional recursion/indirection.
- Compare every public entrypoint against at least one test or a documented live acceptance case.


### 10.5 A1 AST cross-check (2026-12-02)

The AST inventory now provides a reproducible cross-check of the A0 entrypoint map:

- 18 menu registrations are detected across the primary menus and GitHub Updater nested menu.
- One installable trigger registration is detected: `ScriptApp.newTrigger('handleEdit')`.
- One simple trigger declaration is detected: `onOpen()`.
- All statically discovered menu/trigger targets resolve to global definitions except `showGitHubBootstrapGuide` in `core/githubUpdater.gs` (AUD-015).
- The A0 entrypoint table captures the primary workbook commands and formula entrypoints. The AST callback registry adds coverage for GitHub Updater menu actions that were not enumerated individually in the table.
- The A1 direct-call graph currently reports 662 resolved direct Identifier calls, 81 local-shadowed calls excluded from global resolution, 348 known JavaScript global calls, 1 dynamic call and 0 direct-call SCC cycles.

This is a static source cross-check, not live proof that the Sheets menus or installable trigger are present in a deployed workbook. The AST scan does not yet resolve MemberExpression calls or formula references outside checked-in fixtures. A0 remains the responsibility/data-contract map; A1 is the source-derived symbol/callback inventory. Differences between the two must be reviewed rather than mechanically overwritten.



### 10.6 A2 graph reconciliation (2026-12-02)

**Reconciliation snapshot:** branch `fix/rank-scroller-next-rank-window`, source snapshot `009c895d32167848d002e3edfda21d9ce45f47a3` (AST caller-ownership correction, explicit data contracts, and exact dynamic-call site identity).

The current generated graph contains 1,367 nodes and 2,916 source-site-distinct edges:
- `CALL`: 662 direct Identifier calls resolved to project globals;
- `CALLBACK`: 20 registered callback / platform-entrypoint relationships;
- `CONFIG`: 218 static CONFIG member accesses;
- `DYNAMIC`: 297 non-static/dynamic callee sites;
- `MEMBER_CALL`: 1,699 statically represented MemberExpression call paths, without asserting that a target is a project function or a particular Apps Script API;
- `READS`: 11 explicit resource-read relationships;
- `WRITES`: 9 explicit resource-write relationships.

The graph has 0 duplicate node IDs, 0 duplicate edges, 0 coalesced occurrences, and 1 unresolved callback node. Five explicit data resources are represented: FilterState, ManualState, physical row visibility, physical column visibility, and Script Properties. The Mermaid document contains 300 bounded diagrams across the 9 source-file subsystems; maximum diagram size is 2,399 characters. Directory names are graph labels only; they do not imply Apps Script module isolation.

#### A0 execution-path crosswalk

| A0 responsibility / path | Source-derived evidence in A2 | Reconciliation |
|---|---|---|
| `onOpen` builds menus and invokes the updater menu builder | Direct `onOpen → onOpenGitHubUpdater_` call plus 18 menu callback registrations | Confirmed. Menu callbacks are represented as `CALLBACK`, not ordinary direct calls. |
| Installable edit trigger → `handleEdit`; simple open trigger → `onOpen` | `INSTALLABLE_TRIGGER` callback to `handleEdit`; `SIMPLE_TRIGGER` entry for `onOpen` | Confirmed statically; deployment state in a live spreadsheet is not verified. |
| `handleEdit` routes Options, tracked-sheet and RankReqs edits | Direct calls to `refreshAllFiltersAndRanks`, `refreshAllFiltersOnly`, `refreshFiltersAndRanks`, `runRankScroller`, and dirty-state helpers | Confirmed as possible call paths. The AST graph does not encode branch predicates or prove which path a particular edit takes. |
| `refreshFiltersAndRanks` → filter → flush → Rank Scroller | Its `withProjectLock` callback contains `applyFilters`, `SpreadsheetApp.flush` and `rankScroller` calls | Confirmed. The callback is a separate caller node, `callback:withProjectLock@172`. |
| `resetFilters` → filter → flush → Rank Scroller | Its `withProjectLock` callback contains `applyFilters`, `SpreadsheetApp.flush` and `rankScroller` calls | Confirmed. The callback is represented as `callback:withProjectLock@19`. |
| Manual sort menu → resolver → planner → transfer gate | Menu callbacks point to the three public sort commands; each command calls `runManualSortOperation_`; its lock callback calls `readSortVisibilityContext_` and `sortScenarioBlocksDetailed_` | Confirmed. The transfer gate is a CONFIG/runtime contract, not inferred from call edges. Current `visibleSortTransferEnabled` is `false`. |
| AutoSort inside `applyFilters` | Direct calls from `applyFilters` to `readSortVisibilityContext_` and `sortScenarioBlocksDetailed_` | Confirmed as a second sorting front door, distinct from the manual menu path. |
| FilterState + ManualState + physical row visibility | `saveManualHiddenRows` and `readSortVisibilityContext_` read FilterState/ManualState; manual save and resolver also inspect physical row visibility | Confirmed by source inspection and explicit `READS`/`WRITES` edges for the named accessors. The model is curated and intentionally not a complete inferred data-flow graph. |
| Shared ScriptLock | Ten direct call sites invoke `withProjectLock`, including filter operations, ManualState save, manual sort, Rank Scroller and dirty-state helpers; `withProjectLock` itself uses the Apps Script lock service | Confirmed by source inspection and call edges. A2 does not yet model a typed shared-lock resource edge. |
| Performance Tracer | Orchestration modules call shared `triggerPerf*` / `operationPerf*` helpers | Confirmed by direct call edges. Timing ownership and whether instrumentation affects outcomes remain runtime/test concerns. |
| Rank Scroller state plane | Orchestrator calls state helpers for Script Properties and dirty markers; the underlying implementation uses PropertiesService | Confirmed by source inspection and explicit `READS`/`WRITES` edges for the Rank Scroller property accessors. The resource is project-wide; Rank Scroller uses Energy/options snapshots and `rankDirty_*` keys. |
| Custom formula entrypoints | Global definitions include `energy`, `getRank`, `matchColor`, and `showNextRank` | Definitions are confirmed; formula invocations in the live workbook are unavailable and cannot be inferred from this repository snapshot. |

#### Discrepancies and scope boundaries

1. **Nested callback ownership was inaccurate before this reconciliation.** The AST visitor passed the call expression's ancestor list to `functionOwnerName()`. For a call inside an inline callback, the final ancestor could be the VariableDeclarator of the call result, so `applyFilters()` appeared to belong to `filterResult`, and `readSortVisibilityContext_()` to `visibilityContext`. The visitor now passes the actual ancestors of the nearest enclosing function. The regenerated graph uses callback nodes such as `callback:withProjectLock@172`; the A0 execution paths now have matching source-derived edges. Regression tests cover the filter and manual-sort lock callbacks.
2. **Graph classification metrics changed after expression-rooted member-call support.** The committed and CI-regenerated graph now agree on 1,310 nodes / 2,916 edges: 3 `DYNAMIC`, 1,993 `MEMBER_CALL`, and 662 direct-Identifier `CALL` edges (plus the curated `CALLBACK`, `CONFIG`, `READS`, and `WRITES` relationships). Clean-checkout generation, deterministic output, and committed-tree equality passed on PR #21 HEAD `3bc0bbe` (2026-12-04). The 662 `CALL` edges remain direct Identifier calls and are not interchangeable with member calls.
3. **A0 includes conceptual and shared-state relationships that are not direct calls.** A2 now emits 11 `READS` and 9 `WRITES` edges for five explicitly reviewed resources. These edges come from `tools/data-contracts.cjs`, which names the accessor function, resource, source location and evidence. This is a conservative, curated first slice—not a claim that all state flow has been discovered. Shared-lock and feature-gate semantics remain separate from `READS`/`WRITES`; no inferred edges are fabricated.
4. **A2 covers the complete checked-in `.gs` tree**, including bootstrap, updater, performance, experiments and scenario helpers. A0 intentionally emphasizes production execution paths and coupling risks. Extra graph subsystems are scope expansion, not contradictions.
5. The unresolved menu target `showGitHubBootstrapGuide` remains AUD-015. The other statically discovered menu and trigger targets resolve to global definitions. This does not establish that triggers are installed in the deployed spreadsheet.

**A0 ↔ A2 result:** the major execution paths, entrypoint registrations and first set of shared-state contracts in A0 are reconciled against the current AST graph. Remaining gaps are explicitly limited to additional resource contracts not yet listed, live workbook formula callers, runtime event delivery, and branch-condition semantics. No runtime Apps Script source was changed.


## 8. Generated Mermaid label fidelity

The generated dependency diagrams use sanitized display labels. In `tools/graph-generator.cjs`, `mermaidLabel()` replaces potentially structural ASCII characters in source-derived labels with visually similar Unicode characters so that Mermaid and GitHub's HTML-entity handling do not reinterpret label content. Examples include `(` → `（`, `[` → `［`, `"` → `＂`, `|` → `¦`, and `&` → `＆`.

These substitutions are intentional and presentation-only. A Mermaid label is not an exact source-code excerpt and must not be copied back into Apps Script. The source code and `analysis/graph.json` remain unchanged; use the edge's source file and line/column/offset metadata to inspect the exact expression. This distinction applies to generated Mermaid diagrams, not to the manually authored system-context diagram above.


## 10.7 AST graph semantics follow-up and execution order (2026-12-03)

**Implementation update (2026-12-03):** `staticMemberCallInfo()` recognizes statically named member calls over expression receivers; the graph retains receiver expression metadata and uses `static-member-name` confidence. Full Node tests, AST inventory, graph regression, Mermaid validation and browser tests passed on the implementation revision. A separate artifact-drift defect was then found: the workflow ran `graph:build` before `graph:check`, so the check validated freshly regenerated working-tree files rather than the committed artifacts. The workflow now uploads generated artifacts and compares them with the committed tree. The generated artifact ZIP reports 1,310 nodes / 2,916 edges, including 1,993 `MEMBER_CALL` and 3 `DYNAMIC`; the checked-in graph JSON remains stale until synchronized.

A review of the generated `core` diagram and AST implementation identified a classification gap: `staticCallMemberPath()` handles member-call paths rooted in an Identifier, but expression-rooted chains can be placed in `dynamicCalls` even when the member name is statically known. Examples include regex literal `.test()`, `new Date().toISOString()`, and chained calls such as `PropertiesService.getScriptProperties().getProperty()`.

This is a static-analysis/tooling limitation, not a runtime Apps Script finding. It should be addressed before additional full-graph layout work.

**Execution order**

1. **AST inventory:** recognize static member names on expression receivers; retain truly computed/unknown callees as dynamic.
2. **Graph generator:** emit `MEMBER_CALL` for statically known methods and `DYNAMIC` only for unresolved/computed callees; retain source expression and source-site coordinates.
3. **Regression coverage:** add positive fixtures for RegExp, `new`, call-result receivers and chained calls; add negative fixtures for computed unknown methods.
4. **Artifact regeneration:** update JSON, Mermaid, regression baseline only when metric changes are explained; verify deterministic output and source-site uniqueness.
5. **Interactive graph:** after semantic acceptance, improve full-graph navigation with file groups, abstraction levels, edge-type styling and progressive disclosure.

**Do not** treat a method call as a project-global function call merely because its method name is static. `MEMBER_CALL` records a statically named member invocation; it does not assert that the target is a project function or a particular Apps Script API. Do not invent receiver identity or dynamic dispatch targets.

**Acceptance gate:** analyzer and generator tests, `graph:check`, `graph:regression`, Mermaid validation and interactive browser tests pass on the same SHA. Apps Script runtime files remain untouched.



## 10.8 Interactive graph routing and generated-artifact status correction (2026-12-04)

The historical note in §10.7 that the checked-in graph JSON remained stale describes the intermediate state at the time of that entry. It is superseded by the later AUD-017 correction: the generated graph artifacts were synchronized, and the workflow now verifies generated output against the committed tree rather than checking only after overwriting it.

Latest implementation/test verification before the documentation-only follow-up commits: PR #21 HEAD `2474e25fbe8d469951f0c819e52feafd088d0728`. The subsequent commits in this documentation update changed Markdown files only:
- Graph inventory: 1,310 nodes / 2,916 edges.
- AST inventory, deterministic regeneration, Mermaid validation, graph regression and committed-tree equality all passed in both push and pull_request Node workflows.
- Exact CI evidence is recorded in `docs/TEST_LOG.md`; AUD-016 and AUD-017 remain closed.

The interactive full-graph router is still experimental. Flat ELK routes all 2,916 edges with zero measured node collisions and unrelated-card obstructions, but its canvas remains large. Naive compound modes are not accepted: `SEPARATE_CHILDREN` omits 2,404 routes, while `INCLUDE_CHILDREN` has a substantially larger canvas and crossing count. The next proposed experiment is a genuine two-level router with local subsystem layouts, a subsystem meta-graph, deterministic boundary ports, and reconstruction of every original edge path.

This routing work is a documentation/visualization concern only. It does not change the source-derived execution graph or Apps Script runtime. See [interactive graph routing design](./graphs/interactive-project-graph.md#two-level-routing-design-to-investigate) and [C.4.3 work plan](./VT_RANK_TRACKER_WORK_PLAN.md) for the experiment contract and acceptance gates.
