# Tend core direction

Status: approved by Brian on 2026-07-10. This is the authoritative product and
architecture contract for the rebuild.

## Product thesis

Tend exists for two reasons. The first: a workflow built out of coding agents is
a real program with no interface — you write one, then watch it through log
tails and terminal tabs. Tend is that interface, and only that: it renders the
workflow its user wrote and never defines one of its own. The second: an agent
that has been working for an hour has something to say, and a log line is a poor
instrument for saying it — so Tend gives agents and people one surface they can
both write on. The first is what makes Tend worth opening every day; the second
is what makes it worth looking at.

Tend is deliberately small:

1. A dynamic UI for contexts and sessions.
2. A typed toolkit through which humans, agents, and context code manage that
   UI, contexts, and sessions.
3. A daemon that runs trusted user-authored TypeScript contexts.

Tend does not hard-code the workflow a context implements. A context may be a
monitor, workflow, loop, integration, or any other trusted code using the Tend
toolkit and any libraries or program adapters the user chooses.

## Runtime

- One long-lived per-user Tend daemon owns one managed Effect runtime.
- The daemon starts automatically at login and enforces a single instance.
- It owns a minimal durable session registry: stable Tend session identity,
  Zellij session identity, controlling context identity, and archive state.
- Context definitions come from the watched contexts directory. Zellij is
  authoritative for live session lifecycle. Adapter-reported activity,
  progress, and the canvas render model are recomputed rather than persisted.
- It watches one configured contexts directory. Each child directory containing
  the conventional TypeScript entry file is one context; supporting code may
  live beside that entry file.
- The conventional entry declares a stable context identity. The directory path
  is only for discovery and organization: renaming or moving the directory does
  not change the context while its declared identity stays the same. Changing
  the declared identity removes the old context and adds a new one; sessions
  controlled by the unavailable old identity remain recoverable until
  explicitly transferred.
- Adding, editing, or removing context code is detected without restarting Tend.
- A changed context is built and validated before activation. A successful
  version atomically replaces the previous Effect scope. A failed reload keeps
  the last working version active and exposes the error on that context's
  canvas area.
- Removing a context stops its code but never stops its Zellij sessions.
- If a removed or unavailable context still controls sessions, the canvas keeps
  an unavailable context region containing those sessions. Restoring code with
  the same stable context identity reactivates it.
- Contexts decide whether they run continuously, on a schedule, in response to
  events, or only when explicitly invoked.
- The daemon continues when every Tend window is closed.
- A missing daemon may be recovered by a client, but recovery must not create a
  duplicate.
- Logout, operating-system shutdown, or a future explicit administration
  action stops the daemon.
- Never spawn a Node/Bun process per toolkit call.

## Toolkit

- Define the Tend toolkit once as typed Effect services with exact Schemas at
  untrusted boundaries.
- In-daemon context code receives the toolkit directly as a TypeScript API.
- React, programs running inside sessions, and other out-of-process clients use
  thin persistent adapters to the same contract.
- The first implementation tracer chooses the simplest suitable local RPC
  carrier. HTTP, WebSocket, Unix socket, MCP, and CLI are transport choices, not
  domain concepts.
- A CLI, if added, is a client of the running daemon rather than a new runtime
  per command.
- All durable mutations pass through the toolkit so humans, agents, and context
  code share one behavior boundary.

## State model

- One centralized typed model library owns the daemon's current in-memory
  projection and is the only boundary through which it is read or changed.
- Context-file events, Zellij lifecycle observations, program adapters, and
  toolkit commands update that model. UI clients subscribe to model snapshots;
  rendering never reads files or invokes external programs.
- Each model change produces a complete immutable canvas snapshot with a
  monotonically increasing revision. Clients ignore stale revisions. Patch or
  delta transport may be added later without changing the model semantics.
- Durable structural records are loaded and saved through a separate storage
  interface. The first implementation is a versioned JSON file with atomic
  writes. A later SQLite implementation must be replaceable behind that
  interface without changing the model, toolkit, contexts, or UI contracts.
- The JSON registry is read at daemon startup and written only for structural
  mutations. Context code is reread on filesystem events. Zellij and optional
  program adapters reconcile asynchronously and update the in-memory model.

## Sessions

- The first session transport is Zellij.
- Each session is an isolated Zellij session running a user-chosen program.
- Tend's session API is program-agnostic. Optional adapters translate
  tool-specific information from Pi, Codex CLI, or another program into the
  generic session state needed by the canvas.
- Session lifecycle and program activity are separate. Zellij is authoritative
  for whether a session is starting, alive, or missing/stopped and for attach
  and detach. An adapter may independently report whether the program is
  idle, working, waiting, complete, or in error. Program activity is absent
  until an adapter reports it; `unknown` is not an activity state. Adapters may
  also provide optional display text without adding tool-specific states or a
  generic session-progress concept to Tend core.
