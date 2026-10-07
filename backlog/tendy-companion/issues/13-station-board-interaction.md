# TENDY-13 — Prototype the station and board interaction contract

ID: TENDY-13
Status: ready-for-agent
Project: [TD-INTERACTION — Station and board interaction prototype](../projects/station-board-interaction/spec.md)
Type: prototype
Created: 2026-10-07
Spec: [Tendy program](../spec.md)

## Outcome and boundaries

Resolve how an authored station UI is viewed and edited when presented on a board, including the mobile editing path.

The linked project charter owns exclusions, ordered milestones and exact
module responsibility. This filing does not start application implementation.

## Acceptance

- [ ] The prototype is runnable and all normal controls are reachable at readable scale.
- [ ] Editing/scrolling never accidentally pans or draws; the toolbar names its mode and does not claim unsupported actions.
- [ ] A written contract resolves the mobile full-size editing path and identifies preservation invariants for the host.
- [ ] Evidence is explicitly prototype evidence; unresolved product choices keep the decision milestone open rather than masquerading as production approval.

## Comments

2026-10-07 — Filed as a scoped project on Brian’s request.

2026-10-07 — Brian: the prototype decides how station UI opens (overview with
an explicit full-size Open versus full size by default). Build the comparison,
then he picks from it; TENDY-08 waits on that pick.
