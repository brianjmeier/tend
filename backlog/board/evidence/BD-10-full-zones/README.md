# BD-10 full corner hit zones — follow-up proof

This local branch starts at exact PR #348 head
`11c5f98665175e4357c347e68c69c0469a2988b0`. The earlier
[`2026-09-24-bd-10`](../2026-09-24-bd-10/README.md) evidence is historical:
at 44% zoom its selected box had a 44.0×34.3 px touch target because the zone
was clipped at the box's midpoint.

Each resize corner now has the full square target **outside** its box: 24×24
screen px for a mouse and 44×44 for touch or pen. The four quadrants do not
overlap, even on a 20×12-board-unit box at 44% zoom. The visible handle
squares can overlap there; a press on one is assigned to the nearest corner
instead of whichever square SVG painted last. A press on the box's body still
moves the box, and a neighbouring shape under a zone still takes its own
press.

The tiny-box center is only 4.4×2.6 screen px from its nearest corner, so
several 12 px visible squares can cover it. A follow-up test sends a center
press through the topmost painted target for mouse, pen and touch. It failed
on the first outward-zone implementation for pen and touch (the center
resized); it passes after giving the body its central area and narrowing the
*inside* corner patch only where opposite visible squares overlap. Outward hit
areas remain full size, and near-corner presses still resize.

Behavior-first `BoardCanvas.test.tsx` cases cover full width and height, zero
zone overlap, opposite-corner resize, overlapping visible squares and the tiny
body center for mouse, pen and touch. The full-zone cases failed against the
original midpoint-clipped code; the center case failed against the first
outward-zone implementation. The full board plus proof-tooling suite passed
441/441 with 2,528 assertions; `bun run check-types`
and `bun run check-deps` passed.

The BD-02 `hit-areas` scenario was rerun after the center fix and passed on
desk, iPad landscape and iPad portrait
with 13 screenshots and a video per profile. Its facts report a 24.0×24.0 px
mouse SE zone and 44.0×44.0 px touch/pen SE zones at 44% zoom. See [run.log](run.log),
the profile facts, the `*-finger-intake-handles.png` screenshots and the
`*.webm` videos here. The iPad profiles use Chromium touch/pen emulation; no
physical iPad Safari check was run. The visual scenario measures full zones on
the default fixture; tiny-box center and corner arbitration are proven by the
`BoardCanvas` tests, not by those videos.

The proof command used an existing local Playwright Chromium and cache; it
installed nothing and touched no installed Tend configuration:

```sh
bun tooling/visual/board-proof.mjs --scenario hit-areas
```
