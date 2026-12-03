# DK-01 — Size and tuck the desk's regions; retire the layout presets

ID: DK-01
Status: ready-for-human
Created: 2026-09-09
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
divider evens the row out. The conversation is a peer like any other and tucks whole, composer
included; a global compose binding brings it back focused in the composer from any layout. The
segmented control is gone.

## Acceptance criteria

- [x] Dividers between the desk's regions, dragged to size, with a minimum per region.
- [x] Dragging past that minimum snaps the region to an edge rail (28px desktop) rather than clamping — a tucked stub keeps the region's name, icon, key and live state.
- [x] A tucked conversation shows that it has new activity — **derived, not assumed**: the wire carries no per-conversation unread count and the kit's `unread` dot is scoped to inbox rows, so the desk remembers the conversation's revision at the moment it was tucked and wears the dot while the live revision is past it.
- [x] Back from a tuck: click the stub, drag it out, press its key, or double-click any divider to even out. *(The stub's key label is drawn; the bindings themselves are DK-02's, except ⌘J below.)*
- [x] The conversation has no special minimum: dragging past it tucks the region whole, composer included, exactly like a file or board.
- [x] A global compose binding restores the conversation from any layout, with focus in the composer. `⌘J`, confirmed collision-free.
- [x] An unsent draft survives a tuck and restore: **nothing unmounts.** A tucked region's node stays in the tree behind `hidden`, so the draft, the scroll position and anything running keep going; the kit test asserts the node is still there. *(Amended 2026-09-10 by [DK-06](./06-ipad.md): the scroll position does NOT survive, and until then neither did the hiding. `hidden` is an attribute whose whole effect is a UA `display:none` rule, and the `flex` utility beside it outranked that — so a tucked region stood at zero width, in the tab order, in the a11y tree, and painting anything absolutely positioned that escaped its box. It is a real `display:none` now, and the browser drops the scroll offset with the box. The draft, the React state and anything running still survive, which is what one list was for.)*
- [x] Mid-drag the yielding region is visibly yielding (fade plus a "release to tuck" affordance) so the gesture is discoverable without a tooltip.
- [x] `Even / Files / Board / Chat` is removed; "even out" survives only as the divider double-click.
- [x] Nothing vanishes at any divider position — a tucked region is a named stub on the rail, one press from the row.
- [x] Rendered evidence at 1440×900 for: even, file-dominant, board-dominant, and one region tucked.

## Open questions / prerequisites

Today's divider clamps: `PaneTree.tsx:252-290` passes a `floor` into `onAdjust` so a neighbour
never collapses, and that divider is the shell's top-level tile split, not a desk's. Both the
in-desk divider and the past-the-floor tuck are new. Decide whether the kit primitive is shared
with `PaneTree` or separate.

**Decided 2026-09-10 (Brian): pure peer, plus a global compose key.** Chat gets no composer-only
exception — no floor of one input row, no composer stub on the rail. Tucking the conversation hides
the composer, and the cost §12a names is paid down by a binding that restores the region focused in
the composer from any layout, rather than by an exception to the peer model. The design record §12a
should be read as resolved this way.

Only right-side tucking is drawn; a left tuck would collide with the app's own rail (§12d).

The composer question that held this at `needs-info` is answered above; the tuck was already decided
(see the design record §3 for the two alternatives that were rejected). The whole ticket can now be
built as written. The only open item left is an engineering one: whether the kit primitive is shared
with `PaneTree` or separate.

## What building it changed

**A divider moves more than its two neighbours.** The first pass resized pairwise, and the desk was
unusable: three regions at 1196px with floors that summed to 1180 meant every drag ended in a tuck.
The row now **cascades** — the side being pushed gives up space in order, the neighbour first and the
region beyond it once the neighbour is at its floor — and only when everything on that side is at its
floor does the neighbour yield and a release tuck it. `resizeRow` in `packages/kit/src/regions.tsx` is
that arithmetic, tested on its own.

**The floors are a floor of usefulness, not of comfort.** The old preset table's numbers (500 · 300 ·
200) were the widths a surface *wanted*; reused as tuck thresholds they left a 1440 window with 16px
of play. They are 380 · 280 · 260 now — below these a region is a stub pretending to be a region — and
a 1440 window keeps about 280px of ordinary sizing room.

