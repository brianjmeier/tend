# Pi-Only Terrarium Seed

This branch is the fresh Pi-only Terrarium start. It is seeded from
`michiadas/pi`, so the Pi runtime remains the source of truth while the future
Tauri app grows around contexts, visible sessions, remote workspaces, and
review surfaces.

See [`TERRARIUM-PI-ONLY.md`](TERRARIUM-PI-ONLY.md) for branch scope and
[`docs/pi-tend-plan.md`](docs/pi-tend-plan.md) for the
implementation plan.

## Pi Coding Agent Setup

Personal Pi configuration for Theo work and side projects. This setup is centered on explicit typed tools, workflow agents, directory-isolated subagents, and permissioned unsandboxed bash.

## Structure

```text
agent/
├── AGENTS.md          # Base behavior contract
├── agents/            # Workflow, review, and meta agents
├── context/           # Agent-system design notes
├── extensions/        # Typed tools and UX extensions
├── contexts/          # Contexts-as-code recipes synced into runtime records
├── models.json        # Model/provider overrides
├── permissions.json   # Bash allow/deny profile plus checker config
├── prompts/           # Slash prompt templates
├── settings.json      # Pi settings
└── skills/            # Curated reusable workflows and domain context
docs/
└── pi-tend-plan.md
tools/
├── tend               # Global tend board wrapper
└── tend-solid.tsx     # OpenTUI/Solid fullscreen board
package-manifest.json
TERRARIUM-PI-ONLY.md
README.md
```

## Installation

Run the branch-local installer from the repo root:

```bash
npm run setup
```

The installer is idempotent. It installs local dependencies, installs packages
from `package-manifest.json`, applies the current `pi-web-access` `typebox`
workaround when that package is present, links Pi config into `~/.pi/agent/`,
and exposes these commands in `~/.local/bin`:

- `tend` — standalone fullscreen terminal board
- `tend-app` — local Tauri shell launcher

Useful setup variants:

```bash
npm run setup -- --dry-run
npm run setup -- --skip-pi-packages
BIN_DIR=/opt/homebrew/bin npm run setup
```

The script uses `PI_HOME` for the target Pi config directory and defaults to
`~/.pi`.

### App Commands

Run the local Tauri app without needing the Tauri CLI:

```bash
npm run app:dev
```

Check or test the app backend:

```bash
npm run app:check
npm run app:test
npm run check
```

### Transport And Sessions

Where context commands run is decided once, by a transport **profile**: `Local`
(the default) or `Ssh` for a devbox. The renderer resolves one profile and
applies it to every request; the Rust backend turns a transport-agnostic command
spec into the concrete invocation. See
[`docs/ssh-runtime-architecture.md`](docs/ssh-runtime-architecture.md).

- Remote commands ride a single multiplexed SSH master per target
  (`ControlMaster`/`ControlPersist`), so the board poll, file reads, and the
  interactive session share one authenticated connection. Selecting a remote
  profile probes it first, so a bad host key / auth fails fast with a clear
  reason.
- Every context session — local or remote — runs its Pi process inside a
  terminal multiplexer (tmux by default, zellij opt-in per profile), so the
  session survives a dropped connection or app restart; the terminal attaches to
  the durable mux session and reattaches on reopen.

> The old in-app Browser Bridge (local Chrome CDP + `-L`/`-R` SSH port
> forwarding) has been removed; a cleaner bridge may return later.

Local-only state and secrets should not be committed:

- `~/.pi/agent/auth.json`
- `~/.pi/agent/sessions/`
- generated runtime/team state
- `~/.pi/web-search.json`

## Current Extension Set

Kept:

