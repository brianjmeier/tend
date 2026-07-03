---
description: Read-only PR status check for the current branch or a specific PR
---
Check PR status read-only. Do not push, comment, or modify anything.

If an argument is provided, treat it as the PR number or branch hint. Otherwise use the current branch's PR.

Use the `pr_status` tool.
- If the argument looks like a number, pass it as `prNumber`
- Otherwise pass it as `branch`
- If there is no argument, let the tool resolve the current branch's PR

Output:
- PR number/title/url
- draft or ready
- CI summary
- review status summary
- merge/conflict status
- concise "needs attention" list

If there are issues, summarize what action would be needed but do not take action.
