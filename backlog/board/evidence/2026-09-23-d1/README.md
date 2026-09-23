# BD-01 and BD-02 — evidence, 2026-09-23

Every file here was taken with this branch's own script,
`bun tooling/visual/board-proof.mjs --scenario smoke`, at the branch's head
(after the simplify pass). Chromium is Playwright's under `/opt/pw-browsers`.
It replaces the earlier `BD-01/` and `BD-02/` folders, whose timing lines came
from the sampler before the review changed where it stamps an input.

## before/ — the base branch's harness (`claude/html-board-comments-linear`, 4d86bc2f)

This is the same script, run with `--base` against a vite dev server of a
worktree at the base branch. That server serves `visual.html` with
`<script src="/tooling/visual/src/visual.tsx">` and the `/tooling/visual` alias.

- `desk.webm`, `desk--0N-*.png`, `desk.facts.json`: the mount counter reads 0
  (the base has no counter), and the console carries "already been passed to
  createRoot". Intake is dragged from x 40 to 127.5. ArrowRight leaves it at
  127.5, so the nudge never lands, and the undo check fails with it. Four
  checks fail.
- `ipad-land.facts.json`, `ipad-port.facts.json` and a `--01-board-open.png`
  for each: the same double mount on both iPad profiles. The finger and pen
  steps pass there, so the input drivers are not what BD-01 fixes.
- `smoke-on-base.log`: the whole run. It exits 1.

## after/ — this branch, vite dev server

- `desk.webm`, `desk--01-board-open.png` … `desk--04-undone.png`,
  `desk.facts.json` (1440×1000, mouse): mounts 1, no createRoot warning.
  Intake moves 40 → 127.5 after the 80 px drag, 128.5 after ArrowRight (the
  dragged x + 1), and back to 127.5 after one ⌘Z (only the nudge is undone;
  the drag stands). This covers BD-01's first two criteria.
- `ipad-land.*` (1366×1024) and `ipad-port.*` (1024×1366), both with
  `hasTouch` and `isMobile`: a finger tap selects intake and a finger drag
  moves it 80 screen px. The page received that drag as `touch` pointer
  events only. A pen stroke leaves one new path (12 → 13 shapes). The page
  received it as `pen` events only, with pressure 0.2–0.9 and tilt 30/10, and
  the path is drawn at stroke width 1.6 (mean pressure × 2 × 1.25). This
  covers BD-02's three-profile criterion.
- The videos show the hand: a blue dot for the mouse, an orange disc for a
  finger while it is down, and a purple dot for the pen that grows with
  pressure. The step screenshots hide these markers.
- `smoke-dev.log`: every fact and check, plus the frame-timing lines. On the
  dev build, event to the frame that painted the answer:

  | Profile | Input | p50 | p95 | max |
  |---|---|---|---|---|
  | desk | mouse drag | 47.6 ms | 67.4 ms | 74.8 ms |
  | ipad-land | finger drag | 53.1 ms | 76.7 ms | 77.3 ms |
  | ipad-land | pen stroke | 54.3 ms | 92.5 ms | 118.2 ms |
  | ipad-port | finger drag | 51.5 ms | 94.7 ms | 99.2 ms |
  | ipad-port | pen stroke | 54.4 ms | 79.8 ms | 92.4 ms |

  There were no long tasks.

## after-prod/ — this branch, `--prod` (`vite build` + `vite preview`)

- `smoke-prod.log` and the three `*.facts.json` files: every check passes
  against the production build. The `video` and `shots` fields in those facts
  name files that were left out here to keep the folder small, because they
  match `after/`. Timing:

  | Profile | Input | p50 | p95 | max |
  |---|---|---|---|---|
  | desk | mouse drag | 33.8 ms | 48.9 ms | 53 ms |
  | ipad-land | finger drag | 62.2 ms | 97.7 ms | 101 ms |
  | ipad-land | pen stroke | 37.1 ms | 52.4 ms | 62 ms |
  | ipad-port | finger drag | 49.8 ms | 63.7 ms | 89 ms |
  | ipad-port | pen stroke | 35.9 ms | 56.2 ms | 68.5 ms |

  There were no long tasks. These are the numbers BD-05 and BD-43 start from.
  The box was running other agents' test suites at the same time (load ≈ 4
  on 4 cores), so they are an upper bound.

Linking this folder from the tickets and ticking their criteria are left for
the backlog branch, since the issues do not live on this branch.
