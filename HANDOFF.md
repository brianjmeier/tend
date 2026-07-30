# Tend handoff — 2026-07-30

**THE OPEN ISSUE, first:** the canvas board shipped, the vocabulary teardown
shipped, the build is INSTALLED as the live app — and the canvas looks really
bad in the dark theme. Brian's screenshot: the Workers strip shows a glaring
solid-WHITE rectangle holding one line of handwritten text, on a dark canvas.
Two distinct defects compound:

1. **The canvas surface is theme-blind.** `ui/src/ArtifactPanel.tsx`
   (`CanvasBoardSurface` → `repaint()`) hardcodes `fillStyle = "#ffffff"` for
   the bitmap background, `.artifact-canvas__surface` in `ui/src/styles.css`
   hardcodes `background: #fff`, and the default element ink is `#1a1a1a` with
   a fixed palette (`canvasInkColors`). None of it reads theme tokens
   (`--paper`/`--ink`/per-theme scales — see memory `tend-design-polish`).
   Dark theme therefore gets a white card. Deciding the RIGHT fix needs Brian:
   (a) paper-colored surface per theme with ink tokens (authored element
   colors then need theme mapping, or a "named ink" palette instead of hex —
   a grammar change), or (b) canvas keeps a deliberate always-paper look
   (a real whiteboard in a dark room) but styled to belong (tone/border/
   shadow), or (c) theme-aware draw-time remapping of the four known palette
   hexes onto theme inks — no grammar change, likely the cheapest good option.
2. **The strip got heavier, not lighter.** The old one-line `note` glance text
   became a full canvas bitmap box (the mechanical migration of the
   `pr-babysitters`/`workers`/`reviewers` strip compositions). A glance line
   probably should not be a bitmap: options are a plain-text rendering for
   single-text-element canvases, a lightweight strip treatment, or glance text
   as renderer chrome. Product call = Brian's.

Both fixes land in `ui/src/ArtifactPanel.tsx` + `ui/src/styles.css` and
possibly the strip compositions in `examples/contexts/*/` (re-copy configs
after changing those — install notes below).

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

## The install (done 2026-07-30 ~11:00 — this build IS the live app)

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

1. **Fix the dark-theme canvas** (the issue above). Decide (a)/(b)/(c) with
   Brian; if strip compositions change, re-copy configs and rebuild/reinstall
   (`bun run tauri:build`, TERM daemon first). `bun run dev` →
   `http://localhost:5199/visual.html?state=boards` renders fixtures without
   installing. Add a DARK-THEME visual check this time — the teardown shipped
   without one, which is exactly how this escaped.
2. **Live loop feel-test**: start a worker, agent `board_update`s, draw back
   in the board column, agent `board_look`s. Machinery is proven; the FEEL is
   not (hand-back → notice → look latency; auto-handoff-on-pause exists only
   in the standalone PoC, not the app).
3. Carried items: devbox live checks (box is DOWN; starting it =
   `gcloud compute instances start dev-brian`, zone us-west1-a, project
   theoai-devservers — ask Brian, you cannot run it); remote-daemon phase 5;
   `repositoryPath` sweep flag from the storage seam
   (`docs/context-storage-seam.md`).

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
