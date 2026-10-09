# Board links

Created: 2026-10-08 · Rulings: 2026-10-09
State: ready; [BA-07](issues/07-board-links.md) is ready-for-agent

A box on a board, or an element inside a page, names a board, optionally one
shape on it, on any conversation or station of this person. The case: a lead's
index board is a table of 22 rows whose last column names the board holding
each explainer, and those boards live on the lead's explainer workers. That
column was dead text and the chat restated the mapping. Tend carries the link
as plain data and moves the viewer; what the boards mean stays with the author.
No new SDK namespace, store, shape kind or permission mode.

## Decisions

Each line: the decision, then the alternative not taken.

1. **Shape: `link` becomes `{session} | {to}`**, `to` being
   `{session, board, shape?}` or `{station, board, shape?}`; the holder is always
   written. Not `{session, board, shape?}`: `linkedOn` matches `link.session`
   (`session-boards.ts:199`), so it would grant read and write.
2. **Scope: any live board of this person**, same holder or not. Not same-holder
   only: Brian's case links a lead's index to its workers' boards.
3. **Grant: none.** A board link changes no read or write scope, for the target
   or the holder. Not "the link lets the reader see the target".
4. **Write check: the target exists live**; the refusal is one sentence for
   missing and unreadable and lists only boards the caller may read. Not "the
   writer must read the target": a lead cannot read its workers' boards today.
   Board ids are random, so confirming one exists reveals nothing worth hiding.
5. **Follow: only the corner arrow**; the rest of the box selects, edits and
   drags as today (Brian). Not "press anywhere", as session cards do.
6. **Landing: the pane that holds the canvas.** For another conversation the
   shell shows that conversation's tab in this pane. Not opening beside, which
   would leave Back nothing to return to.
7. **History: one per pane, owned by the shell, across conversations**, on
   ⌥← / ⌥→ (Brian) and two glyph Presses. Not per canvas, because a canvas
   remounts per session. Not the shell's ⌘[ / ⌘], which walks tabs.
8. **Pages: data attributes followed while reading.** Not `href`, which the
   sanitizer strips as navigating.
9. **Stale: shown and refused**, never redirected by name.
10. **The person links too**, from a Boards section in Link… (Brian), after
    agent links work. Not agents only.

## What the code does today

- `BoardLink = {session}` on every shape (`packages/boards/src/board-geometry.ts:10`, `:64`); `board.patch`
  takes `link {id, session}` / `unlink {id}` (`session-boards.ts:164`) on rect, ellipse, diamond and Mermaid (`assertBoxLinks`, `:84`).
- Agent scope: own boards, boards it is linked on, and its station's boards (`assertMayDraw` `:238`,
  `assertMayDrawStationBoard` `:260`–`:279`). `board.read` filters through the same checks (`:906`–`:917`). The
  person is never narrowed. Archived sessions are refused by `resolveBoardOwner` (`:209`) and restore with their ids.
- One canvas shows one holder: `BoardCanvas` takes `session` or `address` (`BoardCanvas.tsx:1454`, `:1474`).
  A session sheet keys it per session (`Stage.tsx:113`). A desk draws it through the renderer-owned `Boards`, keyed by
  holder and board, which already takes `boardId` and a one-shot `focus {shape, element, nonce}` (`DeskStage.tsx:107`, `:137`;
  `kit/src/view.tsx:248`, `:305`). A detached window holds `{holder, board}`, a conversation's or a station's board, and resolves any live holder
  (`DetachedBoardWindow.tsx`, `own-window.ts`; [BA-09](issues/09-station-board-windows.md)).
- The shell opens a session as its desk tab with `replace | beside | tab` (`Shell.tsx:692`, `kit/src/view.tsx:102`).
  It keeps per-pane tab history on ⌘[ / ⌘] that skips tabs no longer standing (`shell/history.ts`, `Shell.tsx:754`, `shell/keys.ts:72`).
  The chip jump writes a shared `select` op to frame a shape (`Shell.tsx:881`); following must not.
