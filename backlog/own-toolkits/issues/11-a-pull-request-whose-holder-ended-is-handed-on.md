ID: OWN-11
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A pull request whose holder ended is handed on, and the letter carries what the agent would fetch

**Why**: A check fails after the Tendy that opened the pull request has ended, and nobody is told. And each letter costs the agent a turn to find the head, the link and the log.

**What**: When a Tendy that holds an open pull request ends, one Fixer is started for it, once per pull request. The letter about a debt carries the head, the link and, for a failing check, its last lines.

**How**: The toolkit's `ended` hook and `startOnce`. `pr.logs` already gives a failing check's last 200 lines.

**Ref**: `packages/tend/src/declare.ts:137`, `toolkits/pr/index.ts:71`, `roles/fixer/index.ts:67`.

## Comments

- 2026-11-22: the fuller letter is built (PR-6). The start of a Fixer for a holder that ended is still to build.
