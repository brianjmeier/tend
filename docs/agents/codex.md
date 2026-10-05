# Codex in a Tend conversation

Codex is the third agent program Tend hosts on the conversation surface
(AG-02, after pi and Claude Code). It is declared like any program, beside
the terminal:

```ts
import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"
import { codex } from "tend/agents"

export default defineStation({
  id: "reviews",
  title: "Reviews",
  machine: local({ terminal: zellij(), agent: codex() }),
})
```

Every conversation the station spawns is then a `codex app-server` thread
under Tend's custody: the card streams its words, reasoning and tool calls,
its approvals are requests answered from the desktop or the phone, and
Tend's own tools are one shell command away inside it. The integration is
the SDK-03 transport (`packages/tend/src/codex-transport.ts`), pure code
against the published `ChildTransport` interface, shipped under the same
copy-and-own deal as the terminal adapters.

**What this page is not.** No `codex` binary was on the path of the machine
the adapter was written on. Every frame it speaks and hears is taken from
the app-server protocol's own sources (`codex-rs/app-server-protocol`,
`codex-rs/history`, `codex-rs/rollout` on `openai/codex` main, read
2026-09-16) — the JSON-RPC envelope, the camelCase params, the `type`-tagged
items, the rollout line — and the deterministic Codex the suite runs plays
the same reading. The first thing AG-02 owes is a recording of the
installed binary through this adapter, and the list at the end of this page
names what only that can settle.


## Instruction interface

Standing instructions use the shared [skills interface](../adr/2026-10-02-program-instruction-port.md):
`AgentProgram.skills` for program/station skills, and `conversation.skills`
for this conversation's own. They reach the program together, through its
adapter. `guidance: { source }` selects a replacement pairing **skill** with
name and description frontmatter; it does not append a station brief to the
system prompt. Omitted or `false` adds no pairing skill for this program.
Only the short Tend presence paragraph remains always in context.

Codex receives the prepared root through `skills/extraRoots/set` before its
thread opens. Its own developer instructions are preserved; only the short
Tend presence is appended there. Extra-root discovery was verified with
`skills/list` on 0.157.1, without a model turn.


## Setup

Stopping a running turn with Stop or Escape offers **Continue** in the
composer while it has no draft or attachments. It starts a native
`turn/start` with `input: []`: no user message is added or replayed, and the
same thread continues with its current model, effort and permissions.
Normal completion never offers Continue. The action becomes available only
after the stop acknowledgement and that exact turn's interrupted completion
have both arrived, in either order; starting another turn consumes it.
The shared UI reaches it through `sessions.configure`, so the desktop and
phone use the same operation. Every program gets this shared control;
programs without native continuation receive an internal continuation
instruction through their ordinary prompt transport, preserving the draft
and composer history.
Verified on 2026-10-02 with installed `codex-cli 0.157.1`, an isolated
temporary home, and a local mock Responses server: interrupting a live turn
then starting `input: []` made a second model request and completed, with
the original task still in context and no new transcript user item. This
verifies the native continuation protocol; it is not a real-model smoke.

1. **Install Codex** — `codex` on the `PATH` of the machine that runs the
   station's sessions, recent enough to ship `codex app-server` with the v2
   thread/turn/item API (`thread/start`, `turn/start`,
   `item/commandExecution/requestApproval`, `model/list`; 0.60 and later).
2. **Sign in** — in your own home, as you do in a terminal: the
   conversation's child inherits the daemon's environment, so the
   program's own home (`CODEX_HOME`, else `$HOME/.codex`) is the one it
   reads, and a `codex login` there is seen on every platform. An
   `OPENAI_API_KEY` in the daemon's environment works too.
3. **Declare it**: `agent: codex()` on the station's machine. Options:

| Option | What it does |
| --- | --- |
| `executable` | The binary to run; default `"codex"`, resolved on `PATH`. |
| `args` | Extra argv after `app-server`, passed through exactly — `["-c", "model_provider=azure"]`. Nothing is screened or rewritten; the provider owns its own flags and configuration. |
| `model` | The model id the thread starts on (`thread/start.model`). The lane's worn `model` setting re-applies over it at every revive. |
| `approvalPolicy` | The provider's own approval policy (`"on-request"`, `"untrusted"`, `"never"`, …), relayed exactly. Omitted, no policy is stated and the program's own `config.toml` decides; a policy the program reports is shown on the card and never rewritten. |
| `sandbox` | The provider's own sandbox mode (`"read-only"`, `"workspace-write"`, `"danger-full-access"`), relayed exactly. Omitted, no sandbox is stated and the program's own configuration decides. |
| `effort` | `minimal` … `xhigh`, worn from the first turn (`turn/start.effort`). |
| `guidance` | `{ source }` selects a pairing SKILL.md, with matching name and description frontmatter. Omitted or `false` adds no pairing skill; Tend’s CLI and board skills remain. |

