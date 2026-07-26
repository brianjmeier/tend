# Board sidebar in the session window — captures for sign-off

Queue item 1 of `HANDOFF.md` (2026-07-26). Harness: `visual.html?state=boards-chips`
and `…-dark`, viewport 2160×1350 (captures are scaled). Session `PR #479 ·
payments retry` keeps a board at revision 6 holding an unanswered `ask`; the
terminal area is blank because the visual client has no real attachment.

| | Light | Dark |
|---|---|---|
| Floating, too narrow — the toggle pulses | `01` | `04` |
| Floating, widened by clicking the toggle | `02` | `05` |
| Maximized, default 320px | `03` | `06` |
| Maximized, dragged to 460px (splitter hovered) | `07` | `08` |
| The chooser, for a session keeping two artifacts | `09` | — |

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

- **Resizable.** A splitter sits on the board's left edge — invisible until
  hovered or focused, then a hairline in `--accent`. Drag left for a wider
  board; `role="separator"` with arrow keys does the same from the keyboard.
  Bounds are 240px and whatever leaves the terminal its 420px minimum. The
  width you settle on is what the next window you open starts at.

- **It holds everything the session has written**, not only the board. The
  Session Artifacts window is retired: the chooser at the column's head appears
  only when there is more than one artifact, and the board is what it opens on.
  The canvas board chip now opens the session's own window with the column
  already showing.

## Open for Brian

- A generic artifact authored for a wide surface overhangs the column's right
  padding by about 16px (capture `09`, the stat cards). Boards are authored
  narrow so they are unaffected. Worth a pass if it bothers you.
- Width persists for the session, not across restarts — that would need a
  settings field and a daemon round trip. Say the word if it should.
- The motion is the board's own slide (`session-board-in`, `--motion-med`,
  reduced-motion honored); the grid column snaps so the terminal refits once
  instead of on every animation frame. Dragging the splitter refits per pointer
  move, exactly as dragging the window's own edge already does.
