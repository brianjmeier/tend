# 05 — Delete the authoring layer the verbs replace

Status: superseded by 07

## Charter

The assemble-and-restate authoring surface dies: `setPresentation`'s
status/components/actions semantics, the presentation-strip compiler,
`supervisedLoop` as a userland export, and the agent's parallel tool
vocabulary. What survives is the bare wire the five-verb rebuild will
re-front: a per-context opaque-data channel to the renderer, and the view
compile/serve pipeline.

This is the deepest slice. Where green requires keeping a thin carrier
(e.g. contexts must still be able to put *something* on screen so the app
remains a working shell), keep the minimal data channel + default view and
mark every shim `// fresh-canvas shim`.

## Scope

- `setPresentation` semantics: `status` tone machinery, `components` +
  `compilePresentationSurface` + the strip renderer, `actions` dispatch as
  presentation-level affordances. The opaque `data` path may remain as the
  carrier (shim-marked) — the rebuild's `draw` verbs ride it.
- `supervisedLoop` (`src/supervised-loop.ts`) and its `tend`-surface export;
  `toolkit.run` label/failure plumbing stays (bedrock: the framework will
  own loops, and the failure rail is how it speaks).
- Agent vocabulary: `set-status` / `agent/activity` reporting
  (`programActivities`, the 15s lease, `reportProgramActivity`, the
  `/v1/agent/activity` route + uds arm), `agentStatus` stamping. The card
  falls back to Tend-owned fields (name, lifecycle) until the rebuild's
  `sessions.draw` exists. Renderer "needs you"/activity affects go with it.
- `tend/ui` trims to what still renders: keep the components (shadcn source
  of the rebuild), delete ones whose data source is now gone (StatusNote?
  PresentationStrip? — judge per component; deleted ones are in git).
- Examples: strip usage of everything deleted; a context that can no longer
  express its purpose is deleted whole and named in the Answer for the
  rebuild list (planner / babysitters / reviewers views are expected
  casualties — the rebuild rewrites them as five-verb contexts).
- Installed-config compatibility is explicitly NOT required: repo examples
  compile against the repo; `~/.config/tend` belongs to the frozen 0.1.7.

## Keep

Snapshot/canvas stream, view compile/serve (fingerprint → bundle →
`/v1/contexts/:id/view` → blob import), `tend/ui` survivors,
`toolkit.run` failure rail, sessions verbs (create/archive/transfer/revive,
displayName), context discovery/fingerprints, `install-context-types`
(regenerate so vendored types match the shrunk surface).

## Gates

Full gates including Rust (uds allowlist changes):
`bun test` 0 fail · `bun run check-types` ·
`bun run build:sidecar && bun run build` · `cargo test` from `src-tauri/`.

## Answer

(unwritten)
