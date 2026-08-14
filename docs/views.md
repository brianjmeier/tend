# Views — overview, focus, and the fold between them

*2026-08-13. Direction chosen by Brian out of the density round. The
living mockup is `tend/tmp/proposals/views.html` — open it; the flow is
the spec. Implementation planning happens in its own session; this page
just records what was decided.*

## The insight

A canvas and an open session want different pictures. Coding harnesses
(Codex, Claude Code, OpenCode) all fold the world into a sidebar the
moment you are in a conversation. The shipped canvas has only one
picture, so it neither scales at 40 items nor serves an open session.
The canvas gets **modes** — same collection, two ways of seeing it, and
an animated fold between them so the eye keeps its place.

## What was decided

- **Overview** (nothing selected): the Columns rendering — every context
  a column of bordered mini-cards (two-line title, chips: id + CI +
  failing gate names, tone as a left edge, session's word in the agent's
  hand). Brian picked Columns over Board/Ledger for cleanliness.
- **Focus** (something opened): the thing takes the middle at working
  size — headline, chips, agent line, session surface, mail strip,
  actions; an objectless card says "nothing runs until you press."
  Every context folds into a **left sidebar of collapsible folders**,
  still live: fire dots and counts on plates, one-line items, click to
  switch focus in place. Esc / "← canvas" returns.
- **The fold is a requirement, not garnish**: clicked card flies (FLIP)
  to the stage headline while the shell's grid folds the world into the
  sidebar; close reverses and lands on the origin card; reduced motion
  is instant.
- Modes and selection are **renderer state only** — the daemon never
  hears about views.
- Standing law survives untouched: two voices, fires never crowded out
  (plates carry them collapsed), search cannot hide a fire, frames,
  kit-as-one-file with the export pins.

## Still open (Brian rules when planning)

Sidebar item density (rows vs bare plates) · focus as route vs stack ·
whether authored views ever render the stage · clone-flight vs true
column morph · keyboard (j/k) in focus.
