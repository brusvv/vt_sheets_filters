# Port-bridge routing: portal geometry specification

**Status:** Inner-proxy placement and portal connectors are verified on the full graph. The 40-route diagnostic outer-proxy/corridor matrix has a measured zero-overlap candidate after a targeted endpoint reassignment, but 13 crossings remain and complete original-edge paths are not assembled. Stage A is not yet accepted.  
**Scope:** C.4.7.5 follow-up — isolate and verify subsystem-wall portal geometry before implementing the full port-bridge router.  
**Production impact:** none. This experiment must not change the visualizer, graph generator, Apps Script files, or production dependencies.

## 1. Why this stage exists

The full Libavoid benchmark routed all 2,404 external edges in independent batches (69 routing calls, at most 64 edges per call). The complete artifact had a valid route inventory and no endpoint, finiteness, orthogonality, or node-card obstruction failures, but it failed geometric acceptance because of excessive route intersections.

The port-bridge decomposition already exists:
- deterministic subsystem placement;
- 40 external bundles;
- 2,404 original cross-subsystem edges retained individually;
- 4,808 allocated boundary-port endpoints;
- 25 side groups, no spacing group below the configured 6-unit minimum;
- three port-reservation passes in the recorded full-graph placement run.

The current allocator emits a **point** on a subsystem boundary. It does not create a physical opening, route a local escape path, or connect two subsystem sides. The output correctly reports **completeOriginalEdgeRouting=false**.

A point port is not sufficient to route through a wall obstacle. This document defines the first independently testable geometry contract.

## 2. Geometry model

Each subsystem container is a solid region bounded by four walls. A cross-subsystem edge may cross the boundary only through the portal allocated to that exact edge and endpoint.

Represent a wall as obstacle rectangles split into:
- wall segment before the opening;
- wall segment after the opening.

Do not represent the entire subsystem container as a solid obstacle with a hole that the router cannot understand. Do not omit the wall entirely: that would allow routes to cross the subsystem boundary at arbitrary locations.

Portal geometry must be axis-aligned and deterministic. Corner handling is explicit: wall pieces must not overlap across corners, and no accidental gap may appear at a corner.

### 2.1 Portal record

The existing point-port record is the input anchor. The geometry stage should enrich it; it must not change the stable original edge identity.

Proposed portal record:

| Field | Meaning |
|---|---|
| edgeRef | Stable identity of the original graph edge |
| originalIndex | Original edge array index |
| role | source or target |
| subsystem | Owning subsystem |
| side | left, right, top, or bottom |
| center | Existing allocated boundary point {x, y} |
| width | Physical opening width along the wall |
| start, end | Exact interval occupied by the opening |
| inwardDirection | Unit cardinal direction into the subsystem |
| outwardDirection | Unit cardinal direction out of the subsystem |
| wallId | Stable identifier for the owning wall |

The interval must be derived from the center and width and must remain inside the wall span with the configured end inset.

### 2.2 Clearance and spacing

The allocator's current spacing >= 6 condition measures distance between adjacent port centers. It does **not** prove that an opening of a chosen width fits with obstacle clearance.

Let:
- d be the distance between adjacent portal centers on one side;
- w be the opening width;
- b be the effective obstacle buffer on each side;
- ε be a positive numerical safety margin.

A conservative non-overlap condition is:

**w + 2b + 2ε <= d**

Equivalently:

**w <= d - 2b - 2ε**

With the current minimum center spacing of 6 and shapeBufferDistance = 1, a 4-unit opening has no residual numerical margin. Do not silently assume it is safe. The effective buffer behavior must be verified against the installed Libavoid wrapper with a focused integration test. If the opening cannot fit, report it as invalid/congested and fail closed; do not shrink the buffer or move a port without updating the allocation result.

The geometry stage should report at least:
- minimum center spacing;
- minimum usable opening width;
- invalid portal widths;
- overlapping portal intervals;
- portal intervals outside wall bounds.

## 3. Routing topology: local stubs, portal connectors, global middle

The full router should be assembled from separately validated pieces per original external edge:

1. **Source local stub:** real source card to an inner source proxy.
2. **Source portal connector:** a fixed, axis-aligned segment through the allocated wall opening, from the inner proxy to the outer proxy.
3. **Global middle route:** outer source proxy to outer target proxy, with subsystem walls and unrelated subsystem interiors treated as obstacles.
4. **Target portal connector and local stub:** symmetric target-side pieces, assembled in reverse order.

Final path:

**real source → source local stub → source portal connector → global middle → target portal connector → target local stub → real target**

The inner and outer proxy shapes are distinct. Their stable IDs are derived from edgeRef and role, not from array position alone. The fixed portal connector is the only allowed crossing of that wall for that edge.

### Why proxies are needed

The current routeEdges() API routes between shape IDs and attaches route endpoints to shape boundaries. It does not accept an arbitrary preselected boundary point as an edge endpoint. Therefore, the prototype must not assume it can route directly to an allocated point.

Proxy shapes provide explicit router endpoints. Their dimensions and positions must be non-zero, deterministic, and tested against the wall geometry. A proxy must not overlap a wall segment or unrelated card. Its attachment point must coincide with the corresponding portal connector endpoint within the declared epsilon.

Do not collapse the inner/outer proxies into one shape until an integration test proves that the router can preserve the exact opening and endpoint attachment semantics.

## 4. Stage A implementation boundary

Stage A implements **portal geometry only**. It does not attempt to route the 2,404 original edges.

Suggested module boundary:
- pure builder: input subsystem rectangle + side + portal intervals + wall thickness; output wall obstacle rectangles and portal records;
- pure validator: checks finite/positive rectangles, wall coverage, portal bounds, portal interval overlaps, corner continuity, and absence of unintended gaps;
- deterministic unit fixtures;
- a small Libavoid integration fixture to verify that a route can pass through an opening and cannot pass through the adjacent wall.

Keep this separate from allocateBoundaryPorts() initially. That function currently owns deterministic point allocation and inventory parity; portal geometry should consume its output without changing its established behavior.

### Required invariants

1. Every portal refers to exactly one existing edgeRef and one endpoint role.
2. No duplicate edgeRef + role pair.
3. Every portal center lies on the declared subsystem wall.
4. Every opening interval is finite, positive-width, and within the wall's inset span.
5. Openings on the same wall do not overlap after clearance is applied.
6. Wall obstacle rectangles cover the complete wall except for declared openings.
7. Wall pieces do not overlap each other or create gaps at corners.
8. No non-portal point on the wall is traversable.
9. Geometry generation is deterministic for identical inputs.
10. Invalid geometry fails closed; it must not silently widen openings or drop wall obstacles.

## 5. Stage A test matrix

| Fixture | Expected result |
|---|---|
| One portal in the middle of one wall | Exactly one opening; remaining wall is blocked |
| Two separated portals on one wall | Two openings, no overlap, wall blocked between them |
| Adjacent portals at minimum allowed spacing | Accepted only if width + clearance fits |
| Portal interval touching an inset boundary | Valid only under the explicit inclusive-boundary rule |
| Portal interval outside wall span | Rejected |
| Zero/negative/non-finite width | Rejected |
| Duplicate edgeRef/role | Rejected |
| Two portals whose clearance envelopes overlap | Rejected or explicitly marked congested; never silently merged |
| Portal near each of the four corners | No corner gap and no overlapping wall rectangles |
| Route aimed at the portal | Router can pass through the opening |
| Route aimed at solid wall | Router cannot cross the wall |
| Route aimed just outside portal clearance | Router cannot leak around the opening |
| Repeated build with same input | Byte-for-byte stable normalized geometry |

The Libavoid integration test is essential: pure rectangle tests cannot establish how the installed router expands/buffers obstacle shapes.

## 6. Metrics and failure reporting

Add stage-specific metrics without changing the meaning of existing route metrics:

- portalCount
- invalidPortalWidths
- portalOverlapPairs
- portalsOutsideWallBounds
- wallRectangleOverlapPairs
- wallCoverageGaps
- wallCoverageUnexpectedBlocks
- portalAttachmentFailures
- wallCrossingsOutsidePortals

For Stage A, the acceptance target is zero for every failure metric. Do not report completeOriginalEdgeRouting=true; this stage produces no complete original-edge routes.

## 7. Follow-on sequence after Stage A

Only after Stage A passes:

- **B — proxy routing:** prove exact Libavoid attachment to inner/outer proxy shapes.
- **C — local stubs:** route card-to-inner-proxy paths and measure card/container obstruction.
- **D — portal connectors and assembly:** join local stubs and global middle paths without gaps, duplicate points, or identity loss.
- **E — multi-subsystem fixture:** verify that third-party subsystem walls remain obstacles and each route uses only its own source/target portals.
- **F — bounded graph samples:** 100 edges, then 512 edges, with dense member-expression traffic represented.
- **G — full graph:** only after sample acceptance; preserve all 2,404 external edge identities.

At every stage, the existing production renderer and flat ELK comparison remain unchanged. The full graph acceptance gate still requires all 2,916 original edges exactly once, zero malformed/non-finite routes, zero node-card and container obstructions, deterministic output, and separately reported crossings, overlaps, footprint, and runtime.

## 8. Current evidence versus open hypotheses

