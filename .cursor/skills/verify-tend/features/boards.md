# Drawing on a board

The person opens a session's sheet, selects and moves shapes, nudges them with
keys, undoes an edit, and draws with touch or a pressure-sensitive pen.

## Sub-features

- `board-open`: opening the session reaches its board once.
- `board-move`: mouse or finger input moves the actual shape.
- `board-nudge-undo`: ArrowRight nudges once; undo removes only that nudge.
- `board-pen`: pressure/tilt input leaves one path with the observed stroke width.
- `board-tools`: Select, Pencil and Rectangle are accessible tool controls.

## How to get to it (user POV)

- In the whiteboard visual fixture, choose Planner then Notifications rollout.
- On a small/touch screen, first open Sidebar, then choose the same destinations.
- Select a shape on the sheet and drag it; use the floating Tools strip to draw.
- Existing visual states open at `visual.html?state=whiteboard`.

## Driving it with board-proof

Preconditions:

- Existing repo dependencies, Chrome/Chromium and Playwright's ffmpeg are present.
  On this Mac the browser cache is `~/Library/Caches/ms-playwright`. Do not
  download missing browsers or ffmpeg from this task.
- With a dependency-less worktree, keep the generated helper's `serve` running
  to hold its temporary dependency link while invoking the board script.
- This recipe starts a separate fixture Vite server; do not pass the generated
  request server as `--base` because it serves a different browser entry.
- Serialize same-scenario board runs and preserve the previous output first.

- **Mouse path.** Run this literal command from the repository root:

```sh
PLAYWRIGHT_BROWSERS_PATH="$HOME/Library/Caches/ms-playwright" \
TEND_CHROMIUM='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
/opt/homebrew/bin/bun tooling/visual/board-proof.mjs --scenario smoke --profile desk
```

  It opens Planner → Notifications rollout, checks the board mounted once,
  selects `intake`, drags 80 screen pixels, presses ArrowRight and undoes once.
  Require exit 0 and all recorded checks true; the drag remains after undo.
- **Finger and pen paths.** Replace `--profile desk` with `--profile ipad-land`
  or `--profile ipad-port`, or omit the profile to run all three. The page must
  receive touch events for the drag and pen events with light-to-firm pressure
  and tilt 30/10 for the stroke. One additional path remains on the sheet.
- **Stable reading.** The driver uses `svg[data-board="plan"]`,
  `[data-shape="intake"]`, `[data-selected]` and tool buttons by accessible
  name. It reads DOM geometry after physical input; it does not call an
  internal setter to manufacture the result.
- **Evidence.** Inspect `.cache/board-proof/smoke/desk.facts.json`, its step
  PNGs and `desk.webm` (or the corresponding iPad names). Copy the directory
  into this verification run's evidence before another smoke overwrites it.
  The script closes the browser and its own Vite server; stop the generated
  `serve` afterward to remove its dependency link and temporary daemon state.
- **Durable companion.** For board authoring through real authored actions,
  run `TEND_ACCEPTANCE=1 /opt/homebrew/bin/bun test tests/acceptance/board-authoring.test.ts`
  while dependencies are available. Retain stdout/stderr and exit code. It is
  separate evidence, not proof that the fixture gesture persisted on a daemon.

## Gotchas

- The visual harness uses a double at the production TendClientPort boundary.
  This proves renderer input/geometry, not persistence or a full native app.
- Emulated iPad touch and pen input do not establish real Pencil/device behavior.
- The board script's shared output is replaced by a completed rerun. Copy cited
  evidence first; incomplete attempts leave a `.run` directory for diagnosis.
- Missing ffmpeg invalidates a video proof. Never silently replace it with a
  claimed pass, or install a dependency contrary to the repository contract.
- Timing evidence requires `--prod` on an idle machine and the dedicated
  `drag-cost` scenario; ordinary smoke is not a performance claim.
