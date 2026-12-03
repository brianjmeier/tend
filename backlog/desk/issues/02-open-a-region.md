# DK-02 — Open a file with no board, and give every region a door

ID: DK-02
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: low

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

- [x] A desk renders correctly with a file and a conversation and no board, and reads as complete rather than degraded.
- [x] **The empty case is the default (Brian, 2026-09-10):** a Worker nobody has opened anything in is a conversation and nothing else. [DK-08](08-the-desk-remembers.md) owns that default and the memory behind it; this ticket owes it a desk that renders honestly with one region. **Ticked 2026-09-11:** DK-08 built it and shot it — its first criterion, and `dk-08-first-open.png` (a Worker with no remembered desk standing as the conversation alone, no file region, no board, no rail, and no listing or board fetch made for it). The one region this ticket owed renders.
- [x] `DeskProps.Boards` is optional, so the type stops implying a board is mandatory. A view lent none says the board's door is unavailable rather than drawing a dead one.
- [x] `+` opens a region menu: File… `⌘P`, Board `B`, Web… `⌘L`, Terminal `⌘T`; when a board is already in the desk its row says so instead of offering a second. **Two of the four are dimmed with their reason**, because the regions do not exist: the web surface is SS-03's, and no desk slot lends a terminal. Naming what owns them beats a door onto an empty box.
- [x] The board's shapes glyph stays a first-class header affordance and carries state: lit while open, a dot when tucked, plain when absent (pressing it then creates one), and disabled with its reason where the shell lent no whiteboard.
- [ ] The agent opening a file into the desk leaves a trace line in the conversation naming the file and range. **Not this ticket's to build:** the desk cannot write into the conversation — the shell owns it — and [DK-03](03-file-surface.md) already owns "a line in the conversation whose range is the reveal target" as part of the cue. Left open here so it is not lost. **Still open 2026-09-11, and DK-03 did NOT close it** — DK-03 records it under "Not met, and why": `DeskProps.Conversation` is the shell's surface and takes an attachment from the human, never a turn from a view, so no context can post a line into a transcript. Everything else that cue criterion lists (wash, lens line with dismiss, ruler tick) is built and shot. **This and DK-03's partial are one gap, not two**: they both wait on a way for a context to post to a conversation, which nothing in the desk round provides and no ticket yet owns.
- [x] `⌘P` browses as well as finds: a path ending in `/` lists that directory, `←`/`→` walk it, a live peek sits beside the list, and it reads the worker's machine through the same `filesList` / `filesRead` the editor uses. A folder is listed once and kept, so walking back asks the daemon nothing.
- [~] `⌘P` and `B` are new bindings, with DK-01's `⌘J`. **`⌘L` and `⌘T` are deliberately NOT bound:** neither region exists, and taking the browser's own address bar and new tab in order to show a dimmed menu row costs more than it says. The `+` menu prints both keys beside what owns them, which is the affordance this criterion was for. Bind them when the regions arrive. **The bindings are the desk's, not the window's** — there was no keymap infrastructure to plug into, and two desks in split tiles must not both answer one press, so they listen where the focus already is. The desk does **not** take focus to make that work: a document holding no focus at all is the shell keymap's case, not a reason for a background tile to grab the caret.
- [x] No path through the UI creates a board the human did not ask for. **No exceptions** — the earlier "except DK-04's explicit pin" clause is deleted (Brian, 2026-09-10): cards are board-only and nothing conjures a board. The board's doors are the header's shapes glyph and `B`.

## What building it changed

**The board is not in the desk to begin with.** A first pass seeded the desk with all three regions,
which made this ticket's whole mechanism inert: the board was always open, so the glyph's *absent*
state was unreachable and "opened, not implied" was a comment over a value decided at mount. A desk
now opens with a file region and a conversation, and the board arrives when its door is pressed.
That is a step into [DK-08](08-the-desk-remembers.md)'s territory — DK-08 makes even the file region
wait, and remembers what was opened — taken here because without it DK-02 does not exist.

**A door is a toggle where the region already stands.** The lit glyph used to call `openRegion` on a
board that was already open: a button that lights up and does nothing. Pressing it now puts the board
on the rail, which is also what the shell's own board verb does (`menus.ts`). The glyph and the menu
row are derived from one value, so the two doors onto one board cannot say different things.

