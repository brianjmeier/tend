# TICKET-019: Browser-runtime parity (desktop ≡ browser) + browser test harness

**Status:** in-progress (increment 1)
**Label:** P0
**Area:** contexts
**Depends on:** —
**Enables:** 003 (browser test replaces native-GUI bundle path), 005
**Created:** 2026-06-22

## Summary

Make the app run **equivalently as a Tauri desktop app or in a plain browser**,
against the **same Rust backend**. Today, in a browser `window.__TAURI__` is
absent, so `invokeContexts` returns `TAURI_UNAVAILABLE` and the board falls back
to an offline `sampleBoard()` — the real backend (PTY, contexts state, SSH) is
unreachable. This blocks the entire browser-testing strategy: you can only test
real Pi sessions in a browser if the browser can reach the real backend.

Decision (Brian): the app must be runnable + testable in the browser; **rely on
tests for desktop/browser parity but only test the browser version**; Pi sessions
under test talk to a **local gemma via ollama** (free/local — `gemma4:latest` is
pulled, ollama server live on `127.0.0.1:11434`).

## Context

- One command entrypoint to reuse: `src-tauri/src/main.rs` `fn tend_dispatch`
  routes every `contexts_*` command. A browser transport is an HTTP front door
  onto the *same* dispatch — not a fork of the logic.
- Terminal output is an event (`contexts:session-terminal-output`); the browser
  needs SSE (or WS) for that stream, HTTP for write/resize/attach/close.
- Renderer seam: `app/main.js` `invokeContexts` (single call site) + the DOM-free
  `app/terminal-bridge.js` + `event.listen`.
- **Canonical authority must hold over HTTP**: `authorized_*` commands rehydrate
  session/workspace/transport from trusted board state and discard
  renderer-supplied paths. The HTTP front door must not weaken this (it is *more*
  exposed than Tauri IPC) — bind `127.0.0.1` only, require a per-process token.

## Acceptance criteria

- [ ] A localhost HTTP server (same binary, e.g. `tend-app serve` / `--serve`)
      reuses the `tend_dispatch` handlers; one POST endpoint, same
      `{command, request}` envelope, same response envelope.
- [ ] Terminal output streams over SSE; write/resize/attach/close over HTTP;
      explicit close stays the only thing that kills the PTY.
- [ ] Bound to `127.0.0.1` only, with a required unguessable per-process token;
      never `0.0.0.0`.
- [ ] Canonical authority verified identical on the HTTP path (renderer-supplied
      workspace/ssh/transport still discarded) — covered by a test.
- [ ] Renderer transport abstraction: `invokeContexts` uses Tauri IPC when present
      else `fetch`; terminal swaps `event.listen` for `EventSource`; drag/drop
      degrades gracefully. No-build (vanilla) preserved.
- [ ] A test locks desktop/browser parity but exercises **only the browser
      path** (same command envelope on both transports).
- [ ] Browser smoke (Playwright/computer-use) drives the real app in a browser:
      board loads from the real backend, enter a session, the xterm shows a real
      Pi TUI (Pi configured to a local **gemma/ollama** model), detach keeps it
      running, reattach replays scrollback.

## Notes

- This reframes ticket 003: native-GUI verification was blocked on a signed
  `.app` bundle for computer-use; the browser path sidesteps that and is the
  tested surface.
- Security review (Opus + codex) of the HTTP front door is mandatory before this
  is trusted — it is the one genuinely new attack surface in the project.
