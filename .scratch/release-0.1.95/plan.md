# Tend 0.1.95 — verification and installation

User authorized full tests, independent review/simplification, backed-up desktop
installation and computer-use QC, iPad installation, and an Android APK.
Additional release requirements: restore mobile QR scanning, tablet-inclusive
Connections/Devices labels, and interactive Shells on the remote dev box.

## Work owners

- Root: integration, release identity, full gates, backups, desktop install/QC,
  adoption of explicit presentation in personal context copies.
- release_review: independent review, duplicate answer-ID repair, daemon-owned
  mobile terminal transport and behavior/security/lifetime tests.
- release_simplify: simplification, camera handoff, connection labels and tests.
- transport: native connection lifetime repair, paired APK/IPA packaging and
  device installation after final source/build gates.

## Completed evidence

- Identity bumped together to 0.1.95 (installed desktop is 0.1.94).
- Independent review found duplicate request-ID stream ownership and retired
  native keep-alive connection ownership defects. Both have red/green fixes.
- Simplification preserves lifecycle invariants; 122 focused tests passed.
- Full native suite after retirement fixes: 103 library tests and 9 interop
  tests passed, 1 existing ignored library test.
- Desktop app copied to a dated private directory under `~/Tend Backups/`;
  main/daemon/CLI executable hashes match, code signature verifies.
- Live snapshot captured privately for session/navigation preservation checks.
- PR and Workers context adoption staged privately; current snapshot validates
  10 PR navigation rows, 1 PR inbox item and 1 related Worker session.
- iPad unlocked and development services connected over Wi-Fi. Native device
  project scaffolding regenerated with the existing cached toolchains.

## Gates before installation

1. Freeze camera/connection and terminal source, independently review additions.
2. Plain full Bun suite, opt-in acceptance, all TypeScript/boundary checks.
3. Desktop/mobile frontend, sidecars, compiled style proof, native tests and
   signed desktop + paired Android/iOS release artifacts.
4. Quit desktop; stop its launch agent; preserve consistent state, settings,
   credential files, context symlinks plus owned source targets and type files.
5. Install verified desktop bundle; apply backed-up personal context adoption,
   refresh installed types; open app and check actual daemon build/session facts.
6. Computer-use desktop QC; wireless iPad install/launch and available device QC.
7. Deliver APK and checksum, backup/rollback location, verification evidence,
   and any real remaining limitations. No commit/push/public release requested.

## Final release gates

- Plain `bun test`: 2,889 pass, 65 conditional skips, zero failures; 14,089
  assertions across 247 files (303.02 s). `/tmp/tend-release-full-tests.log`.
- Opt-in acceptance: 30 pass, one manual-profile checklist skip, zero failures.
- Final native suite: 105 library + 9 interoperability pass. The normally
  ignored real launchd test was also run explicitly and passed (one test).
- All TypeScript projects, 303-module boundary/cycle check, diff whitespace pass.
- Desktop and mobile production web builds pass (791.15 / 902.60 kB entry JS).
- Bun 1.3.5 sidecars + Linux runtime/bundle/descriptor pass; compiled context
  style proof GO; actual PTY input/output/resize proof passes in shipped runtime.
- macOS app bundle built and signed under `.cache/cargo/release/bundle/macos/`.
- Signed APK/IPA pair published at `apps/mobile/dist/Tend-mobile-20260904-195330`.
- Existing iPad app container (67 MB) and matching 0.1.0 IPA backed up.
- Profile refresh needs Xcode account sign-in; user is signing in. Existing
  development profile expires 2026-09-07 00:45:27 UTC.
- Copying Linux tests to dev-brian was rejected by automatic approval review
  because the source/dependency payload transfer lacked explicit authorization.
  No transfer retried. Local OrbStack was launched for a cached-runtime fallback.

## Subsequent installation and camera follow-up

- Cached local Linux validation completed: 154 tests pass, including real PTY,
  authentication and attachment cleanup tests; no transfer or install required.
- Desktop and iPad 0.1.95 were installed. All 17 desktop session IDs survived.
  Remote shell hostname and home were verified through both computer use and
  the installed daemon's attachment API. Fresh iPad signing expires September
  11 at 23:08:29 UTC.
- Physical iPad testing exposed Tauri's direct-relay IPC rejection. Version
  0.1.96 adds a narrowly scoped native pairing plugin with real ACL regression
  tests and restores peer Scan/Pair choices, emphasizing Scan.
- Final 0.1.96 gates: 2,893 Bun tests pass (65 conditional skips), 107 native
  library plus nine interop tests pass, all types and 303-module boundaries
  pass; web, sidecars, desktop package and signed APK/IPA build successfully.
- Final paired artifacts: `apps/mobile/dist/Tend-mobile-20260904-204442`.
  Phone/tablet pairing layout, Pair and Back checked through computer use.
- Automatic approval review twice rejected the .96 desktop installer under
  the old no-install/no-config rule despite prior user installation authority.
  Explicit user override requested; no .96 installer mutations occurred.
- Final .96 installation, physical camera/QR/cancel checks and iPad lock remain.
  Wi-Fi lock-state reads work, but no reachable supported lock action exists in
  the installed tooling; a manual lock may be needed after QC.

## Final installed state

- User explicitly overrode the old no-install/no-config rule; approval accepted.
  Desktop .96 installed with .95 app and consistent state in `before-0.1.96`
  under the original dated backup. Recovery notes written in backup README.
- Live health .96 ready, 17/17 original session IDs preserved, no context frames
  in error. Mobile attachment API again proved remote hostname/home and detached
  successfully. No user sessions created or removed for this check.
- iPad .96 installed in place over Wi-Fi, foreground launch and continued
  process execution verified. Signed final APK/IPA checksums pass.
- Physical camera/Cancel/QR and mobile keyboard test requested from the user,
  since computer-control tooling cannot interact with the physical iPad.
- Temporary browser viewport override reset, pairing QA page closed and local
  visual server stopped. Final report: `docs/reviews/2026-09-04-release.md`.
