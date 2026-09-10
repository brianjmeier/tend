# DK-02 — Open a file with no board, and give every region a door

ID: DK-02
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian: "should we be able to open a file if the board is not opened? I think the answer is yes.
Both because I want to see a file, or because an agent want to show me just a file." A desk that
conjures an empty whiteboard to show one file is answering a question nobody asked.

## Problem

The desk's structure implies a board: `DeskProps` is `Conversation` + `Boards`, and the only
discoverable way into a Worker's files was a verb that opened the whole desk. There is no way to
add a web or terminal region at all.

## Outcome

A file opens into a desk with no board, whether the human pressed `⌘P` or the agent opened it.
A `+` in the header opens any region; the board keeps its own door as the header's shapes glyph,
which also reports whether the board is open, tucked or absent.

## Acceptance criteria

- [ ] A desk renders correctly with a file and a conversation and no board, and reads as complete rather than degraded.
- [ ] **The empty case is the default (Brian, 2026-09-10):** a Worker nobody has opened anything in is a conversation and nothing else. [DK-08](08-the-desk-remembers.md) owns that default and the memory behind it; this ticket owes it a desk that renders honestly with one region.
- [ ] `DeskProps.Boards` is optional, so the type stops implying a board is mandatory.
- [ ] `+` opens a region menu: File… `⌘P`, Board `B`, Web… `⌘L`, Terminal `⌘T`; when a board is already in the desk its row says so instead of offering a second.
- [ ] The board's shapes glyph stays a first-class header affordance and carries state: lit while open, a dot when tucked, plain when absent (pressing it then creates one).
- [ ] The agent opening a file into the desk leaves a trace line in the conversation naming the file and range.
- [ ] `⌘P` browses as well as finds: a path ending in `/` lists that directory, `←`/`→` walk it, a live peek sits beside the list, and it reads the worker's machine. See the design record §4's *Browsing the filesystem* artboard — that drawing is the spec for this criterion.
- [ ] `⌘P` / `⌘L` / `⌘T` are new bindings. None of the three appears in `packages/renderer/src` or `packages/kit/src` today, so there is no collision — and no existing keymap infrastructure to plug into either.
- [ ] No path through the UI creates a board the human did not ask for. **No exceptions** — the earlier "except DK-04's explicit pin" clause is deleted (Brian, 2026-09-10): cards are board-only and nothing conjures a board. The board's doors are the header's shapes glyph and `B`.

## Open questions / prerequisites

The file-with-no-board half needs no protocol, kit or daemon change — `DeskProps`
(`packages/kit/src/view.tsx:128`) already hands the view `Conversation` and `Boards` as
components it places, so a desk simply does not render `<Boards>`. Making `Boards` optional is
the only type change.

The board has a **second door** that must agree with the header glyph's state: `packages/renderer/src/shell/menus.ts:55` — `{ label: detached ? "Bring board back" : "Open board", kbd: "B", onSelect: verbs.board }`. Both toggle the same board.

Brian on the glyph: "I love that the CTA right now is a logo and not an 'Open board' text, I don't
like text only buttons." Every button in this feature carries a glyph.

## Design reference

[The Worker desk — design record](../design.html) §4, and the artboard *A file, no board*.

## Comments

2026-09-09 — The board CTA was almost removed in an earlier round. Brian corrected it: the point
was that our drawings had dropped an affordance the app has, not that it should go.

2026-09-10 — DK-01 adds a fourth new binding (a global compose key, proposed `⌘J`) under the same
no-collision requirement as `⌘P` / `⌘L` / `⌘T`. Whoever fixes the keymap here should settle all four
together.

2026-09-10 — The exception clause is gone: DK-04's cards never create a board, so the shapes glyph
and `B` are the board's only doors. The design record §2 is amended to match.
