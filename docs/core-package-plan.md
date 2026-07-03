# Plan: @tend/core — one logic package, many frontends

**Status:** EXECUTED 2026-07-03 through B0, M0, M1, M2, M3, M4a–f, M5 on
branch `claude/quirky-feynman-ea3c83`. Remaining last mile: transport port +
Rust module retirement (ticket 023), enforced by the 24 `rust-no-domain`
entries left in `packages/core/boundary-allowlist.json`.
**Decisions locked:** TypeScript core is canonical · `@tend/core` lives in this
repo as a workspace package · repo directory renamed `islands/` → `tend/` ·
shell target is **Tier B** (Tauri kept, Rust demoted to appliance)

## Execution results (2026-07-03)

- **B0**: `scripts/boundary-scan.mjs` + 59-entry baseline; found remote
  provisioning live-broken on main (the runtime imported files provisioning
  never pushed) — M2 became the structural fix.
- **M0**: `islands/` → `tend/` (492 files); root scripts, CI, launch
  configs, docs repointed.
- **M1**: `packages/core` created — 13 pure modules + tests + golden
  vectors; the 8 extension satellites joined; ONE FNV (`fnv-core.mjs`);
  the boundary ratchet runs inside `npm test`.
- **M2**: the provisioned CLI is now a bun bundle of core (`build.rs` →
  `include_str!` unchanged); a bare-dir smoke test locks self-containment.
- **M3**: `tend.ts` 4,350 → 3,778 lines; working-hours, params, proc,
  github-poll, and journal-glue logic moved to core (verbatim ports).
- **M4a–f**: generic pass-through (`tend_core_dispatch.rs`, bun-bundled
  core dispatcher spawned via node): **24 commands implemented in core and
  routed for local requests**, with byte-for-byte equivalence cargo tests
  (board_get, terminal attach plan) and every Rust security-defense test
  ported alongside the file/upload/feedback/review legs. Terminal rule is
  live: core computes the authorized attach request; Rust only spawns the
  PTY. NATIVE_ONLY is down to 4 (ssh_hosts, ssh_connect, provision_remote,
  journal_subscribe).
- **M5**: 22 modules evacuated from `app/` — canonical in core, byte-locked
  mirrors under `app/vendor/core/` (vendor-sync ratchet) for the no-build
  webview; `tend-client` became `@tend/core/client`. `app/` keeps 5 DOM
  files. Allowlist 59 → **24**, all `rust-no-domain`.
- **Verification boundary (deliberate)**: remote (SSH) legs stay native.
  Porting the hardened transport/recovery stack without a live devbox to
  smoke against would risk the daily driver; ticket 023 owns that last
  mile with an explicit live-remote gate.
- **tend-solid.tsx**: consumes core through the bundled CLI runtime — a
  legitimate second-frontend pattern; left as-is.

## Objective

Everything Tend *can do* (contexts/islands management, sessions, board state,
review, monitor/scheduler, provisioning plans) lives in one TypeScript package
with no knowledge of *how* it is presented. Every frontend — the Tauri app
today; TUI, web, or the successor app later — consumes the same package through
the same command contract. Adding a frontend becomes a consumer project, not a
reimplementation.

## Current state (assessed 2026-07-02)

The UI is already decoupled: `app/main.js` speaks only named commands + JSON
via `tend-client` → `transport-invoke` → Tauri IPC. The logic is not — it
exists in **four parallel implementations**, coordinated by contract and
parity tests instead of shared code:

| # | Implementation | Where | Role |
|---|---|---|---|
| 1 | Rust natives | `src-tauri/src/tend_*.rs` (~20 modules) | Most IPC commands implemented natively; a few already delegate to the CLI |
| 2 | CLI runtime | `tools/tend` + `tools/tend-runtime.mjs` | Dependency-free two-file design; embedded via `include_str!` and base64-pushed over SSH for remote provisioning |
| 3 | Pi extension | `agent/extensions/tend.ts` (4,018 lines) + satellites | esbuild-bundled at Tauri build time, streamed into Pi sessions over stdin |
| 4 | Node command layer | `src/tend-app-api.mjs`, `tend-command-contract.mjs`, `tend-command-cli.mjs` | Parity/spec mirror of the Rust dispatcher; **no production consumer** |

