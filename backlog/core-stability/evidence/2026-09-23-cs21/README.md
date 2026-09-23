# CS-21 evidence: a station's boards survive reconciliation and restart

Branch `claude/cs21-station-boards-survive`, on top of `origin/main` @ `c81663e3`.
Ticket: `backlog/core-stability/issues/21-context-boards-survive-reconciliation.md`.

## The defect

Station reconciliation in `apps/daemon/src/contexts/context-hosting.ts`
rebuilt each station record from its draw, sessions, defaults and conditions,
and dropped `boards`. So the next hosting pass after any patch wiped a
station's own board (a session's board was unaffected) and saved the station
to the state document without it. The fix keeps `record.boards` in that
rebuild. It is placed last, where `board.patch` leaves the field, because the
pass compares records by their JSON text.

## Live, in the real app (before and after)

Two isolated worlds, each with its own `HOME`, XDG directories and state
directory, set up with the headless runbook's kit. Nothing under
`~/.config/tend` was read or written.

- **before**: the daemon and the desktop renderer (live harness) from a
  detached worktree at `c81663e3` (plain `origin/main`).
- **after**: the same, from this branch.

Both worlds hold the same throwaway station, **Sketchpad**. It has no
sessions and no actions, and its page's one verb, **Open plan board**, opens
a desk that is the station's own board `plan`
(`<Boards address={{ context: station.id }} boardId="plan" />`). The sources
are in `sketchpad-tend.context.ts.txt` and `sketchpad-tend.view.tsx.txt`.

Playwright (Chromium from `/opt/pw-browsers`) runs the same steps in both
worlds (`drive-steps.mjs.txt`):

1. Open Sketchpad and then Open plan board. Draw one rectangle with the
   Rectangle tool.
2. Wait 5 s, counting down on screen.
3. Reload the page, then open the board again.
4. SIGTERM the daemon, start it again on the same state directory, reload,
   then open the board again.

The black caption at the top says which step is on screen. The boxed panel
at the top right is added by the test driver, not by Tend. Every 400 ms it
polls the daemon's `board.read {context: "sketchpad", board: "plan"}` and
shows the answer: green when the daemon holds the board, red when it refuses.

| Step | before (main `c81663e3`) | after (this branch) |
|---|---|---|
| Just drawn | `before-02-drawn.png`: daemon holds 1 shape | `after-02-drawn.png`: daemon holds 1 shape |
| 5 s later | `before-03-after-5s.png`: daemon refuses `holds no board "plan"` | `after-03-after-5s.png`: 1 shape, revision 2 |
| After a page reload | `before-04-after-reload.png`: the sheet is empty; daemon refuses | `after-04-after-reload.png`: the rectangle is back; 1 shape |
| After a daemon restart | `before-05-after-daemon-restart.png`: empty; daemon refuses | `after-05-after-daemon-restart.png`: the rectangle is back; 1 shape, revision 2 |
| Video | `before-station-board.webm` | `after-station-board.webm` |
| Driver log | `before-drive.txt` | `after-drive.txt` |
| Station record in `state-document.json` after the run | `before-state-document-sketchpad.json`: no `boards` key | `after-state-document-sketchpad.json`: `boards.plan` with the rectangle |

The driver's summary lines:

```
RESULT before: shapes at 5 s=none, after reload=none, after restart=none
RESULT after: shapes at 5 s=1, after reload=1, after restart=1
```

Notes:

- **On main, the sheet keeps showing the rectangle after the daemon has
  dropped it.** In `before-03-after-5s.png` the rectangle is still on the
  sheet while the daemon refuses the board; it only disappears on reload.
  The canvas keeps its own copy and nothing tells it the board is gone. That
  is why the status panel is there. It is not part of this fix; see the open
  questions in the PR.
- The rectangle is drawn at a different place after reload in both worlds.
  The sheet re-centres the view on open; the stored shape keeps its
  coordinates (`x: 272, y: 260` in both logs).
- `*-drive.txt`: the browser's `console.error: Failed to load resource`
  lines were removed. They are the status panel's own polls: 400 while the
  daemon holds no board `plan`, 502 while the daemon restarts. The first
  line of each log gives the count removed. Machine paths are shortened to
  `<scratch>`, `<main worktree>` and `<branch worktree>`.

## The new tests, failing on main and passing here

Both tests are in `apps/daemon/src/contexts/context-hosting.test.ts`, under
"the walking skeleton". They patch the board with the real
`createSessionBoards` verb and use no test doubles.

- **"a station's board survives reconciliation unchanged, as a session's
  does"**: patch a board on the station, run a hosting pass, read the same
  boards back, and check that the pass did not publish a new revision.
- **"a station's board survives a daemon restart from the state
  document"**: patch, shut the host and writer down, restart from the same
  state directory, run a pass, and read the same boards back.

| | Capture | Log |
|---|---|---|
| main `c81663e3` with this branch's test file copied in: **2 fail** (`boards` is `undefined` after the pass and after the restart) | `tests-red-on-main.png` | `tests-red-on-main.txt` |
| this branch: **2 pass** | `tests-green-on-branch.png` | `tests-green-on-branch.txt` |

## Local CI

Each CI job was run alone with bun 1.4.2, on this branch and on plain
`origin/main` at `c81663e3` in a detached worktree. `local-ci.txt` lists every
failing test on both sides.

| Job | This branch | Plain main `c81663e3` | Failures, and why |
|---|---|---|---|
| `test-shards.ts --list` | ok | ok | |
| `check-types` | exit 0 | exit 0 | |
| `check-deps` | exit 0 | exit 0 | |
| core shard | 2034 pass, 3 fail, 25 skip; rerun: 2035 pass, 2 fail, 25 skip | 2034 pass, 3 fail, 25 skip | Both sides: 2 `chmod` tests (root ignores `chmod`). Branch first run only: "compaction is visible until pi finishes it", a load flake; it passed on the rerun and passes alone on both. Main only: "offline authored publication survives two daemon restarts…" (`Publication custody is busy`), a flake on main. |
| contexts shard | 636 pass, 2 fail (includes the 2 new tests) | the 2 failures run alone fail the same way | Root ignores `chmod`: "an unreadable root is a loud failure" and "an unreadable context source stays framed". |
| machines shard | 802 pass, 3 fail | 802 pass, 3 fail, same tests | 2 login-environment tests (the `nvm` login profile prints under `sh -l`), 1 systemd-user test (no systemd user session). |
| ui shard | first run 1878 pass, 1 fail; rerun 1879 pass, 0 fail | 1879 pass, 0 fail | First run only: "every React and ReactDOM value the editor permits builds as an import" took 5.2 s under load; it passed on the rerun. |
| examples shard | first run 1403 pass, 2 fail, 12 skip; rerun 1404 pass, 1 fail, 12 skip | 1404 pass, 1 fail, 12 skip | Both sides: git 2.43 grep order. First run only: a worker-desk LSP test read a file twice; it passed on the rerun. |
| `test:gate` | 26 pass, 15 fail, 2 skip | 26 pass, 15 fail, 2 skip, same tests | The macOS-only `/private/tmp` cases. |
| fault harness (`bun test tooling/verification/fault-harness`) | 28 pass, 2 skip | 28 pass, 2 skip | The 2 skips are the soak cases, which need `TEND_FAULT_HARNESS_SOAK_MINUTES`. |
| streaming performance | 8 pass | 8 pass | |

CI's Rust fault-harness job (`cargo test --test fault_harness --test interop`)
was not run. This branch changes no Rust.
