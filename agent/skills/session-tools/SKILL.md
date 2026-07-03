---
name: session-tools
description: Manage adjacent interactive Codex or OpenCode sessions through the user's `~/.codex/scripts/session-tools.sh` zellij helper. Use when the user asks to split work across terminal sessions, open or message another session, continue in a new pane, coordinate multiple visible agents, or manage parallel CLI sessions outside the current agent/subagent tool.
---

# Session Tools

Use this skill when the user wants visible, user-owned CLI sessions in adjacent zellij panes. This is different from an internal subagent: a session created here appears in the terminal UI, keeps its own conversation, and must be coordinated explicitly by the main session or the user.

## Tool

The helper is:

```bash
~/.codex/scripts/session-tools.sh
```

Supported commands:

```bash
bash ~/.codex/scripts/session-tools.sh create [--name NAME] [--cli CLI]
bash ~/.codex/scripts/session-tools.sh send PANE_ID "MESSAGE"
```

Defaults:
- `create` starts `codex` unless `--cli` is provided.
- `create` requires zellij. If `$ZELLIJ_PANE_ID` is unset or creation fails, tell the user to open another terminal manually and run the intended CLI.
- `create` prints the pane id. Save that id before sending work.
- `send` types the message into the target pane and presses Enter.

## Use It For

- User-requested parallel visible sessions.
- Continuing from a handoff in a separate pane.
- Assigning independent investigation or implementation slices when the user wants multiple live sessions they can inspect.
- Starting a different CLI, for example `--cli opencode`, when the user asks for that.

Prefer built-in subagents for quick contained analysis that does not need to be visible in the terminal. Prefer Pi subagents with isolated or fork workspaces when directory isolation, branch worktrees, or parent-conversation prompt-cache reuse matter.

## Coordination Rules

- Do not spawn sessions as a default workflow. Use this only when the user asks for multiple sessions, a new pane, a visible continuation pane, or visible parallel work.
- Before spawning, identify the purpose of each session and the files or area it owns.
- Assume adjacent sessions share the same current working tree unless you explicitly arrange otherwise in the prompt.
- Avoid assigning two sessions to edit the same files.
- Tell each spawned session whether it may edit, test, commit, or only investigate.
- Do not ask spawned sessions to commit unless the user explicitly requested that.
- Keep this session responsible for the overall state: summarize spawned session ownership, collect results, and reconcile conflicts.

## Pattern

Create a pane:

```bash
PANE=$(bash ~/.codex/scripts/session-tools.sh create --name focused-name)
```

Send a task:

```bash
bash ~/.codex/scripts/session-tools.sh send "$PANE" "Task prompt here."
```

Good task prompts are narrow and self-contained:

- State the objective.
- State owned files, packages, or areas.
- State files or areas to avoid.
- State whether to edit or only report findings.
- State the expected final response.

After creating sessions, report the pane names or ids and what each session is doing.
