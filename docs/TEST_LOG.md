# Test and acceptance log

**Repository:** `brusvv/vt_sheets_filters`  
**Integration branch:** `beta-2`  
**Last updated:** 2026-12-04

This log records reproducible repository checks and keeps automated tests separate from live Google Sheets acceptance. A passing Node suite does not establish Apps Script runtime behavior or validate a real workbook.

## Automated CI history

| Date | PR | Branch / head commit | Scope | Result | Live Sheets |
|---|---:|---|---|---:|---|
| 2026-11-29 | #7 | `fix/energy-mask-unknown-status` · `098a29ca9008a4309587fcf6ed6ade0af5644f9f` | Unknown/corrupt mask status blocks ManualState Save; inactive finish guard result contract | 211/211 passed · run #78 | Not run |
| 2026-11-29 | #8 | `fix/manual-state-save-rollback` · `03172abbf2b5c82314b41afcc6636c1c51d69623` | Best-effort rollback after uncertain metadata, key-list, and tail-clear writes | 213/213 passed · run #80 | Not run |
| 2026-11-29 | #9 | `fix/energy-mask-schema-trust` · `3422926c61033b53cd0fece366670fe0d09d4ccd` | Do not trust old OK status if Energy Mask schema version/header is incompatible | 214/214 passed · run #82 | Not run |
| 2026-11-29 | #10 | `fix/energy-mask-partial-result` · `5cfbaff034512984673169dbd06ab2e8f6586a89` | Propagate PARTIAL_SUCCESS when filtering applies but Energy Mask sync fails | 214/214 passed · run #83 | Not run |
| 2026-11-29 | #11 | `fix/energy-mask-failure-atomicity` · `62af143f4a5f53f5897d7e5c548a963c00bd6826` | Pre-invalidate before filter mutations; publish OK only after mask write and tail cleanup; inject tail-clear and STALE failures | 216/216 passed · run #85 | Not run |
| 2026-11-29 | #12 | `fix/manual-save-mask-partial-result` · `03029f93c62c768e4a4ec2868e58285aa821eda3` | Surface ManualState success with Energy Mask refresh warning when the derived mask remains stale | 217/217 passed · run #87 | Not run |
| 2026-11-29 | #13 | `fix/manual-state-rollback-warning` · `7a92b1cd60dc66c9ab1a742a54b871ae94b0588a` | Surface rollback-step failures when ManualState best-effort restoration is incomplete | 218/218 passed · run #89 | Not run |
| 2026-11-29 | #16 | `fix/manualstate-duplicate-physical-resolution` · `0acf1c373b2c7631cd83d2781afcbb83284611a5` | Resolve physical ManualState rows when Energy Mask is enabled and AutoSort is off; fail closed on ambiguous mapping | 220/220 passed · run #93 | Not run |
| 2026-11-29 | #17 | `fix/rank-scroller-next-rank-window` · `96fe87c1021979d8d4e258f423ab80ce2afbfa90` | Next-rank threshold anchoring, exact Columns Behind offset, boundary coverage for Novice/Intermediate/Advanced, Rank Scroller Energy Mask freshness gate and visibility validation | 230/230 passed · workflow run `46220034822` | Not run |
| 2026-11-30 | #18 | `fix/dots-filter-rank-scroller-refresh` · `e7bac6a92bce601b5e4db499a24e9b7ee9497911` | Refresh Rank Scroller after Dots Filter changes; keep Mode Filter changes filter-only; GitHub Updater default branch/bootstrap/docs alignment and regression tests | 250/250 passed · workflow run `46337032170` (#173) | Not run |
| 2026-12-01 | PR #17 branch documentation follow-up | `fix/rank-scroller-next-rank-window` · `427801452f377a795e54bc39a9a0305cf7844341` | Add folder-level READMEs for config, core, filtering, performance, rankscroller, scenarios, sorting, bootstrap and tests; link them from root README | 254/254 passed · workflow run `46616722927` (#188) | Not run |
| 2026-12-01 | PR #17 audit documentation follow-up | `fix/rank-scroller-next-rank-window` · `bd6ad1d0193dd4b13a35f0f03f516c025ae93702` | Record AUD-006…AUD-008; clean duplicate AUD-005 registry entries | Passed · workflow run `46630211121` (#229), `pull_request` event | Not run |

## Failed CI attempts and corrections

| Date | PR | Head commit | Failure | Correction |
|---|---:|---|---|---|
| 2026-11-29 | #9 | `6154396f2e3da0711d79651e8df3769757cb3e41` | 213/214 passed. The pre-first-run empty mask block was incorrectly classified as an unknown schema, blocking the documented Save-before-first-apply path. | The read-only schema validator now treats a completely empty version+header pair as uninitialized, while rejecting partial or incompatible layouts. Corrected head is recorded above. |
| 2026-11-29 | #14 | `834faa70ef32f95d0c314b6413d664c01444829c` | 218/220 passed. A global filter block on every schema-invalidation failure broke two existing tests that require filtering to continue when the mask schema/header is incompatible. | Closed without merge. Keep filter operations independent from the derived mask; formula consumers must validate version, per-sheet header, and status. |
| 2026-11-29 | #15 | `b5659b55cc9e987623e482005b615c00f23606c2` | 218/219 passed. The duplicate C:L regression test proved that the non-AutoSort FIFO key-count path can exclude a different physical row. | Closed as a reproducer; the test and scoped fix were carried into PR #16. |

## Energy Mask publication failure protocol (F-10)

The write path now uses a fail-closed publication sequence:

1. Mark the sheet mask `STALE` before changing its mask values.
2. Write the new boolean values.
3. Clear the old tail below the current last data row.
4. Publish `OK` only after the preceding operations complete.

