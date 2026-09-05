# Architecture cleanup map

## Decisions so far

- [Baseline and build hygiene](issues/01-baseline.md): generated native output is
  excluded from Bun discovery through hidden Cargo output roots.
- [Durability](issues/02-storage.md): committed-memory publication, exclusive
  replacement files, strict directory barrier and no-op draw suppression.
- [Transport](issues/03-transport.md): shared upload budgets and answer lifetime.
- [Renderer](issues/04-renderer.md): native ports, lazy canvas, readable tokens,
  palette/responsive fixes, validated authored presentation and retry.
- [Resource lifetimes](issues/05-lifetimes.md): activation, terminal and remote
  generation owners hide cleanup coordination.
- [Folder structure](issues/06-structure.md): runtime roots and feature modules,
  with an executable dependency gate and one manifest/lockfile.
- [Native shell](issues/07-native.md): desktop/mobile share one Rust crate while
  supervision and platform permissions remain scoped.
- [Workflow opacity](issues/08-workflows.md): explicit inbox and presentation
  projection replace inferred PR/worker/ticket semantics.
- [Verification](issues/09-verification.md): complete commands and outcomes.
- [Acceptance repair](issues/10-acceptance.md): current conversation/admission
  fixtures and self-contained shipped discovery templates.

## Fog

Device signing/distribution and replacement of the installed daily driver are
outside this change. Custom contexts should adopt explicit projections before
relying on workflow-specific navigation or inbox rows in the new build.
