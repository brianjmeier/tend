ID: RENDER-11
Status: needs-triage
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: RENDER-07
Spec: [The render layer: every screen is a description](../spec.md)

# Home is the root garden inside the app, resolved once

**Why**: The app still treats Home as a special case in several places. Slice 11. A protocol change would be separate and Brian's call.

**What**: Home is resolved once at the top and every leaf is handed a garden.

**How it is proved**: The Home page cases pass unedited.

**Ref**: `backlog/render-layer/spec.md`; memory "Home is not special".

## Comments
