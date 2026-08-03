# 06 — The re-cut client

Status: ready-for-agent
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
