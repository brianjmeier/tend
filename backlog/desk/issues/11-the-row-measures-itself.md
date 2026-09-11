# DK-11 — The row measures its own box, so a desk that is not the screen lays out honestly

ID: DK-11
Status: ready
Type: task
Priority: unprioritized
Blocked by: none — [DK-01](01-peer-regions.md) and [DK-06](06-ipad.md) are landed
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian, 2026-09-11: **iPad Split View is supported.** Today nothing claims it, and DK-06's review
pass recorded that claiming it needs this change first. This ticket is that change.

`RegionRow`'s own docstring already states the principle — the stacking decision "belongs to the
row, not to a media query about the window, because a desk is not the screen". The row honours it
for *stacking* (it measures its own width with a `ResizeObserver` and stacks when its regions'
floors no longer fit) and breaks it for *the axis*, which arrives as a prop the desk computes from
`screen.portrait`. Half the rule reads the box; the other half reads the glass.

## Problem

In Split View, Stage Manager, or a detached window, the desk is not the screen. A Worker desk in a
narrow Split View column on a **landscape** iPad gets `axis="row"` — because the *screen* is
landscape — and lays two regions side by side in a box that cannot hold them. The reverse is just
as wrong: a desk filling a **portrait** iPad's full width gets `axis="column"` even where the box
is wide enough to stand its regions across.

The screen's turn is a decent proxy for the box's shape only while the desk is the whole screen.
That is exactly the assumption Split View removes.

Concretely: `worker-desk.tsx:1307` passes `axis={portrait ? "column" : "row"}`, and `portrait` at
`:407` is `tablet && screen.portrait`. It is the only use of `portrait` in the desk, and
`worker-desk` is the only caller that passes `axis` at all.

## Outcome

The row reads its own box — both dimensions — and picks one of three layouts itself:

- **across** where the box holds the open regions' width floors (`min`) together;
- **down**, sized, where it does not but holds their height floors (`minBlock`) — the same sized
  column DK-06 built, with dividers turned on their side and the rail at the foot;
- **stacked**, scrolling, where it holds neither. The phone's layout, reached by being small
  rather than by being a phone.

One rule, three outcomes, no media query. The `axis` prop goes; so does the desk's reading of
`screen.portrait`. `minBlock` **stays** — it is the height floor the new rule reads, and it stops
being "the portrait iPad's floor" and becomes simply the floor down the column.

## Acceptance criteria

- [ ] `RegionRow` takes no `axis` prop. The row decides across / down / stacked from its own
      measured box and its regions' declared floors.
- [ ] A box that is wide enough stands its regions **across**, whatever the screen's orientation —
      including on a portrait iPad where the desk is the full width.
- [ ] A box too narrow to hold the width floors but tall enough for the height floors stands them
      **down**, whatever the screen's orientation — including a narrow Split View column on a
      landscape iPad. This is the criterion Split View support rests on.
- [ ] A box that holds neither **stacks and scrolls**. `stacked` as a forced prop stays only if the
      phone still needs it; if the measured rule reaches the same answer, it goes too and the
      docstring says so.
- [ ] Crossing any of those thresholds — by a window resize, a Split View divider drag, or a device
      rotation — **preserves region identity**: no remount, and a draft typed into a region survives
      the crossing. (This is DK-01's #108 finding; it must not regress, and the thresholds are now
      reachable by more gestures.)
- [ ] The measurement does not thrash: a box sitting exactly at a floor does not oscillate between
      two layouts, and the observer is not read mid-drag.
- [ ] `Screen.portrait` is deleted if this leaves it with no readers; if something else still needs
      it, say what and why it is not this rule.
- [ ] **Folded in from DK-06:** the eight `down ? … : …` branches in `regions.tsx` (lines 213, 219,
      245, 256, 391, 398, 401, 480 as of `50218ac`) become one `AXIS` table naming each pair once.
      Every Tailwind class string stays a **literal** in that table — the scanner cannot see a
      computed one. Done here rather than separately because this ticket rewrites that code anyway.
- [ ] Rendered evidence: the same desk at the same screen in a wide box and a narrow one, showing
      across and down chosen from the box rather than the glass.

## Open questions / prerequisites

- **Does the rule need hysteresis?** A single threshold per axis may flip back and forth while a
  Split View divider is dragged slowly across it. Decide between a dead band and simply accepting
  the flip, and record which — a remount-free crossing (criterion 5) makes a flip cheap.
- **Where does the phone land?** If the measured rule already reaches `stacked` for every phone box,
  `forceStacked` is dead weight. Prove it before deleting it; a 320px phone in landscape is the
  case to check.
- **The two-peer cap is the desk's, not the row's.** `worker-desk.tsx` caps a touch desk at two
  regions via `capped()`. That is a product rule about what a desk offers, not a layout rule, and
  this ticket does not move it — but check it still reads correctly once the desk stops computing
  `portrait`.

## Design reference

[§8 of the desk design](../design.html) draws the two iPad turns. This ticket does not change what
either looks like; it changes what decides which one you get.

## Comments

2026-09-11 — Opened out of DK-06's review pass, where this was recorded as "owed, and it is what
should land before Split View is claimed as supported", and left as prose in a landed ticket's
comments. Brian asked for Split View, so it is a ticket. The `AXIS` table came from the same
review round and is folded in here rather than left loose, because it is the same code.
