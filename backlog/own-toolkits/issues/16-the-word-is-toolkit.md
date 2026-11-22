ID: OWN-16
Status: needs-triage
Type: task
Created: 2026-11-21
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# The package is a toolkit, and a tool is what an agent calls

**Why**: "Tool" does two jobs. `defineTool` makes a package with tools, listeners, a supervisor and a store, while a role's `tools` list and the list shown to the agent mean single callables, as every other harness does. Brian, 21 November: "That are probably too powerful to be confused with simple tools like any other harness supports", and of "toolkit": "love it".

**What**: `defineTool` becomes `defineToolkit`, its `actions` become `tools`, and the folder `tools/` becomes `toolkits/`. No tool an agent sees changes its name. What a toolkit kept before is still read after.

**How**: Two blocks, NAME-1 and NAME-2 in the plan. It goes first, before your own folder exists, so nothing of yours is written against the old name.

**Ref**: `packages/tend/src/toolkit.ts:51`, `apps/daemon/src/registry/index.ts:58`, `apps/pack/src/index.ts`, `tooling/check-tree.ts`, `AGENTS.md`.

## Comments

- 2026-11-22: the SDK half (NAME-1) is built on `brian/toolkit-names`: `defineToolkit`, `tools`, and `tool.ts` / `toolkit.ts` / `role.ts` as modules of their own. The folder half (NAME-2, `tools/` to `toolkits/`) is not built.
- 2026-11-22: the folder half (NAME-2) is built: `toolkits/` at the root, and a code folder still named `tools/` is refused by name. `defineTool` for a tool declared on its own is NAME-3, ruled the same day and not built.
