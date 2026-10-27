# Rust rewrite

Tend and its stations move to Rust, toward Tendy, board artifacts and the
backlog. Views become agent-driven: stations and agents emit catalog data; the
UI renders it from one fixed component catalog. Nothing here touches ai-sharing,
`~/.config/tend` or the installed app.

## How it is built

- **A parallel app on `main`, not a feature branch**, in [`dioxus/`](../../dioxus/README.md).
  Small reviewed slices land on `main` (rebase, no PR).
- **The TypeScript/Tauri app stays the product** and fully working until the
  Dioxus app is stable enough for Brian's daily work. Both stay until then;
  "Tauri goes" below describes the end state, not a deletion during the build.
- The two share no code; the only seam is the wire contract. `dioxus/` has its
  own gates, is outside the `bun test` shards and never in a release, and runs
  isolated (own data folder, its own daemon instance).

## Decided (2026-10-27)

- **UI: Dioxus 0.7 is the app runtime on desktop and mobile; Tauri goes** (once
  the Dioxus app is stable).
  Components from `dioxus-primitives` (DioxusLabs/dioxus-components): Leptos has no
  maintained Radix/Base port. The debate leaned towards keeping the Tauri shell
  with a Dioxus web build; Brian ruled it out (2026-10-27): the rewrite is already
  whole, so avoiding a shell rewrite is no reason. UI code runs native, no wasm in
  the app. The Tauri-free half of `native/tend-shell` (daemon supervision, uds
  bridge, PTY attach, seal, connection, updater core) becomes plain crates; the
  Tauri glue (updater signing/swap, barcode scanner, deep links, pairing,
  notifications, window-state, single-instance) is rewritten on Dioxus/wry/tao.
  The same UI crate also builds for web, only to drive component tests in
  Playwright WebKit. Pin 0.7.x: `dx components` is broken in 0.8.0-alpha.3.
- **Dioxus over GPUI** (debate 2026-10-27): GPUI has no iOS/Android and no web
  engine for agent `html` pages; the phone carries Tendy, boards and backlog, so
  one renderer for both wins. Taken from GPUI's side: a shared accessibility test
  suite for our components, and `alacritty_terminal` as dxterm's fallback.
- **Toolchain from Nix only**: `nix develop` (root `flake.nix`) gives Rust with
  `wasm32-unknown-unknown`, `dx` 0.7.10 and `wasm-bindgen`. Nothing global.
- **Stations**: port Workers, PRs and Pantry first, as they are; then turn those
  into scarfs; then add the rest straight in scarf shape. Not both at once.
- **Station loading**: ported stations are Rust compiled into the daemon. `dx serve
  --hotpatch` is a dev loop only (Subsecond is debug-only and needs `dx`); runtime
  loading of agent-written stations (WASM) is decided when scarfs need it.
- **No Tend-authored JS**: replace JS islands with Rust where a fit exists. JS
  stays only at the agent-program boundary (Pi, Claude Code, Codex, OpenCode),
  inside Dioxus's own glue, and in sandboxed agent-authored board pages.

## JS islands survey (2026-10-27)

| Today | Choice | Why |
|---|---|---|
| Mermaid 12 | **merman** 0.9.2, port now | Targets Mermaid 12 parity on upstream fixtures, Zed uses it. Without its EPL-2.0 ELK feature (spike 5). |
| Markdown preview | **comrak** or pulldown-cmark, port now | Pure render to HTML. |
| xterm.js | **dxterm** spike, port later | Dioxus 0.7 `TerminalView` (rio-vt parser) is the right shape but one day old; vt100 + own renderer is the fallback. |
| CodeMirror 6 | keep for now | dioxus-code-editor is a thin textarea (no virtualisation, undo, search). Revisit with ropey + arborium. |

## Phases

0. **Spikes** — `issues/00-spikes.md`.
1. **Proof of concept** — wire types generated from `packages/tend/src/catalogue.ts`;
   the shell's Tauri-free code split into crates; a Dioxus desktop app that shows a
   real session's board and chat from a Rust client of the current daemon's wire,
   against its own isolated daemon instance. **Done when that works end to end.**
2. **Simplify pass** — before building the Tendy-shaped core. Over logic, rules and
   UI, produce:
   - **Core charter**: the small core (sessions, boards, component catalog, wire,
     scarf runtime) and its interface. Everything else is a scarf. The interface
     changes only by Brian's ruling, so the core stops moving.
   - **Base scarfs for launch**: Workers, PRs, Pantry, plus the ones Brian picks.
     Launch = that list working on desktop and phone.
   - **Simplification ledger**: per module, what is merged or dropped and why.
     Removing a feature is a proposal to Brian, never silent. Line counts are
     information, never targets.
3. **Core and app** — the catalog as one Rust enum rendered by one `match`; board,
   chat, desk, Tendy companion; then Dioxus mobile with pairing and the scanner.
4. **Daemon in Rust** — same wire, feature by feature, gated by `tests/acceptance`.
5. **Scarfs** — port Workers, PRs, Pantry; make them scarfs; then the rest of the
   base set.
6. **Switch over** — the Dioxus app becomes the product; only then is the
   TypeScript/Tauri app retired.

Every step: failing test first, `/simplify` pass, deep modules behind small interfaces.
