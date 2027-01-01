# Architecture graph query CLI

The graph query CLI gives coding agents bounded, machine-readable access to the generated dependency graph. It reads `analysis/graph.json` only and never executes project sources. Apps Script `.gs` symbols and relations are AST-linked; JavaScript, configuration, test, and documentation files are currently inventory-only and searchable by path.

## Commands

Run from the repository root:

```sh
npm run graph:query -- search applyFilters
npm run graph:query -- callers fn:applyFilters
npm run graph:query -- callees fn:applyFilters
npm run graph:query -- file filtering/filters.gs
npm run graph:query -- impact fn:applyFilters --depth 4
npm run graph:query -- context fn:applyFilters --mode summary
npm run graph:query -- context fn:applyFilters --mode full --depth 4 --limit 50
npm run graph:query -- path fn:applyFilters fn:buildFilterVisibility_
npm run graph:query -- cycles
```

All commands return JSON by default. Use `--format text` for a compact human-readable rendering.

## Selectors

A selector may be an exact graph node ID or a unique node label. If a label matches multiple nodes, the CLI fails with candidate IDs instead of choosing one arbitrarily. Use `search` first to discover stable IDs.

## Output and safety bounds

- `--limit N`: 1–200 returned items (default 30).
- `--depth N`: impact traversal depth 0–8 (default 3).
- `--all-relations`: opt into relations beyond proven CALL/CALLBACK for connection/path exploration.
- `--mode summary|full`: choose compact or expanded agent context for the `context` command.
- JSON output includes stable node IDs, relation types, source paths and positions, confidence, and resolution metadata where available.
- `search` also returns inventory-only project files as `PROJECT_FILE` nodes with `sourceKind` and `analysisStatus: inventory-only`. These nodes do not imply dependency edges.
- `file <path>` returns inventory-only file nodes even when no AST relations exist for that path.
- Truncated outputs include totals and a `truncated` indicator.

## Relation semantics

- `callers` and `callees` default to proven `CALL` and `CALLBACK` relations. A `CALL` must have `static-identifier` or `static-local-binding` confidence. A `CALLBACK` must have `static-registration` confidence, must not be explicitly unresolved, and must target a known function/global symbol.
- `impact` walks reverse proven `CALL`/`CALLBACK` dependencies. Each dependent carries an ordered source-evidence path back to the selected target.
- `impact.resources` reports explicit `READS`/`WRITES` relations from the target and discovered dependents, including the owning symbol and evidence.
- `impact.fileConfig` reports `CONFIG` relations attached to the source files of impacted symbols. These are file-level dependencies, not proof that every symbol in that file reads the setting.
- `impact.testHints` reports incoming `TESTS` relations, preserving their confidence/evidence kind. A name-mention hint is not coverage proof.
- `impact.uncertain` lists outgoing `DYNAMIC` sites, unresolved `MEMBER_CALL` expressions, and callback registrations that do not meet the proven-callback criteria. These are review leads, not proven dependencies.
- Each impact collection is independently bounded by `--limit`; totals and truncation flags are returned for each collection/layer.
- `path` defaults to directed proven `CALL`/`CALLBACK` relations. `--all-relations` can include inventory-only and data/config relations; such a path must not be interpreted as a proven runtime call chain.
- `cycles` reports strongly connected components formed by proven `CALL` edges only.
- `file` reports edges whose recorded source site is in that exact repository-relative path.

The absence of a path or edge is not proof of independence. Dynamic calls, unresolved member targets, runtime-generated names, external spreadsheet formulas, and incomplete test evidence remain limitations of the underlying analyzer.

## Impact classification

`impact` also returns `classification` with four sections. The older fields (`layers`, `resources`, `fileConfig`, `uncertain`, …) are unchanged and still count only proven `CALL`/`CALLBACK` dependents.

| Section | Meaning |
|---|---|
| `proven` | Every relation on the path is a static fact: proven `CALL`, static `CALLBACK` registration, or a `CONFIG` member path (file-level). |
| `contract` | The path relies on a curated `READS`/`WRITES` data contract. |
| `potential` | The path crosses a link whose target or data flow is unknown. Review lead, not a dependency. |
| `excluded` | Relations pointing at proven nodes that are not used as evidence. |

A path takes the category of its weakest relation. Each finding has `source` (the selected node), `affected`, `relation`, `confidence`, `direction`, `depth`, `path` (ordered from the affected node to the source), `evidence` and `reason`. One node can have several findings: one per independent evidence edge.

### Propagation rules

| Relation | Rule when the source node changes | Category |
|---|---|---|
| `CALL` (`static-identifier`, `static-local-binding`) | callee → callers, transitively | proven |
| `CALL` without such confidence | none | excluded |
| `CALLBACK` (`static-registration`, resolved) | handler → registration entry; not a code call | proven |
| `CALLBACK` unresolved or dynamic | none | excluded; potential when the source registers it |
| `CONFIG` | config key → file that references it; stops there | proven, file-level |
| `WRITES` (contract) | writer → readers of the same resource, then their proven callers | contract for the source; potential for writes made by its dependents |
| `READS` (contract) | never reaches writers. A resource node reaches its readers and writers | contract |
| `DYNAMIC` | source → its dynamic site; a dynamic site → its owner | potential |
| `MEMBER_CALL` unresolved | source → member expression; a member node → its callers | potential |
| `TESTS` | none | excluded |

Data hops are applied once: a reader reached through a resource does not continue through its own writes. `--depth` counts function-level steps, so writer → resource → reader is one step.

### Limits of the analysis

- Contracts are curated (20 edges) and their evidence is the function declaration line, not the individual access. Missing contracts mean missing data impact.
- `CONFIG` references are recorded per file, so no function is named as their user. A parent key does not include its child keys.
- A callback registration does not make the registering function a dependent of the handler.
- `blindSpots` counts dynamic and unresolved member calls across the whole graph. An empty result is not proof of independence.

## Agent context

- `context <node> --mode summary` returns the selected symbol, bounded direct callers/callees, counts, and a compact impact summary.
- `context <node> --mode full` additionally includes the bounded impact evidence payload: dependency paths, explicit resources, file-level config relations, test hints, and uncertain links.
- Context is a retrieval aid, not a complete semantic model. The same depth/limit bounds apply as for impact queries.

## Agent workflow

1. Run `search` to identify the exact node ID.
2. Run `context` to retrieve a bounded summary or full evidence package.
3. Run `callers` and `callees` to inspect immediate proven relations.
4. Run `impact` before editing a symbol; inspect every path and the uncertain list.
5. Run `file` to inspect all graph relations originating in a touched file.
6. Run `path` or `cycles` for targeted structural questions.
7. Use source files and tests to validate conclusions. Query results prioritize context; they do not replace reading relevant implementation or running the full test suite.
