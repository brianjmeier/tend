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

- 2026-09-27 — Process-custody review (proposal; no placement decision):

  ### Proposed ownership and authorization

  Treat a Worker terminal as an ordinary Tend session on the Worker's declared
  machine and terminal adapter. The machine daemon asks the adapter to spawn
  and owns the admission/commit/retirement handshake already used by
  `sessions.spawn`; the adapter (Zellij or tmux) owns the OS process across
  daemon updates. A viewer PTY is only an attachment client. The Worker remains
  an ordinary conversation session. A terminal's association to a Worker is
  authored context data or generic `parentId` lineage; Tend core must not infer
  a Worker goal, terminal label, or product placement from it. The person can
  discover and attach through the normal session list and `sessions.attach`
  path.

  The context's trusted code chooses which sessions its agent may create and
  manage. Direct agent calls remain limited by the session credential and
  procedure catalogue. A terminal ID is a daemon-issued session ID, scoped in
  every operation by authenticated caller reach; an ID by itself never grants
  access. Human input and resize travel through the device-bound attachment
  lease. Only an authorized user affordance or the owning context's explicit
  action may kill/archive another session. An agent can stop only a terminal
  it created or that the context deliberately grants through an action.

  | Concern | Proposed contract | Boundary / decision still needed |
  | --- | --- | --- |
  | Process owner | Declared machine daemon admits and commits spawn; configured `Terminal` adapter creates and owns the durable process. A viewer PTY is only an attachment client. | Confirm whether a context-created terminal session is the intended public representation for each Worker command. |
  | Stable identity | Use the daemon-issued session ID as the public terminal handle; adapter's `TerminalSessionId` remains private to the hosting record. Reject unknown or out-of-reach IDs. | No caller-chosen process IDs that can collide across workers or machines. |
  | Machine and cwd | Resolve to the Worker's recorded machine. Capture/canonicalize cwd at spawn using the same machine-side rules as session launch; default to the Worker's captured workspace path. Reject a cwd outside the context's declared roots if its trusted code applies that policy. | Whether arbitrary cwd is exposed directly or only through a context action belongs to context authors. |
  | Environment | Inherit the daemon's normal launch environment, then overlay explicit per-launch values; never serialize secrets into durable state or return them in snapshots. Validate names/values and bounds at the daemon boundary. | Exact size limits and environment redaction test fixtures need a focused protocol design. |
  | Interactive / background | Interactive launches allocate a PTY through the terminal adapter; background launches may still use the PTY but do not require an attached viewer. Return the handle after durable admission without waiting for process exit. Output remains terminal bytes, not interpreted by Tend. | Whether a non-PTY pipe mode is required can be decided from real Worker commands; it must not block interactive parity. |
  | Names and visibility | Context author supplies a display name as ordinary session metadata; generic session UI makes the process visible and takeable. Agent calls can list only sessions in their authorized direct reach. | Exact placement and Shells station coexistence remain Brian's choice. |
  | Output retention | Adapter owns scrollback. Attachments stream bounded chunks and are disposable; disconnecting a viewer must not terminate the durable process. Any new daemon-side replay buffer needs byte and age caps plus sequence cursors. | Choose whether adapter scrollback alone meets reconnect UX, or add bounded replay to the terminal contract. |
  | Concurrency / cancellation | Bound live terminal sessions per context/machine and in total; reject before spawn when full. Kill uses the existing adapter retirement rules and observes exit; agent turn cancellation does not implicitly kill an already committed terminal. | Set limits from device and adapter measurements before enabling broad creation. |
  | Exit status | Adapter/session liveness is authoritative. Preserve dead sessions on the canvas and expose exit code/signal only if the terminal adapter contract can report it without a Tend workflow interpretation. | Existing `Terminal.alive` is boolean; richer status requires an explicit interface amendment. |
  | Reconnect | Reattach by session ID through `sessions.attach`; remote attachment resolves at the hosting daemon. A dropped device lease closes only its PTY client. Reconnect resumes adapter-owned scrollback; replay cursor semantics are needed only if Tend owns a bounded buffer. | Verify desktop and iPad against actual Zellij/tmux behavior. |
  | Daemon update | Keep process lifetime in Zellij/tmux, not in the daemon. On restart the daemon reconciles adapter sessions and persisted session records, as for existing sessions. No hidden daemon-owned child may be orphaned or silently killed. | Decide recovery for an in-flight spawn before its record commits; reuse terminal runtime's orphan ledger. |

  ### Behavior-first test matrix

  Before UI work, tests should establish:

  1. A context-authorized long-running spawn resolves to a handle while the
     child remains alive; multiple handles are independent and have distinct
     daemon IDs, including concurrent spawn attempts.
  2. Wrong-context/session credentials cannot list, write, resize, attach, or
     kill a terminal by guessing its ID; the owning Worker and user can use
     authorized paths.
  3. Cwd is resolved on the owning machine; explicit environment overrides
     inherited values, invalid/oversized values refuse before process start,
     and secrets do not appear in snapshots, errors, or logs.
  4. Interactive input and resize reach the same PTY; an unattached background
     command continues; closing an attachment does not stop the process.
  5. Output is bounded under an unread flood. Reattach after a dropped stream
     returns retained adapter output or an explicit gap, never unbounded
     memory growth.
  6. Exit is observable and stable; write/resize after exit fail; kill follows
     bounded TERM/KILL/observed-exit custody and is idempotent.
  7. Shutdown during spawn either commits a usable durable session or retires
     and reconciles the exact terminal identity; a daemon restart preserves
     live adapter sessions and reattaches without duplication.
  8. Desktop and iPad prove the same session can be placed beside conversation
     or file, survive pane tuck/tab switches, host multiple terminal tabs, and
     accept interactive CLI input with DK-27 clipboard and colour behavior.

  ### Smallest safe implementation slice

  First add no Worker-specific process manager and no SDK verb: `tend.sessions.spawn`
  already launches an ordinary session on the current context's recorded
  machine and terminal, returning the durable session ID after its spawn/commit
  boundary. The smallest missing code slice is DK-26 lending `sessions.attach`
  to the desk as an optional terminal region. Pair it with focused coverage of
  the existing spawn path for authorization, cwd/env validation, immediate
  handle return, and daemon-restart reconciliation using a fake `Terminal`
  adapter. This makes a real command takeable without committing the product
  to Shells as a station, a Worker-only region, or both.

  No code was changed in this review: session spawn, authenticated direct
  reach, and persistence already provide most of the authoring/custody seam;
  remaining uncertainty is adapter/output behavior and session-versus-terminal
  presentation. Adding an ad-hoc process store now would create a second
  custody system beside `Terminal` and the durable session document.

  References inspected 2026-09-27: `docs/rebuild-plan.md` §§5, 7, 10, 12;
  `packages/tend/src/machines.ts`; `apps/daemon/src/sessions/terminal-runtime.ts`;
  `apps/daemon/src/sessions/terminal-attachments.ts`; and Codex's primary
  [exec-server protocol documentation](https://github.com/openai/codex/blob/main/codex-rs/exec-server/README.md)
  and [app-server command execution source](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/command_exec.rs).
  Codex's exec-server uses caller-chosen IDs within a connection, PTY-backed
  `process/start`, async output/exit notifications, buffered reads and
  terminate; its remote forwarding leaves process and resume ownership at the
  destination. Its documented disconnect behavior terminates connection-owned
  managed processes, so Tend should retain its stronger adapter-owned session
  lifecycle instead of copying that behavior.
