ID: PLUG-22
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# The landing act takes the commit that was checked

**Why**: `upkeep.land` checks the Builder's head and then calls Tend's landing act, which lands the branch's head as it stands at that moment. A commit made between the check and the act lands unchecked. Raised four times: by the builder, by the independent reviewer, and by the automatic security pass on each of the two pushes that carry the tool. Recorded as known and left in FD-R542, since only the Builder itself can cause it and it holds a shell that can push.

**What**: The act lands exactly the commit its caller names, and refuses when the branch no longer stands there. Then a tool that checks before landing checks what lands.

**How**: A change to core (`tend.land`), so his to rule: the act takes a commit, or stays as it is and the gap stays written down. One act for a person's press and an agent's call, as now.

**How it is proved**: On the bench with real git: a commit added after the check is not on main, and the caller is told its branch moved.

- 3 Dec, 16:42: filed for his ruling. The lean is to build it when a second tool checks before landing; until then the gap is one sentence in `tests/own/README.md`.
