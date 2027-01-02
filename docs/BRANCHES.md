# Branch registry

**Repository:** `brusvv/vt_sheets_filters`  
**Last reviewed:** 2026-12-01  
**Purpose:** one place to understand why each long-lived or recently created branch exists, what it contains, and which PR or acceptance gate owns it.

## Development policy

See [DEVELOPMENT_RULES.md](DEVELOPMENT_RULES.md) for branch creation, provenance, PR, evidence and audit rules. The policy below records this repository's current branch topology.

## Current working direction

`beta-2` is the current integration / acceptance branch.

- Created from `feat/energy-mask-r5-2` after PRs #3–#6 were merged into that branch.
- It contains R5.2 plus the accepted Energy-model, Rank Scroller, dirty-marker, and `getRank` test improvements.
- It is a development and validation branch, not a production release.
- Keep Energy Mask disabled. Do not deploy or enable it until R5.2 live acceptance is complete.
- New related work should normally branch from `beta-2`, not create another branch directly from the older R5.2 base.
- Create a short-lived branch only for an isolated change; merge it back into `beta-2` and record the PR here.
- Important lineage rule: `beta-2` is downstream from the current PR #2 head. Changes made only on `beta-2` do **not** automatically appear in PR #2. Before final R5.2 acceptance, merge the accepted `beta-2` delta back into `feat/energy-mask-r5-2` through a reviewed PR, then rerun CI on the updated PR #2 head.

## Active branches

| Branch | Current role | PR / destination | Status and notes |
|---|---|---|---|
| `main` | Repository default branch | Default | Current default branch. Not the active R5.2 integration base. |
| `chore/organize-repository` | Repository organization baseline | PR #1 base | Keep while PR #1 is open; it is the base of the Visible Sort Transfer work. |
| `feat/energy-mask-r5-1` | R5.1 baseline | PR #2 base | Parent baseline for R5.2. |
| `feat/energy-mask-r5-2` | R5.2 implementation branch | PR #2 → `feat/energy-mask-r5-1` | Contains Intermediate Energy Mask. PR #2 remains Draft pending live acceptance. PRs #3–#6 have been merged into this branch. |
| `beta-2` | **Current integration / acceptance branch** | Future work and short-lived PRs target this branch | Created from the updated R5.2 head after PRs #3–#6. Use for the next test and hardening cycle. |
| `fix/rank-scroller-next-rank-window` | Rank Scroller next-threshold window semantics, input/visibility hardening, and folder-level subsystem audit documentation | PR #17 → `beta-2` | Draft; implementation CI 230/230 passed at `96fe87c` (run `46220034822`); subsystem-documentation CI 254/254 passed at `4278014` (run `46616722927`). Later commits only refined Markdown inventories and the source-tree index; runtime source was unchanged. Live workbook acceptance remains required. This is the prerequisite branch for stacked PR #18. |
| `fix/dots-filter-rank-scroller-refresh` | Dots Filter → Rank Scroller refresh + GitHub Updater integration | PR #18 → `fix/rank-scroller-next-rank-window` | Draft; CI 250/250 passed at `e7bac6a` (run `46337032170`, #173). Stacked on PR #17; do not merge before #17. After #17 is merged into `beta-2`, retarget #18 to `beta-2`. Live Google Sheets acceptance remains required. |
| `feat/visible-sort-transfer` | Independent Visible Sort Transfer feature | PR #1 → `chore/organize-repository` | Separate feature line. Feature flag remains disabled; live disposable-workbook integration test has not been run. |
| `docs/audit-standard-v1` | Documentation-only line | No PR currently | Holds audit standard, setup guide, roadmap, and Energy formula migration guide. It is not a code integration base. |

## Merged short-lived branches

These branches supplied isolated changes that are now merged into the active R5.2 development line (`feat/energy-mask-r5-2` or `beta-2`), as recorded in the table. Their PRs remain the permanent review/history records.

