---
name: babysit-prs
description: Monitor and maintain authored PRs until green. Use when the user asks for /babysit-prs, babysit PRs, PR babysitting, or looped PR maintenance.
license: MIT
compatibility: codex
---

# Babysit PRs

Monitor authored PRs and work each one toward green status: rebased, one commit, addressed threads resolved, CI green, and CodeRabbit approved.

Use the shared PR tool shim as the source of truth for PR discovery, stack order, conflicts, CI, unresolved threads, and post-push activity:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh <command> [args...]
```

## When To Use

- The user asks for `/babysit-prs`, `babysit PRs`, `monitor my PRs`, or `keep PRs green`.
- The user wants authored PRs maintained through CI and review feedback.
- The workflow is being run repeatedly or from a loop.

## Goals Per PR

Loop until all are met:

1. **Rebase onto base first**: before any squash/reset, fetch and rebase onto the correct base ref so the branch is current.
2. **One commit on top of base**: after the rebase, squash all commits into one. For stacked PRs, squash only own commits on top of the stacked base.
3. **Resolve addressed threads**: inspect unresolved threads and recent review activity, then resolve only threads that were actually addressed.
4. **CI green**: run relevant local validation after every push. In the Theo monorepo, prefer `bun run check-types` and `bunx turbo run lint` unless the repo gives more specific commands.
5. **CodeRabbit approved**: wait about 2 minutes after push, check PR state, fix new valid external findings, amend, and push again until approved.

## Phase 1: Discover PRs

If PR numbers were passed by the user, use them. Otherwise scan authored open PRs:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh portfolio --author me --limit 20
```

Use the portfolio output to get the open PR set. Ignore Brian's own comments/reviews unless they contain explicit instructions from the user.

## Phase 2: Check Stacking

Use the stack tree from portfolio:

- Stacks are inferred from commit ancestry between PR branches, not PR base branches.
- Process stacked PRs in order: base first, then dependent.
- Independent root PRs can run in parallel if Codex supports safe parallel delegation; otherwise process one at a time.
- If a specific PR number is passed, still consult portfolio to see whether it depends on another open PR.

## Phase 3: Work Each PR

For each PR, follow this loop:

1. Inspect status:
   ```bash
   bash ~/.config/opencode/scripts/pr-tools.sh status <number>
   bash ~/.config/opencode/scripts/pr-tools.sh review-details <number>
   ```
2. Rebase first:
   ```bash
   git fetch origin
   git rebase <base-ref>
   ```
3. Squash to one commit on top of the correct base ref:
   ```bash
   git reset --soft <base-ref>
   git commit -m "<title> (<ticket>)"
   ```
4. Push with `--force-with-lease` only.
5. Run validation, fix failures, amend, and push again as needed.
6. Re-check status after every push:
   ```bash
   bash ~/.config/opencode/scripts/pr-tools.sh status <number>
   ```
7. Check for post-push activity:
   ```bash
   bash ~/.config/opencode/scripts/pr-tools.sh changed <number> --since <latest-push-timestamp>
   ```
8. If CodeRabbit is not approved or there are new valid external findings, read them, fix, amend, push, and repeat.

## Rules

- Use `--force-with-lease` only. Never use `--force`.
- Never merge the PR.
- Never alter the PR base branch; stacked PRs should keep their stacked base.
- Resolve only threads that have actually been addressed.
- Ask before design-changing fixes or conflict resolutions that affect behavior.
- If the PR tool lacks a needed GitHub operation, prefer extending the shared PR tool instead of adding one-off direct GitHub calls.
- `luchiniatwork` `CHANGES_REQUESTED` requires human re-review; flag it but do not treat it as a fixable automation blocker.

## Report

For each PR, summarize:

- PR number and title.
- Stack position: root or child of which PR.
- Goals met: rebase, squash, threads, CI, CodeRabbit.
- Latest external activity since last push.
- Any blockers or human re-review needed.
