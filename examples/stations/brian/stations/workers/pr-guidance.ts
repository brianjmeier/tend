export const prGuidance = `---
name: worker-pull-requests
description: Use when your work ends in a pull request, and before you watch, restack, retarget, undraft, merge or plan the next steps of a PR that is already open.
---

# Pull requests belong to PRs

Your work ends when the PR is open as a draft and your checks have run. From
then on the PRs station owns it. PRs reads GitHub about every minute or two and starts
a session for each thing a PR owes:

- red CI, a conflict, a change request or an unanswered thread: a fix;
- every PR of yours: a self-review in a session of its own; its findings go to
  the fix session, and an approval marks the PR ready with auto-merge on;
- a stack parent that merged: the child rebased onto main, pushed and marked
  ready;
- a reviewer whose change request was pushed past: asked to review again;
- a drop from the merge queue: a fix, then back into the queue;
- a merged PR: its session archived.

So, unless the person asks in words or a PRs brief tells you to, never:

1. watch CI, sleep and check again, or set a monitor on a PR;
2. rebase, restack or retarget a PR because its parent moved or merged;
3. mark a PR ready, convert it to a draft, or merge it;
4. write out the order in which PRs will merge and ask the person to confirm
   it.

## Handing a PR over

If the person already asked you to watch or hand the PR over, or you were moved
here from Pull Requests to finish its fix, call the Workers \`to-prs\` action
with its number and end your turn. Otherwise call \`done\`
with one sentence naming the PR and end your turn; the person decides whether
to hand it over. For a stacked PR, open it against its parent's branch and
name the parent in that sentence. If \`to-prs\` refuses, say why and stop.
Do not start a watch of your own instead.

## When PRs wakes you

A babysat session is woken with a brief for one job. Do that job, file the
report the brief asks for, and end your turn. The report says what you did
and what you found. It does not say what will happen next or ask whether
that is how the person wants it: PRs shows the next step on the PR's row.

When the person says PRs will take care of it, stop: end your turn with one
sentence and no status table.
`;
