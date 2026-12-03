# DK-08 — A new Worker opens as a conversation, and the desk remembers what you opened

ID: DK-08
Status: in-review
Status was: built — evidence below
Created: 2026-09-10
Type: task
Priority: unprioritized
Blocked by: [DK-01](01-peer-regions.md) — the regions and their sizes, [DK-02](02-open-a-region.md) — the doors that open one
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Opus 5.5
Effort: low

## Motivation

Brian, 2026-09-10:

> By default, only the chat should be visible: no board, no file explorer, none of those by default.
> That's the initial view you see on a new worker. After that if you open a board or you open a file
> and you go somewhere else, that state should be saved on the daemon (so that you can close it and
> come back and then the worker is in the same setup when you're back). The default one is just the
> composer interface, the chat.

This finishes the sentence DK-02 started. DK-02 says regions are *opened, not implied* — a file can
open with no board, nothing is conjured. DK-08 says what a desk holds before anyone has opened
anything (one region: the conversation), and that what you opened outlives the tab.

## What DK-02 already did

The board is no longer in a desk until its door is pressed, and the desk holds an `opened` list of
regions ([DK-02](02-open-a-region.md)). So half the default is in place: what is left for this ticket
is the **file region** waiting too — a Worker opens as a conversation alone — and the **memory**,
which is the whole daemon question below. `opened` and the row's `{ sizes, tucked }` are two lists
today; whoever builds this should decide whether they become one before persisting both.

## Problem

Today's desk mounts Files, Board and Chat together, always, for every Worker — the layout preset only
changes their proportions. A Worker you have never opened a file in still pays for a file region, a
tree listing and a board; and a Worker you *have* arranged forgets the arrangement the moment the tab
closes, because nothing about the desk is written down anywhere.

## Outcome

A Worker opened for the first time is a conversation, full width: the transcript and the composer,
nothing else. Regions arrive only when a person or an agent opens one. What the desk holds — which
regions, in what order, at what sizes, which are tucked, and which file is open — is remembered per
Worker by the daemon, so closing the tab and coming back lands on the desk you left.

## Acceptance criteria

- [x] A Worker with no remembered desk opens as one region — the conversation — filling the desk. No file region, no board, no rail stubs, and no listing or board fetch is made for it. **The listing needed a gate:** `useListings` asked for the root at mount, so a conversation-only desk was still listing a tree it had nowhere to draw. It now waits until the file region or `⌘P`'s door is looking.
- [x] Opening a region (DK-02's `+`, `⌘P`, the board glyph, an agent's reveal) adds it to that Worker's desk and to what is remembered. The agent's reveal opens the file region through the same `openRegion` as the human's press, so a cue that lands on a conversation-only desk brings the region with it.
- [x] Closing the tab and reopening the Worker restores: which regions are open, ~~their order,~~ their sizes, which are tucked, and the file the file region held. ~~**Order became real to make this true:** the row stood its regions in a fixed peer order, so a remembered order had nothing to restore into. It follows `opened` now.~~ *(Corrected 2026-09-23: the order is the desk's, not the memory's — Brian, 2026-09-11: "CodeMirror | Board | Chat" — and a remembered order is repaired to it on load (`desk-arrangement.ts`, "the order is the desk's, not the memory's"). `opened` says which regions, never where they stand.)*
- [x] The memory is the **daemon's**, not the browser's: it survives a renderer reload, a different window, and a desktop restart, and it is per Worker. It is on `SessionRecord`, so it also rides an archive and a restore, and travels with the session when it moves context. **What is proven and what is inferred:** the record, the wire, the verb and the per-Worker scoping are covered by tests; "a desktop restart" rests on it being an ordinary durable-document field like every other session fact, not on a restart test.
- [x] Say what happens when the remembered desk cannot be restored — the file is gone, the workspace is gone, the machine is unreachable — and prove it: the desk opens on what it can, and says what it dropped rather than failing whole. Bytes that are not a desk, a region key this build has never heard of, and a board where the shell lent no whiteboard each lose one thing and keep the rest, with the sentence they were lost for printed above the row. **The file region is not one of the things dropped:** a workspace that is gone leaves a region that explains itself (DK-02's `NO_FILES`), and it is the FILE the desk says it could not reopen — a person whose clone was deleted is better served by the region saying so where the files were. A file the machine cannot read stays remembered, so coming back is a retry.
- [x] The remembered shape is small and opaque to Tend core: no workflow meaning, no PR/Worker/ticket semantics inferred from it (AGENTS.md, D-01). Opaque *by construction* — a `string`, capped at 4096, never an object — and the resolution above says the cost this accepts.
- [x] Nothing about a *session's* own state moves into this: it remembers the desk's arrangement, not the conversation. The blob's keys are exactly `v`, `opened`, `sizes`, `tucked`, `file`, and a test asserts that list.
- [x] Rendered evidence: a first-open Worker (conversation only), the same Worker after a file and a board are opened, and the same Worker reopened from a fresh renderer. All three below, and a fourth for the desk that could not come back whole.

## Resolved — where the arrangement lives

**2026-09-10, Brian: a per-session daemon preference.** The daemon keeps **one opaque blob per
session**; the shell reads it off the snapshot and hands it to the desk; the desk hands back a
settled value for the shell to store. Of the three candidates below this is the middle one moved
one step towards core: not a context's own durable state written by an authored action, and not a
new SDK verb, but a preference the daemon holds beside the session record the way it already holds
a conversation's draft.

What it buys: the memory is per Worker, survives a renderer reload, a second window and a desktop
restart, travels with the session when it moves context, and needs no authored action — so a desk
on *any* context's view gets it, not only this one's.

**The cost, said plainly.** Tend core now *stores* something desk-shaped. That is a step across the
seam [D-01](../../decisions.md) exists to protect: core is not supposed to hold the shape of an
authored surface. The blob is therefore **opaque by construction, not by convention** — a `string`,
never a JSON object, on `SessionRecord.desk`, `WireSession.desk` and `TendBoardSession.desk`. No
field of it is read anywhere in the daemon, the protocol, the wire decoders or the renderer: the
whole of core's knowledge is *bytes belonging to this session*, capped and returned unchanged. The
only code that knows what is inside is `lib/desk-arrangement.ts`, which is the desk's own.

The second half of the seam holds: core still infers **no workflow meaning** from it. It is a
person's UI preference, not a PR, a worker slot or a ticket. If the shape is ever needed by
something other than a desk, that is the moment to reopen this, not now.

**One shape, not two.** `opened` and the row's `{ sizes, tucked }` become **one value**, kept in
one state cell and written as one blob: `DeskArrangement = { opened, layout: { sizes, tucked },
file? }`. Two lists that can be written down separately are two lists that can disagree — a size
for a region that is not open, a tucked key nobody holds — so there is one of them. `pruneLayout`
(DK-01) is what keeps the inner layout's keys inside `opened` on every settle and every restore.

**The board's own arrival: the board does not open itself.** An agent's stroke lights the board's
door; it does not press it. Three reasons. The desk cannot *see* a first stroke without mounting a
board to watch for one, which is precisely the conjuring [DK-02](02-open-a-region.md) forbids. A
region arriving under your hands while you read a file is the desk moving itself, and Brian's
default is "only the chat". And the glyph already has the state to say it: the shapes glyph now
carries a dot when the session holds a drawing this desk has not opened, so the fact is reported
where the door is, and pressing the door is the human's press that writes the memory.

## Open questions / prerequisites

**Answered above (2026-09-10).** The two questions below stand as the record of what was asked.

**This is the first DK ticket that needs the daemon.** `backlog/desk/spec.md` says "None of this
needs a daemon or protocol change" — that was true of DK-01…DK-07 and is not true here. Decide, and
record, where the arrangement lives:

- a per-session opaque preference the daemon already keeps, if one exists;
- a context's own durable state, written by the authored context through an existing action rather
  than by Tend core (this keeps core ignorant, which D-01 wants);
- or a new protocol field, which needs the same conversation as any new SDK verb.

Prefer the one that does not teach Tend core what a desk is. The renderer already remembers a
*window's* pane tree (`workspace-layout.ts`); a desk's interior is a different thing at a different
scale, and putting it in the same place would make the shell own something the desk owns.

**The board's own arrival.** A conversation-only default means a Worker whose agent draws on its
board has a board it has not opened. Decide whether an agent's first stroke opens the board region
(and so writes the memory), or whether it stays closed with the board glyph lit. DK-02's rule —
nothing is conjured by the UI — is about the human's presses; an agent drawing is a fact, not a
press, and the two answers are both defensible.

## What building it changed

**`opened` and the layout are one value now, and the seam widened with them.** DK-01 gave
`WorkerDeskProps` a `layout` / `onLayout` pair and DK-02 kept `opened` as separate state beside it.
Persisting both would have written down two lists that can disagree, so they became one
`DeskArrangement` in one state cell; the props widened to `arrangement` / `onArrangement` to match.
The kit's `RegionLayout` is untouched — the row still takes `{ sizes, tucked }`, and `pruneLayout`
is what keeps the inner value inside `opened` on every settle and every restore.

**The row's order was decorative until this ticket needed it.** `deskRegions` filtered a fixed
`[files, board, chat]` list, so "restore their order" had nothing to restore. The row now stands
them in the order `opened` names. Nothing in the UI reorders regions yet — but a desk left with the
conversation first now opens with the conversation first, which is what makes the criterion true
rather than vacuous. *(Superseded 2026-09-11: Brian ruled the order fixed — CodeMirror | Board |
Chat — so the row stands its regions in the desk's order again and a remembered order is repaired
to it on load; criterion 3 above is corrected to match.)*

**A conversation-only desk was still listing a tree.** `useListings` asked for the Worker's root in
a mount effect, whatever the desk held. It takes a `wanted` flag now: the root is asked for the
first time the file region or `⌘P`'s door looks at it, and never on a Worker nobody has opened
anything in.

**The desk needed somewhere of its own to speak.** "Says what it dropped" cannot live in the file
region's status line — the thing dropped may *be* a region. A dismissible note sits above the row
(`data-desk-dropped`), which is also the only surface on the desk that belongs to the desk rather
than to one of its regions.

**Where the memory is read, and how often.** Once, at mount, in a `useState` initialiser. A desk
that re-read `session.desk` on every snapshot would fight the person's hands with the value they
had just written — the snapshot's echo of a settle is exactly that value. The desk also holds the
last bytes it wrote and skips a write that would not change them, so a desk nobody rearranges
writes nothing at all.

**The board's own arrival: decided, half-built, and said so.** The decision is recorded above — an
agent's stroke lights the door, it does not press it. The *lighting* is not built. It needs to know
whether the session's boards hold any shapes, and `RegionProps.sessions[].conversation` in the kit
is a deliberately narrow restatement of the wire session that does not carry `boards`. Widening
that contract hands every authored view a board's geometry, which is a decision of its own and not
DK-08's. Until then the glyph reads *absent* on a desk with no board region, whether or not a
drawing is waiting behind it. ~~**This is the one part of this ticket that is decided but unbuilt.**~~
*Built 2026-09-23.* The contract widened by one fact, not by the geometry: `regionPropsOf` hands
every view `conversation.drawing` — whether any of the session's boards holds a shape — and leaves
`boards` out of the authored conversation altogether (it had been crossing at runtime under a type
that did not name it). A desk whose board region is closed and whose session holds a drawing wears
the dot on its door (`data-desk-board-door="waiting"`, `data-desk-board-waiting`), with the label
"Open the board · B — a drawing is waiting"; pressing the door is still the only thing that opens
the region. Tests: `worker-desk.test.tsx` "a drawing waiting behind a door nobody has pressed lights
the glyph…" and "…a desk lent no whiteboard cannot light one…"; `RegionView.test.tsx` "a session
holding a drawing says so as one fact — and hands over none of the geometry". Evidence:
[dk-08-drawing-waiting.png](../evidence/dk-08-drawing-waiting.png).

## Evidence

At 1440×900, through `visual.html?layout=x1workers`:

- [a first-open Worker](../evidence/dk-08-first-open.png) — `state=desk-workers`: the conversation, full width. No file region, no board, no rail, no divider, and no listing asked for.
- [the same Worker, a board and a file opened](../evidence/dk-08-opened.png) — the board's glyph pressed, then `⌘P` walked to `focus.ts`. The three regions stand in the desk's own order — CodeMirror | Board | Chat (Brian, 2026-09-11) — whichever was opened first; what is remembered is which are open, their shares and what is tucked. *(Caption corrected 2026-09-23; it used to say the order of opening.)*
- [a drawing waiting behind the door](../evidence/dk-08-drawing-waiting.png) — `state=desk-workers`, 2026-09-23: the Worker's session holds a drawing nobody has opened on this desk, so the board's glyph wears a dot and its label says why; no board region was conjured for it (the file region is open only because the harness pressed the agent's cue).
- [the same Worker, reopened from a fresh renderer](../evidence/dk-08-reopened.png) — `state=desk-workers-remembered`: a cold page whose only input is the daemon's opaque bytes on the session record. The file region at its share beside the conversation, the board on the rail, and `focus.ts` open at the lines it was left on.
- [a desk that could not come back whole](../evidence/dk-08-dropped.png) — `state=desk-workers-dropped`: a desk left with a terminal region this build does not have. It opens on the rest and prints what it dropped, dismissibly, above the row.

The last two states are new fixtures (`tooling/visual/src/visual-fixtures.ts`); each holds the
remembered desk as the string the daemon would hold and reads nothing inside it.

## Design reference

[The Worker desk — design record](../design.html) §2 and §4. The record's artboards all draw a desk
that already holds regions; none of them draws the first-open state this ticket defines.

## Comments

2026-09-10 — Opened from Brian's ask above, in the same round as DK-05's landing.

2026-09-10 — **Two things noticed while building, outside this ticket's scope.**

*The kit's `RegionProps.sessions` is a hand-copied narrowing of `TendBoardSession`.* Every field a
desk needs has to be added in four places (`SessionRecord`, `WireSession`, `TendBoardSession`,
`RegionProps.sessions`) plus two decoders and `regionPropsOf`. It is a real seam — an authored view
should not see a session's credential or its launch — but the copy drifts: it already lacks
`conversation.boards`, which is why DK-08's board glyph cannot say a drawing is waiting. Worth a
ticket that derives the authored shape from the wire one by omission rather than by retyping.

*`sessions.desk` is the second user-only verb that is not in the SDK catalogue* (`composer.recent`
is the first). Both are people's preferences and neither belongs in an agent's reach, but the
daemon has no name for that half of the wire — they simply live outside `Record<TendVerbName, …>`
in `procedures.ts` with a comment. If a third arrives, the shape is worth naming.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: M · Haiku 4.5 · low effort — Close as done; the remaining board-glyph-lighting item is scoped out as future work, not owed here.

Out of date:

- Status: ready-for-agent is stale — confirmed merged (fd1c4012, d974f289, 0e81c2d7, 34c0047c under DK-08), all criteria checked, four evidence shots rendered including the drop-notice case.

Definition gaps:

- One named-and-accepted partial: the board's own arrival on an agent's first stroke is 'decided but unbuilt' (the glyph lights, but does not auto-open) because the kit's RegionProps.sessions narrowing doesn't carry `boards` yet — the ticket itself says widening that contract is a decision for a different ticket, not a defect here.

Proposed acceptance criteria:

- [ ] If pursued separately: widen the authored-view session contract (RegionProps.sessions[].conversation) to carry whether any board holds shapes, so the shapes-glyph dot on a conversation-only desk can be lit without a full board fetch — tracked as its own ticket, not DK-08's.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (not merged yet):
  - #9: the board glyph now lights for a drawing nobody has opened. `conversation.drawing` is one
    fact and `boards` no longer crosses to the view. Tests are in `worker-desk.test.tsx` and
    `RegionView.test.tsx`; evidence is `dk-08-drawing-waiting.png`.
  - #3 and #8: the "order" text and the `dk-08-opened.png` caption are corrected.
  - #12: Status is flipped. These text edits were made on the branch.
- **Moved:** #10, deriving `RegionProps.sessions` by omission → [DK-20](20-session-shape-by-omission.md).
- **Needs Brian:** accept DK-20 as the home the proof asked for, or say the drift is tolerable.
- **Closes when `claude/close-gaps-desk` merges.**
