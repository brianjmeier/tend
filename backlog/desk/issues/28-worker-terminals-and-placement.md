# DK-28 — Workers can own several terminals beside their work

ID: DK-28
Status: needs-triage
Type: task
Priority: P1 (proposed; Brian asked to review priorities before implementation)
Created: 2026-09-26
Blocked by: [DK-26](26-terminal-region.md) for the desk region contract
Spec: [The Worker desk](../spec.md)

## Problem

Shells opens a login-shell session, while a Worker's file and conversation
regions have no terminal it or the human can open at that Worker's path. Brian
wants a Worker to start and manage several interactive commands, CLIs, and
background processes without waiting for them to exit. The human must be able
to open a terminal beside that Worker's other regions. DK-26 already owns the
desk terminal slot; this ticket owns process custody and the author/user verbs.

## Outcome

One Worker can create, name, show, write to, resize, and close multiple
terminal processes on its own machine and at its own workspace path. A process
can keep running while the Worker continues its turn or the user works in
another region. The user can open any of those terminals beside the file,
board, or conversation, and can open a new terminal at the Worker's path.

## Acceptance criteria

- [ ] Specify the process owner, stable terminal IDs, cwd and environment
  rules, output retention, bounded concurrency, cancellation, exit status,
  reconnect, and daemon-update behaviour before implementing the UI.
- [ ] Expose plain async authoring operations for a Worker to start and
  manage terminals. Long-running commands return a handle promptly; the
  Worker can keep using its conversation and other tools. No process is
  spawned once per SDK call and no Tend core path interprets a Worker goal.
- [ ] Verify the human can open a terminal in the Worker's path, keep it live
  while panes tuck or tabs change, manage several terminals, and place one
  beside the Worker conversation or file. Machine and path are clearly named.
- [ ] Define who may send input or stop a process, and how the user sees what
  the Worker started. A terminal from one Worker or machine must not attach
  to another by guessing an ID.
- [ ] Prototype both a Worker desk region and a standalone Shells station
  entry with the same terminal process, then test/discuss whether Shells
  should remain a station, become a Worker region only, or offer both doors.
  Do not remove Shells until this decision is recorded and migration is safe.
- [ ] Desktop and iPad proof covers side-by-side layout, several terminal
  tabs, interactive CLI input, a background process, failure/exit, and
  reconnect. DK-27's clipboard and colour requirements apply here too.

## Reference and dependencies

Codex's official [exec-server protocol](https://github.com/openai/codex/blob/main/codex-rs/exec-server/README.md)
uses caller-chosen process IDs, PTY-backed starts, asynchronous output,
write/read/terminate operations, and destination-owned resumption. Its
[app-server command execution](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/command_exec.rs)
shows separate PTY process custody and input/resize control. These are
patterns to evaluate, not an API contract to copy into Tend.

DK-26's older checkbox asking whether a desk terminal is wanted is answered
by Brian's 2026-09-26 request. DK-25 owns the `⌘T` shortcut decision.

## Comments