Glue that exists only because a package doesn't: `src/parity.test.mjs`
(Node registry must cover Rust `tend_command_names`), and
`src/fnv-golden-vectors.json` keeping **four separate FNV implementations**
aligned (`tend-runtime.mjs`, `tend-store.ts`, `workspace-resolver.mjs`,
`mcp-code-mode.ts`).

**Frontends/transports that already exist** (the "many frontends" claim is
not hypothetical — three transports and a TUI seed are in-tree today):

- Tauri desktop: webview → `invoke` → `dispatch_tend`
- Browser serve mode: `tend-tauri serve` (`tend_serve.rs`) — localhost
  HTTP/SSE, `POST /invoke` + `GET /events`, funneling through the same
  `dispatch_tend`
- Dev/QC mock: `scripts/qc-server.mjs` injects a fake `window.__TAURI__`
  bridge for browser QC without a backend
- TUI experiment: `tools/tend-solid.tsx` (OpenTUI/Solid) — currently
  hand-rolls its own access instead of a shared client

## Why TypeScript is canonical (and not Rust)

- The pi extension **must** be JS/TS: it runs inside pi's Node process and is
  injected as a single text `.mjs` bundle — including to remotes.
- Remote provisioning depends on **text-only artifacts** (base64 over SSH, no
  arch detection). Rust-as-core would force per-arch binary distribution
  (napi/stdio-binary) or WASM (no `spawn()`, and this domain is 90% spawning
  git/ssh and reading files).
- The domain is process choreography, not compute; the perf ceiling is the
  child processes, not the language. The best-tested logic is already Node.
- Direction asymmetry: Rust calling Node is cheap and already shipped
  (`Command::new("tend")`); Node calling Rust is where all the pain lives.

## Target architecture (Tier B)

```
tend/                         (repo dir, renamed from tend/)
  packages/core/              @tend/core — ALL domain logic, TypeScript
    src/ ...                  contexts, sessions, board state, review,
                              monitor, scheduler, workspace, provisioning
    contract.ts               command registry: the ONLY list of commands
  tools/                      BUILD ARTIFACTS (esbuild output, committed or
    tend, tend-runtime.mjs    generated at build): dependency-free two-file
                              CLI, byte-compatible with today's provisioning
  agent/extensions/tend.ts    pi wiring only (tool registration, session
                              hooks); domain logic imported from core
  src-tauri/                  Rust appliance (~300–500 lines custom):
                              window/menu scaffold, PTY + mux
                              (portable-pty), one generic `dispatch` command
                              that pipes JSON to the Node core
  app/                        webview frontend, unchanged contract
```

Tier B end state: Rust is a dependency you ship, not a language you work in.
Tier C (zero custom Rust: sidecar owns PTY via node-pty, plugins only) is
documented as an **optional exit ramp**, not a goal — it rewrites working
terminal code for no user-visible gain, and the pane-multiplexer direction
makes terminal fidelity more central, not less.

## Constraints that must survive every milestone

1. **Text-only provisioning**: `tend_provision.rs` keeps embedding two plain
   Node files via `include_str!`; only their provenance changes (bundled from
   core instead of hand-maintained).
2. **Extension stdin injection**: the extension bundle stays a single `.mjs`
   text stream (no native modules in the bundle graph).
3. **Remote floor stays Node ≥ 22** (CJS entry `require()`ing sync ESM).
4. **No behavior change** through milestones 1–3; golden vectors and existing
   suites are the lock.

## Milestones

### B0 — Baseline boundary audit (first action once this worktree rebases onto stable main)

