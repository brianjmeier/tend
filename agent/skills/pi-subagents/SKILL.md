---
name: pi-subagents
description: Use Pi's native `subagent` tool for focused delegation, single/parallel/chain/background agent runs, isolated worktree directories, fork workspaces that inherit the parent conversation for prompt-cache reuse, and per-task model, thinking, and workspace settings. Use in Pi when the user asks for subagents, isolated agents, fork subagents, directory isolation, parallel Pi agents, or delegation through Pi rather than visible zellij panes.
---

# Pi Subagents

Use Pi subagents for native delegation inside Pi. They are not adjacent zellij panes, and they are not Codex `session-tools`.

## When To Use

- Delegate a focused investigation, implementation slice, review, or specialist pass to a workflow agent.
- Run multiple independent agents in parallel, up to 8 tasks with internal concurrency capped at 4.
- Chain agents so later steps receive `{previous}` output from earlier steps.
- Run one long independent task in the background.
- Give a child an isolated directory or forked branch worktree.
- Fork the parent conversation so children can share the parent prefix and hit provider prompt cache.

Prefer `session-tools` only when the user wants visible adjacent terminal sessions they can inspect or drive.

## Tool Shapes

Single agent:

```json
{
  "agent": "scout",
  "task": "Map the files involved in the auth flow and report the smallest safe edit."
}
```

Parallel agents:

```json
{
  "tasks": [
    { "agent": "scout", "task": "Inspect API routes only. Do not edit." },
    { "agent": "reviewer", "task": "Review the current diff for correctness risks. Do not edit." }
  ]
}
```

Chained agents:

```json
{
  "chain": [
    { "agent": "scout", "task": "Find the relevant code paths." },
    { "agent": "planner", "task": "Use this scout output to make the plan: {previous}" }
  ]
}
```

Background single agent:

```json
{
  "agent": "reviewer",
  "task": "Run an independent review of this branch and save concise findings.",
  "background": true,
  "resultKey": "branch-review"
}
```

Inspect saved or background results with `subagent_results`.

Goal-owned child:

```json
{
  "agent": "reviewer",
  "goal": "Review this branch for correctness risks and verify each finding against current files.",
  "task": "Use the reviewer role. Stay read-only and report actionable findings only.",
  "workspaceMode": "fork"
}
```

Restricted child:

```json
{
  "agent": "scout",
  "task": "Inspect the routing layer and report the smallest safe edit. Do not edit.",
  "workspaceMode": "fork",
  "allowedTools": ["read", "grep", "find", "ls", "bash"],
  "permissions": {
    "allow": ["pwd", "ls*", "rg*", "grep*", "find*", "sed*", "git status", "git diff*"],
    "deny": ["git push*", "rm*", "curl*"]
  }
}
```

## Options

Set these globally on the call, or per item inside `tasks` or `chain`:

- `goal`: optional child-owned objective. Use it when the child may need to
  continue across turns, perform a bounded audit, or prove completion before
  reporting back. Per-item `goal` overrides the top-level value.
- `agentScope`: `user`, `project`, or `both`; default is `user`. Use project agents only for trusted repositories.
- `cwd`: working directory for the child process.
- `model`: model override, for example `openai/gpt-5.5`.
- `thinking`: `off`, `minimal`, `low`, `medium`, `high`, or `xhigh`.
- `allowedTools`: tool allow-list for this child run. This overrides the agent
  frontmatter `tools:` list for the run; if `goal` is set, the runner adds
  `create_goal`, `get_goal`, and `update_goal`.
- `permissions`: per-child bash profile with optional `mode`, `allow`, and
  `deny`. Default `mode` is `replace`, which lets the parent narrow bash access
  without mutating the workspace. Use `merge` only when intentionally adding
  rules on top of the global/project profile.
- `workspaceMode`: `shared`, `isolated`, or `fork`.
- `baseRef`: git ref for isolated or fork worktrees; default is `HEAD`.
- `worktreeBaseDir`: base directory for isolated or fork worktrees; default is `/tmp/pi-subagents`.
- `resultKey`: optional key for saved result lookup.

## Workspace Modes

- `shared`: use the current or requested working directory.
- `isolated`: create a detached git worktree under `worktreeBaseDir`; the child must work only inside that directory.
- `fork`: create a branch worktree under `worktreeBaseDir`, launch the child with `pi --fork <parent-session>`, and pass agent-specific instructions in the task message so the inherited parent conversation stays as the shared prompt-cache prefix.

Use `fork` when several children should inherit the parent conversation and reuse cached prompt tokens. For best cache hits, keep the same provider/model where practical and put only child-specific instructions in the delegated task.

`fork` requires the parent Pi session to be persisted. If Pi reports that the parent session file is missing, stop and report that exact blocker; switch to `isolated` or `shared` only if the user accepts the loss of parent-conversation cache reuse.

## Coordination

- Prefer the structured `goal` field for the child-owned objective, then use
  `task` for concrete instructions, owned files or areas, edit permission, test
  expectation, and final output.
- When a role-scoped agent has a narrow `tools:` list, child runs with `goal`
  receive only the goal tools (`create_goal`, `get_goal`, `update_goal`) in
  addition to that role's normal tools.
- Subagents inherit the same Pi allow/deny plus checker permission layer as the
  main session unless the parent supplies a per-run `permissions` profile.
- Avoid asking two children to edit the same files unless one is explicitly review-only.
- Keep the main session responsible for synthesis, conflict resolution, and deciding what to merge.
- Use `isolated` or `fork` for implementation work that should not mutate the main directory while it is running.
- Use `background: true` only for single-agent tasks that can finish without live coordination.
- When a child asks for clarification, pause the delegated workflow and bring the question back to the user.
