# Board sidebar in the session window — captures for sign-off

Queue item 1 of `HANDOFF.md` (2026-07-26). Harness: `visual.html?state=boards-chips`
and `…-dark`, viewport 2160×1350 (captures are scaled). Session `PR #479 ·
payments retry` keeps a board at revision 6 holding an unanswered `ask`; the
terminal area is blank because the visual client has no real attachment.

| | Light | Dark |
|---|---|---|
| Floating, too narrow — the toggle pulses | `01` | `04` |
| Floating, widened by clicking the toggle | `02` | `05` |
| Maximized | `03` | `06` |

## What the captures show

- **Same renderer, same rails.** The column is `ArtifactRenderer` over the board
  document the chip's per-revision fetch already paid for, dispatching on the
  session's own artifact-interaction rail. No second board implementation.
- **`board` reads the same everywhere.** The titlebar toggle wears the canvas
  chip's voice, and takes the same `--call` pulse when the board wants to be
  seen and the window has no room for it.
- **Reveal on write.** A revision bump while the window is open slides the board
  in. A window that merely *arrives* onto an already-written board reveals it
  only when it is calling — an unanswered `ask`, the same signal the chip pulses
  on — so quiet boards never intrude. Dismissing keeps it closed until the next
  write.
- **Both window states, width permitting.** Maximized always has room; floating
  only when the terminal keeps its 420px minimum beside the 320px board. The
  default floating window (680px) does not, so it pulses — and clicking the
  toggle widens the window to fit rather than dead-ending on a pulse the click
  cannot clear (01 → 02).

## Open for Brian

- Board column width is 320px, fixed. Resizable is a later ask if it bites.
- The motion is the board's own slide (`session-board-in`, `--motion-med`,
  reduced-motion honored); the grid column snaps so the terminal refits once
  instead of on every animation frame.
