# Tool Code Mode

## Goal

Move complex tool usage from one model-selected tool call at a time to a Code Mode-style surface:

- the model writes a small JavaScript program,
- the program can call any exposed Pi tool by name,
- the extension runs that program in a constrained runtime,
- every side effect still goes through the underlying Pi tool and its existing permission model.
- when launched from a context session, `tool_code` inherits the current active
  Pi tool scope by default; explicit `allowedTools` can only narrow that scope.

MCP is only one consumer of this. The same code surface can call `subagent`, `bash`, `read`, `edit`, `pr-tools`, `web_search`, `fetch_content`, MCP proxy/direct tools, and future tools. This makes it more powerful than Cloudflare-style MCP Code Mode and more general than dynamic workflow packages: workflows become normal code that can include subagents and any other tool.

## User-Facing Contract

The extension registers `tool_code`.

Generated code receives:

- `await tool(name, args)` for any captured tool.
- `await tools.name(args)` as shorthand when the tool name is a valid JavaScript property.
- `listTools()` for tool metadata visible inside the run.
- `args` for caller-provided JSON.
- `phase(title, { budgetMs })`, `parallel(thunks)`, `pipeline(items, ...stages)`,
  `workflow(name, args, opts)`, `checkpoint(prompt, opts)`, and
  `agent(prompt, opts)` for workflow orchestration.
- `agent(prompt, { goal, allowedTools, permissions })` for passing a
  child-owned objective, tool scope, and per-run bash profile through to the
  subagent primitive.
- `verify`, `judgePanel`, `loopUntilDry`, and `completenessCheck` for common review/research quality patterns.

The script has no `require`, no `process`, no filesystem globals, no `fetch`, no `Buffer`, no timers, and no dynamic code generation. The code can only affect the world through injected tools.

Examples:

```js
const files = await tools.grep({ pattern: "TODO", path: "src", limit: 20 });
return files.contentText;
```

```js
const review = await tools.subagent({
	agent: "security-reviewer",
	goal: "Audit this branch for concrete permission-model bypasses and verify each finding against code.",
	task: "Review the current permission model for bypasses.",
	workspaceMode: "isolated",
	allowedTools: ["read", "grep", "find", "ls", "bash"],
	permissions: {
		allow: ["pwd", "ls*", "rg*", "grep*", "find*", "sed*", "git status", "git diff*"],
		deny: ["git push*", "rm*", "curl*"],
	},
	model: "sonnet-4.6",
	thinking: "high",
});
return review.contentText;
```

## Safety Model

Tool Code Mode is not a raw Node scripting escape hatch.

- Generated code cannot import modules, read files, spawn processes, or use the network directly.
- Built-in file/search tools are synthesized for the active `cwd`.
- `bash` is intentionally not synthesized from Pi core; it comes from `permission-bash.ts`, so the allow/deny/checker model still governs shell commands.
- Subagent safety remains inside the `subagent` tool: shared, isolated, and fork modes keep their existing behavior.
- MCP auth, consent, rendering, and server lifecycle remain owned by `pi-mcp-adapter`; Code Mode calls the adapter's tools instead of talking to MCP servers directly.

## Implementation Shape

Pi's public extension API exposes `pi.getAllTools()` metadata, but not another tool's `execute` function. The repo-local implementation works around that without patching Pi core:

1. On first `tool_code` use or `/tool-code`, discover local extensions plus packages from `settings.json`.
2. Load each extension factory with a Jiti loader that aliases Pi runtime packages.
3. Capture `registerTool(...)` calls into a private registry instead of re-registering them with Pi.
4. Replay captured lifecycle hooks such as `session_start`, `session_tree`, and `session_shutdown`.
5. Add built-in `read`, `edit`, `write`, `grep`, `find`, and `ls` definitions for the active `cwd`.
6. Execute generated JavaScript in `node:vm` with only `tool`, `tools`, `listTools`, and `console` injected.
7. Route every tool call to the captured `ToolDefinition.execute(...)` using the current Pi extension context.
8. Return the script result, console output, tool trace, available tools, and load warnings.

This is a practical local implementation. A future Pi core hook like `executeTool(name, args, options)` would be cleaner and would let Code Mode reuse exactly the live registered tool definitions instead of capture-loading extension factories.

## Workflow Runtime

`tool_code` now includes the workflow primitives that matter most from dynamic workflow systems without making workflows a separate package:

- `background: true` starts a whole `tool_code` run and returns a run id.
- `tool_code_results` lists, inspects, cancels active background runs, and
  deletes run records or saved snippets. Cancel requests abort for active runs
  in the current Pi process; tools are expected to honor the signal. Persisted
  records from another/dead process remain inspectable or deletable but cannot
  be killed retroactively.
- `tool_code_results(action="pause" | "resume")` and `/tool-code pause|resume`
  cooperatively pause active background runs at tool boundaries. CPU-bound
  generated JavaScript cannot be frozen mid-loop; pauses take effect before the
  next captured tool call.
- `/tool-code` exposes compact human commands for status, run listing,
  inspection, saved snippets, active-run pause/resume/cancel, and deletes.
- `/tool-code runs`, `/tool-code get <id>`, and `/tool-code saved` render
  compact human-readable navigation views. The `tool_code_results` tool keeps
  returning JSON for agents and workflow code.
