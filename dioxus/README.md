# Tend in Rust (Dioxus)

A parallel Rust version of Tend: a Dioxus app for desktop and phone first, then a
Rust daemon and Rust stations. It lives on `main` next to the TypeScript/Tauri
app and is **not the product yet**.

## Rules while both apps exist

1. **The TypeScript/Tauri app stays the product.** It keeps shipping and stays
   fully working until the Dioxus app is stable enough for daily work. Nothing in
   it is deleted or degraded for this rewrite before then.
2. **No shared code.** Nothing outside `dioxus/` imports from it, and nothing in
   it imports TypeScript. The one seam is the wire contract: Rust types generated
   from `packages/tend/src/catalogue.ts`, with a test that fails when they drift.
3. **Own gates.** `cargo test` and the WebKit component tests (`*.e2e.ts`, run by
   path). Not in the `bun test` shards; never in a release build.
4. **Isolated at runtime.** Its own data folder; never `~/.config/tend`, the
   installed app or its daemon.

## Layout

- `Cargo.toml` — the workspace over `crates/`; spikes stay their own workspaces.
- `crates/tend-wire` — serde types for the board stream and the transcript RPC.
  Its fixtures are written by the TS protocol code
  (`bun crates/tend-wire/fixtures/write-fixtures.ts crates/tend-wire/fixtures`).
- `crates/tend-client` — the daemon client over a Unix socket the caller names.
  `cargo test -- --ignored` also runs it against an isolated daemon under
  `.cache/dioxus-poc/`.
- `crates/tend-app` — the Dioxus desktop app: sessions, the picked session's
  board and chat. Run commands are in [its README](crates/tend-app/README.md).
- `spikes/` — throwaway proofs from Phase 0 (components, board-decode, mermaid,
  terminal). Results in `backlog/rust-rewrite/issues/00-spikes.md`.

## Toolchain

Everything comes from the root `mise.toml` (`mise install` once); only mise itself is installed globally.

```sh
mise exec -- cargo test --manifest-path dioxus/spikes/mermaid/Cargo.toml
cd dioxus/spikes/components && mise exec -- dx serve --features web
```

`dx` outside the dev shell is Deno's, not the Dioxus CLI.

## Plan

[`backlog/rust-rewrite/README.md`](../backlog/rust-rewrite/README.md): the
decisions, the phases, the core charter and the simplification ledger.
