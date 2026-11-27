ID: FRAME-03
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-02

# The app reads descriptions and sends presses

**Why**: The app never reads a description and never sends a press; the kit is unused by what the owner runs.

**What**: The page draws the frame (Tend's own description) and, in its body, the garden in view from the stream's `descriptions`. A press or a set field calls `gardens.press`; a refusal shows in plain words. Each part is checked once per render (`kit-FINAL-b.md` finding 2).

**How**: `garden-app.tsx` draws the frame instead of `GardenShell`; `Outlet` draws the garden's description. Tests: a fake client streams a description, the page draws it, a press reaches `gardens.press` with its word and sentence.

**Ref**: `apps/daemon/src/compose.ts:753`, `packages/protocol/src/described.ts`, `apps/app/src/descriptions/parts/drawing.tsx`.

## Comments
