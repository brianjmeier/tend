# NIGHT-WORKSETS — Coupled build ownership

ID: NIGHT-WORKSETS
Status: needs-triage
Primary ticket: NIGHT-07
Canonical source: main 26301a3e980b2bdddfd7bd233268c574a19d5c37

## Current evidence

THE-4560, THE-4792 and THE-4819 were described as one coupled auth change but
started separate first-stage workers. One draft exists while the other roots
wait on consolidation/security decisions. The
[monitor](../../evidence/2026-10-07/night-monitor.md) and
[WAIT walkthrough](../../ui-walkthrough.md) retain those facts. The grouping
authoring contract and security design are not approved by filing this project.

## Outcome

An explicitly authored related-work set preserves each Tonight item and its
specification evidence while naming one reviewed build owner and branch before
fanout. Ownership changes require an attributable decision.

## In scope

[NIGHT-07](../../issues/07-coordinate-coupled-builds-before-fanout.md) alone:
relation proposal, independent specification results, explicit combined
ownership/branch, collision prevention, changed ownership and restart proof.

## Out of scope

Inferring work sets from similar prose, shared files or implicit parentage;
core ticket/PR scheduling or capacity concepts; approving the recorded
three-ticket consolidation/security decision; redefining doubles. Decision
authority remains the existing NIGHT-12 mechanism and its human-only limits.

## Responsible modules

- [Authored Night/Tonight data](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/night.ts),
  [Day owner](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/station.ts)
  and [Day view](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/tend.view.tsx).
- [Workers station](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/station.ts),
  [controller](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/controller.ts)
  and [worker delegation](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/worker-delegation.ts).
  Responsibility is authored relation/admission, not a shared core role registry.

## Dependencies

M1 triage has no runtime prerequisite. M3's combined builder admission consumes
[NIGHT-12 M3](../double-decision-flow/spec.md#ordered-milestones), the authorized
user-impersonation decision receipt. It does not depend on the entire results,
diagnostics or new Tendy-policy projects.

## Ordered milestones

1. **M1 — Choose the contract (NIGHT-07).** Record whether grouping is a
   Tonight proposal field or a later workflow-owner decision, with identity,
   relation members and ownership-change semantics. Remain needs-triage until
   that choice is recorded.
2. **M2 — Reviewable work set.** Preserve original items, their separate specs,
   current draft links, collision/wait reasons and the proposed owner/branch.
3. **M3 — Single acknowledged build owner.** Take an authorized decision
   through the existing handoff; reject a conflicting second builder for that
   acknowledged set without a new explicit decision.
4. **M4 — Recovery and changed ownership.** Prove independent/coupled work,
   WAIT, existing drafts, restart and an explicit reassignment without losing
   per-ticket evidence or duplicating a build.

## Concrete done gate

The selected contract is documented. An isolated three-ticket fixture keeps
all original Tonight/spec/draft references, admits one acknowledged combined
owner/branch and refuses a conflicting second build. Restart preserves the
acknowledgement; a changed owner needs a new decision. Independent tickets
continue through their existing path. The real recorded security questions
remain unanswered by the fixture.

## Small first slice

Write the relation/admission decision record and compare the two canonical
placement options against the retained three-ticket example. Produce a
reviewable proposal before implementing a persistent grouping field.

## Open decisions

The Tonight-proposal versus later-owner placement, stable work-set identity,
ownership-change rules and collision surface require triage. The actual
three-ticket consolidation decision remains Brian's; this charter resolves
neither its security design nor its approval.

## Design and evidence references

[Canonical ticket](../../issues/07-coordinate-coupled-builds-before-fanout.md),
[recorded mapping](../../evidence/2026-10-07/night-monitor.md),
[Backlog project composition](../../../tendy-companion/design-system-2026-10-07/screens/14-backlog.html),
[Night work-set discussion](../../../tendy-companion/design-system-2026-10-07/screens/21-night-results.html).
Visuals are optional proposal references, not a functional or authority gate.
