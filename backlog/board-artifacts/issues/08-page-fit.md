# BA-08 — Work fits a board, and closing never loses one

ID: BA-08
Status: ready-for-agent
Status was: ready-for-agent — the 2026-10-09 scope is built (evidence below); the 2026-10-11 rulings are not
Type: feature
Created: 2026-10-08
Re-scoped: 2026-10-09; ruled again 2026-10-11
Spec: [Work that fits a board](../page-fit-spec.md)
Blocked by: none
Related: BA-07 (an index page's links); page height shipped on main in 27890b377

## Outcome

An agent with many items writes one board: an index page and one page per item,
side by side. When a cap stops it, the refusal names the cap, what the holder
has, and the pattern that fits, so no agent writes height files, chunking
placers or board-closing plans again. Closing a board never loses it.

Example: the PRs lead asks 22 agents for explainers. Each returns one page. The
lead writes one board: an index page, then the 22 pages side by side. If they
pass 2 MiB, the rest go on a second board. Every page is `h: "content"`, and
nothing the lead draws lands under one. If the lead later closes 15 boards,
all 15 are in history and each can be restored.

## Already on main

Pages draw as tall as their content at their authored width, renderer-local
(27890b377). The 2026-10-09 scope below is built: 64 boards, budgets,
refusals, closed-board files, guidance.

## Remaining: Brian's rulings of 2026-10-11

- html `h` is `number | "content"`. `add` takes only `"content"` and refuses a
  number with the spec's wording; old numeric-`h` pages decode and draw as
  before; `set` may move one to `"content"`, never back. `board.read` returns
  what is stored. A content page draws at `w` tall until `fittedPages` measures it.
- Daemon and kit geometry use the column model for content pages: `routeBoard`
  avoids the column and attaches lines at the top edge; `board-fit.ts`,
  `occupied-space.ts` (`boardPlace`) and `board-svg.ts` (`board.image`) treat
  it as open below. An agent's `board.patch` refuses a bounded shape that would
  start inside the column; the person's drags may overlap.
- `BOARDS_MAX_BYTES_PER_SESSION` becomes 8 MiB and `BOARD_MAX_BYTES` 2 MiB;
  the station budget stays 16 MiB. A write that would carry every holder's open
  boards past `STREAM_BOARD_MAX_BYTES` (32 MiB) refuses with the snapshot wording.
- Guidance, the `board.patch` description and the "Pages" section say a page
  takes `h: "content"` and name the new caps.

## Settled scope (2026-10-09, built)

- `BOARDS_MAX_PER_SESSION` = 64; `BOARD_MAX_BYTES` = 1 MiB; a conversation's open
  boards share 2 MiB; a station's boards share 16 MiB.
  `BOARDS_MAX_CLOSED_PER_SESSION` is deleted. `BOARD_MAX_SHAPES` and
  `BOARD_MAX_HTML_CHARS` stay.
- Each closed board lives in its own file,
  `<state directory>/closed-boards/<sessionId>/<boardId>.json`; the state
  document keeps only the index (id, name, closedAt). No count cap. `withClosed`
  no longer slices. Restore, `boards.delete` and session delete keep files and
  index together; start-up removes files no index names; existing
  `archivedBoards` migrate out in a state-document version step.
- Refusals at the conversation budget, station budget, board bytes, count,
  restore count and page size use the spec's wording.
- Guidance and `docs/board-authoring.md` teach side-by-side pages, one board per
  piece of work, the index page, and following a refusal.

## Explicit exclusions

Measured heights written back; the column refusal for the person's drags;
renderer and stream performance; board links (BA-07); the PRs-lead prompt;
auto-layout of pages; scrolling inside frames; mobile; cross-session links.

## Acceptance criteria

Remaining (2026-10-11):

- [ ] `board.patch` adds a page with `h: "content"` and refuses one with a
  numeric `h`; `board.read` returns it as written; a board of numeric-`h`
  pages decodes and draws as before, and `set` moves one to `"content"` but
  refuses moving it back.
- [ ] An arrow to a content page attaches at its top; routing avoids its
  column; `board.image` draws it open below; `boardPlace` never places under
  it; an agent adding a box under it is refused with the column wording,
  beside it succeeds, and the person's drag under it is kept.
- [ ] Open boards totalling 7 MiB in one conversation are accepted and 9 MiB
  refuse; a 1.9 MiB board is accepted and a 2.1 MiB board refuses with "a
  board holds 2 MiB"; a write that would take the whole snapshot past 32 MiB
  refuses with the snapshot wording.
- [ ] Guidance and catalogue tests assert `h: "content"` and the new caps.

Built (2026-10-09, at the budgets of that day):

- [x] Nine open boards in one conversation totalling under 2 MiB are accepted;
  a 65th board refuses with the count wording, listing the boards.
- [x] A patch that takes a conversation's open boards past 2 MiB refuses, and
  the refusal lists each open board's id, name and size and says to put the work
  on one board as pages with an index page. The same for a station at 16 MiB.
- [x] A board past 1 MiB refuses with "a board holds 1 MiB" and "link to them
  from the index page"; a board of 900 KiB is accepted.
- [x] A page over 131072 characters refuses with "a page holds 131072" and
  "split it at a section"; other text fields keep their wording.
- [x] Closing 15 boards one after another leaves all 15 in `boards.archived`,
  oldest first; each restores with its shapes after a daemon restart; the state
  document holds none of their shapes.
- [x] Restoring into a conversation at 64 boards refuses with the count wording.
- [x] `boards.delete` and a session's permanent delete leave no file for that
  board; a file no index entry names is gone after the next start, and a board
  that is live or in the index is never lost by that sweep.
- [x] A state document with today's `archivedBoards` (8 closed boards) loads,
  writes 8 files, keeps 8 index entries, and lists and restores each intact.
- [x] Guidance and catalogue tests assert the new page sentences and the
  `board.patch` description's new sentence naming the caps.
- [x] Tests run through `session-boards`' public verbs and the state-document
  store with an injected clock and a temporary state directory; no real clock.
- [x] Gates pass and are recorded with exact commands:
  `env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun test` on the owned
  suites, `npx tsc --noEmit -p packages/renderer`,
  `npx tsc --project tsconfig.json --noEmit`,
  `PATH="/opt/homebrew/bin:$PATH" bun run check-deps`.

## Done clause

Done when an agent can put any number of `h: "content"` pages on one board up
to 2 MiB without stating a height, nothing it draws lands under a page, every
cap it meets names the pattern that fits, and no close ever drops a board.

## Owned paths

- `packages/boards/src/board-geometry.ts` (caps, html size refusal) and its test
- `apps/daemon/src/sessions/session-boards.ts` and its tests (budgets,
  refusals, close/restore/delete through closed-board files)
- `apps/daemon/src/sessions/session-host.ts` (session delete removes its
  closed-board files) and its test
- `apps/daemon/src/state/state-document.ts`, `state-document-store.ts`,
  `state-document-version.ts`, `state-records.ts` and their tests
  (closed-board files, start-up sweep, migration)
- `packages/tend/src/agent-guidance.ts`, `packages/tend/src/catalogue.ts`
  (a board.patch sentence naming the caps) and their tests; `docs/board-authoring.md`
- For the 2026-10-11 scope also: `packages/boards/src/board-fit.ts`,
  `board-svg.ts`, `board-route.ts` and `board-anchors.ts`;
  `packages/kit/src/board-authoring/occupied-space.ts`; the html `h` decoders in
  `packages/renderer/src/boards/board-stream.ts` and
  `apps/daemon/src/transport/daemon-channel-client.ts`; `fittedPages` in
  `packages/renderer/src/boards/BoardCanvas.tsx`; and their tests
- this folder

## Comments

2026-10-08 — Filed from the PRs-lead audit. At 256 KiB a board holds about two
full pages, and closing past 8 drops the oldest closed board silently.

2026-10-08 — Brian ruled the 8-board limit "makes no sense"; it dates from
b49a311dd with no rationale.

2026-10-09 — Re-scoped against main 27890b377 and Brian's rulings. Main already
draws pages at content height, so `h: "content"` and the column refusal are
dropped (open questions 1 and 4 moot). Brian ruled 2 MiB per conversation,
1 MiB per board, 64 boards, and every closed board kept on its own with no cap
(open question 3). Added a 16 MiB station budget so a station stays inside the
32 MiB stream cap; open for Brian.

2026-10-09 — Built on `claude/worker-board-artifact-view-3d0767` in three
commits: the caps and refusals (d8e79c27d), closed boards in their own files
with the sweep and the `archivedBoards` version step (7f418bab5), and the
guidance, `board.patch` sentence and `docs/board-authoring.md` "Pages"
section (8d346f1ca). The station budget is the recommended 16 MiB; open
question 1 still stands for Brian. Decisions taken while building: a restore
meets the conversation budget as well as the count; a patch that does not grow
a holder already over its budget is accepted; a restored board drops links to
sessions neither live nor archived (replacing the closed-board half of
`unlinkSessionInDocument`); an index entry whose file is gone refuses restore
and is deleted from history with `boards.delete`; the sweep runs only when a
state document was opened, never on an empty start. Closes and restores take a
per-daemon turn so two cannot interleave on one file. Gates, all green:
`env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun test
packages/boards/src/board-geometry.test.ts
apps/daemon/src/sessions/session-boards.test.ts
apps/daemon/src/sessions/session-host.test.ts apps/daemon/src/state
packages/tend/src/agent-guidance.test.ts packages/tend/src/index.test.ts`
(595 pass), plus `apps/daemon/src/sessions apps/daemon/src/state
apps/daemon/src/stations/station-hosting.test.ts
apps/daemon/src/transport/daemon-server.test.ts packages/boards
packages/kit/src/board-authoring packages/renderer/src/boards` (2303 pass) and
`apps/daemon/src/conversations/conversation-host.test.ts tests/acceptance`
(384 pass); `npx tsc --noEmit -p packages/renderer`;
`npx tsc --project tsconfig.json --noEmit`;
`PATH="/opt/homebrew/bin:$PATH" bun run check-deps`.

2026-10-11 — Brian overrode the 2026-10-09 re-scope: `h: "content"` is the only
form for new pages; a content page owns the column below its top, refused for
agents only; budgets grow to 8 MiB per conversation and 2 MiB per board; one
file per closed board with no cap stands as built. Back to ready-for-agent for
the remaining scope above.
