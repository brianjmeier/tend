ID: OWN-06
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# "Save this" turns a session into a toolkit with a test

**Why**: On 20 November an agent was told "let's turn this situation into a skill" and wrote six steps of prose. The trigger in it still depends on an agent noticing.

**What**: A skill for the Builder: from a session, write a toolkit in the person's folder and a test that replays the situation in a fake garden. It says what stays a skill (the part that needs reading) and what becomes a listener, a supervisor or a tool.

**How**: A skill on the Builder role, with the four examples as its worked cases. `tend/testing` has to be importable from the person's folder.

**Ref**: `packages/tend/src/testing/index.ts`, `roles/builder/index.ts`. Needs OWN-01 and the examples.

## Comments

- 2026-11-25: stage one is built and on `main`: a toolkit in your folder type-checks and runs its test against the SDK the installed app carries, with nothing else installed. The skill on the Builder is stage two, not started. SAVE-1 in the plan.
- 2026-11-25: stage two is built and on `main`: the Builder's skill "saving", `saving.where`, `board.component`, and the examples carried by the app. Not yet tried with a real program. SAVE-1 in the plan.
