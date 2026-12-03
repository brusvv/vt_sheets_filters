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

Status as of 2026-12-04: Full graph renders the complete 1,310-node / 2,916-edge snapshot. Grouped/unified modes, collision-aware grid layout, pan/zoom, fit-all, edge-type filters, node details, source links, minimap, and semantic zoom are implemented. Search now indexes the complete graph even when the current view is a hierarchy level; selecting a result switches to Full graph and selects the exact node. The new cross-hierarchy browser test is awaiting CI on the current branch head.

Related highlighting is now implemented: it shows the selected node's incident edges and the edges between its direct neighbors, with separate styling for selected and related paths. Browser coverage has been added for Both / Incoming / Outgoing / Related; latest CI is pending.

Browser coverage has now been added for duplicate display labels, file-path queries, no-result feedback, and clearing the query; these cases are awaiting CI. Still to verify or implement: connection-list navigation, deterministic edge routing with crossing reduction, dense/long-label fixtures, and full deep navigation/back-state coverage for the architecture explorer. This status is implementation evidence, not acceptance of all C.4.2 requirements.
