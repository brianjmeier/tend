# Pi Contexts And Monitors Plan

## Goal

Build a Pi-native workflow layer where deterministic code watches the outside
world and only invokes LLM agents for the reasoning part. The first templates
are the default **Working Context**, **Babysit PRs Context**, and **The Reviewers
Context**. GitHub PR monitors watch for configured authored-PR maintenance events
or reviewable PR events, inbox them on the relevant context, and materialize
visible Pi sessions in shallow-clone workspaces.

## Vocabulary

- **Source type**: the outside world, such as GitHub, Linear, Slack, Fireflies, or
  production services.
- **Context**: a durable workflow place/type with defaults for repo source,
  default branch, model, thinking level, allowed tools, and session start
  policy.
- **Context session**: a visible visit to a context. It owns a shallow-clone
  workspace plus a Pi session file and can be waiting, running, focused,
  closed, archived, or failed.
- **Monitor**: deterministic code that connects a source type system to a context.
  It polls or receives events, stores a cursor, dedupes, and emits inbox events.
- **Source**: the installed external connection where a monitor reaches the
  source type, such as GitHub auth/tooling, Slack auth, or Fireflies access.
- **Inbox**: a context inbox. It receives events from monitors before a route
  decides what action to run.
- **Route**: an event-to-action rule. The action may materialize an
  `context_session`, call `tool_code`, or call another typed tool.
- **Run**: manually entering a context or materializing a monitor-created
  context session. Manual fork runs preserve the parent conversation prefix
  for prompt-cache reuse.

## Architecture

```text
Source type GitHub
  -> Source: GitHub PR tools/auth
  -> Monitor: github-prs
  -> Inbox: reviewers.inbox
  -> Route: new_pr / pr_changed
  -> Context session: review-pr:<number>
  -> Workspace: shallow clone for that visible Pi session
  -> LLM review action
```

`tool_code` remains the action runner: it is good at bounded, inspectable
programs that call tools, context sessions, and workflow helpers. Monitors should be a
small long-lived runtime layer outside `tool_code`: they own polling,
scheduling, cursors, dedupe, and start/stop/status.

## Current Slice

The implemented slice is a registry plus runtime extension:

- `pi/agent/extensions/tend.ts`
- `pi/agent/contexts/*.mjs`
- tools: `contexts`, `sessions`, `inbox_events`, `monitor_runtime`
- command: `/tend`
- storage: `~/.pi/tend/{contexts,sources,monitors,inboxes,events,sessions,scheduler,workspaces}`

The `contexts` registry supports `list`, `get`, `upsert`, and `delete` for:

- `context` records
- `source` records
- `monitor` records
- `inbox` records

Companion tools manage the runtime state:

- `sessions` manages board/list/get/enter/focus/start/send/detach/close/archive
  for visible context sessions.
- `inbox_events` manages list/get/emit/update/delete for inbox events.
- `monitor_runtime` manages source checks, ticks, dispatch, template installs,
  code-recipe plans, and scheduler start/stop/status.

This makes the planned runtime visible to agents and callable from
`tool_code`, because `mcp-code-mode.ts` captures local extensions as tools.

Context code in `pi/agent/contexts/*.mjs` is the desired-state source. Planning
recipes previews create/update/unchanged records without writing runtime state.
Syncing recipes materializes contexts, sources, inboxes, monitors, routes, and
policies into the runtime registry while preserving monitor cursors, source check
state, inbox events, scheduler records, context sessions, and workspaces.
`monitor_runtime(action="scaffold_code")` and `/tend scaffold <id>` create a
new manual context as an editable recipe file, return its dry-run plan, and can
optionally sync immediately when `sync: true` or `--sync` is explicit.
Recipe-owned params live under `~/.pi/tend/recipe-params/<id>.json` and are
merged into future `list_code`, `plan_code`, and `sync_code` runs. This keeps
case-by-case recipe choices such as discovered Babysit PRs CI jobs from being
lost when Pi performs its automatic session-start `sync all`.
Params are managed through `/tend params <id>` or `monitor_runtime`
`get_recipe_params`/`set_recipe_params`/`clear_recipe_params`; raw JSON files
remain an implementation detail.
Recipes expose `paramSchema` hints in `list_code`, `plan_code`, `sync_code`,
and `get_recipe_params` so agents can discover local knobs before editing
recipe source.

