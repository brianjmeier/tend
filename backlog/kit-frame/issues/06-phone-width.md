ID: FRAME-06
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-03

# The frame at phone width

**Why**: The frame is the whole app; the phone shows it too.

**What**: At 380 px the sidebar becomes a sheet opened from the top bar, the bottom bar stays, nothing is cut.

**How**: The Shell reads its own container's width. Tests: the rendered frame at 380; the seal bed at 360 and 200.

**Ref**: prototype `shots/n-home-620.png`, `shots/n-home-side-620.png`.

## Comments
