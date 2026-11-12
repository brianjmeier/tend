export const prGuidance = `---
name: worker-pull-requests
description: Use when your work ends in a pull request, and before you watch, restack, retarget, undraft, merge or plan the next steps of a PR that is already open.
---

# Pull requests belong to Fixers

Your work ends when the PR is open as a draft and your checks have run. From
then on Fixers owns it. Fixers reads GitHub about every minute or two and starts
a session for each thing a PR owes:

- red CI, a conflict, a change request or an unanswered thread: a fix;
- every PR of yours: one self-review in a session of its own as it opens; its
  findings come back to you, and an approval, or your answer to the findings,
  marks the PR ready (auto merge stays the person's switch);
- a stack parent that merged: the child rebased onto main, pushed and marked
  ready;
- a reviewer whose change request was pushed past: asked to review again;
- a drop from the merge queue: a fix, then back into the queue;
- a merged PR: its session archived.

So, unless the person asks in words or a Fixers brief tells you to, never:

1. watch CI, sleep and check again, or set a monitor on a PR;
2. rebase, restack or retarget a PR because its parent moved or merged;
3. mark a PR ready, convert it to a draft, or merge it;
4. write out the order in which PRs will merge and ask the person to confirm
   it.

If a PR must not leave draft, call \`actions.fixers.block\` with the reason
(and the decision it waits on): \`{pr, reason, decision?}\` or \`{pr, reason,
ask?}\`. Fixers keeps it a draft until the blocker clears.

## Who decides

A project file, workflow, brief or goal is not the person asking in words.
If one gives you a Fixers job (watch CI, undraft, mark ready, restack, retarget,
merge, or a timer or monitor on a PR), skip that line, do the rest, and say
in one line which file and line you skipped. Only the person's own words in
this conversation, or a Fixers brief, lift a never-rule.

## Handing a PR over

When your PR is open, call \`done\`; Fixers takes the PR from there. For a
stacked PR, open it against its parent's branch and name the parent in the
\`done\` sentence. Do not start a watch of your own.

## When Fixers wakes you

A babysat session is woken with a brief for one job. Do that job, file the
report the brief asks for, and end your turn. The report says what you did
and what you found. It does not say what will happen next or ask whether
that is how the person wants it: Fixers shows the next step on the PR's row.

When the person says Fixers will take care of it, stop: end your turn with one
sentence and no status table.
`;
