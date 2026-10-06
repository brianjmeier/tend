# SDK-07 — A validate read for context source

ID: SDK-07
Status: ready-for-agent
Type: task
Created: 2026-09-09
Project: [Stations](../../stations/spec.md)
Spec: [SDK generality](../spec.md)
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

The only way to learn whether context source is acceptable is
`contexts.load`, which activates it. The shipped context builder therefore
re-implements the daemon's compile fences in its own bounded child
(`examples/contexts/context-builder/compile.ts`), mirroring tables from
`apps/daemon/src/contexts/context-build.ts` and
`packages/protocol/src/context-view-surface.ts` and admitting it differs.
CA-03's preview harness will need the same read.

## Outcome

Any author or agent asks the daemon whether source would load, and gets the
daemon's own answer with file and line, without activating anything.

## Interface (product requirement)

```ts
// packages/tend/src/index.ts — under `contexts`:

/** Read: would this source load? The daemon's compiler, no activation. */
validate(input: ContextValidateInput): Promise<ContextValidation>

export type ContextValidateInput =
  | { manifest: ContextLoadManifest; files: Readonly<Record<string, string>> }
  | { directory: string }   // trusted context code and the user only

export type ContextIssue = {
  readonly file: string
  readonly line?: number
  readonly column?: number
  readonly message: string
}

export type ContextValidation = {
  readonly ok: boolean
  readonly entry: { readonly ok: boolean; readonly issues: readonly ContextIssue[] }
  readonly view?: { readonly ok: boolean; readonly bytes: number; readonly issues: readonly ContextIssue[] }
  readonly styles?: { readonly ok: boolean; readonly issues: readonly ContextIssue[] }
  /** The id and title the entry declares, when the entry compiled. */
  readonly declared?: { readonly id: string; readonly title: string }
}
```

Rules: same fences, same bounded child and same size limits as `load`; a
read, so it never writes under the contexts root and never touches an
activation; an agent credential may call it for source it authored through an
action, the same scope `load` has.

## Acceptance criteria

- [ ] Read and types above; the daemon's compile and view pipelines expose a
  dry-run that `validate` and `load` both use, so the two cannot disagree.
- [ ] The shipped context builder's `compile.ts` is deleted in favour of the
  read; CA-03's harness consumes it.
- [ ] Issues carry file and line for entry, view and style failures; the
  acceptance suite proves one of each.
- [ ] `packages/tend/README.md` documents the validate read beside `load`, using the canonical station names.

## Comments

2026-09-09 — Opened from the SDK generality audit.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#38 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Sonnet 5 · medium effort — Bounded: reuses the daemon's existing compile/view pipeline as a dry-run rather than inventing new machinery, with a clear one-package-plus-callsite-deletion shape and concrete acceptance tests (one issue of each kind).

Definition gaps:

- Confirmed unbuilt: no `validate` under `contexts` and no `ContextValidation` type in packages/tend/src/index.ts; examples/contexts/context-builder/compile.ts (323 lines) still exists as the ticket describes, duplicating the daemon's fences.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.
