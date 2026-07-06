---
name: tend-monitors
description: Design and operate Pi contexts, monitors, inboxes, routes, and runs: durable workflow contexts where deterministic code watches outside systems and dispatches LLM agents only for reasoning work.
---

# Contexts And Monitors

Use this skill when the user mentions contexts, monitors, inboxes, source types,
Reviewers context, workflow TUI, long-lived workflow watchers, PR review
automation, or connecting Pi agents to outside systems through code.

## Mental Model

- **Source type**: the outside world: GitHub, Linear, Slack, Fireflies, production
  systems, or any other event source.
- **Context**: a durable workflow place/type with defaults for repo source,
  default branch, model, thinking level, allowed tools, and session start
  policy.
- **Context session**: a visible visit to a context. It owns a shallow-clone
  workspace plus a Pi session file and can be waiting, running, focused,
  closed, archived, or failed.
- **Monitor**: deterministic connector code between the source type and a context.
  It polls or receives events, persists a cursor, dedupes, and emits inbox
  events.
- **Source**: the installed external connection where monitors reach the
  source type, such as GitHub auth/tooling, Slack auth, or Fireflies access.
- **Inbox**: a context inbox where monitor events land.
- **Route**: event-to-action rule that decides whether to materialize a
  `context_session`, run `tool_code`, or call another typed action.
- **Run**: manually entering a context or materializing a monitor-created
  context session. Manual fork runs preserve the parent conversation prefix
  for prompt-cache reuse.

## Core Rule

Keep event discovery in code and reasoning in agents.

Do not ask an LLM to decide whether a PR exists, whether a webhook arrived, or
whether a cursor advanced. Use deterministic tools/code for that. Invoke LLM
agents only after a route decides the event needs judgment, review, synthesis,
or implementation.

## Current Tools

- `tend` manages persisted context, source, monitor, and inbox definitions.
- `agent/contexts/*.mjs` contains contexts-as-code recipes. These recipes are the
  desired-state source for contexts, sources, inboxes, monitors, routes, and monitor
  policies such as working hours.
- Use `/tend scaffold <id>` or `monitor_runtime(action="scaffold_code")` to
  create a new manual context as editable code, then inspect `plan_code` before
  syncing unless the user asked for immediate sync.
- Durable recipe params live in `~/.pi/tend/recipe-params/` and are merged
  into future recipe list/plan/sync runs.
- Use `/tend params <id>` or `monitor_runtime`
  `get_recipe_params`/`set_recipe_params`/`clear_recipe_params` to inspect or
  change durable recipe knobs without hand-editing JSON.
- `inbox_events` persists and inspects monitor-emitted inbox events.
- `sessions` manages the context board and visible session lifecycle:
  board/list/get/enter/focus/start/send/detach/close/archive.
- `monitor_runtime` runs source checks, manual monitor ticks, route dispatch,
  code-recipe list/plan/sync, compatibility template installs, scheduler
  start/stop, CI job discovery, and runtime status.
- `/tend` shows registry status and supports board/session navigator
  subcommands.
- `tend` is the standalone fullscreen OpenTUI/Solid terminal board for users. It
  watches `~/.pi/tend` without being inside a Pi session and can
  enter/open/close/archive context sessions. Arrow keys/tab move selection,
  Enter opens, `n` creates a fresh run, `c` scaffolds a new context recipe,
  `r` refreshes, and `q`/Esc quits.
  The Node wrapper exits the board before launching `pi --session`, then
  redraws the board when Pi exits. Inside a context Pi session, `/tend
  detach` returns to the board while keeping the session alive through
  durable FIFO-backed background RPC. Agents and `tool_code` can use
  `sessions(action="detach")` for the same keep-running lifecycle
  action. Background start/send controls remain available for monitors and tools.
- `tool_code` runs bounded workflow actions over Pi tools.
- `subagent` runs single, parallel, chain, background, shared, isolated, and
  forked child agents.
- `pr-tools` is the preferred GitHub PR surface.