- `permission-bash.ts` — wraps built-in bash with explicit allow/deny permissions and an isolated checker for everything else.
- `pr-tools.ts` — typed wrapper for the shared OpenCode/Codex PR toolkit.
- `goal.ts` — first-party Codex-style goal primitive for Pi sessions. It registers `/goal`, `create_goal`, `get_goal`, and `update_goal`; persists one session-owned goal in the Pi session log; injects active goal instructions before agent turns; guards auto-continuation on queued input, aborts/errors, token budgets, and repeated blocker audits; and lets parent agents pass child goals through the `subagent` tool.
- `tend.ts` — durable registry/runtime for Pi contexts, context sessions, shallow-clone workspaces, sources, monitors, inboxes, inbox events, monitor ticks, route dispatch, default/manual working context, Babysit PRs and Reviewers Context templates, and scheduler controls; this is the foundation for workflow TUI automation where deterministic monitor code watches source-type systems and materializes visible Pi sessions for the reasoning work.
- `mcp-code-mode.ts` — registers `tool_code`, `tool_code_results`, and `/workflow`, constrained JavaScript workflow runners that can orchestrate captured Pi tools, including subagents, permissioned bash, PR tools, web access, and MCP tools. It supports helper functions, nested saved workflows, human checkpoints through ask-user, script validation preflight, saved snippets, generic and opt-in saved-workflow slash commands, compact active-tool type declarations, structured phase timings and budgets, aggregated usage summaries, background runs, compact `/tool-code` run navigation, compact completion entries, active-run cancellation, cooperative pause/resume at tool boundaries, persisted run records, restart from prior runs, unchanged-prefix replay with `resumeFrom`, and final schema validation.
- `npm:pi-web-access` — explicit web/search/fetch package; the older local `websearch/` extension was removed to avoid a `web_search` tool-name conflict.
- `npm:pi-mcp-adapter` — MCP server adapter; its proxy/direct tools can be called directly or through `tool_code`.
- `npm:pi-ask-user` — explicit user-question tool for child agents and workflows.
- `subagent/` — workflow-agent runner with single, parallel, chain, background, shared, isolated, and cache-friendly fork workspaces.
- `vertex-provider.ts` — Vertex Anthropic provider integration.
- `notify.ts`, `session-name.ts`, `timed-confirm.ts`, `lessons.ts`, `event-bus.ts` — lightweight UX/session helpers.

Removed as legacy:

- Bubblewrap sandboxing and sandbox-specific permission requests.
- Old GitHub PR extension.
- Bundled Playwright browser automation; use the installed `agent-browser` CLI instead.
- Plan-mode, loop, git-checkpoint, editor sidecar, tools defaults, and Theo hook wrappers.
- Model-specific rescue/reviewer agents and old simplification/security-filter workflow.

## Safety Model

This setup uses a smaller permission model:

1. `permission-bash` runs shell commands on the host with no OS sandbox.
2. `permissions.json` has explicit `allow` and `deny` command patterns.
3. Denied commands never run. Allowed commands run directly.
4. Commands that match neither list go to the isolated `permission-reviewer` checker.
5. The checker sees a bounded chat transcript, working directory, and exact command, then returns `allow` or `deny` with a reason that is shown in chat.

Allowed by default:

- `bun install` and package resolution against npm/GitHub registry-style hosts.
- Theo monorepo check/test commands such as `bun test`, `bun run check-types`, and `bunx turbo run ...`.
- Localhost-style dev workflows.
- `.env` reads for app/test runtime loading; direct secret-dump commands are denied by the permission profile or checker.

Browser notes:

- Browser automation uses the installed `agent-browser` CLI, not bundled Playwright.
- Load `agent-browser-smoke-test` for UI verification workflows after frontend changes.
- Use `agent-browser skills get core` for live CLI command reference.

Still denied or escalated from bash by policy:

- Write-method `curl`/`wget`; use `pi-web-access`, MCP, or typed tools instead.
- Cloud CLIs and destructive external mutations.
- Direct secret reads and exfiltration patterns.
- Remote shell/copy, inline eval, force push, hard reset, and destructive cleanup.

Permission checks:

- Treat permission denies as final for the current turn. Do not retry variants to route around a decision.
- Subagents inherit the same permission profile and checker by default, and can receive a narrower per-run bash profile through `permissions`.
- If the checker denies a necessary action, stop and report the command plus checker reason.

Native subagents:

