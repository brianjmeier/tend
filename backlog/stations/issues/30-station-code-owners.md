# ST-30 — Name station owners in daemon and renderer code

ID: ST-30
Status: done
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-28](28-public-station-contract.md)

## Problem

`apps/daemon/src/contexts/`, `packages/renderer/src/contexts/`, protocol
modules, bootstrap names and their types still call the Tend unit a context.
Some files already say station, so a blanket rename would mix domain names
with React context, model context and historical schema identifiers.

## Outcome

The code's current domain owner is called station from discovery through
activation, rendering and supervision, without changing the authored workflow
boundary.

## Acceptance criteria

- [ ] Map modules, symbols, directories, imports, test fixtures and build
  tooling by owner before moving them; distinguish station-domain names from
  LLM context, React context, OS context and persisted legacy literals.
- [ ] Rename the daemon feature folder and current symbols (`context-hosting`,
  `context-discovery`, view/runtime, request and remote-hosting owners among
  them) in reviewable slices. Rename renderer/protocol modules only where the
  symbol represents a station. Maintain package dependency direction and one
  long-lived daemon runtime.
- [ ] Update source maps, compiler inputs, generated-type paths, native Rust
  references, CLI imports and shard ownership with the moves; no stale
  duplicate modules remain.
- [ ] Behavioral tests keep source admission, one activation per station,
  session custody, opaque draws and remote reload semantics unchanged.
  `bun run check-deps`, `bun run check-runtime`, types and affected test
  shards pass after each slice.
- [ ] Leave archived ADRs and migration decoders' literal old field names
  legible as history; they are handled by ST-31/ST-33, not mechanically edited.

## Comments

2026-09-26 — Internal naming follows the public contract. This ticket does
not rename the on-disk state document or cross-process wire by itself.

2026-09-30 — `apps/daemon/src/stations/`, `packages/renderer/src/stations/` and every station-owned module and symbol are renamed. Other meanings of context are kept by name: model context, React, DOM menus, trace context, diff context lines, Playwright, GitHub status contexts, Rust `std::task::Context`.
