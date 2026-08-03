# 01 — Delete remote daemon homes

Status: open

## Charter

Remote daemon homes (the multi-home model: SSH-reached daemons, home
join/skew handling, unreachable stamps, reconnect diffing) are deleted end
to end. Tend after this slice knows exactly one daemon: the local one.

## Scope — find and cut the whole chain

- Shell/renderer: the homes model in `ui/src/tauri-client.ts` (`home`,
  `unreachable`, `attentionBeforeOutage`, `attentionWhileAway`,
  `attentionSessionIds` — the reconnect-diff machinery), homes decode in
  `ui/src/client.ts`, any homes UI in `App.tsx` (unreachable stamp, home
  chrome), fixtures in `visual-fixtures.ts`.
- The away-note chain dies with its data source: `AwayNote` in
  `ui/src/tend-ui.tsx`, its `CONTEXT_VIEW_MODULES` entry in
  `src/context-view-surface.ts`, its render in `DefaultContextView`, its
  tests. (It was added 2026-08-02 in `8c60d1de`; it lived a day — honest
  demolition.)
- Rust shell: any homes probing/config in `src-tauri` (multi-home settings,
  remote socket wiring). The *local* daemon probe + upgrade handshake are
  bedrock — do not touch retirement logic.
- Sidecar/CLI: remote self-provisioning + migrate commands and the SSH relay
  plumbing in the `tend` CLI, daemon-sidecar remote arms.
- Docs that present homes as current (`docs/remote-daemon-briefs.md` etc.):
  move content-worth-keeping nowhere — delete; git keeps it.

## Keep (bedrock — the knife stops here)

Local daemon lifecycle: socket, pid lock, health probe, build-id retirement,
`/v1/*` local routes, canvas stream. Sessions over the local transport,
including SSH-*launched* sessions if they are session-transport features
rather than daemon-home features — read the seam before cutting.

## Gates

`bun test` 0 fail · `bun run check-types` · Rust touched ⇒
`bun run build:sidecar && bun run build` + `cargo test` (from `src-tauri/`).
Tests of deleted machinery leave with it; pins that mention it get updated.

## Answer

(unwritten)