- Load the `pi-subagents` skill for the agent-facing playbook. `session-tools` is only for visible adjacent terminal sessions.

- `workspaceMode: "shared"` uses the main working directory.
- `workspaceMode: "isolated"` creates a detached git worktree under `/tmp/pi-subagents`.
- `workspaceMode: "fork"` creates a named branch and worktree under `/tmp/pi-subagents`, then launches the child with `pi --fork <parent-session>` so it inherits the parent conversation prefix for prompt-cache reuse.
- Subagents can choose `model`, `thinking`, `workspaceMode`, `baseRef`, `worktreeBaseDir`, `allowedTools`, and `permissions` globally or per task.
- Subagents accept a top-level or per-task `goal` string. The parent can use this to set a child-owned objective; the child receives goal-mode instructions and can call `create_goal`/`update_goal` when the goal primitive is loaded in the child session.
- `allowedTools` overrides the agent frontmatter tool list for that run. Child runs with `goal` still receive `create_goal`, `get_goal`, and `update_goal` in addition to the selected tool list.
- `permissions` writes a temporary run profile and passes it to the child process only. The default mode is `replace`, so the child bash allow/deny list can be narrower than the global/project profile without mutating the workspace.
- When a role-scoped subagent declares a narrow `tools:` list, the runner adds
  only `create_goal`, `get_goal`, and `update_goal` for child runs that include
  `goal`; other runs keep the role's original tool boundary.
- `tool_code` workflow helpers pass child goals through too:
  `agent(prompt, { goal, allowedTools, permissions, workspaceMode, model, thinking })` is equivalent to a
  goal-aware `subagent` call.
- For best prompt-cache hits, fork children should use the same model/provider as the parent. Fork-mode agent instructions are sent in the child task message instead of `--append-system-prompt` so the inherited parent conversation remains the shared prompt prefix.

Contexts and monitors:

- Load the `tend-monitors` skill for the context/monitor playbook.
- A context is a durable place/type, such as `reviewers`; a context session is a visible visit with its own shallow-clone workspace and Pi session file.
- Context code in `~/.pi/agent/contexts/*.mjs` is the desired-state source. Use
  `/tend list-code` to inspect recipes, `/tend plan all` or
  `/tend plan reviewers` to preview record changes, and `/tend sync all`
  or `/tend sync reviewers` to materialize them into `~/.pi/tend` records.
- Create a new editable manual context with
  `/tend scaffold <contextId> --name "Name"`, inspect the returned plan, then
  run `/tend sync <contextId>`. Add `--sync` only when immediate
  materialization is intentional.
- Recipe-owned params are stored under `~/.pi/tend/recipe-params/` and are
  merged into future plans/syncs. For example, discovered Babysit PRs CI jobs
  survive the automatic `sync all` that runs when Pi starts a session.
- Recipes expose `paramSchema` hints in `/tend list-code`,
  `/tend plan`, `/tend sync`, and `/tend params <contextId>`. Check
  those hints before editing recipe source; prefer durable params for local
  choices such as Reviewers working hours or Babysit PRs watched jobs.
- Manage recipe params with `/tend params <contextId>` and these variants:
  `key=value`, `--json '{...}'`, or `--clear [key ...]`. Agents can use the
  matching `monitor_runtime` get/set/clear recipe-param actions.
- The `working` context is created by default. It has no monitors or automatic routes; use it for manual agents and active work runs.
- `/tend board` opens the context board selector in interactive mode. The `sessions` tool exposes board/list/enter/focus/detach/close/archive plus lower-level RPC start/send actions for monitor automation.
- `tend` is the standalone fullscreen OpenTUI/Solid terminal board. It watches
  `~/.pi/tend` outside any Pi session, creates/reuses context sessions,
  opens session files with `pi --session`, and redraws the board when the Pi
  session exits. Use arrow keys/tab to move, Enter to open, `n` for a fresh
  run, `c` to scaffold a new context recipe, `r` to refresh, and `q`/Esc to
  quit. The standalone command `tend scaffold <contextId> --name "Name"` writes
  editable context code to `~/.pi/agent/contexts` and syncs the board record by
  default; add `--no-sync` for code-only scaffolding. Inside a context Pi
  session, run `/tend detach` to return to the board while keeping that
  session alive in the background through durable FIFO-backed RPC. Agents and `tool_code` can use
  `sessions(action="detach")` for the same keep-running lifecycle action.
  Inside a context Pi session, `/tend` and `/tend board` show only the
  current context/session status; the full grid belongs to the standalone board.
  Background RPC start/send/close remains available for monitors and tools, but
  the human workflow is to enter the session.
