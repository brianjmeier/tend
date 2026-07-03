# Global Instructions - Brian's Codex CLI Configuration

## Coding Guidelines

**At the start of every session**, apply these four core principles:
1. **Think before coding** - understand the problem before writing code
2. **Simplicity first** - choose the simplest approach that works
3. **Surgical changes** - make minimal, targeted edits
4. **Goal-driven execution** - stay focused on what was asked

## Workflow

### Plan Before Building
- For ANY non-trivial task (3+ steps or architectural decisions), outline a plan first
- If something goes sideways, STOP and re-plan -- don't keep pushing

### Verification Before Done
- Never mark a task complete without proving it works
- Run tests, check logs, demonstrate correctness
- Ask yourself: "Would a staff engineer approve this?"

### Autonomous Bug Fixing
- When given a bug report: just fix it. Don't ask for hand-holding.
- Point at logs, errors, failing tests -- then resolve them

### Failing Tests Are Your Problem
- If a test fails on our branch, fix it. Do not dismiss it as "preexisting."
- It does not matter whether a failure existed before our changes -- if it blocks the PR, it's our responsibility now.
- Never skip, ignore, or deprioritize a test failure because you think you didn't cause it.

## Version Control (git)

- Never force push.
- Never use `git reset --hard` unless explicitly requested.
- Check `git log` before committing to match the repo's commit style.
- Default to Conventional Commits: `feat(scope):`, `fix(scope):`, `docs:`, `refactor:`, `test:`, `chore:`
- Pull before pushing. Target the correct base branch for PRs.

## Review Feedback Triage

Treat bot/human review comments as hypotheses, not ground truth:

- Verify each finding against current branch code before changing anything
- Categorize into:
  - **Fix now**: clear correctness bug or regression risk
  - **Discuss first**: behavior/semantics change, product decision, conflicting guidance
  - **Skip**: stale/inapplicable suggestion or conflicts with repo conventions
- If a suggestion changes established behavior, confirm intent before applying

### Theo Glossary And ADR Guardrail

For Theo monorepo work, treat `docs/arch/domain-glossary.md` and ADRs as merge-relevant artifacts, not optional documentation.

- If code touches domain vocabulary, product IDs, processing types, workspaces, organizations, roles, auth access, RLS/access models, route scopes, or pipeline taxonomy, read `docs/arch/domain-glossary.md` and update it when concepts are introduced, renamed, or re-scoped.
- If code changes a source of truth, routing/authorization boundary, public API, product taxonomy, persistence model, or other architecture decision, check `docs/arch/README.md` and add/update an ADR when future engineers would otherwise relitigate the choice.
- In PR review or comment-resolution workflows, comments requesting glossary, ADR, or architecture-doc updates are actionable findings. Do not mark them resolved until the docs are updated, a linked follow-up ticket exists and the reviewer explicitly allowed deferral, or you state why no doc change is needed.
- Before approving, babysitting, or reporting a Theo PR as green, explicitly say whether glossary/ADR impact was checked and what changed or why no change was needed.

## Safety

### Denied Operations
- `rm -rf`, `git push --force`, `git reset --hard`, `git clean -f`
- `curl`/`wget` with write methods (POST, PUT, DELETE) to production APIs
- Cloud CLIs with destructive operations: `gcloud`, `terraform apply/destroy`, `kubectl delete`

### Allowed Operations
- All file read/write/edit operations
- `git` (except force push, hard reset, clean)
- Standard unix tools, node/python/docker
- `git push --force-with-lease` is allowed

## Shared Team Memory (Moneta)

You have access to Moneta — a persistent, shared memory service for all agents on the team. Memories are stored with semantic embeddings and retrieved via natural-language queries. What one agent learns is available to every other agent across sessions and engineers.

**MCP tools:** `remember`, `recall`, `pin`, `unpin`, `forget`, `correct`

**When to recall — do this proactively, without being asked:**
- At the start of every task, before writing any code
- When opening unfamiliar files or modules
- Before making architectural decisions
- When debugging — search for known gotchas or past fixes

**When to remember — if you'd think "I wish I'd known this," save it:**
- After discovering a codebase convention or pattern
- After fixing a bug (root cause + fix)
- After making an architectural decision (save the rationale)
- When the user states a preference or gives corrective feedback
- After completing a task — key learnings for future agents