Machine-enumerate every boundary violation *before* moving anything, so the
ratchet starts from measured truth rather than the samples in this doc:

- Import-scan the whole tree: DOM/Tauri/pi imports reachable from would-be
  core modules; `node:fs`/`child_process`/state-dir access from `app/`;
  `src/` tests importing `app/`; Rust files reading Tend state or making
  authorization/routing decisions.
- Sweep the known stragglers not yet assigned a home: `tools/tend-solid.tsx`
  (should become the first `@tend/core/client` consumer), `tools/ff`,
  `scripts/qc-server.mjs` + `smoke-remote-devbox.mjs` (should consume the
  client/mock adapter instead of a hand-rolled `__TAURI__` fake),
  `agent/contexts/*.mjs` (decision below), `tend_serve.rs` route handlers.
- Deliverable: `packages/core/boundary-allowlist.json` — the initial
  violation inventory that becomes the ratchet baseline in M1, plus any plan
  amendments for logic this doc hasn't found.

**B0 RESULT (run 2026-07-03 after the reimagine + fractal merges):**
`scripts/boundary-scan.mjs` measures **59 violations**: 29 src-tests-no-app
(the fractal work roughly doubled the `app/` squatters: board-reduce,
screen-model, feed-channel/source, morph-rects, pane-layout, rail-groups,
attention-route, diff-doc, ask-form, …), 23 rust-no-domain (file-enumerated
M4 targets, incl. new `tend_journal.rs`/`tend_feedback.rs`), 3
app-render-only, 2 fnv-single (`workspace-resolver.mjs`,
`mcp-code-mode.ts` — `fnv-core.mjs` landed and most callers already
migrated), 2 runtime-self-contained. Zero extension-wiring-only violations —
the tend satellites are already pi-clean, so M3 is mostly moving files.

**Live P0 found by B0:** the reimagine merge gave `tools/tend-runtime.mjs`
imports of `../agent/extensions/{fnv-core,journal-core}.mjs`, but
`tend_provision.rs` still pushes exactly two files — a freshly provisioned
remote fails with `ERR_MODULE_NOT_FOUND` (reproduced by copying the two
files to a bare dir). M2 (CLI as bundled artifact) is the structural fix and
is therefore promoted to the highest-value milestone.

### M0 — Rename `tend/` → `tend/`

Mechanical but wide blast radius; do it as its own PR immediately after the
reimagine branch merges, before any extraction.

- `git mv islands tend`; fix relative paths: `include_str!` in
  `tend_provision.rs`/`tend_extension.rs`, Tauri build script (extension
  bundling), root `package.json` workspaces, `scripts/`, CI, docs.
- Verify: full build + test run, provisioning smoke
  (`smoke-remote-devbox.mjs`), packaged-app launch.

### M1 — Create `packages/core` (`@tend/core`)

Promote the existing pure logic; no rewrites, ports only.

- Move in: `tools/tend-runtime.mjs` (split into modules), pure `src/*.mjs`
  (session-lifecycle, workspace-resolver, clone-pool, context-state-reader,
  review-diff-preview, workspace-upload, tend-app-api, tend-command-contract),
  extension satellites that are pure domain (`tend-store.ts`, `tend-types.ts`,
  `tend-record-utils.ts`, `tend-monitor-poll.ts`, `tend-inbox-events.ts`,
  `tend-board-format.ts`, `tend-scheduler.ts`).
- Convert `.mjs` → `.ts` opportunistically (types are the contract language);
  a thin d.ts + allowJs interim is acceptable to keep the diff reviewable.
- **One FNV implementation**, exported; delete the other three; golden-vector
  test moves into the package and stays.
- `contract.ts` exports the command registry consumed by both the dispatcher
  and (until M4 finishes) the Rust parity check.
- Tests move with their modules (bun/node test both fine; respect the
  bun-test file-poisoning gotcha — no real workspace clones in extension
  tests, use failure injection).
