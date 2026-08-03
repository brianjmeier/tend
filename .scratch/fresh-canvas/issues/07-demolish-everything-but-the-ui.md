# 07 — Demolish everything but the UI

Status: open

## Charter

Brian, 2026-08-02: *"we should demolish more, I think we are demolishing in
pieces and is unnecessarily slow, demolish everything just keep the ui."*

One slice replaces tickets 02–06. Everything above the UI is deleted —
the entire TS core (`src/`), the examples, the historical docs — and what
remains is the app you can see and touch: the renderer, the component
library, the native shell, the visual harness, plus the law and the active
map. The five-verb rebuild starts from that.

## Keep-list (exhaustive — if it is not here, it goes)

- **`ui/`** wholesale: App, `tend-ui.tsx` and every component (the shadcn
  source of the rebuild), styles, client interfaces, tauri-client,
  visual fixtures + harness (`visual.html`), and all `ui/src/*.test.tsx`.
  The ui tsc project keeps compiling and its tests keep passing.
- **`src-tauri/`** wholesale: window shell, attachment terminal (PTY /
  zellij attach — the take-over experience), settings, daemon
  ensure/probe/retirement, wire-vocabulary pins, cargo tests. The shell is
  part of the UI the user holds.
- **A stub sidecar** — the one permitted shim. The app must still build,
  open, and show an empty canvas: keep `src/daemon-sidecar.ts`'s entry
  role as a minimal stub daemon (marked `// fresh-canvas shim`, ~100 lines
  max) answering `/v1/health` (with the real buildId so the shell's
  handshake stays honest) and serving an empty-but-valid canvas stream the
  renderer decodes. Whatever tiny slice of `src/` the stub genuinely needs
  (buildId constant, snapshot shape) may stay beside it, shim-marked; the
  bar is "the app opens to an empty canvas," not "the old daemon in
  miniature."
- **Docs that describe what stands or what comes**: `docs/five-verbs.md`
  (the law), `design-qa.md`, `docs/agents/` tooling,
  `.scratch/fresh-canvas/` (this map), `AGENTS.md` (trimmed to true),
  `README.md` (trimmed hard: what Tend is, pointer to the law, how to run
  the app/harness/gates — delete every section describing deleted
  machinery).
- **`tend/site/`** untouched (deploys only when Brian pushes).
- Build plumbing the keep-list needs: `package.json` scripts (trimmed to
  what still exists), `build-sidecar.ts` (now building the stub),
  tauri build chain, biome/test configs.

## Deleted (everything else — highlights so nothing hides)

- **All of `src/`** except the stub seam above: runtime, contexts
  discovery/fingerprints, session service/registry/transport, daemon-host,
  wire, board, intake, presentation, companions, supervised-loop,
  context-builder, capabilities, view compile/serve, install-context-types
  — the lot. The rebuild writes the new daemon from the law; reference
  implementations live in git at `claude/two-props-daily-driver`.
- **All of `examples/`** and their tests.
- **All of `scripts/`** not needed by the surviving build.
- **`src/**` tests** wholesale (they test deleted code). `ui` and cargo
  tests survive and must pass.
- **The historical-docs purge from old ticket 06, executed now**: the
  `docs/` plan/brief/audit/findings/smoke files and `ui-audit-*` dirs,
  `prototypes/`, every `tmp/` handoff, `.scratch/two-props-daily-driver/`
  whole, `HANDOFF.md` cut to the current direction alone (rewritten to
  post-demolition truth), `CONTEXT.md` deleted (the law is the entry now),
  `docs/core-direction.md` folded (its load-bearing doctrine lines move
  into `docs/five-verbs.md` if not already there) then deleted.

## Gates (redefined for the smaller tree)

- `bun test` from the root: **0 fail** on what remains (ui tests).
- Typecheck: the ui tsc project clean; trim the `check-types` script to
  the projects that still exist (config edit in service of deletion —
  allowed, note it in the Answer).
- `bun run build:sidecar && bun run build` — the bundle builds.
- `cargo test` from `src-tauri/` — 0 fail (baseline 67).
- Proof-of-life: `bun run dev` harness renders `visual.html?state=populated`
  (or the nearest surviving state); note what you verified.

## Resolve

`## Answer`: what was kept vs cut (the keep-list confirmed item by item),
every judgment call at the stub seam, the exact shim files and line counts,
the size delta (`git diff --shortstat 352857df..HEAD` and, for the whole
demolition, `git diff --shortstat da96f33b..HEAD`), final test counts.
`Status: resolved` + one Decisions-so-far entry on the map. Commits green;
more than one commit is fine if each stands.

## Answer

(unwritten)
