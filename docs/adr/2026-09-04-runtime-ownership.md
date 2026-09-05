# Runtime and resource ownership

Date: 2026-09-04
Status: implemented

## Problem

Flat source folders mixed unrelated lifecycle, wire, platform, and workflow
responsibilities. Callers had to coordinate paired cleanup operations and
persistence callbacks. Desktop and mobile duplicated native connection
machinery, while shared UI depended directly on desktop APIs. Workflow-specific
JSON inspection had leaked into the daemon and navigation.

## Decision

Organize executable roots under `apps/`, reusable source under `packages/`, one
native crate under `native/`, and development programs under `tooling/`. Group
daemon and renderer code by feature within those roots. Keep feature tests
beside their owners and cross-feature scenarios under `tests/acceptance/`.
Retain the single dependency manifest and lockfile: these are ownership
boundaries, not separately published packages or independent version streams.
Public `tend/*` author imports remain stable.

Deepen existing resource owners rather than adding coordinating wrappers:

- Durable documents serialize mutation and publish committed memory only after
  the file and containing directory are synced. Exclusive private temporary
  files prevent predictable-name symlink writes. Uncertain commits fence further
  mutation until the appropriate recovery path resolves durability.
- A context activation owns the live handle, loop, and managed work. Retiring
  the activation revokes authority and drains all of them through one operation.
- Terminal runtime owns bounded spawn and cleanup, including private pending
  phases and orphan retirement. Session policy retains custody and credentials.
- Remote ownership owns generation and receipt bookkeeping. Shared stream
  forwarding owns its reader and cancels/releases it on every failed answer.

Shared renderer code consumes neutral ports. Desktop adapters contain native
imports. The public kit contains presentation, not renderer orchestration.
Protocol and board contracts can be used across runtimes without importing an
app. `bun run check-deps` checks these directions and runtime import cycles.

Authored `inbox(draw)` supplies generic durable rows; the view's `present(ctx)`
supplies renderer-local presentation. Core does not infer workflow semantics
from arbitrary draw fields or action names. Projector validation and fallback
protect the host UI, while explicit session lineage remains authoritative.
These are extensions of existing context/view contracts, not new SDK verbs.

One Rust crate shares sealed connection, line, and proxy code across platforms.
Desktop supervision and capabilities remain desktop-only. TypeScript retains
the daemon end of the seal. Android and iOS configuration remain explicit;
platform app entry points stay separate despite sharing the renderer.

## Consequences and validation

The migration changes many paths but keeps deployment identities and public
SDK imports. Build tooling embeds assets through a build-scoped plugin instead
of rewriting checked-in source. Generated native outputs live under ignored
`.cache/`, preventing Bun discovery from exhausting directory descriptors.

Unchanged normalized draws avoid rewriting the state document. Lazy board
loading defers the canvas from initial desktop startup. Shared color tokens
now enforce readable secondary/faint text in both appearances.

The cleanup ledger at `.scratch/architecture-cleanup/` records behavior tests,
full-suite results, type and dependency checks, native target compilation,
packaged-source checks, and browser inspection. APK/IPA signing, distribution,
and replacement of the installed daily driver are outside this change.
