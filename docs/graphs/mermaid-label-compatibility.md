# Mermaid label compatibility fixture

This hand-maintained fixture exercises punctuation that can appear in source-derived
labels. It is intentionally included in `tools/validate-mermaid.cjs` so CI checks
both Mermaid parsing and actual SVG rendering, not only generated graph syntax.

Expected label text:

- Parentheses: `()`
- Square brackets: `[]`
- Braces: `{}`
- Ampersand: `&`
- Angle brackets: `< >`
- Double quotes are represented by the generator-safe full-width form: `＂quoted＂`
- Pipe is represented by the generator-safe broken-bar form: `left¦right`
- Backslash: `a\\b`

```mermaid
flowchart TB
  A["Parentheses: ()"]
  B["Square brackets: []"]
  C["Braces: {}"]
  D["Ampersand: &"]
  E["Angle brackets: < >"]
  F["Quote substitution: ＂quoted＂"]
  G["Pipe substitution: left¦right"]
  H["Backslash: a\\b"]
  A --> B
  B --> C
  C --> D
  D --> E
  E --> F
  F --> G
  G --> H
```

A successful CI run must render this diagram to SVG through Mermaid CLI.
