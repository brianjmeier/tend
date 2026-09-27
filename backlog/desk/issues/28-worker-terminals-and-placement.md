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

- 2026-09-27 — Corrected custody and reach review (proposal, no Shells placement decision):

  **Established path.** A context closure or the user can call the one
  catalogued `sessions.spawn` verb with `launch` to create an ordinary shell or
  CLI session. It does not require a configured agent program. The context's
  declared machine and `Terminal` adapter own the process; the daemon commits
  the session record before returning its ID, without waiting for the command
  to exit. The viewer attachment is a separate, disposable client. This uses
  the existing session lifecycle rather than a second Worker process store.
  Evidence: `packages/tend/src/handle.ts` (`Launch`, `sessions.spawn`),
  `packages/tend/src/machines.ts` (`Terminal`),
  `apps/daemon/src/sessions/session-host.ts` (`spawnInto`), and
  `docs/rebuild-plan.md` §§5 and 10.

  **Current authority.** A Worker session cannot directly spawn, kill, write
  to, or resize a sibling session through its agent toolset. The context may
  expose a context-accessible action that checks `ctx.caller` and invokes its
  own `tend.sessions.spawn` or `kill` verb; the human can use the user verb.
  `sessions.attach` returns an attach command as an open read to holders of
  the private daemon socket. It does not check an agent's ownership of the
  named session, so its session ID is not an access token or an isolation
  boundary. The built-in attachment stream's open/write/resize/close routes
  are limited to the user or a paired device and bind subsequent controls to
  that viewer's lease. Evidence: `docs/rebuild-plan.md` §§5 and 7,
  `packages/tend/src/catalogue.ts`,
  `apps/daemon/src/transport/procedures.ts`,
  `apps/daemon/src/transport/daemon-server.ts`, and
  `apps/daemon/src/sessions/terminal-attachments.ts`.

  **Launch facts to resolve.** The authored `launch.env` is retained in the
  durable session record for revive. Do not put secrets in it or claim that
  snapshots, storage, errors, or logs have a general secret-redaction contract.
  A generic launch's `cwd` is passed to the adapter; omitted `cwd` does not
  mean the Worker's workspace, and this path is not automatically resolved or
  restricted to that workspace. The context action must derive the Worker's
  path on its owning machine and apply its own admission policy. Define
  environment limits, secret handling, and cwd validation before accepting
  arbitrary Worker-supplied launch values.

  **Smallest behavior-first slice.** Add an authored Worker-context action
  which authenticates its caller, chooses one Worker workspace, and calls
  `tend.sessions.spawn({ displayName, parent: caller.sessionId, launch })`
  with an explicit cwd and a bounded, non-secret environment. Test two
  independent long-running commands: each call returns a distinct durable
  ID while both processes remain alive; a wrong-context agent cannot invoke
  the action; failed or interrupted spawn leaves no orphan. Then DK-26 can
  lend the existing user attachment panel to the Worker desk beside its
  conversation or file, with desktop and iPad proof. This is a partial DK-28
  slice, not proof that the Worker can yet control every child terminal.

  **Remaining contract.** Specify an authenticated, long-lived process I/O
  path for Worker input and resize, and an authorized stop action. Reuse the
  one session/adapter custody and the one SDK/action catalogue; do not start
  a new attachment process on every write or add a separate Worker process
  manager. Prove identity and reach for every operation, output and concurrency
  bounds, cancellation, exit reporting, and daemon restart/reconnect behavior
  before claiming the outcome. Keep A-13 open: prototype both the Worker
  region and Shells station doors; Brian chooses placement after comparison.
