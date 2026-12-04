ID: REV-16
Status: ready-for-human
Type: task
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Run the window's checks on the Mac for this review's Rust lines

**Why**: This review touched two Rust lines it could not compile (the Linux container lacks GTK): `unavailable()` in `native/shell/src/update_hold.rs` and the version-cases test in `native/shell/src/updater.rs`, which reads `packages/protocol/src/version-order-cases.json` so TypeScript and Rust agree on which version is newer.

**What**: `bun run test:shell` and `bun run check:shell` on the Mac.

**How it is proved**: Both green.

**Ref**: This branch.

## Comments