The current `tend`, `sessions`, `inbox_events`, and `monitor_runtime`
tools provide the registry, default Working Context, context board,
shallow-clone session entry, event log, manual tick, route dispatch, templates,
navigator, and scheduler foundation. The standalone `tend` helper
provides the global terminal surface outside any one Pi session. Direct
in-process execution of arbitrary non-session Pi tools still wants a future core
`executeTool` hook; PR contexts avoid that gap by materializing visible Pi
sessions instead of spawning hidden subagents.

## Template Contexts

- `working` is created by default. It has no monitors or routes; it is for manual
  runs and manual agents.
- `babysit-prs` reacts to authored PR events: configured CI job failures,
  conflicts, and requested changes. Babysitting is OPT-IN per PR: only PR
  numbers on the `watchedPrs` recipe param produce events and sessions, and
  the default is none. Choose PRs from the board's monitor card ("Watch PRs…")
  or `/tend monitor watch babysit-prs-github-prs --watched-prs 123,456`
  (full replacement; `--watched-prs none` clears). Both write the durable
  recipe param, so re-syncs keep the choice. Sync with
  `/tend sync babysit-prs`. Use `/tend discover-ci babysit-prs` to inspect
  live GitHub check-run job names, then `/tend plan babysit-prs --discover-ci`
  and `/tend sync babysit-prs --discover-ci` when the recipe should adopt the
  discovered watched jobs. Sync persists those jobs as recipe params so later
  automatic `sync all` runs keep using them.
- `reviewers` reacts to non-draft PRs from others only when Brian is requested
  for review or the PR has a configured code-owner label such as
  `owner:brian`. ADR-only and glossary-only PRs are manual, and already-reviewed
  PRs do not create first-time automatic reviews. It must prepare
  `ai-pr-review` findings only. It must not post, submit, comment, approve, or
  request changes without Brian's explicit approval. Sync with
  `/tend sync reviewers`.
- Compatibility install commands still exist, but they should sync the code
  recipes instead of acting as the source of truth.

## Reviewers Context Pattern

Use this pattern for "check for PRs, and when a new one opens, make an agent
review it":

1. Define a context named `reviewers`.
2. Define an inbox such as `reviewers-inbox`.
3. Check the GitHub source: `pr-tools` can see the target repo's PRs.
4. Define a GitHub monitor that polls deterministic PR metadata and stores a
   cursor/fingerprint. Use `pr-tools` inside the materialized review session
   for status, worktree, diff, and review-package operations.
5. Route `new_reviewable_pr` and `reviewed_pr_pushed` events to
   `context_session`.
6. Use `sessionKey: "review-pr:{pr}"` so new commits update the same visible
   reviewer session instead of creating duplicates.
7. Use `sessionStartPolicy: "automatic"` when reviews should begin
   immediately, or `manual` when the session should wait on the context board.
8. Keep review prompts focused on the LLM work. The monitor already knows which
   PR changed.

Starter flow:

```json
{"action":"plan_code","id":"reviewers"}
{"action":"sync_code","id":"reviewers"}
{"action":"discover_ci","id":"babysit-prs"}
{"action":"plan_code","id":"babysit-prs","discoverCi":true}
{"action":"sync_code","id":"babysit-prs","discoverCi":true}
```

Then:

```json
{"action":"source_check","id":"github-prs"}
{"action":"tick","id":"reviewers-github-prs"}
{"action":"dispatch","id":"reviewers-github-prs","deliver":true}
{"action":"start","id":"reviewers-github-prs"}
```

## Safety Invariants

- A context is not an OS sandbox. Actual safety is enforced by Pi permissions,
  typed tools, and the permission checker. Directory isolation comes from
  starting context sessions in shallow-clone workspaces.
- Monitors must preserve cursors and event fingerprints to avoid duplicate or
  missed work.
- Inbox events should use stable `dedupeKey` values so reruns do not create
  duplicate LLM review work for the same source-type state.
- Linked inbox events follow context session lifecycle: close completes the event,
  archive ignores it, failure fails it, and a newer event reusing the same
  session supersedes the previous open event.
- Monitor failures should be recorded and surfaced. Do not retry denied commands
  by changing their shape.
