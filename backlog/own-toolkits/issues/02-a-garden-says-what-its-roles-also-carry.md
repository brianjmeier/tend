ID: OWN-02
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A garden says which toolkits its roles also carry

**Why**: A role's tools are a fixed list in its file. Putting a toolkit of your own on the Fixers of one garden means copying the Fixer.

**What**: A setting kept per garden: for a role, the toolkits it carries there beside what its file says. A role's file can also name whole toolkits it carries, since a toolkit may have listeners and no tool to pick. It is inherited down the gardens as other settings are, and it adds up. A Tendy in that role is admitted to those toolkits' tools, is shown them, and runs their listeners. A toolkit or role that does not exist is refused when the setting is written.

**How**: One function gives what a role carries in a garden, and admission, the listing shown to the agent and the listeners' units all ask it; none reads `role.tools` alone. The settings page shows it per role with the toolkits of both folders to pick from.

**Ref**: `packages/tend/src/admission.ts:33`, `apps/daemon/src/compose.ts:268`, `apps/daemon/src/compose.ts:452`, `apps/daemon/src/listeners/index.ts:119`, `apps/daemon/src/settings/index.ts:163`.

## Comments
- 2026-11-23: CARRY-1 and CARRY-2 are built: a role carries whole toolkits, a garden adds to what its roles carry with `roles.carry`, and one function (`holding`) answers what a Tendy holds. Left: CARRY-3, the picker on the settings page; until then the setting is a list written as JSON.
- 2026-11-23: CARRY-3 is built, reviewed by an agent that did not build it, fixed, and on `main`: a garden's settings show what each role carries there and why, and a toolkit is added to a role by picking both. What the page shows and what a Tendy is given come from one function. Demo owed.
