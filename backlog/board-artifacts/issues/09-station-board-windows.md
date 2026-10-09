# BA-09 — A station board opens in its own window

ID: BA-09
Status: ready-for-agent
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

- [ ] A station board carries out into its own window from its tab and from
  its More menu, shows live updates from every hosted session, and brings back.
- [ ] ⌘ on a BA-07 link to a station board opens it in its own window.
- [ ] A window open on a station board closes when the board is deleted or the
  station is removed; reopening a persisted window for a gone station board
  does nothing visible except closing.
- [ ] Conversation-board windows, including ones persisted before this change,
  behave exactly as before.
- [ ] Behaviour-first plain `bun test`, renderer and core typechecks,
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
