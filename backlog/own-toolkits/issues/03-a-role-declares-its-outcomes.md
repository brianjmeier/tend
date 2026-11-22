ID: OWN-03
Status: wontfix
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A role declares the outcomes it may leave

**Why**: An outcome is any text up to 40 characters. `changes wanted` is written in the Reviewer's brief and read by no code; the Fixer's `fixed` exists only in its skill. A flow that routes on outcomes cannot be checked against words nobody declared. This is the open question "what a required end state looks like".

**What**: A role lists the outcomes it may leave. `tendy.leaveResult` refuses any other, saying which are allowed. The refusal says which are allowed. The stock roles declare theirs.

**How**: A field on `RoleDeclaration`, checked in `leaveResult`. The Builder's "your turn ended with no result" letter moves from the Builder into the place every role gets it.

**Ref**: `packages/tend/src/declare.ts:84`, `packages/tend/src/tend.ts:165`, `roles/reviewer/outcomes.ts`, `roles/builder/index.ts:61`.

## Comments

- 2026-11-22: not built. Brian ruled that a Tendy's own tool call sets a loop's code off, with the verdict a fixed choice in the tool's input, so no code routes on an outcome's text and a closed list of them has no reader. The reminder for a turn that ended with nothing is kept, as HAND-4 in the plan, for a part that names the call it owes.
