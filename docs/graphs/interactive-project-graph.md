# Interactive project dependency graph

The experimental visualizer reads the generated `analysis/graph.json` directly. It does not modify the AST inventory or Mermaid generation pipeline.

## Navigation model: overview + hierarchy

The intended workflow combines two levels:

1. **Subsystem overview** — a compact map of cross-subsystem dependencies.
2. **Drill down** — select a subsystem to see its source files, then select a file to inspect its functions and local dependency nodes.

Use the Back button to return from a file to its subsystem, then to the overview.

## Additional graph modes

- **Project functions** — source-level project graph without the standalone member-expression target nodes.
- **Full graph** — includes member-expression targets and the complete generated edge set.

The mode selector is useful for switching to a broad source graph; the overview is the recommended entry point for architectural exploration.

## Controls

- Search by node/function name, ID, or file path.
- Filter edge types with the checkboxes.
- Select a node to highlight its immediate neighbors and inspect incoming/outgoing dependencies. Toggle the graph between both directions, outgoing-only, and incoming-only links.
- Open source-file and definition links directly at the relevant GitHub file or line.
- File drilldown uses a deterministic layered layout: callers/scopes, project functions, then dependency targets. It includes direct one-hop dependencies even when they belong to another subsystem, and accounts for secondary definitions of global symbols.
- Each hierarchy level is automatically fitted to the visible stage. Resizing the window recalculates the fit.
- Drag the canvas to pan; use the mouse wheel to zoom around the cursor. These operations update the existing SVG transform instead of rebuilding graph elements.
- The Back button reflects the current hierarchy level (`Back to files` or `Back to overview`). Reset view returns to the subsystem overview.

## Local preview

Serve the repository root over HTTP, then open `tools/interactive-graph.html`. The page fetches `analysis/graph.json` using a relative path, so opening the HTML directly via `file://` is not supported.

## Current limitations

This is a prototype. The overview aggregates cross-subsystem edges; it is not a call-sequence diagram. The initial file/function layout is deterministic and grouped, but a force-directed or layered layout may be evaluated after browser performance and readability are measured on the full graph. Mermaid diagrams remain the stable detailed documentation.

## Verification

The interactive graph workflow runs the static tests and Chromium browser tests. The browser suite verifies that all nine overview nodes fit in the viewport, subsystem-to-file navigation and back navigation work, and pan/zoom update the existing SVG scene. Run locally with the repository's Node dependencies plus `@playwright/test` installed, Chromium available via `npx playwright install chromium`, and `npx playwright test --config=tools/playwright.config.cjs`.
