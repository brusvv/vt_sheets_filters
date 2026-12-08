# Port-bridge routing work plan

**Updated:** 2026-12-06  
**Branch:** `feat/interactive-project-graph`  
**Specification:** [PORT_BRIDGE_GEOMETRY_SPEC.md](./PORT_BRIDGE_GEOMETRY_SPEC.md)  
**Status:** Full-graph inner-proxy placement and portal-connector checks are CI-verified. The 40-route outer-proxy corridor matrix now has a zero-overlap candidate after a diagnostic endpoint reassignment, but 13 route crossings remain and complete original-edge paths are not assembled. Stage A acceptance remains open. Stage B is not authorized yet.

## Goal

Replace point-only subsystem boundary ports with a verifiable wall-opening and route-assembly model without changing the production renderer or graph generator until the experimental pipeline demonstrates complete, deterministic, obstruction-free routes.

The original-edge identity must remain stable throughout the process. The final acceptance target is all 2,916 graph edges represented exactly once, including all 2,404 external edges, with no malformed routes, node-card/container obstructions, or non-deterministic output. Crossings, overlaps, footprint, and runtime remain separate quality metrics.

## Current implementation

| Area | Implemented evidence | Status |
|---|---|---|
| Pure wall-frame builder | Deterministic wall rectangles, portal intervals, corner blocks, buffer-aware clearance | Implemented |
| Portal identity | Unique `edgeRef + role`, exact expected-portal matching | Implemented |
| Route geometry validator | Complete orthogonal wall crossing, exact portal identity, exactly one expected crossing | Implemented |
| Buffer semantics | Geometry buffer matched to Libavoid `shapeBufferDistance`; safe/unsafe boundary controls | Bounded integration verified |
| All-side integration | Four sides and eight corner-adjacent Libavoid fixtures | CI verified |
| Negative controls | Closed wall, outside-clearance, wrong portal, partial crossing, diagonal shortcut | Implemented / tested |
| Wall coverage | Cell-partition gap and unexpected-block detection with mutation tests | Implemented in this update |
| Real graph-node inner-proxy placement and wall connectors | Full-graph smoke creates 4,808 inner proxies and validates each wall-facing connector against its exact buffered portal | Implemented; CI pending |
| Outer proxy corridor and inter-container clearance | Diagnostic-only placement against real allocated ports; reports raw and buffer-aware collisions, clearances, and subsystem-pair inventory | Implemented; measurement exposes blockers; acceptance open |
| Local source/target stubs | Not implemented | Open |
| Multi-subsystem wall interactions | Only isolated/same-wall multi-portal fixtures exist | Open |
| Original-edge path assembly | Not implemented | Open |
| Production integration | No production routing or renderer changes | Explicitly out of scope |

## Stage A — portal geometry and its acceptance evidence

- [x] Deterministic wall-frame construction and portal splitting.
- [x] Corner-safe wall segmentation without overlapping wall rectangles.
- [x] Unique portal identity and finite/in-bounds portal validation.
- [x] Buffer-aware opening width and inter-portal clearance.
- [x] Shared route validator for complete orthogonal wall crossings.
- [x] Exact expected `edgeRef + role` validation and exactly-one-crossing rule.
- [x] Libavoid smoke on all four sides and eight corner-adjacent positions.
- [x] Closed-wall and outside-clearance negative controls.
- [x] Safe/unsafe buffer-boundary integration controls.
- [x] Geometric coverage checker with deliberate missing-wall and blocked-opening mutations.
- [x] Place buffered inner proxies against actual full-graph node rectangles; verify boundary-face alignment, subsystem interior bounds, unique edge endpoint identity, and zero node/proxy or proxy/proxy overlaps.
- [ ] Verify outer proxy placement and corridor clearance between adjacent subsystem containers.
- [ ] Validate outer/global route segments inside assigned inter-subsystem corridors, not merely outside wall rectangles.
- [x] Record exact-head push CI for the full-graph inner-proxy implementation.

**Exit rule:** do not start Stage B until every Stage A item is checked, the full CI for one exact HEAD is green, and the spec plus this plan record the same evidence.

## Stage B — proxy routing

Only after Stage A acceptance:
- create deterministic inner/outer proxy shapes derived from original edge identity and endpoint role;
- place proxies relative to actual graph nodes and allocated portal centers;
- prove proxy dimensions, non-overlap, and wall-clearance constraints;
- assert Libavoid source/target attachment points coincide with portal connector endpoints within epsilon;
- test dense and corner-constrained node neighborhoods;
- preserve stable route inventory and fail closed on missing/duplicate routes.

## Stage C — local stubs

- Route real source/target cards to inner proxies.
- Measure card, sibling-node, and subsystem-wall obstruction separately.
- Validate stub endpoint attachment and orthogonality.
- Check that stubs remain inside their owning subsystem and do not cross unrelated portals.
- Include isolated, dense, and boundary-adjacent node fixtures.

## Stage D — portal connectors and path assembly

- Build fixed axis-aligned connectors through the allocated openings.
- Join source stub, source connector, global middle, target connector, and target stub.
- Validate continuity, endpoint identity, no zero-length/duplicate segments, no gaps, and exact original-edge identity.
- Re-run the shared route validator against both endpoint subsystems.

## Stage E — multi-subsystem interactions

- Add at least three subsystem containers with routes crossing different sides.
- Keep third-party subsystem walls and interiors as obstacles.
- Prove each route uses only its own source and target portals.
- Cover adjacent, aligned, nested-looking, and congested placements.
- Measure inter-route crossings and overlaps independently of wall obstruction.

## Stage F — bounded graph samples

- Start with 100 external edges, then 512.
- Preserve dense member-expression traffic and original edge identity.
- Compare route inventory, obstruction counts, crossings, footprint, and runtime against the current baseline.
- Do not silently drop, merge, or simplify original edges.

## Stage G — full graph

- Route all 2,404 external edges.
- Confirm all 2,916 original edges appear exactly once in the final graph artifact.
- Require deterministic regeneration and zero malformed/non-finite routes, node-card obstructions, and container/wall obstructions.
- Report crossings, overlaps, footprint, and runtime as separate metrics.
- Only after acceptance consider production integration.

## Latest CI evidence before this update

