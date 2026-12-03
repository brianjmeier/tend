# DK-04 — Drag a selection, or a whole file, onto the board

ID: DK-04
Status: ready-for-human
Created: 2026-09-10
Type: task
Priority: unprioritized
Blocked by: [DK-03](03-file-surface.md) — the selection bubble
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

**The word "pin" is deleted from the product (Brian, 2026-09-10).** "I know part of it is already
built but it went under my radar anyway… the word just doesn't resonate with me. Every time someone
mentions pin, I have to reimagine in my head what it's supposed to mean. Maybe it's just a bad name."
It is also a third meaning for a word Tend already spends twice: a board's *machine pin*
(`TendBoardMachinePin`, `packages/renderer/src/platform/machine-file-links.ts`) and the appearance
pin (`packages/renderer/src/platform/appearance.ts:9`). The gesture is the name: you drag it onto
the board.

**Two directions of pointing, so two cards (Brian, 2026-09-10).** "I feel like it's rare to have an
agent point to a specific section of code, or me the other way around… When I go to the agent I see
that it is more frequent for me to select a section of code. Notice the other way around: I most
likely expect the agent to point to a file instead." So the range card is the human's direction and
a **file card** — new in this round — is the agent's, and the commoner one. The file card "should
render as a way simpler box that just has the file name, maybe the file path if we need to be more
explicit… This is some logic that some file explorers already use on the tabs for each file, so we
can probably use the same idea. It should even look like the tab. Now the board references a file.
If you click it, of course, it will open the file."

Brian also named a case this does *not* need to solve: showing the agent code that is not in the
codebase yet. "That can totally be done already by creating a new file and pointing the agent to
it." Do not grow a paste-a-snippet card for it.

[WB-04](../../whiteboard/issues/04-file-evidence-cards.md) already specifies the code card, in the
old word: "The user or agent pins a file range as a board card containing its path, range and code
excerpt, can connect it to shapes, and can reopen the corresponding file sheet." What it lacked was
a human gesture — and a name that survives being read aloud.

## Problem

Pin was drawn as a button in a bar beside conversational verbs, where it read as a third way to
talk about a selection. Brian asked what it did twice. It is not a conversational verb — it is a
drawing action, and it means nothing when no board is open.

## Outcome

The human picks a selection up and drops it on the board, and gets a code card — path, range,
revision, frozen excerpt. Dragging the **file** itself (its path bar, the way a file explorer drags
a tab) drops a far simpler file card: the file's name, and its path where the name alone is
ambiguous. Clicking either card opens what it names. The board shows where a card will land. The
word "pin" appears nowhere.

## Acceptance criteria

- [x] Dragging a selection onto the board creates a WB-04 evidence card carrying path, range and revision. **The frozen excerpt is not part of it (Brian, 2026-09-10): `retained` is deleted.** A `revision` is sha256 of the file's bytes — a fact to compare, not an address to fetch — so frozen bytes could only come from a store nobody has built. A selection that is unsaved therefore carries *no* revision at all rather than the saved file's: the card still points at the file and the lines, and promises nothing about what they said.
- [x] Dragging the file (its path bar / tab, not a selection) onto the board creates a **file card**: a tab-shaped box carrying the file's name, and its path when the name alone does not identify it. No range, no excerpt.
- [x] Clicking a card opens what it names — the file, at its range where it has one — in the desk's file region, **opening that region where it is closed or on the rail** (fixed 2026-09-11; see the bug below). **On a DETACHED board it opens the desk, not the file (Brian, 2026-09-11)**: a press brings the owning Worker's desk forward in the main window and stops there. See the review round below — the channel that would carry the file across is a shell↔desk contract nobody has built, and the decision is not to build one.
- [x] Both cards are ordinary shapes: placed, moved, connected by arrows, and surviving board reload, per WB-04.
- [x] The drag is legible mid-gesture for both: the lifted card under the cursor, a drop footprint on the board, and a "release to add" affordance. Never the word "pin".
- [x] Both are available **only when the desk has a board** (open or tucked). Neither creates one.
- [x] Where the board is tucked and a drag cannot cross the rail (touch), the selection's own menu carries the equivalent — and so does the file's `⋯`.
- [x] The word "pin" appears in no label, tooltip, docstring or test name this ticket touches; the two existing meanings (machine pin, appearance pin) are the only ones left in the product.

