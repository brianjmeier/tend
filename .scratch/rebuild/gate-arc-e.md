# Arc E root gate — copy-owned context templates and managed work

Date: 2026-08-04

Decision: **GO — 0 MUST, 0 SHOULD**

Base: `798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`

## Independent review

The mandatory second fresh adversarial review covers the complete Arc E
base-to-working-tree change and every in-scope untracked file. Its signed
authoritative report is
`/private/tmp/tend-arc-e-managed-work-second-final-review.md`, with SHA-256
`6e096636d6490ac237830fac30dc790d7c7a1a7bebffb72c7465b393ed64cef1`.
The result is GO with exactly zero MUST and zero SHOULD findings.

The review followed a NO-GO repair cycle for two MUST and two SHOULD findings,
then a brand-new simplification pass. It independently reconfirmed the
managed-work lifecycle, exact nine-verb projection, bounded hostile-data feeds,
copy-owned runners, Linear identity ownership, repository workspace custody,
and all nine blockers from the earlier Arc E review.

## Root verification

- `bun test`: **829 passed, 0 failed** across 56 files with 3,574
  expectations.
- `bun run check-types`: core, UI, and all copied examples passed.
- `bun run build:sidecar`: passed and produced the Apple arm64 daemon binary.
- `bun run build`: passed after transforming 1,803 modules. The only output
  advisory is the existing 612.10 kB renderer chunk-size warning.
- `cargo test --manifest-path src-tauri/Cargo.toml`: **63 passed, 0 failed**;
  empty main and doc targets also passed.
- `git diff --check`: clean.
- The four copied managed command runners are byte-identical at SHA-256
  `74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`.
- The two copied Linear decoders are byte-identical at SHA-256
  `0d34999b2a411778888f8098aac00ed7decfaed75b38b2b03b2b7701ea7ee1e3`.

## Root browser smoke

The copy-owned template harness was exercised in populated and empty states,
in light and dark, at 1440x900 and the supported 780x900 narrow width.

- All five context IDs and approved titles render: Shells, Workers, Planner,
  PR Babysitters, and PR Reviewers.
- Populated states contain the approved Open shell, Plan, Linear, Review, and
  GitHub affordances; empty states contain all four approved empty sentences.
- Document width equals viewport width at both 1440 and 780; no state has
  horizontal overflow.
- The crowded #42 reviewer card keeps the six controls in DOM/keyboard order:
  Open, Review, GitHub, Rename, Archive, Kill. Every control remains inside the
  card and pairwise overlap count is zero.
- Activating Review leaves its label intact, disables it, and sets
  `aria-busy="true"`; the pending card remains contained and collision-free.
- There are no page errors or unexpected console messages. Only Vite
  connection and React development-info messages appear.
- Representative desktop, dark narrow, empty narrow, and pending-review
  captures were visually inspected with no regression found.

Artifacts are under `/tmp/agent-browser-smoke/tend-arc-e-root/`, including
`populated-light-1440.png`, `populated-dark-780.png`, `empty-light-780.png`, and
`review-pending-card-viewport-780.png`.

## Scope and custody

The root audit confirms that `tend.manage` is public activation lifecycle
machinery rather than a tenth verb, tool, or wire procedure. Its synchronous
registration and required teardown let copied runners retain low-level process
control while Tend owns reload, removal, and shutdown retirement. Raw unmanaged
work remains an explicit author-owned escape hatch.

The five context directories remain independently copyable full-source
templates and preserve the approved visible copy and 0.1.7 face. Branch and
pre-commit HEAD remained `claude/fresh-canvas` and
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the index remained empty through
verification. No push, cutover, dependency install, or Tend/user configuration
access occurred. The unrelated untracked `HANDOFF.md` was not read or changed
and is excluded from the explicit-path commit.