| Branch | PR | Merged change | CI at merged head |
|---|---:|---|---|
| `fix/energy-model-empty-subgroups` | #3 | Energy test model now keeps empty required subgroups at zero and does not omit them from HARMEAN; regression tests added. | 187/187 passed |
| `test/rank-scroller-calculator-boundaries` | #4 | Boundary and window-clamping tests for Rank Scroller using the workbook's saved thresholds for all three levels. | 193/193 passed |
| `fix/rank-scroller-dirty-race` | #5 | Dirty-marker writes now use the same ScriptLock as Rank Scroller commits; deterministic race regression test added. | 187/187 passed |
| `test/getrank-boundaries` | #6 | Boundary tests for `getRank` across Novice, Intermediate, and Advanced. | 197/197 passed |
| `fix/energy-mask-unknown-status` | #7 | Unknown/corrupt Energy Mask status now blocks ManualState Save; inactive non-disabled finish guards report `ok: false`. | 211/211 passed |
| `fix/manual-state-save-rollback` | #8 | ManualState metadata, key-list, and tail-clear failures now attempt best-effort restoration; uncertain outcomes covered by tests. | 213/213 passed |
| `fix/energy-mask-schema-trust` | #9 | Status is trusted only after read-only validation of schema version and expected header; a completely empty block remains uninitialized. | 214/214 passed |
| `fix/energy-mask-partial-result` | #10 | `applyFilters` and filter-operation wrappers propagate `PARTIAL_SUCCESS` when mask synchronization fails. | 214/214 passed |
| `fix/energy-mask-failure-atomicity` | #11 | Pre-invalidate before filter mutations; publish `OK` only after values and tail cleanup; injected failures keep stale masks untrusted. | 216/216 passed |
| `fix/manual-save-mask-partial-result` | #12 | Preserve numeric ManualState Save result while warning when the derived Energy Mask remains stale or cannot be refreshed. | 217/217 passed |
| `fix/manual-state-rollback-warning` | #13 | Report rollback-step failures in the thrown error when best-effort ManualState restoration is incomplete. | 218/218 passed |

## Branch cleanup

The following short-lived branches point to changes already merged into the active development line and may be deleted after local checkouts no longer need them:

