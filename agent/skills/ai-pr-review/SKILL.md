---
name: ai-pr-review
description: "AI-native pull request review orchestration with specialist subagents, verifier and blind-spot passes, and structured comment categories. Use for `/review-open-prs` or any substantial PR review."
---

# AI PR Review

> Run pull request reviews as a structured multi-agent system: parallel discovery, verifier confirmation, blind-spot sweep, then synthesis into a human review draft.

## When to Use This Skill

Use this skill when:

- Reviewing open pull requests
- Running a deep review on a selected PR
- You want AI subagents to inspect different risk areas in parallel
- You need strong false-positive control before drafting teammate-facing review comments

## Core Model

Treat PR review as a pipeline, not a single model response:

1. Intake and routing
2. Parallel specialist analysis
3. Verifier confirmation
4. Blind-spot sweep
5. Synthesis into draft review comments

The key rule is to separate **finding generation** from **finding publication**.

- Specialist agents are allowed to speculate.
- The verifier decides whether a claimed bug is confirmed, uncertain, or false positive.
- Only verified issues may be published as blockers.

## Subagent Execution Rules

The orchestrator runs in the main session. Every named review role below must be launched as an actual `Task` subagent, not simulated as an internal thinking pass.

Use these `Task` agent types:

- **Intake/router**: `explore` when the main job is mapping changed areas, locating relevant files, or tracing repository context
- **Correctness, architecture, test coverage, security, performance**: `subagent`
- **Bug verifier**: `subagent`
- **Blind-spot agent**: `subagent`
- **Synthesizer**: `subagent` if you want the draft assembled separately; otherwise the main orchestrator may synthesize directly after collecting all subagent outputs

Execution requirements:

- Launch independent specialist subagents in parallel with `Task`
- Give each subagent a single focused responsibility
- Require each subagent to return exactly one final message to the orchestrator
- Give each subagent the PR number, title, body, linked-ticket context, PR worktree path, base ref, changed file list, focused diff commands, and any repo-specific review instructions it needs
- Use a **fresh** subagent for blind-spot review; do not pass prior findings into that prompt
- Use a **fresh** verifier subagent that receives only the candidate findings plus the underlying PR context needed to confirm or reject them
- If a PR is large, the router may recommend chunking; if chunked, each specialist subagent must still return one consolidated result for its assigned slice or scope

## Suggested Task Calls

Use these patterns explicitly:

```text
Task(description="Route PR review", subagent_type="explore", prompt="Map the PR's changed areas, risk areas, and special checks...")
```

```text
Task(description="Correctness review", subagent_type="subagent", prompt="Review this PR for correctness issues only... Return JSON...")
Task(description="Architecture review", subagent_type="subagent", prompt="Review this PR for architecture and design issues only... Return JSON...")
Task(description="Test review", subagent_type="subagent", prompt="Review this PR for test coverage adequacy only... Return JSON...")
Task(description="Security review", subagent_type="subagent", prompt="Review this PR for security issues only... Return JSON...")
Task(description="Performance review", subagent_type="subagent", prompt="Review this PR for performance issues only... Return JSON...")
```

```text
Task(description="Verify findings", subagent_type="subagent", prompt="Verify each candidate bug from the specialist agents against the actual PR context... Return JSON...")
Task(description="Blind spot review", subagent_type="subagent", prompt="Read this PR fresh without prior findings and identify anything important that may have been missed... Return JSON...")
```

```text
Task(description="Synthesize PR review", subagent_type="subagent", prompt="Combine the verified findings and blind-spot results into a teammate-facing draft using [blocker] [concern] [suggestion] [praise]...")
```

## Non-Negotiables

- Never publish a blocker unless the verifier confirms it.
- Always review against the linked ticket when one exists.
- Always check for missing migrations, env/config updates, backward compatibility issues, and cross-file breakage.
- Do not flood the author with low-value comments.
- Draft the review and ask before submitting.
- Clean up any managed PR worktree after the review is complete with `bash ~/.config/opencode/scripts/pr-tools.sh worktree remove <number>`. If cleanup is blocked by local changes, report the path instead of force-removing.

