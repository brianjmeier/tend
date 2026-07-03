---
description: Draft a Slack-formatted PR announcement for the current branch
---
Draft a concise Slack-formatted PR announcement for the current branch.

Use CLI only. Do not post automatically.

## Gather PR details
```bash
gh pr view --json url,title,body,number,headRefName
```
If no PR exists for the current branch, stop.

Detect a Linear ticket from the branch name or PR body (for example `THE-123`). If present, use `linearis issues read THE-123` to get the title.

## Format
Use this template:

```text
:pr-alert: <ticket-or-pr-context> <pr-url|PR Title>

• bullet 1
• bullet 2
• bullet 3
```

Rules:
- 2-4 bullets
- scannable, casual, concise
- no wall of text
- no "reviews welcome"

## Delivery
Show the drafted message.
If `pbcopy` is available, ask whether to copy it to the clipboard.
