# Tend handoff — 2026-07-30 (evening)

**The dark-canvas defect is FIXED (`f595483e`), captures prove it
(`9730a3bc`, `docs/ui-audit-20260730-canvas-dark/`).** Brian answered the
open decision by pointing at the landing page: the board is not white paper
in a dark room — the paper itself is themed (obsidian + cream ink + brass in
dark; warm card + near-black + cobalt in light). And the landing's own copy
("status lines are for glancing") settled the strip question: a glance is a
handwritten line, not a bitmap.

What shipped, in `ui/src/ArtifactPanel.tsx` + `ui/src/styles.css`:

1. **The bitmap reads theme tokens at repaint time** — new `--canvas-paper` /
   `--canvas-grid` (dot grid, painted into the bitmap) plus the four existing
   inks `--ink`/`--brick`/`--accent`/`--green` (the dark values were already
   the landing's). Stored element hexes stay CANONICAL — no grammar change,
   no migration; `resolveCanvasInk` decides what a hex draws as per theme,
   and an out-of-palette hex that would sink into the paper (WCAG-ish
   contrast < 1.8) falls back to the theme ink rather than vanishing.
   Swatches display the themed color, store the canonical hex. Theme flips
   repaint for free: appearance is React state, and the repaint effect is
   dep-less.
2. **A still canvas of nothing but text renders glance lines** (hand voice,
   `mono` gets the print voice); an empty one renders nothing. The
   interactive board keeps its drawing surface either way. Strip compositions
   in `examples/` were NOT touched — the fix is renderer-side, so no config
   re-copy is needed.

Guards: palette-resolution + luminance-fallback + glance/bitmap-boundary
tests, and a CSS ratchet pinning the dark block to its own
`--canvas-paper`/`--canvas-grid` — no DOM assertion can see a bitmap go
white, which is exactly how this escaped. A `presented`-state fixture
(`pr-medics`) keeps the glance shape under visual review; `boards-dark` and
`presented-dark` are the states to capture.

**Trap that nearly bit again:** yesterday's vite dev server was still alive
on :5199 serving the pre-fix bundle; the fresh one came up on :5173. A
capture from the stale port would have measured yesterday's code and called
the fix broken. Check the port your own `bun run dev` prints.

## Where everything stands

Branch `claude/shared-canvas-poc`, worktree `/Users/brianmeier/dev/tend-wt-canvas`,
NOTHING pushed (standing rule — local main is deliberately ahead of origin):

- `b5eddd82` standalone PoC (`tend/prototypes/shared-canvas/`; dev servers on
  :4747 (PoC) and :5199 (vite visual harness) may still be running)
- `10079898` session board = one shared canvas: element grammar in
  `src/board.ts` (stroke/text/rect/ellipse/arrow + color/author/mono), marks
  rail `POST /v1/sessions/:id/artifacts/marks` (merge daemon-side, author
  stamped, erase-by-index revision-gated, notice = counts through the 3KiB
  interaction rail as session input), delta-only pi tools
  `board_update`/`board_look` (extension does read-merge-write; model never
  re-emits the board), pi's duplicated 26-type compiler DELETED,
  `board-parity.test.ts` shrunk to the element grammar
- `cb3d8d09` full vocabulary teardown: **the perceiver rule** (recorded in
  `docs/board-api.md` header) — perceiver-read surfaces draw, code-consumed
  controls stay typed. Survivors: `canvas, text-input, select, checkbox,
  button, stack, row`. Recorded losses: live session-refs, ask-attention
  (agent-status channel instead), dispatched plan ticks. Legacy stored boards
  render fallback boxes naming each retired type until the first draw
  replaces them. pr-medics fleet board is a pure function drawing elements;
  board-agent composes elements from intent.

Gates at `cb3d8d09`: **796 bun / 97 cargo / 0 fail**, types clean (three tsc
projects). Live-path e2e `src/canvas-live-path.test.ts` proves the loop on a
real socket: real serveTendApi + daemon-minted agent capability + real
pi-extension + real wire client; a forged `author:"agent"` is overwritten to
`"user"` on the wire; a replayed revision gets 409; only zellij and the model
are faked (`createDefaultTendWireClient` takes an injectable env,
wire-client.ts:344).

## The live loop feel-test found two real defects (both FIXED, `6793483b` + `59767f71`)

Brian drew on a worker's board and hit both within minutes — neither was
reachable by any gate we had:

1. **Hand-back errored "Tend's local service could not be reached."** The
   webview reaches the daemon through the Rust bridge (`src-tauri/src/uds.rs`),
   whose `validate_request` allowlists every path — and the marks route
   shipped without an arm. The bridge refused the POST as
   `bridge-invalid-request`, and daemon-rpc wears ANY invoke rejection as
   daemon-unavailable, so the symptom pointed at a dead daemon that was fine.
   The live-path e2e drives the bun wire client over the real socket; the
   bridge exists only in the installed app. **Rule: a new daemon route isn't
   done until `uds.rs` has its arm** — nothing structural enforces this yet.
2. **The text tool couldn't type.** The entry input mounts and autofocuses
   during pointerdown; the compat mousedown that trails it moves focus to the
   body, and that blur commits an empty draft and unmounts the input before a
   key lands. Headless tests never fire the compat event — real pointers do.
   The surface now cancels the mousedown, and a canvas press is what settles
   an open note (pen and erase included), doing the job the blur used to.

Related caution: the bridge caps POST bodies at 64KiB (`MAX_REQUEST_BYTES`).
A very heavy hand-back — a dozen max-length strokes — would be refused and
wear the same "could not be reached" costume. Not today's problem, but if it
ever bites, the fix is a friendlier error (or chunked hand-backs), not a
bigger cap alone.

## The install (updated 2026-07-31 ~17:30 — `59767f71` is the live app)

Fourth install, after the two feel-test fixes: old app at
`~/.Trash/Tend-pre-boardfixes-20260731-173008.app`; fresh daemon
`dfcc6aa4…`, three contexts active. The daemon was TERMed with ONE session
alive (`worker-62623ce6…`, workers) — it survived in zellij and the new
daemon re-adopted it, first live proof of that path. Gates 808 bun /
97 cargo / 0 fail.

## The previous install (2026-07-31 ~12:04, superseded)

Re-installed after the board-chip fix: **no board, no chip** — the session
titlebar toggle renders only once the artifact fetch lands with views
(clicking it over empty views was a dead-feeling pulse; Brian hit the same
symptom's sibling on the LANDING page, where two of three mockup `board`
chips were bare spans — fixed in `e72a3a93`, deploys with the next push).
Daemon idle before TERM; old app at
`~/.Trash/Tend-pre-boardchip-20260731-120437.app`; fresh daemon
`3a3b61f4…`, three contexts active, zero issues. Gates 804 bun / 0 fail.

The prior install (2026-07-30 ~14:07, themed build `9730a3bc`): old app at
`~/.Trash/Tend-pre-canvastheme-20260730-140711.app`. No config re-copy was
needed for either — neither fix touched `examples/`. The earlier install
notes below still describe the procedure and its hazards.

## The previous install (2026-07-30 ~11:00, superseded)

- New bundle at `/Applications/Tend.app`; previous app preserved at
  `~/.Trash/Tend-pre-canvas-20260730-110037.app`. The old daemon was TERMed
  BEFORE install (stale-daemon adoption hazard); fresh daemon verified by
  instance id over the socket.
- `~/.config/tend/contexts/{pr-babysitters,reviewers,workers}` +
  `profiles/pi-personal-subscription` re-copied from the branch examples.
  Backups at `~/.config/tend/backups-20260730/`. **Gotcha found the hard
  way:** backups must live OUTSIDE `~/.config/tend/contexts/` — discovery
  scans every subdirectory, and a backup's `tend.context.ts` triggers
  `duplicate-context-id`, flipping every context to unavailable. After moving
  the backups out: 3 contexts active, zero issues, marks route live.
- Driving the local daemon: bun `fetch(url, {unix: sock})`; curl POST is
  hook-blocked, curl GET is fine. `/v1/canvas/stream` is **NDJSON, not SSE**.

## Next session, in order

1. **Resume the live loop feel-test**: it STARTED (worker-62623ce6 in
   workers, still alive) and immediately surfaced the two defects above —
   both now fixed and installed, so hand-back and text notes work. What's
   still unmeasured is the FEEL: hand-back → notice → `board_look` latency;
   auto-handoff-on-pause exists only in the standalone PoC, not the app.
2. Carried items: devbox live checks (box is DOWN; starting it =
   `gcloud compute instances start dev-brian`, zone us-west1-a, project
   theoai-devservers — ask Brian, you cannot run it); remote-daemon phase 5;
   `repositoryPath` sweep flag from the storage seam
   (`docs/context-storage-seam.md`).
3. Smaller: the strip glance ignores element geometry (document order only) —
   fine for today's single-line strips, worth revisiting if a context authors
   multi-column glance text. And `/v1/contexts/{id}/board` 400s
   (`context-board-unavailable`) for all three contexts — consistent today
   (no summaries → no chips render), but if a context starts composing a
   board and summary/document ever disagree, the chip renders and the panel
   errors.

## How to work this (unchanged, Brian-endorsed)

Orchestrate, don't implement — subagents per lane (this session: w1 src /
w3 ui / w2 examples / w4 e2e, each gated in isolation, integrator runs full
gates). Absolute paths everywhere (a zoxide `cd` shim hijacks bare `cd` and
resets cwd, and it eats stdin pipes to nested `claude -p` — pass prompts as
argv). Gates from `tend/`: full `bun test` + `grep "(fail)"` (never tail away
failing names), `bun run check-types`; cargo needs BOTH `bun run
build:sidecar` and `bun run build`. `bun test src/` from tend/ ALSO matches
`ui/src/` — isolate lanes from the workspace root with `tend/src/`,
`tend/ui/`, `tend/examples/`. Never push. Never `rm -rf` (hook). Distrust
green: run validators on real bytes, and don't probe React state
synchronously after dispatching events.
