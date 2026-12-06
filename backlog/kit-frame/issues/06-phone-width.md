ID: FRAME-06
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-05

# The frame at phone width

**Why**: The frame is the whole app; the phone shows it too.

**What**: At 380 px the sidebar becomes a sheet opened from the top bar, the bottom bar stays, nothing is cut. The phone app keeps its own layouts (one, and beside on a tablet), touch type, safe areas, the keyboard rising, the terminal's touch key bar and its Settings.

**How**: The Shell reads its own container's width; the desktop page keeps its 720 floor, the phone lifts it. Tests: "nothing is cut" at 380 in the frame and in each phone layout; the seal bed at 360 and 200.

**Ref**: prototype `shots/n-home-620.png`, `shots/n-home-side-620.png`; `apps/app/src/phone/`.

## Comments

2026-12-05, Fixer (from BOARD-08's review): in a 390 px browser window the desktop page keeps its 720 px floor, so it scrolls sideways (scrollWidth 720), and Home's Zoom bar (Fit, comments), Open settings, More for Home, the Again presses and the Tendy's talk press sit past the right edge; the head row wraps "Automations off" onto a cut-off second line. Since BOARD-08 the Zoom bar is how Home is zoomed, so this frame work is what makes it reachable there. Evidence: `.cache/evidence/board-08-look2/home-390-light.png`, `home-390-dark.png` and `narrow-390-fit.png` in the BOARD-08 worktree.
