ID: OWN-10
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# You are told once when a pull request reaches its bar

**Why**: An agent is woken to pass on that a pull request may merge. No agent turn is needed for that.

**What**: When every merge rule and gate holds at a head, the person is told once for that head, with the link.

**How**: A listener on the `pr` toolkit over `pr.gates`, keyed by head.

**Ref**: `toolkits/pr/index.ts:86`, `toolkits/pr/rules.ts`.

## Comments

- 2026-11-22: built as PR-5, as a "May merge" list on the Fixer's board; an ask cannot carry a line that needs no answer.