## Review Categories

Use these public comment categories:

- `[blocker]` — verified correctness, security, regression, migration, or contract issue
- `[concern]` — meaningful risk or design concern that needs discussion but is not verifier-confirmed blocker material
- `[suggestion]` — non-blocking improvement or simplification
- `[praise]` — specific, high-signal positive feedback

Avoid public `nit` comments unless explicitly requested. Fold minor polish into `[suggestion]` or omit it.

Keep these internal-only states:

- `needs_more_context`
- `duplicate`
- `false_positive`

## PR Size Routing

Use PR size to choose review depth:

- `S` `<50 changed lines`: one general review pass plus verifier
- `M` `50-300`: full multi-agent review
- `L` `300-1000`: full multi-agent review, chunk by subsystem if needed
- `XL` `>1000`: full multi-agent review plus explicit reviewability-risk check; recommend splitting if the PR is too broad to review confidently

## Phase 1: Intake and Router

Before launching specialists, gather:

- PR metadata: number, title, body, author, base/head branch, draft state
- Linked Linear ticket and comments if the branch or PR references one
- Local PR worktree path created with `bash ~/.config/opencode/scripts/pr-tools.sh worktree <number>`; reviewing pulled code is preferred over raw diff-only review
- Base ref, changed file list, and focused diff commands from the worktree (`git -C <path> diff --name-only origin/<base>...HEAD`, `git -C <path> diff origin/<base>...HEAD -- <file>`)
- Any generated PR status bundle if your workflow has one
- High-level repository instructions relevant to the touched areas

Router responsibilities:

- Infer the primary change areas from file paths and PR description
- Flag stacked PRs and unusual base branches
- Decide whether the PR needs chunking by subsystem or file family
- Note special checks to include, such as DB migration validation or env/config drift

The router should be launched as a `Task(..., subagent_type="explore")` call when file discovery or codebase exploration is needed.

## Phase 2: Specialist Agents

For `M/L/XL` PRs, launch these agents in parallel as `Task(..., subagent_type="subagent")` calls:

1. **Correctness agent**
   - Logic bugs, control flow errors, null handling, race conditions, edge cases, broken assumptions
2. **Architecture agent**
   - Wrong abstraction, unnecessary complexity, inconsistent patterns, boundary violations, poor separation of concerns
3. **Test coverage agent**
   - Missing tests, weak regression protection, missing error-path coverage, suspicious test design
4. **Security agent**
   - Auth/authz, unsafe inputs, secrets, injection, file access, OWASP-style risk patterns
5. **Performance agent**
   - N+1s, expensive loops, overfetching, large payload churn, hot-path regressions, unnecessary client rerenders

If the diff warrants it, add focused checks:

- For `pred-eng` semantic/runtime invalidation changes, use `versioning-impact-analysis`
- For ambiguous test coverage, use `test-coverage-analysis`

### Specialist Output Contract

Each specialist should return a structured result in this shape:

```json
{
  "verdict": "clean | minor | concern | blocker",
  "findings": [
    {
      "title": "string",
      "candidate_category": "blocker | concern | suggestion",
      "confidence": "low | medium | high",
      "file": "path/to/file.ts",
      "lines": "12-34",
      "why_it_matters": "string",
      "evidence": "string",
      "suggested_fix": "string"
    }
  ],
  "praise": [
    {
      "file": "path/to/file.ts",
      "lines": "12-34",
      "reason": "string"
    }
  ],
  "gaps": ["what this agent could not confidently verify"]
}
```

If possible, have each specialist return valid JSON only so the verifier and synthesizer can consume outputs deterministically.

## Phase 3: Verifier and Blind Spot

After specialist analysis, launch these as fresh parallel `Task(..., subagent_type="subagent")` calls:

### 6. Bug verifier agent

Input: every bug-like or blocker-like finding from specialists.

Tasks:

- Re-read the actual code and diff context
- Check whether surrounding logic already handles the claimed case
- Confirm whether the issue is real, uncertain, or false positive
- Downgrade speculative blockers to concerns where needed

