# ST-29 — Station names for authored source and its roots

ID: ST-29
Status: done
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-28](28-public-station-contract.md)

## Problem

The daemon already accepts `tend.station.ts` beside legacy `tend.context.ts`,
but discovery still calls the root `contextsRoot`, settings persist
`contextsDirectory`, the default path is `~/.config/tend/contexts/`, and
`examples/contexts/` plus authored imports keep the old folder word. These
paths can be user-owned symlinks or copied native source, so renaming them in
place by assumption could lose the installed setup.

## Outcome

New authored source is created and documented as stations; existing source
loads through an explicit, testable transition.

## Acceptance criteria

- [ ] Specify the canonical station entry filename, config root, settings
  field, template/output directory and source bundle names. Include native,
  installed, detached and written stations, plus the `examples/contexts/`
  tree and imports that will move.
- [ ] Discovery reads legacy and station source at their stated transition
  boundary, with a deterministic refusal for duplicate IDs, both entry files
  in one directory, divergent roots and ambiguous symlinks. No silent winner.
- [ ] Creation, copy, install, detach, remote transfer and type installation
  emit station paths. An existing author's source remains owned by that author;
  changing the root never rewrites it implicitly.
- [ ] Tests cover empty and populated roots, symlinked source, native overlays,
  remote source receipts, path traversal refusals and reloading unchanged
  stations across the transition.
- [ ] Publish an exact migration map for the installed `ai-sharing` station
  sources and explicitly defer any Day source Brian has not approved for sync.
  The live move is gated by ST-32.

## Comments

2026-09-26 — `tend.station.ts` is already accepted in discovery. This ticket
finishes custody of source files and directories; it does not mutate Brian's
installed tree on its own.

2026-09-30 — Entry `tend.station.ts` (legacy `tend.context.ts` still read; both in one directory refuses), settings key `stationsDirectory` (`contextsDirectory` read as an alias; both refuse), default root `~/.config/tend/stations` unless only a `contexts` root exists, examples under `examples/stations/`, builder `station-builder` (the old `context-builder` copy is still found). Tend never moves an existing root; Brian's is ST-32.
