ID: AFTER-221
Status: done
Landed: 2b03842d21
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A tall note on a garden's canvas cannot be moved to its top

**Why**

The owner, 2 Dec, with a recording: "something is broken with the zoom.
I can't zoom up completely". The recording shows panning: the canvas
stops moving up while the top of a tall card of text is still cut off
above the pane. Sideways moves work, and zooming out shows a few more
lines and no more.

**What**

Every card a person can read on a canvas holds the pan, a note's card
among them, so any of them can be brought into view whole. The rule that
stays: the canvas can never be moved to where nothing drawn is in view.

**How**

The pan limit (`bounded` in
`apps/app/src/descriptions/parts/conversation/camera.ts`) keeps one held
box 48 px inside the open part of the pane. The held boxes came from
`cardsOn`, which reads only `[data-card]`; a note is drawn as a kit card
marked `data-kit-card`. On the recording's board the one held box was
the table inside the second note. `canvas-holds.ts` becomes the one
owner of what is on a canvas, and the limit reads all of it.

**How it is proved**

A test through the canvas builds the recording's board: a wheel up
reaches the top of a note taller than the pane, and a wheel far down
still keeps the last note 48 px in view. Pictures before and after in a
real browser at 1440.

- 2 Dec, 11:50: built on `brian/pan-bound` (a failing test, then the
  fix, three files). Reproduced in a browser: the table's top stopped at
  590, the zoom bar's top (638) minus 48. Not checked: the installed app
  with a real Tendy's note, the phone, zoom other than 100 %.
- 2 Dec, 12:31 (FD-R435): on main.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 2b03842d21.
