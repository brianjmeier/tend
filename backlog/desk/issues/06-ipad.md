# DK-06 — The desk on iPad, both orientations

ID: DK-06
Status: ready-for-human
Created: 2026-09-09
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

- [x] Landscape (1024×768): two regions plus a 44px edge rail for the third; the app rail folds to a back chevron; `+` and `⋯` are 44px; the divider is drawn ~12px with a 44px hit zone.
- [x] Portrait (834×1194): one region above the conversation with a horizontal divider and a 44px bottom rail; dragging to either edge fills; a rail stub dragged up takes the region slot.
- [x] Selecting code raises the **system edit menu** with our verbs added as items — the primary verb (add the range to the conversation) and Copy link — alongside UIKit's own Copy / Look Up. No bubble of ours is drawn on iPad, and there is never a doubled menu.
- [x] Our items read the same as the desktop bubble's: same verb wording, same range-and-provenance result in the composer chip; only the container differs.
- [x] ~~Demonstrate the menu on a real iPad (or the simulator with a note saying which), including a selection near the pane edge and near the screen edge, where UIKit places the menu itself.~~ **WAIVED (Brian, 2026-09-11) — accepted unverified.** The demonstration did not happen and this box records that decision, not a passing run. The Swift half has never been compiled: it was written in a Linux container with no macOS, Xcode or iOS SDK. Both `TendEditMenu.swift` and `apps/mobile/web/src/native-edit-menu.ts` now carry that warning at the top, with the checklist for whoever next has a Mac — the two verbs at the head of UIKit's menu with *Copy link* greyed, a selection near the pane and screen edges, and whether presenting the menu moves DOM focus out of the editor (if it does, the menu comes up empty, because the web half withdraws our verbs on focus loss).
- [x] The cue's lens line is 44px on touch and its dismiss is a tap target; tapping the lens selects the cued range, which raises the system menu — the same one path as a manual selection (DK-03's "one bubble serves both", read through the menu).
- [x] Open in editor does not appear on iPad.
- [x] Landscape never shows board and file together: the third region is always the rail stub, and the rail makes it one tap away.
- [x] Rendered evidence at both sizes, including one tucked region per orientation.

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

2026-09-10 — **Built.** Branch `claude/dk-06-ipad`, stacked on `claude/dk-04-drag-gesture`.

### The screen, read once

The desk had its own copy of the phone's media query, with a docstring saying why: "the served
`tend/kit` catalogue does not carry `useScreen` (a reported gap)". That gap is closed —
`useScreen` and `readScreen` are kit exports and are in `CONTEXT_VIEW_MODULES`, so a context view
reads the screen the way the shell does and the copy is deleted.

`Screen` gained one field, **`portrait`**, because the two iPads are the same width rule: 834 and
1024 are both `tablet`, and only the turn separates them. Everything below reads that one answer:

| | `kind` | the desk |
| --- | --- | --- |
| a window | `desktop` | the row, as it was |
| iPad landscape 1024×768 | `tablet`, not portrait | the row, `touch`, two regions |
| iPad portrait 834×1194 | `tablet`, portrait | the **column**, `touch` |
| phone 390 | `phone` | the scrolling stack, as it was |

`touch` is now *a phone or an iPad* everywhere it decides a size — the kit's presses, the desk's
boxes, the tree's rows, the find field. The stylesheet already had the right variant for this
(`touch:` = `data-phone` or `data-tablet`, design-system.css); the desk was wearing `phone:` on
rows a finger presses, and now wears `touch:`.

### The column

`RegionRow` gained an **`axis`**. `"column"` is the same primitive turned on its side: the same
divider arithmetic (`resizeRow` never knew which axis it was on), read down `clientY` instead of
across `clientX`; the divider drawn 12px with a 44px hit zone above and below; the rail at the
**foot** rather than the right edge, with its stubs upright. Dragging past a floor tucks, the way
it always has — which is exactly the "drag the divider to the top and the conversation fills"
the design record draws. A region names its column floor with `minBlock` (a height; `min` is a
width and says nothing about a divider that moves the other way).

The phone's `stacked` is untouched and is a different thing: it scrolls and cannot be sized.

### Two regions, and never the file with the board

Brian's decision, implemented as **one rule**: on an iPad the file and the board are *alternates*.
Standing one puts the other on the rail, one tap away. Three narrower regions never arises, so the
two-region limit is not a separate cap to maintain — and portrait, where one region stands over the
conversation, is the same rule read down the column.

It applies at two moments, and they are different:

- **A hand opens a region** — the board's door, `B`, the rail stub, ⌘P. The alternate goes to the
  rail and that IS written: the person chose the board.
