# Interactive project dependency graph

The visualizer reads the generated analysis/graph.json. It is a read-only architecture explorer: it does not modify the AST inventory, graph generator, or Mermaid generation pipeline.

## Product model: two first-class modes

The visualizer must provide two equally intentional ways to inspect the same graph snapshot. The hierarchical explorer is the recommended entry point, but it must never replace or silently simplify the full graph.

### 1. Architecture explorer (default)

Progressively navigate the project:

1. **Subsystem overview** — compact subsystem nodes/cards, aggregate cross-subsystem dependencies, and useful counts.
2. **Subsystem → files** — inspect files in the selected subsystem and dependencies between files.
3. **File → functions/call sites** — expand a file to see its functions, call sites, and direct dependencies.
4. **Function/API detail** — focus a function and inspect incoming/outgoing calls, member/API targets, configuration and data references.

Keep surrounding subsystems/files as compact context where practical. Back navigation preserves the current hierarchy location. Search can locate nodes at any depth and navigate to them.

### 2. Full graph

A separate first-class mode exposes the entire generated graph, not a sampled or hierarchy-only approximation.

- Include every node and edge from the selected analysis/graph.json snapshot, including member-expression/API targets and every edge type.
- Never silently omit or merge nodes/edges for readability. Explicit user filters may hide edge types; visual grouping/collapse may change presentation but not the underlying graph membership.
- Provide both **Unified network** (no visible group containers) and **Grouped** (subsystem/file containers) presentations. Switching grouping must not change graph membership.
- Include search, pan/zoom, fit-all, minimap, edge-type filters with counts, node details, incoming/outgoing highlighting, and source navigation.
- Use semantic zoom: compact labels at overview scale, full labels/details when zoomed in. A dense fit-all view is acceptable if the complete graph remains present and explorable.
- Node cards must never overlap. When space is insufficient, expand the canvas, increase spacing, or rely on zoom/scroll; do not drop graph data to make the view appear cleaner. Route edges to reduce avoidable crossings and avoid obscuring labels where feasible.

## Layout and interaction requirements shared by both modes

- Use a measured, collision-aware layout that accounts for actual node dimensions and label lengths, not only node center coordinates.
- Evaluate ELK.js (layered/compound layout) for hierarchical grouping, spacing, and edge routing. Choose based on browser tests and readability; do not treat the library choice as a foregone conclusion.
- Distinguish CALL, MEMBER_CALL, CALLBACK, CONFIG, READS, WRITES, and DYNAMIC visually. Legend and filter counts must match the loaded graph.
- Preserve exact source-site metadata and GitHub source links at every level.
- Keep both modes independently useful and accessible from the mode selector.

## Controls

- Search by node/function name, ID, file path, or subsystem across the complete graph snapshot, regardless of the current hierarchy level. Results show node type and source file; selecting a result opens Full graph and selects the exact node.
- Filter edge types with checkboxes and show counts for the loaded graph/current view clearly.
- Select a node to inspect incoming/outgoing dependencies. Both highlights direct neighbors; Incoming and Outgoing restrict the visible incident edges; Related shows the selected node's incident edges plus edges connecting its direct neighbors. Selected-node edges, related-neighbor edges, and unrelated dimmed paths have distinct visual treatments.
- Pan and zoom; zoom should remain centered on the cursor where applicable.
- Fit all / fit selection; minimap for navigating the full canvas.
- Back navigation for hierarchy mode and reset controls with clear, predictable behavior.

## Verification and acceptance

- Full graph browser tests compare rendered node/edge IDs against the source JSON, proving 100% graph membership rather than checking only aggregate totals.
- Layout tests detect intersecting node rectangles, including long labels and dense clusters.
- Browser tests cover both unified and grouped full-graph presentation, switching without data loss, fit-all, minimap, search, filters, pan/zoom, node details, and source navigation.
- Counts and edge filters match the loaded graph snapshot.
- At fit-all scale, labels may be compact, but node cards never overlap; zooming reveals readable labels and details.
- Serve the repository root over HTTP, then open tools/interactive-graph.html. The page fetches analysis/graph.json using a relative path; opening the HTML directly via file:// is not supported.

## Current implementation note

