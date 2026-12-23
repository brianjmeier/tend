ID: ASK-4
Status: done
Landed: ba2b97bfa
Type: bug
Created: 2026-12-23
Project: asks

# A look at an address Tend will not open is refused

**Why**: An agent can show the person a look at a `javascript:`, `data:` or `file:`
address. Tend answers that it is shown and draws Open link, and the app then
refuses to open it. The agent believes the person saw it.

**What**: The tool refuses such an address and says which ones work. A look that is
already kept, or that comes from an older linked machine, shows its address as
text without Open link.

**How to verify**: show a look at each of the three: each is refused in words the agent can
act on. Load a kept one: it draws no Open link, and nothing opens it.
