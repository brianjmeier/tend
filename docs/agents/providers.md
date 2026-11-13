# Providers: choosing the program a conversation runs on

A conversation in Tend is a session of an agent program. Tend ships adapters
for four: **pi**, **Claude Code**, **Codex** and **OpenCode**. Each one is
optional. None of them is needed to install or open Tend, and a program you
do not have is never a Tend error. It is only a choice you cannot make yet.
Your own adapters sit in the same menu through the same catalogue: pi has
no special path of its own.

Each program has its own page, which says exactly what its launch carries:
[Claude Code](claude-code.md), [Codex](codex.md), [OpenCode](opencode.md).
pi is the default; [getting started](../getting-started.md#bring-your-own-pi)
says how Tend uses your pi.

## Where a conversation starts, and the Provider menu

A new conversation starts on the program its station's `machine` names
(`agent: pi()` by default, or `claudeCode()`, `codex()`, `opencode()`, or
your own). From then on the conversation's **Provider** menu moves it to any
program the station offers. It needs no station edit and no separate
credentials: each program runs on your own home and your own login.

The menu is on a settled conversation and on a resting one. On a resting
conversation it says so: *Switching wakes this conversation on the program
you choose.*

## Picking the program when a session starts

Every way to start a session offers the same picker the Provider menu is
(AG-03, Brian's ruling of 2026-09-23): the station's **+** (its
new-session action), ⌘K's row for it, **Delegate…** from a shape on a
board, and the phone's intake screen. The intake's first field,
*Provider*, is the picker: the program's mark and a chevron, wearing the
station's declared `agent` until you pick another, with the program's full
name in the tooltip and the accessible name only (`Provider: Claude
Code`). On the phone the whole row is the press, and its rows open as a
bottom sheet, as the screen's other choice rows do. Opening it reads `stations.programs` — the station's catalog judged
for a session that does not exist yet, exactly as `sessions.programs`
judges it for a conversation — so each row carries the same states as the
table below, and a program you cannot start on is dimmed with its reason.
Nothing is read until the picker opens, and every new intake starts on the
station's agent again. A station with no view of its own gets the same
picker: its + opens an intake holding the picker alone, when its
new-session action needs no other input.

A pick rides the start: the intake's submit runs the station's own action
through `stations.start` instead of `actions.<station>.<action>`, and a
conversation that action spawns without naming a program starts on the one
you picked. The pick is tied to that submit from its call until the answer
it returns settles: a submit written with `await` keeps it across its
awaits, so a view needs no hand of its own for it; a submit that throws
leaves untied as it does, and the next intake starts untied. While a start
is pending, a dispatch the same station makes beside it wears the same
pick, since the region cannot tell the submit's continuation from a press
beside it. A spawn that names no model starts on the station's default
model only when it starts on the declared agent — the default names a
provider and a model, not a program — and on its own default otherwise. A spawn
that names its own `program` keeps its word, and a terminal launch is
untouched; a program the station does not offer is refused before the
action runs. A station that declares no `agent` gets no picker, since it
offers nothing to pick. The board snapshot carries each station's declared
agent as `agent` with its name and, for an adapter that brought one, its
mark (`agentLabel`, `agentIcon`, the same face a conversation's glance
carries), which is how the picker is right from the first paint.

## A conversation is shown by its program's mark

Tend shows which program a conversation runs by the program's **mark**, not
its name: the conversation's Provider control reads *[mark] model effort*
and nothing else, and the same pattern names a program wherever one is
shown (the menu's rows, a switch note, the session row, the phone). The
full name is the mark's tooltip and accessible name, and the menu row's
text. Each shipped program (pi, Claude Code, Codex, OpenCode and the test
program) has its mark in Tend's icon set, found by the program's catalog
id. An adapter of your own may bring its own mark as `icon`: the SVG path
data of one `<path>` in a 24×24 box, filled with the text color, path
commands and numbers only, at most 4096 characters (anything else is
refused where the station is loaded). Without one it wears a neutral glyph
with its name's initial.

The board snapshot carries each conversation's program catalog id, its name
and (for an adapter that brought one) its mark, beside the model and effort
the glance already kept, so the control is right from the first paint,
before the menu is ever opened. The name is the one the program wore when
it took the conversation, refreshed whenever the conversation is revived
with its program at hand. An adapter without a name is called by its id,
folded to one line, trimmed and clipped to 80 characters (or *Agent* when
the id holds nothing readable), so a long or oddly spaced id never yields
a name the glance's own readers refuse.

**Older builds.** An older Tend reads the glance, the transcript's notes and
the Provider menu's rows by an exact list of keys, and this build adds keys
to all three: every conversation's glance now carries `programLabel` (and
`programIcon` when there is one), a switch note carries `switched`, and a
program row carries `icon`, and a station that declares an agent carries
`agent` with `agentLabel` (and `agentIcon`). So an older desktop that joins
a machine whose daemon runs this build refuses that machine's snapshot as
soon as it holds one conversation or one such station, and refuses its
transcript pages and Provider menu the same way. Builds compare by order (CS-04): the older desktop joins the newer
daemon as it stands rather than downgrading it, and the undecodable snapshot
is a refusal: the machine shows its `reconnecting` frame and the daemon log
carries CS-04's skew sentence naming both versions. The skew is shown, not
silently broken, and CS-04 accepts it. Update that desktop (or write the
remote's downgrade choice, as CS-04 says) to see the machine again.

## Moving a conversation to another station

A conversation moves as it is: it keeps the program it runs, its model,
effort and history. The destination's `agent` is only the program *new*
conversations there start on (Brian's ruling, 2026-09-23). Everything after
the move, revive, a relaunch after a restart and the program's guidance
files, follows the conversation's own program, found by its id in the
destination machine's catalogue. The move is refused only for a station on
another machine. It is never refused for the program: a destination that
does not offer the conversation's program still takes it, and the role
switches its program with the existing program switch (Brian's ruling,
2026-11-13). A role made with `defineWorkerStation` switches an arriving
conversation outside its programs to its first program, at once when the
conversation is idle or when its turn ends.

## What each row says

Availability is checked only while the menu is open, and never polled in
the background. Each row carries a state and, when it is not ready, the
reason as visible text under its name:

| State | When | Can you choose it? |
| --- | --- | --- |
| ready | The program is on the launch `PATH` and its own login-status command says it is signed in. No shipped program has one Tend may run; an adapter that declares one can reach this state. | Yes |
| installed | The program is on the launch `PATH`, and it has no status command Tend may run (every shipped program: pi, Claude Code, Codex, OpenCode), or its status could not be read. The row says when the check could not run. | Yes |
| not signed in | Its status command says it is signed out. The row says how to sign in, in the adapter's words. | No |
| not installed | The program is not on the launch `PATH`. The row says how to install it. | No |
| unavailable | Its launch could not be worked out from the declaration. The row says why. | No |

A row you cannot choose stays in the menu, dimmed. It is still reachable by
keyboard and by touch so its reason can be read; pressing it does nothing.

A status command must be cheap, non-interactive, free of side effects and
never call a model. None of the shipped programs has one:

- Claude Code's `claude auth status` writes into your Claude home each time
  (see [Claude Code](claude-code.md#is-it-available)).
- Every run of the `codex` binary, `codex login status` included, writes
  its alias directory into your `CODEX_HOME` before the subcommand runs
  (see [Codex](codex.md#is-it-available)).

So their rows say *installed* or *not installed*, and a program that is not
signed in says so itself on the first message. An adapter's own status
command runs with the program's launch environment and directory and no
Tend credential, is bounded at 2 seconds and 64 KiB, and its answer is kept
for 15 seconds so an open menu does not run it on every tick.

## When a session cannot start

A spawn, a revive or a switch that needs a program this machine does not
have refuses that one session, before anything is written, with the same
sentence the row shows:

> Codex is not installed: "codex" is not on the launch PATH — install Codex
> (npm install -g @openai/codex) where your shell finds it.

The same holds for a shipped terminal (zellij, tmux) a terminal session
needs. Nothing else in Tend changes: there is no global warning and no
error on the station for an agent program.

## Switching programs

A switch keeps the same Tend conversation: its title, draft, boards and
lineage stay, and its history goes with it.

- **The history is carried once.** Nothing is sent when you switch. Your
  next message carries the earlier history to the new program, marked as
  station rather than as instructions, together with your own words. No
  tool is re-run and no turn starts by itself.
- **Tend says what it did.** A note in Tend's voice ends the carried
  history: *Switched from A to B. B gets this conversation's earlier
  history with your next message.*, plus, only when it is true, one of the
  caveats below. The next program reads that sentence; beside it the note
  carries both programs as facts (catalog id, name, an adapter's own mark,
  and the model and effort the old one wore), so the transcript shows each
  as its mark, model and effort rather than by name.
- **Images** you attached carry as images. Tend keeps every file you
  attach to a conversation, so your next message re-attaches the most
  recent of them, as many as fit beside your own attachments (eight
  attachments, four inline images of at most 8 MiB each), and names every
  one by the file Tend keeps (name, type, size and path), so the new
  program can open the rest. An image a program produced (a screenshot a
  tool returned, say) keeps its place as `[image image/png, produced by
  the program; its bytes are not carried]`: its bytes live only inside
  the old program. The note says which went which way. A fork keeps the
  files for the branch, so they outlive the conversation it came from.
- **Long histories** carry whole. The most recent part that fits 256 KiB
  goes inline, and the whole history is written as `tend-history.md` in the
  new program's folder for it to read. The note says so.
- **Histories past what one read admits** (50,000 entries, or a program
  file over 64 MiB) carry their most recent part: the note says how many
  of the oldest entries or file lines could not be read, and names the old
  program's own file that still holds all of it. Nothing is passed off as
  whole.
- **Resting conversations switch.** When the old program keeps the history
  only inside itself (OpenCode, or a Codex rollout compressed after a week
  idle), Tend revives it first so the history is never carried as empty.
  If that revive fails (OpenCode cannot load the session because it is
  gone from its database or held by your own `opencode`, or the old
  program is not on this machine), the switch still happens: it carries
  what Tend itself holds (the rows an earlier switch carried in), and the
  note says, in the old program's own words, that the rest could not be
  loaded and names the session where all of it still is. The only switches
  refused are those of a conversation that is busy or waiting on an answer,
  and a history Tend cannot read at all (a file outside the program's
  permitted folders, a malformed page).
- **Older conversations switch too.** A conversation recorded by an earlier
  Tend is moved onto the current shape as it switches. Its working
  directory is kept; its environment is kept except for what the old
  program itself adds. When the old program is not on this machine, the
  environment is kept whole and the note says so.
- **Settings stay with their program.** A model or mode chosen for one
  program is not carried to another.
- **Leftovers.** The old program's folder in Tend's store is kept while the
  conversation exists and removed when it is deleted. Records a
  program keeps in its own home (an OpenCode session row, a Claude Code
  transcript) stay there: no provider offers a safe delete yet. That
  clean-up is tracked as
  [SDK-14](../../backlog/sdk-generality/issues/14-provider-record-cleanup.md).

**Forking** from an earlier message uses the same carry: a new conversation
opens with the history up to that message, the same stand-ins, and a note
only when there is a caveat. The original is left as it was.

Reviving a conversation retains the program sources already pinned to that
run, including both its skills and non-skill launch files, alongside any
conversation-owned custom skills. Changes to an `AgentProgram` do not silently
replace pinned sources for an existing run. Before migrating older
conversation guidance, audit the recorded sources and preserve any
conversation-owned custom guidance explicitly.

For the MCP migration, the deprecated `TEND_CLI_*`, `TEND_BOARD_SKILL`,
`TEND_BOARD_SKILL_NAME`, and `TEND_PAIRING_SKILL` exports remain loadable from
`tend/agents`. Their content now directs agents only to MCP. Legacy skill
exports retain their old frontmatter names so existing authored skill maps
still validate; shipped programs inject only the general `tend` skill. This
compatibility window ends only after authored import sites have migrated and
their launch configurations have been checked. It does not rewrite sources
already pinned inside existing conversations.

Selecting the program a conversation already uses, without another setting
change, is a no-op and does not refresh its program sources. Switching to a
different provider uses that provider's current skills and launch files while
carrying the conversation-owned skills. It keeps the existing session record;
it does not itself prove that a station-specific role or grant remains usable
after cutover. Validate those permissions as part of an authored migration.

Forking creates a new session identity. It uses the selected program's current
skills and files, carries conversation-owned skills, and copies history only
up to the chosen user message, restoring that message as the new draft. The
new session does not inherit the source session's refs or grants. Do not use a
generic fork to migrate a role-bearing session; use the station's own handoff
and verify the destination role and permissions.

When a provider does not refresh its MCP catalogue after a scope change,
trusted station code or the person can reconnect its idle program with
`tend.sessions.revive(id, { then: "continue", refresh: true, expectedInputRevision })`. Read the
revision from `sessions.transcript` first. The daemon checks it again while
reserving the restart, refuses active work, queued input and pending questions,
and publishes the new credential before starting the replacement program.
This keeps the same session, refs, grants, history and pinned instruction
sources. It is not an instruction migration. A failed restart leaves the
session resting for an ordinary revive; it does not silently start a second
session. Authored flows may use this guarded admission after granting scope
and before delivering their next prompt, but must handle a refusal.

## MCP catalogue scopes

The Tend MCP server projects discovery from the caller's current session
authority. An operation without a usable current scope is omitted. For an
action with `grantResource`, the exposed schema limits that field to exact
currently granted resource values; an action without one requires the
`@action` scope. Applicable SDK identifiers use field-level enums or patterns
to express the same projection when possible. Cross-field conditions remain
in descriptions and are checked by the daemon; not every recipient must be
enumerated.

The daemon still checks the caller, target and current grant on every call.
Station actions also run their ordinary state and input checks at invocation
time, so appearing in discovery does not guarantee success. A committed grant
transition that changes authority travels through the existing daemon changes
feed. The MCP server re-reads its catalogue and sends a list-change notice only
if that session's effective catalogue changed; no board snapshot is published
and its revision does not advance.
The base `sessions.send` operation follows its ordinary same-daemon mail
rules; its recipient schema may omit currently unavailable targets without
explaining why, and need not list every possible recipient.
An owner may return `"granted"` from `sessionCapabilities.mail(session, ctx)`
to require an exact active mail grant. Such sessions see only currently
admitted recipient ids, and revocation does not restore base mail. Omitting
the policy preserves ordinary base mail. Policy evaluation and call admission
remain in the daemon. A base-mail admission is checked again when the message
commits; changes to the sampled station/session state make it refuse rather
than send using an earlier policy.

For stations on another machine, the local daemon reads action schemas and
access metadata through its trusted paired connection, then applies the same
current-session grant projection used for local actions. It does not forward
the agent credential to discover remote tools. Unavailable remote catalogues
are omitted while local tools remain usable; ownership is rechecked after the
remote reads and before publication. Calls still pass the existing local and
remote authorization path.

## Permissions stay the program's

Each program's approvals, permission requests and MCP servers' questions
reach the card as Tend requests. Answer them from the desktop or the phone;
the conversation's row shows it waiting, with the question, meanwhile. Tend never
answers one for you and never turns a program's approvals off. A link in a
request (a sign-in or consent page) opens only when you press *Open link*.
Settings that apply from the next turn say so in their label, for example
Codex's *Model (next turn)*.

## Compared with T3 Code

Brian named [T3 Code](https://github.com/pingdotgg/t3code) as the benchmark
for this feature (2026-09-20), without copying its new-thread lock or its
permission overrides. T3 Code's column is its README as read on 2026-09-23
plus Brian's description; it was not run here.

| Area | Tend | T3 Code |
| --- | --- | --- |
| Choosing a program | The Provider menu on any settled or resting conversation. A new conversation starts on the station's `agent`. | Chosen when a thread starts. |
| Changing it mid-conversation | Yes, with the history carried and a note on the transcript. | No: the provider is locked once the thread starts. **Deliberate difference:** Tend has no new-thread lock. |
| Availability | ready, installed, not signed in, not installed, unavailable, each with its reason as visible text. | Distinguishes a missing CLI from a missing login. |
| Setup and sign-in feedback | The row says how to install or sign in, in the program's own commands. A spawn that cannot run says the same sentence. | README asks you to install and sign into at least one provider, with each one's login command. |
| Model settings | The program's own settings, in its own words; per-turn settings labelled "(next turn)". | Model settings per thread. |
| Permissions | The program's own requests and modes, relayed; Tend adds no mode of its own. | Its own "full access" and "supervised" modes over the provider's. **Deliberate difference:** Tend has no permission overrides. |
| Errors | A refused switch or spawn names the reason on that one session; the rest of Tend is unaffected. | Shown per provider. |
