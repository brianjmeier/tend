# BD-02 — One script proves a board change with a mouse, a finger and a Pencil

`bun tooling/visual/board-proof.mjs --scenario smoke`, on this branch, against
the desktop dev server; then `--prod --profile desk` against `vite build` +
`vite preview`. Chromium is `/opt/pw-browsers/chromium-1194`.

- `desk.webm`, `desk--0N-*.png`, `desk.facts.json` — 1440×1000 with a mouse:
  the mount check, a drag of intake, ArrowRight, ⌘Z.
- `ipad-land.webm`, `ipad-land--0N-*.png`, `ipad-land.facts.json` — 1366×1024,
  `hasTouch` and `isMobile`: a finger tap picks intake, a finger drag moves it
  80 px, and a pen stroke (CDP `pointerType: "pen"`, force 0.2→0.9→0.2, tilt
  30/10) leaves one path.
- `ipad-port.webm`, `ipad-port--0N-*.png`, `ipad-port.facts.json` — 1024×1366,
  the same.
- `smoke-dev.log` — the whole run's console: the facts each profile printed,
  with the frame-timing lines (`inputs N · to paint p50 … p95 … max … · long
  tasks …`) for the drag and the stroke.
- `smoke-prod-desk.log` — the desk profile against the production build.
