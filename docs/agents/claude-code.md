# Claude Code in a Tend conversation

Claude Code is the first agent program beyond pi that Tend hosts on the
conversation surface (AG-01). It is declared like any program, beside the
terminal:

```ts
import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"
import { claudeCode } from "tend/agents"

export default defineStation({
  id: "reviews",
  title: "Reviews",
  machine: local({ terminal: zellij(), agent: claudeCode() }),
})
```

Every conversation the station spawns is then a `claude -p` session under
Tend's custody: the card streams its words and tool calls, its approvals are
requests answered from the desktop or the phone, and Tend's MCP tools are
available inside the session. The integration is the SDK-03 transport
(`packages/tend/src/claude-code-transport.ts`), pure code against the
published `ChildTransport` interface, shipped under the same copy-and-own deal
as the terminal adapters.


## Instruction interface

Every program receives the general `tend` skill, which teaches agents to use Tend through its MCP server and current tool catalogue, in the program's dialect: pi and Claude Code learn their code mode, Codex and OpenCode call each tool directly. An authored `guidance: { source }` adds one station or conversation-specific skill beside it. Omitted guidance and `guidance: false` keep the required `tend` skill without adding another source. The short Tend presence note also remains in the program's instructions.

Claude Code receives the adapter-prepared skill plugin through `--plugin-dir`. Its own instructions remain intact; the adapter appends Tend's short presence note for this process. Skill registration was checked with Claude Code 2.1.288 in bare mode without a model turn.


## Setup

After a manual Stop, **Continue** appears in the empty composer on desktop
and phone. Claude Code currently receives an internal "Continue the
interrupted work." instruction through its existing prompt transport.
The same child, permissions, draft and composer history are kept; the
provider may record the instruction in its transcript. Normal turn
completion never offers this control.

1. **Install Claude Code** — `claude` 2.1.273 or newer on the `PATH` of the
   machine that runs the station's sessions (the desktop for `local(...)`,
   the remote host for `ssh(...)`). Tend speaks the flags that version
   ships: `--input-format stream-json`, `--include-partial-messages`,
   `--replay-user-messages`, `--permission-prompt-tool stdio`,
   `--append-system-prompt-file`, `--session-id` and `--resume`.
2. **Sign in once** as you normally do (`claude` in a terminal). A session
   uses that same home by default — an explicit `CLAUDE_CONFIG_DIR` in the
   session's environment wins, else `HOME/.claude` — so the login is seen on
   macOS and Linux alike. See *The provider home* below.
3. **Declare it**: `agent: claudeCode()` on the station's machine. Options:

| Option | What it does |
| --- | --- |
| `executable` | The binary to run; default `"claude"`, resolved on `PATH`. |
| `args` | Extra argv after Tend's flags — `["--add-dir", "/src"]`, `["--settings", "…"]`. Passed byte-for-byte as supplied, the program's own permission and sandbox flags included (`--permission-mode`, `--dangerously-skip-permissions`, …): permission policy is the provider's, and Tend does not read or reject it. Permission *rules* (`--allowedTools`, a `--settings` file's `permissions.allow`, the working directory's own `.claude/settings.json`) stay the program's, as they are in a terminal; a rule is what the *Allow, and save the rule* verdict itself writes. |
| `model` | The model alias or name to launch on (`--model opus`). The line shows it from the first describe, until the program names what runs (its next turn's init). The lane's worn `model` setting re-applies over it at every revive — an accepted `set_model` retires the launch's model from the line, and the init names the next. |
| `permissionMode` | A non-empty mode, passed as given (`default`, `acceptEdits`, `plan`, `bypassPermissions`, `dontAsk`, `auto` — the CLI's own list). Tend checks only that it is a non-empty string; the program answers for whether it supports the mode. None is supplied by default. |
| `effort` | `low` … `max` (`--effort`), a launch fact only. The line shows it beside the model from the first describe (as the reserved `effort` setting, a text value: read, never pressed — `/effort` and ⌥↑ ⌥↓ open no picker); omitted, nothing is shown for it — the program's own default is not guessed at, and neither is the effort an earlier incarnation was launched with. |
| `plugins` | Absolute plugin directories, each passed as `--plugin-dir`, so the session loads them whatever its home enables — the codemode mod, for one. Where they live is setup configuration. A directory Claude Code cannot load does not stop the session; the session runs without that plugin. |
| `bare` | `--bare`: no hooks, no `CLAUDE.md` discovery, no keychain. The program then authenticates strictly through `ANTHROPIC_API_KEY` — a subscription login is not read (verified against 2.1.273). Default `false`. |
| `guidance` | `{ source }` adds an authored skill with matching name and description frontmatter beside the required `tend` skill. Omitted or `false` adds no authored skill. |

## What Tend changes in your setup: nothing

Tend writes nothing into Claude Code's home, its settings files or its
plugins, and copies no credential out of them. Everything Tend adds rides
on the launch of that one process:

- `--append-system-prompt-file <presence>`: Tend's short presence note for this process. The required `tend`
  skill is registered separately.
- `--plugin-dir <skills-root>`: this run's verified program and conversation
  skills; no user plugin or configuration is changed.
- `--plugin-dir <plugin>` for each `plugins` entry the setup names.
- `--mcp-config` names Tend's MCP server (`tend mcp`) for this process
  only; your own servers and `.mcp.json` stay as they are.
- The private launch path contains the MCP server executable, and the scoped
  socket path and token are passed to that server. Claude Code receives the
  MCP connection; Tend operations are made through its registered tools.
- The stream-json and permission-prompt flags listed below, which are how
  Tend talks to the program, and `--session-id`/`--resume`.

The one file the program itself may write because of a Tend answer is a
permission rule, and only when you choose to save it: *Allow, and save the
rule* sends the program's own suggestion back, and the program writes it
where it said it would. The option names the rule and the file (for
example "Saves the rule Claude Code suggests (allow Bash(npm test)) to
.claude/settings.local.json in the working directory"), and it is offered
only when a suggestion names one. *Allow, and stop asking this session*
sends the same rule kept to the session, so nothing is saved. When the
program marks an ask `suppress_always_allow_rule` — its suggested rule
would allow the whole tool, broader than this one use — neither is offered:
the card has only *Allow* and *Deny*, as the program asks of its hosts. The program also keeps writing its
own session transcript under its home, as it always does. A test holds
this: `apps/daemon/src/conversations/provider-setup.test.ts` runs every
shipped launch through spawn, prompt, switch, kill and boot against a
scratch home and finds it byte-identical apart from the program's own
session store.

## Is it available?

The conversation's Provider menu lists Claude Code in one of two states:

- **installed**: `claude` is on the launch `PATH`. The row can be chosen.
  Tend does not check whether you are signed in: Claude Code's own
  `claude auth status` writes into your Claude home every time it runs
  (it creates or touches `~/.claude.json`, a backup of it and a lock
  directory), and Tend changes nothing in your setup.
- **not installed**: `claude` is not on the launch `PATH`; the row says how
  to install it, and a spawn or switch that needs it refuses on that one
  session with the same sentence.

## What a session is

- **Launch.** `claude -p --input-format stream-json --output-format
  stream-json --verbose --include-partial-messages --replay-user-messages
  --permission-prompts host --permission-prompt-tool stdio
  --append-system-prompt-file <guidance> [--model …] [--permission-mode …]
  [--effort …] --session-id <uuid>` on the first launch, `--resume <uuid>`
  at every revive. The launch sets no `CLAUDE_CONFIG_DIR` of Tend's own: the
  child inherits the session's captured environment and keeps the home it
  names.
- **An added account's home.** An account Tend added runs with
  `CLAUDE_CONFIG_DIR` at its own folder. Every launch links into it
  everything in `~/.claude` (CLAUDE.md, settings.json, agents, skills,
  commands, hooks, plugins, memory, output-styles, and any entry added later)
  except what is the account's own: its sign-in (`.credentials.json`,
  `.oauth_refresh*`, `.claude.json`) and its usage and process state
  (`sessions`, `shell-snapshots`, `statsig`, `todos`, `policy-limits*`,
  `remote-settings*`, `telemetry`, `backups`, `.last-cleanup`, `cache`,
  `stats-cache.json`, `mcp-needs-auth-cache.json`, `daemon*`).
- **Threads are shared.** Conversations (`projects`, `session-env`) live
  once, in `~/.claude`, and every account home links them, so a conversation
  started on the machine's own account or on any added one resumes with
  `--resume` on whichever account runs it next (a limit move, a ladder move,
  work ↔ personal). An account folder that held its own `projects` or
  `session-env` has them merged into `~/.claude`'s at its next launch,
  without overwriting what is there, and the folder is set aside, not
  deleted. Should a resume still find no conversation ("No conversation
  found with session ID"), Tend starts the session once as a fresh Claude
  Code conversation carrying the history file, as a program switch does, and
  says so in the conversation. A conversation that fails to start the same
  way twice is not started again on its own: it rests failed with the
  reason, and Tend asks the person once on its card. The account's `.claude.json` keeps its own `oauthAccount` and
  project state, and each launch merges the user MCP servers from
  `~/.claude.json`'s `mcpServers` into it, the primary's winning by name.
  Anything of the account's own in a shared slot is renamed
  `<entry>.set-aside-<ms>`, never deleted. An adopted account runs in
  `~/.claude` itself, so nothing is linked or merged.
- **Identity.** The program's `system/init` line names its session id and
  working directory; Tend keeps them as the record's `resume` and hands them
  back at every revive, so a Claude Code conversation is revived whole after
  a daemon restart, an archive, or a move to another machine. Recorded
  against 2.1.273 (`CLAUDE_RESUME_TAPE`): a process launched with `--resume
  <id>` speaks the same id at `init`, answers from the earlier turns, and
  appends to the same `<id>.jsonl`, its first line chained on the leaf the
  earlier process left — nothing before the resume is lost.
- **The transcript.** Claude Code writes its own session file under its
  home — `<config>/projects/<cwd slug>/<session id>.jsonl`, lines chained on
  `parentUuid`. Tend declares exactly that project directory as the session's
  one extra read root (`transcriptRoots`), never the whole home, and reads
  the file there: at rest, and at every settle of a standing child, because
  the program has no read command (`liveHistory: "transcript"`).
  Compacted-away turns stay on the transcript through the boundary's logical
  parent; the summary prints as a compaction note.
- **Approvals.** Every tool approval is a `can_use_tool` control request on
  the same pipe and becomes a Tend request of kind `permission` on the card:
  the verdicts are the program's own — *Allow*; when the program suggested
  a rule, *Allow, and stop asking this session* (the rule with every
  destination rewritten to `session`) and, when the suggestion names a
  settings file, *Allow, and save the rule* (its description names the
  rule and the file); neither when the program marks the ask
  `suppress_always_allow_rule`; *Deny* — and the answer goes back as the program's verdict. Recorded against 2.1.273
  (`CLAUDE_APPROVALS_TAPE`): *allow-always* sends the program's own
  `permission_suggestions` back as `updatedPermissions`, and the program
  writes the rule where it said — `Bash(printf hello *)` into the working
  directory's `.claude/settings.local.json` for `localSettings` — and applies
  it as it applies any rule (a compound command whose second half the rule
  does not cover asks again); *deny* carries the person's words, which the
  model reads as the tool's error. `AskUserQuestion` is the one tool whose
  approval is the question: one question becomes a `select` (its options,
  the person's own words allowed, several labels when it is a multi-select,
  sent as one string joined with ", " as the program's schema takes them);
  several become one Tend `questions` ask, each carrying its own id, header,
  words, options and multi-select. The answer rides
  `updatedInput.answers`, keyed by each question's own words exactly once
  each — no word answers two questions — and the program hands it to the
  model as the tool's result (recorded: a chosen "Bananas" is answered
  "Bananas"). A malformed, duplicate or overbound question group is never
  filtered down and never refused for you: it is a request with one
  verdict, *Decline*, which goes back as a deny the model reads. A subagent's
  approval — a Task's Bash — arrives on the same pipe with the subagent's
  `agent_id` on the request and is the same ask; the subagent's own frames
  ride under `parent_tool_use_id` and are not printed. A request stands
  until answered, from the desktop or the phone: Tend never expires an ask
  and never answers one for you.
- **An MCP server's question is yours.** An `elicitation` control request (an
  MCP server asking for input) is a card like any other ask: a form is its
  field's own ask, or one group answered field by field; a sign-in page is a
  card whose address you open yourself; a form Tend cannot draw is still
  shown, with *Decline* as its one answer. The answer goes back as the MCP
  result. (Written from the Agent SDK's published typings; not recorded.)
- **What Tend does not serve is refused, never ignored.** A control request
  of any other subtype — `hook_callback`, `mcp_message`, one a later binary
  adds — is answered at once with the program's own error-shaped
  `control_response` (which 2.1.273 treats as "no opinion" for a hook) and
  printed on the transcript as a note in Tend's voice, so the program is
  never parked on a question Tend cannot hear. In practice none arise:
  `hook_callback` and `mcp_message` exist for hooks and MCP servers a host
  registers through `initialize`, and Tend registers neither — hooks in the
  working directory's `.claude/settings.json` run inside the program (recorded:
  a `PreToolUse` command hook ran, and nothing reached the pipe).
  `request_user_dialog` is sent only to a host that declared
  `supportedDialogKinds` at `initialize`, which Tend never does.
- **The verbs.** `prompt` is a stream-json user message (images inline as
  base64 blocks, other files named in the manifest); `abort` is an
  `interrupt`; `describe` is an `initialize` (models, permission mode, slash
  commands, output styles — no model call); `configure` sets `model`
  (`set_model`) or `permissionMode` (`set_permission_mode`), and `compact`
  sends `/compact`. Every request is proven: a control request by its echoed
  id, a user message by the cheap `initialize` sent right after it.
- **Settings the lane wears.** `model` and `permissionMode` are `worn`: an
  accepted change is recorded and re-applied at every revive. `effort` is a
  launch fact (`claudeCode({ effort })`), described from the first probe so
  the line wears it before any turn; `fork` does not exist — a branch is
  a new conversation. Both are refused mid-conversation in the program's
  words.
- **The model across a revive, and on a branch.** The program names its
  model only in a turn's `system/init` frame, so a child launched without
  `--model` has listed its models and named none until its next turn. A
  revived child, and a branch "Fork from here" makes of the same program,
  stand on the model and effort the record last kept from the moment the
  child does — its record's first write — and only until its first
  describe: from then on the line reads the program's own word. A launch
  on a model names it at that describe; one without shows no model until
  the init names what runs — never the last incarnation's, which this
  child may not run: the program's own default decides, and a worn model
  the revive re-applies is named only at the init. A launch that names no
  effort shows none, whatever the last incarnation ran at.
- **Deliveries.** None. A prompt or mail sent mid-turn, queued or steered,
  is held by Tend and sent as the next turn once this one ends.
- **Chips.** The context reading of the last message against the model's
  window (`29.1k / 1m (3%)`), and the session's running cost.

## Tend's MCP tools

Each launch registers Tend's MCP server through Claude Code's `--mcp-config`, merged with the user's configured servers. Calls follow Claude Code's normal permission policy. Claude Code 2.1.287 negotiates protocol revision 2026-07-28 and refreshes the session-scoped catalogue after `notifications/tools/list_changed`. Tend reads the current scope-projected catalogue afresh under the session credential; schema projection and invocation checks are described in [Providers](providers.md#mcp-catalogue-scopes). The daemon checks each call again. Agents use Tend through this MCP server.

## Code mode

Claude Code offers code mode when the session loads the codemode mod
(`mcp__codemode__run`): one JavaScript program calls the session's tools,
Tend's included, and only its returned value reaches the conversation.

- **Loading it.** A launch keeps the user's settings, so a mod enabled at
  user scope (`claude plugin install`) loads in every Tend session; the
  `plugins` option passes a directory instead. `bare` loads no plugins.
- **Offered or not.** A session without the mod starts and works as before;
  its model calls each tool directly.
- **Tend's tools.** They stay ordinary MCP tools: Claude Code has no switch
  that hides a server's tools from the model yet keeps them callable from a
  program, and a `--disallowedTools` rule would refuse the program's calls
  too. The guidance tells the model to put several calls in one program.
- **Permissions.** Every call a program makes runs Claude Code's permission
  path with its own arguments and its own PreToolUse hooks, so a gated
  session's calls each reach Tend's gate under the session's credential. The
  program call itself raises no PreToolUse hook (verified against 2.1.301):
  the gate judges what a program does, call by call, not the program.
- **The transcript.** A program's calls never enter Claude Code's transcript;
  its result is the mod's report. The transport reads that report into the
  tool part's `detail.codeMode`, the run shape pi's transport writes too
  (`packages/protocol/src/code-mode-run.ts`): the outcome (`running`,
  `returned` text or `failed` reason), the log lines, the calls counted by
  tool, and the elapsed time, which the mod's report does not give. The
  output text stays as written. While the model writes a program, the
  stream's input pieces open the running row with the code so far.

## The provider home

A session keeps Claude Code's own home — the login, settings and memory you
already use. The home is the captured environment's: an explicit
`CLAUDE_CONFIG_DIR` wins, else `HOME/.claude`, each relative value resolved
against the directory the child runs in. A launch sets no home of its own
and never overrides an authored one, and it refuses clearly when the
captured environment names no home at all: Tend does not guess the
process's own. Asked for the
transcript's location, the adapter declares exactly one extra read root —
`<resolved config>/projects/<cwd slug>` for this session's canonical working
directory, never the home above it — and the daemon captures that scope once
at spawn or revive and revalidates it at every read. The slug is the one the
installed binary (2.1.280) writes: every character outside `[A-Za-z0-9]`
becomes `-`, and a slug past 200 characters keeps its first 200 plus `-` and
the base-36 absolute value of the working directory's 32-bit string hash.
When `CLAUDE_CONFIG_DIR` is set, a valid `CLAUDE_CODE_PROJECT_DIR_NAME` (at
most 64 of `[A-Za-z0-9_-]`, not a reserved device name) names the directory
instead, as it does for the program. A settle read that finds no file there
while the conversation has already shown rows keeps those rows rather than
reading the absence as an empty history. Settings every
conversation should share still go through `args: ["--settings", "<file>"]`;
per-conversation state otherwise stays in `stateDir`.

### Legacy private-home records

Records written before the home was the environment's pointed
`CLAUDE_CONFIG_DIR` at `<stateDir>/claude`. Those files are never deleted or
migrated, and a record with no captured read grant is still read from
`<stateDir>/claude/projects/<cwd slug>/<session id>.jsonl`.

A *revive* cannot tell from `resume` alone which home an old record ran with:
`{ sessionId, cwd }` is the same shape a new record speaks. So the adapter
carries the private home as one optional tagged field inside the provider
resume — `resume.configDir`, the exact `CLAUDE_CONFIG_DIR` an incarnation ran
with. `command` points the child back there when the field is present, unless
the captured environment already authored an explicit `CLAUDE_CONFIG_DIR`,
which always wins; the tag is never written for a new record, whose home is
the environment's. The program's init names the session but not its home,
so the adapter keeps the tag on the resume it speaks for the same session:
a tagged record revives into its private home every time, not only once.

Nothing stamps the tag today, and no migration adds it. Only a pre-release
build of the Claude Code adapter (#239, never on `main`) kept a private
home, and its records did not carry the tag: such a record reads at rest
from `<stateDir>/claude` while it has no captured roots, but **cannot be
revived** — the child looks for the session under your own home, where it
is not, and `--resume` fails in Claude Code's words. It can still be
switched to another program from its resting history.

## Limitations

- **No fork, no effort change mid-conversation**, as above.
- **Several questions in one `AskUserQuestion`** are one `questions` ask,
  each answered on its own; the answers ride one `updatedInput.answers` map
  keyed by the questions' own words, and a group Tend cannot ask whole is
  refused rather than half-asked.
- **`--bare` and a subscription login do not meet**: bare mode reads no
  keychain and no OAuth token.
- **The session file grows fast.** 2.1.273 records a system-prompt snapshot
  and per-turn attachments on the transcript (a three-turn session weighed
  400 KiB, and a long-lived one's `api-request` dumps alone passed 57 MiB);
  the 64 MiB read budget bounds what Tend will load. Past it, a resting read
  is a speakable error, while a live conversation's start and every settle
  re-read read only the most recent 64 MiB, from its first whole line, and
  say once on the card, in Tend's voice, how many bytes of the oldest part
  were left unread and which file holds them all. A conversation that reaches the budget is best compacted into a
  new one.
- **A start that fails rests the conversation and says why.** A revive that
  fails after it stood the child up leaves the record resting with its rest
  `failed-start` and the reason, and the board row's line reads *Did not
  start: …*. Every delivery of mail that fails counts as a try: a revive
  that fails, a hand-over the program refuses, and held mail let go because
  its program exited or its turn did not start. Mail tries again after 1, 2,
  4, 8 and 15 seconds, then every 5 minutes for as long as mail is owed; it
  never stops for good, and says once when it slows down. The count clears
  when mail is spoken, when the conversation is seen standing with no mail in
  flight at a newer epoch than its last failed try (a revive from outside
  mail), or when the conversation is put to rest while it held mail: being
  put to rest is not a failed try, and the mail goes again at once and wakes
  it. Mail never wakes a conversation while the batch its last program held
  is still being let go. A failed start mail has not tried yet (after a
  restart, or after somebody else's revive failed) gets the whole ladder
  again, from one try.
- **Hooks and SDK MCP servers registered by a host** (`mcp_message`) are not something Tend
  does; the control requests they would raise are refused and printed, as
  above. Settings-file hooks run inside the program as they do in a terminal.
- **A permission mode set outside Tend** (a settings file's
  `permissions.defaultMode`, or a mode the provider reports) is shown as the
  Permissions menu's current value and stays selectable; Tend relays the
  exact value back to the program. Permission policy belongs to the provider
  and its harness — including modes that turn its approval prompts off — and
  Tend neither translates nor replaces it. What Tend still owns is its own
  boundary: the authenticated session calling Tend actions is scoped and
  stamped from the credential, and an operation outside that scope is
  refused.

## Testing

- `packages/tend/src/claude-code-transport.test.ts` pins the transport to
  recordings of the installed binary (`claude-code-transport.fixtures.ts`:
  every frame shape is the binary's own, paths and long lists shortened, the
  lines Tend wrote marked as such) — the first session, a second holding the
  approvals with verdicts, a denial and a subagent's approval, and a third
  resuming the first by id — and holds every verdict the adapter encodes to
  the line the recording sent and the result the model then read.
- `tests/acceptance/agents/fake-claude.ts` is the deterministic Claude Code
  the acceptance suite runs the whole conversation surface against, beside
  pi and the fake agent (`tests/acceptance/conversation.gate.ts`), and the
  daemon's host test spawns it through the same host.
