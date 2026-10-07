# NIGHT-03 — Do not report a child finished resting while its first turn is still starting

ID: NIGHT-03
Status: ready-for-agent
Project: [NIGHT-DIAG — Startup and provider diagnostics](../projects/startup-provider-diagnostics/spec.md)
Type: bug
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Related: [WC-12](../../workers-collaboration/issues/12-reported-by-mail-still-alarms.md), [CS-14](../../core-stability/issues/14-remote-spawn-waits-for-the-agent.md)

## Problem

Five station rest notices arrived 9–47 seconds after child startup. The Pi fallback sess-47d94ee5-25fb received a rest notice at 03:33:59Z, then did substantive work and reported at 03:36:35Z. Its 70-event transcript disproves the parent's blanket silent-death claim. Workers' laneAtRest accepts idle with any positive revision; configuration/startup events can therefore be mistaken for a completed work cycle. The exact historical trigger remains unproven.

## Outcome and ownership

Generic session lifecycle distinguishes accepted initial input, startup/provider wait, active work and terminal outcome. Authored Workers supervision uses that evidence for one notice per actual rest cycle. It does not infer completion from arbitrary message text or revision count.

## Acceptance criteria

- [ ] Reproduce startup/configuration revisions followed by a delayed first turn and by provider retry; neither yields a premature terminal rest notice.
- [ ] A later successful child report settles its supervisor cycle exactly once; genuine exhausted failure or silence after an actual completed turn remains visible.
- [ ] Keep lifecycle state, terminal success/failure and report receipt separate in inspect/logs and the UI.
- [ ] Persist enough timestamps/identity to correlate launch, input admission, rest observation, notification and archive, with bounded retention.
- [ ] Cover station replacement/restart and the existing mailbox-report regression without restoring retired message machinery.

## Evidence and limits

[Six children and parent notices](../evidence/2026-10-07/worker-launches.md). Five archived Claude outcomes and a successful Pi report are distinct cases. No causal claim that the parent interrupted the first imminent retry is supported.

## Comments

2026-10-07 — Scope is the early lifecycle/notice gap, not a duplicate of WC-12's completed-report mailbox identity fix.