Tend grants and limits nothing about the provider's permissions. What the
program's own configuration allows — its approval policy, its sandbox, its
launch flags — is the program's, and Tend states a policy or a sandbox only
when the declaration names one.

The child keeps the program's own home: Tend forces no `CODEX_HOME` or
`HOME` and copies no credentials, and the conversation's launch inherits the
daemon's captured environment. What Tend asks for is a reading of the
rollout the program itself writes — the home's `sessions` and
`archived_sessions` subtrees, granted at spawn and revive and nothing more
of the home.

## What Tend changes in your setup: nothing

Tend writes nothing into Codex's home (`auth.json`, `config.toml`, skills,
MCP servers) and copies no credential out of it. Everything Tend adds rides
on that one process or that one thread:

- The thread's `developerInstructions` at `thread/start`: your own
  configured `developer_instructions` first, then Tend's short presence
  paragraph naming the `tend-cli` skill, for this thread only. Codex takes a
  thread's `developerInstructions` *in place of* the configured value, never
  beside it, so Tend first asks the server what the thread would wear
  (`config/read` of the server's own working directory: your user, project
  and `-c` layers) and hands both, yours first. If that read fails, no
  thread is started: the spawn refuses with Codex's reason rather than drop
  your instructions.
- `skills/extraRoots/set` registers this run's verified program and
  conversation skills. Its acknowledgement is required before the thread
  starts; a refusal refuses startup rather than omitting instructions.
- Three `-c mcp_servers.tend.*` overrides naming Tend's MCP server
  (`tend mcp`), for this process only; never written to `config.toml`.
- `PATH`, `TEND_SOCKET` and `TEND_SESSION_TOKEN` in the child's
  environment: the credentialed `tend` launcher, for this process only.
- A model, approval policy or sandbox only when your declaration names one,
  on the thread and its turns; never written to `config.toml`.

The program keeps writing its own rollout under its home, as it always
does. A test holds this: `apps/daemon/src/conversations/provider-setup.test.ts`
runs every shipped launch through spawn, prompt, switch, kill and boot
against a scratch home and finds it byte-identical apart from the program's
own session store.

## Is it available?

The conversation's Provider menu lists Codex as one of:

- **installed**: `codex` is on the launch `PATH`. The row can be chosen.
- **not installed**: `codex` is not on the launch `PATH`; the row says
  `npm install -g @openai/codex`, and a spawn or switch that needs it
  refuses on that one session with the same sentence.

Tend does not ask whether Codex is signed in. `codex login status` is not
free of side effects: every run of the `codex` binary prepares its arg0
aliases inside `CODEX_HOME` before any subcommand runs. It creates the home
if it is absent, creates and restricts `tmp/arg0`, removes stale alias
directories there, and makes a `codex-arg0*` directory with a lock file and
links. `login status` ends in `process::exit`, so that directory is left
behind until a later `codex` run cleans it (openai/codex
`codex-rs/arg0/src/lib.rs`, `cli/src/login.rs`). Running it from the menu
would change your setup, so it is not run. A credentials file cannot stand
in for it either: Codex can keep credentials in the OS keyring or take an
API key from the environment. A signed-out Codex says so itself on the
first message.

## What a session is

- **Launch.** `codex app-server` with the daemon's captured environment —
  no `CODEX_HOME` or `HOME` is forced, so the program's own home and
  credentials are the ones it uses. The same argv at every revive: the
  thread is named on the wire, not in argv.
- **The handshake is the describe.** At spawn, the probe's `describe` is
  `initialize` (`clientInfo: { name: "tend" }`, no capabilities: nothing
  experimental is opted into), the `initialized` notification,
  `config/read` (`cwd: "."`, which the server resolves against its own
  directory, the one a thread started without a cwd runs in) and
  `model/list`. The configuration's answer sends `thread/start` — your
  configured `developer_instructions` followed by the short presence as the
  thread's `developerInstructions`, plus only the model, approval policy
  and sandbox the declaration names — or `thread/resume` on the thread the
  record's `resume` names, with the same instructions. The describe is
  described and acknowledged once both the thread and the models have
  answered, in whichever order the server answers them, and not before; at
  every later settle only the model list is read again.