**Verified in existing artifacts/code:**
- deterministic boundary point allocation exists;
- each of the 2,404 cross-subsystem edges has one source and one target point;
- the full placement run reported 25 side groups, zero groups below 6-unit center spacing, and three reservation passes;
- the point allocator marks its output as incomplete routing;
- Libavoid smoke routing has been exercised on a bounded 64-edge sample, not the complete external-edge inventory.

**Not yet verified:**
- any physical portal opening;
- wall splitting and corner continuity;
- actual clearance after Libavoid obstacle buffering;
- proxy endpoint attachment;
- local stub routing;
- wall crossing restricted to a route's own portal;
- complete port-bridge path assembly;
- crossings/obstructions for a complete port-bridge graph.

The next implementation change should be Stage A only. Do not implement the full router in one step and do not infer route quality from port spacing or compact node bounds.


## 9. Stage A implementation slice — 2026-12-05

A first pure-geometry implementation has been added:

- Module: tools/two-level-portal-geometry.cjs
- Tests: tests/two-level-portal-geometry.test.cjs
- Module commit: d8baf77e4329640ab6e000449976eb96e19397d1
- Test commit: ddcda12b463ccde281719bff606177d8b433f4b6

The builder accepts a subsystem rectangle and explicitly sized portal records. It creates a non-overlapping rectangular wall frame, splits wall segments around portal intervals, reserves corner blocks, derives inward/outward directions, and rejects duplicate edgeRef/role identities, off-wall centers, corner intrusion, invalid dimensions, and overlapping clearance envelopes.

The geometry builder checks wall-area conservation and wall-rectangle overlap before returning. Its current default parameters are wallThickness=2, obstacleBuffer=1, epsilon=0.05. These are prototype defaults, not yet calibrated against Libavoid's actual obstacle-buffer behavior.

The new unit suite covers single/multiple portals, deterministic output, clearance acceptance/rejection, boundary validation, corner protection, wall coverage, and invalid input. GitHub push workflows were triggered for the latest test commit; their final result must be recorded before calling this slice CI-verified.

**Important boundary:** this is only a pure rectangle-geometry slice. It does not yet test actual Libavoid passage through a portal, does not create proxy shapes, does not route local stubs, and does not assemble original-edge routes. The Libavoid integration check remains a required next step. Do not mark Stage A fully accepted until that integration test passes.


### Corner-clearance refinement — 2026-12-05

