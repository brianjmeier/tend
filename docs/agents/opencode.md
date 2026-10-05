# OpenCode in a Tend conversation

OpenCode is the fourth agent program Tend hosts on the conversation surface
(AG-01, after pi and Claude Code). It is declared like any program, beside
the terminal:

```ts
import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"
import { opencode } from "tend/agents"

export default defineStation({
  id: "reviews",
  title: "Reviews",
  machine: local({ terminal: zellij(), agent: opencode() }),
})
```

Every conversation the station spawns is then an `opencode acp` session
under Tend's custody — the Agent Client Protocol, JSON-RPC one object per
line over the child's stdio, which is the ndjson framing the daemon already
owns. The card streams its words and tool calls, its permission requests are
Tend requests answered from the desktop or the phone, and Tend's own tools
are one shell command away inside it. The integration is the SDK-03
transport (`packages/tend/src/opencode-transport.ts`), pure code against the
published `ChildTransport` interface, shipped under the same copy-and-own
deal as the terminal adapters.


## Instruction interface

Standing instructions use the shared [skills interface](../adr/2026-10-02-program-instruction-port.md):
`AgentProgram.skills` for program/station skills, and `conversation.skills`
for this conversation's own. They reach the program together, through its
adapter. `guidance: { source }` selects a replacement pairing **skill** with
name and description frontmatter; it does not append a station brief to the
system prompt. Omitted or `false` adds no pairing skill for this program.
Only the short Tend presence paragraph remains always in context.

OpenCode receives the prepared root in the captured configuration's
`skills.paths`, preserving its existing paths and URLs. Invalid inherited
skill configuration is refused rather than filtered. Discovery was verified
with `debug skill` on 1.18.33.


## Setup

After a manual Stop, **Continue** appears in the empty composer on desktop
and phone. OpenCode currently receives an internal "Continue the
interrupted work." instruction through its existing prompt transport.
The same child, permissions, draft and composer history are kept; the
provider may record the instruction in its transcript. Normal turn
completion never offers this control.

1. **Install OpenCode** — `opencode` 1.18 or newer on the `PATH` of the
   machine that runs the station's sessions. Tend speaks the ACP the 1.18.31
   binary speaks: `initialize`, `session/new`, `session/load`,
   `session/prompt`, `session/cancel`, `session/set_config_option`,
   `session/list`, `session/request_permission`, and the `session/update`
   notifications.
2. **Configure it once** as you normally do — providers, credentials
   (`opencode auth login`), permission rules — in its own home. Tend opens
   none of it and writes none of it; the program's configuration is its
   own, and whatever the launch's captured environment already holds is
   preserved (below).
3. **Declare it**: `agent: opencode()` on the station's machine. Options:

| Option | What it does |
| --- | --- |
| `executable` | The binary to run; default `"opencode"`, resolved on `PATH`. |
| `args` | Extra argv carried after `acp` byte-for-byte — `["--pure"]` to run without external plugins. A flag that approves every permission is the user's own decision in their own context file; Tend relays it unchanged and takes no view. What the program accepts stays the program's. |
| `model` | The model to launch on, as `provider/model` (`"anthropic/claude-sonnet-4-5"`). The lane's worn `model` setting re-applies over it at every revive. |
| `agent` | The program's agent to run (`"build"`, `"plan"`, one of your own), written as OpenCode's `default_agent`. Your own `agent` definitions are left as they are. The lane's worn `permissionMode` setting (the program's *mode*) re-applies over it. |
| `guidance` | `{ source }` selects a pairing SKILL.md, with matching name and description frontmatter. Omitted or `false` adds no pairing skill; Tend’s CLI and board skills remain. |

## What Tend changes in your setup: nothing

Tend writes nothing into OpenCode's config files, its data home or its
database, and copies no credential out of them. Everything Tend adds rides
on the launch of that one process:

- `OPENCODE_CONFIG_CONTENT` in the child's environment: the launch
  environment's own layer, if it held one, kept whole, with Tend's short
  presence file appended to `instructions` and this run's skill root added
  to `skills.paths`, plus a `model` or `default_agent` only when your
  declaration names one. This is an environment variable for this process only, not a
  file you own; OpenCode merges it over your `opencode.json` for that run
  (below).
- Tend's MCP server (`tend mcp`) in the `mcpServers` of `session/new` and
  `session/load`, for that session only; your configured servers stay.