## Open questions / prerequisites

WB-04's evidence-card shape kind has shipped (drawn, hit-tested and connectable on the canvas);
this ticket is the entry gesture, not the shape.

**Resolved 2026-09-10 (Brian): (a) — cards are board-only, and nothing conjures a board.** The design
record §2 no longer says "or by pinning something to it", and DK-02's exception clause is deleted:
a board arrives by the header's shapes glyph or `B`, full stop.

**What is already built, and what is not.** The `evidence` shape kind exists end to end as a
*drawing*: `BoardCanvas.tsx`'s `EvidenceCard` draws a rounded box titled `path:from–to` over
`machine · root`, it is hit-tested, selectable and arrow-connectable, and an agent can create one
through `board.patch` (the verb's catalogue entry in `packages/tend/src/index.ts` documents
`evidence {id, kind, x, y, w, h, source, range, retained, revision}`). What does **not** exist:
any human gesture (this ticket), the excerpt on the card's face, click-to-open, and the daemon
actually keeping the bytes `retained` names — today it is a field name and a test fixture, nothing
holds bytes. Decide inside this ticket whether the file card is `evidence` with no `range` or its
own shape kind; prefer the one that keeps the agent-facing description honest.

## Design reference

[The Worker desk — design record](../design.html) §6, and the artboard *The desk*, which draws the
drag mid-gesture.

## Comments

2026-09-10 — Brian asked what pinning actually was, and on the answer: keep the feature, delete the
word, make the gesture the name, and add the file card as the agent's direction of pointing. The
board-only contradiction is resolved (a). Title and criteria rewritten above.

2026-09-10 — ~~**Decided: the file card is a shape kind of its own, `file`, not an `evidence` card
with its fields left out.**~~ **SUPERSEDED — see "One element, not two" below.** Kept for the
reasoning, which is still the argument against conditional fields; Brian overruled the conclusion.

2026-09-10 — **Decided (superseded): the file card is a shape kind of its own, `file`, not an
`evidence` card with its fields left out.** The ticket asked for whichever keeps the agent-facing description
honest, and that settles it.

`evidence` is declared as "a file range pinned as evidence … whose words are bytes the daemon
retains under `retained`" (`packages/boards/src/board-geometry.ts:116-133`), and its decoder
*requires* `source`, `range`, `retained` and `revision`. A file card has none of the last three: no
range, no excerpt, no bytes to keep, and no moment to stamp — it names a file, and the file is
whatever it is when you click it. Making those three optional would turn one clear sentence in
`TEND_TOOL_DEFINITIONS` into "range and retained are optional, and `retained` is required only when
`range` is present" — the exact shape of conditional that agents get wrong, on the one verb an
agent uses to draw.

Two kinds, two honest sentences:

- `evidence {id, kind, x, y, w, h, source: {machine, root, path, revision}, range, retained, revision}`
  — unchanged; these lines, frozen.
- `file {id, kind, x, y, w, h, source: {machine, root, path}}` — this file, live.

Their source types differ too: an evidence card's source carries the file `revision` it was taken
at, and a file card's must not, because it is not a snapshot of anything.

2026-09-10 — **Two more decisions, from Brian.**

**Shipped in two PRs.** First the `file` kind end to end — the type, the decoder, the canvas, the
`board.patch` description — so an agent can draw one and the protocol change is read on its own.
Then the human drag gesture on top of it. The board protocol is the one thing in this round that
every agent reads, so it gets its own review rather than arriving inside a large gesture diff.

**A card clicked on a DETACHED board opens the Worker's desk, then the file.** The criterion says a
click opens what the card names "in the desk's file region", and a detached board window has no
desk. Rather than making cards inert there, the click brings the Worker's desk forward in the main
window and opens the file in it. It moves focus across windows, which is the honest cost: the card
names a file, and the only place Tend can show a file is a desk.

2026-09-10 — **Built, in two PRs.** The `file` kind (part one) and the gesture (part two).

### How it is put together

The gesture crosses a seam, so the contract sits between the two halves: `packages/kit/src/board-card.ts`
holds what a desk puts on a drag, and both ends read it — the authored desk that writes it and the
renderer's canvas that takes it. **The desk knows what was picked up; the canvas knows the camera and
decides where the card lands.** A card rides a private drag type, so a file dropped from the
desktop, a link or a selection from another app is never mistaken for one, and a malformed payload
is refused rather than guessed at.

