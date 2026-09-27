# The Worker desk: peer regions, an editor, and one way in

## Governing motivation

[Visual pairing with the agent](../session-sheets/motivation.md) governs this feature, unchanged:
keep the human in the engineering conversation through the board, with code and browser
prototypes visible alongside it. Its load-bearing sentence is the constraint every ticket here
is held to:

> Keep the board visible and usable while discussing a browser prototype or code. Merely
> switching between mutually exclusive board/file/page tabs does not satisfy the goal.

## Why this feature exists

The desk that shipped satisfies the letter of that sentence and the spirit of it nowhere: four
panes side by side inside 1200px, each under its working width, behind an
`Even / Files / Board / Chat` switcher that wears tab clothing but changes proportions. Brian's
review on 2026-09-09 named six problems on the shipped surface and then changed the premise
underneath it — any region must be able to take over by dragging, a file must open without a
board, and opening a worker *is* pairing with it.

## The model

- A desk is **peer regions** — conversation, file, board, web, terminal. None is privileged by layout.
- You **size them by dragging dividers**; past a region's minimum it **tucks** to an edge rail
  rather than vanishing, keeping its name, key and live state.
- Regions are **opened, not implied**. A file can open with no board; nothing is conjured. A Worker
  you have opened nothing in is **a conversation and nothing else** (DK-08).
- What a desk holds is **remembered per Worker by the daemon**, so a closed tab reopens where you left
  it (DK-08).
- The file region is an **editor** — click and type, LSP running — not a viewer with an Edit button.
- The human's affordance is the **selection**: select text, a bubble appears at the selection.
- The agent's cue is a **mark in the file**, not chrome.
- The Worker row has **one destination**: the desk (DK-05) — and so, in the end, does every row that
  opens a session anywhere in the product (DK-09).
- There is **one desk**, and it is the Worker's. No pairing context, no second copy (DK-07).
- Code and files reach the board **by being dragged onto it**; the word "pin" is gone (DK-04).
- The desk is the same desk on an **iPad**, read off the same screen rule: two regions across at
  1024 and one over the conversation at 834, where the file and the board are **alternates** —
  standing one puts the other on the rail, never a third region squeezed in (DK-06).
- On iPad the selection's verbs are **items in the system edit menu**, not a bubble of ours. Two
  menus over one selection is the failure that avoids (DK-06).

## Design reference

[**The Worker desk — design record**](design.html) is the complete behavioural specification and
the build input: every surface, every deletion, the code citations behind each claim, the open
decisions, and all seven artboards embedded. It is self-contained — an agent building from it
needs nothing else. Read it before picking up any ticket here.

## Relationship to other features

- **Session sheets** ([SS-01](../session-sheets/issues/01-file-sheets.md),
  [SS-04](../session-sheets/issues/04-human-code-contributions.md)) own the file sheet and human
  code contributions. SS-01 is scoped read-only and three of its acceptance criteria now diverge
  from this design — see the design record, §11. DK-03 cannot ship on a read-only sheet.
- **Whiteboard** ([WB-04](../whiteboard/issues/04-file-evidence-cards.md)) owns the card. DK-04 gives
  it its human gesture — a drag — deletes the button that stood in for it, and makes it **one
  element**: a card names a file, and with a `range` it points at some lines of it. The separate
  `evidence` kind is gone, and `retained` with it — nothing ever kept the bytes it named, and a
  `revision` here is a hash to compare rather than an address to fetch, so a frozen excerpt could
  only come from a store that does not exist. **WB-04 still owns that store**, and until it exists no
  card can show code. WB-04's own wording says "pin"; it is the card's spec, not its name, and should
  be re-worded when it is next picked up.

- **SDK generality** ([SDK-01](../sdk-generality/issues/01-await-and-spawn-key.md),
  [SDK-05](../sdk-generality/issues/05-names-are-text.md)) owns the *other* Worker key — the
  `worker:<slot> · goal` join key smuggled into display names and parsed by core. The desk key is a tab
  address and is already an opaque session id; DK-09 spreads that to every entry point but deletes no
  parser. DK-09 and SDK-05 name the two file lines where they meet.

## Whose is what, on this one screen

