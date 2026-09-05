# Review and architecture cleanup — 2026-09-04

The review led to implemented fixes and a runtime/feature reorganization.
Storage, transport/native, and renderer specialists worked in parallel; the
integration pass checked their shared boundaries and repeated the full gates.

The subsequent user-authorized [release work](2026-09-04-release.md) records
additional mobile fixes, personal context adoption, backups and installations.
The scope and verification below describe the earlier cleanup phase.

## Changes

| Area | Finding and implemented change |
| --- | --- |
| Durable state | Save failures could expose uncommitted gateway state, and uncertain ledger saves could be accepted without repeating the directory barrier. A durable-document owner now serializes writes and publishes committed memory; uncertainty fences writes and ledger recovery confirms the barrier. |
| File safety | Predictable temporary paths could redirect a save through a symlink. Saves now use random exclusive private files, file sync, atomic rename, and directory sync. Permission and unsupported-sync errors propagate instead of falsely acknowledging durability. |
| Request limits | Valid large attachments encountered inconsistent transport limits. Shared route-specific budgets allow 10 MiB raw attachments inside bounded 16 MiB JSON uploads; ordinary JSON stays limited to 64 KiB and sealed envelopes account for base64 expansion. Native length/chunked bodies are bounded before collection. |
| Stream cleanup | Failed or abandoned answers could retain upstream readers. The shared forwarding owner cancels and releases readers on head/chunk failure, late answer, and shutdown. |
| Resource ownership | Callers coordinated paired cleanup and pending phases. A context activation now owns handle, loop, and managed work; terminal runtime owns spawn/commit/retirement and orphan cleanup; remote ownership owns generations and receipts. |
| UI correctness | A status change could strand the command palette. Empty desktop Home could remain on screen after resizing to phone mode. Both have regression tests and fixes. |
| Authored presentation | Workflow-specific JSON inference coupled core to PRs, workers, and tickets. Explicit context inbox and view presentation projectors now supply generic data. Malformed presentation falls back safely, and transient view-load failures retry on a later reading. |
| Performance | Equal normalized region/card draws avoid state writes after serialized authority checks. Board canvas code loads lazily. The desktop entry bundle decreased from approximately 960 kB to 789.36 kB (231.84 kB gzip). |
| Visual design | Secondary/faint tokens failed useful text contrast. Shared reference and stylesheet values now pass AA checks on supported light/dark backgrounds. |
| Build reliability | Native output discovery exhausted directory descriptors during plain Bun tests. Native artifacts now live under ignored `.cache/`. Build-scoped embedding replaces checked-in asset rewrites and supports concurrent builds. |

## Ownership and folder structure

```text
apps/
  daemon/src/          # state, contexts, sessions, conversations, machines,
                       # transport, phone, agents, runtime and bootstrap
  desktop/             # desktop entry, Vite config, native adapters
  mobile/              # mobile web entry, bootstrap, platform build scripts
  cli/  relay/  site/  # independent executable/deployment roots
packages/
  renderer/            # shared application UI grouped by feature
  kit/                 # presentational components, tokens and shared CSS
  protocol/            # neutral wire and presentation contracts
  boards/              # pure board model and operations
  tend/                # public authoring SDK
native/tend-shell/      # one crate: desktop supervision + shared connection
  src/desktop/
  src/connection/
tooling/               # build, maintenance and visual programs
tests/acceptance/       # cross-feature scenarios; unit tests stay colocated
examples/              # copy-owned workflows and explicit projections
```

The single manifest and lockfile remain. Shared source must not import app
implementations; the kit must not depend on the renderer; native imports stay
in platform adapters. `bun run check-deps` also rejects runtime import cycles.
The [architecture decision](../adr/2026-09-04-runtime-ownership.md),
[detailed architecture](../architecture.md), and
[migration map](../../.scratch/architecture-cleanup/migration-map.json) describe
ownership and former-to-current paths, including many-to-one native merges.

## Adoption notes and limits

Public `tend/*` imports remain stable. Existing custom views still render with
generic navigation when they omit `present`; contexts must explicitly provide
`inbox(draw)` to materialize workflow-specific inbox rows. The shipped examples
show authored presentation in `examples/ui/presentation.md`. The installed
daily-driver configuration was not changed.

The optional acceptance harness now supplies a deterministic conversation
AgentProgram for the external Worker context, waits for asynchronous admission,
and checks model configuration and identity-preserving resume. Naming and
external-service commands are strict fixtures. Discovery tests use the shipped
PR Reviewer and Planner templates because their old external counterparts were
removed. Worker/profile coverage still requires the read-only source checkout
selected by `BRIAN_SETUP_ROOT`; the default suite retains its explicit opt-out.
Shared DOM contamination was repaired in the phone integration test and the
kit viewport tests. Teardown restores viewport descriptors, shell markers,
preferences, and subscriptions; the actual preceding test order was verified.

Android/iOS target compilation is verified; signed device packages,
distribution, installation, and replacement of the daily driver are outside
this cleanup. Vite still reports large entry chunks; lazy canvas loading is an
improvement, not a claim that bundle optimization is exhausted.

## Verification

| Gate | Result |
| --- | --- |
| Plain root `bun test` | 2,864 passed, 65 existing skips, 0 failures; 13,984 assertions across 242 files (283.66 s). |
| `TEND_ACCEPTANCE=1 bun test ./tests/acceptance/*.test.ts` | 30 passed, 1 existing manual-profile skip; 230 assertions across 7 files. |
| `bun run check-types` | Core, renderer and examples pass. |
| `bun run check-deps` | 296 production modules pass direction/cycle checks. |
| `bun run build` / `bun run build:mobile` | Both production builds pass. |
| `/opt/homebrew/bin/bun tooling/build/build-sidecar.ts` | Native daemon/CLI and Linux runtime/bundle/descriptor build pass. |
| Compiled context-style proof from clean cwd | Shared tokens and generated utilities present; GO. |
| Cargo native tests | 103 library tests and 7 interoperability tests pass; 1 existing ignore. |
| Offline Cargo Android/iOS target checks | `aarch64-linux-android` and `aarch64-apple-ios-sim` pass from the migrated crate. |
| Browser smoke | Desktop and 390px phone Home, resize transition, loaded fonts and overflow checked. |
| No-op draw benchmark | 25 equal draws with a 10 MiB archive: zero publications, zero rewritten bytes. |

Verification used the installed Bun 1.3.2 test runner and Bun 1.3.5 sidecar
compiler. No dependencies were installed, and no app was deployed or installed.
The [cleanup ledger](../../.scratch/architecture-cleanup/issues/09-verification.md)
records log locations and any remaining limits.
