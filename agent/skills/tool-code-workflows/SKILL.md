---
name: tool-code-workflows
description: Use Pi `tool_code` for dynamic workflow-style orchestration: fan-out/fan-in subagents, multi-perspective review, deep research, audit pipelines, branch/fork-isolated agents, and parity checks against pi-dynamic-workflows-style use cases without installing that package.
---

# Tool Code Workflows

Use this skill when the user asks for dynamic workflows, workflow-style orchestration, `pi-dynamic-workflows` parity, fan-out/fan-in agents, deep research workflows, adversarial review workflows, or reusable multi-agent patterns in Pi.

If the user asks for contexts, monitors, inboxes, source type watchers, durable PR monitors, or The Reviewers Context, load `tend-monitors` too. In that model, `tool_code` is the bounded action runner; `monitor_runtime` owns source checks, monitor ticks, cursors, inbox events, route dispatch requests, and scheduler controls.

## Core Rule

Prefer `tool_code` over installing a dedicated workflow package when the task needs code-driven orchestration over the full Pi tool surface.

`tool_code` can call any captured Pi tool, so workflow code can combine:

- `subagent` and `subagent_results`
- `contexts` registry operations
- permissioned `bash`
- file/search/edit tools
- PR tools
- web access tools
- MCP adapter tools
- future Pi tools

Use ordinary direct tools instead when the task is a single simple read, edit, command, or subagent call.

## Mental Model

`pi-dynamic-workflows` exposes a specialized `workflow` tool with globals like `agent()`, `parallel()`, `pipeline()`, `phase()`, and quality helpers.

In this setup, use `tool_code` as the general runner:

- `agent(prompt, opts)` -> `await tools.subagent({ agent, task, ...opts })`
- `parallel([...])` -> one `tools.subagent({ tasks: [...] })` call, or `Promise.all([...])` over independent tool calls
- `pipeline(items, stages...)` -> JavaScript loops that call tools stage by stage
- `phase()` / `log()` -> `console.log()` plus clear subagent labels/result keys
- `checkpoint(prompt, opts)` -> human approval through the active ask-user tool
- `tier` / `model` -> explicit `model` and `thinking` on subagent calls
- child objectives -> explicit `goal` on `agent(prompt, opts)` or
  `tools.subagent({ goal, ... })`
- child tool scope -> explicit `allowedTools` on `agent(prompt, opts)` or
  `tools.subagent({ allowedTools, ... })`
- child bash boundary -> explicit `permissions: { mode, allow, deny }` on
  `agent(prompt, opts)` or `tools.subagent({ permissions, ... })`
- `isolation: "worktree"` -> `workspaceMode: "isolated"`
- cache-friendly forked children -> `workspaceMode: "fork"` with the same provider/model where practical
- background work -> `tool_code` `background: true` for whole workflows; `subagent` `background: true` for single long-running child agents
- saved workflows -> `tool_code` `saveAs` and `saved`
- saved slash aliases -> `tool_code` `saveAs` with explicit `slashCommands`
- nested saved workflows -> `await workflow(name, args, opts)`, inheriting and
  narrowing the parent tool scope
- resume -> `tool_code` `resumeFrom` replays unchanged-prefix tool results from a prior run

## Workflow Checklist

1. Decompose only when the task has independent slices, perspectives, files, or research angles.
2. Start by calling `listTools()` if tool names are uncertain.
3. Put file ownership, edit permission, model, thinking, and workspace mode in every child prompt.
4. Set `goal` for any child expected to continue across turns or verify a
   bounded objective independently.
5. Set `allowedTools` and `permissions` when a child needs a narrower run
   boundary than its role defaults.
6. Prefer `workspaceMode: "fork"` when children should inherit the parent conversation prefix for prompt-cache reuse.
7. Prefer `workspaceMode: "isolated"` when children may edit or experiment and parent-cache reuse is not important.
8. Use a final synthesis subagent or main-session synthesis after fan-out results.
9. Check `isError`, null-like outputs, and `details.results[*].usage` before trusting the result.
10. Return compact JSON-serializable output from `tool_code`; do not dump every child transcript into chat.

