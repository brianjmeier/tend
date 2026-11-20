ID: OWN-09
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own tools](../spec.md)

# A stacked pull request owes a rebase when its base moves

**Why**: Today a hand-written list says which agent to tell when a pull request merges or its head changes. The stack is already in the facts.

**What**: When a pull request's base is another pull request's head and that one merged or moved, `pr.owes` gives a rebase debt named for the base's head, once.

**How**: A debt beside `conflict:` in `owes`, from `baseRef` and `baseHead`.

**Ref**: `tools/pr/owes.ts:42`, `tools/github/facts.ts:91`.

## Comments
