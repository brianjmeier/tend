# WC-17 — `register-owner` calls from the source publication relay fail in bursts

ID: WC-17
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [WC-07](07-hosted-worker-landing-refused.md) Comments, "a separate transport lead this fix does not touch" (closing proof row #11: "NOT DONE, no home")
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

The owner's `daemon.log` (Mac, alpha.38) shows the source publication relay's `register-owner`
call to dev-brian failing in bursts: `request to /v1/source-publications/register-owner failed:
Was there a typo in the url or port?`. There are 77 such lines between 2026-09-17 08:57Z and
2026-09-18 03:01Z. Each burst ends with "the source publication relay recovered after N failed
pass(es)", and once the log said "Remote context ownership is busy; publication recovery will
retry". WC-07 called this "a separate transport lead this fix does not touch".
[CS-16](../../core-stability/issues/16-hosted-transfer-refused-once-per-change.md) mentions it only
as background ([closing proof](../../closing-proof-2026-09-23.md), WC-07 row #11).

## Outcome

The cause of the bursts is known and fixed, or they are explained as expected (e.g. channel flaps)
and logged as such. A publication that arrives during a burst is admitted, or refused with a named
check. It is never lost.

## Acceptance criteria

- [ ] The failure is reproduced, or explained from the channel client's code, with the burst
  timestamps checked against channel reconnects.
- [ ] A test pins the behaviour: a `register-owner` failure followed by recovery leaves pending
  publications settled on the next pass.
- [ ] If the error text is misleading ("typo in the url or port" for a transport drop), it names
  the real cause.

## Comments
