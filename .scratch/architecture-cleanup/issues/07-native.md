# One shared Rust shell with platform configuration

Status: resolved
Owner: transport
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

Unified desktop/mobile into native/tend-shell with shared connection and platform-scoped supervision/dependencies/capabilities. Mobile bootstrap/build configuration stays in apps/mobile. Native tests: 103 library pass, 1 existing ignore; 7 interop pass. Offline Android aarch64 and iOS simulator aarch64 compilation pass from migrated path. No device packaging, installs or publishing performed.

## Answer

Implemented; behavior evidence is recorded above. Full combined verification is in issue 09.