## Important Gaps

`tool_code` covers the orchestration use cases, but it is not a full clone of `pi-dynamic-workflows` today.

Missing or partial:

- no `/workflows` TUI
- arbitrary non-session monitor route execution still wants a future Pi core `executeTool` hook; `context_session` routes materialize visible sessions directly today, while other route types can record exact action requests and deliver them as follow-up instructions
- no fullscreen live per-phase budget navigator, though compact `/tool-code`
  navigation computes elapsed/budget state when refreshed
- no fullscreen `/workflows` TUI; compact `/tool-code` run navigation is available

Now covered:

- workflow run records under `~/.pi/tool-code/runs`
- basic unchanged-prefix replay with `resumeFrom`
- saved snippets under `~/.pi/tool-code/saved`
- generic saved-workflow slash registry with `/workflow` and `/workflows`
- opt-in per-snippet slash aliases with `slashCommands` when saving workflows
- nested saved workflow composition with `workflow(name, args, opts)`; nested
  runs get their own persisted run records and cannot widen parent `allowedTools`
- compact active-tool TypeScript declarations with `/tool-code types [filter]`
- active background run cancellation with
  `tool_code_results({ action: "cancel", id })`
- cooperative background pause/resume at tool boundaries with
  `tool_code_results({ action: "pause" | "resume", id })`
- restart a persisted run with cache-friendly replay using
  `tool_code_results({ action: "restart", id })`; pass `resume: false` for a
  fresh rerun
- compact `/tool-code` commands: `runs`, `get <id>`, `saved`, `cancel <id>`,
  `pause <id>`, `resume <id>`, `restart <id>`, `delete-run <id>`, and
  `delete-saved <name>`
- human-readable `/tool-code runs`, `/tool-code get <id>`, and
  `/tool-code saved` navigator views; `tool_code_results` remains JSON for
  agents/workflow code
- compact background completion entries and notifications
- `parallel`, `pipeline`, `agent`, `checkpoint`, `phase`, `verify`, `judgePanel`, `loopUntilDry`, and `completenessCheck`
- `phase(title, { budgetMs })` records phase timings and fails after a phase
  crosses its budget at a tool boundary
- compact `/tool-code` navigation computes live elapsed/budget state for
  unfinished phases when refreshed
- `checkpoint(prompt, opts)` fails closed unless the active ask-user tool
  returns approval; replay can reuse the recorded checkpoint answer when the
  unchanged prefix is resumed
- `validateOnly: true` validates generated source without saving or executing
  it; normal runs prerun syntax and blocked direct runtime globals before
  saving snippets or running code
- usage from traced child/tool details is aggregated into `details.usage`,
  result text, background completion notifications, and run listings when
  available
- `agent(prompt, { goal })` child-goal passthrough to the subagent primitive
- `agent(prompt, { allowedTools, permissions })` child tool and bash boundary passthrough to the subagent primitive
- workflow-level `background: true` plus `tool_code_results`
- final `schema` validation for returned values

When the user asks whether a use case is achievable, answer separately for:

- achievable now with `tool_code`
- achievable now with a small helper pattern in the skill
- needs new `tool_code` runtime work

For the audited `@quintinshaw/pi-dynamic-workflows@2.6.0` mapping, read `references/pi-dynamic-workflows-2.6.0.md`.

## Patterns

### Multi-Perspective Review

```js
const topic = "Review the current branch for correctness, tests, and security risks.";
const result = await tools.subagent({
  workspaceMode: "fork",
  model: "openai/gpt-5.5",
  thinking: "high",
  tasks: [
    { agent: "reviewer", task: `${topic}\nFocus only on correctness and regressions.` },
    {
      agent: "security-reviewer",
      goal: "Audit this branch for concrete abuse/security risks and verify each finding against code.",
      task: `${topic}\nFocus only on abuse/security boundaries.`
    },
    { agent: "failure-mode-reviewer", task: `${topic}\nFocus only on failure modes and missing tests.` }
  ],
  resultKey: "workflow-review"
});

return {
  ok: !result.isError,
  summary: result.contentText,
  usage: result.details && result.details.results
    ? result.details.results.map((r) => ({ agent: r.agent, usage: r.usage, model: r.model }))
    : []
};
```

