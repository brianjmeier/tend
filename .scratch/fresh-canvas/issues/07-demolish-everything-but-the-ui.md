# 07 — Demolish everything but the UI

Status: resolved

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

Two commits, each green: `40296bec` (the code cut) and `426332bc` (the docs
purge). Tracked files 554 → 144.

### The keep-list, item by item

- **`ui/` wholesale — kept, with one edit.** Every component, style, decoder,
  fixture, harness and test stands. The one edit was forced:
  `ArtifactPanel.test.tsx` imported `compileBoardDocument` and
  `maximumAuthoredBoardComponents` from `src/board.ts`, which the ticket
  deletes. That import fed exactly one test, of the renderer's 512-component
  budget. The test now builds its document from the file's own `board()` helper
  against a locally-declared `maximumRenderedComponents = 512`, and asserts the
  same renderer-side fact: nothing falls off the end, no fallback boxes. The
  producing half of that pair (a compiler filling the budget, covered by
  `src/board.test.ts`) went with the daemon and is not replaced. Net: one import
  removed, two constants added, one test body rewritten, ~1160 of 1185 lines
  untouched. **No ui source file was touched — only that one test.**
- **`src-tauri/` wholesale — kept, untouched.** Not one Rust line changed, and
  no pin needed updating: all four files `wire_vocabulary.rs` `include_str!`s
  survived (`src/wire-vocabulary.ts`, `src/build-identity-cases.json`,
  `ui/src/tauri-client.ts`, `ui/src/client.ts`). The sidecar-path test pins
  `tend-daemon` beside the executable, which the stub still is. **67 cargo
  tests, the exact baseline** — the three-way version pin
  (`tauri.conf.json` / `Cargo.toml` / `TEND_BUILD_ID`) is untouched at `0.1.7`.
- **The stub sidecar — written, and verified against the real decoders.** See
  below.
- **Docs — `docs/five-verbs.md`, `docs/agents/`, `design-qa.md`,
  `.scratch/fresh-canvas/` kept**; `README.md`, `AGENTS.md`, `HANDOFF.md`
  rewritten to post-demolition truth; `docs/agents/domain.md` repointed off the
  deleted `CONTEXT.md` / `core-direction.md` onto the law.
- **`site/` — untouched.** Not one file.
- **Build plumbing kept:** `package.json`, `tsconfig.json`, `scripts/build-sidecar.ts`,
  `ui/vite.config.ts`, `ui/tsconfig.json`, the tauri chain, `bun.lock`, `.gitignore`.

### The stub seam

`src/daemon-sidecar.ts` — **131 lines, of which 21 are the `// fresh-canvas
shim` header; 110 are code.** It parses `--socket-path` out of argv (ignoring
the other three flags the shell passes), unlinks a stale socket, and serves:

- `GET /v1/health` → `{protocolVersion, daemonInstanceId, buildId, status:"ready"}`,
  exactly the four keys Rust's `AvailableHealth` accepts under
  `deny_unknown_fields`.
- `GET /v1/canvas/stream` → `application/x-ndjson`, three lines — `hello`
  (carrying `TEND_BUILD_ID`), `status: ready`, then a `snapshot` of
  `{revision: 0, contexts: []}` — then holds the connection open, because
  closing it is how the renderer learns a daemon went away.
- Everything else → 404.

It also writes `${socket}.lock` as `{version, pid, uid}` and unlinks lock and
socket on SIGTERM/SIGINT. That is not needed to *be* joined — this stub always
matches the build — but it is what lets the next daemon retire *it*, which is
the handshake's other direction.

**Verified, not assumed.** The compiled binary was run on a real UDS and its
literal bytes pushed through `ui/src/canvas-stream.ts`'s own
`createCanvasStreamConsumer`: it emitted exactly one snapshot,
`{"revision":0,"contexts":[]}`, with no protocol failure and no build skew. An
unserved route answered 404; socket and lock were both gone after SIGTERM.

**Three `src/` files stayed beside it, and none is a shim.** They are the
keep-list's own dependencies, which is a stronger claim than "the stub needs
them":
- `wire-vocabulary.ts` (347 lines) — imported by seven `ui/src` modules and
  `include_str!`d by Rust.
- `context-view-surface.ts` (99 lines) — imported by four `ui/src` modules; the
  view-pipeline contract five-verbs names as bedrock.