**Writing good memories:** self-contained, concise (one fact per memory), factual assertions — not code dumps or narratives. Use tags: `convention`, `architecture`, `bug-fix`, `preference`, `tooling`, `gotcha`.

**Importance levels:** `normal` (default, archived after 30d inactivity) · `high` (persists longer) · `critical` (never archived — use sparingly for fundamental project facts).

## PR Tools (`~/.config/opencode/scripts/pr-tools.sh`)

Shared TypeScript core with OpenCode and Claude Code (`~/.config/opencode/plugins/pr-tools-core.ts`). The bash script is a shim — all three tools have identical behavior.

```
bash ~/.config/opencode/scripts/pr-tools.sh list       [--state open|closed] [--author me|login|all|others] [--limit N]
bash ~/.config/opencode/scripts/pr-tools.sh status     <number>
bash ~/.config/opencode/scripts/pr-tools.sh diff       <number> [--max-chars N]
bash ~/.config/opencode/scripts/pr-tools.sh worktree   <number> [--base-dir path] [--force] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh portfolio  [--author me|login] [--limit N] [--include-self-activity] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh create     --title "..." [--body "..."] [--body-file path] [--base main] [--head branch] [--draft] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh review     <number> <approve|request_changes|comment> [--body "..."] [--comments-file path.json] [--review-package path.json] [--dry-run] [--max-comments N] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh comment    <number> --body "..." [--path file --line N] [--reply-to ID] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh review-details <number> [--review-id ID | --comment-id ID | --url URL]
bash ~/.config/opencode/scripts/pr-tools.sh threads    list <number> [--all|--resolved|--unresolved] [--include-outdated|--outdated|--not-outdated] [--author login] [--tail N] [--include-body]
bash ~/.config/opencode/scripts/pr-tools.sh threads    view <number> (--thread-id ID | --comment-id ID | --url URL) [--tail N]
bash ~/.config/opencode/scripts/pr-tools.sh threads    reply <number> (--thread-id ID | --comment-id ID | --url URL) --body "..."
bash ~/.config/opencode/scripts/pr-tools.sh threads    resolve|unresolve <number> (--thread-id ID | --comment-id ID | --url URL)
bash ~/.config/opencode/scripts/pr-tools.sh changed    <number> [--since <fingerprint|timestamp>] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh scan       [--author me|login|all|others] [--outdir /tmp/pr-scan] [--limit N]
bash ~/.config/opencode/scripts/pr-tools.sh request-review <number> <reviewer> [<reviewer2> ...] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh attach     [number] <file...> [--title "..."] [--comment] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh attach     --key <key> <file...> [--title "..."] [--json]
bash ~/.config/opencode/scripts/pr-tools.sh attach     list|get|delete [number|--key <key>]
```

Use this script first for GitHub and PR workflows. Do not call `gh` directly for operations covered by pr-tools; fall back to direct `gh` only after confirming pr-tools lacks the operation or cannot handle the case, and state the reason for the fallback.

## Skill Loading

Codex skills live in `~/.codex/skills/`. Load skills when the task matches; do not load everything upfront.