Context board customization also lives in recipes via `context.board`. The board
runtime reads generic section/field config from the context record and renders
inbox-event summaries; it should not hardcode per-context UI logic. Reviewers uses
this for PR/CI/review eligibility status, while Babysit PRs uses it for
failure-focused PR status.
Monitor code should attach context-specific board summaries to the inbox-event
payload, usually under `payload.contextEvent`; the board renderer should not
learn PR-specific formatters.
Rows can include a recipe-owned `section.state` mapping that turns event payload
values into labels, icons, and generic tones. This lets each context show
domain-specific states such as `waiting`, `changed`, `ci red`, or `conflict`
without teaching the board package about that context.

`monitor_runtime` covers the rest of the first workflow runtime:

- `source_check` validates deterministic source type access for a source.
- `tick` runs one monitor poll, updates cursor state, and emits deduped inbox
  events.
- `dispatch` maps pending inbox events to route actions. `context_session`
  routes create or reuse visible Pi sessions directly; non-session routes can
  still record exact action requests and optionally deliver instructions back
  to the main session.
- `list_code`, `plan_code`, and `sync_code` inspect, preview, and materialize
  contexts-as-code recipes.
- `scaffold_code` writes a new manual context recipe file under
  `pi/agent/contexts`, then returns the plan and optional sync result. Use this
  instead of raw registry upserts when creating a new context.
- The standalone board also supports context creation through `c` and
  `contexts scaffold <id>`. It writes the same editable recipe shape and syncs
  the matching board record immediately unless `--no-sync` is passed.
- `discover_ci` reads GitHub PR check-run metadata deterministically. Use it
  before Babysit PRs recipe sync when the watched CI job list should come from
  the current repository instead of the built-in defaults.
- `working` is created by default as a manual-only context with no monitors.
- `babysit-prs.mjs` defines an authored-PR maintenance context that reacts to
  configured CI job failures, conflicts, and requested changes.
- `reviewers.mjs` defines the Reviewers Context, GitHub PR Source, Reviewers
  Inbox inbox, GitHub PR Monitor, approval-gated routes, review eligibility
  filter, manual-only ADR/glossary labels, and working-hours policy.
- `install_babysit_prs_template`, `install_pr_reviewer_template`, and the legacy
  `install_reviewers_template` remain compatibility wrappers around recipe sync.
- `start` and `stop` manage durable scheduler records and in-memory timers while
  Pi is running; running schedulers resume on `session_start`.
- `sessions enter` resolves the repo, shallow-clones the chosen branch,
  creates/forks a Pi session file in that clone, and reuses stable session keys
  unless a fresh run is requested.
- `sessions enter` and monitor `context_session` routes may override
  `model` and `thinking` per session. If omitted, the session inherits the
  context defaults, preserving the usual prompt-cache-friendly path.
- `sessions enter` and monitor routes may also override `allowedTools`
  and bash `permissions`. Otherwise the visible session inherits the context
  recipe. The runtime applies `allowedTools` as Pi active tools when a context
  session is focused or starts, and writes a replace-mode `.pi/permissions.json`
  into the shallow clone when permissions are present.
- Reused shallow-clone workspaces refresh with `workspaceRefreshPolicy:
  "clean-only"` by default. Clean workspaces fetch and fast-forward to the
  chosen branch; dirty or running workspaces are preserved and marked; automatic
  starts are blocked if refresh fails so monitors do not launch stale review
  work. Contexts or routes can set `"never"` when a fixed clone is intentional.
- `tool_code` defaults to the active captured tool set, so workflows launched
  from a context cannot silently expand beyond that context's active tools; an
  explicit `tool_code.allowedTools` list only narrows the current scope.
- `/tend board` opens an interactive context selector. It can enter contexts,
  focus sessions, start waiting sessions, close sessions, or archive sessions;
  prompt send remains a lower-level automation action for tools and monitors.