- `PATH`, `TEND_SOCKET` and `TEND_SESSION_TOKEN` in the child's
  environment: the credentialed `tend` launcher, for this process only.

The program itself keeps writing its sessions to its own database, as it
always does (see *The probe writes* below). A test holds this:
`apps/daemon/src/conversations/provider-setup.test.ts` runs every shipped
launch through spawn, prompt, switch, kill and boot against a scratch home
and finds it byte-identical apart from the program's own session store.

## Is it available?

OpenCode declares no status command: every `opencode` CLI run writes its own
log, so no command is known to be free of side effects. The Provider menu
therefore lists it as **installed** when `opencode` is on the launch `PATH`
(sign-in is not checked; a provider OpenCode cannot reach is the program's
to report, in its own words, on the card), and **not installed** otherwise, with how to install it. A
spawn or switch that needs it while it is not installed refuses on that one
session with the same sentence.

## What a session is

- **Launch.** `opencode acp`. Tend builds `OPENCODE_CONFIG_CONTENT` from
  the launch's captured environment — the environment the child runs with,
  taken once before the launch is built. A config already in that captured
  environment is kept whole — its permission rules, plugins and provider
  settings included — with Tend's short presence file appended to its
  `instructions` in order; only a `model` or an `agent` named in the
  declaration replaces one (the agent as `default_agent`, the name OpenCode
  starts on; its `agent` map of definitions is never touched). A captured environment holding no
  `OPENCODE_CONFIG_CONTENT` starts from an empty object: Tend never falls
  back to the daemon's ambient environment, so a change made after capture
  cannot reach the child. Content that is not a JSON object with an
  `instructions` array of strings is refused at launch rather than
  dropped, so a malformed value never silently loses the user's
  configuration. How the program then takes that layer is read from the
  1.18.31 source, not from a recording: `config/config.ts` merges it after
  the global and project files through `mergeConfigConcatArrays` — a deep
  merge in which `instructions` are concatenated (yours stay, Tend's is
  appended) and every other key the layer names wins, while every key it
  does not name — the `permission` rules above all — is untouched. (An
  OpenCode account's organisation config, if you use one, merges after
  it.) The recordings below were driven through this launch, but a tape
  that shows the home's `permission: { bash: "ask" }` rule firing with the
  layer set is still owed on the daily driver; see the open questions.
- **Identity.** ACP opens with `initialize` and then a session the
  *client* creates or loads; the program takes no session on its argv. The
  probe's `describe` is that handshake: `session/new` on a first launch,
  `session/load` of the id the program spoke through `resume` at every
  revive — after a daemon restart, an archive, or a move to another
  machine. The session lives in the program's own database (its
  `opencode.db` under its data home), never inside Tend's state directory.
  A load the program refuses (the session is gone from its database, or
  busy because your own `opencode` holds it) refuses the revive in
  OpenCode's words and keeps the recorded session, so a later revive can
  load it. Tend never starts a new session in its place: that would lose
  the history and the model's context without you choosing it. Switching
  the conversation to another program is that choice: it carries what Tend
  itself holds and a note naming the OpenCode session that still holds the
  rest (see `providers.md`). **Ruled (A18, Brian 2026-09-23): keep the
  refusal.** A fresh OpenCode session is started only when you ask for one
  explicitly, and only when the recorded session is truly gone; a busy
  session is never replaced. That explicit request is not built yet.
- **The transcript.** The program never speaks a message whole and never
  echoes the person's words, and it keeps no file Tend can read. So the
  transport declares `liveHistory: "events"`: the transcript is what the
  fold's items said — chunks folded into one item per message on the
  memo, spoken whole when the next message begins or the turn ends — and
  the daemon puts the person's own prompt on the transcript itself, as a
  user item under the request's id, as it is sent — and takes it off again
  if the program refuses it.
  Nothing is re-read at a settle. **At rest, the transcript is empty**: a
  resting card shows nothing until the conversation is revived, when the
  program's `session/load` replays its whole history (the person's words
  included, spoken back by the program this time). This is the design's
  stated cost for a program with no local file (SDK-03 §3), and the first
  open question below.