**A tucked region was remounting, which is the one thing this ticket cannot allow.** The first pass
rendered open regions and tucked regions from two arrays; React keys only match *within* an array, so
every tuck was an unmount and every restore a fresh mount — a new CodeMirror, a fresh `filesRead`, and
the composer's draft gone. Both the kit test and the desk test asserted only that *a* node existed,
which a remount satisfies. It is one list now, a tucked region being the same element wearing
`hidden`, and the tests count mounts and read the draft back.

**The gesture leaves React.** A drag used to write a new layout on every `pointermove` — the whole
desk re-rendering per event, and three window listeners rebound each time. It now writes `flexGrow`
straight to the elements inside a rAF and commits **once**, on release. That is also what makes
`onLayout` safe for DK-08 to point at the daemon: it is a settled value, not a 120 Hz stream.

**The row learns its own width.** Stacking was decided by the phone's media query (<700px), which
left the 700–1000px band laying three regions with 920px of floors into 800px with no scroll. The row
observes itself and stacks when it is narrower than its open regions' floors together; the `stacked`
prop remains only as the phone's explicit override.

**The kit gained a primitive, not the desk.** `RegionRow` (`packages/kit/src/regions.tsx`) is separate
from the shell's `PaneTree`, which was the open question here: `PaneTree` splits *tabs* at the window
level and clamps at a floor, this splits *regions* inside one desk and tucks past it, and the kit may
not import the renderer anyway. Its layout is `{ sizes, tucked }` and can be lent from outside
(`layout` / `onLayout`), which is the seam [DK-08](08-the-desk-remembers.md) needs to remember a desk
per Worker.

## Left for later, deliberately

Two reviews raised these; they are real and none of them belongs in this ticket:

- **A shared `usePointerDrag`.** There are now four hand-rolled "pointerdown → window move/up →
  cleanup" blocks in the tree (`regions.tsx`, `PaneTree.tsx`, `SheetSplit.tsx`, `Shell.tsx`), each
  dropping something different. One kit hook would collapse all four. This one has `pointerId`,
  `pointercancel`, Escape and a `button !== 0` guard, which is the most complete of them; the
  consolidation is its own change.
- **The composer's draft has no store.** The draft survives a tuck because nothing unmounts — but it
  still dies when the Worker is switched or the desk is closed, where the file editor's draft
  survives both (it has a `DraftStore`). Giving `Composer` the same seam would be strictly better
  than mount-preservation, and belongs with DK-08's memory.
- **"Region" is overloaded.** `RegionProps` / `RegionStage` in `view.tsx` mean *a context view's
  page*; `DeskRegion` / `RegionRow` mean *a column inside one desk*. Both are the product's words —
  the spec says "a desk is peer regions" — so neither was renamed; the kit's docstring says which is
  which.

## Evidence

At 1440×900, `visual.html?state=desk-workers&layout=x1workers&ui=cue`, driven through real pointer
drags. **Re-shot 2026-09-23** against [DK-11](11-the-row-measures-itself.md)'s floors (560 · 560 · 280):
a 1440 window with the sidebar gives the desk about 1196px, so three regions no longer stand across
it — the row holds two, and the third is on the rail. Each frame is therefore two peers plus the
rail, which is what the desk does at this width today; the earlier three-across frames cannot be
reproduced on main.

- [even](../evidence/dk-01-even.png) — the file and the conversation at equal shares after the
  divider's double-click, one hairline, no preset switcher in the header
- [file-dominant](../evidence/dk-01-file-dominant.png) — the divider dragged right ·
  [board-dominant](../evidence/dk-01-board-dominant.png) — the board beside the conversation, dragged
  wide, Files on the rail
- [mid-drag](../evidence/dk-01-releasing.png) — the yielding conversation faded, *release to tuck* on it
- [tucked](../evidence/dk-01-tucked.png) — Files on the right rail as a named, keyed stub; the
  conversation fills the desk

## Design reference

[The Worker desk — design record](../design.html) §3, and the artboards *The desk* and
*Dragged to fill*.

## Comments

