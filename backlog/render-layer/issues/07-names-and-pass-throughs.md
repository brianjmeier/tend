ID: RENDER-07
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: RENDER-06
Spec: [The render layer: every screen is a description](../spec.md)

# Folders say what they are, and the gate's carried list is empty

**Why**: The folder names still tell the old story (`descriptions`, the app's `kit`, `shell` and `screen` and `frame/reach`). Slice 7, renames last.

**What**: `descriptions` becomes `render`, the app's `kit` becomes `primitives`, `shell`, `screen` and `frame/reach` become `workspace`, `reach/` takes a name about machines; forwarded props are dropped; `tooling/render-carried.json` is empty.

**How it is proved**: The suites pass unedited apart from import paths; `bun run check-deps` passes with an empty carried list.

**Ref**: `backlog/render-layer/spec.md`, the slice table.

## Comments
