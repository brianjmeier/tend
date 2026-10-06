ID: SSC-01
Status: needs-triage
Type: bug
Created: 2026-10-05
Priority: high
Spec: [Settings values after replacement](../spec.md)

# Preserve settings metadata after prepared source replacement

Replacing an owned station through `stations.load` leaves its settings file intact, but `stations.list` exposes the correct schema with `values: {}`. The General form then presents defaults or blanks; saving that form could overwrite configured values. An ordinary owner restart restores the file values without a read override.

## Evidence

The isolated Day fixture has zone, hours, wrap-up time and repository in its private settings file. After SDK replacement the public catalogue has empty values. `tooling/verification/ui-audit/settings-port.test.ts` documents the current replacement/restart behavior (1 targeted test, 5 assertions). The private run's `day-settings-read-diagnosis.json` contains the actual RPC/file comparison; durable copies are linked from the audit execution record.

Source owner: `apps/daemon/src/stations/station-hosting.ts`, prepared initial admission near2831, changed-controller replacement near3560, and ordinary re-admission near1959. Confirm exact current lines before editing.

## Desired behavior and verification

Add a failing behavioral case for replacement of an existing station with nondefault declared public settings. Its file and public values must remain consistent immediately after the acknowledged replacement, without requiring restart. Verify ordinary missing-file defaults and invalid configuration, changed schemas and secret redaction under existing admission rules. Preserve receipt replay/cancellation and startup behavior; run daemon runtime ownership and dependency gates. All fixtures use owned temporary files and sockets.

Do not add a renderer-side record override, parse workflow fields in core, or change the user's daily-driver configuration. The exact settings-admission path and secret boundary need owner review before choosing the implementation.

## Comments

2026-10-05 — Found during the autonomous isolated UI audit. Deferred as a separate owner defect; UI scope/cancel evidence remains valid, while nondefault General prefill and General Save were not established by the earlier captures. A normal owned restart is a faithful QA recovery, not a fix for this product defect.