The kind rides in a *second* drag type, because `dragover` may read a drag's types but not its data
— that is what lets the board draw the right footprint before the release rather than after it.

**The bubble is the handle** for lines and **the path bar is the handle** for the file, the way a
file explorer's tab is. Neither is offered where the desk has no board: with none there is nowhere
for a card to go, and neither gesture conjures one.

### Not met, and why

**"…and the frozen excerpt."** Nothing retains the bytes. The ticket's own audit says so — `retained`
is "a field name and a test fixture, nothing actually holds bytes" — and the shape schema forbids
carrying them on the card, so a snapshot stays a drawing. The card is created with `retained` naming
what the daemon *would* keep (`<path>@<revision>:<from>-<to>`), and stands on what its face says:
the file, the lines, and the revision they were read at. **Retention is WB-04's remaining half**, and
until it exists no excerpt can appear on any evidence card, however it was made.

**A card's range has no columns**, because an agent-drawn card has only line numbers. Opening one
reveals from the first column of its first line to the first column of its last, so a card is
scrolled to and its lines selected, but the final line's tail is not included. Widening the kit's
reveal contract to "these whole lines" is a change of its own and is not made here.

### What building it changed

**A drop on a canvas with no geometry wrote NaN.** An unmeasured canvas has no camera, and the shape
built from it would have carried coordinates the daemon refuses. Nothing is placed now rather than
something nonsensical — found because the test DOM has no layout, which is the same condition.

**The test DOM was missing its event constructors.** A drag has to be built by hand, since the
library's helpers carry neither a `DataTransfer` nor pointer coordinates — and an event built from
Node's own global is not one happy-dom will dispatch. `Event`, `MouseEvent` and `CustomEvent` are
handed across now, beside the `Window` that DK-03 added.

### Evidence

- [`dk-04-file-card.png`](../evidence/dk-04-file-card.png) — one card in both of its shapes on one
  board: `focus.ts · lines 127–130` with its source beneath, and `prefetch.ts` naming a whole file.

