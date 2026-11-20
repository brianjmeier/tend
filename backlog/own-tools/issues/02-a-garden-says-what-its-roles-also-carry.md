ID: OWN-02
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own tools](../spec.md)

# A garden says which tools its roles also carry

**Why**: A role's tools are a fixed list in its file. Putting a tool of your own on the Fixers of one garden means copying the Fixer.

**What**: A setting kept per garden: for a role, the tools it carries there beside its own. It is inherited down the gardens as other settings are, and it adds up. A Tendy in that role is admitted to those actions, is shown them, and runs those tools' listeners. A tool or role that does not exist is refused when the setting is written.

**How**: One function gives what a role carries in a garden, and admission, the listing shown to the agent and the listeners' units all ask it; none reads `role.tools` alone. The settings page shows it per role with the tools of both folders to pick from.

**Ref**: `packages/tend/src/admission.ts:33`, `apps/daemon/src/compose.ts:268`, `apps/daemon/src/compose.ts:452`, `apps/daemon/src/listeners/index.ts:119`, `apps/daemon/src/settings/index.ts:163`.

## Comments
