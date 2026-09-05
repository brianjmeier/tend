# Tend architecture and review implementation

User authorization: implement all findings and the architecture/folder proposal, delegate independent work (2026-09-04).

## Contract

Preserve one daemon writer, one SDK for every caller, opaque authored draws, public tend subpaths, copied author components, and current desktop/mobile functionality. Follow mobile plan M6: one native shell with desktop-only supervision. No installs, pushes, external mutations, or access to ~/.config/tend.

## Sequence

1. Reproduce and fix review bugs; establish test baseline.
2. Deepen storage, resource lifetimes, neutral contracts, and platform adapters.
3. Move source by runtime and feature; update build/type/interop paths and enforce boundaries.
4. Complete workflow opacity, native merge, performance and UI improvements.
5. Full tests, type checks, desktop/mobile/sidecar builds, Rust and UI smoke.

Behavior changes and mechanical relocations are separate waves. Tests stay beside features; acceptance scenarios remain centralized. The ledger records actual verification, never assumes a green baseline.

`migration-map.json` maps former paths to current owners, including native many-to-one merges. It is a navigation aid, not a claim of byte-for-byte renames. All mapped destinations exist.

## Completion

Implemented and verified on 2026-09-04. All ten issues are resolved. Full default suite and opt-in acceptance pass; see issue 09 and `docs/reviews/2026-09-04-architecture-cleanup.md` for evidence and adoption limits. Changes remain local and uncommitted; no dependency install, app installation, push or publication occurred.