The first CI run exposed an overly strict test boundary assertion (the second wall segment starts exactly at the portal's upper endpoint). The test was corrected in commit b6b9e13.

A subsequent geometry review identified that portal intervals must be inset from corners by the obstacle buffer plus epsilon, not merely by wall thickness. The builder now validates portal intervals against:

`wallThickness + obstacleBuffer + epsilon`

at both ends of each wall. The wall segments themselves still cover the full frame up to the corner blocks; only the usable portal interval is further inset. A dedicated regression test rejects a portal that would leave insufficient clearance beside a corner.

Implementation commits:
- Corner-clearance validation: f9d892470dd82d0d24a20cd8f7a4f7a977b9bbac
- Corner-clearance regression test: a5d103b7cce969ce630dc0fb2e428096cb329c6b

CI for the corrected assertion commit and the latest corner-clearance commits is the acceptance gate. The earlier Node run failed 1/333 tests due solely to the assertion described above; it must not be reported as a passing run.


### Libavoid passage smoke test — 2026-12-05

A bounded integration smoke script has been added at `tools/two-level-portal-libavoid-smoke.cjs`. The interactive graph workflow now installs the existing Libavoid package and runs this script immediately after the placement/port experiment.

The fixture places an inner proxy and an outer proxy on opposite sides of one subsystem wall, inserts the wall segments produced by the portal geometry builder as Libavoid obstacles, and asks Libavoid to route between the proxies. The check requires:
- exactly one route with finite points;
- orthogonal segments;
- no segment crossing any solid wall rectangle;
- an actual crossing of the wall slab within the allocated portal interval.

This is a focused proof of passage through one allocated opening. It is not yet a full negative-control suite for blocked walls, nor does it test proxy attachment against real graph nodes, local stubs, multiple portals, or assembled original-edge routes.

Files:
- `tools/two-level-portal-libavoid-smoke.cjs`
- `.github/workflows/interactive-graph-check.yml`

The latest Node unit-test step passed on commit `a30262b2f282d17277ab545d9c39e4710daf34cc`. The complete workflow and the new Libavoid smoke step were still pending/in progress when this note was added; do not mark the integration gate passed until the workflow reports success.

### Negative-control and shared route-validator evidence — 2026-12-06

The portal geometry slice now has a shared post-route geometry validator and bounded negative controls.

Implementation:
- `validateRouteAgainstWallGeometry(points, geometry)` is exported by `tools/two-level-portal-geometry.cjs`.
- The pure unit test proves that a segment through a closed wall is rejected, while the corresponding segment through a declared portal is accepted.
- `tools/two-level-portal-libavoid-smoke.cjs` uses the same validator for the closed-wall control and checks the multi-portal fixture.
- The smoke still requires the single-portal route to cross only the intended opening, with finite orthogonal points, valid proxy-boundary attachments, and no solid-wall intersections.

Important Libavoid observation:
- In the closed-wall negative control, Libavoid can return a route directly through a wall obstacle instead of refusing to produce a route.
- Therefore, the smoke does **not** claim that Libavoid itself enforces the wall restriction. It classifies the returned route with the shared geometry validator and rejects the invalid crossing.
- This is a hard post-route geometry check in the experimental smoke path only. It has **not** been wired into `tools/two-level-libavoid-routing.cjs` or any production route pipeline.

CI evidence for branch HEAD `778038c519a754d52e939395957a845baa4fa366`:
- Node unit tests: workflow run `47603652852` — success.
- Interactive graph prototype: workflow run `47603652827` — success.
- The Node workflow completed unit tests, Apps Script AST inventory validation, graph artifact regeneration and determinism checks, Mermaid syntax validation, and graph regression baseline enforcement.
- The interactive workflow completed interactive graph tests, placement/boundary-port experiment, single-portal Libavoid smoke, 64-edge Libavoid smoke, Chromium installation, and browser interaction tests.

The above establishes that the current bounded implementation and its CI checks pass. It does **not** complete the full Stage A matrix. Still open:
- a distinct Libavoid route aimed just outside a portal's clearance envelope;
- integration coverage for portal placement on all four sides and near all four corners;
- explicit Stage A metrics for `wallCoverageGaps`, `wallCoverageUnexpectedBlocks`, and `wallCrossingsOutsidePortals` as specified in section 6;
- proof that the effective obstacle buffer is calibrated against the installed Libavoid wrapper;
- a broader assertion that all returned route segments remain within their permitted portal corridors.

No production routing, renderer, graph generator, Apps Script, or dependency behavior was changed by this slice. Keep Stage A status as **not yet fully accepted** until the remaining matrix and metrics are implemented and pass. Do not start proxy routing (Stage B) yet.


### All-side and corner-adjacent Libavoid integration — 2026-12-06

The bounded Libavoid smoke fixture now exercises the installed router on all four subsystem wall sides and on two corner-adjacent positions per side (eight fixtures total). Each fixture creates an inner and outer proxy pair, routes between them through the generated wall geometry, and checks:
- exactly one route with finite points;
- route endpoints attached to the expected proxy boundaries;
- no intersection with any solid wall rectangle, using the shared route validator;
- an actual crossing through the fixture's only allocated portal.

The integration matrix is in `tools/two-level-portal-libavoid-smoke.cjs`. The test is deliberately still bounded: it does not test proxy placement against real graph nodes, local stubs, multi-subsystem routing, or assembly of original-edge paths.

Evidence for branch HEAD `607dced3b0b0dbce5666b32993d7049590e7dbb7`:
- Interactive graph workflow run `47611783138`: syntax validation, interactive graph tests, placement/boundary-port experiment, portal smoke (including all eight new side/corner fixtures), and 64-edge Libavoid smoke have passed; Chromium installation and browser interaction tests were still in progress at the time of this note.
- Node unit workflow run `47611783179`: unit tests, Apps Script AST inventory, graph artifact regeneration, and determinism checks have passed; Mermaid validation and later regression/artifact steps were still in progress at the time of this note.

This advances the Libavoid geometry evidence but does not close Stage A. Still open:
- confirm both complete CI workflows, including browser interaction tests and graph regression/artifact checks;
- calibrate the effective obstacle buffer against the installed Libavoid wrapper rather than relying only on matching numeric settings;
- clarify whether `wallCoverageGaps` should remain a binary area-conservation flag or become a geometric gap count;
- broaden route-corridor validation beyond segment/solid-rectangle intersections, including exact portal identity and attachment semantics;
- test proxy placement against actual graph nodes before beginning Stage B.

No production routing, renderer, graph generator, Apps Script, or dependency behavior was changed. Stage A remains **not yet fully accepted**; do not begin Stage B until the remaining acceptance items are closed.


### Exact portal identity and Libavoid buffer-boundary validation — 2026-12-06

The route validator now checks the wall crossing itself, not only intersections with the wall rectangles.

Implementation in `tools/two-level-portal-geometry.cjs`:
- `validateRouteAgainstWallGeometry(points, geometry, expectedPortal)` detects route segments that touch a subsystem wall slab and requires a complete orthogonal crossing.
- When `expectedPortal` is supplied, the expected `edgeRef + role` must exist in the geometry and the route must cross that exact portal exactly once.
- A crossing through another portal, a partial entry into a wall slab, a diagonal shortcut, or a route that never crosses the expected portal is invalid.
- The validator checks the *usable* interval after obstacle buffering, not just the raw opening interval. It reports `portalIdentityMismatches`, `portalBufferClearanceFailures`, and `portalCrossingCountMismatch` separately.
- The geometry builder rejects a portal whose width is not greater than `2 * (obstacleBuffer + epsilon)`, because the configured obstacle buffer would otherwise consume the entire opening.

Buffer semantics:
- The `@mr_mint/elkjs-libavoid` README documents `shapeBufferDistance` as padding around obstacles: https://github.com/MrMint/elkjs-libavoid
- The underlying Adaptagrams Libavoid documentation describes `shapeBufferDistance` as spacing added to the sides of each shape when determining obstacle sizes: https://www.adaptagrams.org/documentation/namespaceAvoid.html
- Therefore, the geometry option `obstacleBuffer` must match the `shapeBufferDistance` passed to Libavoid. The effective portal interval is inset by `obstacleBuffer + epsilon` at both ends.

Tests added:
- exact edgeRef/role identity, including a route that uses a different portal on the same wall;
- exactly one expected crossing and rejection when the route never crosses;
- partial wall entry and diagonal shortcut rejection;
- rejection of openings consumed by the configured buffer;
- acceptance inside the buffered usable interval and rejection inside the raw interval but outside the usable interval.

The Libavoid smoke now also exercises a safe buffer-boundary route and an unsafe raw-opening route with the installed wrapper, in addition to the eight side/corner fixtures, closed-wall control, outside-clearance control, and multi-portal control.

CI evidence for branch HEAD `b3cbd277b1006cb65d9447baa362b234ee341fe2`:
- Interactive graph prototype, workflow run `47613762353`: **success**. Syntax checks, interactive graph tests, placement/boundary-port experiment, portal integration smoke (including exact identity and buffer-boundary controls), 64-edge Libavoid smoke, Chromium installation, and browser interaction tests all passed.
- Node unit tests, workflow runs `47613758784` and `47613762347`: unit tests, Apps Script AST inventory, graph artifact regeneration, upload, and determinism checks passed. Mermaid syntax validation and later graph-regression/artifact steps were still running when this note was written; do not mark the complete Node workflow green until it finishes.

Stage A is still not fully accepted. Remaining work:
- define whether `wallCoverageGaps` remains a binary area-conservation flag or becomes a geometric gap count;
- test proxy placement and attachment against actual graph nodes, not only isolated synthetic proxy rectangles;
- validate full route corridors and subsystem-local stubs, then multi-subsystem wall interactions before assembling original-edge routes.

No production routing, renderer, graph generator, Apps Script, or dependency behavior was changed. Do not start Stage B until the remaining Stage A acceptance items are closed.


### Geometric wall-coverage validation — 2026-12-06

The earlier `wallCoverageGaps` metric was a binary area-conservation flag. That was insufficient: equal total areas do not prove that the correct wall regions are covered, because a missing obstacle and an unexpected obstacle can offset each other.

The geometry module now exports `measureWallCoverage(container, wallThickness, portals, wallObstacles)`. It partitions the wall frame using the container, inner-frame, obstacle-rectangle, and portal-interval boundaries, then classifies each resulting cell by its midpoint:
- expected solid wall cell with no obstacle → coverage gap;
- declared portal cell with an obstacle → unexpected block;
- declared portal cell without an obstacle → valid opening;
- expected solid wall cell with an obstacle → valid wall coverage.

The partition boundaries ensure that each cell has uniform membership relative to all axis-aligned wall and portal boundaries. The metrics now report:
- `wallCoverageGaps`: number of uncovered wall cells (zero is required);
- `wallCoverageGapArea`: total uncovered wall area;
- `wallCoverageUnexpectedBlocks`: number of blocked portal cells (zero is required);
- `wallCoverageUnexpectedBlockArea`: total blocked portal area.

The builder fails closed if either cell count is non-zero. Area conservation remains a diagnostic only; it is no longer the sole proof of coverage.

Regression tests deliberately remove a generated wall rectangle and deliberately insert an obstacle into a portal opening. Both mutations must be detected. This validates the coverage checker independently of the builder's normal output.

This closes the metric-definition ambiguity, but does not close Stage A as a whole. Remaining gates are listed in `PORT_BRIDGE_ROUTING_WORK_PLAN.md`: outer-proxy placement and inter-container clearance, actual local-stub routing and validation, global corridor route validation, multi-subsystem wall interactions, and original-edge path assembly. Actual-node inner-proxy placement is now verified separately below.


### Real-graph inner proxy placement — 2026-12-06

The bounded synthetic proxy fixtures have been supplemented with a full-graph placement smoke. It reuses the actual ELK subsystem layout and boundary-port allocation, then creates one buffered inner proxy for every allocated source/target endpoint.

The inner proxy is a non-zero rectangle placed inside the subsystem, beyond the wall thickness and configured Libavoid obstacle buffer. Its wall-facing boundary point is aligned to the port's tangent coordinate. Stable identity is derived from `edgeRef + role`.

The smoke checks:
- one inner proxy per original cross-subsystem endpoint;
- unique endpoint identity;
- proxy bounds inside the owning subsystem's buffered interior;
- zero intersections between proxies and actual placed graph-node rectangles;
- zero intersections between proxies.

This closes only the **inner proxy placement** part of the graph-node gate. It does not test local stub routes from cards to proxies, outer proxies, the free corridor between subsystem containers, or complete source-to-target route assembly. Stage A remains open and Stage B must not begin yet.


### Full-graph inner proxy placement evidence — 2026-12-06

The full-graph smoke now places 4,808 unique inner proxies, one for each source/target endpoint of the 2,404 external edges, against the actual 1,310-node ELK subsystem placement. The run reports 25 side groups, minimum port spacing 6, zero proxy/node overlaps, and zero proxy/proxy overlaps. Each proxy is inside the wall-buffered subsystem interior and its wall-facing face is aligned to the allocated port's tangent coordinate.

CI evidence on HEAD `269788e0289a44f094d903144cea5215f9c1d7d4`:
- Interactive graph push run [47617033209](https://github.com/brusvv/vt_sheets_filters/actions/runs/47617033209): success, including the full-graph inner-proxy placement smoke, bounded Libavoid portal smoke, 64-edge sample, and browser interaction tests.
- Node push run [47617033224](https://github.com/brusvv/vt_sheets_filters/actions/runs/47617033224): success, including unit tests, AST inventory, deterministic graph generation, Mermaid validation, regression baseline, diagnostics, and committed-tree verification.

The Node workflow now publishes generated artifacts only from the feature-branch push workflow. Pull-request runs no longer attempt to push from detached HEAD.

This closes the actual-node **inner proxy placement** check only. Router attachment to proxy boundaries, outer proxies, inter-container corridor clearance, local stubs, and complete route assembly remain open. Stage A is not yet accepted.


### Inner proxy-to-portal connector validation — 2026-12-06

The full-graph inner-proxy smoke now validates the direct connector from each proxy's wall-facing face point to the allocated boundary point. It builds wall geometry per subsystem using 3.5-unit openings and runs the shared route validator with the exact `edgeRef + role` identity for every connector.

The measured minimum center spacing is 6. With obstacle buffer 1 and epsilon 0.05, the 3.5-unit portal width leaves a 5.6-unit required center spacing. Any side that cannot satisfy the buffer-aware clearance fails closed during geometry construction.

Acceptance metrics across the full set of 4,808 connectors must all be zero: wall-obstacle intersections, crossings outside portals, portal identity mismatches, buffer-clearance failures, crossing-count mismatches, wall-coverage gaps, and unexpected blocks inside openings.

This is still only the short inner-proxy-to-boundary connector. Node-card-to-proxy local stubs, outer proxies, inter-container global corridors, and complete route assembly remain unimplemented.


### Outer proxy and inter-container corridor diagnostic — 2026-12-06

The full-graph placement smoke now includes a diagnostic-only outer-proxy analysis in `tools/two-level-outer-proxy-corridors.cjs`.

For each real allocated boundary endpoint, it places a hypothetical outer proxy outside the owning subsystem container. The proxy uses the same wall-normal offset as the inner proxy experiment (`wallThickness + obstacleBuffer + epsilon`) and preserves the portal's tangent coordinate.

The analysis reports raw rectangle intersections and buffer-envelope conflicts for foreign containers and proxy pairs, raw and buffer-aware minimum clearances, the tightest proxy/container and proxy/proxy pairs, and endpoint/side counts grouped by subsystem pair. Both compared rectangles are expanded by the configured Libavoid obstacle buffer for the buffer-aware check, so a pair can be flagged even when the unbuffered rectangles do not overlap. It is non-failing by design: this first pass measures corridor feasibility without changing meta-layout spacing or claiming that any route has been found.

This diagnostic does not establish route clearance. Stage A still requires actual global route segments to be validated inside their assigned inter-subsystem corridors, while treating third-party subsystem containers as obstacles. Do not start Stage B or change production routing on the basis of proxy placement metrics alone.


### Full-graph outer proxy diagnostic findings — 2026-12-06

The diagnostic was run against all 4,808 allocated source/target endpoints from the 2,404 external edges.

- No subsystem containers overlap; minimum container separation is 4 units.
- 152 outer proxy rectangles intersect a foreign container. Every collision is between a `bootstrap` top-side proxy and the unrelated `experiments` container. Those proxies belong to `bootstrap` → `member-expression` routes.
- No raw outer-proxy rectangles overlap each other.
- 583 pairs of same-subsystem outer proxies have touching/overlapping buffer envelopes. There are zero cross-subsystem buffer-envelope conflicts.
- Minimum raw proxy clearance is 2 units; minimum buffer-aware clearance is zero. Between different subsystems, minimum buffer-aware clearance is 63.9 units.

The first issue is a local corridor obstruction: the `experiments` container sits within the outward reach of the `bootstrap` top-side proxies. The second issue is local proxy packing: a 4-unit proxy plus a 1-unit buffer on each compared shape consumes the full 6-unit minimum center spacing.

These findings do not justify a global spacing increase. Evaluate a 3.5-unit proxy candidate and a local bootstrap exit solution (alternate portal side, local subsystem repositioning, or a reserved corridor) before changing the overall meta-layout. Keep Stage A open until the outer proxies and their eventual global route corridors are validated against all third-party containers.


### Compact outer-proxy candidate — 2026-12-06

A second full-graph diagnostic compares 4-unit outer proxies with 3.5-unit proxies, using the same real endpoint inventory.

The 3.5-unit candidate reduces same-subsystem buffer-envelope conflicts from 583 to zero. Its minimum buffer-aware proxy clearance is 0.5 units, and its minimum buffer-aware clearance between different subsystem proxies is 64.824 units. It does not change the 152 proxy/container intersections between `bootstrap` top-side exits and the `experiments` container.

The compact candidate is therefore a promising proxy-size choice for further experiments, but it does not resolve the remaining foreign-container obstruction and is not accepted for routing yet. The next geometry experiment should compare an alternate clear portal side for the affected bootstrap endpoints with a local displacement/reserved corridor for `experiments`. Any layout adjustment must report canvas-footprint change and rerun the complete full-graph collision analysis.


### Alternate exit-side diagnostic

The outer-proxy placement smoke also evaluates alternative sides for the currently obstructed `bootstrap` → `member-expression` endpoint group. It reassigns only the selected endpoints, re-slots them with existing ports on each candidate side, and checks resulting side spacing and all outer-proxy collisions against foreign subsystem containers and other proxies.

The candidates are left, right, and bottom (the current top assignment is the obstructed baseline). This is an analysis-only transformation: it does not modify the production boundary-port allocator, subsystem placement, or routing. A candidate is viable only if it clears the foreign-container obstruction, introduces no new buffer-envelope conflicts, and leaves sufficient port spacing. Full-graph candidate metrics are required before choosing a side.



### Full-graph alternate bootstrap exit-side results — 2026-12-06

On branch HEAD `aff792c860db523ee2fa3d6b0789b4da301c1cea`, the full-graph smoke evaluated the 152 `bootstrap` → `member-expression` endpoints currently assigned to the top wall. It hypothetically re-slotted those endpoints on each alternate side, together with the existing ports on that side, and rebuilt all 4,808 outer proxies using the 3.5-unit compact candidate.

| Side | Port spacing | Foreign-container overlaps | Buffered foreign-container conflicts | Minimum buffered foreign-container clearance | Proxy buffer conflicts |
|---|---:|---:|---:|---:|---:|
| Left | 6.0 | 0 | 0 | 18.25 | 0 |
| Right | 6.0 | 0 | 0 | 18.280 | 0 |
| Bottom | 7.699 | 0 | 0 | 39.236 | 0 |

All three sides clear the previous 152 proxy/container intersections and preserve the 6-unit minimum port-spacing requirement. The bottom side is the leading candidate because it has the greatest port spacing and the greatest minimum buffered clearance from foreign containers. The minimum buffered cross-subsystem proxy clearance remains approximately 64.824 for the left and bottom alternatives and 44.900 for the right alternative.

This is still a hypothetical placement diagnostic. It does not update the actual boundary-port allocator, create routed outer-proxy attachments, or validate global corridor paths. The bottom-side assignment is selected only for the next experimental routing fixture; it is not accepted as a production allocation or a completed Stage A gate.

Exact-head CI for the experiment: interactive graph workflow [47623003879](https://github.com/brusvv/vt_sheets_filters/actions/runs/47623003879) and Node workflow [47623003920](https://github.com/brusvv/vt_sheets_filters/actions/runs/47623003920) both succeeded.



### Bottom-side outer-proxy corridor routing fixture

The leading bottom-side assignment is now materialized in a separate diagnostic smoke. It re-slots the 152 selected `bootstrap` → `member-expression` source endpoints, leaves the production boundary-port allocator untouched, and creates 3.5-unit outer proxy shapes for the full 4,808-endpoint inventory.

The Libavoid fixture treats all outer proxies and all subsystem containers as obstacles, then routes the 152 selected original edges between their source and target outer proxies. The independent validator checks exact proxy-boundary attachments, finite orthogonal routes, and clearance from buffer-expanded subsystem containers and all non-endpoint proxies. The smoke is CI-wired but is not yet accepted as a completed corridor gate until the new exact-head workflow succeeds and its route metrics are recorded.

This fixture validates only the selected bootstrap corridor. It does not establish full-graph global routing, local node-card stubs, portal connector assembly, or complete original-edge routes.



### Bottom-side outer-proxy corridor routing results — 2026-12-06

The experimental bottom-side allocation has now been routed through Libavoid for all 152 selected `bootstrap` → `member-expression` edges. The run used 10 batches of at most 16 edges while retaining all 4,808 outer proxies and all subsystem containers as obstacles in every batch.

Results from interactive graph workflow [47626652292](https://github.com/brusvv/vt_sheets_filters/actions/runs/47626652292), branch revision `84515b9605480e418c73ad199e4c5ba5dfdd1959`:

- 152 of 152 selected edges routed.
- Zero endpoint attachment failures, non-finite routes, or non-orthogonal segments.
- Zero intersections with buffer-expanded subsystem containers.
- Zero intersections with unrelated outer proxies.
- Zero raw or buffered foreign-container conflicts and zero proxy buffer conflicts.
- Minimum buffered clearance to foreign containers: 39.236 units.
- Minimum buffered proxy-to-proxy clearance: 0.5 units.
- Total / average route length: 628,369.66 / 4,134.01 units.
- Average bends: 2 per route.
- Elapsed time: 50.115 seconds.

This validates the bottom-side candidate for the selected 152-edge outer-proxy corridor only. Because the edges are routed in independent batches, no global edge-edge crossing-minimization claim is made. Local card stubs, inner portal connectors within an assembled path, the remaining external edges, and original-edge path continuity remain unvalidated. Keep Stage A open and Stage B blocked.


### Representative corridor matrix: directional pins and route-overlap diagnostics — 2026-12-06

At revision `59d342ca7c4c5ffadc90d211a3ad9cfe53f79189`, the experimental matrix routes 40 representative external edges in one Libavoid transaction, one per edge-type bundle, covering all 35 directed subsystem pairs. All 4,808 outer proxies and every subsystem container remain obstacles; only the 80 selected endpoint proxies receive directional pins.

The selected pins eliminate wrong-face attachment in the matrix: boundary attachment failures = 0 and outward-face attachment failures = 0. Route geometry is finite and orthogonal, and the independent obstacle validator reports zero subsystem-container and unrelated-proxy obstruction pairs.

The tested parameter set (`crossingPenalty=1000`, `idealNudgingDistance=6`, and all four orthogonal nudging flags enabled) reduced route crossing pairs from 73 to 28 and overlap pairs from 15 to 13 versus the prior one-batch baseline. However, elapsed time increased from about 9 seconds to 210.123 seconds, and the 13 remaining collinear overlap pairs fail acceptance. The exact-head Interactive Push and PR runs therefore fail at this diagnostic gate; the Node Push workflow succeeds.

Segment inspection localizes the overlaps mainly to long shared horizontal lanes around y=5392.8 and y=5899.6, with smaller clusters around y=5392.35, y=5393.4, and y=3670.2. Some involve routes to/from `config` and `spreadsheet`. These are actual overlaps between route segments, not container collisions. Treat this as evidence for further local lane/bundle-order experiments, not as proof that global container spacing must change.

**Specification status:** directional outward pins are validated for the representative sample; the tested nudging parameter set is not accepted. The bottom-side bootstrap placement remains a diagnostic candidate only. Do not promote these settings to production routing or mark Stage A complete. Stage B remains blocked until overlaps are eliminated with acceptable runtime, sample coverage is expanded, and complete original-edge paths are validated.


### Detailed overlap diagnostics and controlled routing parameters — 2026-12-06

The route validator now provides an optional diagnostic inventory of exact overlapping route pairs. Each record identifies both original edges, their bundle and subsystem metadata, overlapping segment indices, the shared segment endpoints, and overlap length. The corridor matrix smoke stores this under `routePairDiagnostics.overlapPairs`; aggregate `routePairMetrics` remain unchanged for compatibility.

The matrix CLI supports `--nudging=on|off` to make the four orthogonal nudging switches explicit. CI adds a penalty-only comparison (`crossingPenalty=1000`, `idealNudgingDistance=2`, nudging disabled) and uploads its artifact separately from the combined nudging run. This comparison is intended to isolate the penalty effect and is not a production setting.

No parameter combination is accepted until exact-head measurements show zero overlap pairs at acceptable runtime. Directional outward pins remain experimentally validated for the 40-route representative matrix; complete original-edge routing remains unproven.


## 10. Representative corridor route-order comparison — 2026-12-06

The 40-route, one-batch corridor matrix was measured with two parameter sets on exact revision `5e732dbd7b92a381c4c0548eb70538eba82376b8`:

| Metric | Combined nudging | Penalty only |
|---|---:|---:|
| Crossing pairs | 28 | 25 |
| Overlap pairs | 13 | 14 |
| Touching pairs | 0 | 0 |
| Boundary / outward-face attachment failures | 0 / 0 | 0 / 0 |
| Container / unrelated-proxy obstruction pairs | 0 / 0 | 0 / 0 |
| Elapsed | 242.201 s | 235.549 s |

Both parameter sets preserve all 40 selected routes, all 40 bundles, and all 35 directed subsystem pairs, but both fail geometry acceptance due to collinear route overlaps. The combined setting is not a meaningful acceptance improvement over penalty-only and is far slower than the original-order baseline.

The uploaded artifacts retain exact conflicting original edge references, bundle identities, segment indices, overlap coordinates, and overlap lengths:
- [Combined configuration artifact](https://github.com/brusvv/vt_sheets_filters/actions/runs/47630662452/artifacts/15979564457)
- [Penalty-only artifact](https://github.com/brusvv/vt_sheets_filters/actions/runs/47630662452/artifacts/15980096877)

The overlap coordinates cluster around a few horizontal lanes, especially y≈5392.8 and y≈5899.6. Several routes share the `config` and `spreadsheet` corridor regions. This supports testing deterministic route insertion order before moving subsystem containers or changing global spacing.

A diagnostic-only `longest-first` ordering has been added. It sorts selected original edges by descending Manhattan distance between their source and target outer-proxy centers; ties retain stable original-index and edge-reference ordering. The graph's full obstacle inventory and route identities are unchanged. The next CI run compares this ordering against the default original-index order using the same combined routing parameters. This is an experiment only; it does not change production layout or routing.

Stage A remains open. Stage B remains blocked.


## 11. Route-order invariance and nudging-distance experiment — 2026-12-06

The original-order and longest-first experiments used identical geometry parameters and the same 40-route one-batch inventory. Comparing route records by original `edgeRef` shows that all 40 point arrays are identical. Both runs produce 28 crossing pairs, 13 overlap pairs, zero touching pairs, average route length 5,499.22, and 3.8 average bends. The runtime difference (240.726 s versus 230.437 s) is not evidence of a geometric improvement. Changing insertion order is therefore not a useful tuning lever for this graph.

The next isolated test increases only `idealNudgingDistance` from 6 to 12, keeping the original route order, crossing penalty 1000, all nudging switches enabled, and the same full obstacle inventory. The experiment runs in its own CI job to avoid extending the main validation job's timeout. Artifact name: `two-level-outer-proxy-corridor-matrix-nudging-12`.

Acceptance remains unchanged: no inter-route overlaps, no invalid/non-orthogonal routes, no attachment failures, and no obstacle obstructions. Stage A remains open; Stage B remains blocked.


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

## Targeted endpoint lane-separation experiment — 2026-12-06

The representative corridor matrix now supports an optional diagnostic-only move for one exact endpoint selected by `originalIndex + role`. The experiment moves the target endpoint of original edge 683 (`core → config`, `CONFIG`) from its left side to a candidate wall side, re-slots it together with existing ports on that side, and then routes the same 40-edge, one-batch matrix. The production boundary-port allocator, subsystem placement, and production route pipeline are unchanged.

Exact-head push artifacts on revision `88c2cfe322d4efa16113581d6325703ab029e6c3`:

| Candidate | Resulting side-port count | Resulting spacing | Crossings | Overlaps | Touchings | Average route length | Average bends |
|---|---:|---:|---:|---:|---:|---:|---:|
| Left → top | 1 | 468.8 | 13 | **0** | 0 | 5,533.57 | 3.83 |
| Left → right | 8 | 140.667 | 13 | **0** | 0 | 5,540.77 | 4.00 |
| Left → bottom | Pending | Pending | Pending | Pending | Pending | Pending | Pending |

The top and right candidates each preserve 40 routes, 40 bundles, and all 35 directed subsystem pairs. Both report zero boundary/outward-face attachment failures, non-finite routes, non-orthogonal or zero-length segments, subsystem-container obstruction pairs, and unrelated-proxy obstruction pairs. Their independent route validation has no issues. The top candidate is presently the better measured choice: it produces the same crossing/overlap counts with shorter routes, fewer bends, and fewer destination-side ports than the right candidate.

These artifacts are not complete-graph acceptance evidence. The matrix is diagnostic-only, represents 40 of 2,916 original edges, and deliberately leaves `completeOriginalEdgeRouting=false`. The diagnostic `geometryAccepted` flag therefore must not be interpreted as a full graph pass; route-level validation is separately reported as passed with no issues.

The bottom-side variant is still running in the exact-head push and PR workflows. Do not select the final side until its artifact has been inspected. This experiment demonstrates one targeted way to remove the previously measured 12 overlap pairs; 13 crossing pairs remain, and the result does not establish a general lane-allocation policy or complete route assembly. Stage A remains open; Stage B remains blocked.

## Three-side endpoint reassignment comparison — 2026-12-06

The exact-head PR workflow on revision `193ae130858d85a2227deca7561ab4862010bf6b` completed the three isolated side assignments for target endpoint 683 (`core → config`, CONFIG). The bottom artifact is [15989448131](https://github.com/brusvv/vt_sheets_filters/actions/runs/47653770837/artifacts/15989448131); top and right were inspected from the same run.

| Side | Crossing pairs | Overlap pairs | Touching pairs | Average route length | Average bends | Destination-side ports | Center spacing | Elapsed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Top | **13** | 0 | 0 | 5,533.57 | **3.83** | 1 | 468.8 | 207.975 s |
| Right | 13 | 0 | 0 | 5,540.77 | 4.00 | 8 | 140.667 | 207.855 s |
| Bottom | 16 | 0 | 0 | 5,484.29 | 4.03 | 30 | 30.245 | 460.590 s |

Each variant routes the same 40 representative edges in one batch, covers all 40 bundles and 35 directed subsystem pairs, and reports zero boundary/outward-face attachment failures, non-finite/non-orthogonal/zero-length routes, subsystem-container obstructions, and unrelated-proxy obstructions. Each independent route validation passes without issues.

Top is preferred over right: same crossing/overlap counts, fewer bends, shorter mean route length, and far less destination-side port congestion. Bottom is rejected: three more crossings, more bends, 30 ports sharing the destination side, and much higher observed runtime. Its shorter mean route length alone is not sufficient to prefer it.

The top-side artifact's route point arrays were independently checked for orthogonal segment intersections. The remaining 13 crossing pairs are recorded in the work plan. The next controlled diagnostic moves only the target endpoint of original edge 141 (`core → config`, CALL) from left to top, testing the crossing with edge 2901 (`sorting → spreadsheet`, READS). This does not change the production allocator and is not a full-graph routing acceptance result.


## Combined endpoint lane experiments — 2026-12-06

Exact-head PR evidence: revision `5072e62cdbbec539bab8bf1f0d904ab190f27e16`; Interactive Graph workflow [47657185442](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442); Node workflow [47657185446](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185446). Node unit tests and graph-artifact checks completed successfully. The two combined endpoint-move jobs completed and their JSON artifacts were inspected.

The comparison uses identical routing parameters and inventory: 40 routes, 40 bundles, 35 directed subsystem pairs, one batch, crossing penalty 1000, nudging distance 1.5, and the same obstacle set.

| Endpoint assignments | Crossings | Overlaps | Touchings | Average length | Average bends | Elapsed |
|---|---:|---:|---:|---:|---:|---:|
| Edge 683 target → top | **13** | 0 | 0 | 5,533.57 | 3.83 | 285.647 s |
| Edge 683 target → top; edge 141 target → top | 15 | 0 | 0 | 5,585.67 | 3.70 | 402.111 s |
| Edge 683 target → top; edge 141 target → right | 16 | 0 | 0 | 5,566.83 | 3.73 | 374.561 s |

Both combined route validations passed with empty issue lists. All attachment, route-shape, container-obstruction, unrelated-proxy-obstruction, overlap, and touching counters are zero. However, the artifacts are diagnostic-only, contain only 40 of 2,916 original edges, and keep `completeOriginalEdgeRouting=false`. A successful route-level validator is not full-graph acceptance.

Independent segment-pair inspection shows that edge 141 target → top removes the original crossing with edge 2901, but introduces five other crossing pairs: 34 ↔ 1090, 815 ↔ 831, 831 ↔ 1070, 844 ↔ 1090, and 1090 ↔ 2901. It also removes 42 ↔ 831 and 564 ↔ 1090, so the total rises from 13 to 15. Moving edge 141 target → right leaves 141 ↔ 2901 in place and introduces the same five pairs, resulting in 16 crossings. Both combined variants are rejected.

The new dominant local conflict is edge 1090 (`core → member-expression`, MEMBER_CALL) against edge 2901 (`sorting → spreadsheet`, READS), in the shared horizontal corridor around y≈5392.4–5392.9. The next controlled diagnostic therefore keeps edge 683 target → top and edge 141 target → top, and moves edge 2901's **source** endpoint on `sorting` from right to bottom. The purpose is to test whether a different sorting-side entry lane removes 1090 ↔ 2901 without recreating 141 ↔ 2901. This remains an experimental lane move, not an allocator policy.

Artifacts:
- [683 top baseline](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442/artifacts/15990718038)
- [683 top + 141 top](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442/artifacts/15990664523)
- [683 top + 141 right](https://github.com/brusvv/vt_sheets_filters/actions/runs/47657185442/artifacts/15990608562)

Stage A remains open; Stage B remains blocked. No production routing or rendering integration is authorized by these measurements.


### Combined lane follow-up: edge 2901 source moved to bottom — 2026-12-06

On exact revision `c6e0d529d2dfe16058ae2a5ef3223bac9d5c0cfe`, the isolated CI job for `683 target → top + 141 target → top + 2901 source → bottom` succeeded and its artifact [15991682321](https://github.com/brusvv/vt_sheets_filters/actions/runs/47658118599/artifacts/15991682321) was inspected. Route-level validation passed with no issues; attachment, non-finite/non-orthogonal/zero-length route, container obstruction, unrelated-proxy obstruction, overlap, and touching counters are all zero. The sample remains diagnostic-only: 40 routes, 40 bundles, 35 directed subsystem pairs, and `completeOriginalEdgeRouting=false`.

The candidate has 16 crossing pairs, 5,768.54 average route length, and 3.83 average bends (410.853 s). Compared with the 683-top-only baseline it removes three pairs but adds six, including the still-present 1090 ↔ 2901 and a new 34 ↔ 2901. Compared with 683-top + 141-top it adds 34 ↔ 2901 and removes none. Therefore moving edge 2901's sorting source to the bottom is rejected.

The next isolated test moves that same source endpoint to the top while keeping 683 target → top and 141 target → top. No production allocator, renderer, graph generator, Apps Script runtime, or route pipeline is changed. Stage A remains open; Stage B remains blocked.

### Edge 2901 source → top: rejected; isolate its effect from edge 141 — 2026-12-06

At exact revision `8ea720f8b2b91246e0fa53e097207b8273a3ddf8`, the combined candidate `683 target → top + 141 target → top + 2901 source → top` produced 25 crossing pairs and 13 overlap pairs. Average route length is 5,688.36 and average bends 3.77. The 40-route diagnostic matrix still has zero endpoint attachment failures, non-orthogonal or zero-length segments, subsystem-container obstructions, or unrelated-proxy obstructions, but the overlap validator fails.

The 13 overlap pairs include a 6,635.992-unit shared segment between edges 141 and 683 and shared lanes around y≈5392.8 / 5393.4 involving 71, 1090, 2899, and 2901. Edge 2901's source endpoint is assigned to the sorting top wall, where it shares the wall with 18 other ports (19 total; center spacing 130.6). This candidate is rejected.

Two new tests isolate the edge 2901 source-side assignment while leaving edge 141's target on its original left side: `683 target → top + 2901 source → top` and `683 target → top + 2901 source → bottom`. The tests use the same selected route set and routing parameters. They are diagnostic only; Stage A remains open and Stage B remains blocked.

### Isolated edge 2901 source-side comparison — 2026-12-06

On exact code/documentation HEAD `1a0c74be3805b7203af01ef7fb894123f01694b8`, two CI jobs isolated edge 2901's source-side assignment while leaving edge 141's target on its original left side. Both used the same 40-route diagnostic sample, 40 bundles, 35 directed subsystem pairs, one batch, full obstacle inventory, crossing penalty 1000, nudging distance 1.5, nudging enabled, and original route order.

| Candidate | Crossings | Overlaps | Touchings | Average route length | Average bends |
|---|---:|---:|---:|---:|---:|
| 683 target → top baseline | 13 | 0 | 0 | 5,533.57 | 3.83 |
| 683 target → top + 2901 source → top | 22 | 9 | 0 | 5,634.29 | 3.85 |
| 683 target → top + 2901 source → bottom | 25 | 12 | 0 | 5,713.21 | 3.80 |

The top-side candidate has nine overlaps. In addition to short sorting-lane overlaps (71 ↔ 2899 and 71 ↔ 2901, each 32.08 units; 2899 ↔ 2901, 755.835 units), it creates a separate long shared lane among route 119 and routes 145, 167, and 674 (approximately 4,267–4,273 units). The bottom-side candidate has 12 overlaps, including 1090 ↔ 2901 at 6,591.863 units and 71 ↔ 1090 / 2899 / 2901 at 562.601 units. Neither candidate passes geometry validation.

Artifacts: [top source assignment](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667604486/artifacts/15995478402) · [bottom source assignment](https://github.com/brusvv/vt_sheets_filters/actions/runs/47667604486/artifacts/15995144619).

**Decision:** reject both assignments. Further top/bottom reassignment of edge 2901 is not justified under the current route-order and corridor strategy. A subsequent diagnostic should alter a distinct routing control and compare against the unchanged 683-top baseline. These measurements remain diagnostic-only; `completeOriginalEdgeRouting=false`, Stage A remains open, and Stage B remains blocked. No production routing or rendering code is changed.

### Longest-first route-order experiment — 2026-12-06

Exact-head revision: `e1474c84e3dd72adf85c2d4babc9cc81dfd51e6b`, Interactive Graph PR run [47669567291](https://github.com/brusvv/vt_sheets_filters/actions/runs/47669567291), artifact [15996152362](https://github.com/brusvv/vt_sheets_filters/actions/runs/47669567291/artifacts/15996152362). The candidate keeps edge 683 target → top and changes only the diagnostic route order to `longest-first`. It passes route-level validation with an empty issue list.

Compared with the same-run original-order baseline artifact [15996865804](https://github.com/brusvv/vt_sheets_filters/actions/runs/47669567291/artifacts/15996865804), all 40 route objects and their point arrays are exactly identical. Both report 13 crossing pairs, zero overlaps, zero touchings, average route length 5,533.57, and 3.83 average bends. The route-order change therefore has no geometric effect in this matrix.

**Decision:** retain original order; reject longest-first as a useful optimization because it does not change geometry. Continue with corridor-level analysis of the 13 remaining crossings. This remains a 40-route diagnostic sample with `completeOriginalEdgeRouting=false`; Stage A remains open and Stage B blocked.


## Exact-head corridor result and local reservation follow-up — 2026-12-06

Tested HEAD: `075474fb8b8df8acc43dbfca9e125a89654ebda0`.

Exact-head Node push [47670291361](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670291361) and PR [47670299247](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670299247) succeeded. Interactive graph push [47670291378](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670291378) and PR [47670299203](https://github.com/brusvv/vt_sheets_filters/actions/runs/47670299203) failed in the corridor matrix portion of `validate`. The default matrix, which omits the accepted diagnostic move `683 target → top`, reports 13 overlap pairs; the crossing-penalty-only/no-nudging comparison reports 14. The separate 683-top candidate passes route-level validation with 13 crossings, zero overlaps, and zero touchings. Longest-first is exactly geometrically identical to original order. See the work plan for the complete candidate table and CI interpretation.

The `geometryAccepted` field in this diagnostic artifact is intentionally always false. Route-level acceptance for this bounded experiment is represented by `validation.passed` and its counters; this does not mean complete original-edge routing.

Code inspection found no route-specific corridor reservation in the current matrix harness. It performs endpoint-side reassignment, proxy/container clearance analysis, and one Libavoid transaction for the 40 selected representatives. The next experiment is a bounded route-as-obstacle proof for crossing pair 42 ↔ 831, whose baseline interior segments intersect near (9496.85, 7014.30). Reserve one route's interior segments as buffer-aware obstacles, re-route the other route, test both directions, and measure new conflicts plus detour cost. This is diagnostic only and must not change the production allocator, renderer, graph generator, Apps Script runtime, or production route pipeline.

Stage A remains open; Stage B remains blocked; PR #21 remains Draft.


### Reservation smoke baseline correction — 2026-12-06

The first reservation artifact used `idealNudgingDistance: 6`, while the accepted 683-top matrix uses `1.5`. Its baseline route-pair counts (24 crossings / 11 overlaps) were not comparable and its aggregate reroute deltas are superseded. It did show that the target 42 ↔ 831 crossing remained after both reroute directions.

Commit `fc48806c21d57c4f0461474ea04b6270726f6b56` corrects the parameter to 1.5, requires the reproduced baseline to be exactly 13 crossing pairs / 0 overlaps / 0 touchings, and exports full baseline and rerouted route coordinates. Do not interpret reservation effectiveness until that controlled run completes.


### Route reservation scope — acceptance notes

A reservation limited to the single baseline crossing segment is insufficient as a route-separation constraint. On the corrected 683-top baseline (40 routes; 13 crossing pairs; 0 overlaps; 0 touchings), both directions of the 42 ↔ 831 experiment retained a proper crossing between the same route pair after Libavoid moved the crossing to another portion of the route. The experiment also increased total crossings to 18 or 22 respectively.

The next diagnostic compares two reservation scopes under the same geometry and routing parameters:
- `crossing-segment`: reserve only the segment participating in the baseline crossing (existing negative control).
- `full-interior-route`: reserve every interior orthogonal segment of the selected route, excluding only the first and last endpoint-adjacent stubs.

Each scope is tested in both directions. Acceptance requires the target route pair to have no proper crossing, no overlap, no touching, valid proxy attachment, orthogonality, no zero-length segments, and no collision with unrelated proxies or subsystem containers. Aggregate route-pair metrics must also be reported; eliminating the target pair while adding other conflicts is not sufficient. All runs are diagnostic only and do not establish full 2,404-edge routing.


### Endpoint-adjacent reservation bypass — finding and next test

The full-interior-route reservation experiment on exact HEAD `fff339ce2aa3837b1522d0601a6969f23c2caba1` did not eliminate the target 42 ↔ 831 crossing. Inspecting exact route point arrays shows why: Libavoid moved the conflict onto a first/last segment deliberately omitted from reservation obstacles to preserve proxy attachment.

The observed post-reroute target crossings are:
- reserve edge 42 / reroute 831: approximately (10432.73, 8007.58), on edge 42's final endpoint-adjacent segment;
- reserve edge 831 / reroute 42: approximately (11185.75, 5529.22), on edge 831's final endpoint-adjacent segment.

The next diagnostic extends reservation across every route segment while trimming only 10 units at each actual route endpoint. The 10-unit escape window is intended to preserve a short approach to the proxy while preventing a long endpoint-adjacent segment from becoming an unrestricted bypass. Both reservation directions are required. Acceptance still requires no target crossing, no new aggregate crossings/overlaps/touchings, exact proxy attachment, orthogonality, and obstacle clearance. This is diagnostic-only and does not establish full original-edge routing.


## Corridor-extended reservation barrier — 2026-12-06

The route-reservation helper now supports extending a selected orthogonal segment along its own axis by a finite non-negative distance. Extension changes only the obstacle endpoints; it does not change the original route, proxy positions, or route attachment points.

The controlled 42 ↔ 831 experiment uses the baseline crossing segments (edge 42 segment 3 and edge 831 segment 4) and tests 500-unit and 1,000-unit extensions in both reservation directions. The objective is to determine whether the rerouted edge is bypassing a finite reservation at its ends. The same 40-route baseline and Libavoid routing parameters are retained.

Acceptance is not inferred from removal of the target crossing alone. Inspect total crossing pairs, overlaps, touchings, endpoint attachment, orthogonality, zero-length segments, subsystem-container and unrelated-proxy obstruction, and route length/bends. The candidate must not introduce new conflicts or obstruct unrelated routes. This is diagnostic-only; exact-head CI and artifact inspection are pending. It is not a production routing policy.


## Corridor-barrier reservation measurements — 2026-12-06

The controlled 42 ↔ 831 experiment reproduces the accepted 40-route 683-top baseline (13 crossing pairs, 0 overlaps, 0 touchings). Extending edge 42's horizontal crossing segment by 1,000 units on both ends removes the target pair, but the complete route matrix rises to 16 crossing pairs (+3); the rerouted edge 831 gains 424.16 length units. Extensions of 500 units do not remove the target pair. Extending edge 831's vertical crossing segment by 500 or 1,000 units also leaves the target pair crossing, with 22 total crossing pairs. No candidate creates overlaps or touchings.

The 1,000-unit edge-42 barrier spans x≈7,315.13–11,432.73 at y≈7,014.25. It is not accepted: eliminating one crossing while introducing three others and a substantial detour is not a net geometry improvement. A follow-up tests 1,500- and 2,000-unit extensions in both directions. Larger obstacle geometry must be checked against unrelated proxies, subsystem containers, and route corridors before any candidate can be considered. This remains diagnostic-only; Stage A is open and Stage B remains blocked.


### Reservation barriers must preserve unrelated traffic

A post-run geometry check of the 1,000-unit horizontal edge-42 barrier found that the barrier intersects unaffected baseline routes 564 (segment 2) and 815 (segment 0). Thus the barrier is not a valid isolated obstacle: even though the rerouted edge 831 avoids it and the target 42 ↔ 831 crossing disappears, other existing routes would be obstructed. The candidate is rejected independently of its +3 aggregate crossing regression.

The reservation smoke now reports barrier collisions with unaffected baseline route segments, buffer-expanded subsystem containers, and outer proxies. A candidate is inadmissible if any such collision exists. The 1,500/2,000-unit extension variants are diagnostic only and must pass these side-effect checks in addition to route-pair metrics and attachment/orthogonality checks.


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


## Checkpoint follow-up and CI acceptance baseline — 2026-12-07

The direct stable-API checkpoint control reproduces the 40-route 683-top baseline (13 crossings, 0 overlaps, 0 touchings). Two closer edge-831 checkpoint placements at (10,450; 7,014.30) and (10,500; 7,014.30) both remove target pair 42 ↔ 831, but produce 16 and 17 total crossing pairs respectively. Each introduces new conflicts involving routes 34, 42, 831, 844, 1090, and (at x=10,500) 815; both also remove pair 564 ↔ 1090. Nine route geometries change in either case. Both are rejected; the checkpoint experiment now has five rejected placements and no production routing change.

The main CI `validate` corridor acceptance step previously used default settings, omitting edge 683 target → top and using the default nudging distance. It is now configured to match the measured baseline: crossing penalty 1000, ideal nudging distance 1.5, nudging on, original order, and edge 683 target → top. The legacy penalty-only and longest-first checks are retained as non-gating diagnostics so their expected failures do not skip downstream portal, 64-edge, or browser validation. This is a workflow-only correction, not a production routing policy.


## Exact-head PR retry and validation boundary — 2026-12-07

The retried PR validate job on HEAD c05babcc0d8547e089ad6acaecf35227278cf266 completed successfully (run [47790849614](https://github.com/brusvv/vt_sheets_filters/actions/runs/47790849614), job 146571637109). The main 40-route matrix passed structural validation with 13 crossing pairs, zero overlaps, and zero touchings. It covers 40 representative routes only; geometryAccepted=false and completeOriginalEdgeRouting=false remain explicit. This is not acceptance of the full 2,916-edge graph.

The portal Libavoid smoke and 64-edge routing smoke also completed successfully. The latter reports 64 sampled external routes plus 512 internal routes, zero endpoint attachment failures, zero non-finite routes, zero non-orthogonal segments, and zero node-obstruction pairs; it does not measure crossings and does not complete the original route inventory. Browser interaction tests reported 21 passed and one intentionally skipped full port-bridged compound ELK benchmark (CI time-budget exclusion).

The PR workflow's red conclusion is currently attributable to exploratory strict-geometry jobs for alternate nudging and endpoint-lane candidates, not to the required validate job. Those candidates remain diagnostic and rejected; they must not be interpreted as production regressions or promoted. The workflow is being adjusted to treat expected-negative exploratory candidate steps as non-gating while preserving their artifacts. The canonical 683-top baseline remains the measured 40-route comparison. Stage A stays open, Stage B blocked, and PR #21 Draft until full original-edge routing and its global geometry acceptance gates are demonstrated.


### PR/push separation for diagnostic routing experiments — 2026-12-07

The corridor lane, nudging, checkpoint, and local-reservation jobs are research/diagnostic comparisons, not PR acceptance gates. They now run only for branch push events. Pull-request validation retains the gating `validate` job (including the canonical 40-route matrix, portal Libavoid smoke, 64-edge sample, and browser suite) plus the separate Node unit-test workflow. On push, exploratory candidate steps keep `continue-on-error: true` and upload their artifacts, so expected-negative geometry candidates remain inspectable without turning a successful required PR validation into a red check. This is CI scheduling/status semantics only; it does not change routing code or acceptance criteria.


### Remove duplicate route-order experiment from the PR gate — 2026-12-07

The exact-head PR run showed that the main `validate` job still executed the longest-first matrix after its required checks, even though a dedicated `corridor-targeted-lane-separation-683-top-longest-first` diagnostic job already exists. The redundant longest-first execution and its duplicate artifact upload have therefore been removed from the PR `validate` job. The dedicated push-only diagnostic job remains the source of that experiment and its artifact. The strict canonical 683-top matrix remains the acceptance baseline; the crossing-penalty-only comparison remains non-gating. This shortens PR feedback without weakening required validation or changing routing behavior.


## Exact-head PR CI verification — 2026-12-07

At branch HEAD `035c198cc76f799c79db9f7e11d29fbb8d5c90e8`, both required PR workflows completed successfully: [Interactive Graph validate](https://github.com/brusvv/vt_sheets_filters/actions/runs/47808774331) and [Node unit tests](https://github.com/brusvv/vt_sheets_filters/actions/runs/47808774162). The 40-route canonical corridor matrix passed structural validation (13 crossings, 0 overlaps, 0 touchings). Portal Libavoid validation passed with no wall obstructions or proxy attachment failures. The 64-edge smoke reported no endpoint attachment failures, non-finite routes, non-orthogonal segments, or node-obstruction pairs; its 64 external routes are a sample, crossings are not measured, and the full external route inventory is incomplete. Browser tests passed 21 cases with one full port-bridged compound ELK benchmark intentionally skipped for CI time budget. Node/Mermaid validation passed. Push-only exploratory corridor jobs were skipped on the PR event by design.

These results validate the CI harness and diagnostic fixtures, not the complete graph geometry. Only 40 of 2,916 original edges are covered by the canonical matrix; `geometryAccepted=false` and `completeOriginalEdgeRouting=false` remain mandatory status flags. Do not mark Stage A complete or unblock Stage B. PR #21 remains Draft; no production routing behavior changed.


## Balanced corridor sample expansion and runtime checkpoint — 2026-12-07

The representative corridor matrix supports an exact `--max-external-edges=N` limit. Selection is deterministic and round-robin across all directed subsystem/type bundles: the first pass selects one edge from each bundle, then subsequent passes deepen bundle coverage in stable order. The requested limit must be at least the number of bundles, ensuring every directed bundle remains represented. Existing `--per-bundle` behavior remains available and mutually exclusive with the exact-limit selector.

The 40-edge canonical matrix routes in 217,298 ms and reports 13 crossing pairs, zero overlaps/touchings, and no structural or obstacle issues. Its scope remains diagnostic only (40 of 2,916 original edges; `geometryAccepted=false`).

The first 100-edge run used the same canonical parameters, all 4,808 outer proxies and subsystem containers as obstacles, and one Libavoid transaction. GitHub Actions cancelled it at the configured 45-minute timeout. The smoke did not write its JSON output before cancellation, and the upload step confirmed that no artifact file existed. Therefore there are no 100-edge route or geometry metrics to assess; do not describe this as a geometry rejection or success.

The next controlled push-only run is reduced to 64 external edges. Round-robin selection retains all 40 bundles and adds a second representative to 24 bundles. It uses the same canonical routing parameters and full obstacle inventory, with a 45-minute ceiling. Inspect the 64-edge runtime and geometry before attempting 100 again or expanding to 512. The 100-edge selector and its unit coverage remain available; only the scheduled diagnostic job is reduced.

The separate manual `interactive-graph-full-routing.yml` workflow exercises a direct node-to-node two-level Libavoid benchmark. It does not yet validate the portal-bridged path assembly (node stub → inner proxy → portal connector → outer proxy → global corridor → target-side assembly), so it is not evidence that Stage G is complete.


## Incremental 41-edge sample and controlled scaling follow-up — 2026-12-07

The 41-edge round-robin sample selected all 40 directed subsystem/type bundles and added original edge index 2274 (`bootstrap → member-expression`, `MEMBER_CALL`). Its route validation passed with 13 crossing pairs, zero overlaps, zero touchings, and no structural or obstacle issues. It remains diagnostic-only; it does not establish `geometryAccepted` or complete original-edge routing.

A point-by-point comparison with the 40-edge artifact from the same workflow run found 39 unchanged baseline routes. Only original edge 2273, the adjacent `bootstrap → member-expression` `MEMBER_CALL`, shifted its shared horizontal segment by 1.5 units (route length +3.0). The additional route did not increase the aggregate crossing count or introduce overlaps/touchings.

The 41-edge job's wall time (309,306 ms) cannot be compared directly with the concurrent 40-edge job (207,489 ms), because both ran while many other Libavoid research jobs were active. The 64-edge result from the same run failed global route-pair validation (71 crossing pairs, 46 overlaps; 35 of the 40 baseline route geometries changed). Treat the 64-edge sample as rejected, not as evidence for increasing the timeout or proceeding to larger samples.

The next controlled experiment runs 40, 41, and 48 samples sequentially on one runner with the same canonical parameters, obstacle inventory, and validation logic. This is intended to separate genuine Libavoid scaling/reflow behavior from CI contention. Legacy research jobs are opt-in via `[routing-research]`; the sequential series is opt-in via `[routing-series]` and runs after the required validation job. No production routing behavior or acceptance threshold is changed.


### Sequential corridor scaling evidence — 2026-12-07

A same-runner sequential series (40 → 41 → 48) completed in push run [47864709491](https://github.com/brusvv/vt_sheets_filters/actions/runs/47864709491), artifact [16083385749](https://github.com/brusvv/vt_sheets_filters/actions/runs/47864709491/artifacts/16083385749). Parameters and obstacle inventory were held constant; each sample was routed in one Libavoid transaction.

| External routes | Runtime | Crossings | Overlaps | Touchings |
|---:|---:|---:|---:|---:|
| 40 | 282,977 ms | 13 | 0 | 0 |
| 41 | 301,645 ms | 13 | 0 | 0 |
| 48 | 677,399 ms | 31 | 16 | 0 |

The 41-edge addition changes one of 40 common route geometries. At 48 routes, 24 of 41 common routes change, seven routes are added, and 16 overlap pairs appear. The overlap set includes several long co-linear segments around y≈5392.8, especially among edges 141, 142, 684 and 1090, 1091, 2899. The 48-edge run is therefore rejected. The near-2.39x runtime versus the 40-route control also makes a blind increase to 56/64 unjustified.

The 40-edge matrix remains a representative diagnostic only: it is not complete original-edge routing, and its remaining 13 crossings are not zero. Neither it nor the clean 41-edge result closes Stage A. The outstanding Stage A acceptance items remain outer proxy placement/corridor clearance between adjacent subsystem containers and actual global route-segment validation inside assigned corridors. Stage B remains blocked; PR #21 remains Draft. No production routing behavior is changed by this experiment.


### 48-edge conflict isolation evidence — 2026-12-07

Run [47888155481](https://github.com/brusvv/vt_sheets_filters/actions/runs/47888155481), artifact [16094115641](https://github.com/brusvv/vt_sheets_filters/actions/runs/47888155481/artifacts/16094115641), tested route order and one endpoint-side change against the same 48-edge sample.

| Variant | Crossings | Overlaps | Touchings |
|---|---:|---:|---:|
| Baseline 48 | 31 | 16 | 0 |
| Longest-first | 31 | 16 | 0 |
| Edge 1091 target moved to top | 24 | 12 | 0 |

Longest-first does not improve the overlap set. Moving edge 1091 target to the top removes its long overlap with edge 1090 and reduces the number of overlap pairs from 16 to 12, but creates a substantial detour (route length 17,789.75 versus 12,397). The sample still fails geometry acceptance. Proxy placement and attachment checks remain clean.

The outstanding congestion includes the core→config routes 141/142/684, the sorting/filtering routes around 1090/1091/2899, and several independent route pairs/groups in the 5798.96 and 8013.3 corridors. Follow-up tests isolate target-side changes for 141, 142, and 684 individually. These are diagnostic experiments only; production routing behavior remains unchanged.


### Exact-head sequential and endpoint-isolation results — 2026-12-08

The exact-head push run [47924588484](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484) passed full validation, including Chromium/browser interaction tests, and completed the sequential 40/41/48 series plus both 48-edge isolation jobs. Artifacts: [series 16109456882](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484/artifacts/16109456882), [endpoint isolation 16109601360](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484/artifacts/16109601360), [core-config isolation 16107789926](https://github.com/brusvv/vt_sheets_filters/actions/runs/47924588484/artifacts/16107789926).

| Sample / variant | Runtime | Crossings | Overlaps | Touchings |
|---|---:|---:|---:|---:|
| 40, sequential control | 206,289 ms | 13 | 0 | 0 |
| 41, incremental | 222,721 ms | 13 | 0 | 0 |
| 48, baseline | 493,899 ms | 31 | 16 | 0 |
| 48, longest-first | 526,637 ms | 31 | 16 | 0 |
| 48, edge 1091 target top | 369,121 ms | 24 | 12 | 0 |
| 48, edge 141 target top | 441,794 ms | 32 | 15 | 0 |
| 48, edge 142 target top | 445,424 ms | 32 | 15 | 0 |
| 48, edge 684 target top | 464,927 ms | 32 | 15 | 0 |

All six 48-edge variants pass the non-pair structural checks: no boundary or outward-face attachment failures, non-finite or non-orthogonal routes, zero-length segments, subsystem-container obstruction pairs, or unrelated-proxy obstruction pairs. Their geometry validation still fails exclusively on route overlaps. The best current variant is edge 1091 target → top (24 crossings, 12 overlaps); longest-first is identical to baseline. Moving any one of 141/142/684 target sides to top leaves 15 overlaps and increases crossings to 32. These variants redistribute the core→config overlap group rather than eliminate it.

The sequential 48-edge baseline remains rejected. Do not treat successful workflow/job completion as geometry acceptance: routing commands are diagnostic and artifacts must be checked for `validation.passed`. No production routing behavior or acceptance threshold changed.


### Grouped core→config target-side allocation experiment — 2026-12-08

Following the single-edge isolation tests, a grouped 48-edge diagnostic was added in workflow commit `b617acf8647afa8f8532b015af84001c5ee53744`. It preserves the same routing parameters and assigns distinct target sides to the four core→config routes: 683 top, 141 bottom, 142 right, 684 left. The purpose is to test the entire conflict group as one allocation unit, avoiding the repeated top-side endpoint used in the one-at-a-time experiments.

Workflow run: [47955637764](https://github.com/brusvv/vt_sheets_filters/actions/runs/47955637764). At the time this note was written, validation was queued and no grouped-experiment artifact was available. The result remains pending; successful job completion alone is not geometry acceptance. Require `validation.passed=true`, zero route overlaps, and clean structural checks before considering the variant accepted. No production routing behavior or acceptance threshold changed.
