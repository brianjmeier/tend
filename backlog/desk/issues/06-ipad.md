# DK-06 — The desk on iPad, both orientations

ID: DK-06
Status: needs-info
Type: task
Priority: unprioritized
Blocked by: [DK-01](01-peer-regions.md), [DK-03](03-file-surface.md)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

The governing motivation asks for "an honest supported experience on narrow screens", and Brian
asked for iPad to be part of this round rather than a follow-up.

## Problem

Three peer regions do not fit at 1024, and a divider drag is a different gesture with a finger.
Selection-and-bubble is a native iOS interaction, which is an opportunity and a collision.

## Outcome

Landscape carries two regions plus an edge rail; portrait stacks one region over the conversation
with a bottom rail. Both size by dragging, both tuck, and touch targets are honest.

## Acceptance criteria

- [ ] Landscape (1024×768): two regions plus a 44px edge rail for the third; the app rail folds to a back chevron; `+` and `⋯` are 44px; the divider is drawn ~12px with a 44px hit zone.
- [ ] Portrait (834×1194): one region above the conversation with a horizontal divider and a 44px bottom rail; dragging to either edge fills; a rail stub dragged up takes the region slot.
- [ ] The selection bubble is 44px per item, flush to the pane edge so it never clips, and flips to whichever side is clear of code.
- [ ] The cue's lens line is 44px on touch and its dismiss is a tap target.
- [ ] Open in editor does not appear on iPad.
- [ ] Rendered evidence at both sizes, including one tucked region per orientation.

## Open questions / prerequisites

**This is why the ticket is `needs-info`.** On a real iPad, selecting text raises the system edit
menu (Copy, Look Up). The right implementation is almost certainly **our actions as items in that
menu**, not a bubble competing with it. The artboards draw a bubble for consistency with the
desktop frames; treat them as a drawing of the intent, not of what UIKit will put on screen.
Resolve before building.

Landscape can never show board and file together — a diagram discussion on iPad is board+chat or
file+chat. That is the honest consequence of a two-region limit; confirm it is acceptable.

**Cost is genuinely unknown** until the system-edit-menu question above is answered — it decides whether the selection affordance is our own component or a set of menu items, which is a different piece of work.

## Design reference

[The Worker desk — design record](../design.html) §8, and the artboards *iPad · landscape* and
*iPad · portrait*.

## Comments