- Routes should pass explicit model, thinking, branch, session key, and prompt
  defaults into `context_session` or bounded `tool_code` actions.
- `context_session` routes and manual entries can override model/thinking per
  session; omit them to inherit the context defaults.
- `context_session` routes and manual entries can also override `allowedTools`
  and bash `permissions` per session. Omit them to inherit the context recipe.
- Legacy hidden `subagent` routes also pass through route or context
  `allowedTools` and bash `permissions`, but prefer `context_session` routes for
  durable, visible work.
- Reused shallow-clone workspaces default to `workspaceRefreshPolicy:
  "clean-only"`: clean clones fast-forward to the chosen branch, dirty/running
  clones are preserved and marked, and automatic starts are blocked when refresh
  fails. Use `"never"` only for contexts that intentionally keep a fixed clone.
- Context sessions apply their `allowedTools` as Pi active tools on
  `session_start`/focus. `tool_code` inherits that active tool scope by default,
  and any `tool_code.allowedTools` list is only a narrower subset.
- When a context supplies bash `permissions`, the session writes a
  replace-mode `.pi/permissions.json` inside the shallow clone so the context can
  narrow the global bash allow/deny profile.
- Fork runs keep agent-specific instructions in the task message so the
  inherited parent conversation remains the shared cache prefix.
- Monitor code should use typed tools (`pr-tools`, web/MCP tools, etc.) before
  shelling out.
- Switching away from a context session does not pause it. Running background
  sessions keep working until explicitly paused/stopped/closed.
- Use `/tend detach` as the normal way to return from a context Pi session
  to the standalone board without stopping the session. Ctrl-C is only an
  emergency exit path and should not be treated as a keep-running control.
- Use `sessions(action="detach")` when agent/tool code needs the same
  durable keep-running transition. Use `start` for normal Pi-runtime background
  work while the current Pi process is alive.
- Inside a Pi session, do not render the full context board. The session UI
  should show only the current context/session identity and state; the global
  board belongs to the standalone `tend` surface. `/tend` and
  `/tend board` inside a session should report only current context status.
- The standalone board controls background sessions through Pi RPC processes
  started behind per-session FIFOs under `~/.pi/tend/rpc`.
- Desired-state recipe sync must preserve runtime state: monitor cursors, source
  checks, inbox events, scheduler state, context sessions, and workspaces.
- New contexts should be born as code recipes, not raw registry JSON. Scaffold
  the recipe, inspect the plan, then sync it.
- From the standalone board, use `c` or `tend scaffold <id>` to create a
  new manual context. It writes editable code and syncs the board record by
  default; use `--no-sync` only when code-only scaffolding is intentional.
- Desired-state recipe sync must also preserve durable recipe params unless the
  user or agent explicitly replaces them.
- Recipes should expose local knobs through `paramSchema`; inspect
  `list_code`, `plan_code`, or `get_recipe_params` before editing recipe source
  for case-by-case choices such as Reviewers working hours or Babysit PRs CI
  jobs.
- Context board UI must stay recipe-owned. Put context-specific board sections in
  `context.board`, pointing at inbox events and configured fields. The board
  package should render generic sections/fields, not know about Reviewers or
  Babysit PRs by name.
- Monitor code should attach context-specific board summaries to inbox-event
  payloads, usually under `payload.event`; do not add PR-specific
  field formatters to the board package.
- Use `section.state` in `context.board` when a row needs a status badge. Map
  event payload values to recipe-owned labels, icons, and generic tones
  (`accent`, `success`, `warning`, `danger`, `muted`, `neutral`) instead of
  adding context-specific display logic to the board package.

## When Implementing

1. Read `agent/context/tend-monitors-plan.md`.
2. Keep future edits thin and vertical: improve one runtime path at a time
   rather than hiding work in broad rewrites.
3. Use `tool-code-workflows` for bounded action programs.
4. Use `pi-subagents` only for legacy hidden subagent routes or separate
   delegation work; Reviewers context should prefer visible context sessions.
5. Verify with syntax/type checks and a small dry-run or registry operation
   before claiming a slice works.