- `build-identity-cases.json` — the cross-language build-identity table Rust
  reads at compile time.

Judgment call: inlining `TEND_BUILD_ID` was the alternative, and it was wrong —
`wire-vocabulary.ts` has to survive for `ui/` regardless, so a second copy would
have been pure drift risk against a file that was staying anyway.

### What was cut

`src/` 51 files (runtime, contexts, session service/registry/transport,
daemon-host, wire, board, intake, presentation, companions, supervised-loop,
context-builder, artifact, model, protocol, zellij, ssh, and every `src/**`
test) · `examples/` whole · `scripts/install-context-types.ts` + its test +
`scripts/pi-test` · `config/` · `prototype/` · `tmp/` (15 handoffs and plans) ·
`docs/` 207 files (every plan, brief, audit, findings and smoke record, 15
`ui-audit-*` capture dirs, `docs/examples/`) · `.scratch/two-props-daily-driver/`
whole · `CONTEXT.md` · `docs/core-direction.md`.

### Judgment calls

1. **`docs/core-direction.md` folded before deletion.** Seven doctrine lines the
   law did not already state moved into `docs/five-verbs.md` as a new
   *Inherited doctrine* section: trust (no sandbox), the personal-setup
   guardrail, where Effect lives (the daemon-side half of a rule the law only
   stated for authors), declared-not-located context identity, the failed reload
   that keeps the last working version, snapshot revisions, and never a process
   per SDK call. The rest of that file described machinery that no longer exists.
2. **`scripts/install-context-types.ts` deleted** although `five-verbs.md`
   lists it under Bedrock. Its whole input — `src/context-surface.ts` and the
   `tend` package surface — is gone, so it can install nothing. Ticket 07's
   keep-list is the authority and does not name it. The rebuild rewrites it when
   there is a surface to read. **The law's Bedrock list is now stale on this one
   line** and should be corrected when the rebuild reintroduces it.
3. **`src/wire-vocabulary.test.ts` deleted with the rest of `src/**`.** It
   imported `./model`, `./protocol` and `./session`, so it could not survive
   intact. **Coverage genuinely lost on the bun side:** the "this module imports
   nothing" ratchet that keeps Effect out of the renderer bundle. The Rust
   mirror (`wire_vocabulary.rs`) still pins `TEND_BUILD_ID`'s presence and shape
   and the status-message table, so the cross-language contract is intact — but
   nothing now stops someone adding an `import` to `wire-vocabulary.ts`. Worth a
   three-line test in the rebuild.
4. **`src/wire-contracts.test.ts` deleted** for the same reason (it booted a
   real daemon). Its Rust-facing assertions are mirrored by
   `src-tauri/src/wire_vocabulary.rs`, which is why cargo stayed at 67.
5. **`prototypes/` left in place — the one purge item not executed.** It is
   **untracked** (generated PoC run state: `scene.json`, `look.json`,
   `turns.log`, `scene.png`), so git is *not* its archive and deleting it would
   be irreversible. Every other purge item is recoverable from
   `claude/two-props-daily-driver`. One `rm` removes it if Brian wants it gone.

### Config edits, all in service of deletion

- `package.json`: dropped the `install-context-types` script; `check-types` no
  longer chains `check-types:examples`, and that script is gone.
- `tsconfig.json`: dropped the `"tend": ["./src/index.ts"]` path (the package
  the deleted daemon synthesized); kept `tend/ui`. `include` unchanged — both
  globs still resolve.
- No test-config edit was needed: `bun test` from the root already scoped to
  what exists.

### Gates

| Gate | Result |
|---|---|
| `bun test` (root) | **332 pass / 0 fail**, 17 files (898 before — the deleted code's tests left with it) |
| `bun run check-types` | clean (root project + ui) |
| `bun run build:sidecar` | builds the stub |
| `bun run build` | `✓ built in 148ms` |
| `cargo test` | **67 passed / 0 failed** — exactly the baseline |
| Proof-of-life | `bun run dev` + `visual.html?state=populated` renders the full canvas — header, search, three regions (PR Babysitters / PR Reviewers / Workers), session cards with open/message/rename/archive — **0 console errors** |

### Size delta

- This slice (`20e4fac9..HEAD`): **407 files changed, 374 insertions(+), 64,450 deletions(-)**
- Whole demolition (`da96f33b..HEAD`): **457 files changed, 1,373 insertions(+), 72,683 deletions(-)**
