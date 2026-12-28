ID: CONTRIB-5
Status: done
Landed: 0fbc872828
Type: bug
Created: 2026-12-24
Project: contributing

# The seal and kept tests are linted like the rest of the window

**Why**: `native/shell/tests/seal.rs` and `kept.rs` are `test = false` in
`native/shell/Cargo.toml`, so clippy's `--all-targets` passes over them.
Nothing lints them, and a break in the seal test shows only when the seal
itself runs.

**What**:

- Clippy names both targets in `tooling/lint-shell.ts`, with the same rules
  and `-D warnings`, once whatever their code includes has been built.
- `bun run check clippy` and `bun run test shell` both do so. The seal keeps
  running only where it runs today.

**How to verify**:

- A warning put into `seal.rs`, and one into `kept.rs`, each fails `bun run
check clippy`.
- The checks pass on GitHub's own macOS runner from a clean cache, not only
  on a developer's Mac.