Verifier output:

```json
{
  "confirmed": [],
  "needs_discussion": [],
  "rejected": []
}
```

### 7. Blind-spot agent

This agent must read the PR fresh without seeing prior findings.

Focus on:

- Cross-file interactions
- Backwards compatibility
- Missing migrations or follow-up config changes
- Behavior changes that are easy to miss when reviewing hunk-by-hunk
- Gaps between the linked ticket and the actual implementation

## Phase 4: Synthesis

Only the synthesizer drafts teammate-facing review output.

The synthesizer may run either:

- as a final `Task(..., subagent_type="subagent")` call, or
- in the main orchestrator after all subagent outputs are collected

For `/review-open-prs`, prefer the synthesizer as a `subagent` so the orchestration stays explicit end-to-end.

The synthesizer should:

- Deduplicate overlapping findings
- Promote only verifier-confirmed issues to `[blocker]`
- Convert important but uncertain items to `[concern]`
- Batch low-value improvements into summary-level `[suggestion]` items instead of noisy line comments
- Keep `[praise]` sparse and specific

## Final Review Draft Shape

Use this structure when presenting the draft to the user:

```markdown
## Overall Verdict

Approve | Minor comments | Needs discussion | Request changes

## [blocker]

- Confirmed issues only. If none, say `None`.

## [concern]

- Significant risks or discussion items that are not confirmed blockers.

## [suggestion]

- Non-blocking improvements worth making.

## [praise]

- Specific things the author did well.
```

## Posting Contract

When drafting a review for submission, prefer a validated review package over raw inline comment JSON.

Use the `pr-tools` tool (not bash): `pr-tools({ command: "review <number> <comment|request_changes|approve> --review-package <path>" })`.

Preferred review package shape:

```json
{
  "summary_body": "## Overall Verdict\n\nNeeds discussion\n\n## [blocker]\n\n- None\n\n## [concern]\n\n- ...",
  "inline_comments": [
    {
      "path": "apps/pred-eng/src/foo.ts",
      "line": 123,
      "side": "RIGHT",
      "category": "blocker",
      "verified": true,
      "message": "This can reuse stale checkpoint data when ..."
    },
    {
      "path": "apps/dashboard/lib/bar.ts",
      "line": 48,
      "category": "concern",
      "message": "This changes routing precedence and may break multi-org fallback behavior."
    }
  ]
}
```

Package rules enforced by `pr-tools`:

- `summary_body` is optional if there are inline comments, but the package cannot be empty
- `inline_comments` must be an array
- valid categories are only `blocker`, `concern`, `suggestion`, `praise`
- every inline comment must include `path`, `category`, and `message`
- `line` is optional; omit it for file-level comments
- `blocker` comments must set `verified: true`
- `approve` cannot be used if the package contains blocker comments
- default maximum inline comments is `8` unless overridden with `--max-comments`

Recommended submission flow:

1. Build `/tmp/review-package.json`
2. Validate and preview it:

   ```
   pr-tools({ command: "review <number> comment --review-package /tmp/review-package.json --dry-run" })
   ```

3. Show the preview to the user
4. Only after confirmation, submit the real review:

   ```
   pr-tools({ command: "review <number> comment --review-package /tmp/review-package.json" })
   ```

Use raw `--comments-file` only for backward compatibility or hand-authored low-level payloads.

## Publication Rules

- Inline comments should be reserved for blockers and concrete concerns tied to exact code.
- Summary comments should carry broader concerns, grouped suggestions, and praise.
- If an `XL` PR is too broad to review confidently, say so explicitly and recommend splitting it.
- Never approve or request changes without the user's confirmation.

## Review Heuristics

- Prefer high-signal findings over exhaustive commentary.
- If a finding depends on hidden runtime context you do not have, publish it as `[concern]` or keep it internal.
- If the PR changes domain concepts or public contracts, check whether docs, ADRs, or glossary updates are required.
- If the branch references a Linear ticket, verify the implementation matches the ticket's stated intent.