Status as of 2026-12-04: Full graph renders the complete 1,310-node / 2,916-edge snapshot. Grouped/unified modes, collision-aware grid layout, pan/zoom, fit-all, edge-type filters, node details, minimap, and semantic zoom are implemented. Global search indexes the complete graph; selecting a result switches to Full graph and selects the exact node. Related highlighting shows selected-node incident edges plus edges between direct neighbors, with distinct styling.

C.4.2 browser coverage includes cross-hierarchy search, duplicate display labels, file-path queries, no-result feedback, clearing the query, and Both / Incoming / Outgoing / Related modes. The PR workflow passed on exact head `d34efe27b1b8bc8d42acd27b7b4a5d5ef717bc29` (run 47242042545); the Node unit/graph workflow also passed on that head (run 47242042458). Push runs were cancelled. This is automated PR-CI evidence, not live Google Sheets acceptance and not closure of all UX criteria.

C.4.3 review found and corrected a semantic defect: subsystem-overview aggregates previously merged cross-subsystem edges without preserving their original type, then represented all aggregates as CALL. Commit `5cd4af7` now groups by source subsystem, target subsystem, and original edge type; commit `d34efe2` adds a browser regression test that verifies the rendered edge type for each filtered category. Both changes are covered by the successful PR workflow above.

Source navigation now uses an immutable commit permalink (`4071a8f31a2fdf9d5511aa86099a28dae316aed0`) rather than the mutable feature-branch name. Browser regressions assert the exact revision, file path, and definition line, and verify navigation from the Outgoing connection list to the linked node. The browser suite contains 16 named tests. Implementation/test commits: `ed55e29`, `c90e3b9`, and `c49cfb8`; assertion correction: `65b8b35` and `e01a489`. Exact HEAD `c0925b13fa558d46c009f843542b62b5f0304a25` passed both push and PR workflows: browser 16/16 and Node 286/286. Source revision `4071a8f31a2fdf9d5511aa86099a28dae316aed0` remains valid: no `.gs` files changed between that source snapshot and the exact HEAD. When the graph is regenerated from a new source snapshot, update the pinned revision and test expectation together.

Still open: a separate Incoming connection-list navigation test; full subsystem → file → function/call-site → member/API navigation and Back-state restoration; dedicated dense/long-label collision fixtures; deterministic edge-crossing/label-obstruction evaluation. Outgoing connection-list navigation and immutable source links are covered by the 16/16 browser suite. Exact-head CI on `c0925b13` passed (push and PR; Node 286/286). C.4.3 is in progress, not accepted. PR #21 remains Draft.


## Exact-head status correction — 2026-12-04

The current committed graph snapshot is **1,310 nodes / 2,916 edges**, not 1,367 nodes. The 1,367 figure in the PR description is stale. Exact HEAD `c0925b13fa558d46c009f843542b62b5f0304a25` passed all four push/PR workflow runs; browser tests 16/16 and Node tests 286/286. Full run evidence is recorded in `docs/TEST_LOG.md`. Remaining UX/layout acceptance is still open; PR #21 stays Draft.

## Layout diagnostic baseline — 2026-12-04

Verified exact HEAD before this documentation update: `4154fda018028d3b39c289c60fb14c6c176f21bf`. The browser suite measures the complete graph in Grouped and Unified modes, preserving the same 1,310-node / 2,916-edge inventory.

| Metric | Grouped | Unified |
|---|---:|---:|
| Intersecting edge pairs | 870,938 | 839,594 |
| Edge / unrelated node-card pairs | 54,363 | 34,412 |
| Edges touching at least one unrelated node card | 2,782 | 2,811 |

The measurement samples each quadratic SVG path into 12 line segments, uses a spatial hash for candidate filtering, and excludes edge pairs with a shared endpoint. Card obstruction is tested against the full rectangle of unrelated nodes. This is a deterministic sampled approximation; it is not an exact Bézier-curve intersection solver and does not measure text glyphs separately.

Unified reduces sampled crossing pairs by approximately 3.6% and edge/card obstruction pairs by approximately 36.7%, but both layouts remain congested. These measurements establish a baseline, not acceptance of current routing.

Exact-head CI on `4154fda018028d3b39c289c60fb14c6c176f21bf`:
- Interactive graph prototype: push run `47266003291` PASS; PR run `47266009937` PASS; browser suite **19/19** on both.
- Node unit tests: push run `47266003329` PASS; PR run `47266009934` PASS; Node suite **286/286** on both.
- Mermaid: **296 diagrams across 64 Markdown files** rendered successfully.
- Graph regression: PASS; 0 direct-call cycles, 0 unresolved Identifier calls, 0 duplicate node IDs, 0 duplicate edges, no regression failures. The known AUD-015 unresolved callback remains allowlisted.