- **Approvals.** A tool the program's own permission rules mark `ask`
  (`permission: { bash: "ask" }` in its `opencode.json`) is a
  `session/request_permission` request on the same pipe, blocking the tool
  until answered. It becomes a Tend request of kind `permission` on the
  card whose verdicts are the program's own options — *Allow once*,
  *Always allow*, *Reject* — and the answer goes back as the JSON-RPC
  response. Recorded against 1.18.31: *Allow once* runs the tool and the
  model reads its output; *Reject* fails the tool with the program's own
  sentence (*The user rejected permission to use this specific tool
  call.*) and the turn ends. When a turn is cancelled while a request
  stands, the adapter answers it `cancelled`, as the protocol requires of
  a client, and says the ask is over. A request stands until answered:
  Tend never expires an ask and never answers one for you. What the
  program asks for is decided by its rules, not by Tend: a rule of
  `allow` never asks. Tend adds no permission policy of its own — the
  program's configuration and any explicit launch arguments the user
  wrote are theirs, and Tend relays them unchanged.
- **What Tend does not serve is refused, never ignored.** ACP lets an
  agent ask its client to read or write files (`fs/read_text_file`,
  `fs/write_text_file`) or run terminals (`terminal/*`). Tend declares
  neither capability at `initialize`, and such a request is answered at
  once with a JSON-RPC error through `decode`'s `reply` and printed on the
  transcript as a note in Tend's voice. Recorded: the program asked to
  write a file it had approval for, was refused, wrote the file itself, and
  went on.
- **Anything else it asks is yours.** OpenCode 1.18.31 raises no
  elicitation over ACP, so its shape is unrecorded. Any other request the
  program raises — an elicitation, or a method a later build adds — could
  be a question for you, so Tend never refuses it on your behalf: it
  becomes a request on the card with one verdict, *Decline*, and your
  decline goes back as the JSON-RPC error on its id. Once a recording shows
  an elicitation's shape it can be asked properly, like Claude Code's and
  Codex's.
- **The verbs.** `prompt` is a `session/prompt` (images inline as base64
  blocks, other files as `resource_link`s the program reads itself);
  `abort` is a `session/cancel`; `describe` is answered by the handshake
  and by the program's own `config_option_update`,
  `available_commands_update` and `usage_update` notifications, so a plain
  `describe` asks nothing; `configure` sets a config option — `model`, and
  `permissionMode` for the program's *mode* (build, plan, or an agent of
  your own) — and `compact` sends `/compact`, which the program runs as a
  turn of its own (the summary lands as a compaction note). Every request
  is proven: a `session/prompt` answers only when the whole turn is over,
  and a cancel and a permission's answer are never acknowledged at all, so
  each is followed by one cheap read — `session/list` scoped to the working
  directory — whose answer proves the line before it was consumed.
- **Settings the lane wears.** `model` and `permissionMode` are `worn`: an
  accepted change is recorded and re-applied at every revive. `effort` has
  no ACP setting in 1.18.31 (a model variant is configuration); `fork` does
  not exist before a message — the program forks whole sessions — so a
  branch is a new conversation. Both are refused mid-conversation in the
  program's words. Any other config option the program declares
  (`session/set_config_option`) is offered under its own id.
- **Delivery modes.** None. A message sent mid-turn is queued by the
  program itself and runs when the turn ends; Tend's mail waits for the
  settle.
- **Chips.** The context reading from the program's `usage_update`
  (`41.2k / 1m (4%)`) and its cost when it reports one. 1.18.31 publishes
  no plan, mode change or session title over ACP, so the adapter reads
  none; a build that does gets a reading when a recording shows the shape.

## Tend's tools: its MCP server and its shell

Each launch registers Tend's MCP server for that process only — the `mcpServers` entry of `session/new` and `session/load` (`{"name":"tend","command":"tend","args":["mcp"],"env":[]}`), which the program spawns with its own environment. OpenCode 1.18.33 negotiates 2025-11-25. `tend mcp` serves this session's catalogue: every `tools/list` is the daemon's catalogue read afresh under the session's credential, every `tools/call` is the same daemon call `tend call` makes, with the same answer and refusal words, and the server refuses to start without a session credential (it never speaks as the user). When a move, a station reload or a revived credential changes what the session may call, it tells the client the list changed (`subscriptions/listen` on 2026-07-28, the legacy notification before it).

The daemon also puts a credentialed `tend`
launcher on every conversation's `PATH`, with `TEND_SOCKET` and
`TEND_SESSION_TOKEN` in its environment. The same `tend-cli` skill every
CLI adapter carries (`packages/tend/src/cli-guidance.ts`) tells it how to
use the command:

