# DK-01 — Size and tuck the desk's regions; retire the layout presets

ID: DK-01
Status: needs-info
Type: task
Priority: unprioritized
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

[Visual pairing with the agent](../../session-sheets/motivation.md) requires the board to stay
visible and usable while code is discussed. Four fixed panes satisfy that on paper and fail it in
practice; a preset switcher is not sizing.

## Problem

The desk splits into four peer panes inside 1200px, each below its working width, and the only
control over that is an `Even / Files / Board / Chat` segmented control that reads as tabs but
changes proportions. There is no divider inside a desk at all, so a region can be neither grown
nor got out of the way.

## Outcome

Regions sit in a row with draggable dividers. Dragging past a region's minimum tucks it to an edge
rail keeping its name, icon, key and live state; four gestures bring it back; double-clicking a
divider evens the row out. The segmented control is gone.

## Acceptance criteria

- [ ] Dividers between the desk's regions, dragged to size, with a minimum per region.
- [ ] Dragging past that minimum snaps the region to an edge rail (28px desktop) rather than clamping — a tucked stub keeps the region's name, icon, key and live state.
- [ ] A tucked conversation shows that it has new activity. **No per-conversation unread count exists today**: the kit's `DotState` has an `unread` state but it is scoped "Inbox rows only" (`packages/kit/src/primitives.tsx:28,33`). Either derive one or drop this to a plain activity dot — do not assume it is available.
- [ ] Back from a tuck: click the stub, drag it out, press its key, or double-click any divider to even out.
- [ ] Mid-drag the yielding region is visibly yielding (fade plus a "release to tuck" affordance) so the gesture is discoverable without a tooltip.
- [ ] `Even / Files / Board / Chat` is removed; "even out" survives only as the divider double-click.
- [ ] Nothing vanishes at any divider position — demonstrate the board reachable in one gesture from every layout.
- [ ] Rendered evidence at 1440×900 for: even, file-dominant, board-dominant, and one region tucked.

## Open questions / prerequisites

Today's divider clamps: `PaneTree.tsx:252-290` passes a `floor` into `onAdjust` so a neighbour
never collapses, and that divider is the shell's top-level tile split, not a desk's. Both the
in-desk divider and the past-the-floor tuck are new. Decide whether the kit primitive is shared
with `PaneTree` or separate.

**Undecided, and it blocks the conversation's minimum:** does chat get a composer-only exception
(never below one input row)? Tucking chat hides the composer — correct under a pure peer model,
and a real cost. See the design record, §12a. Brian's call.

Only right-side tucking is drawn; a left tuck would collide with the app's own rail (§12d).

**Status is `needs-info` for the composer question above, not for the tuck** — the tuck is decided (see the design record §3 for the two alternatives that were rejected). Everything except the conversation's minimum can be built as written.

## Design reference

[The Worker desk — design record](../design.html) §3, and the artboards *The desk* and
*Dragged to fill*.

## Comments

2026-09-09 — Opened from Brian's review: "just like the board can take over the fullscreen by
simply dragging the edges, the chat and the file should be able to do the same."