- `fix/energy-model-empty-subgroups` (PR #3)
- `test/rank-scroller-calculator-boundaries` (PR #4)
- `fix/rank-scroller-dirty-race` (PR #5)
- `test/getrank-boundaries` (PR #6)
- `fix/energy-mask-unknown-status` (PR #7)
- `fix/manual-state-save-rollback` (PR #8)
- `fix/energy-mask-schema-trust` (PR #9)
- `fix/energy-mask-partial-result` (PR #10)
- `fix/energy-mask-failure-atomicity` (PR #11)
- `fix/manual-save-mask-partial-result` (PR #12)
- `fix/manual-state-rollback-warning` (PR #13)
- `fix/manualstate-duplicate-physical-resolution` (PR #16)

Closed without merge; deletion candidates after local checkout cleanup:

- `fix/energy-mask-schema-invalidation-gate` (PR #14; rejected behavior)
- `test/manualstate-duplicate-row-mapping` (PR #15; defect reproducer carried into PR #16)

Retain `main`, `beta-2`, `chore/organize-repository`, `feat/energy-mask-r5-1`, `feat/energy-mask-r5-2`, `feat/visible-sort-transfer`, and `docs/audit-standard-v1` for their current roles.

## Pull request register

| PR | Title / scope | Base | Current status | Decision |
|---:|---|---|---|---|
| #1 | Staged Visible Sort Transfer | `chore/organize-repository` | Open, Draft | Keep separate. Do not merge until the disposable Google Sheets integration test passes. |
| #2 | R5.2 Intermediate Energy Mask | `feat/energy-mask-r5-1` | Open, Draft | Keep separate. Static review and Node CI are not enough; finish live Sheets acceptance and fault-injection checks before approval. |
| #3 | Energy model empty-subgroup semantics | `feat/energy-mask-r5-2` | Merged | Accepted into R5.2 branch. |
| #4 | Rank Scroller calculator boundaries | `feat/energy-mask-r5-2` | Merged | Accepted into R5.2 branch. |
| #5 | Rank Scroller dirty-marker race | `feat/energy-mask-r5-2` | Merged | Accepted into R5.2 branch. Live Apps Script concurrency acceptance remains separate. |
| #6 | `getRank` Energy boundaries | `feat/energy-mask-r5-2` | Merged | Accepted into R5.2 branch. |
| #7 | Unknown Energy Mask status / ManualState Save guard | `beta-2` | Merged | Accepted into beta-2 hardening line; live Sheets acceptance remains separate. |
| #8 | ManualState partial-write rollback | `beta-2` | Merged | Best-effort restore after uncertain metadata/key/tail writes; not a durable journal or live acceptance. |
| #9 | Energy Mask schema/status trust | `beta-2` | Merged | Old `OK` is not trusted when schema version/header does not match. |
| #10 | Partial filter result propagation | `beta-2` | Merged | Filter operations surface `PARTIAL_SUCCESS` when derived mask sync fails. |
| #11 | Energy Mask fail-closed publication | `beta-2` | Merged | `STALE` is set before mutations; `OK` is published only after tail cleanup; a failed status write / missing state sheet blocks filter changes, while incompatible schema keeps mask consumption untrusted and filtering can report partial success. |
| #12 | ManualState / Energy Mask partial result | `beta-2` | Merged | ManualState Save retains its numeric result but now warns if Energy Mask refresh did not succeed. |
| #13 | ManualState rollback failure reporting | `beta-2` | Merged | Incomplete best-effort rollback now appears in the thrown error; this is not a durable transaction. |
| #14 | Strict schema-invalidation gate (rejected) | `beta-2` | Closed, not merged | Rejected because it blocked ordinary filtering on schema mismatch; consumer-side schema validation is the correct boundary before Energy Mask formula integration. |
| #15 | ManualState duplicate-row reproducer | `beta-2` | Closed, not merged | Test reproduced physical row identity drift with duplicate C:L keys; regression was carried into PR #16. |
| #16 | ManualState physical duplicate-row resolution | `beta-2` | Merged | Energy Mask-enabled, AutoSort-disabled path now resolves physical rows; unresolved mappings leave mask STALE and return PARTIAL_SUCCESS. |
| #17 | Rank Scroller next-threshold window + subsystem audit documentation | `beta-2` | Open, Draft | Stacked prerequisite for PR #18. Runtime implementation CI 230/230 passed; documentation follow-up CI 254/254 passed. Subsequent commits only refined Markdown documentation. No workbook formulas or production spreadsheet were changed. Live workbook acceptance remains required. |
| #18 | Refresh Rank Scroller after Dots Filter changes | `fix/rank-scroller-next-rank-window` | Open, Draft | Stacked on PR #17. Node CI 250/250 passed; live Google Sheets acceptance remains required. Merge #17 first, then retarget #18 to `beta-2`. |

## Branching rules from now on

1. `main` is the repository default; do not use it as a shortcut for unfinished R5.2 work.
2. `feat/energy-mask-r5-1` and `feat/energy-mask-r5-2` preserve the staged R5 history and PR #2 lineage.
3. `beta-2` is the active integration line for the next round of hardening and acceptance.
4. For one isolated fix, create one short-lived branch from `beta-2`, open a PR back to `beta-2`, run CI, merge, then mark the branch as merged here.
5. Do not create multiple branches for adjacent changes that can be reviewed as one coherent unit.
6. Do not merge R5.2 or Visible Sort Transfer into `main` merely because Node CI passes.
7. A successful Node test suite does not replace live Google Sheets validation.
8. Keep feature flags disabled in the working deployment until their explicit acceptance gates pass.
9. Record CI runs and live acceptance separately in `docs/TEST_LOG.md`; do not create a separate permanent logging branch.

## Acceptance gates

### R5.2 / Energy Mask
- Validate on a disposable Google Sheets copy.
- Verify FilterState, ManualState, Energy Mask schema/status, and retry/recovery behavior.
- Run failure injection for unknown status, old valid OK mask plus schema mismatch, ManualState metadata/key/tail writes, and Energy Mask tail clear.
- Verify the three-level formula integration separately; current workbook formulas do not yet consume Energy Mask.
- Verify Rank Scroller only consumes Energy after the intended freshness contract is established.
- Keep `energyMask.enabled = false` and `sheets = []` until accepted.
- Record each automated run and each live workbook session in `docs/TEST_LOG.md`, including commit SHA and exact scope.

### Visible Sort Transfer
- Run the live disposable-workbook test with Advanced Sheets service enabled.
- Verify staging, full C:L fidelity, visibility revalidation, post-write verification, and recovery from uncertain writes.
- Keep `visibleSortTransferEnabled = false` until accepted.

## Change log

| Date | Change |
|---|---|
| 2026-11-29 | Created `beta-2` from updated R5.2 head; registered active branches and PRs #1–#6; recorded merged PRs #3–#6 and their CI results; linked this registry from README. |
| 2026-11-29 | Merged PR #7 into `beta-2`: unknown Energy Mask status blocks ManualState Save; inactive finish guards no longer report false success; Node CI 211/211. |
| 2026-11-29 | Merged PR #8 into `beta-2`: ManualState Save now attempts rollback after uncertain metadata, key-list, and tail-clear writes; Node CI 213/213. |
| 2026-11-29 | Merged PR #9: schema version/header are validated before trusting Energy Mask status; Node CI 214/214. |
| 2026-11-29 | Merged PR #10: `applyFilters` and operation wrappers propagate partial filter/mask-sync results; Node CI 214/214. |
| 2026-11-29 | Merged PR #11: Energy Mask publication is fail-closed and `applyFilters` pre-invalidates before changing source state; Node CI 216/216. |
| 2026-11-29 | Merged PR #12: ManualState Save now surfaces a warning when the Energy Mask refresh fails or remains stale; Node CI 217/217. |
| 2026-11-29 | Merged PR #13: ManualState now reports rollback-step failures when best-effort restoration is incomplete; Node CI 218/218. |
| 2026-11-29 | Added `docs/TEST_LOG.md` for CI and live acceptance evidence; recorded merged short-lived branches as cleanup candidates. |
| 2026-12-01 | Added folder-level subsystem audit READMEs and refreshed the root source tree; CI 254/254 at documentation commit `4278014`. Follow-up commits refined documentation inventories only. |
| 2026-11-29 | Audited Rank Scroller's Energy input: it currently reads M2/thresholds without a mask freshness gate; documented the future gate in `docs/TEST_LOG.md` because current formulas do not yet consume Energy Mask. |
