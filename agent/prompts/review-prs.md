---
description: Deep-review a list of PRs with parallel subagents for code quality, silent failures, and security
---
Deep-review PRs $@ using parallel specialized subagents.

## Setup

Copy the PR tools to your hooks directory (one-time):
```bash
cp brian-setup/pi/tools/pr-tools.sh ~/.claude/hooks/pr-tools.sh
cp brian-setup/pi/tools/pr-status.sh ~/.claude/hooks/pr-status.sh
chmod +x ~/.claude/hooks/pr-tools.sh ~/.claude/hooks/pr-status.sh
```

The global `~/.claude/settings.json` already allows `Bash(bash ~/.claude/hooks*)`.

## Prerequisites

This command requires `pr-tools.sh` at `~/.claude/hooks/pr-tools.sh` and `gh` CLI authenticated.
Use it via `bash ~/.claude/hooks/pr-tools.sh <command> [args...]`.

Available commands:
- `status <pr_number>` — CI, reviews, comments, conflicts
- `diff <pr_number> [--max-chars N]` — PR diff (default 50k chars)
- `review <pr_number> <approve|request_changes|comment> --body "text"` — submit review
- `comment <pr_number> --body "text" [--path file --line N]` — inline or general comment
- `review-details <pr_number>` — existing review threads

## Phase 1: Gather PR data

For each PR number in the input list, run in parallel:
1. `bash ~/.claude/hooks/pr-tools.sh status <pr_number>` — get CI, review state, comments
2. `bash ~/.claude/hooks/pr-tools.sh diff <pr_number> --max-chars 80000` — get the diff

If a diff fails (e.g., 300+ files), note this and instruct subagents to explore the branch files directly.

Present a summary table of all PRs:
| PR | Title | Status | Files | Size |
Then proceed to Phase 2.

## Phase 2: Launch review subagents

For **each PR**, launch **3 subagents in parallel** (all in background):

If a Theo monorepo PR touches domain vocabulary, product taxonomy, auth routing,
RLS/access models, route scopes, or source-of-truth decisions, launch a fourth
docs/architecture agent to check `docs/arch/domain-glossary.md` and ADR impact.

### Code Quality Agent
Use `pr-review-toolkit:code-reviewer` subagent type.
Prompt must include:
- PR title, number, and description context from Phase 1
- The full diff (or instructions to explore branch files if diff was too large)
- Focus areas: style violations, DRY, dead code, unclear logic, missing validation, type safety, test quality, naming conventions
- Request: report findings with file:line references, bullet points, ordered by severity

### Silent Failure Agent
Use `pr-review-toolkit:silent-failure-hunter` subagent type.
Prompt must include:
- PR title, number, and description context
- The full diff (or branch exploration instructions)
- Focus areas: swallowed exceptions, empty catch blocks, inappropriate fallbacks, missing error propagation, logging without action, promises without rejection handling, catch-all blocks that mask infrastructure errors vs application errors
- Request: report findings with file:line references, severity ratings (CRITICAL/HIGH/MEDIUM)

### Security Agent
Use a general-purpose agent.
Prompt must include:
- PR title, number, and description context
- The full diff (or branch exploration instructions)
- Focus areas: injection risks (SQL, command, XSS, prompt), SSRF, path traversal, auth/authz gaps, secret exposure, unsafe deserialization, missing input validation at boundaries
- Security principle: never use signed URLs for document access — use authed GCS SDK streaming instead. If a URL can be leaked, even if valid for 1 second, that's bad.
- Request: report findings with file:line references, focus only on security not style

All agents should use `mode: "bypassPermissions"` and `run_in_background: true`.

## Phase 3: Compile results

As each agent completes, summarize its key findings inline for the user.
Track completion in a table:

| PR | Code Quality | Silent Failures | Security |
|-----|:---:|:---:|:---:|
| #XXXX | done/running | done/running | done/running |

## Phase 4: Draft reviews

Once all agents for a PR are complete, compile a single review per PR that combines all three dimensions:
- **Verdict**: Approve / Approve with comments / Request changes
  - Use "Request changes" if any CRITICAL or unaddressed HIGH security finding
  - Use "Approve with comments" if only MEDIUM/LOW findings
  - Use "Approve" if clean
- **Summary**: 2-3 sentence overview
- **Findings**: grouped by dimension, ordered by severity
- **Glossary/ADR impact**: for Theo PRs, updated / required / not needed, with evidence
- **Footer**: `🤖 Review by Claude Code`

Present all draft reviews to the user for approval before posting.

## Phase 5: Post reviews

After user confirms, post each review using:
```bash
bash ~/.claude/hooks/pr-tools.sh review <pr_number> <approve|request_changes|comment> --body "review text"
```

Report the posted review URLs.

## Re-review workflow

When asked to check for updates on previously reviewed PRs:

1. **Fetch fresh status** for all PRs via `bash ~/.claude/hooks/pr-tools.sh status <pr_number>`
2. **Identify PRs with new activity** — look for:
   - New commits or force-pushes (commit SHA changed)
   - New review comments from other reviewers
   - Author replies to our comments
   - CI status changes
3. **For PRs with new pushes**: fetch the fresh diff and verify each original finding:
   - Was it addressed? How?
   - Was anything introduced by the fix that creates new issues?
   - Are there still unaddressed items from the original review?
4. **Do NOT rely solely on PR comments/replies** to determine if feedback was addressed. Authors may say "fixed" without actually fixing, or fix one thing while breaking another. Always verify against the actual diff.
5. **Assess blast radius** of the new changes:
   - Trivial fixes (renamed variable, added log line, updated comment) → review the diff directly, no agents needed
   - Moderate fixes (new try/catch wrapper, changed control flow, added validation) → review directly but flag if you're uncertain
   - Substantial rewrites (new functions, changed architecture, different error handling strategy, new files) → recommend spawning fresh review agents on the changed files. Report this to the user: "The fix for [item] introduced substantial new code — recommend re-running [code quality / silent failures / security] agents on [files]."
   - When in doubt, tell the user the blast radius and let them decide whether to spawn agents
6. **Post a re-review** for each PR with new pushes:
   - Approve if all critical/high items addressed
   - Update "changes requested" if items remain
   - Reference the specific commit that addressed each item
7. **Skip PRs with no new activity** — just report their current status

This workflow prevents:
- Approving based on "I fixed it" comments without verifying the code
- Missing regressions introduced by fix commits
- Losing track of which items were addressed across force-pushes
- Stale reviews blocking PRs that were actually fixed

## Rules

- Never approve or request changes without the user seeing the draft first
- Focus on substance over style — don't flag formatting unless it causes bugs
- When a diff is too large, have agents explore the actual branch files in the repo
- Include file:line references in all findings
- Keep review bodies concise — save the detailed analysis for the conversation
- For Theo PRs, review comments requesting glossary, ADR, or architecture-doc updates remain actionable until implemented, explicitly deferred with a linked ticket, or explained as not applicable
