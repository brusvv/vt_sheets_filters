# Local route reservation follow-up — 2026-12-06

**Branch:** `feat/interactive-project-graph`  
**Tested HEAD:** `cc0392a7fd32032163aa62aa22880792c1907dfc`  
**Workflow artifact:** [two-level-local-route-reservation-42-831](https://github.com/brusvv/vt_sheets_filters/actions/runs/47680794672/artifacts/16000993681)

## Controlled baseline

The smoke reproduces the accepted 40-route, 683-top diagnostic baseline with the same route inventory and Libavoid parameters:

| Metric | Baseline |
|---|---:|
| Selected routes / covered bundles | 40 / 40 |
| Candidate route pairs | 127 |
| Candidate segment pairs | 528 |
| Crossing pairs | 13 |
| Overlap pairs | 0 |
| Touching pairs | 0 |

The target baseline crossing is edge **42 ↔ 831**, at the filtering/performance and scenarios/config corridor intersection.

## Reservation comparison

All six variants retain the target crossing. The table reports aggregate route-pair metrics after rerouting; deltas are relative to the 13-crossing baseline.

| Variant | Crossing pairs | New crossings | Overlaps | Touchings | Route length delta | Bend delta |
|---|---:|---:|---:|---:|---:|---:|
| Reserve crossing segment of 42; reroute 831 | 18 | +5 | 0 | 0 | -71.80 | -4 |
| Reserve crossing segment of 831; reroute 42 | 22 | +9 | 0 | 0 | 0 | -2 |
| Reserve all interior segments of 42; reroute 831 | 18 | +5 | 0 | 0 | -71.80 | -4 |
| Reserve all interior segments of 831; reroute 42 | 16 | +3 | 0 | 0 | +1,508.04 | 0 |
| Reserve all segments of 42, trim 10-unit endpoint escapes; reroute 831 | 18 | +5 | 0 | 0 | -71.80 | -4 |
| Reserve all segments of 831, trim 10-unit endpoint escapes; reroute 42 | 24 | +11 | 0 | 0 | +2,808.15 | 0 |

The endpoint-trimmed cases reserve five segments for edge 42 and seven for edge 831. The target pair still crosses in both directions. No candidate improves the total crossing count; the 831-reservation direction materially worsens it.

## Decision

Reject route-as-obstacle reservation in its current form for this 42 ↔ 831 fixture. The earlier coordinate diagnosis was correct that conflicts could escape onto unreserved endpoint-adjacent segments, but extending reservations to those segments while leaving 10-unit proxy escape windows does not solve the conflict. It either reproduces the prior detour or increases route length and crossings.

Do not promote this helper or its reservation policy into production. Keep the experiment diagnostic-only. A useful next experiment must change the geometry/transaction model rather than merely extending the same obstacle reservation; it should retain the 40-route inventory and compare exact route-pair diffs, endpoint attachment, orthogonality, obstacle clearance, and route length.

## Exact-head CI

- Node push [47680794673](https://github.com/brusvv/vt_sheets_filters/actions/runs/47680794673): **success**. Unit tests, AST inventory, deterministic graph generation, Mermaid validation, regression baseline, and graph diagnostics all passed.
- Node PR [47680800456](https://github.com/brusvv/vt_sheets_filters/actions/runs/47680800456): **success**.
- Interactive graph push [47680794672](https://github.com/brusvv/vt_sheets_filters/actions/runs/47680794672): **failure** at the existing representative corridor matrix acceptance gates. The dedicated `corridor-local-route-reservation` job succeeded and uploaded the artifact above. The main validation still fails in the 40-route corridor matrix, crossing-penalty-only matrix, and longest-first matrix because their existing overlap acceptance criteria are not met; the 683-top baseline route matrix still reports 13 overlaps in that combined-nudging configuration.
- Interactive graph PR [47680800442](https://github.com/brusvv/vt_sheets_filters/actions/runs/47680800442): **failure** at the same corridor-matrix acceptance gates.

This is not a full-graph route acceptance result. `completeOriginalEdgeRouting=false` remains in the smoke. Stage A remains open, Stage B remains blocked, and PR #21 remains Draft.

No production renderer, allocator, graph generator, Apps Script runtime, or production routing pipeline was modified by this experiment.
