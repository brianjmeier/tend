# Tendy wakes up

First run opens on the white screen with Tendy asleep. He stirs, wakes, gets
up and says hi. Brian, 28 November: reuse the cells the sheet already has; no
new sleep art. The mock is [storyboard.html](storyboard.html), built only from
`backlog/tendy-companion/animation-sprites/bundle/tendy-blue.png`.

## Does the existing sequence read?

- **Asleep: yes, with a z.** Cells 12, 13 and 14 are all fully shut (11 and 15
  are half-lidded). The shut eyes are soft down-curved lines, the leaf stands
  up and the body sits as it does awake, so without a z it reads as a long,
  pleased blink. The z makes it sleep.
- **Wake: yes, if slowed.** 14→15→16 at the sheet's pace is 100 ms, the tail
  of a blink. Holding the half-lidded cell 15 and letting him sink back once
  makes it a wake.
- **Hi: yes.** Presenting (112–146) raises the arm, gives one small wag on the
  way (132–143) and holds.
- **The one gap: getting up.** Quiet is seated, Presenting stands. Cell 0 to
  cell 112 is a cut: the figure grows 13 px taller and its middle moves 15 px
  left in the 240×256 cell. No cell bridges it. The app already makes this cut
  whenever a pose changes, so it is not new, but here it is centre stage.

## The beats

30 frames a second; every length is a whole number of frames.

| Beat | Cells and holds (ms) | Length | Plays | Body | Eyes | Leaf, scarf |
|---|---|---|---|---|---|---|
| Asleep | 13 held | until woken | loop | seated, slow breath | shut | still |
| Stirs | 14 (67), 15 (400), 14 (600) | 1067 | once | still | crack open, sink shut | still |
| Wakes | 15 (200), 14 (100), 15 (133), 16–27 (33 each), 0 (400) | 1233 | once | head lifts back (the sheet's own blink tail) | half, shut, half, open | the sheet's small sway |
| Gets up | cut 0 → 112, with a 233 ms hop | inside the hi's first hold | once | seated to standing | open | none |
| Says hi | 112–146 as today (first held 433, 33 each, last held 733) | 2250 | once, holds 146 | arm up, small wag | open | scarf tail swings |

The line "Hey! I'm Tendy!" appears as the arm arrives, at cell 130, about
1 s into the hi. From asleep to the line is about 6.3 s on the timer, 2.3 s
after a press.

The breath has no cells of its own. Cells 12, 13 and 14 differ by about a
hundred pixels in the whole cell, so stepping through them is a twitch, not a
breath. The app draws it instead: the held cell stretches 2 % tall from the
feet and back, 2 s each way.

## Asleep at 141 px and at 40 px

At 141 px the shut eyes are clear and three z's drift up from the leaf, one a
second. At 40 px the shut eyes are a 1 px line, so the face reads as blank;
one small z does the work. The z is a separate element, drawn by the app in
the wordmark's hand (Caveat) and Home's blue. It is not in the sheet: it
leaves the cell, it must not scale with the sprite, and it has no scarf
colour.

## How he wakes

**Lean: a timer, and any press or key wakes him sooner.** He sleeps for 3 s,
then stirs. A press, a key or a touch during sleep skips the stir and goes
straight to waking. Hover wakes nothing: a phone has none. The tour's rule
that nothing moves on by a timer still holds: this all happens inside step 1,
which then waits on Next like every other step.

- **Skip** (the button or Esc) during any beat cuts to where Skip goes today,
  with Tendy awake. No wake is played.
- **Back** to step 1 shows him awake, holding the wave. He sleeps once.
- **Reduced motion**: the asleep still (cell 13, three z's that do not move)
  for 1.2 s, then a cut to cell 146 with the line. No breath, no hop.

## Resolution

Today's app sheet has 60×64 cells, so every size is blurred on a Retina
screen, and the tour at 141 px is stretched 2.2 times even on a plain one.
No new art is needed: the bundle's 240×256 cells already hold the detail.

| Where | Shown (px high) | Needs at 2× | 120×128 cells | 240×256 cells |
|---|---|---|---|---|
| holder | 30 | 60 | sharp | sharp |
| mark | 40 | 80 | sharp | sharp |
| asker | 44 | 88 | sharp | sharp |
| garden | 56 | 112 | sharp | sharp |
| Tendy's seat | 66 | 132 | sharp (short by 3 %) | sharp |
| overlay | 96 | 192 | soft | sharp |
| tour | 141 | 282 | blurred | sharp (short by 9 %) |

| Sheet, per colour | Pixels | PNG | WebP, lossless | Memory when drawn |
|---|---|---|---|---|
| today, 60×64 | 480×1216 | 0.48 MB | not measured | 2 MB |
| 120×128 | 960×2432 | 1.7 MB | 1.4 MB | 9 MB |
| 240×256 | 1920×4864 | 4.7 MB | 3.5 MB | 37 MB |

**Lean: ship 120×128 cells in all seven colours, and the 240×256 sheet in
blue only.** A board can show seven colours at once; at 240 that is 260 MB of
pictures in memory for sprites 40 px high. Every size a board uses is sharp
at 120. The two big places, the tour and the overlay, are Home's Tendy, who
is blue. The tour's clones (teal, sage) stay at 120; at 83 px they are a
little soft.

`sprite.tsx` and the prototype both set `background-size` in 60×64 units, so
a denser sheet drops in with no change to `SHEET`, the poses or the manifest.
Halving 240 to 120 is exact, so cells stay on the grid.

## What a producer delivers

Nothing new is drawn. From `bundle/`:

1. Seven sheets at 960×2432 (each bundle sheet halved, same file names).
2. `tendy-blue` at 1920×4864, unchanged.
3. Lossless WebP if the checks pass, PNG otherwise.

Unchanged: the 8×19 grid, cell order, the pivot (120, 232 in the 240 cell),
alpha, scarf colours, and every duration in `poses.manifest.json`.

The app adds two play lists over existing cells, `asleep` and `waking` (the
table above), the z, the breath and the hop.

## Choices

1. **Getting up.** (a) Hop: he jumps 7 % of his height and lands standing, the
   cut hidden at take-off. **Lean.** (b) Plain cut, as the app does today.
   (c) Draw a seated-to-standing bridge, about 12 cells: the only new art
   that would earn its place, and useful for every pose change in the app.
2. **The hi.** (a) Presenting once, as today. (b) Presenting, then the arm
   runs back to cell 131 and up again, 1.2 s more: a real wave from existing
   cells. **Lean.**
3. **The breath.** (a) Drawn by the app. **Lean.** (b) Cells 12·13·14.
   (c) None, the z alone.
4. **Dense sheets.** (a) 120 everywhere plus blue at 240. **Lean.** (b) 240
   everywhere. (c) 120 everywhere, and the tour stays soft.

All but the last are switches in the storyboard.

## Not yet checked

- The mock was checked as stills in a headless browser. Nobody has watched it
  move: the breath's stretch could shimmer at 40 px, and the hop is judged by
  eye.
- WebP weights were measured on blue only. Lossy WebP at quality 90 is
  0.64 MB (120) and 1.2 MB (240), but its edges are unmeasured.
- Whether WebKit redraws the scaled background at full density under
  `transform: scale` in `sprite.tsx` needs a look at displayed pixels.

## Questions for Brian

1. Does "Show me around again" start asleep, or awake as he already is?
2. Is 3 s asleep right, or does he want it shorter?
3. Is a soft teal clone in the tour fine, or should every colour the tour
   shows ship at 240?
