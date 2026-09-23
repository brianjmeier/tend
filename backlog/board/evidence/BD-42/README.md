# BD-42 — evidence, 2026-09-23

The Pencil probe page in emulation: `bun tooling/visual/board-proof.mjs
--scenario pen-probe`, the branch's own script on the desktop dev server,
with Playwright's Chromium under `/opt/pw-browsers`. `run.log` is the run's
whole console output; each profile's `facts.json` holds the probe's lines as
the page printed them; the videos are re-encoded to 960 px wide (VP8) to
keep the folder small. Load average 6–8 on 4 cores; other agents' suites
ran alongside, so the drivers' rates are lower than the earlier run's.

These are the emulation's numbers, not Safari's: Chromium's CDP drivers
dispatch each pen or finger event as the script sends it, so a rate here is
the driver's, not a screen's. Brian's two device runs are BD-52.

## What the run shows

- `<profile>--01-without-probe.png`: `visual.html?state=whiteboard` with no
  parameter — nothing stands over the sheet, and the board holds the same
  shapes it holds with the probe on (checked by id).
- `<profile>--02-probe.png`: `…&probe=pen` after steps 1–5 of the script —
  the band across the sheet's top, filled in, its facts flowing as one
  wrapped run and the script in one line under them; the boards island,
  the zoom pill and the tool strip stay in view, and so does the `intake`
  box the script tapped and double-tapped, with its editor open below the
  band. The band is checked inside the sheet, above the strip, whole
  (nothing clipped) and off the tapped box (their bounding boxes disjoint)
  at the profile's size: on the desk the band spans 154–366 and intake
  404–456; on the iPad 154–400 and 425–474.
- `ipad-land--03-short-viewport.png`: the same page at 1194×760, the
  11-inch iPad Pro in Safari's landscape chrome, which the harness has no
  profile for — the band fits there too (the same four checks): 154–383,
  intake 425–474.
- `<profile>--0N-probe-dark.png`: the band under `data-appearance="dark"`,
  switched in the page; its background reads `rgb(52, 52, 57)` against
  `rgb(255, 255, 255)` in the light, so the tokens swap.
- `<profile>--0N-after-the-script.png`: the page as the run ended. On the
  iPad the chrome's pinch (step 6) has zoomed the visual viewport to 5.00
  (the emulation's answer to the audit's question; Safari's is BD-52's),
  and the `viewport shrank` line read the same before and after it.

Each step's line is read before and after the step: the fingertip tap
added one contact (4 → 5), and the two fingertip taps added one dblclick
(0 → 1) — the browser's own, no told `clickCount`.

### desk (1440×1000, mouse)

pointers `mouse` · mouse moves `12.4 Hz · coalesced 12.4 Hz · 80 moves` ·
frames `59.9 Hz` · getCoalescedEvents `present` · getPredictedEvents
`present · 5 moves carried some, 1 at most` · hover `not seen` · dblclick
`yes · 1 dblclick · 0 touch taps` · pinched `no · scale 1.00` · gesture
`not seen` · rubber-band `no · 0 px` · viewport shrank `0 px`.

### ipad-land (1366×1024, touch and a CDP pen)

pointers `pen, touch` · pen moves `18.0 Hz · coalesced 18.0 Hz · 79 moves` ·
frames `59.9 Hz` · getCoalescedEvents `present` · getPredictedEvents
`present · 4 moves carried some, 1 at most` · pressure `0.20 … 0.90` · tilt
`x 30 … 30° · y 10 … 10°` · hover `yes · 33.1 Hz · coalesced 33.1 Hz · 40
moves` · fingertip `2 × 2 px` · palm `80 × 80 px · 7 contacts` (the 40 px
radius the script rests) · dblclick `yes · 1 dblclick · 7 touch taps` ·
pinched `no · scale 1.00` before the chrome's pinch and `yes · scale 5.00`
after it · gesture `not seen` (Chromium fires no WebKit gesturechange) ·
rubber-band `no · 0 px` · viewport shrank `0 px` after the script, `264 px`
once the short-viewport check had resized the window (1024 → 760, unzoomed:
the fall below the mount's 1024), still `264 px` with the window back at
1024 (a viewport that grows back adds nothing) and still `264 px` after the
pinch: the pinch's smaller viewport is not counted.

## Where BD-42 stands

- Criterion 1 (the summary's lines, proven by a unit test of the reducer
  over recorded streams): `packages/renderer/src/boards/pen-probe.test.ts`;
  the face's seams (the viewport's baseline at the mount, a rise past it
  counting for nothing, a scrolling element's scroll, nothing heard once
  unmounted):
  `packages/renderer/src/boards/PenProbe.test.tsx`.
- Criterion 2 (runs in emulation with BD-02's drivers, the summary fills
  in, a desk and an iPad-landscape screenshot): this folder.
- Criterion 3 (off by default, sends nothing; without the parameter the
  board is unchanged; the summary stays on screen): the "Pencil probe
  (BD-42)" tests in `packages/renderer/src/boards/BoardCanvas.test.tsx`,
  and the scenario's own first check on each profile.
