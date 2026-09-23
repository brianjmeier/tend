# BD-02 — One script proves a board change with a mouse, a finger and a Pencil

`bun tooling/visual/board-proof.mjs --scenario smoke`, on this branch, against
the desktop dev server; then `--prod --profile desk` against `vite build` +
`vite preview`. Chromium is `/opt/pw-browsers/chromium-1194`. The ticket is
`backlog/board/issues/02-…` on the backlog branch; linking this folder from
it and ticking its criteria is a follow-up there, since the issues do not
live on this branch.

- `desk.webm`, `desk--0N-*.png`, `desk.facts.json` — 1440×1000 with a mouse:
  the mount check, a drag of intake, ArrowRight, ⌘Z.
- `ipad-land.webm`, `ipad-land--0N-*.png`, `ipad-land.facts.json` — 1366×1024,
  `hasTouch` and `isMobile`: a finger tap picks intake, a finger drag moves it
  80 px, and a pen stroke leaves one path. The page's own account of what it
  received is in the facts: the drag arrived as `touch` pointer events and
  nothing else; the stroke as `pen` events and nothing else, with pressure
  from 0.2 to 0.9 and tilt 30/10; and the path it left is drawn at
  stroke width 1.6 — the mean pressure × 2 × the default 1.25, wider than a
  mouse's stroke.
- `ipad-port.webm`, `ipad-port--0N-*.png`, `ipad-port.facts.json` — 1024×1366,
  the same.
- The videos show the hand: a blue dot for the mouse, a wide orange disc for
  the finger while it is down, a purple dot that grows with pressure for the
  pen. The step screenshots hide it.
- `smoke-dev.log` — the whole run's console: the facts each profile printed,
  with the frame-timing lines (`inputs N · to paint p50 … p95 … max … · long
  tasks …`) for the drag and the stroke. Timing is event-to-frame-done: from
  the input's timestamp to a task queued from the animation frame after it,
  so the handler's work, layout and paint, and the render React defers to
  its scheduler all count. On the dev build the desk drag reads p50 38.9 ms,
  p95 78.4 ms (one long task, 81 ms); the iPad finger drags p50 55.6–70 ms,
  p95 ≈ 120 ms; the pen strokes p50 34–40 ms, p95 73–78 ms.
- `smoke-prod-desk.log` — the desk profile against the production build:
  the drag reads p50 14.8 ms, p95 25.4 ms, max 34.8 ms, no long task. These
  are the numbers BD-05's gate starts from.
