ID: OWN-10
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own tools](../spec.md)

# You are told once when a pull request reaches its bar

**Why**: An agent is woken to pass on that a pull request may merge. No agent turn is needed for that.

**What**: When every merge rule and gate holds at a head, the person is told once for that head, with the link.

**How**: A listener on the `pr` tool over `pr.gates`, keyed by head.

**Ref**: `tools/pr/index.ts:86`, `tools/pr/rules.ts`.

## Comments
