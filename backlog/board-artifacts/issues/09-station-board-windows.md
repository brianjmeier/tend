# BA-09 — A station board opens in its own window

ID: BA-09
Status: in-review
Status was: built — evidence below
Type: feature
Created: 2026-10-09
Spec: [Board links](../board-links-spec.md) (⌘ on a link opens its target in its own window)
Blocked by: none
Related: BA-07

## Outcome

Any board can be carried out into its own window, whoever holds it. Today a
detached board window holds exactly one conversation board, `{sessionId,
boardId}` (`packages/renderer/src/app/App.tsx:1119-1124`,
`packages/renderer/src/app/DetachedBoardWindow.tsx:79-85`), so a station's own
board (`{station, board}`, drawn by every session the station hosts) can only
be seen inside the shell. BA-07 had to make ⌘ on a station-board link follow in
place for that reason; this ticket removes the exception.

## Settled scope

- The window's subject becomes the board's holder plus its id:
  `{holder: {session} | {station}, board}`. One window type, not a second one
  for stations. Existing persisted windows that carry `{sessionId, boardId}`
  keep opening as conversation boards.
- Carrying out works from the same places it does for conversation boards: the
  board tab's edge drag and the board's More menu; ⌘ on a BA-07 link to a
  station board opens it here.
- The window title names the station and the board
  (`<Station> · <board> — Tend`). The window closes itself when the station or
  the board goes away, as it does for a gone session today.
- Drawing and comments in the window keep the station board's rules: any
  session hosted by the station may draw, a station board keeps no history,
  and the recipient rules for comments are the station's.
- Bring back returns the board to the shell pane it came from, as today.

## Acceptance criteria

- [x] A station board carries out into its own window from its tab and from
  its More menu, shows live updates from every hosted session, and brings back.
- [x] ⌘ on a BA-07 link to a station board opens it in its own window.
- [x] A window open on a station board closes when the board is deleted or the
  station is removed; reopening a persisted window for a gone station board
  does nothing visible except closing.
- [x] Conversation-board windows, including ones persisted before this change,
  behave exactly as before.
- [x] Behaviour-first plain `bun test`, renderer and core typechecks,
  `bun run check-deps`; desktop window plumbing tested through its port.

## Owned paths

`packages/renderer/src/app/DetachedBoardWindow*`,
`packages/renderer/src/app/App.tsx` (detach wiring only), the own-window
adapters in `packages/renderer/src/boards/own-window*` and their desktop
counterparts in `apps/desktop/`, and the BA-07 note in
`backlog/board-artifacts/board-links-spec.md` that ⌘ on a station-board link
follows in place.

## Comments

2026-10-09 — Brian asked for this as a follow-up to BA-07's judgment call that
⌘ on a station-board link follows in place.

2026-10-09 — Built on `claude/worker-board-artifact-view-3d0767` in five
commits: the window's subject becomes `{holder, board}` with stored
`{sessionId, boardId}` read as a conversation's board (ebdf3417a); the window
holds a station's board, titled `<Station> · <board> — Tend`, closing when the
station or the board goes and following station links inside (e2ab8c2a6); a
station's board carries out from its tab's edge drag and its More menu, and the
desk or pane it left names where it went with Bring back (f9c859f75); ⌘ on a
station-board link opens its window (69e08f834); the Tauri port carries a
station's board both ways (de0ba702c).

Decisions taken while building, open for Brian:

- A station's board window is the canvas alone. There is no session behind it,
  so there is no chat column.
- It closes when the board it was opened on is deleted, even after the person
  switched to another of the station's boards inside it. A conversation's window
  still falls back to the session's next board and closes with none.
- "Open in a window" is now in the board tab's More menu wherever carrying out
  is offered, so a conversation's sheet in the shell gains it beside the
  session menu's "Open in a window". The desk's Boards carries out any holder's
  board, a conversation's included.
- While a board is in its window, the desk's Boards region or the pane that
  landed it shows `<board> · in its own window` (or the display's name) with
  Bring back, not a second live canvas. The board windows are shared through a
  renderer context (`own-window-context.tsx`) that App provides.
- A station tab carried into its own window does not mark boards as out, the
  same as conversation boards today.

Not done: no browser or Tauri pass of the station window; no visual-harness
state for it.

Gates, all green: `env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun test
packages/renderer packages/kit packages/protocol packages/boards apps/desktop
tooling/visual`, `npx tsc --noEmit -p packages/renderer`, `npx tsc --project
tsconfig.json --noEmit`, `PATH="/opt/homebrew/bin:$PATH" bun run check-deps`.

