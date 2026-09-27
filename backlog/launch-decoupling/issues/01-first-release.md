# LD-01 — Cut and verify the first signed release

ID: LD-01
Status: ready-for-human
Type: task
Created: 2026-09-09
Blocked by: [REL-01](../../releases/issues/01-configure-release-credentials.md)
Spec: [Launch decoupling](../spec.md)
Difficulty: L
Model: Brian (human)
Effort: high

## Problem

No release has ever been cut: no `v0.0.1-alpha.*` tag exists and
`docs/releases.md` says signing is pending. `release.yml` needs all five
platforms plus TestFlight green before uploading anything, so one failing
platform blocks every download. Everything downstream — DMG, notarization,
TestFlight, APK — is unverified.

## Outcome

One tagged release a stranger can download and install on macOS, with the
other platforms either shipped or explicitly deferred, and the pipeline able
to publish partial success.

## Acceptance criteria

- [ ] REL-01's credentials are in place and a real tag runs `release.yml`
  green end to end once.
- [ ] `release.yml` publishes per-platform assets independently so a Linux or
  Android failure does not block the macOS download.
- [ ] The release notes name the prerequisites from LD-02 and link the
  getting-started page.
- [ ] Record the Actions run, tag and release URL here.

## Open questions / prerequisites

Brian: proper CD comes after launch. This ticket is the minimum: one verified
release and independent uploads.

## Comments

2026-09-09 — Opened from the core stability audit.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-human (blocked)** (launch-critical).
Ranked **#12 (P0)** in the 2026-09-22 prioritization.
Assignment: L · Brian (human) · high effort — Everything downstream of REL-01's credentials is a human-only step (signing accounts, TestFlight approval); an agent can prepare the per-platform independent-upload piece of release.yml ahead of time but cannot cut or verify the tag itself.

Out of date:

- None found; the ticket's own claim ("no v0.0.1-alpha.* tag exists") still holds — git tag -l has zero alpha tags despite TEND_BUILD_ID reading 0.0.1-alpha.46, confirming no release has ever been cut.

Needs Brian:

- Apple Developer / App Store Connect credentials, Android keystore, and the actual tag push all require Brian's accounts and cannot be delegated to an agent.

Still waits on: REL-01.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
