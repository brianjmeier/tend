ID: PLUG-29
Status: needs-triage
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"

# A train edge's steps are admitted against its drawer's picks

**Why**: `pr.trainEdge` keeps up to four calls a Tendy names as an edge's steps (`toolkits/pr/tools/train.ts`, `stepsRefusal` in `toolkits/pr/train.ts`), to run when the first pull request merges. Nothing runs them yet. Since PLUG-27 a call made inside a toolkit's code carries `within` and is admitted without the role's picks. The day a pr listener runs `edge.steps` through `tend.call`, each step arrives with `within = "pr"` and skips the picks of the Tendy that drew the edge, so a Tendy could put a call its role does not pick into a step and have pr's code make it.

**What**: A step is the drawer's own call, kept for later. When the step runner runs one, the step is admitted against the drawer's picks (`within: null`, the drawer as the caller) and judged by Safety as the drawer, as if the drawer had made it then. A step the drawer's role no longer picks is refused in words naming the step and the role, and the edge says so.

**How**:
- The step runner hands each step to the host as the drawer's call with `within: null`, not through the listener's own `tend.call`.
- A test on the fake garden and the daemon bench: an edge whose step names a call the drawer's role does not pick is refused when the first pull request merges, and one it picks runs as the drawer.

**Ref**: review of PLUG-27 (dce6ca4d40), finding 3. Not reachable until something runs `edge.steps`.

## Comments

- 2026-12-09: filed from the PLUG-27 review; no code until a step runner exists.