Next: compare a deterministic edge router (including ELK.js) against these same diagnostics, verify graph membership parity and runtime cost, and only then decide whether a production dependency is justified. PR #21 remains Draft.

## ELK routing experiment — 2026-12-04

A transient CI-only experiment evaluates ELK.js 0.12.2 on the complete 1,310-node / 2,916-edge graph. No ELK production dependency has been added.

All successful tested layered configurations routed every edge, produced zero node-rectangle collisions, and produced zero intersections between an edge route and an unrelated node card.

| Layering strategy | Time | Crossing pairs | Node-bounds width × height |
|---|---:|---:|---:|
| LONGEST_PATH | 3.69 s | 273,343 | 56,996 × 56,582 |
| NETWORK_SIMPLEX | 2.65 s | 194,831 | 41,486 × 42,317 |
| COFFMAN_GRAHAM (bound 32) | 16.38 s | 219,081 | 43,934 × 49,431 |
| MIN_WIDTH | 22.07 s | 182,132 | 74,456 × 52,071 |
| STRETCH_WIDTH | 3.48 s | 245,906 | 35,588 × 52,283 |
| NETWORK_SIMPLEX, spacing 16/24 | 3.62 s | 194,831 | 39,512 × 38,374 |

NETWORK_SIMPLEX is currently the best overall trade-off: much lower crossing count than the existing quadratic router, zero card obstruction, and lower runtime than the alternative layered strategies. MIN_WIDTH gives fewer crossings but takes substantially longer and creates a larger canvas. The tested ELK layouts are nevertheless much more expansive than the current app layouts (Grouped 8,676 × 6,052; Unified 11,654 × 2,194). Even the best NETWORK_SIMPLEX bounds occupy about 29× the Grouped node-bounds area and 59× the Unified area.

The comparison measures the current quadratic SVG paths by 12-segment sampling and ELK orthogonal routes by their returned polyline segments. Candidate pairs are spatially hashed; shared-endpoint edge pairs are excluded. Obstruction is tested against complete unrelated node rectangles. Results are deterministic approximations, not analytic Bézier intersections or text-glyph overlap.

Latest experimental code commit 0793c77 tightens node, layer and edge spacing to 8/8/8/6. Its exact-head CI is pending/in progress; do not treat that spacing configuration as accepted until the browser and Node/graph workflows finish. Previous successful full-graph ELK browser benchmark on a35802b passed 20/20 tests.

**Decision:** ELK has demonstrated a major readability improvement in edge routing, but the current full-graph layered layout is not accepted because of its canvas footprint. Continue with compact spacing and/or subsystem-aware compound layout before deciding on production adoption.

### Compact ELK spacing result — 2026-12-04

The current best measured full-graph configuration uses ELK layered with NETWORK_SIMPLEX layering, BRANDES_KOEPF placement, LAYER_SWEEP crossing minimization, ORTHOGONAL routing, and spacing 4/4/4/3 (node-node / between-layers / edge-node / edge-edge).

Exact browser verification on implementation head 0efa9d1:
- 20/20 browser tests passed (workflow run 47271715585).
- 1,310 nodes / 2,916 edges; 2,916 routes returned.
- Layout time 2,250 ms.
- 195,035 edge crossing pairs; 0 edge-to-unrelated-card obstructions; 0 node collisions.
- Node bounds: 22,762 × 28,998.

Tightening spacing from 8/8/8/6 reduced node-bounds area by about 16%, with only about 0.09% more crossing pairs. The layout is still substantially larger than current Grouped/Unified layouts (about 12.6× / 25.8× node-bounds area). Continue with compound/subsystem-aware layout before production adoption.

The exact-head Node/graph workflow run 47271715646 was still running Mermaid validation at the time of this entry. This is browser-test acceptance only, not full CI acceptance.

### Compound subsystem layout comparison — 2026-12-04

A hierarchy with 11 subsystem containers was tested using both ELK hierarchy modes:

| Mode | Time | Routed / total edges | Missing | Edge/card obstructions | Node bounds |
|---|---:|---:|---:|---:|---:|
| INCLUDE_CHILDREN | 13.87 s | 2,916 / 2,916 | 0 | 0 | 58,284 × 51,999 |
| SEPARATE_CHILDREN | 0.79 s | 512 / 2,916 | 2,404 | 782 | 7,658 × 5,154 |

INCLUDE_CHILDREN routes all edges but increases sampled crossing pairs to 644,013 and creates a very large drawing. SEPARATE_CHILDREN produces a compact node area but leaves 2,404 edges without routes and still has 782 unrelated-card obstruction pairs. The compact result is not a valid full dependency graph because most cross-hierarchy connections are not routed.

The browser negative-control test records this explicitly and passes only when missing routes are observed. The flat NETWORK_SIMPLEX layout with 4/4/4/3 spacing remains the best current candidate (2,916/2,916 routes, 195,035 crossings, zero card obstruction, 2.25 s, node bounds 22,762 × 28,998). Continue exploring a two-level router only if it can preserve all 2,916 original edges.




## Exact-head CI confirmation — 2026-12-04

Verified branch HEAD: `2474e25fbe8d469951f0c819e52feafd088d0728`. All four push/pull_request workflows passed:
- Interactive graph prototype: push `47313856577`, pull_request `47313865618`; browser suite **21 passed, 1 skipped**.
- Node unit tests: push `47313856939`, pull_request `47313865633`; **286/286 passed**.
- Mermaid validation rendered **296 diagrams across 64 Markdown files**; graph regeneration, deterministic check, regression baseline, and committed-tree equality passed.

The one skipped browser test is the port-bridged compound ELK research benchmark, excluded from the CI time budget. It is not evidence of a successful routing implementation.

### Current routing decision

The flat ELK candidate remains the strongest fully routed experiment:
- 1,310 nodes / 2,916 original edges; 2,916 routes.
- NETWORK_SIMPLEX + BRANDES_KOEPF + LAYER_SWEEP + ORTHOGONAL; spacing 4/4/4/3.
- 195,035 sampled crossing pairs; zero unrelated-card obstruction pairs; zero node collisions.
- Bounds 22,761.6 × 28,998.1; 2,137 ms on the PR runner.

The compact `SEPARATE_CHILDREN` mode remains a negative control (512 routes, 2,404 unrouted, 782 edge/card obstruction pairs). `INCLUDE_CHILDREN` routes every edge but is much larger and has 644,013 crossings. Neither compound mode is accepted. ELK remains a transient experiment dependency, not a production dependency.

### Two-level routing design to investigate

A valid next design must not use subsystem-level aggregates as replacements for the original graph edges. Aggregates may guide subsystem placement and port allocation only; every original edge must be reconstructed as its own complete route.

Proposed stages:
1. Freeze graph/source revision and stable node/edge IDs.
2. Build a deterministic subsystem meta-graph with a reverse index from each bundle to all original edge IDs (source subsystem, target subsystem, edge type).
3. Place subsystem containers on the meta-graph and compute container bounds from local layout plus port lanes/padding.
4. Lay out each subsystem's internal nodes and edges in local coordinates.
5. Allocate deterministic boundary ports for cross-subsystem edges, ordering by neighboring container, endpoint, type, then stable edge ID.
6. Route each original cross-subsystem edge from source node to source port, through the corridor/bundle, then target port to target node. Shared trunks must fan out into separately addressable original paths.
7. Transform local paths into global coordinates and validate endpoint attachment and finite coordinates.

Acceptance gates:
- Exact inventory parity: 1,310 nodes and 2,916/2,916 original edge IDs, exactly once.
- Zero missing, duplicate, malformed, or non-finite routes.
- Zero node collisions and zero edge intersections with unrelated node rectangles.
- Record crossings, obstruction, port congestion, subsystem overlap, label/card overlap, footprint, and runtime separately for internal and external routes.
- Deterministic output on repeated runs.
- First-candidate target: at least 30% lower node-bounds area than flat ELK, with crossing count no more than 10% above 195,035 unless a documented trade-off justifies it.

The thresholds above are proposed experiment criteria, not achieved results. Do not switch the production visualizer or add ELK to runtime dependencies unless the complete benchmark passes and is separately reviewed.



## Two-level routing experiment — decomposition foundation

