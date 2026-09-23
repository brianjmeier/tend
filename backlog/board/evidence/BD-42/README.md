# BD-42 — evidence, 2026-09-23

The Pencil probe page in emulation: `bun tooling/visual/board-proof.mjs
--scenario pen-probe`, the branch's own script on the desktop dev server,
with Playwright's Chromium under `/opt/pw-browsers`. `run.log` is the run's
whole console output; each profile's `facts.json` holds the probe's lines as
the page printed them; the videos are re-encoded to 960 px wide (VP8) to
keep the folder small. Load average 1.7–2.4 on 4 cores; other agents'
suites ran alongside.

These are the emulation's numbers, not Safari's: Chromium's CDP drivers
dispatch each pen or finger event as the script sends it, so a rate here is
the driver's, not a screen's. Brian's two device runs are BD-52.

## What the run shows

- `<profile>--01-without-probe.png`: `visual.html?state=whiteboard` with no
  parameter — nothing stands over the sheet, and the board holds the same
  shapes it holds with the probe on (checked by id).
- `<profile>--02-probe.png`: `…&probe=pen` after the five-minute script —
  the summary over the sheet's corner, filled in, the script printed under
  it. On the iPad this is taken before the pinch on the chrome, which zooms
  the whole page in emulation.
- `<profile>--03-after-the-script.png`: the page as the run ended. On the
  iPad the chrome's pinch has zoomed the visual viewport to 5.00 (the
  emulation's answer to the audit's question; Safari's is BD-52's).

### desk (1440×1000, mouse)

pointers `mouse` · mouse moves `25.0 Hz · coalesced 25.0 Hz · 80 moves` ·
frames `59.9 Hz` · getCoalescedEvents `present` · getPredictedEvents
`present · 2 moves carried some, 1 at most` · hover `not seen` · dblclick
`yes · 1 dblclick · 0 touch taps` · pinched `no · scale 1.00` · rubber-band
`no · 0 px`.

### ipad-land (1366×1024, touch and a CDP pen)

pointers `pen, touch` · pen moves `34.6 Hz · coalesced 34.6 Hz · 79 moves` ·
frames `59.9 Hz` · getCoalescedEvents `present` · getPredictedEvents
`present · 15 moves carried some, 1 at most` · pressure `0.20 … 1.00` · tilt
`x 30 … 30° · y 10 … 10°` · hover `yes · 56.4 Hz · coalesced 56.4 Hz · 40
moves` · fingertip `2 × 2 px` · palm `80 × 80 px · 9 contacts` (the 40 px
radius the script rests) · dblclick `yes · 2 dblclicks · 9 touch taps` ·
pinched `yes · scale 5.00` · rubber-band `no · 0 px` · viewport shrank
`746 px` (the pinch, not a keyboard).

## Where BD-42 stands

- Criterion 1 (the summary's lines, proven by a unit test of the reducer
  over recorded streams): `packages/renderer/src/boards/pen-probe.test.ts`.
- Criterion 2 (runs in emulation with BD-02's drivers, the summary fills
  in, a desk and an iPad-landscape screenshot): this folder.
- Criterion 3 (off by default, sends nothing; without the parameter the
  board is unchanged; the summary stays on screen): the "Pencil probe
  (BD-42)" tests in `packages/renderer/src/boards/BoardCanvas.test.tsx`,
  and the scenario's own first check on each profile.
