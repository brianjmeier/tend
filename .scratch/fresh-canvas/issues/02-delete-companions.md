# 02 — Delete the companion service

Status: superseded by 07

## Charter

Per-session companion agents (consult/dispatch, the permission-checker
model) are deleted end to end. Contexts stop receiving `companion` in any
toolkit; the runtime stops tracking companion outcomes.

## Scope

- `src/` companion service (`makeCompanionService`), `failingCompanions`
  tracking + `companionIssueFor` + the companion-unavailable issue line in
  `src/runtime.ts`, `companion` on every toolkit type in `src/context.ts`,
  wire/daemon routes if any exist for companions, capability minting arms
  that exist only for companions.
- Conversation-root/runner options threaded through runtime/daemon for
  companions.
- Example contexts' companion usage: `unusedCompanion` throwers and
  `companion: () => …` toolkit stubs across `examples/**` tests — delete the
  field once the type no longer has it.
- All companion tests.

## Keep

The agent capability system itself (sessions' own minted capabilities) —
bedrock. Only the *companion* consumer of it goes.

## Gates

`bun test` 0 fail · `bun run check-types`. Rust untouched expected; if a
`src-tauri` seam appears, full Rust gates.

## Answer

(unwritten)
