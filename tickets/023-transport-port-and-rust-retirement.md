# TICKET-023: Port the transport stack to @tend/core and retire the Rust domain modules

**Status:** backlog
**Label:** P1
**Area:** core
**Depends on:** core-package-plan M0–M5 + M4a–f (merged to main 2026-07-03); needs a live remote devbox for verification (`TEND_SMOKE_TARGET`)
**Relates to:** docs/core-package-plan.md, packages/core/boundary-allowlist.json
**Created:** 2026-07-03

## Summary

The decoupling plan's last mile. 24 commands are implemented in @tend/core
and routed through the generic pass-through for LOCAL requests; every remote
(SSH) leg still falls through to the Rust natives because the transport
stack — `tend_transport.rs`'s profile resolution, SSH master management,
option allowlist, and the hardened one-shot auto-recovery — has no core
port yet. That keeps the 24 `rust-no-domain` allowlist entries alive: the
modules can't be deleted while their remote legs are live.

Deliberately deferred from the initial execution because remote-leg
correctness cannot be verified without a live devbox, and the recovery
semantics are reliability-critical daily-driver code.

## Context for a cold start (read this before any code)

**Architecture as of main @ 2026-07-03.** All domain logic lives in
`packages/core` (@tend/core, plain ESM, no build step for tests). The Tauri
shell routes commands in `src-tauri/src/main.rs::dispatch_tend`: names in
`CORE_ROUTED_COMMANDS` (`main.rs:148`, currently 23 + the terminal plan)
whose request is LOCAL (`tend_core_dispatch::request_is_remote` false) are
piped as JSON over stdin to a bun-bundled core dispatcher
(`tend_core_dispatch.rs` spawns `node ~/.pi/tend/bin/tend-command-cli.mjs
<command>`; bundle built by `src-tauri/build.rs`, embedded via
`include_str!` from OUT_DIR). Remote requests fall through to the native
per-command `if` arms below the routing block. The IPC envelope is
identical on both paths: `{ok:true,data}` / `{ok:false,code,message}`.
The browser serve mode (`tend_serve.rs`) funnels through the same
`dispatch_tend`, so every flip affects it too — no extra work, but test it.

**The remote-guard pattern this ticket removes.** Every core handler in
`packages/core/src/tend-command-contract.mjs` guards with
`requestIsRemote(request)` (line ~288: non-empty `sshTarget` or
`transport.target`) and throws its old `*_NATIVE_ONLY` code. Flipping a
command's remote leg = implement the remote branch in its core module,
delete that guard, and delete the Rust arm — and eventually the module.

**What `tend_transport.rs` (1,476 lines, 21 tests) actually does — the port
target.** `resolve_profile(request)` (line 391) → local or ssh profile;
`transport_for(profile)` (line 407) → a `Transport` whose `plan()` turns an
`ExecSpec` into final argv (local: passthrough with env; ssh: the shared
master invocation — control path, keepalives, an OPTION ALLOWLIST that is
injection-defense, env inlined into the remote command line,
`REMOTE_USER_BIN_PATH = "$HOME/.local/bin:$PATH"` put on PATH);
`run_recovered(plan, transport, runner)` (line 556) is the hardened
one-shot: on failure it classifies stderr into `SSH_HOST_KEY`, `SSH_AUTH`,
`SSH_UNKNOWN_HOST`, `SSH_UNREACHABLE`, `SSH_DISCONNECTED`,
`SSH_PROBE_FAILED`, tears down + re-probes the master, retries ONCE, and
surfaces the classified code to the renderer. The Rust `#[cfg(test)]`
tests pin argv shapes and classification — they are the spec; port them.
Remote-leg reference implementations to mirror when flipping commands:
`tend_state.rs::load_remote_context_board_state` (board over `tend board
--json`), `tend_workspace.rs::run_tend_json_command` +
`context_command_spec` (delegators), and each module's `ssh_target` /
remote branches.

**Established patterns to copy (do not invent new ones):**
- *Equivalence lock*: `tend_core_dispatch.rs` tests
  `board_get_matches_the_native_implementation_byte_for_byte` and
  `terminal_plan_matches_the_native_authz_byte_for_byte` build a temp state
  dir, run the native fn and `dispatch_via_core_at`, and assert identical
  JSON. Write one per flipped remote leg while the native fn still exists,
  driving both through injectable fake runners.