The first implementation slice is available in `tools/two-level-routing-plan.cjs`. It creates a deterministic, lossless routing inventory:
- 11 subsystem groups and 1,310 nodes.
- 512 intra-subsystem edges retained individually.
- 2,404 cross-subsystem edges grouped into 40 bundles over 35 directed subsystem pairs.
- Each bundled original edge retains its stable `edgeRef`, source array index and original edge object. Bundle identity includes source subsystem, target subsystem and edge type, so reverse direction and different edge types are never merged.

The largest bundle contains 477 original `MEMBER_CALL` edges from `filtering` to `member-expression`. This is a placement/routing aggregation only; it does not remove any of those 477 original dependencies.

Tests in `tests/two-level-routing-plan.test.cjs` cover full edge inventory parity, stable output, subsystem direction/type correctness, invalid endpoints, duplicate node IDs and parallel original edges.

**Not yet implemented:** local subsystem layouts, subsystem meta-layout, geometric boundary ports, cross-subsystem path reconstruction, and route geometry validation. The decomposition helper must not be described as a completed router. The next stage builds local layouts and a meta-graph, then reconstructs one complete path for each original edge. Production visualization and Apps Script runtime remain unchanged.


## Two-level subsystem placement — first geometry slice (2026-12-04)

Added `tools/two-level-subsystem-layout.cjs` as a development-only experiment. It runs a flat ELK layout independently for each of the 11 subsystems, then lays out the 11 resulting containers as a second-level meta-graph. The meta-graph has one edge per lossless bundle (40 edges), preserving source subsystem, target subsystem and edge-type distinctions.

The experiment currently reports:
- 1,310 original nodes placed with their original IDs.
- 512 intra-subsystem original edges laid out individually and retained as local routes.
- 2,404 cross-subsystem original edges represented by 40 meta-graph bundle routes; each bundle route retains its full original-edge reference list.
- Local node and internal-route coordinates translated into the global scene coordinate system.

The result deliberately sets `completeOriginalEdgeRouting: false`. A bundle route is not a substitute for an original dependency path: the 2,404 cross-subsystem edges still need deterministic boundary ports, source/target escape corridors, and individual path reconstruction. This implementation must not be presented as a finished router or integrated into production rendering.

A new Node test file covers the two-level composition contract using a deterministic ELK adapter. The interactive-graph CI also runs the real ELK experiment after installing ELK transiently. Record the exact-head metrics in TEST_LOG only after all workflows finish.


### Exact-head two-level placement benchmark — 2026-12-04

Implementation HEAD `d264d30fa4de5f0f64c4ce4d3886d9b642f5b186` passed all four CI workflows. The real ELK experiment measured:

| Metric | Result |
|---|---:|
| Original nodes placed | 1,310 / 1,310 |
| Original edges | 2,916 |
| Intra-subsystem edges individually routed | 512 / 512 |
| Cross-subsystem edges represented in bundles | 2,404 / 2,404 |
| Meta bundles placed | 40 / 40 |
| Node bounds | 15,734 × 4,387.7 |
| Meta graph bounds | 15,898 × 4,580.7 |
| Runtime | 813–819 ms |

The node-bounds rectangle is about 89.5% smaller than the flat ELK rectangle (22,761.6 × 28,998.1). This is a node-placement compactness comparison only. No crossing or obstruction conclusion can be drawn yet because individual cross-subsystem paths are not present. The result explicitly reports `completeOriginalEdgeRouting=false`.

Exact-head CI:
- Interactive graph push `47324184859` and PR `47324189730`: PASS; browser suite 21 passed, 1 skipped.
- Node push `47324184814` and PR `47324189727`: PASS; 294/294 tests.
- Mermaid rendered 296 diagrams across 64 Markdown files; graph regeneration/determinism/regression and committed-tree checks passed.

The next stage is deterministic boundary-port allocation and individual reconstruction of all 2,404 external original-edge paths. Do not promote this placement experiment to production or call it a complete router.


## Boundary-port reservation experiment — 2026-12-04

The initial boundary-port allocator exposed a real capacity problem: without reserved lanes, 10 of 20 container sides were congested and the minimum port spacing was only 1.247 scene units. The subsystem layout now performs iterative meta-layout reservation before assigning final ports.

For each original cross-subsystem edge, the allocator assigns an individual source and target port. Bundles remain lossless placement hints; they do not collapse original edge identity. Container dimensions are expanded to provide 12-unit end insets and at least 6 units of port spacing. The meta-layout repeats until the reservation is stable (maximum 8 passes).