2026-09-10 — **Review on [#115](https://github.com/brianjmeier/tend/pull/115): a file is its whole
source, not its path.** The first cut decided ambiguity by comparing basenames and then skipped a
card whose *path* matched — so two worktrees of the same checkout (`local/checkout-a/src/index.ts`
and `local/checkout-b/src/index.ts`) both printed `index.ts` alone, with nothing on either card
saying which was which. Both are ordinary sources under the new decoder, and the reviewer is right
that it is a normal thing to draw.

Two cards name the same file only when machine, root and path all agree. When they do not, the card
says the **shortest line that tells the colliding cards apart**: the path where the paths differ,
`root/path` where two checkouts share a path, and `machine · root/path` where even the roots are
named alike on two machines. A card that needs none of it still keeps just its name, which is the
whole point of it being simpler than an evidence card.

2026-09-10 — **Brian's design feedback on [#115](https://github.com/brianjmeier/tend/pull/115).**

**The file card is not a tab.** He rejected the literal file-explorer silhouette — top corners
rounded, square at the foot. A thing on a whiteboard is a card standing on its own, so all four
corners are rounded now. The ticket's own motivation says "it should even look like the tab", and
that is what was built; the drawing of it was not what he wanted, and the card is the thing, not the
metaphor.

**The evidence card led with the wrong words.** It printed `path:from–to` trimmed from the front, so
a narrow card read `…ification-center/focus.ts:127–130` — the directories ate the very thing a
reader looks for first. The head is now the file's own **name** with the **lines** at the other end,
never trimmed, and the machine and directories stand in the quiet line beneath. The name gives way
only after the lines have the room they need.

**Still open: the excerpt.** He asks whether the card shows the selected range, what a large range
does, and whether it can scroll. It shows no code today and cannot, because nothing retains the
bytes — see the note above. The question of what it *should* do is put to him on the PR with a
recommendation: a short frozen preview once retention exists, and the card's press for the whole
range in the file region, rather than a scrollable code viewport inside a shape on a canvas that
already pans and zooms.

2026-09-10 — **One element, not two.** Brian, reading the PR:

> The file element that the board patch tool is going to gain here is just one element, right? It
> could either include or not include a range to point to a section of the file but it's not that we
> have two elements: one with the range and one without it. Just double-checking on that because
> that's how it should be. One element.

It was two, and he is right that it should be one. My argument for splitting them — that optional
fields travelling together turn one clear sentence in the draw verb into a conditional — was a real
cost, but the smaller one. Making an agent choose between two spellings of one idea is worse, and it
is exactly the kind of choice that gets made wrong.

**`evidence` is deleted and `file` is the one element**, carrying an optional `range`. Nothing in the
product held an `evidence` shape — no persisted board, no daemon code, only fixtures — so nothing
had to be migrated. One sentence for agents now:

> `file {id, kind, x, y, w, h, source: {machine, root, path}, range?: {from, to}, revision?}` names a
> file as a card — with a `range` it points at those lines, without one at the whole file.

**`retained` is deleted with it.** Asked what it meant, the honest answer was: a handle to bytes the
daemon would keep so a card could show a frozen excerpt — designed, never built, and nothing reads
it. The follow-up mattered more: a `revision` here is `sha256` of the file's bytes
(`file-authoring/file-reference.ts:10`), used once to refuse a stale save. It is **a fact to compare,
not an address to fetch** — so "re-read the file at that revision" is impossible, and frozen bytes
could only ever come from a store nobody has built. Brian's call: drop it. The card keeps `revision`
beside a range as the fact it is, and a preview will show the lines as they are *now*, saying so when
the hash no longer matches. That also removes the hard part nobody had designed — when a blob becomes
collectable, given boards can be dropped into history and restored.

**What the merge made unnecessary.** The disambiguation fix from the review became dead code: two
cards clash only when their names match and their sources do not, so at least one of the machine, the
root and the directory differs — and the merged card prints all three under its name as a matter of
course. The "shortest line that distinguishes" logic is gone. A card too short for that line now
carries its whole identity in a `<title>`, which covers the case the body line cannot.

**The card's two sizes say which it is.** A card naming a whole file is dropped at 40px — room for
the head and no more, which is what keeps it the simpler card Brian asked for. One pointing at lines
is dropped at 72px and has room for the source line. Both are resizable, and the card says as much as
it has room for.

2026-09-10 — **Review on [#117](https://github.com/brianjmeier/tend/pull/117): three findings, all
real.**

**A card's press left the last line out, and a one-line card opened as a caret.** A range is
inclusive, but the reveal it asked for ended at column 0 of the last line. The PR called this a
documented limitation; the reviewer is right that the opening path introduced it, so it is a defect
rather than a caveat. `FileEditorReveal` gains `whole?: boolean` — *the range names whole lines, take
each one entire* — because a caller that knows only line numbers has no honest column to give. The
cue's own reveal is untouched: it has real columns and must still refuse when its lines are gone.

**A card made from an unsaved selection claimed the saved revision.** The lines being carried are
not in that revision, so the card claimed a hash whose content it does not hold — and looked exactly
like a saved card while doing it. An unsaved selection now carries **no revision at all**: the card
still points at the file and the lines and simply promises nothing about what they said. (This was
worse after `retained` went, not better: with no frozen bytes anywhere, the revision is the card's
only claim about content, so a false one is the whole lie.)

**A card on a detached board did nothing.** The PR promised it would bring the Worker's desk forward
and open the file; only the desk's own `boardsFor` was wired, so pressing a card in a detached window
did neither. Half of it is fixed: a press now brings the Worker's desk forward in the main window,
through the port a linked card already uses.

**The other half is a decision, and it is now CLOSED.** Opening the *file* there needs the shell to
ask a desk to open one, and no such channel exists — `DeskProps` has no input for it, and DK-08's
memory and DK-09's session desks each added their own. Building one is a shell↔desk contract, not a
review fix.

2026-09-11 — **Brian: desk-forward is enough.** No channel is added, and this is not deferred work:
a card pressed on a detached board brings the Worker's desk forward and stops there. Criterion 3
above ("clicking a card opens what it names … in the desk's file region") is met on a desk's own
board and is met *to the desk* on a detached one; that is the whole of what it claims now. A person
who presses a card in a detached window lands on the desk holding the file rather than on the file,
which is one press short and no longer counted as owed.

**Also: I pushed unresolved conflict markers** in this file at `b721e48` — `git add -A` staged a
document I had only partly resolved after a merge. Caught by the reviewer's `git diff --check`, not
by me. Resolved in the merge that follows.
2026-09-10 — **Review fix (#115): the rename cost the ellipse and the diamond their edges.**

`placeOf` used to hand `edgeToward` each shape's own `kind`, so a line stopped at an ellipse's rim
and a diamond's facet. Folding `evidence` into `file` replaced that with one literal — `kind:
"card"` for the whole case-group — and every drawn kind was clipped as a rectangle. A diagonal
arrow at an ellipse stopped at the bounding box's corner, detached from the shape it points at.

Each kind carries its own again, and the file card borrows the rectangle's on purpose (it is one).
The regression test names the three answers for a 100×100 shape at the origin pointed toward
(200,200): the rect and the card at (100,100), the ellipse at ~(85.355, 85.355), the diamond at
(75,75) — and it fails on the head that had the literal.

2026-09-11 — **Bug on main, reported by Brian: "the agent can point to files on the board but
clicking them does not open them."**

**Half of it is fixed here: a card was not a door.** `onOpenCard` called `openFile`, which only
records which file is wanted — it never opened the file region. Of the four callers of `openFile`
in the desk, it was the only one that did not: the cue (`revealCue`) and `⌘P`'s picker both call
`openRegion("files")` first, and the file tree is already inside the region. So a card press on a
desk whose file region was closed or tucked set state and showed nothing whatever. On a tablet that
is guaranteed rather than incidental: at 1024 the board and the file never share the screen
(DK-06), so asking for the board puts the file on the rail and EVERY card press there lands on a
tucked region. It now opens the region the same way the reveal does, and is remembered the same
way.

Why the existing test missed it: `"pressing a card on the board opens what it names"` calls
`openFocus(view)` first, so the file region was always already standing and the press only ever had
to change which file stood in it. The two new probes press a card with the region closed
(`desk: null`, a Worker opened as a conversation alone) and with it tucked (at 1024, after the
board). Both were run against the unfixed source first and both failed there.

**The other half is not fixed, and it is a decision.** Brian also saw: *"Could not open the file:
The file machine does not match this context's machine (brian@dev-brian)"*. The card
press is the only `openFile` caller that passes a machine taken from DATA rather than from
`session.machine`, and `desk-backend.ts` refuses any explicit machine that is not the session's.
Cards the desk makes itself stamp `shown.machine`, which came from the session, so they always
match — but a card an AGENT writes carries whatever the agent put in it, and if that is not
character-identical (`dev-brian` against `brian@dev-brian`) the read is refused. That is
exactly the reported case: agent-written cards.

I offered two answers — refuse clearly, or ignore the card's machine — and **Brian took neither**:

> "the tool relies too much on the agent there. We should let the agent decide the machine and we
> should fix with better tool output that if the agent points to a file that's not on disk it
> should know that I won't be able to open it."

So a card naming something not on disk is a legitimate state rather than an error — pointing at a
file on another branch is a reasonable thing to do — and the fix is that everyone is told: the
agent at write time, the person on the card itself. That is
[DK-12](12-a-card-can-name-what-is-not-there.md), which owns it. Nothing about the machine is
changed here.

2026-09-24 — #295's code proof is replayed on current main. Brian's design
check on whether the drag is legible midway through the gesture remains open;
the rendered frames and tests do not answer that human judgment.

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: M · Haiku 4.5 · low effort — Verified via grep (kind: "file" in board-geometry.ts); closing pass only.

Definition gaps:

- Excerpt/retention on the card face is explicitly out of scope pending WB-04's retention store — correctly left as WB-04's, not a gap in this ticket.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — Criterion 5's drop footprint is a regression guard in [BD-06](../../board/issues/06-live-move-and-connectors.md): moved shapes go solid during a drag, while creation previews and this footprint stay dashed.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (not merged yet): #3. A file card pressed on a detached board now has its test
  (`DetachedBoardWindow.test.tsx`, "a file card pressed here brings the Worker's desk forward in
  the MAIN window — and stops there").
- **Needs Brian:** criterion 5. The drag shows a dashed drop footprint and a copy cursor. There is
  no custom drag image, and no "release to add" label. Say whether that meets "the lifted card
  under the cursor, a drop footprint, and a 'release to add' affordance". If it does not, the rest
  is owed work and needs a ticket. BD-06 already guards the footprint.
- **Not closable until he answers criterion 5.** If he accepts, it closes when `claude/close-gaps-desk` merges.