- Linked inbox events reconcile from context session lifecycle. Closing the
  session marks the inbox event `completed`, archiving marks it `ignored`, and
  failed sessions mark it `failed`; if a newer event reuses the same session,
  the previous open inbox event is marked `ignored` as superseded.
- `contexts` is the standalone fullscreen OpenTUI/Solid terminal board. It watches the
  same `~/.pi/tend` state outside any Pi session, creates/reuses
  shallow-clone context sessions, opens session files with `pi --session`,
  redraws the board after Pi exits, supports arrow/tab movement plus Enter/new
  run/create-context/refresh/quit keys, and keeps background RPC controls available for
  monitor/tool automation through per-session FIFOs under `~/.pi/tend/rpc`.
  Inside a context Pi session, `/tend detach` is the normal return-to-board
  control: it keeps or starts background RPC for that session, clears global
  focus, and exits the foreground Pi process gracefully. Agent/tool code can use
  `sessions(action="detach")` to perform the same durable FIFO-backed
  keep-running transition without closing the session.

Direct in-process execution of arbitrary non-session tools still wants a future
Pi core `executeTool` hook. Reviewers Context no longer depends on that gap:
monitor dispatch materializes visible Pi sessions through `sessions`.

## Example Records

```json
{
  "id": "reviewers",
  "kind": "context",
  "name": "The Reviewers Context",
  "description": "PR review sessions in shallow-clone isolated workspaces.",
  "cwd": "/path/to/repo",
  "defaultBranch": "main",
  "workspaceIsolation": "shallow-clone",
  "workspaceRefreshPolicy": "clean-only",
  "sessionStartPolicy": "automatic",
  "model": "openai/gpt-5.5",
  "thinking": "high",
  "allowedTools": ["pr-tools", "tool_code", "contexts", "sessions"]
}
```

```json
{
  "id": "github-prs",
  "kind": "source",
  "name": "GitHub PR Source",
  "description": "Installed GitHub access through the shared PR tools.",
  "sourceType": "github",
  "tool": "pr-tools",
  "check": {
    "command": "list --state open --author all --limit 5"
  }
}
```

```json
{
  "id": "reviewers-github-prs",
  "kind": "monitor",
  "name": "GitHub PR Monitor",
  "contextId": "reviewers",
  "sourceType": "github",
  "sourceId": "github-prs",
  "inboxId": "reviewers-inbox",
  "enabled": true,
  "intervalMs": 300000,
  "reviewFilter": {
    "ownerLabels": ["owner:brian"],
    "manualOnlyLabelIncludes": ["adr", "glossary"],
    "requireRequestedReviewerOrOwnerLabel": true
  },
  "poll": {
    "tool": "github-prs",
    "author": "others",
    "limit": 50,
    "includeReviews": true,
    "includeDetails": true,
    "intent": "pr-reviewer"
  },
  "routes": [
    {
      "event": "new_reviewable_pr",
      "action": "context_session",
      "sessionKey": "review-pr:{pr}",
      "name": "Review PR #{pr}",
      "branch": "main",
      "prompt": "Load and follow the ai-pr-review skill for PR #{pr}. Prepare findings, but do not submit or post any GitHub review/comment without Brian's explicit approval."
    },
    {
      "event": "reviewed_pr_pushed",
      "action": "context_session",
      "sessionKey": "review-pr:{pr}",
      "name": "Re-review PR #{pr}",
      "branch": "main",
      "prompt": "Load and follow the ai-pr-review skill for PR #{pr}. Focus on the new push after Brian's earlier review, but do not post without approval."
    }
  ]
}
```

The Babysit PRs template uses the same GitHub source with `poll.intent:
"babysit-prs"`, `author: "me"`, and `watchedJobs` configured at install time.
It emits `ci_failed`, `pr_conflict`, and `requested_changes` events into
`babysit-prs-inbox`.
`/tend discover-ci babysit-prs` and `monitor_runtime`
`{"action":"discover_ci","id":"babysit-prs"}` inspect recent non-draft PR
check runs. Passing `--discover-ci` or `discoverCi: true` to
`plan_code`/`sync_code` feeds those job names into the Babysit recipe without
hardcoding repo-specific CI knowledge into the package. `sync_code` persists
those discovered jobs as recipe params; `plan_code` remains a dry run.

