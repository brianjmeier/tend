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

Behavior-first `BoardCanvas.test.tsx` cases cover full width and height, zero
zone overlap, opposite-corner resize, and the overlapping visible-square case
for mouse, pen and touch. They failed against the original midpoint-clipped
code. Focused `BoardCanvas`, `BoardTouch` and `pen` tests passed: 144/144.
The full board plus proof-tooling suite passed 441/441; `bun run check-types`
and `bun run check-deps` passed.

The BD-02 `hit-areas` scenario passed on desk, iPad landscape and iPad portrait
with 13 screenshots and a video per profile. Its facts report a 24.0×24.0 px
mouse SE zone and 44.0×44.0 px touch/pen SE zones at 44% zoom. See [run.log](run.log),
the profile facts, the `*-finger-intake-handles.png` screenshots and the
`*.webm` videos here. The iPad profiles use Chromium touch/pen emulation; no
physical iPad Safari check was run.

The proof command used an existing local Playwright Chromium and cache; it
installed nothing and touched no installed Tend configuration:

```sh
bun tooling/visual/board-proof.mjs --scenario hit-areas
```
