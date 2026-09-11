# Worker folders — design, and what was built

**Built** on `claude/zealous-dijkstra-8g8op4`. The design below stands as
agreed; the notes marked *built* say where the code differs from it and why.

Workers can be filed in folders, carried between them by hand, and each
folder keeps an order. Revised 2026-09-11 after drawing it on Tend's own
canvas (`docs/redesign/design`) — the first pass designed a page that does
not exist; this one starts from the page that does.

## What the page already is

`S2Contexts` (page 1 of the Stage 2 handoff canvas) and Brian's own Workers
context are the ground truth, and they already answer half of this:

- **The page groups.** `view-model-rows.ts` has
  `GroupBy = "state" | "branch" | "machine" | "none"`, `GROUP_LABEL`, and
  `platesOf(rows, groupBy)`; the header's `By state ▾` ghost press says
  which mode stands. Plates are the kit's plates.
- **The page drags.** `S2Drag` is the app's drag language: a pill under the
  hand (dot · name, `shadow-pop`, rotated −2°), an ink label naming what the
  release does ("Split right"), and an accent edge on whatever takes it.
- **The rows are settled.** One row grammar — dot · name · `N inside` · word
  · hand · chips · age · hover verbs — and one rule about children
  (ledger 119 a: a live child rides inside its parent's fold and is no row
  of its own).

So folders are not a new surface. They are **a fifth grouping**, the drag
Tend already draws, and one new affordance on the row.

## The design

### 1. A folder is a grouping

`GroupBy` gains `"folder"`; `GROUP_LABEL` gains `"By folder"`; `platesOf`
gains the case that reads each row's filing. Every other mode keeps working,
and a person who never opens a folder sees no change at all.

The header's second press names the **order**: `Newest` (what the page does
today, unsaid), `Manual`, `Name`, `Last active`, `State`. Each folder keeps
its own; the press shows the folder under the pointer, or the page's default.

### 2. The drag is the one the app already speaks

Picking a row up gives the same pill, the same ink label — `Move to Deep
links` instead of `Split right` — and the same accent edge, now on the folder
that will take it. Two things are new:

- a **2px accent line** for the place inside the folder, and a dashed hold
  where the row came from, so nothing below it jumps;
- a **12px grip gutter** at the row's head, empty until the pointer or the
  keyboard is on the row — the row's own hover verbs already work this way.

Pointer events, not HTML5 drag: the phone carries a row on a long press, and
`dragstart` never fires there. The landing place is heard from the row the
pointer is over, never measured — a test DOM measures nothing (`App.tsx`
records the cost of the other way).

Every drag has a keyboard twin on the grip: Space picks up, ↑↓ moves inside
the folder, ⌥↑↓ crosses folders, ↵ drops, Esc puts it back, and a live region
says each move. No gesture here is pointer-only.

### 3. Where the state lives

