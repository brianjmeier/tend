# Pi Agent System Design

## Intent

This personal Pi setup is the primary coding harness for Theo work while retaining a generic base that works for side projects. The base prompt provides staff-engineer behavior. Theo-specific knowledge lives in skills that any workflow agent can load.

## Principles

- Keep agents small, scoped, and composable.
- Put durable domain knowledge in skills, not hardcoded app-specific agents.
- Prefer dynamic discovery with critical anchors over stale exhaustive source lists.
- Interview before finalizing underspecified specs.
- Verify frequently with relevant checks and unit tests; run E2E/smoke checks at milestones when available.
- Treat data leakage, tenant isolation, prompt injection, and operational failure as first-class review concerns.
- Treat permission denies as final. Commands outside the allow/deny lists are decided by an isolated checker that sees chat context and returns allow or deny with a rationale; agents must ask for a profile/tooling change instead of retrying variants.

## Workflow Agents

- `scout` performs read-only reconnaissance and returns files read, architecture, key patterns, and a start-here recommendation.
- `planner` gathers context, interviews the user, and produces worker-ready implementation plans.
- `plan-reviewer` challenges assumptions, feasibility, risk, ordering, ADR/doc conflicts, and scope creep.
- `builder` implements only from an explicit plan or ticket and stops on design drift.
- `reviewer` reviews scope leakage, bugs, tests, and verdict.

## Adversarial Reviewers

- `security-reviewer` checks data leakage, auth/RLS, tenant isolation, secrets, public APIs, and model/provider data handling.
- `prompt-injection-reviewer` checks untrusted documents, tool boundaries, agent workflows, RAG/search, and exfiltration paths.
- `failure-mode-reviewer` creatively explores retries, idempotency, recovery, concurrency, observability, and cleanup failures.
- `abuse-case-reviewer` creatively explores user bypasses, agent misuse, unsafe incentives, and business-rule edge cases.

Adversarial reviewers may think like attackers and suggest local/dev probes, but they must ask before exploit-style testing, stay away from production unless explicitly authorized, never reveal secret/customer contents, and return findings only.

## Curated Skills

This Pi setup keeps Brian's active skills plus the restored Pi/Theo skills. Frontend work routes through `frontend-design`, which now covers design quality, component/page implementation, client state, responsive behavior, accessibility, and visual QA. Test writing and test auditing route through `test-writing`; audit mode means checking whether the test follows that playbook. `tdd-bug-fix` and `tdd-refactor` remain available for specialized red-green-refactor and characterization-test workflows.

Core workflow skills:

- `diagnose`, `simplify`, `zoom-out`, `grill-with-docs`, `skill-inventory`, `pi-subagents`, `tool-code-workflows`, `session-tools`, and `improve-codebase-architecture` for investigation, simplification, context mapping, plan pressure-testing, skill routing, Pi-native delegation, dynamic workflow-style orchestration with `tool_code`, visible adjacent session management, and deeper architecture work.
- `tdd`, `tdd-bug-fix`, `tdd-refactor`, `tdd-plan`, `test-writing`, and `testing-strategy` for red/green work, specialized bug/refactor flows, vertical test-driven plans, behavior-first tests, and validation strategy.
- `handoff` and `resume` for resumable work.

Collaboration and PR skills:

- `ai-pr-review`, `review-open-prs`, `babysit-prs`, `git-release`, `linear-cli`, `to-issues`, `to-prd`, and `triage`.
- GitHub/PR automation should use the typed PR tools first.

Domain and platform skills:

- `agent-browser` and `agent-browser-smoke-test` for browser automation and browser QA after UI changes.
- `danger-control` for the permissioned bash and typed-tool safety model.
- `fireflies`, `inngest-monitor`, `kysely-query-perf`, `supabase-audit-rls`, `supabase-postgres-best-practices`, `theo-rebase-migration`, and `vercel-react-best-practices`.
- `research-workflow` and `skills-sh` for docs/web research and discovering additional skills when Brian asks.

Theo context skills:

- `theo-business-context`, `theo-pl-domain`, `theo-gc-domain`, `theo-cci-identity`, and `theo-processing-versioning`.
- `theo-pre-pr` and `theo-setup` remain available through their prompt shims.

## Pi-Pi-Lite

`pi-agent-architect` owns future prompt/agent/skill design. It interviews first, consults one expert at a time through existing subagent calls, and only builds after explicit implementation go-ahead.

Meta experts are flat files under `agents/` so the current subagent loader can discover them:

- `agent-architect`
- `skill-architect`
- `prompt-architect`
- `context-architect`
- `workflow-architect`

## Maintenance

The maintainer layer is intentionally last. Once this system exists, `agent-maintainer` should compare it against live Theo sources, detect stale instructions, reduce overlap, maintain inventories/changelogs/evals, and propose minimal updates with source references.

## Tool Code Mode

`mcp-code-mode-migration.md` now tracks the broader `tool_code` runner: a constrained JavaScript orchestration surface over Pi tools, not just MCP. MCP tools are one callable family inside it, alongside `subagent`, permissioned `bash`, built-in file/search tools, PR tools, web access, and future tools. This makes repeatable workflows expressible as code while preserving the underlying permission and isolation behavior of each tool.

## Contexts And Monitors

`tend-monitors-plan.md` tracks the Pi-native workflow layer inspired by Terrarium habitats. The vocabulary is:

- Source type: outside systems such as GitHub, Linear, Slack, Fireflies, and production services.
- Context: durable workflow place/type with defaults for repo source, branch, model, thinking, and session start policy.
- Context session: a visible visit to a context with its own shallow-clone workspace and Pi session file.
- Source: installed source type access, such as GitHub auth plus PR tooling.
- Monitor: deterministic watcher/connector code that polls or receives events, persists cursors, dedupes, and emits inbox events.
- Inbox: a context inbox for monitor events.
- Route: event-to-action mapping, usually to an `context_session` or bounded `tool_code`.
- Run: entering a context manually or materializing a session from a monitor event.

The `tend.ts` extension currently provides the registry and runtime foundation through the `tend`, `sessions`, `inbox_events`, and `monitor_runtime` tools plus the `/tend` command. It supports source checks, manual monitor ticks, inbox events, a context board, shallow-clone session entry, visible session focus/start/close/archive, active-tool and workspace permission profiles per context session, the default manual Working Context, Babysit PRs and Reviewers Context templates, and durable scheduler state. The standalone OpenTUI/Solid `tend` board runs outside any one Pi session; it watches `~/.pi/tend`, opens session files with `pi --session`, returns to the board when Pi exits, and keeps background Pi RPC controls available for monitor/tool automation through per-session FIFOs. `tool_code` remains the bounded action runner and inherits the current active tool scope by default; long-lived monitors own polling, cursors, inbox events, and session materialization. Reviewer-context sessions follow `ai-pr-review` but must not post, submit, comment, approve, or request changes on GitHub without Brian's explicit approval.