- **The boundary ratchet ships here**, not at the end: a test that scans
  imports against `boundary-allowlist.json` (from B0) and fails on any *new*
  violation or any stale allowlist entry. The allowlist only shrinks; each
  later milestone deletes its entries. Same spirit as the existing ratchet
  tests — progress is enforced, not tracked.
- **Context assets**: DEVIATION (M1, 2026-07-03) — `agent/contexts/*.mjs`
  stay where they are. They are pi-workspace install sources (data, not
  logic); no boundary rule touches them, and moving them buys no decoupling.
  Embedding via `include_str!` unchanged.
- Workspace-internal package only: consumed via workspace protocol, never
  published to npm; versioning rides the repo.

### M2 — CLI becomes a build artifact

- esbuild bundles core → the two-file dependency-free CLI (`tools/tend`,
  `tools/tend-runtime.mjs`), same shape `include_str!` already embeds — the
  same pattern the extension bundle uses today.
- Byte-level concerns don't matter; behavior does: CLI test suite + remote
  provisioning smoke are the gate.
- Hand-maintained runtime code in `tools/` is deleted; `tools/` is output.

### M3 — Extension slims to pi wiring

- `agent/extensions/tend.ts` keeps only `ExtensionAPI` surface: tool
  registration, command handlers' argument shapes, session/event hooks.
- All domain calls import `@tend/core`; esbuild already bundles workspace
  imports into the single injected `.mjs` — injection mechanics unchanged.
- Target: `tend.ts` shrinks from ~4,000 lines to pi-glue only.

### M4 — Rust demotion (incremental, the long tail)