Exact interactive CI on HEAD `13816abf45d1c721e939d040d7429093adc5aba2`:
- Push `47326473110`, PR `47326484382`: both PASS; browser 21 passed, 1 skipped.
- 1,310 nodes / 2,916 edges; 512 internal routes; all 2,404 cross-subsystem edges receive both boundary ports.
- 40 bundles; 3 reservation passes; 25 port side groups; zero congested groups; minimum spacing 6.
- Node bounds 15,694 × 10,832; meta graph 15,858 × 12,068; runtime 842–876 ms.

The larger height is expected: the earlier unreserved 15,734 × 4,388 node rectangle was too short to host dense port sets. The reserved node-bounds area is still about 74.2% smaller than flat ELK (22,761.6 × 28,998.1), but this is not a full router result. Individual source-node escape paths, target-node entry paths, shared corridors, crossings, and obstacle intersections are not yet implemented or measured. `completeOriginalEdgeRouting` remains false.

The next engineering stage reconstructs one complete route per each of the 2,404 cross-subsystem edges and validates endpoints, finite coordinates, collisions, unrelated-card obstruction, crossings, determinism, and total footprint.


## Exact-head boundary-port reservation CI — 2026-12-04

HEAD `5babc4b0bf781f0226e6c101c1d1c2a57631309b` passed all four CI runs: interactive push `47327329191` / PR `47327340790`; Node push `47327329389` / PR `47327340814`. Node tests: **302/302** on both runs. Browser tests: **21 passed, 1 skipped** (the expensive port-bridged compound ELK research benchmark). Mermaid validation: **296 diagrams across 64 Markdown files**.

The real two-level experiment placed 1,310 nodes, routed 512/512 internal edges, placed 40/40 bundle routes, and assigned both boundary ports to all 2,404 cross-subsystem edges. Reservation converged in 3 passes; 25 side groups had zero congestion and minimum spacing 6. Node bounds were 15,694 × 10,832.0167; meta bounds 15,858 × 12,068; runtime 866 ms.

This remains a placement and port-capacity result, not a complete router: `completeOriginalEdgeRouting=false`. Individual source-to-target paths, edge crossings and unrelated-card obstruction are not yet measured. The next stage must construct and validate all 2,404 original external routes. No production integration or Apps Script runtime changes; PR #21 remains Draft.

## Libavoid route reconstruction — bounded smoke verification (2026-12-05)

A separate development-only adapter now uses @mr_mint/elkjs-libavoid to reconstruct individual cross-subsystem edge paths while preserving the existing two-level node placement. The regular interactive CI runs a balanced 64-edge smoke sample against all 1,310 node rectangles.

Exact-head verification on dbb199d5835237e910f59ce1e27e3a75a0eee285:
- Interactive push 47383853571 and PR 47383869719: PASS.
- Node push 47383853759 and PR 47383869128: PASS; **311/311** tests.
- Interactive tests **18/18**; browser suite **18 passed, 1 skipped**.
- Mermaid rendered **296 diagrams across 64 Markdown files**.
- Libavoid returned **64/64** sample routes, with 0 endpoint attachment failures, 0 non-finite routes, 0 non-orthogonal segments, and **0 unrelated-card obstruction pairs**.
- The sample used 217 bends and 281 segments; routing took **11.307 s**.

This result validates only the bounded sample. It does not establish the quality of the remaining 2,340 cross-subsystem routes, and global route crossings have not been measured. The experiment keeps completeOriginalEdgeRouting=false and geometryAccepted=false.

The full 2,404-edge benchmark is separated into a manually dispatched 60-minute workflow that uploads the full route artifact. The workflow is present but has not yet been run. Do not infer full-route acceptance from the smoke sample.

ELK and Libavoid remain transient experiment dependencies. No production visualizer or Apps Script runtime change. PR #21 remains Draft and unmerged.


## Independent Libavoid geometry validation — 2026-12-05

The full-routing artifact now includes a geometry snapshot alongside its route inventory: all placed node rectangles and all subsystem container rectangles. This is required because route points alone are insufficient to independently verify card obstruction, node collisions, containment, or subsystem overlap.

