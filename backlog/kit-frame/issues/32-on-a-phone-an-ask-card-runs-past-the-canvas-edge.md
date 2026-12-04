ID: FRAME-32
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# On a phone an ask's card runs past the right edge of the canvas

**Why**: in the pictures of the Upkeep desk at 390 px (3 Dec, drawn by the app's own surface in a browser), the ask's card under the board is wider than the screen and its second answer is cut off; the canvas pans sideways. Not yet looked at in the phone build.

**What**: at phone width an ask's card fits the screen, answers stacked.

**How**: look first in the phone build; if it shows there, the card takes the width of the screen below the kit's phone breakpoint.

**How it is proved**: a picture at 390 px in light and dark with both answers whole, and the same in the phone build.

- 3 Dec, 05:54 (FD-R518): filed, not built.
