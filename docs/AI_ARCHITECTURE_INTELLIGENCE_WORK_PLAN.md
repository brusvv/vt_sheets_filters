# AI Architecture Intelligence — work plan

**Repository:** `brusvv/vt_sheets_filters`  
**Branch:** `feat/ai-architecture-intelligence`  
**Plan revision:** 2027-01-01  
**Current baseline HEAD:** `ed35e8b0d75877f24aee9aa7a330641f818b8175`  
**Latest implementation checkpoint:** `ed35e8b0d75877f24aee9aa7a330641f818b8175` (CommonJS conditional/deferred export writes and alias-detachment evidence)  
**Latest generated-artifact sync:** pending exact-head verification for `ed35e8b`  
**PR:** [#23](https://github.com/brusvv/vt_sheets_filters/pull/23) — Draft, open, not merged

## 1. Current state

### Latest verification snapshot — 2027-01-01

- PR #23 HEAD: `ed35e8b0d75877f24aee9aa7a330641f818b8175`; PR remains Draft, open, not merged.
- `b1e9e97` introduced context-aware CommonJS export uncertainty; `ed35e8b` corrected overwrite ordering and updated regression fixtures.
- Node unit test step passed on push run #1774 and PR run #1775. On push run #1774, AST inventory validation, graph regeneration, artifact upload and deterministic verification also passed; Mermaid validation and later graph checks were still running at this snapshot.
- Interactive graph workflow #939 was pending with no jobs yet. Exact-head full CI is therefore **IN PROGRESS**, not PASS.
- The work-plan header and status must be refreshed whenever the branch advances; older checkpoint references below are historical evidence, not current-head acceptance.


### Completed

- [x] P0 graph baseline and deterministic source fingerprint for the Apps Script `.gs` source set.
- [x] Graph integrity checks: node identity, edge endpoints, duplicates, source locations, confidence semantics, and baseline regression gate.
- [x] C.4.3.6 local-call completeness: 79 statically proven local-call edges; opaque/parameter-based calls remain dynamic.
- [x] Bounded JSON-first Graph Query CLI: `search`, `callers`, `callees`, `file`, `impact`, `path`, `cycles`, `context`.
- [x] P0 query hardening: bounded depth/limits, truncation reporting, source evidence, call-site-aware evidence, proven-only cycle detection, subsystem grouping.
- [x] Relation-aware impact classification: `proven`, `contract`, `potential`, `excluded`; documented propagation rules and blind-spot reporting.
- [x] Query documentation and agent workflow guidance.
- [x] Exact-head CI for `363133d`: Node unit tests and Interactive graph prototype both SUCCESS (runs [53136207426](https://github.com/brusvv/vt_sheets_filters/actions/runs/53136207426) and [53136207448](https://github.com/brusvv/vt_sheets_filters/actions/runs/53136207448)).

### Not accepted / explicitly out of scope

- The interactive graph prototype and its routing experiments are not production routing acceptance.
- Full Graph readability/selectability, Overview edge overlap, identical-label disambiguation, and browser acceptance remain separate visualizer work.
- No Apps Script runtime behavior changes are authorized by this workstream.
- The graph still does not establish complete runtime behavior or prove independence when a relation is absent.

## 2. Next implementation sequence

### P0.1 — Cross-module JavaScript dependency graph

**Goal:** extend architecture relations beyond `.gs` without mixing module-local symbols or inventing runtime call edges.

Latest implementation checkpoint: `321f625` made export-resolution labels conservative (`local-name`, `expression-name`, `value-expression`). Generated-artifact sync `46ac583` refreshed `analysis/graph.json`. Documentation checkpoint `d2295fb` passed Node push #1770, Node PR #1771 and Interactive graph #937. Current exact-head CI is PASS.

Tasks:
- [x] Audit the existing `.cjs` AST inventory and import/export model; current project inventory contains module-level imports/exports but no binding-level symbol links.
- [ ] Add resolved module dependency edges for statically analyzable local imports/requires (next implementation slice).
- [ ] Resolve exported/imported symbol links only when the import binding and export target are statically unambiguous.
- [x] Preserve dynamic `require()` and `import()` forms as separate uncertain records; retain package and unresolved-local resolution labels for static import records.
- [ ] Keep module-scoped symbol identity; do not merge same-named exports from unrelated modules.
- [x] Add isolated fixtures for CommonJS namespace/destructured/named-alias bindings, ESM default/namespace/named bindings, dynamic require/import, and unsupported destructuring forms. Re-export and cycle fixtures remain open.
- [ ] Add graph schema/version or relation metadata only if required; preserve backward compatibility for existing graph consumers.
- [ ] Extend source fingerprint and regression baseline deliberately to cover the new source scope.

Acceptance:
- Every new edge has source location, relation type, confidence, and resolution evidence.
- No unresolved import or member call is promoted to a proven call.
- Deterministic generation and exact-tree graph checks pass.
- Existing Apps Script graph metrics and behavior remain stable unless a documented baseline change is intended.


#### P0.1 execution gates

| Gate | Scope | Required evidence | Status |
|---|---|---|---|
| P0.1-A | Inventory import bindings | CommonJS namespace, destructuring, alias; ESM default, namespace, named; exact source offsets | Implemented; exact-head CI passed on `4033131` |
| P0.1-B | Dynamic/unsupported forms | Dynamic `require()` and `import()` kept out of proven bindings; unsupported patterns not promoted | Initial forms implemented; broader uncertainty records still needed |
| P0.1-C | Export model | CommonJS object/property exports, ESM named/default exports, explicit re-export forms, forwarding exports | Initial model and fixtures implemented; conservative resolution semantics/audit in progress |
| P0.1-D | Module dependency graph | `MODULE_IMPORTS` file-to-file edges for resolved local imports only; package/unresolved/dynamic records stay non-proven | Not started; next after export audit |
| P0.1-E | Symbol binding resolution | Imported local binding → exact exported symbol only when unique and statically supported; module-qualified identities | Not started |
| P0.1-F | Graph/query integration | Query selectors and impact explain module dependencies separately from function `CALL` | Not started |
| P0.1-G | Regression and acceptance | Deterministic graph, exact-tree check, schema compatibility, unchanged `.gs` evidence | Not started |

Implementation constraints:
- `MODULE_IMPORTS` must not be represented as `CALL`; importing a module does not prove that every export is invoked.
- A CommonJS namespace binding (`const api = require('./x')`) is not a named symbol binding until a specific static member access is independently proven.
- Re-export chains must preserve each hop and stop as uncertain on cycles, missing exports, wildcard ambiguity, or dynamic forwarding.
- CommonJS `module.exports = require('./x')` is a forwarding relation, not evidence that every export is directly used.
- Symbol identity must include module path and export name; equal names in separate files are distinct.
- Package imports are external dependencies, not unresolved local modules.
- Computed member access, reassignment, conditional exports, and runtime mutation remain uncertain unless a later narrow rule proves them.

#### Remaining P0.1 work sequence

1. Finish export evidence audit: conditional/deferred writes and `exports` alias-break are now covered by the next code slice; remaining work includes missing-target, accessor, reassignment/overwrite ordering and mixed CommonJS/ESM fixtures.
2. Add a conservative export index keyed by module path and exported name, retaining duplicate/ambiguous exports.
3. Add file-level `MODULE_IMPORTS` edges for resolved local import records, with source evidence and explicit confidence. Keep the existing function graph unchanged.
4. Resolve only direct named/default imports against unique exports. Keep namespace member resolution as a separate follow-up, and never resolve by name alone.
5. Model re-export chains with visited-set cycle protection and explicit unresolved reasons.
6. Extend graph query output to show module dependencies and symbol links without folding them into `CALL` traversal by default.
7. Regenerate artifacts, refresh fingerprints/baselines intentionally, run full tests, and verify exact-head CI.

### P0.2 — Data-contract evidence quality

**Goal:** make `READS`/`WRITES` impact more precise than curated function-level declarations.

Tasks:
- [ ] Audit the current 20 explicit data-contract edges and their evidence.
- [ ] Record access-level evidence where source code supports it: resource/key, read/write operation, source line/range, and owning function.
- [ ] Distinguish direct source access from inferred/transitive access.
- [ ] Add missing contracts only after source inspection; do not infer them from names.
- [ ] Update relation-aware impact so data-flow paths expose the exact access evidence.
- [ ] Add tests for writer → resource → readers, dependent-writer uncertainty, and no reader → writer propagation.

Acceptance:
- Contract findings identify the actual access site or explicitly retain a documented weaker evidence level.
- No data contract is presented as complete coverage of all runtime state.
- Propagation remains bounded and does not recursively chain unrelated writes.

### P0.3 — CONFIG attribution and uncertainty

**Goal:** improve configuration impact without overstating file-level references as function-level dependencies.

Tasks:
- [ ] Inventory how configuration keys are referenced in `.gs` and JavaScript modules.
- [ ] Resolve function-level CONFIG ownership only where AST scope and member path prove it.
- [ ] Preserve file-level CONFIG findings where attribution is ambiguous.
- [ ] Model parent/child key relationships explicitly only where configuration semantics support them.
- [ ] Add tests for nested keys, aliases, computed keys, and ambiguous references.

Acceptance:
- Function-level attribution carries exact source evidence.
- File-level and function-level CONFIG findings remain distinguishable.
- Parent keys do not silently imply child-key usage.

### P1.1 — MEMBER_CALL target resolution

**Goal:** resolve a limited subset of member calls using defensible receiver/type evidence.

Tasks:
- [ ] Classify receiver forms and identify candidates with statically provable local object/module types.
- [ ] Resolve only unique targets supported by declarations/import bindings.
- [ ] Keep prototype/dynamic dispatch, unknown receivers, and ambiguous candidates unresolved.
- [ ] Add positive and negative fixtures; measure precision before expanding coverage.

Acceptance:
- No resolution based only on matching method names.
- Every resolved target includes receiver and target evidence.
- Ambiguous candidates remain uncertain and visible in blind-spot output.

### P1.2 — Executable test mapping and diagnostics

**Goal:** distinguish actual test evidence from textual mentions and improve change-risk triage.

Tasks:
- [ ] Inspect test conventions and identify executable test-to-source links.
- [ ] Add explicit `TESTS` relations only when test execution/import/assertion evidence supports them.
- [ ] Keep name-mention heuristics as hints, never as coverage proof.
- [ ] Add diagnostics for cycles, coupling, shared-state hotspots, unresolved calls, and untested high-impact nodes.
- [ ] Ensure each diagnostic includes evidence and bounded output.

Acceptance:
- Test mapping labels execution evidence separately from name mentions.
- Diagnostics do not claim that absence of a test edge proves lack of coverage.
- Risk summaries expose their contributing paths and uncertainty.

### P2 — Agent workflow integration

**Goal:** make graph intelligence practical for coding agents without making it an authority over source code.

Tasks:
- [ ] Define a repeatable pre-edit workflow: exact selector → context → impact → file relations → source/test inspection.
- [ ] Define post-edit checks: targeted tests, full suite, graph regeneration, regression baseline.
- [ ] Add machine-readable guidance/output only where it reduces agent ambiguity.
- [ ] Document when agents must stop and request human review (uncertain impact, unresolved dynamic behavior, baseline changes).

Acceptance:
- Agents can retrieve bounded evidence and produce a change-impact summary.
- Graph results are treated as prioritization/context, not a replacement for reading code or running tests.

### P3 — Visualizer follow-up (deferred)

Only resume after the machine-readable layer above is reliable and there is a concrete navigation/diagnostic benefit.

- [ ] Full Graph readability and selectability.
- [ ] Overview edge overlap and visual density.
- [ ] Identical-label disambiguation in search and connection lists.
- [ ] Browser acceptance on supported Chromium versions.

Do not spend the next implementation slice on ELK/Libavoid layout research without a specific acceptance criterion.

## 3. Execution rules

1. Work in small, independently reviewable slices; one primary objective per commit/PR update.
2. Before implementation, inspect the current graph schema, generator, query CLI, tests, and exact source evidence.
3. Preserve existing CLI fields and semantics unless a versioned/documented change is required.
4. Never promote dynamic, unresolved, name-only, or heuristic evidence to proven.
5. Regenerate artifacts and run the complete test suite after graph-generator or graph-query changes.
6. Verify all required workflows on the exact final HEAD. Intermediate green runs do not establish final-head CI.
7. Do not mark PR #23 Ready or merge it without explicit instruction.

## 4. Recommended next slice

Continue **P0.1 — Cross-module JavaScript dependency graph** from HEAD `ed35e8b`. CommonJS export evidence now downgrades conditional/deferred writes, writes shadowed by later `module.exports` assignment, and detached `exports` aliases. Node unit tests and AST/graph generation steps passed; remaining exact-head CI is still running. Finish export audit before adding file-level module edges. Do not combine module dependencies with proven function calls.
