ID: RENDER-06
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: RENDER-05
Spec: [The render layer: every screen is a description](../spec.md)

# The Outlet only places: the old garden layout code is deleted

**Why**: `Panel` still chooses which React screen a tab shows, and the old garden layout code is still drawn for a garden with no description. Slice 6.

**What**: Each tab kind maps to a shipped description or the garden's own. The old garden layout code goes. With it, from review 3: `descriptions/region-kinds/` (which is `regions/` under a new name, 9 files, not covered by the gate's drawings rule) becomes each part's own inside or one interface the gate covers; `InADescription`, `Arranging` and `FootRoom` are deleted; what only the board used is deleted with the board; the three re-export files left in `regions/` go.

**How it is proved**: The existing pane and tab page tests pass unedited; no file under `regions/` or `board/` is drawn by the app.

**Ref**: `backlog/render-layer/spec.md`, "Slice 6 also owns".

## Comments