- The island offers Link…, Open beside, Relink and Unlink (`sheet/island-verbs.ts:35`). Its LinkPicker lists sessions only (`BoardCanvas.tsx:2739`, `:3390`).
- The sanitizer drops navigating and `on*` attributes and keeps other `data-*` (`HtmlShape.tsx:138`). It never carries
  `data-tend-*` onto root or body (`:154`). Reading is BA-06's, uncommitted.

## Data and verbs

`link: { to: { session: "s-…", board: "b-…" } }`, `{ to: { station: "prs", board: "b-…", shape: "row-7" } }`,
on rect, ellipse and diamond. The op is `link {id, to}` beside `link {id, session}`, one or the other.
`unlink {id}` clears either. `replace` carries either unchanged, and `set` still refuses `link`.
Write refuses: an archived or missing holder, a closed or missing board, a missing shape. Every refusal uses
the same words and lists only readable boards, as id ("name"), like `board.read` (`session-boards.ts:917`).
`linkedOn` narrows to session links. So does every reader of `link.session`: undo inverses, the `[tend board]` delta line, chips,
glances, image/text export, Mermaid revisions, spawn links, the island and LinkPicker.

Agents: `board.read` returns `to` as stored. The delta line names the target by id, and adds its name only
when the caller may read it. Reading the target is an ordinary `board.read`, refused outside today's scope.
The `board.patch` catalogue text and copy-owned guidance gain a sentence each, naming the page attributes.

Pages: any element carries `data-board-link="b-…"`, exactly one of `data-board-session` / `data-board-station`,
and optionally `data-board-shape`. The daemon keeps `html` opaque.

## Following

- **Box:** the corner arrow is a Press named "Go to <board>". The island adds **Go** and **Open in window**. ⌘ on the arrow
  opens its target in its own window, a conversation's board or a station's ([BA-09](issues/09-station-board-windows.md)).
  Comment mode never follows.
- **Page, while reading under Select:** a still press on or inside a linked element follows, and ⌘ opens the window.
  A drag scrolls. Comment mode picks the element.
- **Landing:** same holder means this canvas switches board. Another holder means the shell shows its tab in this pane
  (`replace`) and hands the board and focus to `Boards`, never through the authored desk or a `select` op. A page target opens
  reading at its top. A shape target is framed and selected locally.
- **History:** entries are `{holder, board, page: shape | null, view: camera | reading offset}`. Following, a board-tab
  press and entering or leaving reading push one. Back and Forward restore holder, board and view, switching this pane's
  tab when the holder differs. They skip entries whose target is no longer live, cap at 50, and survive canvas remounts.
  A detached window keeps its own. ⌘[ / ⌘] and drawing undo stay as they are.

## Rendering and stale targets

The box keeps its text and gains the kit `arrow_ur` glyph at its top-right corner, with the target's name and shape words
as title. In a page the renderer marks linked elements with its own `data-tend-` attribute, stripping author copies, and
adds a pointer cursor and an inline-SVG arrow. No left-border accent, no text-only control.

Ids are stable, so a rename shows the new name. When the target's session is archived the link reads "Archived". When its
board is closed it reads "Closed". When the session, board or shape was deleted it reads "Gone". A stale link shows a muted
glyph with the word, refuses in the canvas's refusal line, and the island offers Unlink. A restore revives it. Nothing
redirects, and following carries no comment draft.

## Slices

1. Data, daemon checks, agent surfaces. 2. Arrow, landing and pane history. 3. Page links, after BA-06 merges.
4. The person's Boards section in Link…: this holder's boards, then every live conversation's and station's, by name.

## Exclusions

Cross-machine targets, element anchors in a target page, links on lines, text, files, pages or Mermaid,
mobile beyond the shared canvas, and any reading of what a linked board is for.

## Proof

A lead holds an index (`boardTable`, 22 rows) and has seven explainer workers, each with one board. Through
`board.patch` the lead links each last-column cell to its worker's board, two of them to a named page. One
explainer page links back with `data-board-link`. The person presses an arrow and the pane shows that worker's
board. ⌥← returns to the lead's index where it was, and ⌥→ goes forward again. ⌘ opens a window. Archiving one
worker leaves its row "Archived". No worker gains access to the index, and the lead gains none to any explainer.