- **A desk ARRIVES holding three** (a turn, or the same remembered desk carried from a window).
  Here the limit is a **reading**, not an edit: the desk keeps the arrangement it was given and
  draws two of it. Turn back and all three stand again. DK-08 will carry exactly this layout
  between a window and an iPad, and it must not lose a region on the trip.

### The lens line

DK-10 left half of this: "a lens line wider than a narrow editor is DK-06's — the touch sizes and
the wrap". Both are here. Under a finger the row and each of its verbs are 44px (`cm-tend-touch`,
off the same one screen read). The wrap needed the other half of DK-10's finding: a CodeMirror
block widget is laid out against the DOCUMENT's width — the longest line — so nothing inside it
can tell how wide the reader's box is. The scroller can, and now writes it as `--tend-lens-max` in
CodeMirror's own measure phase; the row wraps inside that. (DK-10 tried `position: sticky` and
backed it out because a row wider than the editor could then never be scrolled to. Wrapping means
it never is.)

### What the round revealed

**A tucked region was not actually hidden.** The section wore the `hidden` *attribute*, whose whole
effect is a UA `display:none` rule — and the `flex` utility beside it outranks that. So every
tucked region has been standing at zero width: in the tab order, in the accessibility tree, and
painting anything absolutely positioned that escaped its box. The iPad is where it shows, because
tucking is routine there: the first landscape shot with the board open had **the file region's
selection bubble floating over the rail** beside the canvas. `hidden` now means `display:none`.
What that costs is the scroll offset, which the browser drops with the box; DK-01's docstring
claimed it survived and no longer does. For a region that is not on screen that is the right trade,
and everything else it holds — a draft, React state, a running terminal — still survives, which is
what one list was for.

### Open in editor

Already absent, everywhere: `grep -rn "Open in editor" packages/ apps/ examples/ native/` finds
nothing. It went with §9's deletions in DK-03/DK-07, so there is nothing on iPad to hide.

### The native plugin — built, and NOT verified here

The whole path is written and the half that can be tested here is tested. **The Swift is not
compiled or run** — this container has no macOS, no Xcode and no iOS SDK — so treat the last step
as owed, not done.

- **The contract** is the kit's (`packages/kit/src/edit-menu.ts`): a host is *installed* by a
  shell, and the FileEditor draws **no bubble at all** where one stands. It offers the same verbs
  in the same words — *Put these lines in the conversation*, *Add these lines to the board*, and
  *Copy link* present-and-refused exactly as the bubble has it — and withdraws them when the
  selection goes. Tested against a fake host.
- **The page's half** is `apps/mobile/web/src/native-edit-menu.ts`, installed from `main.tsx`, and
  absent everywhere but the iOS shell. What crosses is an id and a title; what comes back is an id.
  **The verb itself never leaves the page**, so the native side can only ever name something
  already offered — a withdrawn verb cannot be run by a late press. Tested.
- **The native half** is one Swift file (`native/tend-shell/ios/TendEditMenu.swift`) compiled into
  the generated app target. It hears the page on the web view's own message handler and inserts a
  `UIMenu` into `.standardEdit` from `buildMenu(with:)`. **There is no Tauri plugin and no ACL
  surface** — nothing here needs the daemon, the filesystem or a command, so adding a plugin, a
  capability and a permission for a menu would be surface for its own sake. (Tauri's *inlined*
  plugins cannot carry Swift anyway: `InlinedPlugin` has no `ios_path`.)
- **The seam** is the repo's own: `patchApple` adds our source directory to the app target and
  `patchAppleMain` puts the one bootstrap call at the top of the generated entry point, both
  idempotent, both refusing loudly on template drift the way the Android patches do. Tested.

**What Brian needs to do**, on a Mac with Xcode: `bun apps/mobile/build-ios-sim.sh` (or
`build-ipa.sh`), then select code in a Worker desk's file region. Expected: UIKit's own menu with
*Put these lines in the conversation* and *Add these lines to the board* at its head, *Copy link*
greyed, and **no bubble of ours anywhere**. The two criteria still open above are that pass —
including the shots near the pane edge and near the screen edge, where UIKit places the menu
itself. If the swizzle is wrong, the failure is benign and visible: the system menu appears with
Copy and Look Up and none of our items, and nothing else on the desk changes.

### The review pass

`/simplify`'s four readers found nine things worth changing, and three worth arguing about. Fixed:

- **The edit-menu installer was on the served view catalogue.** `host` is one mutable module slot,
  so a context view could have installed a host of its own, suppressed the selection bubble in
  every editor in the app, and quietly received every selection's verbs. It is off the catalogue
  and off the kit index now, reached by path the way the renderer's bootstrap reaches
  `installScreenMark` — which is not on the catalogue either, for the same reason.
- **A second selection on the same LINES was offered the first one's columns.** The effect's key
  carried the line numbers and the items closed over the share captured when they were offered.
  The verbs read the live selection when they are pressed now, and there is a test for exactly
  that case.
- **`readScreen` allocated a key string and hit a Map on every render** — it *is* the
  `useSyncExternalStore` snapshot, and one of its callers is `Row`, per list item. One cached
  answer, compared field by field.
- **The turn is only asked of a tablet.** A desktop window taller than it is wide no longer
  changes its snapshot identity and re-renders every `useScreen` consumer for a field none of them
  read.
- **`Screen.touch`**, so the finger rule (`kind !== "desktop"`) is spelled once in the module whose
  job that is, rather than at each call site.
- **The lens measure is keyed and only written when it moved** — the listener hears every
  keystroke, and was queueing two identical measures per frame and re-styling the editor's root
  each time.
- **The two-peer limit is written as arithmetic, not only as the files↔board pair.** The doors
  already name Web (SS-03) and Terminal. `ALTERNATE["terminal"]` is `undefined`, so the pair alone
  would have let a third region onto an iPad in silence the day either lands, with no test failing.
- **The Swift swizzle could have landed on `UIResponder`.** `buildMenu(with:)` is declared there,
  so `class_getInstanceMethod(WKWebView.self, …)` answers with the superclass's method wherever
  WKWebView does not override it — and exchanging that would have swapped the method for every
  responder in the process. It adds the method to `WKWebView` first.
- Smaller: one axis reader shared by both gestures, `withdraw` as `offer([])`, the chosen-callback
  removed on uninstall, and the module docstring, which still said JavaScript reads only the phone
  rule — it now decides the axis, the touch sizing and the cap.

Not taken, deliberately, and each is a real point:

- **"Let the row measure its own axis rather than being told."** `RegionRow`'s docstring already
  says the stacking decision "belongs to the row, not to a media query about the window, because a
  desk is not the screen" — and `axis` is exactly such a media query, so a desk in iPad Split View
  gets the screen's turn rather than its own box's. That is right, and it is bigger than this
  ticket: it would replace `axis`, `Screen.portrait` and `minBlock` with one measured rule
  (across when the box holds the width floors, down when it holds the height floors, stacked when
  neither). **Owed, and it is what should land before Split View is claimed as supported.**
- **"Key the CodeMirror touch rules on `data-phone`/`data-tablet` instead of a class React
  toggles."** The mark is already on `<html>` and the stylesheet already keys on it, so the prop,
  the effect and the class are three parts restating one bit. The reason not to, today: it needs a
  live check that style-mod substitutes `&` in an ancestor selector, and the form that is here is
  the one the evidence above was taken against.
- **"One `AXIS` table instead of sixteen `down ?` branches in `regions.tsx`."** It would read
  better. It is also a mechanical rewrite of every class string in the file, and Tailwind's scanner
  needs each one to stay a literal — worth doing on its own, not inside this.

### A second review round (#119)

**The verbs were offered for a selection the editor no longer owned.** The system's edit menu is
ONE menu, shared by every editable on the page, and `offering` read only the retained CodeMirror
range. CodeMirror keeps that range after the caret leaves — which is right for the bubble, whose
whole job is to hang at the lines it names — so selecting text in the conversation composer left
the file's verbs standing, and the native half would have put them on *that* selection's menu. The
Swift side cannot tell: it applies whatever it holds to the webview's next edit menu.

Scoping belongs on this side, then. The editor reports the focus change CodeMirror already tracks,
and the verbs are offered only while the caret is in it. The bubble is untouched — it still hangs
at the lines whether or not the caret has wandered, because a bubble is *of* the editor rather than
of the page.

The regression focuses the editor, selects, moves the caret to another field, and asserts the host
holds nothing while `hasFocus` is false — then that the verbs come back. It fails without the
scoping. It also caught that three of the edit-menu tests were selecting in an editor nobody had
focused, which is not a selection a hand can make; they focus it now.

### Evidence

At `visual.html?state=desk-workers&layout=x1workers`, with the harness's new `ui=board` (it
presses the board's door after the cue, which is what puts the file on the rail):

- [`dk-06-landscape.png`](../evidence/dk-06-landscape.png) — 1024×768, `ui=cue`: the file beside
  the conversation, the app rail folded to the tablet's one-pane bar, the path bar and the lens
  line at a finger's size. The bubble is drawn because a browser has no system menu to join.