The desk is where Tend's territory and the user's meet, so each ticket here should say which it
touches ([What is Tend's, and what is yours](../concepts.md)):

- **Tend's** — the desk frame and its regions' behaviour (sizing, tucking, opening, remembering), the
  conversation and its composer, the board, and the worker the desk is *of*.
- **Tend's surface over the context's actions** — the file region. Tend renders an editor; the
  context decides which roots exist, who may read them and on which machine (`filesList`, `filesRead`,
  `filesSave`, `filesComplete`, `filesReveal`).
- **The context's own** — the rows around it, the grouping, the verbs, and the desk composition the
  view chooses.

## Scope note

DK-10 is the odd one out: it is not a design change at all but a compiler bug in
`apps/daemon/src/contexts/context-view-styles.ts` that silently drops every class written inside an
array literal — which is where the desk writes its regions. Until it lands, the file region's
side-by-side layout is dead code and the desk's evidence shows the tree stacked above the editor. *(Landed: the extractor keeps array-literal classes since 5f9feb50; DK-10 closed 2026-09-23.)*

DK-01…DK-05 and DK-07 need no daemon or protocol change: they are view and kit work. **DK-08 does** —
the desk's arrangement has to be written down somewhere that outlives a tab, and its open questions
name the candidates. **DK-06 turned out to need two more** (amended 2026-09-10, on landing it): the
served view catalogue, because the desk cannot read the screen without it
(`packages/protocol/src/context-view-surface.ts` — `useScreen` was a gap the desk's own docstring
named); and the iOS shell, because the system edit menu is native
(`native/tend-shell/ios/`, threaded into the generated Xcode project by
`tooling/build/mobile-project.ts`). The authored context
(`examples/contexts/brian/contexts/workers/`, `lib/worker-desk.tsx` — `brian-setup/tend/` in the
live setup) owns most of it. DK-04's file card is the one place a shape kind may need to reach the
protocol; it says so in its own open questions.

## Bugs from the 2026-09-23 live check

The live check of [DK-09](issues/09-one-way-in.md) on main 615df5b3 found two defects in how a
saved pane tree restores:

- [DK-14 — A restored `s:` or old-key tab also paints the pane's inactive tab under it](issues/14-restored-old-tab-paints-its-neighbour.md)
- [DK-15 — An old-format session tab shows the raw `worker:<slot> · goal` name](issues/15-old-tab-wears-its-raw-name.md)

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [DK-01 — Size and tuck the desk's regions; retire the layout presets](issues/01-peer-regions.md) | ready-for-human |
| [DK-02 — Open a file with no board, and give every region a door](issues/02-open-a-region.md) | ready-for-agent |
| [DK-03 — The file is an editor: a selection bubble, and the agent's cue as a mark](issues/03-file-surface.md) | built — evidence below |
| [DK-04 — Drag a selection, or a whole file, onto the board](issues/04-cards-are-a-drag.md) | ready-for-human |
| [DK-05 — One destination from the Worker row, and the stage methods it deletes](issues/05-one-destination.md) | ready-for-agent |
| [DK-06 — The desk on iPad, both orientations](issues/06-ipad.md) | ready-for-human |
| [DK-07 — One desk: the pairing contexts go, the Worker keeps it](issues/07-one-desk.md) | built — evidence below |
| [DK-08 — A new Worker opens as a conversation, and the desk remembers what you opened](issues/08-the-desk-remembers.md) | built — evidence below |
| [DK-10 — Half the desk's classes never compile: a `\[` in code swallows the rest of the file](issues/10-classes-that-never-compile.md) | built — evidence below |
| [DK-11 — The row measures its own box, so a desk that is not the screen lays out honestly](issues/11-the-row-measures-itself.md) | built — evidence below |
| [DK-12 — A card may name a file that is not on disk, and everyone should know it](issues/12-a-card-can-name-what-is-not-there.md) | built — evidence below |
| [DK-13 — A session's desk tab leaves with the session](issues/13-a-session-desk-tab-leaves-with-the-session.md) | done |
| [DK-16 — One `usePointerDrag` for the hand-rolled pointer gestures](issues/16-shared-pointer-drag.md) | ready-for-agent |
| [DK-17 — Key the editor's touch rules on the screen mark, not a React-toggled class](issues/17-touch-rules-on-the-screen-mark.md) | needs-info |
| [DK-18 — The selection bubble is placed by the kit's `useInView`, not a second placement rule](issues/18-bubble-placed-by-useinview.md) | ready-for-agent |
| [DK-19 — A test seam for the bubble's re-measure when the editor's box changes](issues/19-bubble-remeasure-test-seam.md) | ready-for-agent |
| [DK-20 — Derive the authored session shape from the wire session by omission](issues/20-session-shape-by-omission.md) | ready-for-agent |
| [DK-21 — Decide what the shell's B key does over a view's own desk](issues/21-shell-b-key-over-a-desk.md) | needs-info |
| [DK-22 — A context can post a line into a session's conversation, so the agent's file-open and the cue leave a trace](issues/22-a-context-posts-a-line-to-a-conversation.md) | ready-for-agent |
| [DK-23 — Copy link in the selection bubble's `⋯` copies a link that opens the lines in Tend](issues/23-copy-link-copies-a-link.md) | needs-info |
| [DK-24 — A shell-wide keymap takes the desk's keys](issues/24-shell-wide-keymap.md) | needs-triage |
| [DK-25 — Bind `⌘L` and `⌘T` on the desk, or record that they stay unbound](issues/25-bind-cmd-l-and-cmd-t.md) | needs-info |
| [DK-26 — The desk's terminal region has an owner, and the web region a home](issues/26-terminal-region.md) | needs-triage |
| [DK-27 — Shell terminal copy, paste, and application colours](issues/27-shell-terminal-clipboard-and-colour.md) | ready-for-agent |
| [DK-28 — Workers can own several terminals beside their work](issues/28-worker-terminals-and-placement.md) | needs-triage |
| [DK-29 — The Worker file explorer reaches paths and creates and renames entries](issues/29-file-explorer-reach-and-authoring.md) | needs-triage |
