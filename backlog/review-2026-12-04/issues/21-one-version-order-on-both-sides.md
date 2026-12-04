ID: REV-21
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# TypeScript and Rust order versions the same way

**Why**: the shell's updater (`native/shell/src/updater.rs:88`, `is_newer_build`) and the protocol (`packages/protocol/src/health.ts:14-46`, `newerVersion`, `newerBuild`) each decide which build is newer, and they disagree where TypeScript's grammar is looser than `semver::Version::parse`:
- `newerVersion("1.0.0-01", "1.0.0-0")` is true in TypeScript; semver rejects the leading zero, so Rust says not newer.
- `"1.0.0-a..b"` and `"1.0.0-a."` are newer than `"1.0.0-a"` in TypeScript; semver rejects empty identifiers.
- Numbers past 2^53 collapse in TypeScript: `1.0.0-9007199254740993` against `…992` is neither newer.

Real versions look like `0.1.50`, so nothing ships wrong today; the two sides drift silently the day a pre-release is cut.

**What**: one case file (JSON, like `seal-framing-cases.json`) of version pairs and the expected answer, read by a TypeScript test and a Rust `#[test]`; TypeScript refuses what semver refuses. Plus a property test that `newerVersion` is a strict partial order (irreflexive, asymmetric, transitive) over a seeded grid.

**How it is proved**: both tests read the same file and pass; adding a pair to it is the only way to change either side's order.

**Ref**: [Verification, item 6](../evidence/verification-opportunities.md).

## Comments
