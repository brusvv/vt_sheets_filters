# AI Architecture Intelligence — baseline

**Repository:** `brusvv/vt_sheets_filters`  
**Baseline date:** 2026-12-31  
**Baseline source branch:** `feat/ai-architecture-intelligence`  
**Source snapshot reference:** `157f74c55c4ecea68d723dc666e62289da2b030f`  
**Graph provenance:** `analysis/graph.json` embeds this exact source revision plus the source-content fingerprint; the regression gate verifies both.  
**Consolidated PR:** [#23](https://github.com/brusvv/vt_sheets_filters/pull/23)  
**PR base:** `fix/graph-rendering-and-docs` at `c150a3e89cb7126c0a9f75012e0963a6dfb7e363`

This document records the P0 source snapshot and its evidence. Tooling-only commits after the reference SHA do not change the 35-file Apps Script source set. The generated graph now embeds a deterministic source-content fingerprint, and the regression gate rejects source changes until the baseline is intentionally refreshed.

## 1. Repository and change boundary

- Default repository branch: `main`.
- PR #23 consolidates the interactive graph, C.4.3.6 local-call completeness, and AI Architecture Intelligence foundation.
- The source snapshot contains 35 Apps Script `.gs` files. There are currently no standalone `.js` files; the 68 `.cjs` files are Node tooling and tests and are not yet part of the Apps Script call graph.
- No Apps Script runtime files or `appsscript.json` were changed by the P0 tooling work.
- The dependency graph edge scope is explicitly `.gs` only. A separate inventory manifest records 68 JavaScript `.cjs` files, 5 JSON configuration files, 41 test-tree files, and 35 Markdown documentation files. JavaScript files now also have a module-scoped AST inventory of local/external imports and declared exports; it does not create cross-module call edges. JSON configuration, tests, and documentation remain file-inventory records.

## 2. Generated graph snapshot

Artifact: `analysis/graph.json`  
Generator: `tools/graph-generator.cjs`  
Artifact blob SHA at baseline: `03fb0a02e669294a458562930258fe505759bf79`  
Schema version: `1`  
Source extensions: `.gs`  
Source content fingerprint: `c3ed9ed3cabc38f317dfb89858762f10`  
Inventory-only file counts: 68 JavaScript, 5 JSON configuration, 41 test-tree, 35 documentation

| Metric | Baseline |
|---|---:|
| Parsed source files | 35 |
| Global definition records | 261 |
| Direct Identifier calls | 1,010 |
| Proven local function calls | 79 |
| Member-expression calls | 1,993 |
| Nodes | 1,318 |
| Edges | 2,997 |
| Edge occurrences | 2,997 |

### Edge types

| Type | Count |
|---|---:|
| `CALL` | 741 |
| `MEMBER_CALL` | 1,993 |
| `CONFIG` | 218 |
| `CALLBACK` | 20 |
| `READS` | 11 |
| `WRITES` | 9 |
| `DYNAMIC` | 5 |
| **Total** | **2,997** |

### Confidence / resolution semantics

| Confidence | Count | Interpretation |
|---|---:|---|
| `static-identifier` | 662 | Direct Identifier call resolved to a project global |
| `static-local-binding` | 79 | Local call resolved to one statically proven function binding |
| `static-registration` | 20 | Callback/trigger registration relation |
| `static-member-path` | 218 | Static CONFIG member path |
| `static-member-name` | 1,993 | Member call name recorded; target implementation is not resolved |
| `explicit-data-contract` | 20 | Curated, source-inspected READS/WRITES contract |
| `unresolved-callee` | 5 | Dynamic/unresolved call site |

Important distinction: `MEMBER_CALL` does **not** mean the analyzer has identified the concrete implementation of the method. These edges currently use `resolution: unresolved-target-kind`; they preserve member-call inventory without claiming a proven API or function target.

## 3. Structural diagnostics

At baseline:

- Duplicate node IDs: **0**.
- Duplicate edges: **0**.
- Coalesced edge groups / occurrences: **0 / 0**.
- Unresolved callback nodes: **1**.
- Direct Identifier call cycles: **0**.
- Unresolved direct Identifier calls: **0**.
- The one unresolved callback is the known MENU target `showGitHubBootstrapGuide` in `core/githubUpdater.gs`, explicitly allowlisted in `analysis/graph-regression-baseline.json`.

The five `DYNAMIC` edges are retained rather than promoted to proven calls. Two are parameter-based calls in `core/lock.gs`; the remaining entries are unresolved call sites in callback/local execution contexts. The exact call-site records are in `analysis/graph.json`.

## 4. Freshness and reproducibility evidence

- The exact source snapshot is identified by the 128-bit deterministic content fingerprint recorded in both `analysis/graph.json` and `analysis/graph-regression-baseline.json`.
- The fingerprint is computed from sorted repository-relative `.gs` paths and exact UTF-8 source contents. It does not claim cryptographic security; it is a deterministic change detector.
- The regression gate now compares the current inventory fingerprint and extension scope with the committed baseline. A source change fails the gate until the baseline is intentionally refreshed.
- The graph generator records the fingerprint and the source extension scope in `sourceInventory`.
- The last fully green pre-P0 exact-head workflows were [Node tests 52936258190](https://github.com/brusvv/vt_sheets_filters/actions/runs/52936258190) and [Interactive graph 52936258161](https://github.com/brusvv/vt_sheets_filters/actions/runs/52936258161), both on `157f74c`. New P0 commits require their own exact-head CI results.

## 5. C.4.3 / C.4.3.6 status

The previous C.4.3 audit in `docs/graphs/interactive-project-graph.md` recorded a blocker: 79 statically resolvable local calls were absent from the graph. C.4.3.6 addresses this by emitting `CALL` edges only when the local function binding is provable, and preserving parameter/opaque targets as `DYNAMIC`.

Evidence on this baseline:

- `tests/localCalls.test.cjs` asserts all 79 identified local calls have line-specific `CALL` edges with `static-local-binding` confidence.
- The test checks nested same-name function separation and verifies parameter-based calls remain `DYNAMIC`.
- PR #22's Node CI passed. Interactive graph PR CI was still running when this baseline was written.

This closes the specific missing-local-call blocker in the generated graph. It does **not** accept the whole C.4.3 visualizer. The same project document still lists open visual/navigation issues, including Full Graph readability/selectability, Overview edge overlap, distinguishing identical labels in search/connection lists, and browser acceptance.

The PR description references `REPORT-C436.md`, but that path was not found in the repository branch during this baseline check. The current C.4.3.6 record is in `docs/graphs/interactive-project-graph.md`.

## 6. Current architecture-data limitations

1. Dependency graph edges still cover only Apps Script `.gs` files. JavaScript `.cjs`/`.js`/`.mjs` files have a separate AST module inventory for imports and exports, but are not merged into the Apps Script call graph and do not produce cross-module `CALL` edges. JSON configuration, tests, and documentation remain file-inventory records.
2. The CLI provides bounded `search`, `callers`, `callees`, `file`, `impact`, `path`, `cycles`, and `context` commands. `path` now enforces `--depth` and reports when a negative result is incomplete because of the depth bound.
3. Impact reports direct/transitive layers, subsystem groups, resources, file-level config, test hints, and uncertain relations. Evidence records carry the dependency path back to the selected target.
4. `READS` / `WRITES` remain explicitly curated contracts (20 edges), not complete AST-derived state-flow analysis.
5. `MEMBER_CALL` edges preserve receiver/member expressions but do not resolve concrete method implementations.
6. The current graph has no `TESTS` edges. The inventory's name-mention heuristic is not execution or coverage evidence.
7. Source provenance is a deterministic content fingerprint of the `.gs` inputs, not an embedded Git commit SHA. A source-tree fingerprint avoids self-referential commit metadata and lets CI detect source drift.

## 7. Next work, in order

### P0 — Remaining graph quality work

- Extend the inventory boundary beyond `.gs` in a way that preserves module scope and does not invent cross-module calls.
- Add explicit support for configuration and test-source inventory; do not infer coverage from textual name mentions.
- Improve MEMBER_CALL target resolution only where receiver/type evidence is sufficient.
- Expand curated READS/WRITES contracts with source-specific evidence.
- Keep the source fingerprint and graph regression baseline synchronized.

### P0 — Query and impact work completed / remaining

Implemented bounded JSON-first `search`, `callers`, `callees`, `file`, `impact`, `path`, `cycles`, and `context`. P0 hardening now covers path depth, independent node/edge truncation, call-site-aware evidence deduplication, proven-only cycle detection, subsystem grouping, and evidence paths on impact findings.

Relation-aware impact (`classification`: proven, contract, potential, excluded) is implemented in `tools/graph-query.cjs`; rules and limits are in [GRAPH_QUERY_CLI.md](./GRAPH_QUERY_CLI.md). Before it, `impact` returned no dependents for a data resource or config key and did not report the readers of a resource the changed function writes.

Remaining: data contracts with access-level evidence and broader coverage, function-level attribution of `CONFIG` references, and uncertainty from sources outside the current `.gs` graph scope.

### P1 — Diagnostics and test mapping

Add cycles/coupling/shared-state/unresolved diagnostics and a test mapping that distinguishes textual mention from executable test evidence.

### P1 — Agent context

Provide compact `summary` and `full` context modes with hard size/depth limits and explicit uncertainty.

### P2/P3 — Workflow and visualization

Only after the machine-readable layer is reliable, add the agent workflow and continue visualizer work where it improves navigation/diagnostics. Do not spend the next implementation slice on ELK/Libavoid layout research.

## 8. Acceptance rules

- Every claimed dependency must carry source evidence and a relation-specific confidence.
- No dynamic or unresolved target may be represented as a proven static call.
- Every impact result must explain its path.
- Generated artifacts must be deterministic and checked against the exact committed source tree.
- The full test suite remains required; impact-selected tests are an additional prioritization aid, not a replacement.
- No Apps Script runtime changes are authorized by this workstream.