Filing is the context's, like the grouping it extends: `docs/…/concepts.md`
gives grouping to the user ("Grouping workers by repo: the user's"; "a
context's view — its rows, **its grouping**"). Core learns no `folder` — no
daemon, protocol, wire or SDK change, and no new verb.

- **The record**: `{ folders: [{id, label, place}], filed: {[sessionId]:
  {folder, place, lastSeen}}, sort: {[folderId]: Sort} }` in the context's
  private state (`$XDG_STATE_HOME/tend/…`, the shape `pr-reviewers` and the
  delivery templates already use), written atomically behind one writer.
- **The card** carries a worker's filing to the view, so no wire field is
  added; the **draw** carries the folder list, so an empty folder exists and
  the plates have an order.
- The kit gains the generic mechanics (`useCarry`, the grip, a plate that can
  take a drop) and `@ui/` the foldered rows; neither knows what a folder is.

### 4. Who may file what

`access: "context"`, with the caller read from the credential — never input.

| the hand | may file | the folders themselves |
| --- | --- | --- |
| the person | any worker | all of it |
| a worker | itself, and any worker it delegated (any depth) | `newFolder` |
| a steward | any worker in the context | all of it |

A **steward** is the context's own decision, a predicate over the session in
its source; none by default. Refusals are speakable and name the rule.
`fileWorker`'s description is the agents' instruction to keep house, and a
`folders` read lets them look before they file.

**The fold rule bends once**: a live child normally rides inside its parent's
fold, so filing one lifts it out into a row of its own and the parent's
`N inside` drops by one. That is the whole exception, and it is what makes an
agent's "organize my subworkers" visible.

### 5. Bounds

Labels trimmed, bounded like a display name, deduplicated, never empty; the
shelf capped at 64 folders; a worker outside this context refused rather than
filed in absentia; `lastSeen` stamped each loop and entries dropped after 30
days, so archive → restore keeps a filing.

## The sidebar

The sidebar draws the rows a context publishes: `presentation.navigation`
already replaces a section's rows wholesale (the `prs` context does it), and
`sidebar-model.ts` builds the sections from them. So folders reach the
sidebar the way rows do — **the context names the groups**, core draws them,
and core still learns no `folder`.

- `ContextNavigationRow` gains an optional `group` (a label), or
  `navigation` gains `groups: [{ id, label }]` for the order and the empty
  ones. One generic addition; PRs could group "Needs you / Yours" with it
  tomorrow.
- A group header is quieter than a context's section: 24px, 11.5px muted,
  its own chevron, indented so its rows align under it; the count in mono.
- **The sidebar follows the page**: a context showing `By folder` files its
  sidebar rows too — one choice, not two. Any other grouping leaves the
  sidebar as it is today.
- State order still decides *inside* a folder (needs you → live → resting),
  the `+ N more` budget still counts the section's rows, and empty folders
  are not drawn — `platesOf`'s rule, unchanged.
- The 84px rail (⌘B) draws no group headers.
- A row dragged onto a group header files it — the page's carry, in the
  sidebar, for free.

## The sidebar's width

Sizing the desk's frame is Tend's own (`concepts.md`: "the desk — the frame
those regions stand in, and the regions' own behaviour: sizing, tucking,
opening, remembering"), and folders make the case: an indented row at 244px
truncates hard.

- The divider the sheet already has (`SheetSplit`): `role="separator"`, an
  8px bar with a ±8px hit zone (44px on touch), double-click resets to 244,
  ← → step (Shift steps further), End folds to the rail — the same grammar,
  at the sidebar's edge.
- Bounds 180–420. Below 180 it snaps to the 84px rail, and dragging back out
  restores the width it had — the sheet's "drag to the edge" rule.
- The width is a drawing preference, so it lives where the column widths
  already live: `board-preferences.ts`, this person's own store, never the
  wire. ⌘B still toggles the rail; the remembered width is what it returns to.
- The phone has no divider — there the sidebar *is* Home.

## Where it is built

Sidebar grouping and the divider are core (`packages/protocol` for the one
navigation field, `packages/renderer/src/shell` for both). The folders
themselves: **`examples/contexts/brian/contexts/workers/`** — the Workers
context on the screen above (`view-model-rows.ts`, `tend.view.tsx`,
`controller.ts`, its actions). Then `packages/kit` for the carry mechanics and
`examples/ui` for the foldered rows. The shipped `examples/contexts/workers`
template groups by Linear project today and can adopt the same `@ui` piece
after, unchanged in its own semantics.

## What the building changed

Two things only running it could say:

- **A view renders in the browser.** The view reads the folder record to draw
  the same plates the context does, so the record's pure half is node-free
  (`lib/worker-folders.ts`) and the store that reads and writes it is a module
  of its own (`lib/worker-folders-store.ts`). The context-view build gate is
  what said so.
- **A plate's verbs are not inside its fold.** A button inside a button is no
  button: the ⋯ and the rename field stand beside the fold, in one row.

And one thing the drawing had that the first cut did not: the carried row as
a **pill under the pointer** with the ink label naming what the release does
(`CarryGhost`). A keyboard carry draws none — it says where it is in words.

## Seen working

`.scratch/worker-folders/proof/` — the real app (Vite, the Stage 2 fixture
world, Brian's own Workers view built the way the daemon builds it) with
Chromium driving the pointer: the page filed, a carry mid-air, and the
daemon's own words on the page when the action refuses.

## Tests (behaviour first)

- `view-model-rows.test.ts`: `platesOf(rows, "folder")` — a folder's rows in
  its order, empty folders drawn, `Unfiled` last; each sort; a drop at a place
  puts the folder on Manual.
- kit `carry.test.tsx`: pickup threshold; drop between rows; drop on an empty
  folder; the keyboard's whole gesture; Esc restores; a DOM that measures
  nothing still drops where the hand let go.
- workers `folders.test.ts`: create / rename / remove / file / order / prune;
  the atomic write; a corrupt record refused speakably.
- workers `folder-access.test.ts`: a worker files itself and what it
  delegated, two levels down; another's is refused, speakably; a steward
  files anyone; a `parentId` cycle refuses rather than hangs; the caller is
  the credential's; another context's agent is not served the action.
- workers `tend.view.test.tsx`: folders render; the grouping press lists
  `By folder`; a carry dispatches `fileWorker` with the right payload; the
  keyboard move does the same; filing a live child lifts it out of the fold.

## Gates

`bun test`, `bun run test:examples`, `bun run check-types`, `bun run check-deps`,
and the artboards' own `bun test docs/redesign/design/` left untouched.

## Settled

1. Durable in the context's own state (agreed).
2. Flat folders (agreed).
3. Agents file: themselves, what they delegated, and a context-named steward
   files anyone (agreed).
4. Folders are a grouping mode beside `By state`, not a second axis — the
   page's existing control carries them.

## Open

5. The sidebar following the page's grouping automatically, rather than a
   switch of its own — one choice is simpler, but it does mean opening
   `By branch` on the page reshuffles the sidebar too. Say if you would
   rather they were independent.
