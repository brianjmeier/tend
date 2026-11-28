ID: PLUG-09
Status: needs-triage
Type: task
Created: 2026-11-28
Project: upkeep
Spec: [Sharing toolkits as plugins](../plan.md)

# A change to the shape of the toolkit interface forces a raise of its number

**Why**: The interface number a plugin's `writtenFor` is checked against is pinned by the names the SDK exports at run time only. A change to the shape of `defineToolkit`, `defineRole` or `tend.*` changes no name, so the number stays and a plugin written for the old shape loads against the new one.

**What**: The pin covers the shapes of what the SDK exports, not only their names, so changing one fails the check until the number is raised.

**How it is proved**: Changing the input of one `tend.*` call, with the number left as it is, fails the version test.

**Ref**: `packages/tend/src/version.ts`, `packages/tend/src/sdk.signature.ts`, `packages/tend/src/version.test.ts`.

## Comments
