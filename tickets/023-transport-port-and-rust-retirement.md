# TICKET-023: Port the transport stack to @tend/core and retire the Rust domain modules

**Status:** backlog
**Label:** P1
**Area:** core
**Depends on:** core-package-plan M0–M5 + M4a–f (landed 2026-07-03); needs a live remote devbox for verification (`TEND_SMOKE_TARGET`)
**Relates to:** docs/core-package-plan.md, packages/core/boundary-allowlist.json
**Created:** 2026-07-03

## Summary

The decoupling plan's last mile. 24 commands are implemented in @tend/core
and routed through the generic pass-through for LOCAL requests; every remote
(SSH) leg still falls through to the Rust natives because the transport
stack — `tend_transport.rs`'s profile resolution, SSH master management,
option allowlist, and the hardened one-shot auto-recovery — has no core
port yet. That keeps all 24 `rust-no-domain` allowlist entries alive: the
modules can't be deleted while their remote legs are live.

Deliberately NOT attempted in the initial execution because remote-leg
correctness cannot be verified without a live devbox, and the recovery
semantics are reliability-critical daily-driver code.

## Work items

1. Port `tend_transport.rs` to `packages/core/src/tend-transport.mjs`:
   profile resolution, ExecSpec planning (local + ssh master argv, env
   inlining, option allowlist), `run_recovered` retry/reprobe semantics.
   Port the Rust transport tests; add golden argv fixtures.
2. Flip the remote guards command-by-command: remove the
   `*_NATIVE_ONLY` remote re-throws in `tend-command-contract.mjs`, route
   remote requests through core, delete the native Rust arm + module as
   each empties. Delete each module's `rust-no-domain` allowlist entry in
   the same PR (the ratchet enforces monotonic progress).
3. Remaining native-only commands: `tend_ssh_hosts`, `tend_ssh_connect`
   (probe mechanics — decide port vs. earned exemption), `tend_provision_remote`
   (asset push; the embedded-bundle reads must stay in Rust — split decision
   from push), `tend_journal_subscribe` (event pump: consider a long-lived
   `node` tail process piping lines to the Rust emitter so journal parsing
   has one home in journal-core).
4. Terminal close: move the `mux_kill_plan` decision into the core terminal
   plan (attach already follows the core-decides rule); write/resize stay
   native (pure PTY mechanics).
5. Earn exemptions: when a Rust file contains no state reads and no
   authorization/routing decisions, add it to `RUST_EXEMPT_FILES` in
   `scripts/boundary-scan.mjs` with a justification comment. Expected
   survivors: `main.rs` (pass-through router), `tend_terminal.rs` /
   `tend_mux.rs` (PTY/mux mechanics), `tend_serve.rs` (HTTP/SSE carrier),
   `tend_core_dispatch.rs`, `tend_extension.rs` / `tend_provision.rs`
   (embedded-asset push), transport carriers.
6. Verify EVERY step against a live devbox: `TEND_SMOKE_TARGET=<host>
   node scripts/smoke-remote-devbox.mjs` plus the manual smoke checklist
   (docs/smoke-checklists.md). No remote-leg flip merges on unit tests alone.

## Acceptance

- `packages/core/boundary-allowlist.json` entries reach zero; every
  surviving Rust file is on `RUST_EXEMPT_FILES` with a justification.
- `src/parity.test.mjs` deleted (nothing left to keep in parity).
- Remote smoke checklist green against a real devbox.
