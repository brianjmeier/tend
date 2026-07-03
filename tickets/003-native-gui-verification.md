# TICKET-003: Native GUI end-to-end verification

**Status:** backlog
**Label:** P0
**Area:** contexts
**Depends on:** 013
**Created:** 2026-06-22

## Summary

Prove the real Tauri window works. No one has driven the native app — QC to date
is browser-mock only (`window.__TAURI__` absent → offline sample board, Rust
backend/PTY unreachable). Use the computer-use MCP (browser MCPs cannot drive a
desktop window).

## Context

- `docs/smoke-checklists.md` already defines this pass.
- Blocked: `app:dev` is a bare `cargo run` with no bundle id and a stub icon, so
  the computer-use MCP cannot grant/capture it — needs ticket 013 first.
- The terminal/session lifecycle is unit-tested but never shown rendering Pi's
  TUI in the real webview.

## Acceptance criteria

- [ ] Launch the bundled app; screenshot the board.
- [ ] Enter a session; confirm the xterm panel renders Pi's native TUI (not raw
      escape text).
- [ ] Detach; confirm the Pi session keeps running in the background.
- [ ] Reattach; confirm scrollback replays.
- [ ] Exercise upload → diff at least once.
- [ ] One screenshot per step, each paired with `contexts board --json` output.

## Notes

- Depends on 013 (real `.app` bundle). Cheapest to run together with 005 (local
  model) so the session-under-test spends no API credits.