## Subagent Goals

Two subagents were assigned from the parent Codex session:

- **Euclid**: propose the minimal contexts/monitors runtime contract and
  isolation/cache invariants across Pi and Terrarium.
- **Pasteur**: inspect `mcp-code-mode.ts` and identify the exact deltas needed
  for long-lived monitors while keeping `tool_code` as the action runner.

Their outputs should be used to refine the next slices, not to block this first
registry slice.

## Next Slices

- [x] 1. Registry foundation — add durable context/monitor/inbox records and a
      direct status surface.
- [x] 2. Inbox event log — persist monitor-emitted events with ids, status,
      source fingerprint, payload preview, and route outcomes.
- [x] 3. Source checks — validate the deterministic source type access a monitor
      needs, such as whether `pr-tools` can list PRs from the target repo.
- [x] 4. Manual monitor tick — run one monitor poll on demand, update cursor, and
      inbox deduped events without a scheduler.
- [x] 5. Route dispatch — map inbox events to `context_session`, `tool_code`, or
      legacy `subagent` actions using context defaults for model, thinking,
      session policy, and allowed tools.
- [x] 6. Reviewers Context template — ship a GitHub PR monitor template using
      `pr-tools` for deterministic PR discovery and visible reviewer context
      sessions for the LLM review.
- [x] 7. TUI navigator — add `/tend` views for context list, monitor status,
      inbox queues, route outcomes, and start/stop controls.
- [x] 8. Scheduler — add durable start/stop polling with backoff, stale-run
      recovery, cursor safety, and visible error states.
- [x] 9. Context sessions — add durable visible session records, shallow-clone
      workspace provisioning, Pi session-file creation, stable session-key
      reuse, manual fresh runs, and normal Pi permission inheritance.
- [x] 10. Context board — add `/tend board`, board widgets, one globally
      focused context session, focus/start/close/archive controls, RPC send for tools, and
      branch selection defaulting to `main`.
- [x] 11. Reviewer session routing — change Reviewers Context routes from hidden
      subagents to `context_session`, with stable `review-pr:{pr}` reuse and
      automatic/manual start controlled by the context.
- [x] 12. Standalone context board — add `contexts` as an OpenTUI/Solid
      terminal board surface outside any Pi session, with board watching,
      session enter/open/close/archive, shallow-clone provisioning,
      Pi session-file creation, and RPC FIFO control.
- [x] 13. Template contexts — add default manual `working`, authored-PR
      `babysit-prs`, and approval-gated PR reviewer templates with explicit
      event names and GitHub metadata polling.

## Invariants

- Monitors do deterministic work. They should not ask an LLM whether an event
  exists.
- LLM work starts at route dispatch, usually by creating/reusing a context
  session or running bounded `tool_code`.
- Fork runs should keep the parent conversation prefix intact for prompt
  cache reuse; agent-specific instructions live in the task message.
- Directory isolation belongs to the context session shallow clone. Contexts
  record defaults; the session workspace path enforces the normal working
  directory boundary.
- Permissions still flow through existing Pi tools. Contexts are not an OS
  sandbox.
- Switching focus does not pause other running sessions. Background context
  sessions keep working until explicitly closed or archived.
- Leaving a context session alive is explicit: run `/tend detach` from
  inside Pi, or `contexts detach <session>` from the standalone side. Ctrl-C is
  an emergency foreground exit and should not be the documented keep-running
  path.
- Agent/tool code should use `sessions(action="detach")` for the durable
  keep-running transition, and reserve `start` for Pi-runtime background work
  that only needs to live while the current Pi process is alive.
- Pi sessions should not render the full context board. They should show only a
  compact current-context/session status line; the global board belongs to the
  standalone `contexts` surface.
- The standalone board owns only the RPC processes it starts or can reach
  through recorded FIFO paths. Opening a session file with `pi --session` is the
  visible takeover path.
- Monitor cursors must be persisted before or atomically with event dispatch
  decisions to avoid duplicate or missed reviews.
- Denied commands or blocked tools are final for that tick; monitors should
  record the failure and stop/retry later rather than route around permission
  policy.
