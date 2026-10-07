# TENDY-10 — Prove the board host beyond Today before converting stations

ID: TENDY-10
Status: needs-triage
Project: [TD-HOST — Generic live station views and portability](../projects/live-views-portability/spec.md)
Type: research
Created: 2026-10-06
Blocked by: TENDY-07, TENDY-08
Spec: [Tendy](../spec.md)

## Outcome

After one real Today interaction and mobile hosting work, bring an existing PR work-review surface and an unrelated plugin into the same generic host. Retain existing station UI until its replacement meets the contract.

## Acceptance

- No Day, PR, Worker or ticket meaning is inferred by core from arbitrary JSON.
- Existing source/action owners, machine attribution, permissions and lifecycle remain.
- The second and unrelated domains reuse the same closed binding/host without a new code path per workflow.
- Source updates, unavailable/recovery, drafts, actions, layout/undo and model outage are proven for each.
- A custom user's station/rules example is inspectable and portable through the same public SDK.

## Scope

This is a later platform proof, not a gate on preserving the inherited assistant. Station generation, team sharing and upstream MCP/tool promotion remain separate decisions.

## Comments

2026-10-06 — Filed in the agent onboarding handoff. No completion or deployment claim.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.

### 2026-10-07 — Views stay on station boards (Brian)

Portability moves views between station-owned boards. Placing a view on a
session or worker board is out of scope until Brian reopens it; see TENDY-05's
2026-10-07 comment.
