# Documentation, builds, tests and smoke verification

Status: resolved
Owner: root
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

## Answer

All automated gates completed:

- Plain `bun test`: **2,864 passed, 65 existing skips, 0 failures**, 13,984 assertions across 242 files in 283.66 s. `/tmp/tend-final-tests.log`.
- Opt-in acceptance: **30 passed, 1 existing manual-profile checklist skip, 0 failures**, 230 assertions across 7 files. `/tmp/tend-acceptance-final-all.log`.
- `bun run check-types`: core, renderer and examples pass. `/tmp/tend-final-types.log`.
- `bun run check-deps`: 296 production modules pass. `/tmp/tend-final-boundaries.log`.
- Desktop/mobile production builds pass. `/tmp/tend-final-desktop-build.log`, `/tmp/tend-final-mobile-build.log`.
- Sidecar daemon/CLI and Linux runtime/bundle/descriptor build passes. `/tmp/tend-final-sidecar-build.log`.
- Compiled context styles from a clean cwd: GO. `/tmp/tend-final-view-style-proof.log`.
- Migrated native Cargo tests: 103 library + 7 interoperability pass, 1 existing ignored test. `/tmp/tend-migrated-native-tests.log`.
- Offline Android and iOS simulator Cargo target checks pass from `native/tend-shell/`. `/tmp/tend-final-migrated-android-check.log`, `/tmp/tend-final-migrated-ios-check.log`.
- Browser smoke checks desktop, phone Home at 390px, live resize, fonts and overflow. Screenshots `/tmp/tend-architecture-desktop.png`, `/tmp/tend-architecture-phone.png`.
- No-op benchmark: 25 equal draws against a document with a 10 MiB archive produce 0 publications and 0 rewritten bytes. `/tmp/tend-final-draw-benchmark.log`.
- `git diff --check` passes. All 752 former-path/current-owner mapping entries resolve.

The full gate first exposed two shared-window test leaks. Both were reproduced in actual preceding order and repaired at the owning fixtures, then the whole suite was rerun. No assertions were weakened and no failing test was skipped.

The final report is `docs/reviews/2026-09-04-architecture-cleanup.md`; architecture and adoption decisions are in `docs/architecture.md`, `docs/rebuild-plan.md`, and the dated ADR. No open implementation questions remain. Native signed device packaging, distribution and installation were not performed. Vite still reports entry chunks above its advisory threshold. Custom contexts should adopt the explicit projections when they need workflow-specific navigation or inbox rows.
