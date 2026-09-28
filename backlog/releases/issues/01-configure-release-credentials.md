# REL-01 — Configure signing credentials and verify the first release

ID: REL-01
Status: ready-for-human
Type: task
Created: 2026-09-09
Difficulty: L
Model: Brian (human)
Effort: high

## Outcome

Configure the repository's release credentials and prove one complete tagged
release: signed macOS downloads, Linux packages, a signed Android APK, and iOS
distribution through TestFlight. App Store launch is deferred until after alpha.

## Work

Follow the exact secret names and setup steps in [Release setup](../../../docs/releases.md).

- Add the macOS Developer ID certificate, export password, signing identity,
  Apple team, and notarization credentials.
- Add the iOS Apple Distribution certificate, export password, and App Store
  Connect provisioning profile. No device registration or Ad Hoc profile.
- Create the App Store Connect app record and team API key; configure the app
  ID and external TestFlight group ID. Complete test/review information and
  Apple's agreements and export-compliance requirements.
- Add and securely back up one persistent Android release keystore, alias,
  and passwords. Reuse it for subsequent versions.
- Push a new matching version tag containing the workflow, then verify all
  native builds, signing/notarization, Apple processing, beta submission, and
  GitHub release uploads. Resolve first-run packaging issues before closing.
- Confirm a tester can join through the public TestFlight link after Apple's
  beta approval; verify the other platform downloads and SHA-256 checksums.
- Rerun the release to confirm existing Apple builds are reused and GitHub
  assets update without duplicate releases.

Never place credentials in this ticket, source control, or chat. Enter them in
GitHub Actions secrets/variables as described in the release documentation.

## Completion evidence

Record the successful Actions run URL, tag, GitHub release URL, and public
TestFlight invitation link here. Include platform installation results and
any remaining limitations. Do not include secret values.

## Comments

2026-09-09: Brian requested committing and pushing the complete outstanding
working tree while deferring credential setup. Release automation is implemented
but no signed CI release or Apple upload has been executed. Release tests,
scoped typechecking, and workflow/shell lint passed. The separate tooling
migration reports passing focused tests, typechecks, boundaries, and frontend
builds; the broad suite was stopped after an unrelated delivery-workflow view
timeout reproduced. A full green suite is not claimed.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-human** (launch-critical).
Ranked **#11 (P0)** in the 2026-09-22 prioritization.
Assignment: L · Brian (human) · high effort — Entirely credential/account work with a real irreversible tag push; explicitly the gate everything else (LD-01, REL-04's installed proof) waits on.

Out of date:

- Ticket's own comment ("no signed CI release or Apple upload has been executed") still holds — no alpha tags exist in git tag -l, confirming this remains unstarted.

Needs Brian:

- Apple Developer account/certificates, App Store Connect app record and TestFlight group, Android release keystore — all require Brian's accounts and cannot be delegated.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