A separate tool, `tools/validate-two-level-routing-geometry.cjs`, validates the artifact against the checked-out `analysis/graph.json`. It does not consume Libavoid's internal obstruction or crossing counters. It independently checks:
- Exact graph node and original-edge inventory, including stable edge references and uniqueness.
- Finite route coordinates, source/target boundary attachment, and orthogonal segments.
- Route intersections with unrelated node rectangles and pairwise node collisions.
- Node-to-subsystem identity, subsystem-container inventory, valid rectangles, node containment, and container overlap.
- Route-pair crossings, shared-segment overlaps, endpoint touches, and node-bounds footprint.

The validator reports crossings and touches separately. Pairs that meet at a common graph endpoint are not automatically discarded: a genuine overlap or crossing elsewhere on the same pair is still measured. Shared segment overlap is a hard rejection. Its spatial index is segment-based rather than route-bounds-based, avoiding false candidate pairs caused by empty areas inside long orthogonal polylines. The subsystem-container inventory also requires exactly one container per graph subsystem; duplicate container identities are rejected. The initial crossing ceiling is 214,538 route pairs (10% above the measured flat-ELK reference of 195,035); it is an experiment acceptance threshold, not an achieved result.

The manual full-routing workflow runs this validator after generating all routes and stores both the route artifact and the independent validation report. A non-zero validator exit blocks artifact upload. The route-generation artifact continues to set `geometryAccepted: false`; only the separate validator computes its own acceptance result.

**Status at this documentation update:** implementation and unit tests are present; the full 2,404-edge workflow has not yet been manually dispatched. No full-route geometry acceptance is claimed. Production visualization and Apps Script runtime remain unchanged; PR #21 remains Draft.


## Full Libavoid benchmark attempt — 2026-12-05

