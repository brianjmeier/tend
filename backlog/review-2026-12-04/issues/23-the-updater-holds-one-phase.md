ID: REV-23
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# The shell's updater holds one phase, not three flags

**Why**: `State` in `native/shell/src/update_state.rs:54-60` keeps `closed: bool`, `install_entered: bool` and `installed_permit: Option<…>` side by side with `generation`, so combinations the updater must never reach (an install entered after close, a permit with no staged candidate) can be written, and only the code around them keeps them out.

**What**: one enum for the phase, whose variants carry what each phase holds, so those combinations cannot be written. `closed` stays absorbing and `generation` only grows.

**How it is proved**: a hand-written Rust `#[test]` random walk over `State<FakeBackend>` (no new crate; `Cargo.toml` has no proptest) asserting no install starts without a staged candidate, `generation` never shrinks, and nothing leaves closed; `bun run test:shell` green.

**Ref**: [Verification, item 14](../evidence/verification-opportunities.md).

## Comments