- *Fake-executable tests*: `packages/core/test/tend-cli-delegate.test.mjs`
  points env overrides at a tiny node script in a temp dir — never spawns
  real ssh/tend/pi, never touches `~/.pi`. The transport port must take an
  injectable runner exactly like Rust's `RecoveryRunner` trait so tests can
  fake ssh failures and assert the retry/classification behavior.
- *Ratchet discipline*: `scripts/boundary-scan.mjs` runs inside `npm test`.
  NEVER add allowlist entries; DELETE each module's `rust-no-domain` entry
  in the same PR that deletes the module (the ratchet fails on stale
  entries, so a fixed violation MUST be delisted). Exemptions are earned
  via `RUST_EXEMPT_FILES` (boundary-scan.mjs:92, currently empty) with a
  justification comment, only for files with zero state reads and zero
  authorization/routing decisions.
- *Command surface bookkeeping*: command names stay in sync across three
  places — the `main.rs` `tend_command_names` literal, the contract
  registry, and `src/parity.test.mjs` (`NATIVE_ONLY_COMMANDS` +
  `COMMAND_SURFACE` caller-or-tombstone map). The parity file is deleted at
  the end of this ticket, not before.

**Gates.** `npm run check` = `node --check app/main.js` + `npm test`
(node; includes boundary ratchet, parity, vendor-sync) + `bun test
agent/extensions/ packages/core/test-bun/` + `cargo test` + `cargo check`
(both with `--manifest-path src-tauri/Cargo.toml`). Live remote gate:
`TEND_SMOKE_TARGET=<user@host> node scripts/smoke-remote-devbox.mjs` plus
the manual checklist in docs/smoke-checklists.md. Gotcha: one hung bun
test poisons all later test files — keep every child process bounded and
awaited; never clone real workspaces in tests.

**Background reading:** docs/core-package-plan.md ("Execution results" +
M4 sections) for how the 24 local legs were ported; docs/
ssh-runtime-architecture.md for the SSH design; git log `0f53e09..91732be`
for the B0→Final commit trail (each commit message documents its
milestone's invariants).

**Sequencing that de-risks the port:**
1. Port the transport's pure parts first (profile resolution, ExecSpec
   planning, option allowlist, error classification) with golden argv
   fixtures ported from the Rust tests. No behavior flips yet — unit-test
   gate only.
2. Flip ONE cheap read command's remote leg end-to-end (`tend_board_get`)
   and verify against the live devbox. This proves master reuse, recovery,
   and envelope fidelity in one shot.
3. Flip remaining remote legs in small batches (delegators → state reads →
   review/files/upload/feedback), live-smoking each batch; delete each
   emptied Rust arm/module + its allowlist entry as you go.
4. Then the stragglers in Work items 3–5.

## Work items

1. Port `tend_transport.rs` to `packages/core/src/tend-transport.mjs`:
   profile resolution, ExecSpec planning (local + ssh master argv, env
   inlining, option allowlist), `run_recovered` retry/reprobe semantics
   with the exact `SSH_*` classification. Port the 21 Rust transport tests.
2. Flip the remote guards command-by-command per the sequencing above.
3. Remaining native-only commands: `tend_ssh_hosts`, `tend_ssh_connect`
   (probe mechanics — decide port vs. earned exemption),
   `tend_provision_remote` (asset push; the embedded-bundle reads must stay
   in Rust — split decision from push), `tend_journal_subscribe` (event
   pump: consider a long-lived `node` tail process piping lines to the Rust
   emitter so journal parsing has one home in journal-core).
4. Terminal close: move the `mux_kill_plan` decision into the core terminal
   plan (attach already follows the core-decides rule); write/resize stay
   native (pure PTY mechanics).
5. Earn exemptions in `RUST_EXEMPT_FILES` with justification comments.
   Expected survivors: `main.rs` (pass-through router), `tend_terminal.rs`
   / `tend_mux.rs` (PTY/mux mechanics), `tend_serve.rs` (HTTP/SSE carrier),
   `tend_core_dispatch.rs`, `tend_extension.rs` / `tend_provision.rs`
   (embedded-asset push), transport carriers if any Rust remains.
6. Verify EVERY remote flip against the live devbox. No remote-leg change
   merges on unit tests alone.

## Acceptance

- `packages/core/boundary-allowlist.json` entries reach zero; every
  surviving Rust file is on `RUST_EXEMPT_FILES` with a justification.
- `src/parity.test.mjs` deleted (nothing left to keep in parity).
- Remote smoke checklist green against a real devbox; `npm run check`
  green throughout — every intermediate PR independently shippable.
