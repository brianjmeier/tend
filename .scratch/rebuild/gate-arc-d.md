# Arc D root gate — agents hold the scoped SDK

Date: 2026-08-04

Decision: **GO — 0 MUST, 0 SHOULD**

Base: `2de86005e39d139810372458b2cf83f609d89d81`

## Independent review

The mandatory fresh adversarial review covers the complete Arc D
base-to-working-tree change, including the four previously untracked program
adapter files. Its authoritative report is
`/private/tmp/tend-arc-d-third-repair-final-go-review.md`, with SHA-256
`21316c04c0d4083ea0ea38f799c2cd5cf1ebd762af84918e3b827b99e5e28343`.
The result is GO with no remaining MUST or SHOULD findings.

## Root verification

- `bun test`: **668 passed, 0 failed** across 36 files with 2,803
  expectations.
- `bun test src/program-adapters/source.test.ts
  src/program-adapters/pi-extension.test.ts`: **12 passed, 0 failed** with 76
  expectations. This includes exact embedded-source identity and compiled
  sidecar reference coverage.
- `bun run check-types:core`: passed.
- `bun run check-types:ui`: passed.
- `bun run build:sidecar`: passed and produced the Apple arm64 daemon binary.
- `bun run build`: passed after transforming 1,803 modules. The only output
  advisory is the existing 612.01 kB renderer chunk-size warning.
- `cargo test --quiet --manifest-path src-tauri/Cargo.toml --target-dir
  /private/tmp/tend-root-arc-d-cargo`: **63 passed, 0 failed**; empty main/doc
  targets also passed.
- `git diff --check 2de86005e39d139810372458b2cf83f609d89d81`:
  clean.

## Root browser smoke

The `cards` fixture was exercised in light and dark at 1440x900 and in light
at the supported 720x900 responsive width.

- The labelled Tend canvas, the PR Babysitters and Workers regions/headings,
  search, and all 19 buttons remain in the accessibility surface.
- Three context-print slots and three agent-hand slots render in every view.
- There is no horizontal or out-of-bounds control overflow at either width.
- There are no page errors or unexpected console errors; only the Vite
  connection and React development-info messages appear.
- Each screenshot was visually inspected with no light, dark, or responsive
  regression found.

Artifacts:

- `/private/tmp/agent-browser-smoke/tend-arc-d-root/screenshots/cards-light-1440x900.png`
- `/private/tmp/agent-browser-smoke/tend-arc-d-root/screenshots/cards-dark-1440x900.png`
- `/private/tmp/agent-browser-smoke/tend-arc-d-root/screenshots/cards-light-720x900.png`

## Scope and custody

The root audit confirms that the tested Pi source is an internal embedded
adapter seam rather than a new public package export, tool schemas and runtime
dispatch share `TEND_TOOL_DEFINITIONS`, and direct agent verbs bind the
session identity and rotating credential without retaining context authority.
The approved public terminal-spawn retirement handle remains the only Arc D
public-surface addition.

Branch and pre-commit HEAD remained `claude/fresh-canvas` and
`2de86005e39d139810372458b2cf83f609d89d81`; the index remained empty through
verification. No push, cutover, dependency install, or Tend/user configuration
access occurred. The unrelated untracked `HANDOFF.md` was not read or changed
and is excluded from the explicit-path commit.