- `/tool-code types [filter]` renders TypeScript-style argument declarations
  from active captured tool schemas so generated workflow code can use concrete
  call shapes without broad prompt guessing.
- `tool_code_results(action="restart")` and `/tool-code restart <id>` create
  a new run from a prior run record. Restarts default to cache-friendly
  `resumeFrom` replay and can be forced fresh with `resume: false` or
  `/tool-code restart <id> --fresh`.
- Completed/failed/canceled background runs publish a compact
  `tool-code-completion` session entry and UI notification with id, status,
  tool-call count, phases, and a result/error preview.
- run records are persisted under `~/.pi/tool-code/runs`.
- `saveAs` stores reusable snippets under `~/.pi/tool-code/saved`; `saved` runs them later.
- `/workflow` and `/workflows` provide a generic saved-workflow registry:
  list/get/delete saved snippets and run them foreground or background with
  optional JSON args.
- Saved snippets can opt into dedicated slash aliases with
  `slashCommands: ["name"]` when saved. Aliases are registered at startup and
  after saving, then run the current saved snippet through
  `/<name> [--background|--foreground] [--args JSON]`.
- Generated code can compose saved workflows with `workflow(name, args, opts)`.
  Nested saved workflows create their own run records, inherit the parent
  cancellation signal, and can only use the parent run's allowed tool scope or
  a narrower subset.
- `phase(title, { budgetMs })` records structured phase timings in run records.
  Budgets are enforced at `tool_code` tool boundaries and surfaced in run
  listings, run details, result text, and background completion notifications.
  The compact `/tool-code` navigator computes current elapsed time for
  unfinished phases when refreshed.
- `checkpoint(prompt, opts)` calls the active ask-user tool for human approval
  gates. It fails closed when no ask-user tool is available or when a required
  checkpoint does not return approval. Because it is a normal tool call, a
  resumed run can replay the recorded answer for unchanged-prefix workflows.
- `validateOnly: true` checks generated source without saving or executing it.
  Normal runs also prerun syntax and blocked direct runtime globals such as
  `require`, `process`, `fetch`, timers, and `globalThis`; scripts must use Pi
  tools instead.
- usage from traced tool details, especially subagent `results[*].usage`, is
  aggregated into run details, result text, run listings, and background
  completion notifications when available.
- `resumeFrom` replays unchanged-prefix tool calls from a prior run by stable `{tool,args}` hash.
- `schema` validates the final returned value with a small JSON Schema subset.
- tool traces keep compact previews while generated code receives full tool output.

## Relationship To Cloudflare Code Mode

Cloudflare Code Mode converts MCP tools into a TypeScript API and runs model-generated code inside Dynamic Workers. Dynamic Workers provide a secure runtime boundary with explicit bindings.

The Pi version uses the same binding idea, but widens the binding set from MCP tools to all Pi tools. The local runtime is `node:vm`, which is acceptable for a personal trusted-agent setup but not a production-grade untrusted-code sandbox. A hardened version should move execution into a separate worker process, OS sandbox, or remote worker runtime.

## Relationship To Dynamic Workflows

`@quintinshaw/pi-dynamic-workflows` is close in implementation style:

- it accepts generated JavaScript,
- validates/parses scripts,
- manages concurrent agent work,
- tracks resumable/background state,
- exposes UI and cost accounting.

Tool Code Mode should not copy the concept wholesale. The useful overlap is the runtime manager: validation, traces, resumability, background execution, and UI affordances. The key difference is that Tool Code Mode treats workflows as code over the whole Pi tool surface rather than a separate workflow-only feature.

## Relationship To Contexts And Monitors

Pi contexts and monitors are the long-lived workflow layer above `tool_code`.

- Contexts define durable agent contexts.
- Context sessions are visible Pi sessions backed by shallow-clone workspaces.
- Sources describe installed source type access, such as GitHub auth plus PR tooling.
- Monitors do deterministic source type watching, cursor persistence, dedupe, and inbox-event creation.
- Inboxes hold event inbox state.
- Routes decide which action to run, with `context_session` as the default for long-lived review work.
- Runs enter a context manually or materialize a monitor-created session.

`tool_code` should stay the bounded action runner. `monitor_runtime` owns source checks, manual monitor ticks, inbox event creation, `context_session` materialization, and scheduler controls. A monitor may route an event to a saved `tool_code` snippet, but raw `tool_code` should not be the durable scheduler because it intentionally has no timers and no direct external IO except through tools.

For non-session actions, Pi still lacks a public in-process `executeTool(name, args)` hook, so route dispatch records exact tool action requests and can deliver them as follow-up instructions to the main session. Reviewers Context no longer depends on that gap: its routes create or reuse visible Pi context sessions through `sessions`.

## Open Improvements

- Add a richer fullscreen `/workflows` or `/tool-code` TUI if the compact
  command navigator is not enough.
- Add richer fullscreen per-phase budget UI if compact command refreshes are not enough.
- Replace non-session monitor follow-up delivery with direct `executeTool` dispatch when Pi core exposes a safe hook.
- Add a Pi core `executeTool` hook to remove capture-loading.
- Consider a hardened worker-process runtime for stronger isolation.
