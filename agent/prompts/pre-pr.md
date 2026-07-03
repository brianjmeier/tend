---
description: Run a concise pre-PR checklist
---
Run a concise pre-PR check for the current branch.

Checklist:
1. Inspect `git status` and summarize pending changes.
2. Compare the branch against the default base branch and summarize the diff.
3. Identify the most relevant verification steps (tests, lint, typecheck, build) and run only what is appropriate.
4. Flag blockers, risky changes, debug leftovers, missing docs, or follow-up work.
5. Propose a short PR title and a concise PR summary.

Be concise and practical. Call out blockers first.
