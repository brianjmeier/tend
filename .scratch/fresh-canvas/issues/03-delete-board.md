# 03 — Delete the shared board

Status: superseded by 07

## Charter

The shared board subsystem is deleted end to end: the reserved board
artifact, board agent tools, board chips/column/auto-reveal in the renderer,
`boardEnabled` setting, context boards. Prop 2 returns later — if it does —
as user-space drawing over the five verbs, never as this machinery.

## Scope

- `src/board.ts` board document model + `compileBoardDocument` **as used by
  boards** — careful: the presentation strip compiler may share code; ticket
  05 owns presentation. If shared, leave the shared compiler in place and
  delete only board-specific surface; note the seam in the Answer.
- `setBoard` on the toolkit, `board_update`/`board_look` in the pi
  extension, the reserved board artifact id and its daemon routes/uds
  allowlist arms, context-board inspection (`inspectContextBoard`).
- Renderer: board chips on cards, the board window column, board
  auto-reveal, attention memo derived from boards, board fixtures and
  visual-harness states.
- `boardEnabled` / `board_enabled` in `src-tauri/src/settings.rs` +
  fixtures + the Settings checkbox ("Shared board (experimental)") +
  `readSettingsForm` carry-through in `App.tsx` + `decodeNativeSettings`.
- `examples/contexts/board-agent/` entirely; board usage inside other
  examples (pr-medics fleet board, codex-smoke drawn marks) — delete the
  board parts, keep the contexts if they stand without them, else delete the
  example and note it for the rebuild.
- All board tests, bun and Rust.

## Keep

`tend_render_artifact` generic artifacts and the artifact panel — sessions'
own drawn artifacts are not the shared board. The canvas *component type*
inside the presentation compiler is ticket 05's call, not this one's.

## Gates

Full gates including Rust (`settings.rs` is touched):
`bun test` 0 fail · `bun run check-types` ·
`bun run build:sidecar && bun run build` · `cargo test` from `src-tauri/`.

## Answer

(unwritten)