- Add one generic `dispatch` Tauri command: JSON in → spawn/pipe to the
  packaged Node core (same one-shot pattern as today's CLI delegation) →
  JSON out. PTY/terminal commands stay native.
- Migrate commands from `tend_*.rs` natives to pass-through **one at a
  time**, deleting each Rust module as it empties. Natural order: the ones
  that already shell out (scaffold/close/move/monitor) first, then state
  reads, then review/upload/file.
- **Terminal rule — core decides, Rust executes.** The native PTY path today
  runs authorization through `tend_authz.rs` (session resolution, transport
  checks). That is domain logic. Terminal attach becomes two steps: a core
  dispatch computes the attach *plan* (authorized? which transport? argv/env),
  Rust only spawns the PTY it is handed. `tend_authz.rs` is deleted like any
  other domain module; only spawn/stream mechanics stay native.
- `parity.test.mjs` shrinks with each migration and is **deleted** when the
  registry lives only in `contract.ts` — the pass-through makes cross-language
  parity structurally impossible to break.
- Each step independently shippable; no flag-day.

### M5 — Evacuate `app/`: frontends render, core decides

The webview folder currently hosts pure logic — the giveaway is that `src/`
tests import it (`view-schema.js`, `view-html.js`, `transport-profile.js`,
`transport-state.js`, `transport-invoke.js`, `provision-remote.js`,
`session-names.js`, `terminal-bridge.js`, `tend-client.js`). None of it
touches the DOM to *decide* anything; a TUI or web frontend would otherwise
reimplement the DSL validator and transport policy.

- Move into core: surface-DSL validation/build (`view-schema`), transport
  profile/state policy, provisioning planner, session naming, the
  terminal-bridge protocol logic.
- `tend-client.js` becomes `@tend/core/client` (or a sibling `@tend/client`
  export): the frontend-agnostic contract client every frontend uses; only
  the transport adapter is injected per frontend. The contract is
  **request/response plus an event subscription channel** — both directions
  exist in production today (Tauri `emit` / SSE `GET /events`).
- Three adapters fall out of what already ships: Tauri `invoke`+events,
  HTTP+SSE (serve mode), and a mock adapter that replaces qc-server's
  hand-rolled `window.__TAURI__` fake. `tools/tend-solid.tsx` becomes the
  first non-webview consumer, proving the client against a real second
  frontend.
- What legitimately stays in `app/`: DOM mounting/rendering (`view-markup`,
  `view-html`'s render half if not already split), xterm wiring, dropdowns,
  focus traps, styles, `main.js` orchestration of DOM events → client calls.
- Can start any time after M1; independent of M2–M4.

## Definition of 100% (enforced, not vibes)

Decoupling is done when these hold, and a **boundary ratchet test** in CI
greps/import-scans them so regressions fail the build:

1. `packages/core` imports **no** DOM globals, no `@tauri-apps/*`, no
   `@mariozechner/pi-coding-agent` — only `node:*` and its own modules.
2. `app/` imports **no** `node:fs` / `node:child_process` / state-dir paths —
   only `@tend/core/client`, its own DOM modules, and vendored UI libs.
3. `agent/extensions/` contains no module that both registers pi tools **and**
   implements domain behavior (wiring imports core, nothing else).
4. No `src/` test imports from `app/` (the current smell, inverted into the
   guard).
5. `src-tauri/` contains no file that reads Tend state or makes an
   authorization/routing decision (post-M4/terminal rule).

Same spirit as the existing ratchet tests: the boundary is a failing test,
not a convention.

## What dies by the end

- `src/parity.test.mjs` and the `NATIVE_ONLY_COMMANDS` ledger
- Three of four FNV implementations
- ~20 `tend_*.rs` domain modules including `tend_authz.rs` (PTY spawn/stream,
  mux mechanics, window remain)
- Pure-logic modules squatting in `app/` (moved to core in M5)
- The unconsumed Node command layer's ambiguity — it becomes *the* dispatcher
- Hand-maintained `tools/` runtime source

## Sequencing & risks

- **Immediate next action**: once `claude/hopeful-franklin-8cb4c7` merges and
  main is stable, rebase this worktree onto main and run **B0** — the full
  boundary audit. B0's inventory may amend this plan before M0 starts.
- **Blocked on**: reimagine branch `claude/hopeful-franklin-8cb4c7` merging;
  fractal-redesign work shares files with M3 (extension) — coordinate order.
  The fractal pane-multiplexer also touches the terminal path — M4's
  "core decides, Rust executes" terminal rule should be agreed before that
  work hardens the current authz-in-Rust shape further.
- **M0 rename** is the riskiest-per-line step (paths in build scripts,
  `include_str!`, CI); it must be alone in its PR.
- **M1 module split** of `tend-runtime.mjs` risks subtle behavior drift —
  the four `tend-runtime-*.test.mjs` suites plus golden vectors are the net;
  add characterization tests before splitting anything under-covered.
- **M4 latency**: one-shot spawn per dispatch is what CLI delegation already
  costs; if it ever matters, a long-lived core sidecar process is a drop-in
  upgrade behind the same generic `dispatch`.

## Suggested ticket cut (when execution starts)

One ticket per independently shippable unit, following the existing numbering:

1. B0 baseline boundary audit + allowlist
2. M0 repo rename `tend/` → `tend/`
3. M1a `packages/core` scaffold + boundary ratchet + FNV unification
4. M1b runtime + `src/*.mjs` ports (may split further by module cluster)
5. M1c extension satellite ports + context assets move
6. M2 CLI as build artifact + provisioning smoke
7. M3 extension slim-down to pi wiring
8. M4a generic `dispatch` + first delegated command batch (already-shelling
   commands)
9. M4b…n remaining command migrations incl. terminal attach-plan rule
   (`tend_authz.rs` deletion)
10. M5a client extraction (`@tend/core/client` + three adapters)
11. M5b `app/` pure-module evacuation; `tend-solid.tsx` onto the client
12. Final: allowlist reaches empty → ratchet becomes the permanent guard

## Non-goals

- Tier C (zero custom Rust) — documented exit ramp only.
- Replacing Tauri, or building the TUI/web frontends now (they become cheap
  after M1–M3; that's the point).
- Rewriting logic while moving it — ports only until the package boundary is
  stable.
