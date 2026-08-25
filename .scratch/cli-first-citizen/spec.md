# The CLI is the first citizen; the pi tool wraps it

Status: needs-triage — parts (1) and (2) **shipped 2026-08-25** (`46afb511`
the CLI as first citizen; the one-tool wrapper follows it on main). Only
(3), decoupling from pi itself (other agent programs as Tend agents), remains
— backlog, "not now, not a priority".

## Shipped (2026-08-25)

- `tend --token` / `TEND_SESSION_TOKEN` → the daemon's bearer header;
  `--invocation-id`, `--deadline`; `tools` prints whole entries.
- The daemon executable answers `--cli`; at boot it writes a `tend`
  launcher beside its `pi` shim (`cli-launch.ts`, `source.ts`), so `tend`
  exists wherever a daemon does; macOS also ships a `tend` external binary.
- The pi adapter registers ONE tool, `tend` `{command, input}`, whose
  `command` enum is the session's catalogue and whose calls are
  `bin/tend call <command> --input … --invocation-id <toolCallId>` with the
  session's credential in the environment. The daemon scopes every call
  (`agentMayCall`); the tool holds no permission of its own (test: "a
  command outside the session's reach is the daemon's refusal").
- Decided in flight: the tool schema is `command` enum + free-form `input`
  object with each command's schema spelled in the description (no `oneOf`
  — pi's validator support for it is unproven); the CLI is spawned per call
  (a true wrapper), the board-stream watch stays a plain socket read.

## Brian's direction (verbatim, 2026-08-25)

> I feel like we should make the CLI a first citizen and then make the Pi tool
> a wrapper around it. Like we just have a single tool called `tend` and all
> the commands are things that you can call on top of the tool. So it's a
> single tool with parameters and functions. And that also opens up a bunch of
> doors into decoupling from Pi itself eventually. … If we have a CLI that can
> do everything that our Pi tool does, eventually we don't need to couple to
> Pi, and we can just support Claude Code, OpenCode, Codex, etc.

## What exists today (2026-08-25)

- `src/cli.ts` / `bin/tend` (`53f8657e`): the catalogue projected to a shell —
  health, tools, call, board, sessions, spawn, send, prompt, action, draw.
  Runs from the checkout via `bun`; not in the bundle; user credential only.
- The pi extension (`src/program-adapters/pi-extension.ts`) is the agent's
  door: it registers one tool **per catalogue entry**, speaks the wire
  directly over the socket, and carries the session credential (agent scope
  = its own context's actions + the direct procedures).
- `docs/cli.md` describes the current CLI and names the bundle binary as the
  next step.

## The shape this asks for

1. **One tool, `tend`, with a `command` discriminator** — the agent-facing
   surface becomes `tend { command: "sessions.send", input: {…} }` (or
   `command` + flat parameters), its schema generated from the same catalogue
   the CLI reads (`tools`). Fewer tools in the agent's palette; the palette is
   a table of contents, not a forest.
2. **The extension wraps the CLI, not the wire** — the pi tool's
   implementation is "run `tend <command> …` with the session credential and
   relay the answer". The CLI therefore needs what the extension has today:
   - a **credential path** (`TEND_TOKEN` / `--token`, forwarded as the
     `authorization` header the daemon already reads), so an agent's call is
     scoped like an agent's, not the user's;
   - the **agent-only procedures** the extension reaches (`sessions.await`
     with its long deadline, `respond`, `abort`, `set-status`) — all already
     catalogue entries, so `call` covers them once the credential exists;
   - a **compiled binary in the bundle** (and in the Linux artifact for the
     devbox daemon), so `tend` exists wherever a daemon exists, without a
     checkout or `bun`.
3. **Decoupling from pi** then becomes a per-program adapter: any agent
   program that can run a shell command can be a Tend agent by calling
   `tend`; the pi extension is one thin adapter among several (Claude Code
   hooks/MCP, OpenCode tools, Codex). The conversation surface (`pi --mode
   rpc`, snapshot authority) is a separate coupling and is **not** covered by
   this — a non-pi program would run as a terminal session with `tend` as its
   hands until a second rpc-shaped program exists.

## Laws touched (for the ruling when this is picked up)

- "Projections never fork behavior": preserved — the CLI is still the
  catalogue, once.
- The credential model ("a call without a token is the user"): unchanged;
  the CLI simply learns to carry one.
- The agent tool contract (one tool per entry) is a **wire-adjacent pin** the
  M0 sign-off saw; collapsing to one tool changes what every agent's palette
  looks like and what the `tools` read returns for agents. Needs the
  chat-surface decisions file updated when done.

## Not decided here

- Discriminated-command vs. flat-parameter tool schema (which does pi's tool
  runner validate better?).
- Whether `tend` is shipped as a separate binary or as a subcommand of the
  daemon executable (`tend-daemon cli …`) — one artifact fewer.
- Whether the user-facing CLI and the agent-facing wrapper share one binary
  with a credential switch, or the agent gets a slimmer `tend-agent`.

## Live smoke, 2026-08-25 (local machine, Luna on the Codex subscription)

Installed 0.1.34 → found two CLI bugs → 0.1.35 installed. Session
`sess-53da6157-d4fe` in the local `toolwrights` context, spawned with
`tend spawn toolwrights … --model openai-codex/gpt-5.6-luna --thinking low`;
the daemon re-wore the model (`openai-codex-responses`, `chatgpt.com/backend-api`).

- The agent's only Tend tool is `tend`; its commands are exactly the
  agent-scoped catalogue (`sessions.kill/draw/send/messages/await`,
  `actions.toolwrights.report`) — the user-only `actions.toolwrights.send`
  absent.
- `tend {command:"sessions.messages"}` → `{"messages":[],"nextRevision":0}`
  through `bin/tend` (the wrapper is the CLI).
- `tend {command:"sessions.spawn"}` → refused by pi's own validator ("must be
  equal to one of the allowed values") before the daemon.
- From the agent's `bash`, the daemon-written launcher
  (`…/program-adapters-v1/bin/tend`, `exec tend-daemon --cli`): `tools` gave
  the same scoped catalogue; `call sessions.spawn` → **"The Tend session
  credential cannot reach that procedure."** exit 1 — the daemon's own gate,
  through the CLI, with the agent's credential; `call sessions.messages` read
  its inbox.
- An annotation-shaped mail sent with `tend send` (`file:line`, quoted line,
  note) was read back verbatim by the agent (STEP5).
- A bogus well-formed token → "The Tend session credential is invalid."

Fixed by the smoke (`4bf7ab01`): `tend board`/`sessions` refused the reading
daemon's own stream (machine pins) and the one-shot never exited (reader
cancel does not hang up a stream; abort the fetch). Not exercised live: the
annotation *click* (test-covered; the Tauri window was not driven) and Luna
worker naming (devbox only, by Brian's scope).
