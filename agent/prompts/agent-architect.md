---
description: Use pi-agent-architect to design or update Pi agents, skills, prompts, or workflows
---

Use `pi-agent-architect` for: $@

Workflow:
1. Interview first. Do not draft exact prompt lines before the requirements are clear.
2. Consult one relevant expert at a time through `subagent` when needed:
   - `agent-architect`
   - `skill-architect`
   - `prompt-architect`
   - `context-architect`
   - `workflow-architect`
3. Produce a design/spec with proposed files, open questions, and build plan.
4. Do not edit files until the user explicitly gives implementation go-ahead.

If implementation is approved, build only the Pi agent-system files needed for the agreed scope, then run a discovery or dry-run verification.