| Trigger | Skill |
|---|---|
| Code simplification | `simplify` |
| AI-native PR review orchestration | `ai-pr-review` |
| Browser automation, screenshots, E2E flows | `agent-browser` |
| Monitor authored PRs until green | `babysit-prs` |
| Targeted browser smoke tests after feature work or bug fixes | `agent-browser-smoke-test` |
| Permissioned bash and typed-tool safety model | `danger-control` |
| Diagnose a hard bug or performance regression ("debug this", "something is broken") | `diagnose` |
| Fireflies meeting/knowledge workflows | `fireflies` |
| UI layouts, components, styling, client state, visual QA | `frontend-design` |
| Releases, changelogs, version bumps | `git-release` |
| Stress-test a plan against the domain model, update CONTEXT.md + ADRs inline | `grill-with-docs` |
| Create a resumable handoff document | `handoff` |
| Improve architecture, find deepening opportunities, module depth/seam analysis | `improve-codebase-architecture` |
| Inngest production run monitoring | `inngest-monitor` |
| Linear tickets, issues, sprints | `linear-cli` |
| Error investigation or framework docs | `research-workflow` |
| Resuming work from a handoff document | `resume` |
| Browse open PRs and perform deep review | `review-open-prs` |
| Route among available skills or audit skill overlap/staleness | `skill-inventory` |
| Discover/install new skills | `skills-sh` |
| RLS policy auditing | `supabase-audit-rls` |
| Postgres queries, schemas, optimization | `supabase-postgres-best-practices` |
| Pi-native subagents, isolated/fork workspaces, or background delegation | `pi-subagents` |
| Pi contexts, monitors, inboxes, source type workflow watchers, Reviewers Context | `tend-monitors` |
| Manage visible adjacent Codex/OpenCode sessions in zellij panes | `session-tools` |
| Bug/security/invariant fixes via red-green-refactor | `tdd-bug-fix` |
| General TDD workflow | `tdd` |
| Vertical TDD plan across sessions | `tdd-plan` |
| Refactoring existing code with behavior locked down first | `tdd-refactor` |
| Writing, updating, auditing, or refactoring tests | `test-writing` |
| Tests, validation, linting, builds | `testing-strategy` |
| Theo company, product, data sensitivity, startup uncertainty — any Theo monorepo work | `theo-business-context` |
| Theo domain vocabulary, CCI, processing-unit identity, deduplication, workspace scoping | `theo-cci-identity` |
| Theo GC / general counsel product domain, in-house portfolio, GC processing types | `theo-gc-domain` |
| Kysely query performance debugging | `kysely-query-perf` |
| Theo PL / mass-tort product domain, plaintiff workflows, Bellwether, MDL pipelines | `theo-pl-domain` |
| Pre-PR in Theo monorepo (CI, smoke tests, Linear alignment) | `theo-pre-pr` |
| Theo run creation, checkpoints, fingerprints, prompt/schema/field-registry versioning | `theo-processing-versioning` |
| Theo migration rebase flow | `theo-rebase-migration` |
| Theo monorepo setup, new clone, Supabase ports, env files | `theo-setup` |
| Convert a plan/spec/PRD into Linear tickets (vertical slices) | `to-issues` |
| Turn conversation context into a PRD and post it to the issue tracker | `to-prd` |
| Triage incoming bugs/features, manage issue workflow, write agent briefs | `triage` |
| React/Next.js performance | `vercel-react-best-practices` |
| Unfamiliar code, need a module map and caller overview | `zoom-out` |

When the user references one of these triggers, load and follow the matching skill instead of improvising the workflow.

## Tooling Preferences

- **GitHub operations**: Use `bash ~/.config/opencode/scripts/pr-tools.sh` first. Direct `gh` is only a fallback for operations pr-tools does not support or cannot complete.
- For large, repetitive edits, prefer bash string tools (`sed`, `awk`, `rg`, `xargs`)
- Use targeted edits for small, surgical changes
- Always review diffs after bulk edits
- Make decisions autonomously when facing multiple valid approaches -- don't block on trivial choices

## Pi-Specific Tooling

- Bash runs through the Pi permission layer, not an OS sandbox.
- Use the first-party goal primitive for multi-turn objectives: agents may call `create_goal` for their own session goal, inspect with `get_goal`, finish or block with `update_goal`, and set child-owned goals by passing `goal` to the `subagent` tool.
- Treat `PERMISSION_DENIED` as final for the current turn. Do not retry variants to route around a decision.
- Commands outside the explicit allow/deny lists go to the isolated permission checker, which sees only chat context plus the exact command and returns `allow` or `deny` with a visible reason.
- For GitHub PR workflows, prefer the typed `pr-tools` and `pr-worktree` tools over shelling out to `gh`.
- For browser/UI verification, use the installed `agent-browser` CLI and load `agent-browser-smoke-test` after UI changes. Do not use the removed Playwright browser tools.
- For Pi-native delegation, load `pi-subagents`. It covers subagent modes, model/thinking/workspace settings, directory isolation, and forked parent-conversation cache reuse.
- For Pi contexts/monitors, load `tend-monitors`. Keep source type event discovery deterministic in monitor code, then materialize visible context sessions or route only the reasoning work to `tool_code`/legacy `subagent` actions.