On HEAD `c95f51386eb8851b85578ed43a43133fc6ef6c02`:
- Node unit tests and graph validation: run [47613918654](https://github.com/brusvv/vt_sheets_filters/actions/runs/47613918654) — success.
- Interactive graph and Libavoid smoke: run [47613918559](https://github.com/brusvv/vt_sheets_filters/actions/runs/47613918559) — success.

The current update changes geometry metrics/tests and documentation, so these runs do not validate the new commit. New exact-head CI evidence must be recorded after the update.

## Guardrails

1. Do not modify Apps Script runtime files, graph generation, or production renderer as part of this experiment.
2. Do not treat Libavoid returning a route as proof that the route respects walls; run the independent geometry validator.
3. Keep synthetic proxy smoke evidence distinct from evidence involving real graph nodes.
4. Keep route inventory, wall obstruction, card obstruction, crossings, overlaps, canvas footprint, and runtime as separate measurements.
5. Keep Stage B blocked until Stage A acceptance is explicit.


## Real-graph inner proxy placement — 2026-12-06

Added `tools/two-level-portal-proxies.cjs` and `tools/two-level-portal-proxy-placement-smoke.cjs`.

The new smoke runs the existing full-graph two-level ELK placement, allocates the real 4,808 source/target boundary ports, then creates one deterministic inner proxy for every endpoint. Each proxy is:
- inside the owning subsystem's wall-buffered interior;
- offset from the wall by wall thickness + Libavoid obstacle buffer + epsilon;
- aligned so its wall-facing proxy face has the same tangent coordinate as the allocated portal;
- assigned a stable ID derived from original `edgeRef + role`.

The validator checks exact endpoint identity, subsystem bounds, proxy dimensions, and intersections against all actual placed graph-node rectangles and other proxies. It fails closed on any collision or invalid placement.

This is a full-graph **placement** check, not a local-stub route test. It does not prove that the node-to-proxy path is routable, does not create outer proxies in the inter-container corridor, and does not validate multi-subsystem corridor clearance. Those remain open and Stage B remains blocked.

The smoke is added to the interactive graph CI workflow immediately after the existing full-graph placement/boundary-port experiment.


## Exact-head verification and CI publication guard — 2026-12-06

HEAD `269788e0289a44f094d903144cea5215f9c1d7d4`:
- Interactive graph push workflow [47617033209](https://github.com/brusvv/vt_sheets_filters/actions/runs/47617033209): success.
- Node push workflow [47617033224](https://github.com/brusvv/vt_sheets_filters/actions/runs/47617033224): success, including unit tests, AST inventory, deterministic graph generation, all Mermaid diagrams, regression baseline, report, and committed-tree verification.
- Interactive graph PR workflow [47617037512](https://github.com/brusvv/vt_sheets_filters/actions/runs/47617037512): success.

The Node workflow publication step was narrowed to the feature-branch `push` event only. PR runs validate the generated artifacts but do not attempt to push from GitHub's detached PR checkout. This removes the previously observed detached-HEAD push failure. The exact-head push workflow confirms the branch-side artifact sync and verification path succeeds.

Full-graph proxy placement metrics:
- 1,310 graph nodes, 2,916 original edges, 2,404 cross-subsystem edges;
- 4,808 allocated boundary ports and 4,808 unique inner proxies;
- 25 subsystem-side groups, minimum port-center spacing 6;
- zero proxy/node overlaps and zero proxy/proxy overlaps;
- placement smoke elapsed approximately 970 ms in the recorded CI run.

The proxy smoke does not validate local card-to-proxy stubs, outer proxy attachment, or inter-container global corridors. Stage A remains open.


## Inner proxy-to-portal connector validation — 2026-12-06

The real-graph proxy smoke now also validates the short orthogonal connector from each inner proxy's wall-facing boundary point to its allocated subsystem boundary point.

For every subsystem, the smoke constructs the actual wall geometry using one opening per allocated endpoint. The portal width is 3.5 units; with the current obstacle buffer of 1 and epsilon of 0.05, adjacent opening envelopes require 5.6 units of center spacing, within the measured minimum 6-unit spacing. The geometry builder rejects any side group that cannot satisfy this clearance.

Each connector is passed through `validateRouteAgainstWallGeometry` with its exact `edgeRef + role`. Acceptance requires:
- one complete orthogonal wall crossing through the expected portal;
- zero wall-obstacle intersections;
- zero crossings outside allocated openings;
- zero identity, buffer-clearance, or crossing-count mismatches;
- zero wall coverage gaps or unexpected opening blocks.

This proves the inner proxy's short portal connector against the generated geometry for the full graph. It does not route from the actual node card to the inner proxy, does not create outer proxies, and does not prove a global inter-subsystem corridor. Those remain open.


## Outer proxy corridor diagnostic — 2026-12-06

A diagnostic-only full-graph analysis has been added in `tools/two-level-outer-proxy-corridors.cjs` and wired into the existing real-graph proxy placement smoke.

For every allocated endpoint, the diagnostic creates a hypothetical outer proxy rectangle outside the owning subsystem wall. Its wall-normal offset is:

`wallThickness + obstacleBuffer + epsilon`

and its tangent coordinate remains aligned with the allocated portal. The default proxy size remains 4 units. This is a geometric placement model only: no Libavoid route is requested, and collisions do not fail the smoke at this diagnostic stage.

The report includes:
- outer proxy count and unique `edgeRef + role` inventory;
- raw rectangle overlaps and buffer-envelope conflicts with every foreign subsystem container;
- raw and buffer-aware minimum outer-proxy-to-foreign-container clearance and the tightest pairs;
- raw outer-proxy/outer-proxy overlap count and buffer-envelope conflict count;
- raw and buffer-aware proxy-to-proxy clearance, including cross-subsystem minima and tightest pairs;
- endpoint counts and side inventory grouped by subsystem pair.

The diagnostic expands both compared rectangles by the configured Libavoid obstacle buffer when calculating buffer-envelope conflicts; a pair with no raw overlap can still be flagged if the two buffered envelopes touch or overlap. Raw geometric gaps and buffer-aware clearances are reported separately. The diagnostic is intentionally non-accepting. A zero collision count would be necessary but not sufficient for Stage A: the subsequent step must validate actual global route segments inside the assigned corridors and against third-party subsystem containers. If collisions are reported, first quantify the affected subsystem pairs and canvas-footprint cost before changing meta-layout spacing.

Unit tests cover all four placement inputs through boundary validation, buffer-aware offset, foreign-container collisions, proxy collisions, and invalid/duplicate endpoint identities. The exact-head full-graph CI result and measured metrics must be recorded before deciding whether to increase spacing or introduce reserved corridor bands.


### Full-graph outer proxy diagnostic results — 2026-12-06

Exact diagnostic input: the real 1,310-node / 2,916-edge graph, 2,404 cross-subsystem edges, and 4,808 allocated source/target endpoints. The smoke completed in approximately 3.3 seconds.

| Metric | Result |
|---|---:|
| Subsystem-container overlap pairs | 0 |
| Minimum container-to-container clearance | 4 |
| Outer proxies / unique endpoint identities | 4,808 / 4,808 |
| Outer proxy rectangles overlapping foreign containers | 152 |
| Raw outer-proxy / outer-proxy overlaps | 0 |
| Buffer-envelope conflicts between outer proxies | 583 |
| Same-subsystem buffer conflicts | 583 |
| Cross-subsystem buffer conflicts | 0 |
| Minimum raw proxy-to-proxy clearance | 2 |
| Minimum buffer-aware proxy-to-proxy clearance | 0 |
| Minimum raw cross-subsystem proxy clearance | 65.9 |
| Minimum buffer-aware cross-subsystem proxy clearance | 63.9 |

All 152 foreign-container collisions are isolated to the `bootstrap <-> experiments` pair. They are `bootstrap` outer proxies on the **top** side, all serving routes whose neighbor subsystem is `member-expression`. The `experiments` container is a third-party obstacle in that outbound direction. The containers themselves do not overlap; their minimum separation is 4 units, which is insufficient for the current 7.05-unit outer-proxy reach.

The 583 buffer-envelope conflicts are all between proxies belonging to the same subsystem; none are between different subsystems. With 4-unit proxy rectangles and a 1-unit buffer on each compared shape, the effective buffered width is 6 units. The measured minimum center spacing is also 6, so the envelopes touch and have zero residual clearance even though the raw proxy rectangles do not overlap.

**Decision:** do not increase global meta-layout spacing yet. The evidence points to two local constraints:
1. the `bootstrap` top-side exit corridor is blocked by the unrelated `experiments` container;
2. same-subsystem proxy packing needs either a smaller proxy footprint or additional local separation.

Candidate comparison is now measured: 3.5-unit proxies eliminate all 583 same-subsystem buffer-envelope conflicts and leave 0.5 units of minimum buffer-aware proxy clearance, while the 152 `bootstrap` → `member-expression` collisions with `experiments` remain unchanged. The compact candidate's minimum cross-subsystem buffer-aware proxy clearance is 64.824. Next, evaluate alternate wall-side assignments for the 152 `bootstrap` → `member-expression` endpoints. A diagnostic now re-slots those endpoints together with any existing ports on each candidate side and re-runs the full outer-proxy/container collision analysis; full-graph measurements are pending. Measure canvas-footprint impact before changing global ELK spacing. These diagnostics are placement-only and do not establish that global routes are valid.


### Compact outer-proxy candidate comparison — 2026-12-06

The full-graph smoke now evaluates both 4-unit and 3.5-unit outer-proxy rectangles against the same 4,808 real allocated endpoints.

| Metric | 4-unit proxy | 3.5-unit candidate |
|---|---:|---:|
| Foreign-container overlaps | 152 | 152 |
| Same-subsystem buffer conflicts | 583 | 0 |
| Cross-subsystem buffer conflicts | 0 | 0 |
| Minimum raw proxy clearance | 2 | 2.5 |
| Minimum buffer-aware proxy clearance | 0 | 0.5 |
| Minimum buffer-aware cross-subsystem proxy clearance | 63.9 | 64.824 |

The 3.5-unit candidate resolves the local proxy-packing problem without changing port allocation or subsystem placement. It does **not** solve the `bootstrap` top-side collision with `experiments`; all 152 foreign-container intersections remain. Therefore, 3.5 is the better geometric candidate for subsequent attachment experiments, but it is not an accepted proxy shape yet.

The next blocker is now narrowly scoped: determine whether the 152 bootstrap endpoints can use a clear alternate portal side or whether the `experiments` container must be locally displaced / a dedicated exit corridor reserved. Do not apply a global spacing increase until the resulting footprint and all affected subsystem pairs have been measured.


### Alternate bootstrap exit-side experiment — 2026-12-06

Added `evaluateAlternateSideAssignments` to `tools/two-level-outer-proxy-corridors.cjs`. It selects the affected `bootstrap` → `member-expression` endpoints currently assigned to the top wall and compares left, right, and bottom exits.

For each candidate side, the diagnostic:
- moves only the selected endpoints;
- re-slots them together with existing ports already assigned to that side;
- reports available side length, resulting spacing, and congestion;
- rebuilds all hypothetical outer proxies and rechecks them against every foreign subsystem container and every other outer proxy;
- reports candidate endpoint collisions and the full-graph collision inventory.

This is a placement diagnostic, not a port-allocation change. Original allocation remains untouched. The comparison uses the 3.5-unit compact proxy candidate and is intended to identify whether any alternate side clears the `experiments` obstruction without introducing a different container collision or side congestion. No production layout or router settings are changed.



### Full-graph alternate bootstrap exit-side results — 2026-12-06

Exact-head evidence: branch HEAD `aff792c860db523ee2fa3d6b0789b4da301c1cea`; interactive graph workflow [47623003879](https://github.com/brusvv/vt_sheets_filters/actions/runs/47623003879) and Node workflow [47623003920](https://github.com/brusvv/vt_sheets_filters/actions/runs/47623003920) both completed successfully. The interactive run includes the full-graph alternate-side experiment and browser interaction tests; the Node run includes unit tests, Mermaid validation, regression baseline, and committed-tree verification.

The experiment selected all 152 affected `bootstrap` → `member-expression` endpoints currently assigned to the top side and evaluated left, right, and bottom assignments with 3.5-unit outer proxies. Each candidate re-slotted the selected endpoints with the existing ports on that side and re-ran the complete 4,808-proxy analysis.

| Candidate side | Moved endpoints | Resulting side ports | Available side length | Port spacing | Foreign-container overlaps | Buffered foreign-container conflicts | Minimum foreign-container clearance | Minimum buffered foreign-container clearance | Proxy buffer conflicts |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Left | 152 | 152 | 918 | 6.0 | 0 | 0 | 20.25 | 18.25 | 0 |
| Right | 152 | 152 | 918 | 6.0 | 0 | 0 | 20.478 | 18.280 | 0 |
| Bottom | 152 | 152 | 1,178 | 7.699 | 0 | 0 | 42.037 | 39.236 | 0 |

All three alternatives remove the 152 `bootstrap` / `experiments` collisions without creating foreign-container buffer conflicts, raw proxy overlaps, or proxy buffer-envelope conflicts. None is congested at the 6-unit minimum spacing threshold. The bottom side is the strongest geometric candidate: it provides the largest spacing (7.699) and the largest minimum buffered clearance from any foreign container (39.236), while retaining zero collision counts. Left and bottom also retain a minimum buffered cross-subsystem proxy clearance of approximately 64.824; right's corresponding minimum is approximately 44.900.

**Decision:** carry the bottom-side assignment forward as the leading diagnostic candidate. Do not yet change the production boundary-port allocator or declare outer-corridor acceptance. This experiment proves only hypothetical proxy placement feasibility. The next gate is to materialize the candidate assignment in a separate experimental allocation/fixture and validate actual outer-proxy attachment plus global route segments through the inter-subsystem corridor, including third-party containers. Also measure canvas footprint before considering any subsystem movement or global spacing change.

The full-graph smoke completed in approximately 4.9 seconds. The original top-side allocation and all production code remain unchanged.



## Bottom-side outer-proxy corridor routing smoke — 2026-12-06

A separate experimental smoke now materializes the bottom-side candidate allocation without changing `allocateBoundaryPorts` or any production code. It selects the 152 `bootstrap` → `member-expression` source endpoints, re-slots them on the bottom wall, keeps all other allocated ports unchanged, and creates the compact 3.5-unit outer proxies.

The Libavoid graph contains:
- all 4,808 outer-proxy rectangles as shapes, so unrelated endpoints remain obstacles;
- all subsystem containers as obstacle shapes, including the two endpoint containers;
- 152 original-edge-preserving connections from each selected source proxy to its corresponding target proxy.

The post-route validator checks route inventory, finite points, orthogonal segments, exact source/target proxy-boundary attachments, and segment intersections against every buffer-expanded subsystem container and every non-endpoint proxy. It also fails on any raw/buffered proxy-placement conflict. The smoke is wired into the interactive graph workflow after the full-graph placement diagnostic.

This is the first actual Libavoid routing attempt in the global outer-proxy corridor. It covers only the 152-edge bootstrap candidate group; it does not yet validate the remaining 2,252 external edges, local node-card stubs, source/target wall connectors, or complete original-edge path assembly. Stage A remains open and Stage B remains blocked until exact-head CI evidence is green and the broader corridor matrix is validated.



### Outer-corridor routing execution strategy

The initial 152-edge single-batch Libavoid invocation remained active unusually long in CI and was superseded before producing a completed route result. To bound per-call route complexity, the smoke now routes the same selected inventory in sequential batches of 16 edges. Every batch still includes the complete set of 4,808 outer proxies and all subsystem containers as obstacles; the batch outputs are merged and checked against the exact 152-edge route inventory. This changes execution granularity only, not the candidate geometry or obstacle model. Edge-edge crossing optimization across different batches is not claimed by this smoke.



### Full-graph bottom-side corridor routing results — 2026-12-06

Exact branch revision under test: `84515b9605480e418c73ad199e4c5ba5dfdd1959`. Interactive graph workflow [47626652292](https://github.com/brusvv/vt_sheets_filters/actions/runs/47626652292) completed successfully, including the new corridor smoke, the existing portal Libavoid smoke, the 64-edge routing sample, and browser interaction tests.

The smoke materialized the 152 selected `bootstrap` → `member-expression` source endpoint moves on the bottom wall and routed all 152 original edge identities to their existing target-side outer proxies. It used 10 sequential Libavoid batches of at most 16 routes. Every batch included all 4,808 outer proxy shapes and all subsystem containers as obstacles.

| Metric | Result |
|---|---:|
| Moved bootstrap endpoints | 152 |
| Bottom-side port spacing | 7.699 |
| Outer proxy count | 4,808 |
| Selected / routed external edges | 152 / 152 |
| Routing batches / maximum batch size | 10 / 16 |
| Endpoint attachment failures | 0 |
| Non-finite routes | 0 |
| Non-orthogonal segments | 0 |
| Buffer-expanded subsystem-container obstruction pairs | 0 |
| Unrelated outer-proxy obstruction pairs | 0 |
| Raw foreign-container overlaps | 0 |
| Buffered foreign-container conflicts | 0 |
| Outer-proxy buffer conflicts | 0 |
| Minimum buffered foreign-container clearance | 39.236 |
| Minimum buffered proxy-to-proxy clearance | 0.5 |
| Total route length | 628,369.66 |
| Average route length | 4,134.01 |
| Average bends per route | 2 |
| Smoke elapsed time | 50.115 s |

**Interpretation:** the bottom-side candidate is now proven feasible for this 152-edge subset at the outer-proxy corridor level: all selected routes attach to their intended proxy boundaries, remain orthogonal, and avoid all checked buffered subsystem containers and unrelated proxies. This is stronger evidence than the previous placement-only diagnostic.

**Still not proven:** routes were computed in separate batches, so global edge-edge crossing minimization across all 152 routes is not claimed. The smoke does not validate the remaining 2,252 cross-subsystem edges, local node-card-to-inner-proxy stubs, inner portal connectors as part of the same assembled path, or complete original-edge path continuity. The route-length average is recorded as a baseline, not an acceptance threshold. Stage A remains open; Stage B remains blocked.


### Representative inter-subsystem corridor matrix — directional ports and nudging experiment — 2026-12-06

Exact tested revision: `59d342ca7c4c5ffadc90d211a3ad9cfe53f79189`. The Node Push workflow [47629855267](https://github.com/brusvv/vt_sheets_filters/actions/runs/47629855267) completed successfully, including unit tests, AST inventory, deterministic graph generation, Mermaid validation, regression baseline, and committed-artifact verification. The Interactive graph Push [47629855186](https://github.com/brusvv/vt_sheets_filters/actions/runs/47629855186) and PR [47629858550](https://github.com/brusvv/vt_sheets_filters/actions/runs/47629858550) both completed with failure at the new representative corridor matrix; their JSON artifacts were retained for diagnosis. PR #21 remains Draft.

The matrix routes one representative from each of the 40 edge-type bundles, covering all 35 directed subsystem pairs. It retains all 4,808 outer-proxy rectangles and all subsystem containers as obstacles, uses directional pins only on the 80 selected route endpoints, and routes all 40 edges in one Libavoid transaction.

The tested Libavoid parameters were:
- `crossingPenalty: 1000`;
- `idealNudgingDistance: 6`;
- `nudgeOrthogonalSegmentsConnectedToShapes: true`;
- `nudgeOrthogonalTouchingColinearSegments: true`;
- `performUnifyingNudgingPreprocessingStep: true`;
- `nudgeSharedPathsWithCommonEndPoint: true`;
- port-direction penalty left at the library default.

| Metric | One-batch baseline (`3636cfb`) | Nudging experiment (`59d342c`) |
|---|---:|---:|
| Selected routes / covered bundles | 40 / 40 | 40 / 40 |
| Directed subsystem pairs covered | 35 | 35 |
| Routing batches | 1 | 1 |
| Boundary attachment failures | 0 | 0 |
| Outward-face attachment failures | 0 | 0 |
| Non-finite / non-orthogonal routes | 0 / 0 | 0 / 0 |
| Container / unrelated-proxy obstruction pairs | 0 / 0 | 0 / 0 |
| Route crossing pairs | 73 | 28 |
| Route overlap pairs | 15 | 13 |
| Route touching pairs | not retained in baseline artifact | 0 |
| Average route length | not retained in baseline artifact | 5,499.22 |
| Average bends | not retained in baseline artifact | 3.8 |
| Matrix elapsed time | about 9 s | 210.123 s |

The nudging/penalty combination reduced measured crossing pairs by 45 (about 61.6%) and overlap pairs by 2 (about 13.3%), but increased elapsed time to about 23 times the baseline. It did not pass acceptance: the artifact reports `validation.passed=false` with `overlapping route pairs: 13`. The exact JSON is retained as workflow artifact [15978939267](https://github.com/brusvv/vt_sheets_filters/actions/runs/47629855186/artifacts/15978939267).

A segment-level inspection of the 13 overlapping route pairs found that most overlap occurs on a small number of long horizontal lanes, notably around y=5392.8 and y=5899.6; additional clusters occur around y=5392.35, y=5393.4, and y=3670.2. These are actual collinear segment overlaps between different original routes, not merely route bounding-box collisions. Several involve routes to/from the shared `config` or `spreadsheet` subsystems. This points to shared corridor/lane assignment as the next diagnostic target; it does not yet prove that a particular subsystem container is misplaced.

**Decision:** keep the bottom-side bootstrap assignment as the leading placement candidate; its 152-edge smoke remains valid for attachment and obstacle clearance only. Keep the nudging configuration experimental and do not promote it to production. The one-batch requirement is useful for detecting inter-route conflicts, but the current parameter combination is too slow and still leaves 13 overlaps.

**Next work:**
1. Extend the route-pair diagnostic artifact to emit exact conflicting original-edge pairs, segment indices, overlap coordinates/lengths, and corridor/bundle identities, so future runs do not require manual reconstruction from route points.
2. Run a controlled parameter matrix that changes one factor at a time: (a) crossing penalty only, (b) each nudging option independently or in small justified combinations, and (c) a moderate ideal nudging distance. Record runtime and crossing/overlap counts for every candidate.
3. Use the overlap clusters to test local lane separation / bundle ordering around the `config` and `spreadsheet` corridors. Do not increase global ELK spacing unless a measured local experiment demonstrates that container displacement is necessary and reports canvas-footprint impact.
4. Only after a representative matrix has zero overlap pairs at acceptable runtime, expand sample density per bundle and then validate the complete external-edge inventory and assembled original-edge paths.

Stage A remains open. Stage B remains blocked. No production renderer, production allocator, or Apps Script runtime changes are accepted by this experiment.


### Route-overlap diagnostics and isolated penalty experiment — implementation queued in CI — 2026-12-06

Following the `59d342c` result, the independent route validator now exposes `measureRoutePairDetails`. The matrix artifact includes `routePairDiagnostics.overlapPairs[]`, with both original edge identities, subsystem direction, edge type, bundle identity, segment indices, overlap endpoints, and overlap length. This preserves actionable evidence in CI artifacts rather than only aggregate counters.

A focused unit test verifies that the diagnostic identifies the exact pair of original routes and the shared segment coordinates/length.

The matrix CLI now accepts `--nudging=on|off`. Interactive CI runs an additional controlled candidate after the default combined-parameter experiment:
- `crossingPenalty=1000`;
- `idealNudgingDistance=2`;
- all four nudging options disabled.

This isolates the effect of crossing penalty from the expensive nudging preprocessing. Its JSON is uploaded separately as `two-level-outer-proxy-corridor-matrix-penalty-only`, even when the main diagnostic fails. The default combined-parameter result remains separately retained. Compare both against the earlier baseline; do not infer the result before the exact-head CI artifact is available.

The next decision will use the exact conflict-pair inventory to determine whether remaining overlaps are concentrated in shared subsystem corridors and whether a local lane-ordering strategy is more appropriate than further global penalty increases.


### Exact conflict-pair evidence and route-order experiment — 2026-12-06

Exact tested revision for the two parameter comparisons: `5e732dbd7b92a381c4c0548eb70538eba82376b8`. The Node push and PR workflows completed successfully. The Interactive PR workflow [47630662452](https://github.com/brusvv/vt_sheets_filters/actions/runs/47630662452) failed at the representative corridor matrix and the isolated penalty-only matrix, while both JSON artifacts were uploaded successfully.

The diagnostic artifacts are:
- Combined nudging configuration: [artifact 15979564457](https://github.com/brusvv/vt_sheets_filters/actions/runs/47630662452/artifacts/15979564457).
- Crossing-penalty-only configuration: [artifact 15980096877](https://github.com/brusvv/vt_sheets_filters/actions/runs/47630662452/artifacts/15980096877).

| Metric | Combined nudging | Penalty only |
|---|---:|---:|
| Routes / bundles / directed pairs | 40 / 40 / 35 | 40 / 40 / 35 |
| Routing batches | 1 | 1 |
| Crossing pairs | 28 | 25 |
| Overlap pairs | 13 | 14 |
| Touching pairs | 0 | 0 |
| Boundary / outward-face attachment failures | 0 / 0 | 0 / 0 |
| Non-finite / non-orthogonal routes | 0 / 0 | 0 / 0 |
| Container / unrelated-proxy obstruction pairs | 0 / 0 | 0 / 0 |
| Average route length | 5,499.22 | 5,497.84 |
| Average bends | 3.8 | 3.8 |
| Elapsed | 242.201 s | 235.549 s |
| Geometry validation | rejected: 13 overlaps | rejected: 14 overlaps |

The penalty-only run used `crossingPenalty=1000`, `idealNudgingDistance=2`, and all four nudging switches disabled. The combined run used `crossingPenalty=1000`, `idealNudgingDistance=6`, and all four nudging switches enabled. Thus the current combined setup is marginally better on overlap count but worse on crossing count and is not acceptable. Both settings are slow relative to the roughly 9-second baseline.

The exact overlap inventory is now retained in each artifact under `routePairDiagnostics.overlapPairs[]`. The 13 combined-setting overlaps cluster primarily around horizontal lanes y≈5392.8 (4 pairs) and y≈5899.6 (6 pairs), with isolated overlaps around y≈5392.35, y≈5393.4, and y≈3670.2. The 14 penalty-only overlaps show the same concentration. The involved routes repeatedly connect through the `config`, `spreadsheet`, `sorting`, and `filtering` regions. This is evidence of route-lane contention, not evidence that proxy placement or subsystem walls are invalid.

**Decision:** do not accept either parameter set. Do not raise global ELK spacing based on these results. The next controlled experiment changes only edge insertion order: route the longest Manhattan source-to-target proxy corridors first, while keeping the same 40-route inventory, obstacle inventory, one-batch transaction, and combined routing parameters. The new `--route-order=longest-first` mode is deterministic and has a unit test. CI publishes a separate artifact `two-level-outer-proxy-corridor-matrix-longest-first` for direct comparison against the original-order combined run.

Latest experiment code and CI changes are on branch HEAD `38c85119ec8ff1030da0017f9824b713b09ae003`; exact-head CI is pending at the time of this documentation update. Keep Stage A open and Stage B blocked.


### Route-order result and next isolated spacing test — 2026-12-06

Exact revision: `b9c1c9600c839e852e495d649e6937adcc6281cb`. Node CI passed. Interactive graph CI failed only at the corridor-matrix geometry acceptance checks; artifacts were uploaded:
- [Original-order combined matrix](https://github.com/brusvv/vt_sheets_filters/actions/runs/47631781446/artifacts/15980946293)
- [Longest-first matrix](https://github.com/brusvv/vt_sheets_filters/actions/runs/47631781446/artifacts/15980428982)
- [Penalty-only matrix](https://github.com/brusvv/vt_sheets_filters/actions/runs/47631781446/artifacts/15980771905)

The longest-first and original-order runs both preserve all 40 routes, 40 bundles, and 35 directed subsystem pairs. Comparing the artifacts by `edgeRef`, all 40 route point arrays are byte-for-byte identical. The metrics are also identical: 28 crossing pairs, 13 overlap pairs, zero touching pairs, average route length 5,499.22, and average bends 3.8. Runtime was 230.437 s versus 240.726 s; this difference does not indicate a geometry improvement. Conclusion: Libavoid's output for this graph is insensitive to the tested edge insertion order. Do not retain route-order tuning as a proposed solution.

Next, isolate the geometric separation parameter. A separate CI job now runs the same original-order, one-batch 40-route matrix with all nudging options enabled and `idealNudgingDistance=12` (baseline 6), leaving crossing penalty, route inventory, proxy placement, and obstacle inventory unchanged. It publishes `two-level-outer-proxy-corridor-matrix-nudging-12`. This is a diagnostic experiment only. Compare crossings, overlaps, total route length, and runtime; do not infer acceptance from crossing reduction alone. Stage A remains open and Stage B blocked.


### Wider nudging-distance result and local-lane diagnosis — 2026-12-06

Exact revision: 18645c071dbfcdbb4dc24fb530764a0a841009c1. The Node workflow passed. The isolated idealNudgingDistance=12 job completed its route calculation and uploaded the artifact, but failed the geometry acceptance check. The same result was reproduced by both push and PR workflow events.

The 40-route / 40-bundle / 35-directed-pair matrix retained all endpoint and obstacle invariants: zero boundary/outward-face attachment failures, zero non-finite or non-orthogonal routes, zero subsystem-container obstruction pairs, and zero unrelated-proxy obstruction pairs. Geometry acceptance failed only because of 16 overlapping route pairs.

| Metric | Nudging 6 (original order) | Nudging 12 |
|---|---:|---:|
| Crossing pairs | 28 | 31 |
| Overlap pairs | 13 | 16 |
| Touching pairs | 0 | 0 |
| Average route length | 5,499.22 | 5,501.32 |
| Average bends | 3.8 | 3.8 |
| Elapsed | 240.726 s | 216.838 s |

The 12-unit run is strictly worse on the two geometry-conflict counters and does not materially change route length or bends. Its lower elapsed time is not a quality improvement. Do not increase the global nudging distance to 12.

The 16 overlap diagnostics remain concentrated in the same corridors: six pairs at y≈5899.604, four at y≈5392.8, and smaller horizontal/vertical clusters around y≈5392.35, y≈5393.4, y≈3670.2, x≈9052.344, x≈9532.75, and x≈4737.275. The conflicts include shared config, spreadsheet, filtering, and sorting lanes. Proxy placement, wall/container clearance, and endpoint attachments remain clean. This further supports local lane contention rather than a global proxy-placement or wall-geometry defect.

Decision: reject idealNudgingDistance=12. Keep the 6-unit combined configuration as the best current diagnostic candidate, not an accepted configuration. The next isolated bracket test uses idealNudgingDistance=3 with all other inputs fixed (crossing penalty 1000, nudging enabled, original route order, same one-batch route inventory and obstacle set). If the 3-unit result also fails, stop global-distance tuning and move to an explicit local lane-separation experiment based on the overlap-pair inventory. Stage A remains open; Stage B remains blocked.

Artifacts: [push run](https://github.com/brusvv/vt_sheets_filters/actions/runs/47638706457/artifacts/15982359405) · [PR run](https://github.com/brusvv/vt_sheets_filters/actions/runs/47638711586/artifacts/15983595997).


### Nudging-distance bracket result — 2026-12-06

Exact revision: 08d624748e937615ba9f358385409d27aa9ad798. Node unit/graph validation workflows succeeded. The isolated distance-3 and distance-12 matrix jobs completed and uploaded artifacts; both correctly failed the strict geometry gate because overlapping route pairs remain. The main interactive validation also reached the representative matrix acceptance gate and failed there; its earlier placement, proxy, and portal checks completed successfully.

The distance-3 artifact reports 40 routes, 40 bundles, all 35 directed subsystem pairs, and one routing batch. It records 27 crossing pairs, 12 overlap pairs, zero touching pairs, average route length 5,498.18, average bends 3.8, and elapsed time 225.955 seconds. Boundary and outward-face attachment failures, non-finite/non-orthogonal/zero-length segments, subsystem-container obstructions, unrelated-proxy obstructions, and proxy placement conflicts are all zero. Geometry acceptance remains false solely because of the 12 overlapping route pairs.

| Metric | Distance 3 | Distance 6 | Distance 12 |
|---|---:|---:|---:|
| Crossing pairs | 27 | 28 | 31 |
| Overlap pairs | 12 | 13 | 16 |
| Touching pairs | 0 | 0 | 0 |
| Average route length | 5,498.18 | 5,499.22 | 5,501.32 |
| Average bends | 3.8 | 3.8 | 3.8 |
| Elapsed | 225.955 s | 240.726 s | 216.838 s |

Distance 3 is the best of these three diagnostic settings, but it does not satisfy the zero-overlap acceptance criterion. Its overlap inventory still includes the dominant shared lanes near y≈5392.8 and y≈5899.604, including long same-lane segments in the `core → config` / `sorting → spreadsheet` and `performance/rankscroller/scenarios → config` corridors. The clean attachment and obstacle counters indicate that these are route-to-route lane conflicts rather than invalid proxy placement or wall/container collisions.

**Decision:** keep distance 3 as the current best measured candidate, but do not accept it or promote it to production. Run one final bracket point at `idealNudgingDistance=1.5`, holding all other inputs fixed. If it does not eliminate the overlaps, stop global nudging-distance tuning and implement a targeted corridor lane-separation experiment using the exact conflicting edge pairs and lane coordinates. Stage A remains open; Stage B remains blocked.

Artifacts: [distance 3 push run](https://github.com/brusvv/vt_sheets_filters/actions/runs/47644248182/artifacts/15985940440) · [distance 3 PR run](https://github.com/brusvv/vt_sheets_filters/actions/runs/47644241904/artifacts/15985392888).

### Targeted endpoint lane-separation experiment — 2026-12-06

Exact experiment revision: `88c2cfe322d4efa16113581d6325703ab029e6c3`. The diagnostic moves only the target endpoint for original edge index 683 (`core → config`, `CONFIG`) from its allocated left side to one candidate side, then re-slots it with the destination side's existing ports. The route matrix retains the same 40 representative edges, 40 bundles, 35 directed subsystem pairs, one routing batch, obstacle inventory, crossing penalty 1000, and nudging distance 1.5.

The exact-head push artifacts currently available show:

| Candidate | Resulting side ports | Port spacing | Crossing pairs | Overlap pairs | Touching pairs | Average route length | Average bends | Elapsed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Left → top | 1 | 468.8 | 13 | **0** | 0 | 5,533.57 | 3.83 | 169.468 s |
| Left → right | 8 | 140.667 | 13 | **0** | 0 | 5,540.77 | 4.00 | 286.221 s |
| Left → bottom | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |

Both completed candidates preserve 40 selected routes, all 40 bundles, and all 35 directed subsystem pairs. For both, boundary and outward-face attachment failures, non-finite routes, non-orthogonal and zero-length segments, subsystem-container obstructions, and unrelated-proxy obstructions are zero. The independent route validation reports no issues. The artifact's `geometryAccepted=false` flag is not a full-graph acceptance result: this matrix is explicitly diagnostic-only and routes 40 representative edges, not all 2,916 original edges.

The top-side candidate is currently preferred over right: both have 13 crossing pairs and zero overlaps, but top has shorter average routes, fewer bends, fewer re-slotted side ports, and lower observed elapsed time. Do not treat runtime from a single CI run as a stable performance estimate. Await the bottom-side artifact before selecting the diagnostic candidate.

Exact-head CI:
- Node push [47652938157](https://github.com/brusvv/vt_sheets_filters/actions/runs/47652938157) — success.
- Node PR [47652943286](https://github.com/brusvv/vt_sheets_filters/actions/runs/47652943286) — success.
- Interactive graph push [47652938221](https://github.com/brusvv/vt_sheets_filters/actions/runs/47652938221) — still running at documentation time; targeted top and right jobs succeeded, bottom and main validation were still running.
- Interactive graph PR [47652943332](https://github.com/brusvv/vt_sheets_filters/actions/runs/47652943332) — still running at documentation time.

**Decision:** the isolated endpoint move proves that a single local lane reassignment can remove the 12 observed overlaps in this 40-route matrix without introducing attachment or obstacle failures. It does not eliminate all route crossings (13 remain), establish a general allocation rule, or validate complete original-edge paths. Keep the experiment diagnostic-only; Stage A remains open and Stage B remains blocked.

### Three-side comparison and next crossing target — 2026-12-06

The exact-head PR workflow for revision `193ae130858d85a2227deca7561ab4862010bf6b` completed all three endpoint-683 side experiments and uploaded the bottom-side artifact [15989448131](https://github.com/brusvv/vt_sheets_filters/actions/runs/47653770837/artifacts/15989448131). The bottom result is:

- 40 routes, 40 bundles, all 35 directed subsystem pairs, one batch;
- 16 crossing pairs, zero overlap pairs, zero touching pairs;
- average route length 5,484.29; average bends 4.03; elapsed 460.590 s;
- endpoint attachments, finite/orthogonal/zero-length checks, subsystem-container obstructions, and unrelated-proxy obstructions all zero;
- the moved endpoint is re-slotted with 29 existing destination-side ports (30 total), leaving 30.245 units of center spacing.

The comparable top and right artifacts from the same exact-head PR run report:
- Top: 13 crossings, zero overlaps, average route length 5,533.57, 3.83 bends, 207.975 s; one port on destination side, spacing 468.8.
- Right: 13 crossings, zero overlaps, average route length 5,540.77, 4.00 bends, 207.855 s; eight destination-side ports, spacing 140.667.

All three route-level validations passed with no issues. Top is the preferred diagnostic assignment: it ties right on crossings and overlaps, but uses substantially fewer destination-side ports, has shorter average routes and fewer bends. Bottom is rejected despite its shorter mean route length because it has three additional crossing pairs, more bends, much tighter port packing, and more than twice the measured runtime. Runtime is a single-run observation, not a stable benchmark.

The top-side matrix still contains 13 crossing pairs. Recomputing orthogonal segment intersections from the artifact's 40 route point arrays identifies these representative conflicts:
- 42 ↔ 831 (`filtering → performance` CALL / `scenarios → config` CONFIG);
- 121 ↔ 167 and 121 ↔ 292, plus 167 ↔ 292 (three routes into `performance`);
- 141 ↔ 2901 (`core → config` CALL / `sorting → spreadsheet` READS);
- 564 ↔ 1090 (`filtering → rankscroller` CALL / `core → member-expression` MEMBER_CALL);
- 717 ↔ 2907 (`filtering → config` CONFIG / `filtering → spreadsheet` WRITES; two geometric intersections);
- 831 ↔ 942 (`scenarios → config` CONFIG / `sorting → member-expression` MEMBER_CALL);
- 942 ↔ 944, 944 ↔ 1070, and 1070 ↔ 1862 (member-expression corridors);
- 1090 ↔ 2912 (`core → member-expression` / `rankscroller → spreadsheet`);
- 1235 ↔ 1862 (`scenarios → member-expression` / `experiments → member-expression`).

Next isolated test: move only the target endpoint of original edge 141 (`core → config`, CALL) from left to top, holding the selected 40-route inventory, obstacle inventory, one-batch routing, crossing penalty, and nudging distance fixed. This directly probes the remaining 141 ↔ 2901 crossing near the config/spreadsheet corridor. It remains a diagnostic experiment; do not infer that this single adjustment resolves other crossings. Stage A remains open and Stage B blocked.


## Targeted lane-separation follow-up: combined endpoint moves — 2026-12-06

Exact-head evidence: revision `5072e62cdbbec539bab8bf1f0d904ab190f27e16`, Interactive Graph PR run [47657185442](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442), Node PR run [47657185446](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185446). The Node workflow completed successfully. The two combined endpoint-move jobs completed successfully and their artifacts were independently inspected.

The comparison keeps the same 40 representative routes, 40 bundles, 35 directed subsystem pairs, one routing batch, full obstacle inventory, crossing penalty 1000, and nudging distance 1.5. Only the exact endpoint assignments differ.

| Candidate | Crossing pairs | Overlap pairs | Touching pairs | Average route length | Average bends | Elapsed | Edge 141 target side / ports / spacing |
|---|---:|---:|---:|---:|---:|---:|---|
| 683 target → top | **13** | 0 | 0 | 5,533.57 | 3.83 | 285.647 s | left / unchanged |
| 683 target → top; 141 target → top | 15 | 0 | 0 | 5,585.67 | 3.70 | 402.111 s | top / 2 / 312.533 |
| 683 target → top; 141 target → right | 16 | 0 | 0 | 5,566.83 | 3.73 | 374.561 s | right / 8 / 140.667 |

The independent route validator passed for both combined candidates with no issues. Both preserve all 40 routes, all bundles and directed subsystem pairs, and report zero boundary/outward-face attachment failures, non-finite/non-orthogonal/zero-length segments, subsystem-container obstructions, unrelated-proxy obstructions, overlaps, and touchings. These are route-level diagnostic passes only: `completeOriginalEdgeRouting=false`, and the 40-route matrix is not a full-graph geometry acceptance result.

An independent orthogonal-segment comparison of the route point arrays gives the exact pair changes relative to the 683-top baseline:

- Moving edge 141's target to **top** removes crossings (42, 831), (141, 2901), and (564, 1090), but introduces (34, 1090), (815, 831), (831, 1070), (844, 1090), and (1090, 2901). Net result: 13 → 15.
- Moving edge 141's target to **right** removes (42, 831) and (564, 1090), but introduces (34, 1090), (815, 831), (831, 1070), (844, 1090), and (1090, 2901). The original (141, 2901) crossing remains. Net result: 13 → 16.

**Decision:** reject both combined variants. The top move does remove the original 141 ↔ 2901 conflict, but the new 1090 ↔ 2901 conflict and four other new pairs outweigh the removals. The right move is worse and does not remove 141 ↔ 2901. This indicates that simply changing edge 141's config-side target is not a sufficient local policy; it redistributes the route conflict into the shared sorting/spreadsheet/member-expression corridor.

The next isolated diagnostic keeps 683 target → top and 141 target → top, and moves the **source** endpoint of edge 2901 (`sorting → spreadsheet`, READS) from its current right side to bottom. This specifically tests whether separating the sorting-side entry removes the newly introduced 1090 ↔ 2901 conflict. It is not a production allocator change.

Artifacts from run 47657185442:
- [683 top baseline](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442/artifacts/15990718038)
- [683 top + 141 top](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442/artifacts/15990664523)
- [683 top + 141 right](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442/artifacts/15990608562)

Stage A remains open; Stage B remains blocked. No production renderer, allocator, graph generator, Apps Script runtime, or production dependency was changed.


## Combined lane follow-up: source-side bottom reassignment rejected — 2026-12-06

Exact-head evidence: revision `c6e0d529d2dfe16058ae2a5ef3223bac9d5c0cfe`, Interactive Graph PR run [47658118599](https://github.com/brusvv/vt_sheets_filters/actions/runs/47658118599), artifact [15991682321](https://github.com/brusvv/vt_sheets_filters/actions/runs/47658118599/artifacts/15991682321). The isolated job `corridor-targeted-lane-separation-683-top-141-top-2901-bottom` succeeded and its JSON was inspected. The exact-head Node PR and push workflows both succeeded; the overall Interactive Graph workflows failed at the existing representative corridor matrix/validation gates (the targeted lane job itself succeeded).

The 40-route / 40-bundle / 35-directed-pair sample used the same obstacle inventory and parameters as the comparison candidates: crossing penalty 1000, nudging distance 1.5, nudging enabled, original route order. All route-level validation issues and attachment/obstacle/overlap/touching counters are zero, but the candidate still has 16 crossing pairs. `completeOriginalEdgeRouting=false` and `geometryAccepted=false` remain explicit.

| Candidate | Crossings | Overlaps | Touchings | Average route length | Average bends | Elapsed |
|---|---:|---:|---:|---:|---:|---:|
| Edge 683 target → top | 13 | 0 | 0 | 5,533.57 | 3.83 | 199.537 s |
| Edge 683 target → top; edge 141 target → top | 15 | 0 | 0 | 5,585.67 | 3.70 | 390.449 s |
| Edge 683 target → top; edge 141 target → top; edge 2901 source → bottom | 16 | 0 | 0 | 5,768.54 | 3.83 | 410.853 s |

Independent orthogonal segment inspection confirms the third candidate removes baseline pairs (42,831), (141,2901), and (564,1090), but adds (34,1090), (34,2901), (815,831), (831,1070), (844,1090), and (1090,2901). Relative to the 683+141-top candidate it adds (34,2901) and removes no crossing pair. The source-bottom move is rejected: it does not resolve 1090 ↔ 2901 and worsens the count and route length.

The next controlled diagnostic retains 683 target → top and 141 target → top, but moves edge 2901 source → top instead of bottom. This tests a different sorting-side entry corridor while holding all other inputs fixed. It is an experiment only; do not infer a production allocator policy. Stage A remains open and Stage B remains blocked.

## Isolating edge 2901 source-side moves — 2026-12-06

Exact-head evidence: revision `8ea720f8b2b91246e0fa53e097207b8273a3ddf8`, Interactive Graph push run [47666198039](https://github.com/brusvv/vt_sheets_filters/actions/runs/47666198039), artifact [15995166796](https://github.com/brusvv/vt_sheets_filters/actions/runs/47666198039/artifacts/15995166796). The candidate `683 target → top + 141 target → top + 2901 source → top` failed route-matrix geometry acceptance because it produced 13 overlap pairs and 25 crossing pairs. It still routes 40 representatives / 40 bundles / 35 directed subsystem pairs in one batch; endpoint attachments, orthogonality, zero-length checks, subsystem-container obstructions, and unrelated-proxy obstructions are all clean.

| Metric | 683 target → top | 683 top + 141 top + 2901 source → top |
|---|---:|---:|
| Crossing pairs | 13 | 25 |
| Overlap pairs | 0 | 13 |
| Touching pairs | 0 | 0 |
| Average route length | 5,533.57 | 5,688.36 |
| Average bends | 3.83 | 3.77 |

The overlap inventory includes a very long shared segment between routes 141 and 683 (6,635.992 units), plus collisions around y≈5392.8 and y≈5393.4 involving routes 71, 1090, 2899, and 2901. This is a material regression, not a viable candidate. The source endpoint of 2901 moving to top also places 19 sorting-side ports on that wall with center spacing 130.6.

To isolate the cause, two new diagnostic jobs are added with 141's target left at its baseline side: `683 target → top + 2901 source → top` and `683 target → top + 2901 source → bottom`. This separates the effect of the 141 endpoint reassignment from the 2901 source-side choice. Same 40-route matrix, obstacle inventory, one-batch routing, and routing parameters. No production code is changed.

Workflow addition: `417f6bd7ddcddc8e5b85b01bc479294194aaf194`. Exact-head CI is pending; PR remains Draft, Stage A open, Stage B blocked.

## Isolated edge 2901 source-side comparison — 2026-12-06

Exact-head evidence: revision `1a0c74be3805b7203af01ef7fb894123f01694b8`. Interactive Graph push [47667604486](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667604486) and PR [47667606939](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667606939) both completed with failure at the corridor-matrix acceptance gates. Node unit tests and generated-graph checks succeeded on both push [47667604457](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667604457) and PR [47667606951](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667606951). The Node push did not create a new branch commit; HEAD remains `1a0c74b`.

Two isolated jobs hold edge 141's target at its original left side and compare only edge 2901's source-side move. Both route the same 40 representative edges / 40 bundles / 35 directed subsystem pairs in one batch, with the same obstacle inventory, crossing penalty 1000, nudging distance 1.5, nudging enabled, and original route order.

| Candidate | Crossings | Overlaps | Touchings | Average route length | Average bends | Elapsed |
|---|---:|---:|---:|---:|---:|---:|
| 683 target → top baseline | 13 | 0 | 0 | 5,533.57 | 3.83 | 199.537 s |
| 683 target → top + 2901 source → top | 22 | 9 | 0 | 5,634.29 | 3.85 | 257.029 s |
| 683 target → top + 2901 source → bottom | 25 | 12 | 0 | 5,713.21 | 3.80 | 240.346 s |

Artifacts:
- [2901 source → top](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667604486/artifacts/15995478402)
- [2901 source → bottom](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667604486/artifacts/15995144619)

Both variants fail the independent overlap validator. The top move produces nine overlap pairs, including 71 ↔ 2899 and 71 ↔ 2901 (32.08 units), 2899 ↔ 2901 (755.835 units), and a separate congested horizontal lane shared by route 119 with 145, 167, and 674 (approximately 4,267–4,273 units). The bottom move produces 12 overlap pairs; the dominant sorting/member-expression conflict 1090 ↔ 2901 remains with a 6,591.863-unit shared segment, while 71 ↔ 1090 / 2899 / 2901 share another 562.601-unit lane. Neither side assignment is acceptable.

**Decision:** reject both isolated 2901 source-side moves. The combined 141+2901 tests and the isolated 2901 tests now consistently show that moving this endpoint merely redistributes congestion or creates substantial overlaps. Stop testing top/bottom side reassignment for edge 2901 under the current global routing setup. The next experiment should change a different control variable (for example route ordering or corridor-specific reservation/nudging) and must preserve the same route inventory and obstacle set for a controlled comparison. Do not modify the production allocator or route pipeline based on these 40-route diagnostics.

Stage A remains open; Stage B remains blocked; PR #21 remains Draft. No production renderer, allocator, graph generator, Apps Script runtime, or production route pipeline was modified.

## Next controlled routing-order test — 2026-12-06

The isolated edge 2901 source-side candidates both failed, so no further top/bottom assignment for that endpoint is planned under the current corridor strategy. The next diagnostic changes only route insertion order while retaining the best measured endpoint assignment (edge 683 target → top).

New CI job: `corridor-targeted-lane-separation-683-top-longest-first`. It holds constant the 40-route sample, 40 bundles, 35 directed subsystem pairs, obstacle inventory, one routing batch, crossing penalty 1000, nudging distance 1.5, nudging enabled, and edge 683 target → top. The sole changed routing variable is `route-order=longest-first`, which orders selected routes by descending Manhattan distance between their outer proxy centers, with deterministic tie-breaks. The comparison baseline is the existing 683-top / original-order candidate (13 crossings, zero overlaps, zero touchings).

This test is diagnostic only. It does not change the production allocator, layout, or route pipeline. If longest-first does not preserve zero overlaps and improve the crossing count, do not adopt it; move to an explicit corridor reservation / lane separation model rather than continuing to permute endpoint sides.

## Longest-first route-order experiment — 2026-12-06

Exact-head evidence: revision `e1474c84e3dd72adf85c2d4babc9cc81dfd51e6b`, Interactive Graph PR run [47669567291](https://github.com/brusvv/vt_sheets_filters/actions/runs/47669567291), job `corridor-targeted-lane-separation-683-top-longest-first`, artifact [15996152362](https://github.com/brusvv/vt_sheets_filters/actions/runs/47669567291/artifacts/15996152362). The job completed successfully and its artifact passed route-level geometry validation with no issues.

The baseline artifact from the same exact-head PR run is [15996865804](https://github.com/brusvv/vt_sheets_filters/actions/runs/47669567291/artifacts/15996865804). Both artifacts were compared programmatically by edge reference and route payload: all 40 route records are byte-for-byte-equivalent JSON objects (same edge references and identical route point arrays). The metrics are also identical:

| Metric | Original order | Longest-first |
|---|---:|---:|
| Crossing pairs | 13 | 13 |
| Overlap pairs | 0 | 0 |
| Touching pairs | 0 | 0 |
| Average route length | 5,533.57 | 5,533.57 |
| Average bends | 3.83 | 3.83 |
| Route validation | Pass | Pass |
| Elapsed | 199.537 s | 285.136 s |

Both route the same 40 selected representatives / 40 bundles / 35 directed subsystem pairs in one batch, with identical obstacle inventory and routing parameters. The only configured difference is the selected route insertion order. Because every route object is identical, longest-first does not alter the routing geometry in this fixture; its higher measured runtime is a single-run observation and not a stable benchmark.

**Decision:** do not adopt longest-first. It preserves the 683-top baseline but yields no geometric improvement. Treat route insertion order as a low-value control for this fixture and do not spend more matrix runs on permutations unless a smaller reproducible case demonstrates order sensitivity. The next useful work is to inspect the 13 remaining crossings as corridor-level conflicts and design a targeted lane reservation/nudging experiment, rather than changing endpoint sides or route order again.

Stage A remains open; Stage B remains blocked. The result is diagnostic-only and does not constitute complete original-edge routing.

## Geometric inventory of the 13 baseline crossings — 2026-12-06

The 683-top baseline artifact [15996865804](https://github.com/brusvv/vt_sheets_filters/actions/runs/47669567291/artifacts/15996865804) was independently reprocessed from its orthogonal route point arrays. The 13 crossing pairs and representative intersection coordinates (graph coordinates) are:

| Edge pair | Subsystem routes | Crossing coordinate(s) |
|---|---|---|
| 42 ↔ 831 | filtering → performance / scenarios → config | (9496.8, 7014.3) |
| 121 ↔ 167 | rankscroller → performance / core → performance | (9514.8, 8210.0) |
| 121 ↔ 292 | rankscroller → performance / sorting → performance | (9514.8, 8575.2) |
| 141 ↔ 2901 | core → config / sorting → spreadsheet | (8691.8, 5392.3) |
| 167 ↔ 292 | core → performance / sorting → performance | (7887.3, 8210.0) |
| 564 ↔ 1090 | filtering → rankscroller / core → member-expression | (5998.3, 5427.5) |
| 717 ↔ 2907 | filtering → config / filtering → spreadsheet | (9292.5, 1750.2); (9532.8, 3081.3) |
| 831 ↔ 942 | scenarios → config / sorting → member-expression | (9496.8, 7015.3) |
| 942 ↔ 944 | sorting → member-expression / performance → member-expression | (11484.2, 8063.9); (12336.3, 9111.6) |
| 944 ↔ 1070 | performance → member-expression / rankscroller → member-expression | (12336.3, 9246.8) |
| 1070 ↔ 1862 | rankscroller → member-expression / experiments → member-expression | (12334.8, 9246.8) |
| 1090 ↔ 2912 | core → member-expression / rankscroller → spreadsheet | (9643.5, 4283.4) |
| 1235 ↔ 1862 | scenarios → member-expression / experiments → member-expression | (12334.8, 11648.5) |

This gives several spatially concentrated groups rather than 13 unrelated global problems:
- **Sorting/config corridor:** 141 ↔ 2901 at y≈5392.3; nearby independent edge-pair pressure at 564 ↔ 1090 around y≈5427.5.
- **Config/member-expression corridor:** 42 ↔ 831 and 831 ↔ 942 around x≈9497, y≈7014–7015.
- **Performance/member-expression corridor:** 121 ↔ 167, 121 ↔ 292, 167 ↔ 292, and the 942/944/1070/1862 chain around y≈8064–9247.
- **Filtering/spreadsheet corridor:** 717 ↔ 2907 has two separated intersections (y≈1750 and y≈3081).
- **Spreadsheet/member-expression corridor:** 1090 ↔ 2912 around (9643.5, 4283.4), spatially separate from the sorting/config crossing.

The coordinates are geometric observations from this specific 40-route diagnostic matrix, not a complete graph routing inventory. The next design should consider reserving independent horizontal/vertical corridor lanes for these clusters, with a local regression test for each cluster, rather than a blanket global penalty or more endpoint-side permutations.


## Exact-head corridor matrix and reservation investigation — 2026-12-06

Tested code/documentation HEAD: `075474fb8b8df8acc43dbfca9e125a89654ebda0`.

### Exact-head CI

- Node unit tests push [47670291361](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670291361): success.
- Node unit tests PR [47670299247](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670299247): success.
- Interactive graph push [47670291378](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670291378): failure.
- Interactive graph PR [47670299203](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670299203): failure.

The two interactive runs produced matching job outcomes. Syntax, interactive graph tests, two-level placement, inner portal proxies/connectors, and the bootstrap bottom-side corridor all passed. The main `validate` job then failed its default 40-route corridor matrix because it does not apply the already-tested diagnostic move `683 target → top`: the run reports 13 overlapping route pairs. Its crossing-penalty-only/no-nudging comparison reports 14 overlaps. The longest-first run with `683 target → top` passes route-level validation and reproduces the original-order geometry exactly. Later browser and 64-edge smoke steps are skipped after the validate failure.

The separate exact-head candidate job for `683 target → top` passes route-level validation with 13 crossing pairs, 0 overlaps, and 0 touchings; average route length 5,533.57 and 3.83 bends. This confirms that the red workflow is not evidence of a regression in the portal implementation: the gating default matrix is using a different endpoint assignment from the best measured candidate. The diagnostic matrix is still not full original-edge routing.

### Candidate comparison on this HEAD

| Candidate | Crossing pairs | Overlap pairs | Touching pairs | Average route length | Average bends | Result |
|---|---:|---:|---:|---:|---:|---|
| 683 target → top | 13 | 0 | 0 | 5,533.57 | 3.83 | Best measured |
| 683 target → top, longest-first | 13 | 0 | 0 | 5,533.57 | 3.83 | Identical geometry; no benefit |
| 683 target → top + 141 target → top | 15 | 0 | 0 | 5,585.67 | 3.70 | Reject |
| 683 target → top + 141 target → right | 16 | 0 | 0 | 5,566.83 | 3.73 | Reject |
| 683 target → top + 141 target → top + 2901 source → bottom | 16 | 0 | 0 | 5,768.54 | 3.83 | Reject |

The isolated `2901` source-side top/bottom variants also fail overlap validation. Do not continue endpoint-side permutations for edge 2901 under the current strategy. Keep `683 target → top` as the comparison baseline; do not adopt the 141 or 2901 moves.

Note: the matrix artifact's `geometryAccepted` field is deliberately hard-coded to `false` because this harness is diagnostic-only. Use `validation.passed` and the individual counters to describe route-level results; neither value implies complete original-edge routing.

### Local corridor reservation: code inspection and next experiment

The current diagnostic harness has three distinct mechanisms:
- `buildAlternateSideAssignment()` changes a selected endpoint's wall side and re-slots ports on that side.
- `analyzeOuterProxyCorridors()` checks proxy/container and proxy/proxy clearance.
- `runOuterProxyCorridorMatrixSmoke()` sends the 40 representative routes through one Libavoid transaction, with subsystem containers and all outer proxies as obstacles.

There is currently no route-specific corridor reservation or route-as-obstacle mechanism in these modules. Route ordering only supports `original` and `longest-first`; the latter is geometrically identical to original order on this sample.

The next useful experiment is therefore a **pair-isolated route reservation smoke**, not another global endpoint move:

1. Reproduce the accepted 683-top / original-order 40-route baseline with the same layout, proxy inventory, obstacle buffer, and routing parameters.
2. Select the crossing pair 42 ↔ 831 from the baseline. Their interior segments cross at approximately (9496.85, 7014.30): edge 42 has a horizontal segment from x≈8315.13 to x≈10432.73 at y≈7014.30; edge 831 has a vertical segment at x≈9496.85.
3. Convert one baseline route's interior orthogonal segments into thin, buffer-aware obstacle rectangles, then re-route only the other route with its original endpoint proxies and the unchanged subsystem/proxy obstacle inventory.
4. Run both reservation directions. Measure whether the selected crossing disappears, whether new overlaps/touchings or unrelated route-pair conflicts appear, and the route-length/bend penalty.
5. Keep this as a bounded diagnostic. A successful two-route result does not establish that all 40 routes, much less all 2,404 external edges, can be assembled without conflicts.

The reservation must be local and explicit: do not introduce a global crossing penalty, alter the production allocator, or change the production route pipeline. If the pair fixture is promising, extend it to one compact spatial cluster and add deterministic regression tests before attempting a larger sample.

Stage A remains open. Stage B remains blocked. PR #21 remains Draft.


### Reservation baseline correction — 2026-12-06

The first reservation smoke artifact (run 47674376986, artifact 15998701507) used `idealNudgingDistance: 6`. This did **not** match the accepted 683-top candidate matrix, which uses `idealNudgingDistance: 1.5`. Its baseline counts (24 crossing pairs / 11 overlap pairs) and the two reroute deltas must therefore not be compared to the accepted 683-top matrix (13 / 0). The first run did confirm that the target 42 ↔ 831 crossing remained in both directions, but it is not a controlled comparison.

Corrected at commit `fc48806c21d57c4f0461474ea04b6270726f6b56`:
- Match the accepted candidate's routing parameters, including `idealNudgingDistance: 1.5`.
- Fail fast unless the reproduced 40-route baseline has 13 crossing pairs, 0 overlaps, and 0 touchings.
- Include all baseline route point arrays and each rerouted route's point array in the artifact, enabling exact baseline and reroute geometry review.

Await the corrected run before drawing any conclusion about local route reservation. The earlier uncorrected reroute deltas are superseded.


### Controlled route-reservation result and next scope — 2026-12-06

Exact tested run: [Interactive graph push 47676066007](https://github.com/brusvv/vt_sheets_filters/actions/runs/47676066007), artifact [15998489022](https://github.com/brusvv/vt_sheets_filters/actions/runs/47676066007/artifacts/15998489022). The corrected reservation smoke reproduced the accepted 40-route 683-top baseline exactly: 13 crossing pairs, 0 overlaps, and 0 touchings. It then reserved only the measured crossing segment and re-routed the other route in both directions.

| Direction | Target pair still crosses? | Total crossings after | New crossings | Overlaps | Route length delta | Bend delta |
|---|---:|---:|---:|---:|---:|---:|
| Reserve edge 42, reroute 831 | Yes | 18 | +5 | 0 | -71.80 | -4 |
| Reserve edge 831, reroute 42 | Yes | 22 | +9 | 0 | 0.00 | -2 |

The reservation removes neither the route-pair conflict nor the global conflict burden. In both directions Libavoid moves the same pair's crossing to a different segment: approximately (10432.73, 8007.58) when rerouting 831, and approximately (9532.75, 8007.58) when rerouting 42. The first reroute is shorter and has fewer bends, but creates five additional route crossings; the reverse direction creates nine.

**Decision:** reject crossing-segment-only reservation. The next controlled diagnostic adds two full-interior-route reservations: reserve all interior segments of edge 42 and reroute 831, then reserve all interior segments of 831 and reroute 42. Endpoint-adjacent stubs remain unreserved to avoid blocking proxy attachment. The two existing segment-only cases remain as controls. This tests whether the conflict is merely displaced along the reserved route or whether Libavoid can find a genuinely separate corridor. No production allocator, renderer, graph generator, Apps Script runtime, or production route pipeline is changed. Stage A remains open; Stage B remains blocked; PR #21 remains Draft.


### Full-interior-route reservation result — 2026-12-06

Exact tested HEAD: `fff339ce2aa3837b1522d0601a6969f23c2caba1`. Interactive graph PR run [47679003660](https://github.com/brusvv/vt_sheets_filters/actions/runs/47679003660), reservation artifact [16000058958](https://github.com/brusvv/vt_sheets_filters/actions/runs/47679003660/artifacts/16000058958). The corrected baseline reproduced 13 crossing pairs, 0 overlaps, and 0 touchings across the 40-route diagnostic sample.

| Reservation scope | Direction | Crossings after | New crossings | Overlaps | Touchings | Route length delta | Bend delta | Target 42 ↔ 831 crossing |
|---|---|---:|---:|---:|---:|---:|---:|---|
| Crossing segment | Reserve 42, reroute 831 | 18 | +5 | 0 | 0 | -71.80 | -4 | Remains |
| Crossing segment | Reserve 831, reroute 42 | 22 | +9 | 0 | 0 | 0.00 | -2 | Remains |
| Full interior route | Reserve 42, reroute 831 | 18 | +5 | 0 | 0 | -71.80 | -4 | Remains |
| Full interior route | Reserve 831, reroute 42 | 16 | +3 | 0 | 0 | +1,508.04 | 0 | Remains |

Coordinate inspection shows that all four reroutes exploit an endpoint-adjacent segment left unreserved for proxy attachment. In the 42-reserved cases the crossing moves to edge 42's final segment at approximately (10432.73, 8007.58). In the 831-reserved/full-interior case it moves to edge 831's final segment at approximately (11185.75, 5529.22). The full-interior reservation therefore does not constitute a full route separation constraint. The best of these four still adds three crossings and a 1,508.04-unit detour.

**Decision:** reject both crossing-segment and full-interior-only reservation. The next bounded test reserves every route segment, including endpoint-adjacent segments, but trims a 10-unit escape window at each actual proxy attachment point. This tests whether the remaining endpoint corridor is the sole bypass while retaining a small attachment clearance. The smoke will continue to check exact proxy attachment, route orthogonality, container/proxy obstacles, reservation obstacles, and aggregate route-pair metrics. Diagnostic-only; no production routing changes. Stage A remains open; Stage B remains blocked; PR #21 remains Draft.


## Corridor-extended reservation barrier experiment — 2026-12-06

The six local route-reservation variants did not remove the 42 ↔ 831 crossing. Coordinate inspection of the accepted 683-top baseline identifies the exact conflict:

- Edge 42 segment 3: horizontal, from approximately (8315.13, 7014.30) to (10432.73, 7014.30).
- Edge 831 segment 4: vertical, at x≈9496.85, crossing y≈7014.30.
- The crossing lies in the interior of both segments.

The next diagnostic extends only the measured crossing segment along its own axis, creating a longer thin reservation barrier rather than reserving more of the complete route. It compares 500-unit and 1,000-unit extensions in both directions:
- reserve edge 42 segment 3 and reroute edge 831;
- reserve edge 831 segment 4 and reroute edge 42.

The 40-route 683-top baseline, routing parameters, full obstacle inventory, and exact endpoint attachments remain unchanged. The output retains the exact barrier rectangle, target-pair crossing result, aggregate crossing/overlap/touching deltas, and route length/bend deltas. The helper has unit coverage for horizontal and vertical extensions and invalid extension values.

This remains a diagnostic-only hypothesis. A longer finite barrier may still be bypassed around its ends, or may force a detour that creates other conflicts. No production allocator, renderer, graph generator, Apps Script runtime, or route pipeline is changed. The new exact-head CI result and artifact must be inspected before accepting or rejecting the barrier approach. Stage A remains open; Stage B remains blocked; PR #21 remains Draft.


### Corridor-barrier reservation results — 2026-12-06

The exact-head reservation artifact from Interactive Graph PR run [47685839728](https://github.com/brusvv/vt_sheets_filters/actions/runs/47685839728/artifacts/16002714213) reproduces the accepted 40-route 683-top baseline: 13 crossing pairs, zero overlaps, and zero touchings. The four segment-extension variants were measured against that same baseline:

| Reserved route / rerouted route | Extension | Target 42 ↔ 831 | Total crossings | Overlaps | Touchings | Route length delta | Bend delta |
|---|---:|---|---:|---:|---:|---:|---:|
| 42 / 831 | 500 | remains | 18 (+5) | 0 | 0 | −71.80 | −4 |
| 831 / 42 | 500 | remains | 22 (+9) | 0 | 0 | 0 | −2 |
| 42 / 831 | 1,000 | removed | 16 (+3) | 0 | 0 | +424.16 | −2 |
| 831 / 42 | 1,000 | remains | 22 (+9) | 0 | 0 | +234.98 | 0 |

Only the 1,000-unit horizontal barrier on edge 42 removes the target crossing. Its obstacle spans approximately x=7,315.13–11,432.73 at y=7,014.25, and the rerouted edge 831 takes a substantially longer detour. The candidate still adds three other route-pair crossings, so it is rejected as a geometry improvement. The vertical edge-831 barriers do not remove the target crossing. All four variants retain zero overlap and touching pairs.

The follow-up extends the same measured crossing segment in both directions by 1,500 and 2,000 units. This is a bounded diagnostic to determine whether a longer horizontal barrier can reduce the three residual new crossings; it is not an invitation to accept a barrier that blocks unrelated proxies, containers, or routes. Exact-head results remain pending. No production allocator, renderer, graph generator, Apps Script runtime, or production routing pipeline is changed. Stage A remains open, Stage B remains blocked, and PR #21 remains Draft.


### Reservation-obstacle side effects — additional rejection condition

Independent inspection of the 1,000-unit edge-42 barrier found that the obstacle itself intersects unrelated routes in the unchanged baseline: edge 564 (segment 2, near its endpoint) and edge 815 (segment 0). This is separate from the three new crossings in the rerouted 40-route matrix. Therefore, the candidate is invalid even before considering its aggregate crossing regression: a local reservation must not silently block other routes that were not included in the one-edge reroute transaction.

The reservation smoke now records obstacle intersections against every unaffected baseline route, buffer-expanded subsystem containers, and all outer proxies. These are explicit side-effect counters/lists in the artifact. The longer 1,500/2,000-unit tests remain diagnostic only and cannot be accepted if they obstruct any unrelated route, proxy, or container. This additional check is required for every future reservation candidate.


### Expanded corridor-barrier results and side-effect audit — 2026-12-06

Exact tested code HEAD: `327d4fbfd54e2b0ad4ae1404ac73c1b4a7c05284`. Push reservation job [146207085426](https://github.com/brusvv/vt_sheets_filters/actions/runs/47688550103) completed successfully and uploaded artifact [16004708507](https://github.com/brusvv/vt_sheets_filters/actions/runs/47688550103/artifacts/16004708507). The controlled baseline again reproduced 40 routes, 13 crossing pairs, 0 overlaps, and 0 touchings. The smoke tested 12 variants: the six existing segment/full-route/10-unit-trim controls plus 500, 1,000, 1,500, and 2,000-unit segment extensions in both directions.

| Reservation / reroute | Extension | Target crossing | Crossings after (delta) | Overlaps / touchings | Route length Δ | Bend Δ | Unrelated route conflicts |
|---|---:|---|---:|---:|---:|---:|---|
| Reserve 42 / reroute 831 | 0 (segment) | remains | 18 (+5) | 0 / 0 | −71.80 | −4 | 0 |
| Reserve 831 / reroute 42 | 0 (segment) | remains | 22 (+9) | 0 / 0 | 0 | −2 | 1: route 942 |
| Reserve 42 / reroute 831 | 0 (full interior) | remains | 18 (+5) | 0 / 0 | −71.80 | −4 | 0 |
| Reserve 831 / reroute 42 | 0 (full interior) | remains | 16 (+3) | 0 / 0 | +1,508.04 | 0 | 1: route 942 |
| Reserve 42 / reroute 831 | 0 (trim 10) | remains | 18 (+5) | 0 / 0 | −71.80 | −4 | 0 |
| Reserve 831 / reroute 42 | 0 (trim 10) | remains | 24 (+11) | 0 / 0 | +2,808.15 | 0 | 1: route 942 |
| Reserve 42 / reroute 831 | 500 | remains | 18 (+5) | 0 / 0 | −71.80 | −4 | 3: routes 564, 815 (564 twice by segment) |
| Reserve 831 / reroute 42 | 500 | remains | 22 (+9) | 0 / 0 | 0 | −2 | 3: routes 818, 942, 2912 |
| Reserve 42 / reroute 831 | 1,000 | removed | 16 (+3) | 0 / 0 | +424.16 | −2 | 3: routes 564, 815 |
| Reserve 831 / reroute 42 | 1,000 | remains | 22 (+9) | 0 / 0 | +234.98 | 0 | 3: routes 818, 942, 2912 |
| Reserve 42 / reroute 831 | 1,500 | remains | 18 (+5) | 0 / 0 | +1,424.16 | −2 | 3: routes 564, 815 |
| Reserve 831 / reroute 42 | 1,500 | remains | 23 (+10) | 0 / 0 | +1,234.98 | 0 | 6: routes 167, 292, 818, 942, 1090, 2912 |
| Reserve 42 / reroute 831 | 2,000 | removed | 23 (+10) | 0 / 0 | +4,580.59 | −2 | 3: routes 564, 815; also 1 container and 1 outer proxy |
| Reserve 831 / reroute 42 | 2,000 | remains | 24 (+11) | 0 / 0 | +2,234.98 | 0 | 9: routes 89, 141, 167, 292, 818, 844, 942, 1090, 2912 |

The side-effect scan found an additional issue not captured by the earlier barrier-only note: even the zero-extension vertical reservation of edge 831 intersects unaffected route 942. Extending that barrier to 500/1,000 units intersects routes 818, 942, and 2912; at 1,500/2,000 units the conflict inventory grows further. Horizontal edge-42 barriers intersect routes 564 and 815 at every tested extension. At 2,000 units they also hit a buffer-expanded subsystem container and an outer proxy.

**Decision:** reject the entire finite-barrier reservation approach as currently modelled. The only cases that remove the target crossing (horizontal edge-42 extensions of 1,000 and 2,000) still add 3 and 10 crossing pairs respectively, collide with unrelated routes, and at 2,000 also obstruct a container and proxy. The vertical direction never removes the target crossing and has unrelated-route collisions even without extension. No reservation candidate meets the non-interference requirement.

Exact-head CI status for `327d4fb`: Node push [47688550115](https://github.com/brusvv/vt_sheets_filters/actions/runs/47688550115) and Node PR [47688555476](https://github.com/brusvv/vt_sheets_filters/actions/runs/47688555476) succeeded. Interactive Graph push [47688550103](https://github.com/brusvv/vt_sheets_filters/actions/runs/47688550103) and PR [47688555473](https://github.com/brusvv/vt_sheets_filters/actions/runs/47688555473) completed with the main `validate` job failing the corridor-matrix acceptance gates. The push reservation job succeeded and produced the artifact above; the PR reservation job was cancelled by workflow concurrency, so the push artifact is the inspected evidence. PR #21 remains Draft; Stage A remains open; Stage B remains blocked. No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline was modified.


## Next diagnostic: Libavoid routing checkpoints — 2026-12-06

The finite reservation-barrier experiment is rejected. The next isolated hypothesis uses a native Libavoid routing checkpoint instead of adding a synthetic obstacle. The target remains the baseline crossing pair 42 ↔ 831: edge 42 has a horizontal segment at y≈7,014.30 from x≈8,315.13 to x≈10,432.73, while edge 831 crosses it near x≈9,496.85.

API inspection found an important distinction:
- The high-level `@mr_mint/elkjs-libavoid@0.5.0` API documents router penalties, nudging options, and edge filtering, but does not expose a checkpoint option in its `routeEdges` options or `RouteResult` contract.
- Its pinned transitive dependency is `libavoid-js@0.5.0-beta.5`. The low-level `ConnRef` API in that dependency exposes `setRoutingCheckpoints(checkpoints)` and `routingCheckpoints()`; checkpoint entries accept a point plus optional arrival/departure direction masks. This capability was added to libavoid-js before the beta.5 dependency used by the wrapper.
- The new smoke therefore constructs the same 40-route ELK matrix directly with the low-level `AvoidLib` API, applies a checkpoint only to original edge 831, and passes the resulting route map back through the existing independent corridor-matrix validator. It does not patch the upstream wrapper or change production dependencies.

Added diagnostic files/job:
- `tools/two-level-route-checkpoint-smoke.cjs` — first verifies a no-checkpoint direct-API baseline, then tests checkpoints at x=10,600, 10,800, and 11,000 on y=7,014.30 for edge 831; edge 683 target → top and the bootstrap bottom-side assignment remain fixed.
- `.github/workflows/interactive-graph-check.yml` — isolated `corridor-checkpoint-routing` job uploads `two-level-route-checkpoint-42-831` even when a candidate fails validation.

The first gate is that the direct-API no-checkpoint run reproduces the accepted 40-route baseline (13 crossings, 0 overlaps, 0 touchings) and endpoint attachments. If it does not, checkpoint results are not comparable and must be discarded. A checkpoint candidate is not accepted merely because 42 ↔ 831 stops crossing: it must also avoid unrelated route crossings, overlaps/touchings, subsystem containers, outer proxies, non-orthogonal segments, and invalid endpoint attachment. All results remain diagnostic-only. No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline is changed. Stage A remains open; Stage B remains blocked; PR #21 remains Draft.

Exact-head CI for the new checkpoint experiment is pending at the time of this documentation update.


### Checkpoint binding compatibility correction

The first checkpoint CI run reached the direct Libavoid router and completed the no-checkpoint control, but failed when applying a checkpoint: the transitive `libavoid-js@0.5.0-beta.5` binding rejected a plain JavaScript checkpoint array with `BindingError: Cannot pass "[object Object]" as a CheckpointVector`. A follow-up attempt to use the presumed generated bridge `ConnRef._setCheckpoints()` also failed in the hosted runner: that method was not exposed by the installed beta.5 build. Therefore the packed-vector workaround was not valid for this dependency/runtime combination and no checkpoint geometry result was produced.

Inspection of the published `libavoid-js@0.5.0` API shows that the stable release exposes the ergonomic public `ConnRef.setRoutingCheckpoints([{x, y, arrival, departure}])` adapter. The diagnostic job is being isolated from the wrapper's beta.5 transitive dependency by installing the stable package under the npm alias `libavoid-js-checkpoint`; the smoke imports that alias and uses its public API. The alias is installed only in the checkpoint CI job and does not change `package.json`, `package-lock.json`, or production dependencies.

The updated direct router uses the stable API for shapes, pins, connectors, and checkpoints. Its no-checkpoint control remains a mandatory gate: it must reproduce 40 routes / 13 crossings / 0 overlaps / 0 touchings with route validation passing before candidate results are interpreted. This is diagnostic compatibility work only.


The checkpoint CI job timeout is set to 30 minutes: its control and three independent checkpoint candidates each require a full 40-route matrix, so a 15-minute budget could truncate the comparison before all candidates finish. This changes only the diagnostic job budget.


### Checkpoint experiment results — 2026-12-07

The stable-API checkpoint smoke completed successfully at HEAD `737e0b761f7d5cc28ba5da4979ebeb3a282536c1`. Its no-checkpoint direct-API control reproduced the required baseline exactly: 40 selected routes, 13 crossing pairs, 0 overlap pairs, 0 touching pairs; validation passed with no issues. The control confirms the direct stable-API router is comparable to the prior accepted matrix.

All three checkpoint candidates passed structural validation (no boundary/outward-face attachment failures, non-finite routes, non-orthogonal segments, zero-length segments, subsystem-container obstruction, or unrelated proxy obstruction), and all three removed the target 42 ↔ 831 crossing. However, none improved the global route-pair result:

| Edge 831 checkpoint | Total crossing pairs | Overlaps | Touchings | Target 42 ↔ 831 |
|---|---:|---:|---:|---:|
| None (control) | 13 | 0 | 0 | 1 |
| (10,600; 7,014.30) | 17 | 0 | 0 | 0 |
| (10,800; 7,014.30) | 15 | 0 | 0 | 0 |
| (11,000; 7,014.30) | 15 | 0 | 0 | 0 |

New crossing pairs relative to control:
- Checkpoint x=10,600: (34,1090), (42,942), (815,831), (831,1070), (844,1090), (1090,2901). This candidate also removes the pre-existing pair (564,1090), so the net increase is four.
- Checkpoints x=10,800 and x=11,000: (42,942), (815,831), (831,1070). The net increase is two.

Decision: reject all three checkpoint placements. The checkpoint API and smoke are now technically validated, but the routing hypothesis fails the global non-interference/quality gate. Do not promote any candidate or change production routing. The artifact is `two-level-route-checkpoint-42-831` (workflow run 47754449324, artifact ID 16031977377).

The same exact-head CI run confirms Node unit tests and generated graph checks passed. The main `validate` job remains blocked: its representative inter-subsystem corridor matrix reports 28 crossing pairs and 13 overlap pairs, then exits with code 1. Several exploratory nudging and endpoint combinations also fail their strict geometry gates. PR #21 remains Draft; Stage A remains open and Stage B remains blocked.


### Exact baseline comparison and main validation distinction

A subsequent coordinate-by-coordinate comparison of all 40 routes in the direct stable-API checkpoint control against the successful wrapper-based `683-top` corridor artifact from the same HEAD found exact equality for every route: all 40 original route indices and every point coordinate match. Thus the checkpoint control is route-identical to the accepted `683-top` baseline, not merely aggregate-metric equivalent. The earlier apparent discrepancy came from comparing it with the separate default wrapper matrix, which does not apply the required endpoint-683 top-side lane move.

This establishes a valid A/B comparison for the three checkpoint candidates against the accepted `683-top` baseline. The checkpoint candidates do change geometry and remove 42 ↔ 831, but introduce the additional crossing pairs listed above; all three remain rejected by the global crossing-count/non-interference gate.

The main wrapper-based `validate` run at this HEAD independently failed its default representative corridor matrix with 28 crossing pairs and 13 overlap pairs. That default matrix omits the accepted endpoint-683 top-side lane adjustment; it is a separate unresolved integration/acceptance issue and must not be conflated with the successful `683-top` baseline or the checkpoint A/B comparison. The stable direct API proves checkpoint steering in the diagnostic engine; production integration still requires a checkpoint-capable adapter on the exact dependency/runtime path, or a separately validated wrapper/dependency upgrade.


### Follow-up checkpoint placements and acceptance-matrix correction — 2026-12-07

The next bounded checkpoint run at HEAD `a71e6bdca4d09a0bc9d4d91854fb3723d8853c0a` tested edge 831 checkpoints immediately beyond edge 42's horizontal segment endpoint, at x=10,450 and x=10,500 (y=7,014.30). The direct stable-API no-checkpoint control again reproduced the accepted 683-top baseline exactly at the metric level: 40 routes, 13 crossing pairs, 0 overlaps, 0 touchings; structural validation passed.

Both candidates removed target crossing 42 ↔ 831 and passed structural validation, but worsened the global crossing count:

| Edge 831 checkpoint | Crossing pairs | Overlaps | Touchings | Target 42 ↔ 831 |
|---|---:|---:|---:|---:|
| None (control) | 13 | 0 | 0 | 1 |
| (10,450; 7,014.30) | 16 | 0 | 0 | 0 |
| (10,500; 7,014.30) | 17 | 0 | 0 | 0 |

Both candidates also remove pre-existing pair (564,1090), but introduce new pairs. At x=10,450 the new pairs are (34,1090), (42,942), (831,1070), (844,1090), and (1090,2901), for a net increase of three. At x=10,500 the same five pairs plus (815,831) are introduced, for a net increase of four. Nine route geometries change in either candidate: 34, 564, 831, 844, 942, 1070, 1090, 2901, and 2912.

**Decision:** reject both closer checkpoint placements. They confirm that moving the crossing off the target pair simply redistributes interference to nearby routes; neither candidate satisfies global non-interference. Together with the previous three checkpoint positions, all five tested positions are rejected. No production routing changes are justified.

Artifact: `two-level-route-checkpoint-42-831`, workflow run [47772575064](https://github.com/brusvv/vt_sheets_filters/actions/runs/47772575064), artifact ID `16039861652`.

### Main validate acceptance matrix aligned to the measured baseline

The same run confirmed that the main `validate` job was not exercising the accepted baseline: it invoked the wrapper matrix with defaults, omitting the edge 683 target → top lane move and using the default nudging distance rather than 1.5. That produced 28 crossings and 13 overlaps, then prevented later smoke/browser checks from running. The isolated 683-top baseline is the only currently measured accepted 40-route matrix (13 crossings, 0 overlaps, 0 touchings).

The workflow now configures the main acceptance step with crossing penalty 1000, ideal nudging distance 1.5, nudging on, original route order, and `--lane-move=683:target:top`. The legacy crossing-penalty-only and longest-first experiments remain diagnostic and are marked `continue-on-error`, so their known negative outcomes cannot suppress the subsequent portal, 64-edge, and browser checks. The dedicated 683-top-longest-first job remains the controlled route-order comparison. This is a CI acceptance-harness correction only; no production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline was modified.

Exact-head workflow change: `dfd92055fcaac35ee5af4bcd728ce6549162e49f`. Await exact-head push and PR CI before treating the correction as verified. PR #21 remains Draft; Stage A remains open and Stage B remains blocked.


## Exact-head PR retry results — 2026-12-07

The cancelled PR validate job was rerun on code HEAD c05babcc0d8547e089ad6acaecf35227278cf266. The retry completed successfully (workflow run [47790849614](https://github.com/brusvv/vt_sheets_filters/actions/runs/47790849614), validate job attempt ID 146571637109). The separate Node unit-test PR run [47790849674](https://github.com/brusvv/vt_sheets_filters/actions/runs/47790849674) also succeeded.

The retried validate job completed every required step, including the portal routing smoke, 64-edge sample, Chromium installation, and browser suite:
- Interactive graph syntax validation and Node tests passed.
- Two-level placement and real-graph portal-proxy placement checks completed.
- Bootstrap bottom-side outer-proxy corridor and the representative 40-route inter-subsystem corridor matrix completed.
- The 40-route matrix reproduced the accepted diagnostic baseline: 13 crossing pairs, 0 overlaps, 0 touchings; structural validation passed with no issues. It remains diagnostic-only, with geometryAccepted=false and completeOriginalEdgeRouting=false.
- The independent portal Libavoid smoke passed: 1 routed connector, 0 wall obstructions, 0 proxy attachment failures; the multi-portal and eight-route side-integration fixtures used the intended openings with zero wall obstructions or portal misses. A buffer-unsafe route was rerouted into a safe opening.
- The 64-edge routing smoke passed as an execution/structural smoke: 64 external routes plus 512 internal routes in its reported inventory; 0 endpoint attachment failures, non-finite routes, non-orthogonal segments, or node-obstruction pairs. Crossing metrics were not measured, the route inventory is incomplete, and geometryAccepted=false; this is not full-graph acceptance.
- Browser tests: 21 passed, 1 skipped. The skipped case is the full port-bridged compound ELK benchmark, explicitly skipped in CI because it exceeds the CI time budget and reserved for local research runs.

The main PR workflow still reports failure because the separate experimental matrix jobs include intentionally rejected nudging and endpoint-side candidates whose strict geometry commands return non-zero (and one bottom-side experiment was cancelled). Those are exploratory comparisons, not required acceptance gates. The canonical 683-top baseline and the main validate job pass. The workflow is being adjusted so expected-negative diagnostic candidate steps do not mark the entire PR workflow red; their artifacts and logs remain uploaded for review. The gating validate job remains strict.

The 40-route acceptance matrix still covers only 40 of 2,916 original edges. Do not mark Stage A complete, do not unblock Stage B, and do not promote any reservation/checkpoint/alternate-lane candidate into production routing. PR #21 remains Draft.


### PR/push separation for diagnostic routing experiments — 2026-12-07

The corridor lane, nudging, checkpoint, and local-reservation jobs are research/diagnostic comparisons, not PR acceptance gates. They now run only for branch push events. Pull-request validation retains the gating `validate` job (including the canonical 40-route matrix, portal Libavoid smoke, 64-edge sample, and browser suite) plus the separate Node unit-test workflow. On push, exploratory candidate steps keep `continue-on-error: true` and upload their artifacts, so expected-negative geometry candidates remain inspectable without turning a successful required PR validation into a red check. This is CI scheduling/status semantics only; it does not change routing code or acceptance criteria.


### Remove duplicate route-order experiment from the PR gate — 2026-12-07

The exact-head PR run showed that the main `validate` job still executed the longest-first matrix after its required checks, even though a dedicated `corridor-targeted-lane-separation-683-top-longest-first` diagnostic job already exists. The redundant longest-first execution and its duplicate artifact upload have therefore been removed from the PR `validate` job. The dedicated push-only diagnostic job remains the source of that experiment and its artifact. The strict canonical 683-top matrix remains the acceptance baseline; the crossing-penalty-only comparison remains non-gating. This shortens PR feedback without weakening required validation or changing routing behavior.


### Exact-head PR CI completion — 2026-12-07

The exact-head PR workflows for `035c198cc76f799c79db9f7e11d29fbb8d5c90e8` completed successfully: Interactive Graph PR run [47808774331](https://github.com/brusvv/vt_sheets_filters/actions/runs/47808774331) (`validate`) and Node unit-test PR run [47808774162](https://github.com/brusvv/vt_sheets_filters/actions/runs/47808774162). All 15 `corridor-*` research jobs were skipped on the PR event as intended; those diagnostics remain push-only.

The gating `validate` job completed the canonical 40-route matrix, portal Libavoid smoke, 64-edge sample, and browser suite. The canonical matrix passed structural validation with 13 crossing pairs, 0 overlaps, and 0 touchings. Portal smoke reported zero wall obstructions and proxy attachment failures; multi-portal and eight-route side-integration fixtures used intended openings without misses. The 64-edge smoke routed 64 sampled external routes plus 512 internal routes, with zero endpoint attachment failures, non-finite routes, non-orthogonal segments, or node-obstruction pairs; it does not measure crossings and does not complete the external route inventory. Browser tests: 21 passed, 1 skipped (full port-bridged compound ELK benchmark, excluded by the CI time budget). Node checks, including Mermaid syntax, passed.

This closes the exact-head CI retry and verifies the PR/push workflow separation. It does not change the geometry acceptance boundary: the canonical matrix still covers only 40 of 2,916 original edges, with `geometryAccepted=false` and `completeOriginalEdgeRouting=false`. Stage A remains open, Stage B remains blocked, and PR #21 remains Draft until full original-edge routing and global geometry acceptance are demonstrated. No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline was modified.


## Stage F expansion: balanced corridor sample and runtime ceiling — 2026-12-07

The 40-edge one-per-bundle matrix remains the measured diagnostic baseline. Its latest artifact records 40 selected routes across all 40 directed subsystem/type bundles, 13 crossing pairs, zero overlaps/touchings, zero endpoint/orthogonality/container/proxy obstruction failures, and `elapsedMs=217298` (about 3 minutes 37 seconds). It is structurally valid but still has `geometryAccepted=false` and covers only 40 of 2,916 original edges.

The selector supports `--max-external-edges=N`: it selects original external edges in deterministic round-robin order across all directed subsystem/type bundles, retaining at least one representative per bundle before selecting second and subsequent representatives. The selector returns the exact requested sample size when enough external edges exist. Unit tests cover the 100-edge selection across 40 bundles, deterministic ordering, unique edge identities, and invalid/conflicting limits.

The first 100-edge execution used the canonical settings (bootstrap source endpoints bottom, edge 683 target → top, crossing penalty 1000, ideal nudging distance 1.5, nudging enabled, original route order), all 4,808 outer proxies and subsystem containers as obstacles, and one Libavoid transaction. GitHub Actions cancelled the routing step at its configured 45-minute timeout. The log confirms the JSON file was never written, so no 100-edge route inventory or geometry metrics exist; this is a runtime-limit result, not a geometry pass or geometry rejection. The artifact upload step ran but found no file.

The next controlled checkpoint is reduced to 64 external edges: the first pass retains all 40 bundles and the second pass adds 24 more representatives. A push-only `corridor-matrix-64-edge` job keeps the same canonical geometry controls and obstacle inventory, with a 45-minute ceiling. Inspect its actual runtime and route metrics before choosing any larger sample. Do not retry 100 or start 512 until the scaling bottleneck is understood and a practical runtime is demonstrated.

Important scope distinction: `.github/workflows/interactive-graph-full-routing.yml` is a separate manual direct node-to-node Libavoid benchmark. It does not assemble local stubs, inner portal connectors, outer proxies, and global corridor segments into complete portal-bridged original-edge paths; its `completeOriginalEdgeRouting` result must not be used as Stage G acceptance for the portal-bridge architecture.

This is diagnostic tooling and CI only. No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline is changed. Stage A remains open and Stage B remains blocked.

Important scope distinction: `.github/workflows/interactive-graph-full-routing.yml` is a separate manual direct node-to-node Libavoid benchmark. It does not assemble local stubs, inner portal connectors, outer proxies, and global corridor segments into complete portal-bridged original-edge paths; its `completeOriginalEdgeRouting` result must not be used as Stage G acceptance for the portal-bridge architecture.

This is diagnostic tooling and CI only. No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline is changed. Stage A remains open and Stage B remains blocked.


## Incremental 41-edge result and isolated series checkpoint — 2026-12-07

The 41-edge incremental artifact from push run [47842823107](https://github.com/brusvv/vt_sheets_filters/actions/runs/47842823107), artifact `two-level-outer-proxy-corridor-matrix-41-edge-incremental` (ID `16070981462`), completed and contains 41 unique external routes across all 40 bundles and 35 directed subsystem pairs. The exact selector adds original edge index 2274 (`bootstrap → member-expression`, `MEMBER_CALL`) as the second representative in its bundle.

The 41-edge result passes its structural route validation: 13 crossing pairs, zero overlaps, zero touchings, zero endpoint attachment failures, zero non-finite/non-orthogonal/zero-length route issues, and zero subsystem/proxy obstruction pairs. It remains diagnostic-only: `geometryAccepted=false`, `completeOriginalEdgeRouting=false`, and only 41 of 2,916 original edges are routed.

Comparing route points by original index against the 40-edge artifact from the same push run, 39 of the 40 baseline routes are byte-for-byte coordinate-identical. Only original edge 2273 (the adjacent `bootstrap → member-expression` `MEMBER_CALL`) moves: its shared horizontal corridor shifts by 1.5 layout units and its length increases by 3.0. The added edge 2274 is routed without adding a crossing, overlap, or touching pair. This is a useful local-reflow result: the first extra representative changes only its immediate neighboring route in the measured sample.

Recorded elapsed times were 207,489 ms for 40 routes and 309,306 ms for 41 routes. These are not a controlled performance comparison: the 41-edge job ran concurrently with the 64-edge matrix and numerous other Libavoid research jobs. Do not infer a 49% intrinsic cost increase from these wall-clock values. The 64-edge result in the same run took 605,391 ms and failed geometry validation with 71 crossing pairs and 46 overlap pairs; 35 of the 40 baseline route geometries changed relative to the 40-edge artifact.

Next experiment: run 40, 41, and 48 route matrices sequentially on one runner with identical parameters and obstacle inventory. This isolates sample-size effects from parallel CI contention and reveals whether local reflow remains bounded as the second round-robin representatives are added. The series must retain full route-pair validation and upload each JSON independently. Do not advance to 64/100/512 based on runtime alone; the 64-edge geometry failure remains a rejection.

To prevent competing exploratory jobs from contaminating the timing series, legacy push-only route experiments are now opt-in via commit message marker `[routing-research]`. The sequential 40/41/48 series runs via `[routing-series]` after the required `validate` job. This is CI scheduling only; production routing code and acceptance criteria are unchanged. Stage A remains open, Stage B remains blocked, and PR #21 remains Draft.


## Sequential 40/41/48 corridor scaling result — 2026-12-07

The isolated series completed on one runner in push run [47864709491](https://github.com/brusvv/vt_sheets_filters/actions/runs/47864709491), artifact [16083385749](https://github.com/brusvv/vt_sheets_filters/actions/runs/47864709491/artifacts/16083385749). All three samples used the same canonical routing parameters, obstacle inventory (4,808 outer proxies plus subsystem containers), original route order, and one Libavoid transaction. This is the first controlled timing comparison in this series.

| Sample | Elapsed | Crossings | Overlaps | Touchings | Route-level validation |
|---|---:|---:|---:|---:|---|
| 40 | 282,977 ms | 13 | 0 | 0 | pass |
| 41 | 301,645 ms | 13 | 0 | 0 | pass |
| 48 | 677,399 ms | 31 | 16 | 0 | fail: 16 overlapping route pairs |

The 41-edge sample adds original edge 2274 and changes only one of the 40 common routes (edge 2273); 39 baseline routes remain coordinate-identical. Runtime rises by about 6.6% versus 40. The 48-edge sample adds seven routes (original indices 142, 162, 168, 680, 684, 1091, 1118) but changes the geometry of 24 of the 41 common routes. It introduces 16 overlap pairs and raises crossings from 13 to 31. Runtime is about 2.39x the 40-edge control despite only 20% more routes. This is a material scaling and stability cliff, not a candidate for progression to 56.

The 48-edge overlap inventory is not random: it includes long shared horizontal segments in the y≈5392.8 corridor, including route pairs 141/142, 141/684, 142/684 and interactions involving 1090/1091/2899, as well as conflicts 42/259, 815/818, 818/2912, 831/942 and 844/2901. The repeated corridor coordinate and widespread reflow indicate that adding second representatives changes Libavoid's global lane solution; the 41-edge local-reflow behavior does not generalize to the next sample tier.

Decision: accept 40/41 only as structurally valid diagnostic samples; reject 48. Do not test 56/64/100/512 on this unchanged setup. Next investigate the 48-edge conflicting edge groups and corridor allocation, then design a targeted experiment that changes one factor at a time and preserves full route-pair validation. A zero-overlap 40-route matrix is still only a representative diagnostic, not Stage A exit evidence.

Stage A remains open. The remaining explicit Stage A blockers are outer-proxy placement/clearance between adjacent subsystem containers and validation of actual outer/global route segments within assigned corridors. The 48-edge rejection reinforces that the latter is not yet solved. Stage B remains blocked; PR #21 remains Draft. No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline was modified.


## 48-edge conflict isolation checkpoint — 2026-12-07

The isolated 48-edge diagnostic completed in push run [47888155481](https://github.com/brusvv/vt_sheets_filters/actions/runs/47888155481), artifact [16094115641](https://github.com/brusvv/vt_sheets_filters/actions/runs/47888155481/artifacts/16094115641). The full validate job, Node tests, and PR Interactive Graph checks passed on HEAD `ff5c885286b8589d1399607f6ba63539324aba03`.

Two 48-edge variants were compared:

| Variant | Crossings | Overlaps | Touchings | Route validation | Elapsed |
|---|---:|---:|---:|---|---:|
| Original order, baseline 48 (previous sequential series) | 31 | 16 | 0 | fail | 677,399 ms |
| Longest-first, same 48 set | 31 | 16 | 0 | fail | 478,184 ms |
| Original order + move edge 1091 target to top | 24 | 12 | 0 | fail | 334,380 ms |

Longest-first did not change the overlap inventory. Moving only edge 1091 target from the left to the top side removed the long 1090/1091 shared segment and reduced crossings by 7 and overlap pairs by 4. It did not solve the sample: 12 overlap pairs remain. The moved route length increased from 12,397 to 17,789.75 layout units, showing that the conflict was avoided by a substantial detour rather than by a free local adjustment. No endpoint attachment, orthogonality, zero-length, container obstruction, or unrelated proxy obstruction failures were reported.

The remaining overlap inventory still includes the core→config group 141/142/684 sharing a ~5,385-unit segment around y=5392.35; 1090/2899 and 1090/71 interactions around y=5392.8; 42/259 and 815/818/2912 around y=5798.96 (or 6104.16 in the unmodified baseline); 831/942 around y=8013.3; and 844/2901 around y=5393.4. This confirms several independent corridor congestion groups, not a single 1091-only defect.

A follow-up diagnostic job now tests three independent variants: move only edge 141 target to top, only edge 142 target to top, or only edge 684 target to top (each retains the baseline 683 move). No production allocator or renderer change is made. Do not advance to 56/64 until at least one 48-edge configuration is geometrically accepted and all remaining conflicts are explained. Stage A remains open; Stage B remains blocked; PR #21 remains Draft.


### CI dispatch gap for 48-edge core-config isolation — 2026-12-07

The workflow definition at this revision contains the push-only job `corridor-matrix-48-core-config-isolation`, with three independent 48-edge candidates (edge 141, 142, or 684 target → top, each retaining edge 683 target → top). However, the job has not produced an artifact and must not be treated as executed.

The only workflow run registered for the workflow-change commit `72c66ef03714968e7030b5eec9f3c53068200335` is Node unit tests run [47899891709](https://github.com/brusvv/vt_sheets_filters/actions/runs/47899891709), which ended with `startup_failure` before any job was created. No Interactive Graph push run was registered for that commit, and the current documentation HEAD `bbbf257881feb9589e4d82155dbea52c04cf85dd` has no check runs. The previous green Interactive Graph and Node PR runs tested `ff5c885286b8589d1399607f6ba63539324aba03`, not the current HEAD.

Next action: obtain a fresh push-triggered exact-head run and inspect the three candidate JSON artifacts before interpreting any geometry. Until then, the 48-edge core-config isolation result is pending. Stage A remains open, Stage B remains blocked, and PR #21 remains Draft. No production routing behavior has changed.


### Exact-head CI follow-up — 2026-12-08

For commit `dea6e873acad0c7d0c75e9ef0ded4af3d1052f60`:

- Push Node unit tests passed: [run 47917441248](https://github.com/brusvv/vt_sheets_filters/actions/runs/47917441248).
- Pull-request Interactive Graph validation passed: [run 47917449350](https://github.com/brusvv/vt_sheets_filters/actions/runs/47917449350).
- Push Interactive Graph run [47917441385](https://github.com/brusvv/vt_sheets_filters/actions/runs/47917441385) completed all graph, portal, corridor, crossing-penalty, and Libavoid smoke steps successfully, but was cancelled during Chromium installation before browser interaction tests. The dependent push-only research jobs (40/41/48 series, 48-edge isolation, and core-config isolation) were consequently skipped.
- Therefore the base graph validation has PR-level success, but no new sequential corridor matrix or 141/142/684 isolation measurements exist for this exact head.

Next action: obtain a fresh push run and verify that the research jobs complete and upload their JSON artifacts. Do not infer the geometry result from skipped jobs. Stage A remains open; Stage B remains blocked; PR #21 remains Draft. Production routing behavior remains unchanged.


### Exact-head sequential scaling and core-config isolation — 2026-12-08

The fresh push run [47924588484](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484) completed on the then-current branch HEAD `deb05d6ad71b96a656969781551b7a45c7f3441c`. The complete `validate` job passed, including Chromium installation and browser interaction tests. The 40/41/48 sequential series, 48-edge endpoint isolation, and 48-edge core-config isolation jobs all completed and uploaded artifacts. Push Node tests [47924588448](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588448), PR Interactive Graph [47924602596](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924602596), and PR Node tests [47924602610](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924602610) also passed. The PR-triggered workflow correctly skipped push-only research jobs.

Same-runner sequential series artifact [16109456882](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484/artifacts/16109456882):

| Routes | Runtime | Crossings | Overlaps | Touchings | Route validation |
|---:|---:|---:|---:|---:|---|
| 40 | 206,289 ms | 13 | 0 | 0 | pass |
| 41 | 222,721 ms | 13 | 0 | 0 | pass |
| 48 | 493,899 ms | 31 | 16 | 0 | fail |

The 48-edge sequential run retains 40 bundles and 35 directed subsystem pairs, but remains diagnostic-only, with `geometryAccepted=false` and incomplete original-edge routing. Its structural checks are all clean: boundary/outward-face attachment failures, non-finite routes, non-orthogonal segments, zero-length segments, subsystem-container obstructions, and unrelated-proxy obstructions are all zero.

The additional isolation results:

| 48-edge variant (base edge 683 target → top retained) | Crossings | Overlaps | Touchings | Runtime | Validation |
|---|---:|---:|---:|---:|---|
| Baseline / original order | 31 | 16 | 0 | 493,899 ms | fail |
| Longest-first | 31 | 16 | 0 | 526,637 ms | fail |
| Edge 1091 target → top | 24 | 12 | 0 | 369,121 ms | fail |
| Edge 141 target → top | 32 | 15 | 0 | 441,794 ms | fail |
| Edge 142 target → top | 32 | 15 | 0 | 445,424 ms | fail |
| Edge 684 target → top | 32 | 15 | 0 | 464,927 ms | fail |

Artifacts: [48-edge endpoint isolation 16109601360](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484/artifacts/16109601360), [core-config isolation 16107789926](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484/artifacts/16107789926).

Longest-first reproduces the baseline overlap inventory exactly. Moving edge 1091 to the top remains the best tested candidate: it reduces crossings by 7 and overlap pairs by 4, but still fails with 12 overlaps and increases the 1091 route detour. The three isolated core-config changes do not solve the 141/142/684 congestion: each retains 15 overlap pairs and raises crossings to 32. They merely exchange which member of the three-route conflict group overlaps the retained edge 683 route or another member:
- 141 target top: (141,683) and (142,684);
- 142 target top: (141,684) and (142,683);
- 684 target top: (683,684).

Decision: do not promote any 48-edge variant to accepted geometry and do not increase the sample size to 56/64/100. The evidence now points to interacting shared-lane allocation across the core→config and sorting/filtering corridor groups; single endpoint-side moves are insufficient. Next experiment should isolate corridor/lane allocation for the whole conflict group, not continue one-edge-at-a-time endpoint moves. Keep full route-pair validation and the structural checks as hard gates.

Stage A remains open; Stage B remains blocked; PR #21 remains Draft. These remain diagnostic-only experiments. No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline was modified.


### Grouped core→config target-side allocation experiment — 2026-12-08

The prior exact-head validation completed successfully: push validation [47939637695](https://github.com/brusvv/vt_sheets_filters/actions/runs/47939637695) and push Node tests [47939637718](https://github.com/brusvv/vt_sheets_filters/actions/runs/47939637718) passed. The full routing research run [47939633035](https://github.com/brusvv/vt_sheets_filters/actions/runs/47939633035) completed its sequential 40/41/48 series and both 48-edge isolation jobs; the artifact evidence is recorded above. The three individual core-config target-side experiments all retained 15 overlap pairs and increased crossings to 32.

Added a single grouped experiment to `.github/workflows/interactive-graph-check.yml` in commit `b617acf8647afa8f8532b015af84001c5ee53744`. It keeps the 48-edge sample and all routing parameters fixed, and allocates four distinct target sides across the congested core→config group:
- edge 683 → top (existing control move);
- edge 141 → bottom;
- edge 142 → right;
- edge 684 → left.

This tests whether the conflict is caused by forcing the four core→config routes into overlapping target-side corridors, rather than by any single route. It is an isolated diagnostic experiment only; it does not change production routing or acceptance criteria. The run triggered by this commit is [47955637764](https://github.com/brusvv/vt_sheets_filters/actions/runs/47955637764); at documentation time, `validate` was queued and the new experiment had not yet produced a result. Do not infer success or geometry acceptance until its JSON artifact is inspected.

Stage A remains open; Stage B remains blocked; PR #21 remains Draft.
