ID: OWN-14
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# Example: a project garden, from plan to babysit, as one table

**Why**: The flow Brian's projects go through: plan, one agent per ticket, self-review, babysit. Built by agents it comes out a little different each time.

**What**: Roles and one toolkit in the example folder. A planner leaves `plan-approved` with its tickets; one Builder per ticket is started, once each; a Builder that leaves `built` gets a Reviewer beside it; `changes-wanted` goes back to that Builder; on `approved` the Builder takes the Fixer's role.

**How**: Written with the table of OWN-04, as one toolkit the garden's root carries. It uses the stock Builder, which is a plain stage since the ruling of 21 November, and carries the review loop of the example folder unchanged for the review of each Builder. One test in a fake garden and one scenario on the real daemon over a fake world.

**Ref**: `tests/acceptance`, `roles/builder/index.ts:106`. Needs OWN-01, OWN-03 and OWN-04.

## Comments
