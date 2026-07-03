# Smoke Checklists

## Local Gate

Run this before committing Contexts app changes:

```bash
npm run check
```

This runs the renderer syntax check, JS tests, Rust tests, and Rust check.

## Remote Devbox E2E

Use [`remote-devbox-e2e.md`](remote-devbox-e2e.md) and the run-sheet harness:

```bash
node scripts/smoke-remote-devbox.mjs --strict --write
```

The harness is a reproducible manual smoke, not a fake remote test. It validates
the requested target/ports and writes an evidence checklist for the operator to
complete against the actual devbox.

## CI

`.github/workflows/check.yml` runs `npm run check` on pull requests, pushes to
`main`, pushes to this experiment branch, and manual dispatches.

## Local-Model + Computer-Use GUI QC (planned)

The Tauri desktop window cannot be driven by the browser MCPs (agent-browser /
Chrome) — those only see web pages. Native-window verification uses the
**computer-use MCP** (screenshot + click/type), the correct tier for a desktop
app.

Planned testing phase:

1. **Local model on the Pi.** Run the agent sessions exercised during QC against
   a local model served by **ollama on the devbox** — a small Gemma
   (e.g. `gemma3:4b`; confirm the exact tag pulled on the Pi) — so end-to-end
   runs are free/local and do not spend API credits. Mirrors the existing
   free/local-model QC pattern used elsewhere.
2. **Computer-use GUI pass.** Drive the running app with the computer-use MCP:
   launch `npm run app:dev`, screenshot the board, enter a session, confirm the
   xterm panel renders Pi's native TUI (not raw escape text), detach and
   reattach without killing the Pi session, then exercise uploads / diff.
3. **Evidence.** Capture a screenshot per step and pair each GUI claim with the
   matching `contexts board --json` (or remote command) output.

Notes:

- Computer-use needs explicit per-app approval; request access before the pass.
- The local model is what the *sessions under test* talk to; it is independent
  of whichever model the app's normal sessions use.