### Codebase Audit Pipeline

```js
const files = await tools.grep({ pattern: "export async function|router\\.|createRoute", path: "src" });
const candidates = String(files.contentText || "")
  .split("\n")
  .map((line) => line.split(":")[0])
  .filter(Boolean);
const uniqueFiles = Array.from(new Set(candidates)).slice(0, 8);

const audit = await tools.subagent({
  workspaceMode: "isolated",
  tasks: uniqueFiles.map((file) => ({
    agent: "scout",
    task: `Audit ${file} for missing auth, unsafe data access, and brittle tests. Do not edit. Return JSON-ish findings.`
  })),
  resultKey: "workflow-audit"
});

const synthesis = await tools.subagent({
  agent: "reviewer",
  task: `Synthesize and de-duplicate these audit results. Prioritize only actionable findings.\n\n${audit.contentText}`,
  resultKey: "workflow-audit-synthesis"
});

return { files: uniqueFiles, audit: audit.contentText, synthesis: synthesis.contentText };
```

### Adversarial Verification

```js
const claim = "The current implementation safely isolates fork subagents.";
const votes = await tools.subagent({
  tasks: [1, 2, 3].map((i) => ({
    agent: "reviewer",
    task: `Try to refute this claim. Default to false if evidence is weak.\nClaim: ${claim}\nReturn: real=<true|false> and reason.`
  })),
  resultKey: "workflow-claim-votes"
});

return votes.contentText;
```

## Design Notes

- Keep workflow code deterministic where possible: no timers, network only through tools, and stable task ordering.
- Use `phase(title, { budgetMs })` around expensive parts when a workflow
  should leave timing evidence or stop after a bounded phase crosses its
  budget.
- Use `checkpoint(prompt, opts)` before irreversible or human-sensitive steps.
  It requires the ask-user tool to be installed and allowed; if the run cannot
  ask or cannot parse approval, it stops instead of assuming yes.
- Use `allowedTools` on `tool_code` when the workflow should have a small tool surface.
- Use `validateOnly: true` when drafting or reviewing a reusable saved
  workflow before it should be saved or executed.
- For unstable fan-out, lower concurrency by using one `subagent` `tasks` call instead of many `Promise.all` tool calls; Pi subagent concurrency is capped internally.
- Inspect runs with `tool_code_results({ action: "list" })` and `tool_code_results({ action: "get", id })`.
- Humans can use `/tool-code runs`, `/tool-code get <id>`, and
  `/tool-code saved` for the same inspection flow.
- Use `/tool-code types [filter]` before writing reusable workflow code when
  concrete tool argument shapes matter.
- Cancel stale active background workflows with
  `tool_code_results({ action: "cancel", id })` before deleting their run
  records. Humans can use `/tool-code cancel <id>`. Cancel only controls runs
  still active in the current Pi process.
- Pause active background workflows with `tool_code_results({ action: "pause", id })`
  and resume with `tool_code_results({ action: "resume", id })`. Pauses take
  effect before the next captured tool call, not inside CPU-bound generated JS.
- Save reusable snippets with `saveAs`, rerun with `saved` or
  `/workflow <name>`, and use `resumeFrom` only when the script's earlier tool
  calls are intentionally unchanged.
- Add `slashCommands: ["alias"]` with `saveAs` only when a workflow should have
  a durable shortcut like `/alias`; aliases run the current saved snippet and
  accept `--background`, `--foreground`, and `--args JSON`.
- Compose durable saved snippets with `await workflow("name", args, opts)` when
  it is clearer than inlining code. `opts.allowedTools` can only narrow the
  parent run's tool scope; it cannot grant extra tools.
- If a workflow becomes durable and reused, turn it into a skill pattern or slash prompt before building a full runtime feature.