- Manual context entry asks for a branch and defaults to the context `defaultBranch` or `main`. It reuses the stable context+repo+branch session unless `--fresh` is passed. Reused shallow-clone workspaces default to `workspaceRefreshPolicy: "clean-only"`: clean clones fast-forward to the chosen branch, dirty/running clones are left alone and marked on the session record, and automatic starts are blocked if refresh fails.
- Manual entries, `sessions`, and monitor `context_session` routes can
  override `model` and `thinking` per session; otherwise sessions inherit the
  context defaults.
- Context sessions also inherit `allowedTools` and optional `permissions` from
  the context recipe, and route/manual entries can override them for a single
  run. The context extension applies the active tool list when the session is
  focused or started; `tool_code` inherits that active tool scope unless the
  caller gives a narrower `allowedTools` list.
- Monitor routes can use `action: "context_session"` to create/reuse a visible Pi session. Reviewers Context does this by default with `sessionKey: "review-pr:{pr}"`; Babysit PRs uses `sessionKey: "babysit-pr:{pr}"`.
- Routed inbox events are reconciled from their linked context session lifecycle:
  closing the session marks the event `completed`, archiving marks it
  `ignored`, and failed sessions mark it `failed`. When a newer event reuses the
  same session, the previous open inbox event is marked `ignored` as superseded.
- Reviewers Context automatic reviews are filtered: Brian must be requested for
  review or the PR must carry a configured code-owner label such as
  `owner:brian`; ADR-only and glossary-only labels stay manual.
- Context cards can be customized from each context recipe with `context.board`.
  Board sections read inbox events and render configured fields. Monitor code
  should put context-specific summaries on the event payload, so Reviewers can
  show PR/CI/review status while Babysit PRs can show failure-focused status
  without hardcoding those views into the board package.
- Board sections can also define a generic `state` mapping. The renderer only
  understands neutral tones such as `accent`, `success`, `warning`, `danger`,
  `muted`, and `neutral`; each context recipe decides which event values become
  labels such as `waiting`, `changed`, `ci red`, or `conflict`.
- Install templates with `/tend sync babysit-prs`, `/tend sync reviewers`,
  or `/tend sync all`. The older `/tend install_babysit_prs_template`,
  `/tend install_pr_reviewer_template`, and `/tend install_reviewers_template`
  commands are compatibility aliases that sync the same code recipes.
- Babysit PRs can adopt watched CI jobs from live GitHub check-run metadata:
  run `/tend discover-ci babysit-prs` to inspect the job set,
  `/tend plan babysit-prs --discover-ci` to preview the recipe diff, and
  `/tend sync babysit-prs --discover-ci` to materialize and remember it. Add
  `--repo owner/name`, `--author me|all|others|login`, or `--limit N` when the
  defaults are not right.
- Reviewer sessions must follow `ai-pr-review` and prepare findings only. They must not post, submit, comment, approve, or request changes on GitHub without Brian's explicit approval.
- Directory isolation comes from shallow-cloning into `~/.pi/tend/workspaces/<context>/<session>/`. Context sessions still use the normal Pi permissions and checker.
- Context bash permissions are written into the shallow clone as
  `.pi/permissions.json` with `mode: "replace"` when a context supplies a
  profile, so the context profile can narrow the global bash allow/deny list
  instead of only appending to it.