Manual workflow run [47516958001](https://github.com/brusvv/vt_sheets_filters/actions/runs/47516958001) checked out `3bdde89a7864e3ad6c86b0e463405bf2707d15c2`. Full routing completed successfully in 1,378,774 ms: 1,310 nodes, all 2,916 original routes (512 internal and 2,404 cross-subsystem), 69 routing batches at concurrency 4, 12,638 segments, and 10,234 bends. The route generator reported zero endpoint attachment failures, non-finite routes, non-orthogonal segments, and unrelated-card obstruction pairs.

The independent validator then crashed before emitting its report. Root cause: its unrelated-card obstruction helper assumes orthogonal segments, but the validator invoked it even after detecting a malformed diagonal segment. This was a validator failure, not evidence that the generated routes passed geometry acceptance. No artifacts were uploaded in this run, so independent crossing, overlap, node-collision, and containment metrics remain unknown.

The validator now skips the orthogonal-only obstruction scan for a route already marked as non-orthogonal, while retaining the non-orthogonal violation as a hard rejection. A regression test covers the former crash path. Its CLI also emits a structured JSON `fatalError` report for unexpected exceptions. The workflow uploads available route and validation artifacts with `if: always()`, so a validation failure no longer discards the generated route inventory.

CI on HEAD `7ab316d4a9e7341a5eb957f03bbae2122e5109a1` passed both push and PR workflows (interactive graph and Node unit tests). Follow-up changes `dc4bf68` and `88c0519` improve diagnostics and artifact retention; their CI and a fresh full benchmark are pending. Do not claim geometry acceptance until a fresh full run produces a successful independent report.


## Port-bridge portal geometry specification

The next research slice is documented in [Port-bridge routing: portal geometry specification](PORT_BRIDGE_GEOMETRY_SPEC.md). It defines the Stage A wall/opening model, clearance constraints, proxy topology, invariants, and the focused test matrix. This is a design specification only; portal geometry and complete port-bridge routing are not yet implemented or accepted.


## Focus view and interaction fixes (branch `work/interactive-graph-visual-redesign`)

Base: `e9f6eb5` (`feat/interactive-project-graph`).

**Fixed**

- The `.edge` CSS rule overrode the per-type `stroke` attribute, so all seven types rendered grey.
- Wheel zoom-out below scale 0.2 jumped up to 0.2 (zoomed in).
- Panning the background cleared the selection.
- Incoming/Outgoing also highlighted neighbours from the opposite direction.
- Back now restores edge filters, query, grouping and transform; view switches and search jumps are reversible.

**Added:** `tools/focus-layout.js` — deterministic one-hop layout (node → call sites → member/API). For all 1,310 nodes, `tests/focusLayout.test.cjs` checks edge-set equality with `graph.json`, no card overlap, no edge entering a card, no collinear overlap between different type/direction lanes. Edge crossings are not eliminated.

**Full graph geometry is unchanged.** Current renderer, grouped: 870,938 crossings, 54,363 edge/node obstructions. ELK 0.12.2 flat layered: 195,035 crossings, 0 obstructions, 7.5–9 s layout, about 22.8k × 29.1k scene units. ELK was not adopted.

Frame time (`node tools/bench-interactive-graph.cjs`, headless Chromium 159, 1 CPU, 1440x900, 5 alternating runs, median [min-max] ms, before -> after):

| Operation | Before | After |
|---|---:|---:|
| Full render | 330 [311-355] | 317 [307-349] |
| Zoom | 350 [333-583] | 284 [283-350] |
| Search | 412 [396-484] | 297 [287-308] |
| Select | 492 [472-1015] | 392 [362-444] |
| Open Focus | n/a | 54 [50-87] |

Dashes are disabled above 600 rendered edges to keep paint cost down. Back also restores the subsystem group frames. Card text in Focus is unique for all 1,310 nodes.

Not verified: GPU browsers, Firefox/Safari, touch devices, dark theme screenshots, memory use.

### Remediation (v2)

- `FocusLayout` is inlined in `tools/interactive-graph.html` between `focus-layout:begin/end` markers. The page stays self-contained; v1 loaded an external script and failed 2 of 18 tests in `tools/interactive-graph.test.cjs`.
- Focus: wheel scrolls (Shift for horizontal), Ctrl/Cmd+wheel and buttons zoom, arrows/PageUp/PageDown/Home/End and a scrollbar also scroll. Back restores position and the call-site panel.
- Zoom lower bound is a constant 0.05.
- Rows are grouped by lane, farthest lane first. Over all 1,310 nodes, edge crossing points went from 336 (91 nodes) to 4 (2 nodes). Shared trunks of one type and direction are intentional.
- Geometry: `node tools/measure-focus-geometry.cjs`; checker `tests/helpers/segmentGeometry.cjs`.
- Limitation: the focused card and column titles scroll out of view in long lists.

## C.4.3 final acceptance audit (2026-12-30): NOT ACCEPTED

Branch `work/interactive-graph-visual-redesign-v2`, audited from `1c7207f`.

**Blocker: missing dependencies.** 79 static calls to 11 local (nested) functions in 8 files have no edge, although those functions exist as nodes (for example `columnToNumber_` in `core/triggers.gs`). Two more calls go through parameters. Reproduce: `node tools/audit-graph-sources.cjs`. Fixing it changes `graph.json`, Mermaid output and the regression baseline, so it needs a separate decision.

Verified by the same audit: no duplicate node ids or edges, no dangling endpoints, all 2,916 edges have source positions that match the code, `.gs` files equal the pinned source-link revision.

**Fixed here:** a connection to a node not drawn by the current view selected nothing; only 80 of a node's connections were reachable; long paths lost the file name; two uppercase callback names overflowed their cards at 1920 px.

**Routing, Focus view, 87 nodes with 10+ neighbours (current vs elkjs 0.12.2 layered):** crossing points 2 vs 0, card intrusions 0 vs 0, total length 1,228,194 vs 1,071,664, bends 3,154 vs 2,884, layout time about 0.1 s vs 2.1 s in total, ELK deterministic. ELK is not adopted: the gain is small against a 1.6 MB bundle and the slower layout.

**Still open:** full graph unreadable and its edges not selectable; Overview edges overlap; identical labels are not told apart in search results and connection lists; browser tests have not run in GitHub CI for this branch.

## C.4.3.6 local function edges (2026-12-31)

The audit blocker above is resolved. The analyzer dropped every call whose name had a local binding. It now links the call when the binding is provably one function (`CALL`, confidence `static-local-binding`); calls through parameters or unprovable values are `DYNAMIC`. Nested functions that share a name get an `@line` suffix.

Result: 1,310 → 1,318 nodes, 2,916 → 2,997 edges; CALL 662 → 741, DYNAMIC 3 → 5, other types unchanged. Checked by `tests/localCalls.test.cjs` and, once, against eslint-scope (79 of 79 targets match). Two nodes listed earlier as existing (`getMetadataBlock`) did not exist before.

`auditRichTextMatrix_` is declared twice at top level in `performance/jsonAudit.gs`; this is in the project source and is shown as a duplicate global, not changed here.