- **A refused step says which kind of refusal it is.** After the handshake,
  a step Codex refuses with a reason of its own (any JSON-RPC error but
  parse error, method not found or invalid params) is Codex's refusal, in
  its words alone. A resume refused that way — the thread's rollout is gone
  — reads *Codex could not resume its thread (…); the conversation was not
  revived and its thread is kept for the next try.*: no new thread is
  started, and the record keeps naming the thread. A refused handshake, or
  a step refused as a method or parameters the build lacks (a build before
  `thread/start`), reads as a program that does not speak the transport
  Tend requires. The answers' order and whether guidance made the thread
  wait for `config/read` change neither.
- **Identity.** `thread/started` and the `thread/start` answer name the
  thread and, when the program persisted it, its rollout path under the
  home the `initialize` answer reported (`codexHome`). Tend keeps
  `{ threadId, rollout }` as the record's `resume`, the rollout relative to
  that same home, and resumes the thread whole after a daemon restart, an
  archive, or a move.
- **The transcript.** Codex writes its own rollout —
  `<home>/sessions/YYYY/MM/DD/rollout-<timestamp>-<thread id>.jsonl`, and
  `<home>/archived_sessions/…` once archived, `home` being `CODEX_HOME`
  else `$HOME/.codex` — and Tend reads that file at rest,
  never spawning the program to read a transcript: the person's words and
  the agent's (`response_item` messages), its reasoning summaries, a call and
  its output (`function_call`/`function_call_output`, `local_shell_call`,
  `custom_tool_call`), an interruption (`event_msg` `turn_aborted`), a
  compaction (`compacted`). The developer message and the
  user messages the program writes for itself — `<environment_context>`
  and `<user_instructions>`, a closed list, so a person's own message that
  is one XML element still prints — do not print. A standing child is re-read through `thread/read` with its
  turns at every settle (`liveHistory` is the default `history`): every
  turn's items as rows, a call as its two rows, a turn that was interrupted
  or failed ending on its note. A thread that holds no turn yet is read
  without them: codex-cli 0.157 refuses to list the turns of a fresh
  thread (`-32601 list_turns is not supported yet`) until its first starts.
