---
description: Browse open PRs, pick one, and review it deeply
---
Review open PRs in two phases.

## Phase 1: browse
Use `list_prs` with `state: "open"`.
Present a concise summary table with:
- PR number and title
- author
- branch
- size (`+additions/-deletions`)
- age
- draft status
- whether review is requested for you

If a branch contains `THE-XXXX`, use `linearis issues read THE-XXXX` to enrich the one-line summary when useful.

Ask the user which PR(s) to review. Do not auto-review everything.

## Phase 2: review
For each selected PR:
- use `pr_status` first
- use `pr_diff` to inspect the patch
- if comments matter for context, call `pr_status` again with `includeCommentDetails: true`

For small PRs, review directly.
For medium/large PRs, prefer the `subagent` tool if available:
- one agent for correctness
- one for architecture
- one for tests
- one for security
- one for performance
- for Theo PRs, one for glossary/ADR impact if the diff touches domain vocabulary, product taxonomy, auth/RLS access models, route scopes, or source-of-truth decisions

Then synthesize into:
- overall verdict
- blockers
- suggestions
- blind spots
- glossary/ADR impact for Theo PRs
- what is good

If the user wants the review submitted, use:
- `pr_comment` for specific line/file feedback
- `pr_review` for approve / request changes / review-summary submission

Never approve or request changes without the user's confirmation.
Focus on substance over style.
For Theo PRs, do not treat glossary or ADR comments as optional. They remain unresolved until implemented, explicitly deferred with a linked ticket, or explained as not applicable.
