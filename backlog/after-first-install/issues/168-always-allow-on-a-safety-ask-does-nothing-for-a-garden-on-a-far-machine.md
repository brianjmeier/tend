ID: AFTER-168
Status: doing
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Always allow on a Safety ask does nothing for a garden on a far machine

**Why**: 1 Dec (FD-R333), installed 0.1.25. His words: "always allow also does not work, check with computer use". Seen at 10:54 on an ask of a Builder that runs on the far machine: the press leaves a toast, cut and gone in five seconds, that a setting "is chosen for" an id "on the machine that hosts it, and this daemon does not". The ask stays open, no decision is kept, the call stays refused.

**What**: "Always allow" keeps his decision and lets the call run once, on whichever machine the Tendy runs. When Home's machine cannot be reached the answer says so and that "Allow once" still works. A refused answer is shown on the ask itself, whole, until the next press, and names Home as Home, never an id.

**How**: Branch `brian/safety-old-rules`, part D. The gate that answers the ask is the far machine's; it writes the decision into Home's settings itself (`apps/daemon/src/compose.ts`, `alwaysAllowing`) and a daemon refuses to write a setting of a garden it does not host (`apps/daemon/src/settings/index.ts`, `writtenAt`). The write is carried to the machine that hosts Home over the link the machines already hold. A test with two daemons: refused on the far one, Always allow, the decision is in Home's settings and the far gate's next judgment of the same call is allow. Also tested: Always allow of a program's read of a file under the home folder, which `alwaysAnswer` may refuse as a pattern.