- **Approvals.** Every approval the server raises is a JSON-RPC request on
  the same pipe and becomes a Tend request on the card:
  `item/commandExecution/requestApproval` (the command and the program's
  reason; the verdicts are the program's own `availableDecisions` less
  `cancel` — *Allow* (`accept`), *Allow for this session*
  (`acceptForSession`), *Deny* (`decline`)),
  `item/fileChange/requestApproval` (the kind and path of each change the
  `fileChange` item started with — the diff stays with the program, so a
  large patch never weighs on the transport's bounded memo), and
  `item/tool/requestUserInput` (one question with options is a `select` that
  takes the person's own words when the program says `isOther`; one without
  is a `text` ask; a secret one a `secret` ask; several are one `questions`
  ask, each question answered on its own provider id in the program's own
  order, never one answer copied across the group; a group Tend cannot ask
  whole is never filtered and never refused for you: it is a request with
  one verdict, *Decline*, whose answer goes back as the error on its id). The reply is the JSON-RPC result on the
  server's own id. A dismissal, or words where a verdict was asked for,
  declines; `cancel`
  — which would abort the whole turn — is the abort verb's to do and is never
  a verdict. `serverRequest/resolved` is the program withdrawing its own
  question (an interrupt does this), and closes the card. A request stands
  until answered: Tend never expires an ask and never answers one for you.
- **A request for more permissions is yours.** `item/permissions/requestApproval`
  (a tool asking for more than the sandbox grants — network, paths to read
  or write) is a card: *Allow for this turn*, *Allow for this session* or
  *Deny*. Allow grants exactly the profile Codex asked for, in the scope you
  chose; deny, a dismissal or words grant nothing. Tend never sets
  `strictAutoReview` and never answers for you.
- **An MCP server's question is yours.** `mcpServer/elicitation/request` is a
  card too: a form is its field's own ask, or one group answered field by
  field; a sign-in page is a card whose address you open yourself; a form
  Tend cannot draw is still shown, with *Decline* as its one answer. The
  answer goes back as the MCP result. (Shapes read 2026-09-23 from
  `codex-rs/app-server-protocol/schema/typescript/v2`, not recorded.)
- **What Tend does not serve is refused, never ignored.** A server request
  of any other method — `item/tool/call` (dynamic tools Tend registers none
  of), `account/chatgptAuthTokens/refresh`, one a later build adds — is
  answered at once with a JSON-RPC `-32601` error on its id and
  printed on the transcript as a note in Tend's voice. The note is kept on
  the transport's memo by turn and printed again from every `thread/read`,
  so the settle re-read does not drop Tend's line while the child stands;
  at rest the rollout does not hold it.
- **The verbs.** `prompt` is `turn/start` (text as one `text` input,
  images as `localImage` paths the program reads itself, other files named
  in the manifest) wearing only the lane's explicit selections — the
  launch's own model/effort/approval policy and what a `configure`
  accepted. Nothing the program reports about itself is echoed back as an
  override: a provider-reported policy or sandbox stands. `prompt` in the
  `steer` mode is `turn/steer` into the running turn;
  `abort` is `turn/interrupt` on the running turn (nothing running is
  nothing to do); `describe` is the handshake or the model list; `history`
  is `thread/read` with turns; `configure` sets `model`, `effort`,
  `serviceTier` or `permissionMode` — each proven by a `thread/read` whose
  id carries the value, because all four are `turn/start` parameters and the
  next turn wears them — and `compact` is `thread/compact/start`. Every
  request is acknowledged by the server's answer on its own id; the reply
  to an approval, which the server does not answer, is followed by the same
  cheap read.
- **Settings the lane wears.** `model`, `effort`, `serviceTier` and
  `permissionMode` are `worn`: an accepted change is recorded and re-applied
  at every revive. Each takes effect on the **next** turn, never inside a
  running one, and the card says so: the settings are labelled **Model
  (next turn)**, **Reasoning (next turn)**, **Approvals (next turn)** and
  **Service tier (next turn)** wherever they are changed — `thread/read` proves the setting was accepted and carried,
  not that an active turn changed. `serviceTier` is a text setting labelled
  **Service tier (next turn)**: any non-empty string is passed through, and
  a blank resets it to the schema's `null`. The efforts offered are the
  current model's own (`supportedReasoningEfforts`). `fork` does not exist
  in this adapter yet (the protocol has `thread/fork`; see below) and is
  refused in words.
- **Delivery modes.** `steer` (`turn/steer`). A plain prompt mid-turn is
  the program's to refuse or queue; Tend's mail waits for the settle.
- **Chips.** The context reading from `thread/tokenUsage/updated` (the last
  call's tokens less its reasoning, against `modelContextWindow`), and the
  sandbox the thread runs in.

## Tend's tools: its MCP server and its shell

Each launch registers Tend's MCP server for that process only — three `-c` overrides after `app-server`: `mcp_servers.tend.command="tend"`, `mcp_servers.tend.args=["mcp"]` and `mcp_servers.tend.env_vars=["TEND_SOCKET","TEND_SESSION_TOKEN"]` (Codex starts MCP servers with a scrubbed environment, so the credential is forwarded by name, never by value). Codex 0.157.1 negotiates 2025-06-18 and does not refetch on `notifications/tools/list_changed`: after a move a tool it still lists is refused by the daemon, and a new one appears at the next launch. `tend mcp` serves this session's catalogue: every `tools/list` is the daemon's catalogue read afresh under the session's credential, every `tools/call` is the same daemon call `tend call` makes, with the same answer and refusal words, and the server refuses to start without a session credential (it never speaks as the user). When a move, a station reload or a revived credential changes what the session may call, it tells the client the list changed (`subscriptions/listen` on 2026-07-28, the legacy notification before it).

The daemon also puts a
credentialed `tend` launcher on every conversation's `PATH`, with
`TEND_SOCKET` and `TEND_SESSION_TOKEN` in its environment. The same
`tend-cli` skill every CLI adapter carries
(`packages/tend/src/cli-guidance.ts`) tells the program how to use it:

```
tend tools                                   the catalogue, or one entry's schema
tend call <name> --input '<json>'            any operation: a verb, a read, actions.<ctx>.<name>
tend board · tend sessions · tend send · tend prompt
```

Whatever the agent can do, a shell with the same token can do — and nothing
more: the daemon scopes both, stamps authorship from the token, and refuses
an out-of-scope operation with a sentence the program relays.

## What reading the provider's own home costs

The conversation runs against the program's own home — `CODEX_HOME`, else
`$HOME/.codex` — so its `auth.json`, its `config.toml` (model provider, MCP
servers, sandbox defaults) and its skills are the ones you already have: a
`codex login` in your terminal is the login the conversation uses, and
configuration you want every conversation to share is simply your
configuration. Tend shares nothing into the home and copies no credential
out of it.

What Tend asks for instead is a read grant: at spawn and revive the
declaration resolves the home from the launch's captured environment
(a relative `CODEX_HOME` against the captured canonical child directory; an
explicit empty `CODEX_HOME`, or neither variable set, refuses) and declares
the home's `sessions` and `archived_sessions` subtrees. The daemon captures
those two directories once, pins them by device and inode, and a resting
read may open the rollout under one of them and nowhere else. The rest of
the home — `auth.json` above all — is never granted, and Tend creates
nothing in it.

**Records written before this.** An earlier build pointed `CODEX_HOME` at
`<stateDir>/codex` inside the conversation's own state directory. A record
that carries no captured roots keeps reading there through the unchanged
two-argument locator, so old history still opens. Ambiguity is honest, not
migrated: a legacy record revived under the new adapter captures roots in
the provider's home, while its `resume` names a rollout relative to the old
private home, and the rollout cannot say which home it was relative to. Such
a read answers empty rather than opening a same-named file in the wrong
home; there is no silent redirect of unknown history and no migration was
invented. **Such a record cannot be revived**: `codex()` sets no
`CODEX_HOME` for it, so the program looks for the thread in its own home,
where it is not, and `thread/resume` fails in Codex's words. Only a
pre-release build of the Codex adapter (#241, never on `main`) wrote one;
its history still opens at rest while it has no captured roots, and it can
be switched to another program from there.

## Limitations, and what only a recording can settle

- **Unrecorded.** The adapter is pinned to the protocol's types, not to a
  binary's output. A recording through `codex app-server` would settle: the
  fields a build actually fills on `Thread` (in particular `path`, which the
  resting read depends on); whether `thread/started` precedes the
  `thread/start` answer; whether `turn/start` mid-turn queues or refuses;
  the exact `availableDecisions` a build offers; the shape a `fileChange`
  item's `changes` take when streamed; the tags of every user message the
  program writes for itself (the resting read drops `<environment_context>`
  and `<user_instructions>`, the two its sources name).
- **No fork.** `thread/fork` exists (by `beforeTurnId`); wiring it to the
  reserved `fork` action needs a turn id as the cursor's value and a new
  thread as the record's `resume`, which is a decision for Brian.
- **A legacy private-home record's resting read.** A record written before
  the provider-home change keeps its rollout in `<stateDir>/codex`, but a
  revive captures the provider's read roots and cannot tell which home its
  `resume` was relative to. The read answers empty rather than risk the
  wrong history; reopening it under the recorded private home is the
  follow-up.
- **Compressed rollouts.** Codex compresses a rollout to `.jsonl.zst` after
  it has been idle for seven days; the resting read is of plain JSONL, so a
  conversation left that long reads empty at rest until revived (the
  program decompresses it itself on resume).
- **Compaction** runs as a turn of its own (`thread/compact/start`); the
  card shows it busy and the compaction lands as a note.
- **A configured setting takes effect on the next turn** (`turn/start`
  carries it), never inside the running one. The `thread/read` that
  acknowledges a `configure` proves the setting was accepted; it does not
  mutate or attest to an active turn.
- **`serviceTier` is passed through as text.** Any value the provider
  accepts is relayed; Tend hardcodes no plan, tier or entitlement, and a
  blank resets it to `null`.

## Testing

- `packages/tend/src/codex-transport.test.ts` pins the transport to
  `codex-transport.fixtures.ts` (frames written from the protocol's own
  types, labelled as such) — the handshake in either answer order, a turn,
  an approval with its verdicts, a configure, an interruption, a
  compaction, the thread read, the rollout at rest — and holds every
  request the adapter encodes to the method and params those types take.
- `tests/acceptance/agents/fake-codex.ts` is the deterministic Codex the
  acceptance suite runs the whole conversation surface against, beside pi,
  the fake agent and Claude Code (`tests/acceptance/conversation.gate.ts`),
  and the daemon's host test spawns it through the same host.
