---
description: Monitor and maintain open PRs; intended for use with /loop
---
Babysit my open PRs.

## Schedule guard
First check if this should run now:
```bash
date +%u
date +%H
```
- If Saturday/Sunday, skip.
- If outside 09:00-18:00, skip.

## Work
Find my open PRs with `list_prs` using:
- `state: "open"`
- `author: "me"`

For each PR:
- use `pr_status` first
- if there are unresolved comments or you need context, call `pr_status` again with `includeCommentDetails: true`
- if CI is failing, inspect, fix, run relevant local verification, and push
- if there are straightforward valid review comments, resolve them and reply with `pr_comment` using `inReplyToId`
- if a requested change would alter behavior or design intent, ask the user first
- if there are merge conflicts, resolve only straightforward ones; ask the user on logic/design conflicts

Rules:
- never force push
- never merge a PR
- do not use broader GitHub surfaces outside the PR tools
- ask the user before design-changing fixes
- understand context before making conflict resolutions

At the end, summarize PR by PR:
- what was wrong
- what you did
- what still needs attention
