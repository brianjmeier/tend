ID: AFTER-122
Status: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The sidebar turns light in the light theme

**Why**: 30 Nov, on the title bar work: "light mode should consider the sidebar", then, asked which of two readings, "A": the sidebar turns light too. Today the light theme changes only the panes; the sidebar and the band above it stay dark green.

**What**: In the light theme the sidebar, the top band of a folded sidebar and the phone's top bar take a light surface, by the look he picks from the three drawn (deeper paper, bright, sage). The dark theme does not change. Toasts and the terminal stay dark. The stoplights sit on the sidebar's own surface. Everything drawn on that surface keeps its contrast: the wordmark, the tree's role marks, the waiting dot, the focus line, a selected and a hovered row.

**How it is proved**: A test that every colour the frame's ground gives has its light value in the light theme and holds contrast against it; looked at by the design reviewer in both themes, sidebar open and folded, wide and on a phone.

**Ref**: FD-R263. `apps/app/src/design-system.css` (the six `--color-chrome-*` tokens and `[data-ground="chrome"]`), `apps/app/src/descriptions/parts/shell/shell.tsx`.

## Comments
