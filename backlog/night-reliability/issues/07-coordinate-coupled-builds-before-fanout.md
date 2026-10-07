# NIGHT-07 — Give coupled Night tickets one reviewed build owner

ID: NIGHT-07
Status: needs-triage
Project: [NIGHT-WORKSETS — Coupled build ownership](../projects/coupled-build-ownership/spec.md)
Type: feature
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)

## Problem

The brief said THE-4560, THE-4792 and THE-4819 must be fixed together. Night started a separate first-stage worker per ticket; collision checks then discovered the shared auth files and unresolved design. One draft exists for THE-4819 while the other two remain waiting on consolidation. Independent specification can be useful, but conflicting build ownership should be resolved before Stage 3.

## Outcome and ownership

Day/Workers' authored workflow can present a related work set, its independent specification results and the agreed owner/branch for the combined build. There is no Night, ticket or PR interpretation in Tend core.

## Acceptance criteria

- [ ] An authored relation can group dependent tickets for one build without losing the original Tonight items or their individual evidence.
- [ ] Taking the plan makes build ownership and branch explicit; no implicit parentage inferred from similar prose or file names.
- [ ] A second worker cannot start a conflicting build under the same acknowledged work set without a new explicit decision.
- [ ] Surface wait reasons and collision links before deployment/review; preserve the three-ticket consolidation decision as Brian's.
- [ ] Cover independent tickets, coupled tickets, a wait result, restart, changed ownership and existing draft PRs.
- [ ] Choose and record whether grouping is a Tonight proposal field or a later workflow-owner decision before implementation.

## Evidence and open decision

[THE-4792 WAIT report](../ui-walkthrough.md), [monitor outcome](../evidence/2026-10-07/night-monitor.md). The grouping UX/authoring contract still needs triage; the agent's proposed security design is not approved here.

## Comments

2026-10-07 — Filed as an authored workflow improvement, not a daemon scheduler rule.
