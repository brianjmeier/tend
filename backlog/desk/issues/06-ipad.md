# DK-06 — The desk on iPad, both orientations

ID: DK-06
Status: ready-for-agent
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
with a bottom rail. Both size by dragging, both tuck, and touch targets are honest. Our selection
verbs are items in the system edit menu, not a bubble competing with it.

## Acceptance criteria

- [ ] Landscape (1024×768): two regions plus a 44px edge rail for the third; the app rail folds to a back chevron; `+` and `⋯` are 44px; the divider is drawn ~12px with a 44px hit zone.
- [ ] Portrait (834×1194): one region above the conversation with a horizontal divider and a 44px bottom rail; dragging to either edge fills; a rail stub dragged up takes the region slot.
- [ ] Selecting code raises the **system edit menu** with our verbs added as items — the primary verb (add the range to the conversation) and Copy link — alongside UIKit's own Copy / Look Up. No bubble of ours is drawn on iPad, and there is never a doubled menu.
- [ ] Our items read the same as the desktop bubble's: same verb wording, same range-and-provenance result in the composer chip; only the container differs.
- [ ] Demonstrate the menu on a real iPad (or the simulator with a note saying which), including a selection near the pane edge and near the screen edge, where UIKit places the menu itself.
- [ ] The cue's lens line is 44px on touch and its dismiss is a tap target; tapping the lens selects the cued range, which raises the system menu — the same one path as a manual selection (DK-03's "one bubble serves both", read through the menu).
- [ ] Open in editor does not appear on iPad.
- [ ] Landscape never shows board and file together: the third region is always the rail stub, and the rail makes it one tap away.
- [ ] Rendered evidence at both sizes, including one tucked region per orientation.

## Open questions / prerequisites

**Decided 2026-09-10 (Brian): our actions are items in the system edit menu.** On iPad the
selection affordance is not our component — the verbs join UIKit's own menu (Copy, Look Up) and we
draw nothing of our own. The §8 artboards draw a bubble for consistency with the desktop frames;
read them as a drawing of the intent, not of what UIKit puts on screen. The desktop bubble
(DK-03) is unaffected.

**Decided 2026-09-10 (Brian): the two-region landscape limit is accepted.** A diagram discussion on
iPad is board+chat or file+chat; board and file never share the screen at 1024. The third region
lives on the 44px rail, one tap away. Three narrower regions was considered and rejected — it is the
failure DK-01 exists to kill.

With both answered, cost is knowable: the selection work is a set of menu items rather than a new
component, and the layout work is the two-region row plus the portrait stack as drawn.

## Design reference

[The Worker desk — design record](../design.html) §8, and the artboards *iPad · landscape* and
*iPad · portrait*.

## Comments

2026-09-10 — Brian resolved both open questions: selection verbs go in the system edit menu, and the
two-region landscape limit is accepted as drawn. Status moved to `ready-for-agent`; it stays blocked
by DK-01 and DK-03 as a dependency, not for want of information.