- `sessionStartPolicy: "automatic"` starts the background Pi RPC session when a monitor materializes it; `manual` records the visible waiting session and stores the launch prompt until you start or enter it.
- In the Tauri app, the focused-session Changes panel can approve or reject the
  currently selected diff source. The native command recomputes the diff first
  and refuses stale hashes, records a durable decision under the session
  workspace's `.pi/review-decisions/`, and only then lets reject restore tracked
  workspace changes back to `HEAD`. This is a local review/session decision; it
  does not post, submit, merge, approve, or request changes on GitHub.
- Dropped local files are copied into the focused session workspace and then
  shown in an upload tray. Use `Send refs` to send the workspace-relative
  uploaded paths into the attached Pi session, so the agent can inspect the
  files without guessing local laptop paths.
- Uploaded files and changed files can be previewed from the focused-session UI.
  `tend_session_file_preview` reads only bounded workspace-relative paths,
  refuses traversal/symlink targets, and supports local or SSH-backed session
  workspaces.
- Focused sessions also include a compact Workspace Files panel. It uses
  `tend_session_files_list` to browse the current directory or search
  bounded workspace-relative paths, skips noisy directories such as `.git`,
  `node_modules`, `target`, and build output, refuses traversal/symlink
  directories, and opens files in the same preview panel.

Standalone board commands:

```bash
tend                                # fullscreen terminal board
tend board --json                   # scriptable board snapshot
tend scaffold design-lab --name "Design Lab Context"
# inside Pi: /tend scaffold design-lab --name "Design Lab Context"
tend enter working main --model openai/gpt-5.5 --thinking high
tend enter reviewers main --tools read,bash,pr-tools --allow 'git*,rg*' --deny 'git push*'
tend enter reviewers main --start --prompt "Review PR #123"
tend open reviewers-review-pr-123   # enter Pi from the board
tend detach reviewers-review-pr-123 # keep/start the session in the background
tend close reviewers-review-pr-123
```

## Models

Configured defaults:

- Provider: `anthropic`
- Model: `claude-sonnet-4-6`
- Thinking: `high`

Provider notes:

- OpenAI uses `OPENAI_API_KEY` and `https://us.api.openai.com/v1`.
- Anthropic Sonnet can run through the default provider or through
  `vertex-provider.ts`/`vertex-claude/*` when a route explicitly chooses the
  Vertex model alias.

## Agents And Skills

Core workflow agents:

- `scout`
- `planner`
- `plan-reviewer`
- `builder`
- `reviewer`
- `security-reviewer`
- `prompt-injection-reviewer`
- `failure-mode-reviewer`
- `abuse-case-reviewer`

Meta agents:

- `pi-agent-architect`
- `agent-architect`
- `skill-architect`
- `prompt-architect`
- `context-architect`
- `workflow-architect`

Key skills:

- Workflow: `diagnose`, `simplify`, `zoom-out`, `grill-with-docs`, `skill-inventory`, `pi-subagents`, `tool-code-workflows`, `session-tools`, `improve-codebase-architecture`, `handoff`, `resume`, `research-workflow`, `skills-sh`.
- Contexts/monitors: `tend-monitors` for durable workflow contexts, source type sources, monitors, inboxes, routes, and cache-friendly agent runs.
- Frontend/browser: `frontend-design`, `agent-browser`, `agent-browser-smoke-test`, `vercel-react-best-practices`.
- Testing: `tdd`, `tdd-bug-fix`, `tdd-refactor`, `tdd-plan`, `test-writing`, `testing-strategy`.
- PR/release/planning: `ai-pr-review`, `review-open-prs`, `babysit-prs`, `git-release`, `linear-cli`, `to-issues`, `to-prd`, `triage`.
- Data/platform: `danger-control`, `fireflies`, `inngest-monitor`, `kysely-query-perf`, `supabase-audit-rls`, `supabase-postgres-best-practices`, `theo-rebase-migration`.
- Theo context: `theo-business-context`, `theo-cci-identity`, `theo-gc-domain`, `theo-pl-domain`, `theo-pre-pr`, `theo-processing-versioning`, `theo-setup`.

See `agent/context/agent-system-design.md` for the design intent.