- Opening a session attaches without interrupting or restarting it.
- Closing or hiding the attachment surface detaches without stopping the
  program.
- Stop and exit pass through to stock program/Zellij behavior.
- Tmux and fully remote attachment transports may be added later. Context code
  may already choose SSH execution for a session program: Tend keeps the local
  Zellij session as its authoritative transport, and that pane runs `autossh`
  into a persistent remote Zellij session. OpenSSH config remains authoritative
  for authentication and proxy policy. The local agent-capability file is not
  forwarded; a remote agent API bridge remains separate follow-up work.
- Tend has one configured repository path. It is the default session working
  directory and is supplied to an active context's session-creation callback as
  the source repository.
- An active trusted context may resolve each genuinely new session launch before
  Tend persists or starts it. The callback receives the stable session identity,
  configured repository path, and requested program-agnostic launch, and may
  return a validated executable, arguments, environment, and absolute working
  directory. Idempotent retries of an existing session identity do not rerun the
  callback.
- Tend core does not create, select, track, or clean up workspaces. Trusted
  context code may provision and track shared or isolated workspaces as policy.
  Automatic deletion remains context-owned and must not be inferred from a
  missing session or context reload.
- Archiving removes the session from the active canvas and ends its current
  runtime. Tend asks an available program adapter to close while retaining
  resumable history, then closes the Zellij session. For Pi this means close,
  not delete, without adding Pi behavior to Tend core. Archive is not merely a
  hidden flag on a still-running process.

## Agent orchestration

- Every active session receives a stable private capability-file path. Tend
  rotates the file's bearer token when the daemon restarts, and adapters reread
  the file for each call so a running agent reconnects without receiving a new
  launch or credential in argv.
- The capability attributes a request to one exact non-archived Tend session.
  It prevents accidental identity spoofing; it is not an isolation boundary
  against malicious programs running as the same operating-system user, which
  Tend intentionally treats as trusted local code.
- The harness-neutral agent API inspects a bounded, paginated team/catalog and
  invokes typed static commands owned by active contexts. Caller identity and
  current context are derived from durable server state on every invocation.
- Tend core does not know what a worker, reviewer, pull request, or Pi task is.
  Context commands own those policies and create or manage sessions through the
  same generic toolkit available to presentation actions and setup behavior.
- Capability contents and attachment/Zellij identities never enter canvas
  snapshots or the webview. The native frontend bridge does not expose agent
  endpoints.

## UI

- React renders plain view models from the daemon client and owns only
  ephemeral interaction state.
- Each discovered context automatically receives one top-level canvas region.
  Tend renders that context's controlled sessions there without requiring the
  context to rebuild its session list after lifecycle changes or transfers.
- Context code may supply presentation through the toolkit: one named status, a
  composed surface, explicit labelled actions, and dumb JSON for its own view to
  read. There is no universal session-progress model.
- Canvas snapshots contain immutable presentation metadata only. Action
  handlers remain inside the active trusted context runtime and are invoked
  only through an opaque context/action identity; neither source paths nor
  runtime objects cross into the webview.
- The canvas plus control starts a special Tend-aware agent session. That agent
  interviews the user and writes the trusted TypeScript context; Tend does not
  expose context creation as a conventional scaffold form.
- In v1, the Context Builder launches a Pi agent behind the generic program
  adapter. Pi is not surfaced as a canvas concept or UI implementation detail.
- The initial agent-controlled vocabulary is contexts, their controlled session
  cards, status, toolkit-backed actions, and a session attachment surface.
- This vocabulary stays minimal and flexible because agents will later receive
  tools for richer or arbitrary screen content.
- A context may replace its region's interior outright: `tend.view.tsx` beside
  `tend.context.ts` default-exports a React component, composed from the
  primitives Tend already renders with (`tend/ui`) plus anything the author
  writes. Absent leaves the default view; a crash falls back to it and says so.
  Tend supplies furniture and carries the author's JSON; it never learns what
  the JSON means.
- Context identities, filters, session-transfer rules, and workflows are user
  configuration, never Tend product concepts.

## Trust

- Context code is installed and trusted by the user.
- The first version adds no context sandbox, marketplace permission system, or
  capability policy.
- Programs inside sessions inherit their own user configuration and permission
  behavior.
- RPC input is still validated and local transport is hardened against
  accidental non-local access; that is not a sandbox for trusted context code.

## Effect boundary

Use Effect in the daemon where concurrency, typed failure, resources,
cancellation, schedules, or streams are real. Use ordinary TypeScript for
plain data and pure transformations. React receives plain render models and
does not execute application workflows.

## Product guardrail

No feature gets a special Tend code path merely because it appears in Brian's
personal setup. Personal configurations are examples built with the same
generic toolkit available to other contexts.