**One listing of the tree, not two.** The door first kept its own cache: the same folder was listed
twice on open, walking in the door did not unfold the tree, a refused listing had no retry, and a
folder the daemon cut short read as complete. The desk holds one `useListings` and hands it to both,
so they ask once and agree.

**The peek reads through the editor's own loader.** It called `filesRead` directly with a
client-side stale flag, so a held ↓ left every read running. It goes through the transport's `load`
with an `AbortController` per highlight now.

## Evidence

At 1440×900, `visual.html?state=desk-workers&layout=x1workers`:

- [a desk with no board](../evidence/dk-02-no-board.png) — a file region and a conversation, complete, the shapes glyph plain
- [the board, opened by its door](../evidence/dk-02-board-opened.png)
- [the doors](../evidence/dk-02-doors.png) — `+`'s menu, with the two regions that do not exist yet dimmed and saying why
- [the file door](../evidence/dk-02-file-door.png) — `⌘P` walked three folders deep with `→`, the crumb over the list, and the peek reading the highlighted file

## What is still owed

**A shell-wide keymap.** The desk's bindings are the desk's own, on its root. That is right for
scoping — one desk, one answer — but it means the desk has to take focus when a document holds
none, and there is nowhere to see or change the keys. Whoever builds the shell's keymap should take
these five with it: `⌘P`, `⌘L`, `⌘T`, `B`, `⌘J`.

**Web and terminal.** The menu names them and says who owns them. Neither is this ticket's to build:
SS-03 owns the browser surface, and a terminal region needs a desk slot the shell does not lend.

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

2026-09-10 — **Review on [#109](https://github.com/brianjmeier/tend/pull/109): two findings, both
real.**

**The doors menu had no way out.** `Menu` moves focus into its first enabled item and traps Tab, so
`+` opened a menu a keyboard could not leave — Escape did nothing and there was no outside-press
either. It now uses the kit's dismissal contract (`useDismiss`), like every other menu here.

**`↵` acted on the filesystem, not on the row the door was drawing.** The two disagreed in both
directions: a folder the daemon refuses draws an *enabled* row saying *↵ to ask again*, but Enter
looked for it among the entries, found none, and did nothing; a symlink is drawn *refused* — the
door lists links and does not follow them — but Enter took the else branch and opened it. There is
one answer now, `runFor`, and both a press and a keypress take it; the refused-folder retry is that
same answer for the row the palette is showing.

**And a harness gap the second regression uncovered, which is the more useful finding.** Brian's
copy of `test-dom.ts` (the §9 "copy it, own it" duplicate) never hands `Element` to the global, and
`instanceof Element` is how the kit narrows an event's target — in `use-dismiss.ts` among others.
Under this harness that check *throws inside the listener*, so the behaviour it guards silently
never happens, and only here. The renderer's copy has carried the line and the reason in a comment
for exactly this; Brian's now does too. Any examples test that has ever asserted an outside-press
dismissal was passing or failing for the wrong reason.

Both regressions were run against the unfixed source before being trusted: 2 fail there, 46 pass
here.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: S · Haiku 4.5 · low effort — Close as done; the one open item is a cross-cutting gap to spin out as its own ticket, not more work on this one.

Out of date:

- Status: ready-for-agent is stale — all but one criterion checked, evidence rendered (dk-02-no-board.png etc.), PR #109's two findings fixed and regression-tested (2 fail unfixed / 46 pass fixed).

Definition gaps:

- The single unmet box (agent-opened file leaves a trace line in the conversation) is explicitly deferred as a shared gap with DK-03 — see specNotes; it should not block closing this ticket but needs a home.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **No code branch.** Nothing in this ticket was built in the pass.
- **Moved:**
  - #6, the agent's trace line in the conversation → [DK-22](22-a-context-posts-a-line-to-a-conversation.md).
    That ticket also carries DK-03's cue line, since the two are one gap.
  - #8, the `⌘L`/`⌘T` bindings → [DK-25](25-bind-cmd-l-and-cmd-t.md) (`needs-info`, Brian decides).
  - #10, the shell-wide keymap → [DK-24](24-shell-wide-keymap.md).
  - #11, the terminal region's owner → [DK-26](26-terminal-region.md). DK-26 also finds the web
    region a home, since SS-03 never names a desk web region.
- Every open item now has a ticket, so **DK-02 is closable now.**
- **Needs Brian:** nothing to close this ticket. The `⌘L`/`⌘T` ruling is asked for in DK-25.