2026-09-09 — Opened from Brian's review: "just like the board can take over the fullscreen by
simply dragging the edges, the chat and the file should be able to do the same."

2026-09-10 — Brian resolved the composer question: the conversation is a pure peer and tucks whole;
a global compose binding, not a layout exception, keeps typing one keystroke away. Status moved to
`ready-for-agent`.

2026-09-10 — **Review on [#108](https://github.com/brianjmeier/tend/pull/108): three findings, all
real, and the first is the one this ticket is about.**

**P1 — the width threshold remounted every region.** The stacked layout was its own early return
rendering `body` alone, while the row branch rendered `[placed, rail]`. React reconciled one array
against two children, matched nothing, and threw the tree away — so a desk that narrowed past its
floors (a window resize does this by itself) restarted every region and took the unsent drafts with
it. That is precisely the promise the acceptance criterion above makes, and it was false in the one
case nobody clicked through.

There is one structure now: the same container with the same child slots, and only the classes and
what goes in `placed` differ. The regression types into a region, crosses the threshold both ways,
and asserts one mount and the same input element with its text still in it.

**P2 — a cancelled drag collapsed the row.** The gesture handed the elements back to React by
*deleting* `flex-grow`. React had recorded the pre-drag value as the current prop, so where it saw
no change to make it wrote nothing, and the section stayed at `flex-grow: 0`. Escape and
pointercancel commit no layout, so they left the whole row at zero. The elements are handed back at
the shares React last rendered instead, and its own diff decides the rest.

**P2 — a tucked region had no way back when stacked.** The stacked return omitted the rail while
still marking tucked regions hidden, so a phone that tucked Files lost both the region and its
restore control. The rail now lies along the foot in that layout and *sticks* there — otherwise it
would sit below a whole conversation — with its stubs upright rather than turned on their side.

All three regressions were checked against the unfixed source before being trusted: 3 fail there,
17 pass here.

2026-09-24 — Current-main replay of #295: the opaque desk memory now keeps the
conversation revision at the moment chat is tucked. A reopened desk compares
new activity against that saved revision; restoring chat clears it. Version 1
desk bytes still open with their layout, starting a baseline at that mount
because their earlier tuck revision was never recorded. The remount test was
red before this change and passes with version 2 memory. The design check on
⌘J following the last focused desk remains open for Brian.

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: S · Haiku 4.5 · low effort — Nothing left to implement; this is a status-line/README update — close the ticket and flip its README row to done.

Out of date:

- Status: ready-for-agent is stale — every acceptance box is checked, evidence is rendered (dk-01-even.png etc.), and PR #108's three review findings are recorded as fixed with a regression suite (3 fail unfixed / 17 pass fixed, per the ticket's own comment).

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — There is no Inbox on main, and Brian removed the concept from the backlog. The kit's `unread` dot is no longer "scoped to inbox rows". The desk's tucked-conversation dot is now its main use. See [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (a local branch, not merged yet). This ticket closes when that branch merges.
  - #3: the rail's activity dot now shows for a conversation that reaches the rail any way at all:
    tucked at mount, tucked by a lent arrangement after mount, or tucked by the desk itself. The
    baseline is read off the regions as drawn (`desk-standing.ts`, `desk-standing.test.tsx`).
  - #4: the stub drag-out is tested (`regions.test.tsx`).
  - #6: `⌘J` works across the whole window and lands focus in the composer. Only a desk that is on
    screen answers it (`DeskProps.active`, `desk-compose-key.ts`). Tests in `worker-desk.test.tsx`
    and `DeskStage.test.tsx`.
  - #11: the evidence is re-shot at 1440×900 against DK-11's floors (two peers plus the rail).
  - #19: Status is flipped on the branch.
- **Moved:** #16 (a shared `usePointerDrag`) → [DK-16](16-shared-pointer-drag.md).
- **Needs Brian:** sanity-check the window-wide `⌘J`. The desk that answers is the on-screen desk
  that last held focus, or else the first one mounted. Say whether the shell-wide keymap in
  [DK-24](24-shell-wide-keymap.md) should own it instead. This does not block the close.
- The gap pass's ticket-text edits (Status, the Evidence section) were made on `claude/close-gaps-desk` and are not
  repeated here.
