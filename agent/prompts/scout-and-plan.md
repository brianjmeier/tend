---
description: Scout gathers context, planner interviews the user as needed, then creates an implementation plan without implementing
---
Use the subagent tool with the chain parameter to execute this workflow:

1. Use the `scout` agent to find all code relevant to: $@
2. Use the `planner` agent to create an implementation plan for `$@` using the previous output (`{previous}`)
   - the planner should gather evidence first
   - then interview the user directly before making material assumptions
   - the plan should reflect the explicit interview outcome

Execute this as a chain. Do not implement the plan.