```
tend tools                                   the catalogue, or one entry's schema
tend call <name> --input '<json>'            any operation: a verb, a read, actions.<ctx>.<name>
tend board · tend sessions · tend send · tend prompt
```

Whatever the agent can do, a shell with the same token can do — and nothing
more: the daemon scopes both, stamps authorship from the token, and refuses
an out-of-scope operation with a sentence the program relays.

## Limitations

- **Empty at rest**, as above: a resting OpenCode card shows no transcript
  until it is revived. The alternatives — a Tend-kept item log for programs
  with no file, or reading the program's database — are for Brian.
- **The replay is bounded.** A revive's `session/load` replays the whole
  history before the daemon adopts the child, through the driver's replay
  buffer of 100,000 frames or 64 MiB. A session past either bound fails to
  revive, visibly, rather than showing a partial history; the program's
  own record is untouched, and the conversation can still switch to
  another program (it carries what Tend holds, with a note naming the
  session). Resuming such a session without a replay (ACP's
  `session/resume`) is an open question on the PR.
- **No fork, no effort change mid-conversation**, as above.
- **No question tool.** 1.18.31 ships no ask-the-user tool over ACP, so the
  only asks are permissions; a model that wants an answer says so in
  words and ends its turn.
- **The program's own home is shared.** As with Claude Code and Codex, the
  program is not pointed inside the state directory: its database,
  providers and credentials are the ones you configured, and its sessions
  from Tend sit beside your terminal sessions in `opencode session`.
- **The probe writes.** The daemon's spawn probe is `describe`, and for
  this program `describe` is the handshake — `initialize` then
  `session/new` — because the session must exist before anything can be
  said and a revive's `session/load` must replay before the child is
  adopted. So a first spawn creates a `New session - <time>` row in the
  program's database before the child is trusted, and a spawn refused
  after the handshake (a program that will not wear its configured
  settings, a seed that throws, a daemon that unspawns) leaves that row
  behind (a revive of a lost session starts nothing new: it refuses, as
above). ACP has no delete,
  so Tend cannot clean them up. This departs from the plan's "a probe must
  change nothing". The current acceptance permits the retained inactive
  record only: a running orphan process or orphan work is never acceptable,
  and owned processes are stopped and reaped as usual. A `session/close`
  stops the program's runtime work but is not proven deletion, so it is not
  used as cleanup. The safest supported cleanup is a later improvement, not
  a blocker for the current change —
  [SDK-14](../../backlog/sdk-generality/issues/14-provider-record-cleanup.md).
- **Plugins run.** The program bootstraps external plugins from its config
  at every launch (an `npm install` in its config directory the first
  time); `args: ["--pure"]` turns that off.
- **Resting model inventory.** Tend runs `opencode --pure models` only when
  OpenCode is selected in a station. This disables external plugins during
  discovery; models or provider authentication supplied solely by plugins can
  be missing. The inventory
  keeps the CLI's exact `provider/model` values and does not claim prices or
  other metadata. The live ACP session remains authoritative once launched.
  `bun tooling/smoke-managed-model-discovery.ts` checks the installed CLIs
  with an isolated empty profile, without reading personal credentials.

## Testing

- `packages/tend/src/opencode-transport.test.ts` pins the transport to
  recordings of the installed binary (`opencode-transport.fixtures.ts`,
  driven through the adapter's own `encode` and `decode` against a fake
  model provider: every frame shape is the binary's own, paths and the
  model list shortened, the lines Tend wrote marked as such) — a first
  session with a plain turn, an allowed and a rejected permission, a
  refused file write, settings set and refused, a compaction, cancels with
  and without a pending request, and an image; a second process loading the
  session; a third asked for a session the program lost — and holds every
  line the adapter encodes to the line the recording sent. Both orders of
  a cancel's two answers (the proof read's and the turn's own) are pinned
  to answer the standing permission exactly once. One shape is read on the
  binary's source rather than a tape: `agent_thought_chunk`, which the
  fake model never produced.
- `tests/acceptance/agents/fake-opencode.ts` is the deterministic OpenCode
  the acceptance suite runs the whole conversation surface against, beside
  pi, the fake agent and Claude Code (`tests/acceptance/conversation.gate.ts`),
  and the daemon's host test spawns it through the same host.
