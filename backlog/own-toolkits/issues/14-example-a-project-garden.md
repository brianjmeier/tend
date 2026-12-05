ID: OWN-14
Status: wontfix
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# Example: a project garden, from plan to babysit, as one toolkit

**Why**: The flow Brian's projects go through: plan, one agent per ticket, self-review, babysit. Built by agents it comes out a little different each time.

**What**: A role and one toolkit in the example folder. The toolkit's `start` starts a planner and hands it the part whose tool takes the approved plan with its tickets. That call starts one Builder per ticket, once each, through the review loop of OWN-04, so each is reviewed and the approved one babysits its pull request as a Fixer.

**How**: The toolkit holds no review code of its own: it calls `review-loop.start`. One test in a fake garden and one scenario on the real daemon over a fake world.

**Ref**: `tests/acceptance`, `roles/builder/index.ts:106`. Needs OWN-01 and OWN-04.

## Comments

- 2026-11-22: rewritten without the table and without outcomes, after Brian's rulings of that day.
- 2026-11-25: built, reviewed by an agent that did not build it, and on `main`. A plan is put up for your press first (the approval example, EX-6), as the plan and each ticket apart; the approved plan starts one reviewed Builder per ticket, and handed in again starts only what is missing. Its bookkeeping of claims goes when a handed start can be once (HAND-5). EX-4 in the plan.
- 2026-12-05: wontfix. Brian, 4 Dec: "the planner is really the gardener in fact. The gardener should be ok to plan as it has the bigger picture of the project. … the gardener forks itself into the builders. I'm not sure we gain more with a planner role." The flow is a Gardener that carries the review loop: once the person agrees the plan, it calls `review-loop.start` once per ticket, and each Builder starts as a fork of the Gardener's conversation. The toolkit, the planner role and the `project-garden` scenario are removed; with the toolkit as the caller, its Builders started from a brief, never a fork.
