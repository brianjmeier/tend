---
description: Scout, interview-plan, and critique an implementation plan without editing files
---

Create and review a plan for: $@

Use this read-only workflow:

1. Run `scout` to gather files, architecture, key patterns, uncertainty, and start-here guidance.
2. Run `planner` with the scout output. Planner must interview the user before producing the final plan.
3. Run `plan-reviewer` on the final plan.
4. Return the reviewed plan, required changes, and remaining open questions.

Do not implement anything.
