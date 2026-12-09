

### Final grouped core→config four-side allocation result — 2026-12-09

Exact tested HEAD: `8f8283f1a6cc20d498542b7dc718a2c84d049a47`. The first attempt exceeded the 45-minute job timeout without producing an artifact; the workflow-only follow-up raised this diagnostic job timeout to 90 minutes. The rerun completed and uploaded [artifact 16264655198](https://github.com/brusvv/vt_sheets_filters/actions/runs/48255648820/artifacts/16264655198).

The actual allocation was:
- edge 683 → target top;
- edge 141 → target bottom;
- edge 142 → target right;
- edge 684 stayed on its original left side (no lane-move was applied to it).

The 48-route diagnostic result:

| Metric | Result |
|---|---:|
| Candidate route pairs | 213 |
| Candidate segment pairs | 898 |
| Crossing pairs | 60 |
| Overlap pairs | 20 |
| Touching pairs | 0 |
| Total route length | 280,608.36 |
| Average route length | 5,846.01 |
| Segments / average bends | 240 / 4.00 |
| Runtime | 2,156,388 ms |
| Boundary / outward-face attachment failures | 0 / 0 |
| Non-finite / non-orthogonal / zero-length routes | 0 / 0 / 0 |
| Subsystem-container / unrelated-proxy obstruction pairs | 0 / 0 |

The result failed validation with `overlapping route pairs: 20`. This is worse than the 48-edge baseline (16 overlaps) and the best previously tested single-endpoint move (12 overlaps for edge 1091 target → top). The grouped core→config allocation therefore does not resolve the congestion hypothesis. Structural attachment and obstacle checks remain clean; the blocker is route-pair geometry.

The exact-head Node workflow [48255648759](https://github.com/brusvv/vt_sheets_filters/actions/runs/48255648759) and interactive graph workflow [48255648820](https://github.com/brusvv/vt_sheets_filters/actions/runs/48255648820) completed successfully. The grouped diagnostic job completed successfully as a workflow, but its JSON explicitly reports `validation.passed=false`; do not conflate job success with geometry acceptance.

**Decision:** close this bounded 48-edge side-allocation experiment series without accepting Stage A. Do not add more ad-hoc Libavoid lane permutations or modify production routing. Keep Stage B blocked and PR #21 Draft. Return effort to the VT Sheets Filters product backlog; retain the graph as a generated navigation/diagnostic aid.
