# 06 — The re-cut client

Status: resolved
Blocked by: 02
Plan: §7 (snapshot, decode rules, renderer client layer), §12 (uds.rs
arms)

The renderer's client layer re-cut to the new snapshot shape, closing
the walking skeleton: one context file on disk renders on the canvas.

## What must be true

- `ui/src/client.ts` / `canvas-stream.ts` / `tauri-client.ts` decode
  the §7 document: strict on the envelope — every named key accepted,
  everything else refused — with exactly `draw` and both card slots
  exempt (opaque). Refusal surfaces a labeled decode error, never a
  silent skip.
- App renders regions in `contexts` order; frame lines render; the
  region interior grays under `loop-failing`.
- Old-world client vocabulary (issues, artifacts, boards, intakes)
  goes; `ui/src` modules that decode retired wire go with it.
- Visual fixtures re-cut to the new document; the harness
  (`visual.html?state=…`) renders populated state clean.
- Every route the app calls has its `uds.rs` allowlist arm; stream
  exempt from bridge caps.

## Walking-skeleton acceptance (arc A closes here)

- One context file on disk → its region on the canvas with its draw.
- Edit the file → hot reload shows.
- Throwing loop → `loop-failing` frame + grayed interior.
- Second dir claiming the id → labeled frame naming both dirs.

## Answer

The renderer speaks the new wire, whole. `client.ts` (view model + port +
fake), `canvas-stream.ts` (strict §7 decoder, opaque exemptions, labeled
refusals, build-skew vs corruption), `tauri-client.ts` (bootstrap /
stream recovery / attachment, old RPCs gone), `App.tsx` (regions with
chrome-owned frames, interior graying, settings dialog with focus trap +
Escape + restore), `tend-ui.tsx` (13 components, the §9 surface pinned
by the view-runtime parity test), fresh visual fixtures + harness.
Deleted with their wire: ArtifactPanel, artifact-wire, ContextView,
issue-copy, daemon-rpc, session-mutation-coordinator. `uds.rs` allowlist
re-cut to health + the `/v1/rpc/<name>` namespace (cargo 63/0).
`wire-vocabulary.ts` trimmed to survivors; the retired health-status
table stays pinned for the shell's probe until its re-cut.

The walking-skeleton acceptance is proven END TO END in
`src/walking-skeleton.test.ts`: a context file on disk → the real daemon
→ a unix socket → the renderer's own decoder, draw and reload-failing
frame both.

Brian's rulings folded in: frame voice approved (detail sentence only,
kind as color); decode-label banner kept; SDK rulings stand; the
Context Builder returns as ticket 19.

Debts carried forward, named:
- A stream that connects and then never speaks wedges automatic
  recovery behind a stale "ready" (tauri-client; found by the test
  agent). Address with the verb wiring in arc B.
- Search shrinks RegionTitle's session count to the visible set — the
  count is the screen's, not the wire's. Revisit if it misleads.
- design-qa.md still describes old-world surfaces; refresh rides the
  views arc (12).

Gates: 259 bun / 0 fail · tsc clean · both builds · 63 cargo / 0 fail.
