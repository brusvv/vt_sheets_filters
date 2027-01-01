# AI Architecture Intelligence — work plan

**Repository:** `brusvv/vt_sheets_filters`  
**Branch:** `feat/ai-architecture-intelligence`  
**Plan revision:** 2027-01-01  
**Current baseline HEAD:** `363133d91cf31024070ce703d0de8ce72f7cb029`  
**PR:** [#23](https://github.com/brusvv/vt_sheets_filters/pull/23) — Draft, open, not merged

## 1. Current state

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

Tasks:
- [ ] Audit the existing `.cjs` AST inventory and import/export model.
- [ ] Add resolved module dependency edges for statically analyzable local imports/requires.
- [ ] Resolve exported/imported symbol links only when the import binding and export target are statically unambiguous.
- [ ] Preserve unresolved, dynamic, package, and computed imports as explicit uncertain inventory records.
- [ ] Keep module-scoped symbol identity; do not merge same-named exports from unrelated modules.
- [ ] Add fixtures for CommonJS destructuring, aliases, re-exports, cycles, dynamic require/import, and unresolved paths.
- [ ] Add graph schema/version or relation metadata only if required; preserve backward compatibility for existing graph consumers.
- [ ] Extend source fingerprint and regression baseline deliberately to cover the new source scope.

Acceptance:
- Every new edge has source location, relation type, confidence, and resolution evidence.
- No unresolved import or member call is promoted to a proven call.
- Deterministic generation and exact-tree graph checks pass.
- Existing Apps Script graph metrics and behavior remain stable unless a documented baseline change is intended.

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

Start with **P0.1 — Cross-module JavaScript dependency graph**, beginning with an audit-only pass of the current module AST inventory and import/export representations. Produce a short evidence table of resolvable and unresolved import forms before changing the graph schema or adding edges. This reduces the risk of conflating module dependencies with proven function calls.
