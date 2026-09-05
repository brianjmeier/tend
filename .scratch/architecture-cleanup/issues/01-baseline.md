# Full suite baseline and build artifact hygiene

Status: resolved
Owner: root
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

Root cause: Bun discovery retained >10,000 directory descriptors scanning Rust target trees, breaking child pipes. Explicit file tests passed; moving native output under .cache restored discovery-mode subprocess checks. Root Cargo config now keeps future artifacts there. 253 ignored compiler executables were moved intact to temporary cache (no source removed). Explicit SSH+discovery baseline: 74 pass, zero fail with local socket permissions.

## Answer

Implemented; behavior evidence is recorded above. Full combined verification is in issue 09.
