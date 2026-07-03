---
description: Create a PR from the current branch
---
Create a draft PR from the current branch.

## 1. Review state
```bash
git status
git diff --stat
git log --oneline -15
```

## 2. Commit if needed
If there are uncommitted changes, stage and commit them with a concise imperative message.

## 3. Push
```bash
git push -u origin $(git branch --show-current)
```

## 4. Detect stacked PRs
Use git history to determine whether the PR should target `main` or a parent branch.

## 5. Create draft PR
Use `gh pr create --draft`.
If `.github/pull_request_template.md` exists, follow it.
Otherwise structure the body with:
- Problem
- Reasoning
- Solution
- Example
- Architecture (optional)

## 6. Post-PR follow-up
After creating the PR:
- ask whether to run `/announce-pr`
- ask whether to start monitoring with `/loop 15m /pr-status`

## 7. Report
Return the PR URL and a short summary.
