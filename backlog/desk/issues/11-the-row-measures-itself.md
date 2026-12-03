# DK-11 — The row measures its own box, so a desk that is not the screen lays out honestly

ID: DK-11
Status: in-review
Status was: built — evidence below
Created: 2026-09-11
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

- [x] `RegionRow` takes no `axis` prop. The row decides across / down / stacked from its own
      measured box and its regions' declared floors.
- [x] A box that is wide enough stands its regions **across**, whatever the screen's orientation —
      including on a portrait iPad where the desk is the full width.
- [x] A box too narrow to hold the width floors but tall enough for the height floors stands them
      **down**, whatever the screen's orientation — including a narrow Split View column on a
      landscape iPad. This is the criterion Split View support rests on.
- [x] A box that holds neither **stacks and scrolls**. `stacked` as a forced prop stays only if the
      phone still needs it; if the measured rule reaches the same answer, it goes too and the
      docstring says so.
- [x] Crossing any of those thresholds — by a window resize, a Split View divider drag, or a device
      rotation — **preserves region identity**: no remount, and a draft typed into a region survives
      the crossing. (This is DK-01's #108 finding; it must not regress, and the thresholds are now
      reachable by more gestures.)
- [x] The measurement does not thrash: a box sitting exactly at a floor does not oscillate between
      two layouts, and the observer is not read mid-drag.
- [x] `Screen.portrait` is deleted if this leaves it with no readers; if something else still needs
      it, say what and why it is not this rule.
- [x] **Folded in from DK-06:** the eight `down ? … : …` branches in `regions.tsx` (lines 213, 219,
      245, 256, 391, 398, 401, 480 as of `50218ac`) become one `AXIS` table naming each pair once.
      Every Tailwind class string stays a **literal** in that table — the scanner cannot see a
      computed one. Done here rather than separately because this ticket rewrites that code anyway.
- [x] Rendered evidence: the same desk at the same screen in a wide box and a narrow one, showing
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

## Built

2026-09-11. `RegionRow` measures its own box with one `ResizeObserver` and answers `across` /
`down` / `stacked` itself; `data-region-row` carries that answer, so `"row"` and `"column"` are
now `"across"` and `"down"`.

**The floors had to move, and that was a decision.** The rule is "across where the box holds the
regions' width floors", and the desk's floors were 380 · 280 · 260 — so a portrait iPad at 834px
*does* hold a pair (640) and would have stood them across, quietly reversing DK-06's decision that
portrait gets a column. Either the numbers were wrong or the decision was. **Brian's call
(2026-09-11): the numbers were.** They are now 560 · 560 · 280, so either pair needs 840 — above
834 and below 1024, which is exactly the gap between the two iPads. The board moved with the file
because it pairs with the conversation on a tablet too, and at 280 + 280 the portrait board desk
would have stood across while the file desk stood down.

**What that changes beyond the iPad, stated plainly:** `min` is also the floor a drag tucks past,
so the file region now tucks at 560 rather than 380. And three regions need 1400 across instead of
920 — so a desktop window between those two now runs its desk DOWN where it used to run it across.
At 1100 that desk was giving each region 367px, under every floor in the table, so this is the rule
being applied rather than a new concession; but it is a visible change on narrow desktop windows
and it was not separately asked for.

`Screen.portrait` is deleted: the desk was its only reader.

**The phone keeps its `stacked` prop**, and the open question above is answered: measurement alone
would stand a phone's regions in a sized column (390×844 holds two 200px height floors easily).
That a finger gets a scrolling stack instead of two draggable dividers is a product decision
(DK-01), and a row cannot measure it. A test says so in those words.

**Hysteresis was not needed.** The observed element is sized by its parent, so which way its
children stand cannot change what was measured — there is no loop to damp. `>=` throughout gives a
box sitting exactly on a floor one answer; a test reports the same size twice and then one pixel
under.

### Tests

Seven new probes in `regions.test.tsx`, and DK-06's column tests now reach the column by
measurement rather than by a prop. All seven were run against the unfixed source first: the Split
View one answered `stacked` where it should answer `down`, and the rest answered `row` where the
layout now has a name. `worker-desk.test.tsx`'s two iPad tests assert the same layouts with no axis
passed.

`examples/contexts/brian/lib/test-dom.ts` gained a `ResizeObserver` that reports the screen as the
box. happy-dom lays nothing out, so its own observer registers and never fires — harmless before
this ticket and not harmless now, since a row that is never told its size takes the default and
every desk test would read as passing for the wrong reason.

### Evidence

One screen, one desk, one state — only the box differs. 1440×900 both times.

![The desk in a full window](../evidence/dk-11-wide-box.png)

*`layout=x1workers` — the box is the window, holds 840, and the file region stands BESIDE the
conversation.*

![The same desk in half a window](../evidence/dk-11-narrow-box.png)

*`layout=x2workersplit` (added for this) — the same desk in half of the same landscape window,
about 600px, under 840. The file region stands ABOVE the conversation with a horizontal divider.
The screen never changed; the box did. This is the frame the old rule could not produce.*
