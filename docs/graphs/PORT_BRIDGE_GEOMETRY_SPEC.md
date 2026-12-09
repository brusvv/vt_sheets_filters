

### Grouped core→config four-side allocation: exact-head result — 2026-12-09

Tested on HEAD `8f8283f1a6cc20d498542b7dc718a2c84d049a47`, with the 48-edge inventory, crossing penalty 1000, ideal nudging distance 1.5, nudging enabled, and original route order. The target-side assignments were edge 683 → top, edge 141 → bottom, edge 142 → right; edge 684 remained on its original left side. No lane move was applied to edge 684.

Artifact: [16264655198](https://github.com/brusvv/vt_sheets_filters/actions/runs/48255648820/artifacts/16264655198).

The JSON reports 60 crossing pairs, 20 overlap pairs, and zero touching pairs. It reports zero boundary/outward-face attachment failures, zero non-finite/non-orthogonal/zero-length route defects, and zero subsystem-container or unrelated-proxy obstruction pairs. Runtime was 2,156,388 ms. Validation failed with `overlapping route pairs: 20`; therefore `geometryAccepted=false`.

This grouped allocation is not accepted. Its 20 overlaps are worse than the 16-overlap 48-edge baseline and the best prior single-edge variant (12 overlaps). The diagnostic does not justify further ad-hoc side permutations or a production router change. Stage A remains open, Stage B remains blocked, and the experiment series is paused. Workflow success is not geometry acceptance.