- [`dk-06-landscape-board.png`](../evidence/dk-06-landscape-board.png) — 1024×768, `ui=board`: the
  board and the conversation, the **file a stub on the 44px rail** at the right. Board and file
  never share the screen at 1024. The divider between them is 12px (measured: x=553, w=12) and the
  rail is 44 (x=980, w=44).
- [`dk-06-portrait.png`](../evidence/dk-06-portrait.png) — 834×1194, `ui=cue`: one region above
  the conversation, the divider horizontal, a full code line still fitting across.
- [`dk-06-portrait-board.png`](../evidence/dk-06-portrait-board.png) — 834×1194, `ui=board`: the
  board over the conversation and the **file on the 44px bottom rail**.

### What is still owed

**The device pass** is **WAIVED (Brian, 2026-09-11)** — accepted unverified; see the criteria above. The Swift has still never been compiled, and both native sources say so at the top, with the checklist for whoever next has a Mac. Nothing here is waiting on it.

**A rail stub dragged up takes the region slot** works (the stub's drag-out reads the column's
axis), but a *drag* is not proved by a screenshot and happy-dom lays nothing out, so it is proved
in `regions.test.tsx` with measured heights rather than in evidence — *"a rail stub dragged UP takes
the region slot, at the average share of the column, and a sideways pull leaves it on the rail"*
(added 2026-09-23; the 2026-09-22 proof found this sentence claimed a test that did not exist).

**The row should measure its own axis** — per the review pass above, a desk that is not the whole
screen (iPad Split View, Stage Manager, a detached window) reads the screen's turn rather than its
own box's.

2026-09-11 — **Brian: Split View IS supported, so this is work.** It is no longer a note in a landed
ticket's comments: it is [DK-11](11-the-row-measures-itself.md), which owns replacing `axis`,
`Screen.portrait` and `minBlock` with one rule the row measures for itself, and folds in the `AXIS`
table this ticket left (the eight `down ?` branches), since that code is rewritten either way.

2026-09-24 — #295's code proof is replayed on current main. Brian's
acknowledgement of the declined simplification remains open. The real iPad
menu run is still the separately recorded waived criterion, not a passing test.

### Historical planning-branch notes carried from 242d0cac4

**A rail stub dragged up takes the region slot** works (the stub's drag-out reads the column's
axis), but a *drag* is not proved by a screenshot and happy-dom lays nothing out, so it is proved
in `regions.test.tsx` with measured heights rather than in evidence.

2026-09-11 — **Brian: Split View IS supported, so this is work.** It is no longer a note in a landed
ticket's comments: it is DK-11 (closed 2026-09-23), which owns replacing `axis`,
`Screen.portrait` and `minBlock` with one rule the row measures for itself, and folds in the `AXIS`
table this ticket left (the eight `down ?` branches), since that code is rewritten either way.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **done**.
Assignment: XS · Brian (human) · low effort — Only the device-verification step is outstanding and it needs a physical Mac; the rest is done. modelRationale: an agent can prepare nothing further here — the code and checklist are already written.

Definition gaps:

- The native iOS half (TendEditMenu.swift) is explicitly WAIVED/accepted-unverified by Brian on 2026-09-11 because the container has no macOS/Xcode/iOS SDK to compile it — this is a real, named gap the ticket itself flags for whoever next has a Mac, not an oversight. Keep it open as a standing note rather than reopening the ticket.

Proposed acceptance criteria:

- [ ] When a Mac becomes available: compile and run apps/mobile/build-ios-sim.sh, select code in a Worker desk's file region, and confirm UIKit's own menu carries the two Tend verbs with no bubble drawn — exactly the checklist already written at the top of TendEditMenu.swift and native-edit-menu.ts.

Needs Brian:

- A human with a Mac/Xcode needs to actually run the compiled iOS build once to close the waived verification step; nothing else here needs Brian.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (not merged yet): #2. The test "a rail stub dragged UP takes the region slot, at
  the average share of the column, and a sideways pull leaves it on the rail" now exists in
  `regions.test.tsx`. The branch also corrects the ticket's sentence that claimed the test already
  existed.
- **Moved:** #15, the declined "key the CodeMirror touch rules on `data-phone`/`data-tablet`"
  simplification → [DK-17](17-touch-rules-on-the-screen-mark.md) (`needs-info`).
- **Needs Brian:** say whether the simplification is wanted. If not, DK-17 closes as `wontfix`. The
  iOS device run stays under his 2026-09-11 waiver.
- **Closes when `claude/close-gaps-desk` merges.**
