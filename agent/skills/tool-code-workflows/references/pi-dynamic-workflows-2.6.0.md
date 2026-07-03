# pi-dynamic-workflows 2.6.0 Mapping

Source inspected on 2026-06-15:

- npm package: `@quintinshaw/pi-dynamic-workflows@2.6.0`
- npm tarball shasum: `d4a68ec9fe1c46c242e1ffdf91444ae1bebab59b`
- repository: `https://github.com/QuintinShaw/pi-dynamic-workflows`
- key files: `README.md`, `extensions/workflow.ts`, `src/workflow-tool.ts`, `src/workflow.ts`, `src/workflow-manager.ts`, `src/deep-research.ts`, `src/adversarial-review.ts`, `src/worktree.ts`

## Capability Map

| pi-dynamic-workflows capability | Use case | Tool Code status |
| --- | --- | --- |
| `workflow` tool runs JS in a sandbox | Write orchestration code instead of hand-driving every step | Covered by `tool_code`, with broader access to any captured Pi tool plus lightweight source validation |
| `agent(prompt, opts)` | Spawn isolated subagents | Covered via `tools.subagent({ agent, task, ... })` |
| `parallel(thunks)` | Fan out independent subtasks | Covered via one `subagent` call with `tasks`, or `Promise.all` over tools |
| `pipeline(items, ...stages)` | Sequential stages per item, parallel across items | Covered with JS loops plus `subagent` calls |
| `phase(title)` and live progress | Group agents in UI by workflow phase | Partial: `phase(title, { budgetMs })` logs phases, records timings, enforces budgets at tool boundaries, and compact `/tool-code` navigation computes current elapsed time when refreshed; no fullscreen phase TUI |
| per-agent `tier` / `model` | Cheap scouts, expensive synthesis | Partial: use explicit `model`/`thinking`; no tier registry in `tool_code` |
| `agentType` registry | Named tool/model/prompt bundles | Partial: use named Pi agents; tool allow/deny is controlled by agent definitions and permission layer |
| `isolation: "worktree"` | Conflict-free branch worktrees | Covered via `workspaceMode: "isolated"`; use `fork` for cache-friendly branch worktrees |
| forked parent conversation | Prompt-cache reuse for children | Stronger locally: `workspaceMode: "fork"` explicitly forks parent Pi session |
| background workflow manager | Return immediately, later deliver result | Partial: `tool_code background: true` records a run, returns an id, publishes compact completion entries, and has compact `/tool-code` navigation commands; no fullscreen TUI yet |
| `/workflows` TUI and task panel | Inspect/pause/stop/restart runs | Partial: inspect/pause/resume/cancel/restart are available through `tool_code_results` and compact `/tool-code` navigator commands; no fullscreen TUI yet |
| journaled resume | Replay unchanged completed agents after interruption | Partial: `resumeFrom` replays unchanged-prefix tool calls by stable `{tool,args}` hash |
| saved/nested workflows | `/name` commands and workflow composition | Mostly covered: `saveAs`/`saved` snippets, generic `/workflow` registry, opt-in `slashCommands` aliases, and generated-code `workflow(name, args, opts)` composition |
| token/cost accounting | Real usage per agent and totals | Partial: `tool_code` aggregates common usage fields from traced tool details, especially subagent results; richer per-phase/live cost UI is not built |
| `verify`, `judgePanel`, `loopUntilDry`, `completenessCheck` | Quality-pattern standard library | Covered as injected `tool_code` helpers |
| `checkpoint()` | Human approval gate inside workflow | Covered via the active ask-user tool, fail-closed approval parsing, and `resumeFrom` replay of the recorded answer |
| `/deep-research` | Query planning, web gather, cross-check, report | Achievable with helpers plus web tools/subagents; not packaged as a command |
| `/adversarial-review` | Findings then skeptical reviewer panel | Achievable with `verify`/parallel subagents; not packaged as a command |
| `/effort` and `/ultracode` | Standing auto-workflow mode | Not covered; do not add as default behavior without explicit user decision |

## Use Cases To Preserve

### Codebase-Wide Audit

Pattern:

1. discover files or modules
2. fan out per file/check
3. run skeptical verifier
4. synthesize prioritized findings

Tool Code implementation:

- use `grep`/`find`/`bash` for discovery
- use `subagent` parallel `tasks`
- use `workspaceMode: "fork"` or `"isolated"` for risky edits
- use final `reviewer`/`security-reviewer` synthesis

### Deep Research

Pattern from `src/deep-research.ts`:

1. planning agent produces diverse queries
2. parallel researchers search/fetch sources
3. verifier groups claims and discards weak claims
4. reporter writes cited answer

Tool Code implementation:

- call web tools directly when simple
- delegate source gathering to subagents when reading/searching is involved
- require source URLs in every child result
- run a final cross-check agent before report

### Adversarial Review

Pattern from `src/adversarial-review.ts`:

1. investigator lists concrete findings
2. N skeptical reviewers try to refute each finding
3. keep only findings above agreement threshold
4. synthesize final report

Tool Code implementation:

- use one investigation subagent
- use `subagent` parallel tasks for reviewers
- parse lightweight `real=true/false` or JSON-ish output
- synthesize only survivors

### Large Refactor Or Exploration

Pattern:

1. split ownership by files/modules
2. run isolated workers
3. inspect artifacts/results
4. merge intentionally in the main session

Tool Code implementation:

- use `workspaceMode: "fork"` for cache reuse and branch worktrees
- give every child explicit file ownership
- do not auto-merge child worktrees
- main session remains responsible for final edits/commit

## Gaps Worth Building Later

Mostly implemented:

- `tool_code` run records persisted under `~/.pi/tool-code/runs`
- unchanged-prefix replay for completed tool/subagent calls
- reusable helper library injected into `tool_code`: `parallel`, `pipeline`, `verify`, `judgePanel`, `loopUntilDry`, `completenessCheck`
- background `tool_code` runs with `tool_code_results`
- cooperative pause/resume for active background runs at tool boundaries
- compact completion entries when background runs finish, fail, or are canceled
- restart from persisted run records, defaulting to cache-friendly `resumeFrom` replay
- compact human `/tool-code` run and saved-workflow navigator commands
- generic `/workflow` and `/workflows` command registry for saved snippets
- opt-in per-snippet slash aliases through saved `slashCommands`
- nested saved workflow composition through `workflow(name, args, opts)`
- compact active-tool TypeScript declarations with `/tool-code types [filter]`
- structured phase timings and tool-boundary phase budget checks
- compact refreshed phase elapsed/budget display in `/tool-code` navigation
- `checkpoint()` human approval helper backed by ask-user
- source validation preflight and `validateOnly` diagnostics
- aggregate usage summaries from traced tool details
- optional per-snippet aliases or skill-backed workflow prompts

Still high leverage:

- a fullscreen `/workflows` TUI only if compact commands prove insufficient
- richer fullscreen per-phase budget display
- richer live cost/usage display

Lower priority:

- animated editor trigger
- ultracode standing mode
- full `/workflows` TUI clone

## Safety Notes

- Prefer explicit `allowedTools` for workflow code over broad tool access.
- Do not auto-enable a standing workflow trigger; it changes every substantive turn.
- Keep generated workflow code deterministic enough that later replay remains possible if persistence is added.
- Treat project-local agents as trusted-code execution surfaces; require explicit approval when enabling them.
