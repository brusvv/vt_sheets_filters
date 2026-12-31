# AI Architecture Intelligence — baseline

**Repository:** `brusvv/vt_sheets_filters`  
**Baseline date:** 2026-12-31  
**Baseline source branch:** `work/interactive-graph-visual-redesign-v2`  
**Baseline HEAD:** `851e93d9ad943f4ab2ecabaaf26af474df92cfa8`  
**Open source PR:** [#22](https://github.com/brusvv/vt_sheets_filters/pull/22)  
**PR base:** `fix/graph-rendering-and-docs` at `c150a3e89cb7126c0a9f75012e0963a6dfb7e363`

This document freezes the observed starting point for the AI Architecture Intelligence work. It is an evidence record, not a claim that the graph or interactive visualizer has reached final acceptance.

## 1. Repository and change boundary

- Default repository branch: `main`.
- PR #22 is open and Draft. Its head is `851e93d`; it contains the C.4.3.6 local-call completeness change.
- PR #21 is also open and Draft. Its interactive-graph acceptance is not complete.
- The baseline branch for this work, `feat/ai-architecture-intelligence`, was created directly from PR #22 HEAD `851e93d`.
- The C.4.3.6 change is analysis/tooling/tests/generated artifacts. The PR changed-file inventory contains no `.gs` source file and no `appsscript.json` change.
- No Apps Script runtime changes are part of this baseline.

## 2. Generated graph snapshot

Artifact: `analysis/graph.json`  
Generator: `tools/graph-generator.cjs`  
Artifact blob SHA at baseline: `03fb0a02e669294a458562930258fe505759bf79`  
Schema version: `1`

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

- The Node push workflow for exact HEAD `851e93d` completed successfully (run [52918634675](https://github.com/brusvv/vt_sheets_filters/actions/runs/52918634675)).
- Its steps passed: `npm test`, AST inventory, graph regeneration, generated-artifact upload, deterministic graph check, Mermaid validation, graph regression baseline, graph report, and committed-tree equality.
- CI test output: **407 tests, 407 passed, 0 failed**.
- The graph report emitted **1,318 nodes / 2,997 edges**, zero duplicate edges, one unresolved callback node, and zero unresolved direct Identifier calls.
- The source-link pin in `tools/interactive-graph.html` is `4071a8f31a2fdf9d5511aa86099a28dae316aed0`. Comparing that revision to baseline HEAD `851e93d` found **no changed `.gs` files and no `appsscript.json` change**. The pinned runtime source snapshot is therefore still current for these files.
- The interactive-graph PR workflow [52918641759](https://github.com/brusvv/vt_sheets_filters/actions/runs/52918641759) was still in progress at the time of this baseline. Its browser acceptance must not be reported as passed until the run completes.

## 5. C.4.3 / C.4.3.6 status

The previous C.4.3 audit in `docs/graphs/interactive-project-graph.md` recorded a blocker: 79 statically resolvable local calls were absent from the graph. C.4.3.6 addresses this by emitting `CALL` edges only when the local function binding is provable, and preserving parameter/opaque targets as `DYNAMIC`.

Evidence on this baseline:

- `tests/localCalls.test.cjs` asserts all 79 identified local calls have line-specific `CALL` edges with `static-local-binding` confidence.
- The test checks nested same-name function separation and verifies parameter-based calls remain `DYNAMIC`.
- The PR description reports a one-time comparison against eslint-scope in which 79/79 targets matched; that is recorded as author-reported evidence, not as a recurring CI gate.
- PR #22's Node CI passed. Interactive graph PR CI was still running when this baseline was written.

This closes the specific missing-local-call blocker in the generated graph. It does **not** accept the whole C.4.3 visualizer. The same project document still lists open visual/navigation issues, including Full Graph readability/selectability, Overview edge overlap, distinguishing identical labels in search/connection lists, and browser acceptance.

The PR description references `REPORT-C436.md`, but that path was not found in the repository branch during this baseline check. The current C.4.3.6 record is in `docs/graphs/interactive-project-graph.md`.

## 6. Existing architecture-data limitations

1. There is no machine-oriented graph query CLI yet (`search`, `callers`, `callees`, `impact`, `path`, `cycles`).
2. There is no explainable direct/transitive change-impact report.
3. There is no systematic Function → Test → Assertion → Coverage evidence model. The current graph has no `TESTS` edges in this snapshot; name-mention heuristics must not be treated as coverage proof.
4. `READS` / `WRITES` are explicitly curated contracts (20 edges), not complete AST-derived state-flow analysis.
5. `MEMBER_CALL` edges preserve receiver/member expressions but do not resolve concrete method implementations.
6. Dynamic/unresolved calls are represented, but there is no dedicated agent-facing uncertainty report or bounded context API.
7. The graph JSON does not itself embed the source commit SHA. Reproducibility currently depends on the repository commit, deterministic generation/check, and the separate source-link revision pin. A future graph schema should make source provenance explicit.

## 7. Next work, in order

### P0 — Graph quality contract

Before building a query CLI, strengthen the graph's evidence contract:

- Validate every edge's endpoints and source location against the exact source snapshot.
- Distinguish proven relations from inventory-only/member-name relations and curated data contracts.
- Add a recurring CI audit for source-site integrity and dangling edges; do not rely only on aggregate counts.
- Preserve same-name functions by scope-aware stable IDs.
- Keep unresolved/dynamic targets visible and never promote them to proven `CALL` edges.
- Record graph source revision/provenance in the generated artifact.

### P0 — Graph Query CLI

After the quality contract is testable, implement bounded JSON-first queries: `search`, `callers`, `callees`, `file`, `impact`, `path`, and `cycles`. Every result must include stable IDs, source locations, relation/confidence, and explicit traversal bounds.

### P0 — Change Impact Analysis

Add direct, transitive, and uncertain impact layers with an explainable path for every included item. Include subsystem, resource/state, config, dynamic-link and test context without treating missing edges as proof of independence.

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
