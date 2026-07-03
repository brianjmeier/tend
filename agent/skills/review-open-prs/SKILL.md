---
name: review-open-prs
description: Browse open PRs, ask the user to choose one or more, then perform a deep PR review. Use when the user asks for /review-open-prs, review open PRs, browse PRs to review, or deep-review an open PR.
license: MIT
compatibility: codex
---

# Review Open PRs

Browse open PRs, ask the user which PRs to review, then perform a deep review with verifier and blind-spot passes before posting anything.

Use the shared PR tool shim for repeatable PR workflows:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh <command> [args...]
```

## Critical Rules

- Ask the user which PR(s) to review. Do not auto-review all PRs.
- Never submit a review, approval, request-changes review, or public comment without user confirmation.
- Focus on substantive correctness, risk, behavior, tests, security, and performance. Avoid style-only nits.
- Be respectful. These reviews go to teammates.
- If the PR is too large to review effectively, recommend splitting it.

## Phase 1: Browse And Choose

Use `scan`, not `portfolio`:

- `scan` writes a persistent `/tmp/pr-scan` bundle that later passes can read.
- `portfolio` is for authored-PR monitoring and stack/blocker triage.

Scan open PRs authored by others:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh scan --author others --limit 30
```

Read `/tmp/pr-scan/index.md` for the summary table.

Present a concise table. For each PR show:

- **#number**: title and author.
- **Size**: additions/deletions, categorized as **S** (<50 lines), **M** (50-300), **L** (300-1000), **XL** (>1000).
- **Age**: how long since opened, flag if older than 3 days.
- **Draft?**: yes/no.
- **Review requested from me?**: yes/no if discoverable from metadata.
- **1-line summary**: infer from title and branch name.

If a branch contains `THE-XXXX`, fetch the Linear ticket title when Linear tools are available and use that to improve the summary.

Ask: "Which PR(s) would you like to review?"

Wait for the user's choice before proceeding.

## Phase 2: Review Selected PRs

For each selected PR, read its saved status and create or update a managed local worktree:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh worktree <number>
```

Read `/tmp/pr-scan/pr-<number>.md` if present. Use the returned `Path:` as the review root and inspect pulled code directly instead of relying only on raw diff text.

Use these commands for changed-file and hunk context:

```bash
git -C <worktree-path> diff --name-only origin/<base>...HEAD
git -C <worktree-path> diff --stat origin/<base>...HEAD
git -C <worktree-path> diff origin/<base>...HEAD -- <path>
```

### Small PRs (S: <50 lines)

Review directly with:

1. One general review pass.
2. One verifier pass.

Keep findings concise.

### Medium And Large PRs (M/L/XL: 50+ lines)

Use available Codex delegation/subagents if present. If not, perform the passes yourself as separate sections:

1. **Correctness**: logic errors, off-by-one, missing error handling, race conditions, null safety.
2. **Architecture**: simpler alternatives, separation of concerns, consistency with existing patterns.
3. **Test coverage**: happy path, edge cases, error cases, untested critical paths.
4. **Security**: input validation, auth checks, secrets exposure, SQL injection, XSS, OWASP top 10.
5. **Performance**: N+1 queries, unnecessary re-renders, missing indexes, expensive hot paths.

Each pass should return structured findings with file:line references, evidence, concrete fixes, and confidence/context gaps.

## Phase 3: Verify And Fill Gaps

After the specialist passes, perform two fresh passes:

1. **Bug verifier**: double-check every blocker/bug candidate against actual code. Mark each as confirmed, likely, uncertain, or false positive. Only confirmed findings may become `[blocker]`.
2. **Blind spot pass**: read the PR worktree fresh and look for cross-file interactions, missing migrations, env/config changes, backwards compatibility issues, and subtle behavior changes.

Do not skip verifier or blind-spot passes for M/L/XL PRs.

## Phase 4: Synthesize

Create a review draft and, when there are inline findings, a review package JSON compatible with the shared PR tool.

Use these public categories:

- `[blocker]`: confirmed bugs from verifier.
- `[concern]`: meaningful risks or discussion items that are not verified blockers.
- `[suggestion]`: improvements worth making but not blocking.
- `[praise]`: genuine positive feedback.

The draft should include:

- Overall verdict: approve, minor comments, needs discussion, or request changes.
- Findings grouped by category.
- Blind spots found by the blind-spot pass.
- Genuine praise.

## Phase 5: Preview And Post Only After Confirmation

Preview the review package first:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh review <number> comment --review-package /tmp/review-package.json --dry-run
```

Show the user the draft and ask before submitting.

After explicit confirmation, submit with:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh review <number> comment --review-package /tmp/review-package.json
```

Never approve or request changes without explicit user confirmation.

## Phase 6: Cleanup

After the review is complete and any requested posting is done, remove the managed worktree:

```bash
bash ~/.config/opencode/scripts/pr-tools.sh worktree remove <number>
```

If the worktree has local changes, report that cleanup was blocked and include the worktree path. Do not force-remove it unless the user explicitly asks.
