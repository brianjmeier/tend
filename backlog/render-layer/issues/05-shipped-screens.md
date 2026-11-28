ID: RENDER-05
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: RENDER-04
Spec: [The render layer: every screen is a description](../spec.md)

# Health, the archive, Start a Tendy and Settings are shipped descriptions

**Why**: These screens are React pages chosen by the host, so which parts make them up is not a description. Slice 5.

**What**: Smallest first: Health, the archive, Start a Tendy (a form is one press), then Settings last (34 files, 4,602 lines). For each, a page test that opens it from the frame and asserts words and calls, passing on old and new before the component tests retire.

**How it is proved**: Each screen opens from the frame as a description; nothing a person sees or can do on it changed; the gate's lists shrank.

**Ref**: `backlog/render-layer/spec.md`, the slice table and "From OpenUI's own examples".

## Comments

- 2026-11-28 (night-render5): Health (`shipped/health.ts`, part `Reports`) and the archive (`shipped/archive.ts`, part `Archived`) are shipped descriptions drawn through Surface, each with a page test from the frame. Start a Tendy has its page test and `formState` is pinned, but the screen is left whole (see night-render5-REPORT.md). Settings is still to do.
- 2026-11-28 (night-setdesc): Settings is the shipped description `Settings("Settings")` (`shipped/settings.ts`), a part only Tend's own screens may name, drawn through Surface with its daemon calls through the required `Ports.settings` port, `open` only where the host draws Settings and `none` everywhere else. Its page test opens it from the frame; its inside moved to `descriptions/parts/settings/`; the gate's drawings list went 17 → 12 and host 16 → 13. Start a Tendy moves to slice 8, the slice that owns dialogs.