For `applyFilters`, a failure to write the initial `STALE` marker blocks the operation before physical visibility or FilterState is changed. A schema/header mismatch is already rejected by the read-time validator and therefore remains fail-closed; filtering can still report its own partial result without writing into an unknown layout.

The integration tests cover:
- Failure to set the initial `STALE` marker: no FilterState or physical visibility mutation.
- Tail-clear failure before its effect, followed by failure of the fallback STALE write: the earlier pre-invalidation still leaves status `STALE`, while the old tail remains physically present.
- Successful publication order: `STALE -> values -> clear tail -> OK`.

These are Node mock tests only. They do not replace the required live disposable Google Sheets fault-injection test.

## ManualState duplicate-key mapping (F-11)

ManualState stores row content keys derived from C:L and counts duplicate keys. In the non-AutoSort path, the legacy key-count fallback can consume the first matching row even when the physically saved exclusion was a later duplicate. PR #15 reproduced this with a test: 218/219 passed and the new physical-row assertion failed.

PR #16 changes the Energy Mask-enabled, AutoSort-disabled path:
- When saved ManualState keys exist, use the existing read-only sort visibility resolver to map keys to validated physical rows.
- When the mapping is valid, use those physical row numbers when building the new visibility and Energy Mask.
- When mapping cannot be validated, allow the filter operation to complete but do not publish a new mask; keep it STALE and return PARTIAL_SUCCESS.
- With Energy Mask disabled, the legacy path is unchanged.

PR #16 CI: 220/220 passed, run #93, head `0acf1c373b2c7631cd83d2781afcbb83284611a5`.

This is Node mock evidence only. It does not prove live Apps Script row visibility, sort interactions, or concurrent behavior. Live disposable-workbook acceptance remains required.

## Live Google Sheets acceptance

No live disposable Google Sheets acceptance is recorded in this log yet.

Required before enabling Energy Mask or merging PR #2:
- Validate on a disposable workbook copy.
- Verify FilterState, ManualState, schema marker, header, status, and mask values.
- Exercise unknown status and schema mismatch over a previously valid OK mask.
- Inject uncertain writes at ManualState metadata, key-list, and tail-clear stages; verify rollback and recovery.
- Inject Energy Mask data-write and tail-clear failures, including failure to mark STALE.
- Verify that partial filter success is surfaced to callers and diagnostics.
- Verify Apps Script lock behavior under actual concurrent executions.
- Verify the formula integration and Rank Scroller freshness contract separately.

Until those gates pass:
- `CONFIG.energyMask.enabled = false`
- `CONFIG.energyMask.sheets = []`
- Do not migrate workbook formulas or enable Energy Mask in the production workbook.

## Rank Scroller consumer audit (F-06)

The current Rank Scroller path reads the Energy cell (M2) and its threshold row in `readRankScrollerSheetData_()`. It does not read the Energy Mask status or schema marker.

This is not currently a proven runtime defect: the current workbook Energy formulas do not consume the Energy Mask columns. The freshness gate becomes mandatory before any formula migration makes M2 depend on the mask.

Required future contract:
- Validate the matching Energy Mask schema/header and per-sheet status before Rank Scroller trusts an Energy value derived from the mask.
- Treat STALE, unknown status, schema mismatch, and missing mask data as a failed Rank Scroller input, not as a valid zero or the last cached Energy.
- On a freshness failure, do not reset the sheet's dirty marker; a later successful mask refresh must allow a retry.
- Add tests for OK, STALE, unknown, schema mismatch, missing layout, and a dirty-sheet retry.
- Keep this gate behind the mask/formula rollout so current pre-mask workbook formulas continue to work.

## Branch cleanup candidates

The following short-lived branches correspond to merged PRs and are safe candidates for deletion after confirming no one needs the branch refs for a local checkout:

- `fix/energy-model-empty-subgroups` (PR #3)
- `test/rank-scroller-calculator-boundaries` (PR #4)
- `fix/rank-scroller-dirty-race` (PR #5)
- `test/getrank-boundaries` (PR #6)
- `fix/energy-mask-unknown-status` (PR #7)
- `fix/manual-state-save-rollback` (PR #8)
- `fix/energy-mask-schema-trust` (PR #9)
- `fix/energy-mask-partial-result` (PR #10)

Long-lived branches that should be retained for now are listed in `BRANCHES.md`.

## Interactive dependency graph — C.4.1 / C.4.2 (2026-12-04)

### C.4.1 accepted baseline

Acceptance commit: `b4e17f8945700ea8c77d857c15e35775d4d81cc1`.

| Workflow | Event | Run | Result |
|---|---|---:|---|
| Node unit tests | push | 47105530354 | PASS |
| Node unit tests | pull_request | 47105543389 | PASS |
| Interactive graph prototype | push | 47105530309 | PASS |
| Interactive graph prototype | pull_request | 47105542786 | PASS |

Node workflow verified unit tests, AST inventory, deterministic graph regeneration, Mermaid syntax, regression baseline, generated-artifact commit, and equality between regenerated outputs and the committed tree.

Graph snapshot at acceptance: **1,310 nodes / 2,916 edges**:
- MEMBER_CALL 1,993
- CALL 662
- CALLBACK 20
- CONFIG 218
- READS 11
- WRITES 9
- DYNAMIC 3

Browser suite at this acceptance point: **9/9 passed**. Coverage included full graph node/edge membership, grouped/unified membership parity, node-rectangle collision checks, keyboard activation, minimap navigation, and semantic zoom. Full graph was checked against the source JSON, not just aggregate totals.

### C.4.2 current change — cross-hierarchy search

Implementation commits:
- `c52359dc70bbbba070e32549c8e5ec9bd6910a2f` — search across the complete graph snapshot and navigate to the selected node in Full graph.
- `499170a06cf2df2dbcc1c9d59dccaf201d5beee6` — browser test for cross-hierarchy search.
- Documentation updates follow in the same feature branch.

New browser acceptance:
1. Start in the subsystem overview.
2. Search for a global symbol that is not necessarily visible in the current hierarchy.
3. Confirm results are sourced from the complete graph and include the node.
4. Select the result.
5. Confirm the view switches to Full graph, the exact node is selected, and its details are shown.

**Status:** PASS on final C.4.2 HEAD `ed66fa477ab48dff4b380e297b7db75b74e2b76b`; both push and pull-request Interactive graph prototype workflows succeeded. Negative cases are covered by the browser suite listed below.

### C.4.2 remaining browser checks

| ID | Check | Status |
|---|---|---|
| C42-SEARCH-01 | Search across all graph nodes from overview/hierarchy | PASS — final HEAD `ed66fa4`, push + PR |
| C42-SEARCH-02 | Navigate to exact node and open details/source metadata | PASS — final HEAD `ed66fa4`, push + PR |
| C42-SEARCH-03 | Duplicate labels, file path, no-result and clear-query behavior | PASS — browser coverage on final HEAD `ed66fa4` |
| C42-EDGE-01 | Both / incoming / outgoing neighborhood and edge emphasis | PASS — browser coverage on final HEAD `ed66fa4` |
| C42-EDGE-02 | Connection-list navigation preserves selection and details | NOT VERIFIED — no dedicated browser assertion identified |
| C42-LAYOUT-01 | Long labels and dense clusters: no node-rectangle collisions | PARTIAL — full-graph node collision assertion passes; dedicated long-label stress case not identified |
| C42-LAYOUT-02 | Edge crossing reduction and label obstruction audit | NOT RUN |
| C42-HIER-01 | Subsystem → file → function/call-site → member/API deep navigation | PARTIAL — hierarchy drilldown tested; full member/API navigation not accepted |
| C42-HIER-02 | Back navigation preserves hierarchy context | PARTIAL — basic back navigation tested; context restoration not fully accepted |
| C42-REG-01 | Full graph node/edge membership remains identical to graph.json | PASS — browser full-graph inventory check on final HEAD `ed66fa4` |

No live Google Sheets acceptance is implied by these graph tests. No Apps Script runtime source was changed as part of C.4.


### C.4.2 implementation update — Related neighborhood highlighting (2026-12-04)

Implementation commits: `e2050c1` (direction/neighborhood logic), `072769b` (related-path styling), `b964d09` / `9b24574` (browser test and assertion correction).

The node detail panel now offers:
- **Both** — all edges remain visible; selected-node incident edges are emphasized and unrelated edges are dimmed.
- **Incoming** — only edges entering the selected node are shown and emphasized.
- **Outgoing** — only edges leaving the selected node are shown and emphasized.
- **Related** — selected-node incident edges plus edges between direct neighbors are shown. Neighbor-to-neighbor edges use a separate dashed style; unrelated nodes/edges are dimmed.

Browser test selects a graph node with incoming and outgoing edges and a connection between its neighbors, then asserts each direction and related-path styling.

| Check | Status |
|---|---|
| Search all hierarchy levels | PASS — interactive workflow on `128b7c8`, push + PR |
| Search result → exact Full graph node | PASS — interactive workflow on `128b7c8`, push + PR |
| Both / Incoming / Outgoing / Related highlighting | CI pending on latest HEAD `9b24574` |
| Search duplicate labels / file path / no results / clear query | NOT RUN |
| Dense/long-label layout and edge routing | NOT RUN |
| Deep architecture explorer navigation | PARTIAL |

**Historical CI note:** The earlier intermediate runs above are retained as history. Final C.4.2 acceptance evidence is recorded below.


### C.4.2 search edge cases added (2026-12-04)

New browser tests in commits `aed3176` and `3c724cb`:
- **C42-SEARCH-03a:** query by source file path and confirm matching results.
- **C42-SEARCH-03b:** no-result query shows an explicit empty-state message.
- **C42-SEARCH-03c:** clearing the query restores the default details panel.
- **C42-SEARCH-03d:** duplicate display labels return all matching node IDs rather than collapsing results.

**Status:** tests added; CI queued on latest branch head. These are NOT PASS until the latest interactive push and PR workflows complete successfully.


### C.4.2 final CI verification — 2026-12-04

Final implementation HEAD: `ed66fa477ab48dff4b380e297b7db75b74e2b76b` (`fix(graph): distinguish related neighbor nodes`).

| Workflow | Event | Run | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47237442101 | PASS |
| Interactive graph prototype | pull_request | 47237448932 | PASS |
| Node unit tests | push | 47237442225 | PASS |
| Node unit tests | pull_request | 47237449002 | PASS |

The browser spec contains 14 named tests (including the subsystem-overview edge-type preservation regression). The Interactive graph prototype workflow completed successfully on both events for the final HEAD; the Node unit workflow also completed successfully on both events. The previous Related-mode failure on `90f3657` is superseded by this successful final-HEAD run.

**Scope of acceptance:** automated CI acceptance for the current graph prototype and Node checks only. It does not constitute live Apps Script / Google Sheets acceptance. The remaining items explicitly marked PARTIAL, NOT VERIFIED, or NOT RUN above remain open; in particular, edge-crossing/label-obstruction review and full deep-navigation acceptance are not claimed.

PR #21 remains Draft pending review of the remaining C.4.2 UX criteria and C.4.3 final graph/architecture acceptance.


### C.4.3 progress — subsystem overview edge semantics (2026-12-04)

A final-architecture review found that the subsystem overview aggregated cross-subsystem edges by source and target subsystem only, then assigned every aggregate the type `CALL`. This made the overview misrepresent `CONFIG`, `CALLBACK`, `READS`, `WRITES`, and other edge classes even though the underlying graph snapshot retained their original types.

Implementation:
- Commit `5cd4af74f47f7bc4298381156c85645a115f2434` — preserve original edge type in the subsystem aggregation key `[sourceSubsystem, targetSubsystem, edgeType]`; expose the preserved type as `data-type` on rendered SVG edges.
- Commit `d34efe27b1b8bc8d42acd27b7b4a5d5ef717bc29` — add browser regression coverage that isolates each cross-subsystem edge type and asserts the overview renders only edges carrying that exact type.

**Latest-head CI evidence — `d34efe2`:**

| Workflow | Event | Run | Result |
|---|---|---:|---|
| Interactive graph prototype | pull_request | 47242042545 | PASS |
| Node unit tests | pull_request | 47242042458 | PASS |
| Interactive graph prototype | push | 47242065024 | CANCELLED |
| Node unit tests | push | 47242064878 | CANCELLED |

Both pull-request jobs completed successfully, including the interactive graph browser test step and the Node unit/AST/graph-regeneration/Mermaid/baseline/artifact verification steps. The push runs were cancelled and are not counted as passes. No live Google Sheets acceptance is implied.

| C.4.3 item | Status |
|---|---|
| Preserve semantic edge types in subsystem overview aggregation | PASS — code + browser regression test; PR CI on `d34efe2` |
| Render original edge type on overview SVG edges | PASS — browser workflow on `d34efe2` |
| Source-link stability after feature branch lifecycle | OPEN — links currently target `feat/interactive-project-graph`; immutable/merge-safe target not yet implemented |
| Connection-list navigation and full deep architecture navigation | NOT VERIFIED / PARTIAL — see C.4.2 checklist |
| Dense-label stress, edge crossings and label obstruction | NOT RUN |
| Final graph/architecture acceptance | NOT ACCEPTED |

The PR remains **Draft**. C.4.3 is in progress; do not merge or mark Ready until the remaining architecture, layout, navigation, and source-link criteria are explicitly verified.


### C.4.3 progress — immutable source navigation (2026-12-04)

The source-link helper previously targeted the mutable feature branch `feat/interactive-project-graph`. This would make source links dependent on the continued existence and name of that branch.

Implementation:
- Commit `ed55e29` pins `sourceUrl()` to immutable source snapshot revision `4071a8f31a2fdf9d5511aa86099a28dae316aed0`, the repository revision represented by the currently generated graph snapshot.
- Commit `c90e3b9` adds a browser regression test that selects a source-backed global symbol and asserts the source link contains the pinned commit SHA, exact file path, and definition line.

The browser suite now contains **15 named tests**. The new source-link test is committed but CI for `c90e3b9` has not yet been observed; do not mark it PASS until both Interactive graph prototype PR CI and the Node unit PR CI complete on the exact head.

The source revision is intentionally immutable. If source modules or `analysis/graph.json` are regenerated from a different source snapshot, update `GRAPH_SOURCE_REVISION` to that exact source commit and update the browser assertion in the same change.


### CI correction — immutable source URL contract (2026-12-04)

The first run after pinning source links exposed a stale assertion in `tools/interactive-graph.test.cjs`: it still required the old mutable `/blob/feat/interactive-project-graph/` URL. On commit `c49cfb8`, the Node test step failed **1/18** (17 passed); the failing assertion was the legacy branch URL expectation, not the source-link implementation.

Correction:
- Commit `65b8b35` updates the unit assertion to require the immutable `GRAPH_SOURCE_REVISION` permalink.
- The same head includes the connection-list navigation browser regression from `c49cfb8`.
- New push and pull-request runs on `65b8b35` are queued/in progress at the time of this update. No pass is claimed until they complete.


### CI correction — malformed immutable-link assertion (2026-12-04)

A subsequent run on `05194a5` exposed a syntax error in the updated assertion itself: the expected source-link substring had an unterminated JavaScript string. The workflow stopped while loading `tools/interactive-graph.test.cjs`, before executing the Node test cases.

Correction:
- Commit `e01a489` fixes the assertion to check for the `GRAPH_SOURCE_REVISION` path fragment with a valid string literal.
- The failure is in test code only; the visualizer's source-link implementation was not implicated by this run.
- CI for `e01a489` is not yet confirmed. Earlier runs on `05194a5` are failures and must not be counted as acceptance.


### C.4.3 exact-head CI acceptance update — 2026-12-04

**Verified exact branch HEAD:** `c0925b13fa558d46c009f843542b62b5f0304a25`.

All four GitHub Actions runs completed successfully; full job logs were inspected:

| Workflow | Event | Run | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47248658213 | PASS |
| Interactive graph prototype | pull_request | 47248665967 | PASS |
| Node unit tests | push | 47248658277 | PASS |
| Node unit tests | pull_request | 47248665913 | PASS |

Evidence from the logs:
- Interactive browser suite: **16/16 passed** on both push and pull-request runs.
- Node test suite: **286/286 passed**, 0 failed, 0 cancelled, 0 skipped, on both runs.
- Mermaid CLI rendered **296 diagrams across 64 Markdown files**.
- Graph regression baseline: PASS; 0 direct-call cycles, 0 unresolved Identifier calls, 0 unexpected callbacks, 0 duplicate node IDs, 0 duplicate edges, and 0 coalesced edge groups. One known allowlisted unresolved menu callback remains: `showGitHubBootstrapGuide` in `core/githubUpdater.gs` (AUD-015).
- Generated graph report: **1,310 nodes / 2,916 edges**; CALL 662, MEMBER_CALL 1,993, CALLBACK 20, CONFIG 218, READS 11, WRITES 9, DYNAMIC 3.
- The Node workflow completed graph regeneration, freshness/regression checks, Mermaid rendering, and committed-tree verification successfully.

The workflow-run summary endpoint temporarily exposed inconsistent in-progress step labels despite completed successful jobs. The downloaded job logs establish that the browser suite and remaining Node steps did finish successfully. Do not treat those stale step labels as failures.

**Graph count correction:** the committed `analysis/graph.json` at this HEAD contains exactly 1,310 nodes and 2,916 edges. A 1,367-node figure in the PR description is stale and is not the current committed snapshot.

**Source snapshot check:** comparing immutable source revision `4071a8f31a2fdf9d5511aa86099a28dae316aed0` with this HEAD shows changes only in documentation and interactive-graph HTML/test files; no `.gs` files changed. The pinned source links therefore still refer to the source snapshot represented by the graph.

**What this CI does not accept:** Incoming connection-list navigation as a separate interaction, deep member/API hierarchy navigation with Back-state restoration, dedicated long-label/dense-cluster collision fixtures, and edge-crossing/label-obstruction evaluation remain open. The current 16 browser tests cover Outgoing connection-list navigation, not the full outstanding UX contract. PR #21 remains Draft.

### C.4.3 exact-head layout diagnostics and CI acceptance — 2026-12-04

**Verified implementation/test HEAD:** `4154fda018028d3b39c289c60fb14c6c176f21bf`.

All four workflows completed successfully on the exact HEAD:

| Workflow | Event | Run | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47266003291 | PASS |
| Interactive graph prototype | pull_request | 47266009937 | PASS |
| Node unit tests | push | 47266003329 | PASS |
| Node unit tests | pull_request | 47266009934 | PASS |

Evidence:
- Browser suite: **19/19 passed** on push and pull_request. The new full-graph layout diagnostic test passed in both runs.
- Node suite: **286/286 passed**, 0 failed, on push and pull_request.
- Mermaid CLI rendered **296 diagrams across 64 Markdown files**.
- Graph regression: PASS; 0 direct-call cycles, 0 unresolved Identifier calls, 0 duplicate node IDs, 0 duplicate edges, and no regression failures. The known AUD-015 unresolved callback remains allowlisted.
- Graph inventory remains **1,310 nodes / 2,916 edges**.
- Workflow graph generation, deterministic artifact check, and committed-tree verification succeeded.

**Layout diagnostic baseline** (full graph; 1,310 nodes / 2,916 edges; both layouts):
| Metric | Grouped | Unified |
|---|---:|---:|
| Intersecting edge pairs | 870,938 | 839,594 |
| Edge / unrelated node-card pairs | 54,363 | 34,412 |
| Edges intersecting at least one unrelated node card | 2,782 | 2,811 |

Method: each quadratic SVG edge path is sampled into 12 line segments; spatial hashing limits candidate comparisons; edge pairs sharing a graph endpoint are excluded. Card obstruction checks the complete unrelated node rectangle. These are deterministic sampled approximations, not exact analytic Bézier intersections or text-glyph overlap counts. Treat them as a comparable baseline for future router experiments, not as an absolute geometric truth.

Unified improves the measured edge-pair crossing count by about 3.6% and edge/card obstruction pairs by about 36.7%, but thousands of edges still intersect unrelated cards and almost all paths are involved in at least one obstruction. Neither current layout is accepted as a readable final full-graph routing solution.

**Next gate:** compare a deterministic alternative router (including ELK.js) against this same graph and metric implementation, while checking graph inventory parity and runtime cost. Do not add ELK.js as a production dependency before a controlled comparison. PR #21 remains Draft; no merge/Ready decision is implied.

### C.4.3 ELK routing benchmark — 2026-12-04

**ELK.js** is installed transiently by the interactive browser workflow for this experiment only (`elkjs@0.12.2`); it is not added to package.json/package-lock and is not a production dependency.

Full graph fixture: **1,310 nodes / 2,916 edges**. All reported successful ELK variants routed 2,916/2,916 edges, produced zero node collisions, and had zero edge-to-unrelated-card obstruction pairs.

| ELK layered strategy | Layout time | Crossing pairs | Node bounds |
|---|---:|---:|---:|
| LONGEST_PATH | 3.69 s | 273,343 | 56,996 × 56,582 |
| NETWORK_SIMPLEX | 2.65 s | 194,831 | 41,486 × 42,317 |
| COFFMAN_GRAHAM, layer bound 32 | 16.38 s | 219,081 | 43,934 × 49,431 |
| MIN_WIDTH | 22.07 s | 182,132 | 74,456 × 52,071 |
| STRETCH_WIDTH | 3.48 s | 245,906 | 35,588 × 52,283 |
| NETWORK_SIMPLEX, spacing 16/24 | 3.62 s | 194,831 | 39,512 × 38,374 |

The best measured trade-off so far is NETWORK_SIMPLEX with BRANDES_KOEPF node placement, LAYER_SWEEP crossing minimization, and ORTHOGONAL edge routing. MIN_WIDTH produced the fewest crossing pairs but was much slower and had a much larger canvas. COFFMAN_GRAHAM and STRETCH_WIDTH did not improve the overall trade-off.

The current application bounds are 8,676 × 6,052 (Grouped) and 11,654 × 2,194 (Unified). Even the best measured ELK node bounds (39,512 × 38,374) occupy about 29× the Grouped node-bounds area and 59× the Unified area. ELK therefore removes card obstruction and substantially reduces edge crossings, but its current layered placement remains too spatially expansive to accept without further compacting.

Measurement method: current quadratic SVG paths are sampled into 12 line segments; ELK orthogonal routes are measured as returned polylines. Spatial hashing filters candidate pairs; edge pairs sharing an endpoint are excluded. Node/card obstruction checks full unrelated node rectangles. These are deterministic geometric approximations, not exact analytic Bézier intersections or glyph-level label overlap.

The latest experiment commit `0793c77` tightens node/layer/edge spacing to 8/8/8/6. Exact-head browser and Node/graph CI are still running; no result is claimed for this tighter spacing configuration until the workflows complete. The previous successful browser benchmark run on `a35802b` passed **20/20** tests. Node/graph CI for the exact latest head is pending/in progress.

### C.4.3 ELK spacing refinement — exact browser verification (2026-12-04)

Implementation/test HEAD: `0efa9d1923d697caefc40274ef1b5d4c154f817a`.

The best current tested configuration is ELK layered + NETWORK_SIMPLEX + BRANDES_KOEPF + LAYER_SWEEP + ORTHOGONAL, with node/layer/edge spacing set to 4/4/4/3.

Exact-head interactive browser workflow:
- Run: `47271715585` — PASS.
- Browser suite: **20/20 passed**.
- Full graph: 1,310 nodes / 2,916 edges; all 2,916 edges routed.
- Layout time: **2,250 ms**.
- Edge crossing pairs: **195,035**.
- Edge-to-unrelated-card obstruction pairs: **0**.
- Node collision pairs: **0**.
- Node bounds: **22,762 × 28,998**.

Compared with the 8/8/8/6 spacing run, the node-bounds area is about 16% smaller; crossing pairs increase only slightly (194,866 → 195,035, about 0.09%). Compared with the existing app layout, the area is still about 12.6× Grouped and 25.8× Unified. This is a strong routing result but not yet a compact final layout.

Node/graph workflow for the exact head, run `47271715646`, is still in progress at Mermaid validation. Do not claim exact-head full CI acceptance until it completes. PR #21 remains Draft.

### C.4.3 compound/subsystem ELK experiments — 2026-12-04

Two hierarchy modes were tested with 11 subsystem containers, the full 1,310-node / 2,916-edge graph, and the same ELK layered/orthogonal setup.

| Hierarchy mode | Time | Routed edges | Missing routes | Edge/card obstruction pairs | Node bounds |
|---|---:|---:|---:|---:|---:|
| INCLUDE_CHILDREN | 13.87 s | 2,916 / 2,916 | 0 | 0 | 58,284 × 51,999 |
| SEPARATE_CHILDREN | 0.79 s | 512 / 2,916 | 2,404 | 782 | 7,658 × 5,154 |

INCLUDE_CHILDREN preserves all routes but increases the crossing count to 644,013 and produces a very large canvas. SEPARATE_CHILDREN is compact but routes only 17.6% of the edges; 82.4% remain unrouted and 782 edge/card obstruction pairs remain. Neither compound mode is accepted.

The flat ELK configuration with NETWORK_SIMPLEX and spacing 4/4/4/3 remains the best measured candidate: 2.25 s, 2,916/2,916 routed edges, 195,035 crossing pairs, zero card obstruction, zero node collisions, and node bounds 22,762 × 28,998.

Exact browser workflow on the separate-children negative-control test head: run `47272691727` PASS, **21/21 tests**. The test explicitly records missing routes rather than treating the compact but incomplete result as accepted. Node/graph CI for this head was still pending/in progress; record exact-head completion after it finishes.


### C.4.3 compound-layout diagnostic — exact-head CI verification (2026-12-04)

Implementation/test commit: `3bc0bbe72570048e9daa760c706d0e912414365b`.

Exact-head CI results (both push and pull_request events):

| Workflow | Event | Run | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47298441946 | PASS |
| Interactive graph prototype | pull_request | 47298450314 | PASS |
| Node unit tests | push | 47298441986 | PASS |
| Node unit tests | pull_request | 47298450403 | PASS |

Browser suite on both events: **21 passed, 1 skipped**. The skipped test is the full port-bridged compound ELK benchmark, which remains available for local research but is excluded from the 15-minute CI job. All other browser interaction and diagnostic tests passed. Node suite: **286/286 passed** on both events.

The flat ELK layered benchmark again preserved all **1,310 nodes / 2,916 edges**, routed **2,916/2,916** edges, reported **195,035** sampled crossing pairs, **0** unrelated-card obstructions, **0** node collisions, and node bounds **22,762 × 28,998** (layout time: 2.18 s on PR runner; 3.38 s on push runner). These timings vary by runner; geometry metrics were identical.

The `SEPARATE_CHILDREN` negative-control diagnostic remains intentionally incomplete: **512/2,916** routed, **2,404** unrouted, **4,341** sampled crossing pairs, **782** edge/card obstruction pairs, and **0** node collisions. This mode is not accepted as a routing solution. The port-bridged experiment is not yet evidence of a successful router because it is skipped in CI; no production ELK adoption is proposed.

Node workflow also passed AST inventory, deterministic graph regeneration, Mermaid validation, graph regression, and committed-tree equality. PR #21 remains Draft. No Apps Script runtime source changes were made.



### C.4.3 exact-head CI — 2026-12-04 (HEAD 2474e25)

Verified commit: `2474e25fbe8d469951f0c819e52feafd088d0728`.

All four workflow runs completed successfully:

| Workflow | Event | Run ID | Conclusion |
|---|---|---:|---|
| Interactive graph prototype | push | 47313856577 | PASS |
| Interactive graph prototype | pull_request | 47313865618 | PASS |
| Node unit tests | push | 47313856939 | PASS |
| Node unit tests | pull_request | 47313865633 | PASS |

Browser workflow evidence (PR run):
- Node-based interactive graph tests: 18/18 passed.
- Playwright browser suite: **21 passed, 1 skipped** (22 total).
- The skipped test is the expensive port-bridged compound ELK benchmark; it remains local research only and is excluded from the 15-minute CI budget.
- Existing Grouped/Unified baseline remeasured at 870,938 / 839,594 crossing pairs and 54,363 / 34,412 edge-card obstruction pairs respectively.
- Flat ELK: 1,310 nodes, 2,916 edges, 2,916 routed, 195,035 crossing pairs, zero edge/card obstruction, zero node collisions, bounds 22,761.6 × 28,998.1, 2,137 ms.
- `SEPARATE_CHILDREN` negative control: 512 routed, 2,404 unrouted, 4,341 crossing pairs, 782 edge/card obstruction pairs, 520 ms. It is intentionally not accepted as a router.

Node/graph workflow evidence (PR run):
- Node test suite: **286/286 passed**, 0 skipped.
- Mermaid CLI rendered **296 diagrams across 64 Markdown files**.
- Graph regeneration, deterministic artifact verification, graph regression, and committed-tree equality all passed.
- Graph inventory remains 1,310 nodes / 2,916 edges.

Push and pull_request runs both concluded success for both workflows. No Apps Script `.gs` runtime files changed. PR #21 remains Draft and unmerged.

### Next experiment contract — two-level routing

The next candidate must combine compact subsystem placement, local intra-subsystem layout, deterministic cross-subsystem boundary ports, and complete reconstruction of every original cross-subsystem edge. A subsystem bundle is only a routing aid; it must never replace or suppress its constituent edge IDs.

Hard checks: 1,310-node / 2,916-edge inventory parity; exactly one complete finite path per original edge; zero missing/duplicate routes; zero node collisions; zero edge-to-unrelated-card obstruction; deterministic repeated output. Record crossing pairs, label/card overlap, port congestion, footprint, and runtime separately for internal and cross-subsystem routes.

The proposed first-candidate target is at least 30% lower node-bounds area than flat ELK, with no more than 10% crossing-count regression from 195,035 unless another documented readability metric improves. This is a future experiment gate, not a current result.


### C.4.5 exact-head verification — two-level subsystem placement (2026-12-04)

Verified implementation HEAD: `d264d30fa4de5f0f64c4ce4d3886d9b642f5b186`.

All four GitHub Actions workflows passed on this exact commit:

| Workflow | Event | Run ID | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47324184859 | PASS |
| Interactive graph prototype | pull_request | 47324189730 | PASS |
| Node unit tests | push | 47324184814 | PASS |
| Node unit tests | pull_request | 47324189727 | PASS |

Evidence:
- Node suite: **294/294 passed**, 0 failed, on push and pull_request. This includes the new decomposition and two-level placement tests.
- Mermaid validation rendered **296 diagrams across 64 Markdown files**.
- AST inventory, graph regeneration, deterministic artifact verification, graph regression, and committed-tree equality passed.
- Browser suite: **21 passed, 1 skipped**. The skipped case remains the expensive port-bridged compound ELK research benchmark.
- The new two-level placement experiment ran against the full graph: **1,310 nodes**, **2,916 original edges**, **512/512 internal routes**, **2,404 cross-subsystem edges represented by 40/40 meta bundles**.
- Placement bounds: **15,734 × 4,387.7**; meta graph: **15,898 × 4,580.7**; runtime **819 ms** on push and **813 ms** on PR.
- `completeOriginalEdgeRouting` is **false**: the 2,404 cross-subsystem edges are still represented by bundle routes, not individual original-edge paths. This is a placement result, not full routing acceptance.
- Flat ELK baseline in the same PR browser run: 2,916/2,916 routed, 195,035 sampled crossings, zero unrelated-card obstruction, zero node collisions, bounds 22,761.6 × 28,998.1, 2,525 ms.
- `SEPARATE_CHILDREN` negative control: 512 routed, 2,404 unrouted, 4,341 crossings, 782 edge/card obstruction pairs, 653 ms.

The two-level placement node-bounds rectangle has about **10.5%** of the flat ELK node-bounds area (about **89.5% smaller**). This is not an end-to-end router comparison: cross-subsystem individual paths and their geometry have not been produced or measured. Do not infer crossing/obstruction superiority from the compact node rectangle.

No production visualizer, package runtime dependency, or Apps Script `.gs` runtime files were changed. PR #21 remains Draft and unmerged.


### C.4.6 boundary-port reservation — exact interactive benchmark (2026-12-04)

Implementation HEAD: `13816abf45d1c721e939d040d7429093adc5aba2`.

The first deterministic port-allocation pass assigned all 2,404 source and 2,404 target ports, but 10/20 container sides were congested (minimum spacing 1.247 units). The layout was therefore extended to reserve port lanes before finalizing subsystem placement:

- Determine each bundle's facing sides after an initial meta layout.
- Count every original edge in the bundle as an individual port demand on both endpoint containers.
- Expand the relevant container dimension to provide 12-unit insets and at least 6 units between adjacent ports.
- Re-run the meta layout until port reservation converges (maximum 8 passes).
- Allocate deterministic, individually addressable source/target ports using neighboring-container position, endpoint position, edge type, and stable edge identity.

Exact interactive workflow runs on this implementation head:
- Push `47326473110`: PASS; browser 21 passed, 1 skipped.
- Pull request `47326484382`: PASS; browser 21 passed, 1 skipped.

Real ELK results (push / PR):
- 1,310 nodes; 2,916 original edges.
- 512/512 internal edges routed.
- 2,404/2,404 cross-subsystem edges receive a source and target boundary port (4,808 port endpoints).
- 40/40 meta bundles placed.
- Port reservation converged in **3 passes**.
- **25** side groups; **0 congested**; minimum spacing **6**.
- Node bounds **15,694 × 10,832.0**; meta graph **15,858 × 12,068**.
- Experiment elapsed **842 ms** on push and **876 ms** on PR.

Compared with the previous unreserved placement, the node bounds grow vertically to accommodate the ports. Compared with flat ELK node bounds (22,761.6 × 28,998.1), the current node-bounds area is about **25.8%** as large (about **74.2% smaller**). This remains only a placement/port-capacity result: no source-to-port or port-to-target escape paths have yet been constructed, so `completeOriginalEdgeRouting=false`. No crossing or obstruction claim is made.

Node unit-test steps passed on both events; the complete Node workflows were still running Mermaid validation when this entry was prepared. Record full Node workflow conclusions and exact test count after they finish. The earlier commit `0e9753d` had a failed test caused by an immutable `metaChildren` binding; the binding and missing diagnostic metric were fixed in `74b192b` and `13816ab`, respectively. Do not treat the failed intermediate runs as acceptance evidence.


### C.4.7 exact-head verification — boundary-port reservation (2026-12-04)

Verified implementation HEAD: `5babc4b0bf781f0226e6c101c1d1c2a57631309b`.

All four GitHub Actions runs completed successfully on this exact HEAD:

| Workflow | Event | Run ID | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47327329191 | PASS |
| Interactive graph prototype | pull_request | 47327340790 | PASS |
| Node unit tests | push | 47327329389 | PASS |
| Node unit tests | pull_request | 47327340814 | PASS |

Evidence:
- Node suite: **302/302 passed**, 0 failed, 0 skipped on both push and pull_request.
- Browser suite: **21 passed, 1 skipped**. The skipped case is the expensive port-bridged compound ELK research benchmark.
- Mermaid validation rendered **296 diagrams across 64 Markdown files**.
- AST inventory, graph regeneration, deterministic artifact verification, graph regression, committed-tree equality, and the interactive placement/port experiment passed.
- Full graph experiment: 1,310 nodes / 2,916 edges; 512/512 internal routes; 2,404/2,404 cross-subsystem edges each receive a source and target port; 40/40 meta bundles placed.
- Port reservation converged in 3 passes. There were 25 side groups, 0 congested groups, and minimum spacing 6.
- Node bounds: 15,694 × 10,832.0167; meta graph: 15,858 × 12,068; elapsed time 866 ms in the PR run.

**Important limitation remains:** `completeOriginalEdgeRouting=false`. Boundary ports are not complete source-to-target paths. No edge-crossing or edge-to-card-obstruction result is claimed for this two-level candidate. The next stage must reconstruct and validate all 2,404 original cross-subsystem paths. PR #21 remains Draft and unmerged; no Apps Script runtime files changed.

### C.4.8 exact-head verification — Libavoid routing smoke sample (2026-12-05)

Verified implementation HEAD: dbb199d5835237e910f59ce1e27e3a75a0eee285.

All four exact-head CI runs passed:

| Workflow | Event | Run ID | Result |
|---|---|---:|---|
| Interactive graph prototype | push | 47383853571 | PASS |
| Interactive graph prototype | pull_request | 47383869719 | PASS |
| Node unit tests | push | 47383853759 | PASS |
| Node unit tests | pull_request | 47383869128 | PASS |

Evidence:
- Node tests: **311/311 passed**, 0 failures, on push and pull_request.
- Mermaid validation rendered **296 diagrams across 64 Markdown files**.
- Interactive graph tests: **18/18 passed**.
- Playwright browser suite: **18 passed, 1 skipped** on both interactive runs.
- Two-level placement and boundary-port reservation passed on the full 1,310-node / 2,916-edge graph.
- Libavoid smoke sample routed **64** original cross-subsystem edges individually while treating all 1,310 individual node rectangles as obstacles. The sample is balanced across subsystem bundles.
- Sample metrics: 64/64 routes present; 0 endpoint attachment failures; 0 non-finite routes; 0 non-orthogonal segments; **0 unrelated-card obstruction pairs**; 217 bends; 281 segments; total sampled route length 542,890.09; routing time **11,307 ms** (12,045 ms total experiment).
- The sample deliberately reports completeOriginalEdgeRouting=false and routeInventoryComplete=false: it covers 64 of 2,404 external edges, not all of them. crossingsMeasured=false; no global edge-crossing claim is made.

The first attempt to run all 2,404 routes in the ordinary 15-minute interactive workflow exceeded its time budget. The CI now runs a bounded 64-edge smoke sample. A separate manually dispatched workflow, .github/workflows/interactive-graph-full-routing.yml, has a 60-minute limit and uploads the complete route artifact. It has been added but has **not yet been dispatched or measured**.

No production visualizer integration, production runtime dependency, or Apps Script .gs runtime change. PR #21 remains Draft and unmerged.

### C.4.3 final acceptance audit (2026-12-30)

- GitHub CI run `52621062702` (Node unit tests, `1c7207f`): success, including Mermaid validation. It does not run the interactive graph workflow, so browser tests and `tools/interactive-graph.test.cjs` were not run in CI on this branch.
- Verdict: NOT ACCEPTED (79 local-function calls missing from the graph). Details in `docs/graphs/interactive-project-graph.md`.
- Intermittent browser failures had one cause: tests acted before `graph.json` had loaded. Reproduced by delaying the request 800 ms (9 of 22 tests failed); fixed by waiting for the first node, with no assertion changed.
- Visual redesign v2 changed the Focus view only; full-graph geometry is unchanged.

### C.4.3.6 local function edges (2026-12-31)

79 local `CALL` and 2 `DYNAMIC` edges added; no earlier edge lost (10 edges of `recordEvent`/`recordStep` now point at their own declaration). Local runs passed; GitHub CI on the new head has not run.
