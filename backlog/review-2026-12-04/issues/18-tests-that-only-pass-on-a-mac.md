ID: REV-18
Status: needs-triage
Type: task
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Tests that need a Mac say so instead of failing elsewhere

**Why**: On Linux as root, 10 tests fail on main for the platform alone: `/usr/bin/xattr` and `ditto` (channel, install), GNU tar's lack of `--options` (pack, machines/own, placer-real), launchctl (install), a socket that answers `broken` not `unreachable` (compose, world real sockets), a daemon folder rule (compose), the hook job (helper), and a file or folder root can read and write whatever its mode says (saving.where, loader/real's read-only folder). The owner runs on macOS, so they do not fail for him; a Linux helper machine or a cloud agent sees them red.

**What**: Each either passes on Linux or is skipped there by one shared platform check naming why.

**How it is proved**: `bun run test` green on a Linux container.

**Ref**: This review's runs.

## Comments
