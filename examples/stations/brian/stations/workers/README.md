# Workers

On the devbox Workers (and Backlog) are served by the `workers` ladder:
Claude Code on `work`, then Claude Code on the machine's own sign-in, then Pi on the
`tend-base` LiteLLM key, then Pi on `tend-backup`, all on Claude Opus at
medium effort. A Worker whose key spends its budget (a 429
`budget_exceeded`) moves at once to the next free rung — `tend-base` to
`tend-backup` — and moves back up at its next idle once the budget resets at
00:00 UTC. A Worker pinned to `us-only` walks only `tend-base` and
`tend-backup`.

Workers is the Tend-native replacement for Pi subagents.
`delegate` durably accepts one goal and returns its roster slot immediately.
Workspace provisioning and Pi startup continue as managed background work in
either role:

- **frontline** — a durable first-class peer, always drawn top-level, in its own
  isolated shallow clone;
- **background** — a bounded collaborator grouped under the Worker that
  delegated it, in its own isolated shallow clone.

Every `delegate` call must choose the role explicitly. There is no default:
`frontline` creates a sibling; `background` creates a child.

A caller may instead ask for `workspace: { mode: "shared" }` and join one shared
managed checkout per repository and branch. There is no Worker limit: the region
shows an advisory count, never a refusal.

`delegate` is agent-callable, because Worker-to-Worker delegation is the
replacement for subagents. Origin is stamped from the authenticated caller — the
user, or the delegating agent's session — and never from input. A background
Worker delegated by an agent records that agent as its supervisor when the
launch is accepted. The durable recipe includes workspace choice, model route,
thinking level, and interactive mode; a replacement activation resumes it, and
the stable `worker:<slot>` identity adopts a session that already committed.

`inspect` answers roster identity, origin, supervisor, goal, live or resting
state, workspace path, and a mail summary (message count and last revision) for
one Worker. The mail summary is read through the public `sessions.messages`,
because a station's session props carry no mail. Named with nothing, it answers
the roster in brief — each Worker not archived as its workerId, title, state,
supervisor and last change, and a count of the archived ones — because every
Worker in full outgrows what an agent's tool can carry. Named with a root, it
answers that tree the same way.

Every delegated Worker starts with its goal and, when supervised, its
supervisor's session id. The Worker ends with its result as its last message,
and when it rests the controller delivers that message to its supervisor — a
result on success, or a reason on failure. A startup failure, a crash, an
archive, or a rest with no message is recorded durably and the controller
sends the failure envelope, retrying delivery and waking a resting supervisor.
Silence is never interpreted as success. A background Worker's natural end is
rest → an explicit `archive`; at
rest it is drawn as *returned* and keeps its card, mail, and outcome until then.
Once archived it leaves the draw (only a Worker whose clean-up failed stays,
under its goal); the roster keeps it, so `inspect` by `workerId` still answers.
A clone holding work Tend would not throw away stays on disk: the page's Kept clones
plate and `keptClones` list it, and only a press deletes it. A local commit whose
patch is already on its origin branch or the default branch (`git cherry` marks it
`-`), as after a rebase, is not work worth keeping; a stash is. A kept clone drops
its dependencies and build output, so it holds only that work. Archiving a Worker
already archived answers it under `alreadyArchived`; when its clone was kept and the
caller is the person or the Worker's supervisor, it re-checks the clone and answers
whether it was reclaimed or is still kept, and why.

Workers keeps every station's scheduled Slack messages; Safety refuses Slack's own
scheduler. Any Worker, lead or Backlog conversation calls `scheduleSend` with a channel,
a topic, what the message should say, when, and the PRs it covers with the checks each must
pass. The same topic in the same channel stays one message. When the time comes, inside
working hours, Workers checks each PR live and leaves out the ones that fail. If none pass,
the message is skipped. Otherwise Workers mails the session that scheduled it (or the Lead
Worker, if that session has gone) to write and post it once, and that session records it
with `markScheduledSent`. The page's Scheduled messages plate lists the messages still to
go out, with Edit and Cancel.

A Worker whose program stopped and that waits on no answer leaves the board by itself
when its start was refused, when its PR merged or closed or its clone was
reclaimed, or when it has not moved for three days; the Lead Worker never
does, nor does one standing in an open workflow stage. A Worker whose clone holds work GitHub lacks stays, with one line on the
Lead Worker's **Unsaved work** board until it is pushed (glossary: **Session
retirement**, **Unsaved work**).

A parent can call `actions.workers.clearSettled({})` to clear all its returned
background children and failed launches at once. The authenticated caller determines the parent identity; an agent
cannot name a different parent. Completed child trees are marked leaving and
archived in the background by the same drain as every other archive, preserving
their history and reclaiming clean managed clones; an archive that fails stays
leaving, is retried on the next pass, and mails the parent. Trees with any
unfinished background Worker stay visible. The result names the Worker ids now
leaving, skipped trees, and refusals; repeating the call is safe.
The user can target a parent with `{ parentSessionId }`.

`archive` is also available to Workers, and to coordinators and lanes in any
other station that start Workers with `actions.workers.archive`, but agent
authority is narrow: an agent may archive only the background Workers below it,
and only after each has reported and returned, or its launch failed before
creating a session. An agent the person delegated archive to is held to the
same tree; a refusal names the session that started the Worker, so the caller
can ask it. Mail wakes a Worker to handle a message. `archive` takes the completed
child off the board and safely attempts clone cleanup. The user may archive any
Worker or pending slot; `stopTree` remains user-only. The verb wears the same
word everywhere: a returned Worker is a resting row wearing it, and the kit's
Archive on that row is this action. Every archive goes
through Tend's one `sessions.archive` path, so the Workers
`sessionLifecycle.remove` hook is where a Tend-managed isolated clone is let go:

1. the hook writes a durable cleanup intent (slot plus managed path) beside the
   roster, before any side effect;
2. it archives supervised background descendants deepest-first through that same
   public verb — a Worker that moved away detaches from the cascade, and
   frontline Workers are peers that are never swept by ancestry. A background
   child that has not landed yet is archived by slot, as below;
3. it marks the record archived and answers. The daemon waits at most 60
   seconds for the hook, and a clone's teardown (its containers, Git's word on
   what it holds, deleting gigabytes) has no bound that fits under that, least
   of all for a batch of Workers at once. So the clone is never touched inside
   the hook: once the session has left the board, the next reconcile hands the
   intent to one background run that checks each clone in the validated managed
   root, removes it unless it holds work nothing else does, and drops the
   intent after recording removal or retention. A run that fails names the
   Worker on the board and the next reconcile tries again. A restore or a
   delete of a Worker whose clone the run has in hand waits for that clone,
   and the run never picks up a Worker a hook is still working on; a station
   that stops lets the clone in hand finish and starts no other.

A Worker's processes end with it. The daemon starts each conversation's
agent in a process group of its own, so a shell, test runner or browser the
Worker backgrounds belongs to that group; archiving the Worker
signals the whole group (TERM, a grace window, KILL) and the hook above runs
only after the group is gone — nothing is still running in the clone it
removes. A group that outlives SIGKILL is reported in the daemon log, and
the daemon notes each group beside its launch files so a daemon that died
mid-conversation reaps what it left at the next boot.

`archive` also takes a `slot` instead of a session id for an accepted launch
that has not produced a session, including a terminal startup failure. This is
the explicit act that attempts safe cleanup of the clone the launch prepared.
The launch stops at its next step: it never spawns, a clone it finishes
preparing is reclaimed the same way, and a session that lands anyway is
archived through `sessions.archive` and never taken into a workflow node. A
task that Worker held fails, and the Worker that spawned it along an arrow
stays in its node with its child marked failed. A launch that fails does the
same to its task and its spawner, but the slot stays: `retry` keeps the node,
arrow and handoff it was launched for, takes the task and the spawner's child
back, and the tasks that held only on it wait again. Legacy roster
entries that predate durable launch recipes remain pending rather than being
guessed at.

**A clone lives as long as its session** (2026-09-30). Archive and Delete are
the only verbs; there is no clone without a session and no separate list of
kept clones.

- **Archive** removes the clone unless it holds work nothing else does:
  changed or untracked files, commits or stashes origin lacks, or ignored files
  that are not dependencies, caches, build output or a tool's own state (a
  hand-written `.env` counts; `node_modules`, `dist`, `generated`, `bin`,
  `supabase/.temp`, `.pi/npm` and the like do not, nor does a `.env` Pantry
  created and recorded in the slot's `metadata.json` — the lists are in
  `lib/managed-workspaces.ts`). A kept clone names the path that kept it. A
  session that ended on the board and stayed ended for a day loses its clone
  the same way, and a clone no record names is removed when clean. A commit only the reflog
  reaches is one the checkout already let go of. It also keeps a clone whose
  origin changed, that has files outside the checkout, or that Git cannot
  prove clean. A kept clone stays with the archived record, and the roster
  records why (the fragments are `lib/clone-retention.ts`). No network fetch
  or force-delete is part of an archive.
- **Restore** brings the Worker back onto the clone it kept, contents as they
  were, or reprovisions a missing one, and forgets a cleanup the background run
  has not reached yet.
- **Delete** from the Archive dispatches the `remove` hook with reason
  `delete`: the clone goes with the record, local work included, through the
  same background run. The record is what is being deleted, so the clone's fate
  never blocks it, and a removal that fails is recorded and the record still
  goes.

**A clone has exactly one owner record**
(`docs/adr/2026-10-01-one-owner-per-clone.md`). A record owns the clone it
provisioned (`isolated`) or one it took over (`inherited`, naming the managed
namespace and slot the clone lives under). A handover moves ownership through
`lib/clone-transfer.ts`; nothing shares a clone. When a Worker hands its
session to Fixers (`to-prs`), the handoff carries its clone: Fixers' record takes it
over, the session's lifecycle owner moves to Fixers with the session, and the
Worker leaves this roster — dropped, not archived. Archive, delete and restore
of that session then run Fixers' hooks, which dispose of the clone where it
lives, its services with it.

What a Worker started in its clone ends with it. Before either verb's
background run touches the clone, it finds the Docker containers that bind-mount something
inside the slot (a `supabase start`, a `docker compose up`). A project label
is not an owner: Supabase's `project_id` and Compose's default name
(`checkout`) repeat across clones. So a project goes whole (containers,
volumes and network, by the Compose or Supabase CLI label) only when none of
its containers binds a path under the home directory outside this clone. A
stack another clone or the person's own checkout started keeps running, and
only the containers that reach into this clone go (`lib/clone-services.ts`).
The data goes with the clone: when an archive removes the clone, the
project's volumes and network go too, once nothing with its label is left.
When it keeps the clone, it keeps them as well, and the roster records the
project names (`serviceData`). Restore finds the database where it was, and
Delete drops what was recorded along with the clone.
Docker runs outside the Worker's
process group, so archiving never reached these; left running, they re-created
their mount points as root once the clone was gone. Services follow the clone:
whoever owns the clone stops them. A teardown that fails leaves the clone and
its stack where they are, names the failure on the board, and is tried again
on the next reconcile; a delete goes ahead regardless.

A Worker whose session moved into a station that declares no
`sessionLifecycle` — a workflow node — keeps this station as its lifecycle
owner, so its archive and delete reach the same hook wherever it stands.

Shared checkouts, active Workers, and unrostered directories are never swept.
Activation resumes interrupted cleanup and checks archived clones left behind,
but does not repeatedly retry recorded retention. `restore` reuses a retained
clone without resetting its contents, or reprovisions a missing one.

A Worker's `database` ask carries `needs`, `lease`, `fresh` and `storage` to
Pantry. `storage` is `lease` by default: an auth or full lease gets a fake GCS
of its own, and its env file sets the adapter's storage key (in the monorepo,
`STORAGE_EMULATOR_HOST` in `.env`, which Bun loads into every process in the
checkout). `storage: "none"` sends no companion, so the file names no fake GCS
and Pantry takes down one the lease already runs; it is for runs that must
reach real GCS. The ready answer says where GCS goes either way.

The roster is durable, private, validated JSON under Tend's user state
(`$XDG_STATE_HOME/tend/workers/roster.json`, owner-only). Delegation writes its
complete launch recipe there before it provisions or spawns anything. Managed
work is retired during activation replacement; the next activation resumes the
recipe, while a session that committed before retirement is re-adopted through
the `worker:<slot>` display name instead of being started again. Every count is
derived from that file joined with the station's sessions;
Workers that left this station stay as departed audit entries, and sessions here
without a roster entry are drawn in an ungrouped lane.

Conversations forked through `resume-conversation` are the frozen one-time
import and never enter the roster.

Sessions start on the program the `program` setting names — pi by default,
inside the repository's dev shell with `--workflow-profile tend`, through the
machine's `agentShell` command when one is set and plainly otherwise. The
machine's catalog carries the other shipped programs too, each taught
Workers' skills, so a Worker switched from its Provider menu keeps them. The repositories come from the station's
`repositories` setting; the first is the default.

## Settings

Workers reads these settings from `workers/settings.json` — a JSON object,
edited as well in **Settings › Stations**:

- `machine` — `local`, or the host Workers run on. `local` means this machine
  (macOS or Linux): zellij and pi, both on `PATH`. A host runs the workers over
  ssh.
- `login` — the GitHub login Workers act as. Optional; without it a Worker
  cannot hand over its own PR, and the refusal names this setting.
- `repositories` — one `owner/name` per line; the first is the default.
  Optional; with none a delegation refuses, naming this setting.
- `namingModel` — the model that names conversations. Optional; without it a
  conversation is named from its own first line. A Worker is named for a
  ticket (`THE-4325 Add unread index to notifications`) or, without one, for a
  concrete action. A ticket id in the branch, the delegated goal or the opening
  ask is read without the model; the model writes the action and may infer a
  ticket. An unclear name is asked again each hour the Worker has grown, until a
  ticket or a clear goal settles it; a settled name never changes. The ticket is
  the Worker's `ticket` in the projection.
- `ticketTeams` — the Linear team keys a ticket id starts with, e.g. `ENG`.
  Optional; with none, any `KEY-123` counts as a ticket.
- `agentShell` — the command that enters the machine's dev shell before pi,
  for a host whose pi runs inside one. Optional; empty means pi runs plainly.
- `program` — what new Workers start on: `pi`, `claude-code`, `codex` or
  `opencode`. Optional; absent means pi. Any other name is refused when the
  station loads. Whichever it names, every Worker can switch to the others
  from its Provider menu.
- `gcloudAuth` — whether Workers offers `askGcloud` and `revokeGcloud`, the
  actions every Worker, on any program, uses to put a scope in front of the
  person and sign gcloud in on their answer, with the `worker-gcloud` skill
  that teaches them. A switch, off by default; off means no such action
  stands. On a Tend older than station asks, pi keeps its own extension
  instead (`ask_gcloud_auth`, `ask_gcloud_revoke`) and the actions stay off.
- `tunnels` — whether Workers registers `requestTunnel` and `releaseTunnel`,
  the verbs a Worker uses to ask this Mac's Tunnels station to forward a
  devbox port. A switch, off by default; off means no such verb stands.
- `fallbacks` — the routes a Worker moves to when its model's route keeps
  failing with a temporary provider error, one line per route:
  `litellm/fireworks/global/deepseek-v4-1-flash -> litellm/venice/us/deepseek-v4-1-flash`,
  more routes after the arrow in order, separated by commas. A route reached by
  fallback follows its own line, skipping routes already tried. Optional; a
  model with no line has no fallback, and a line of any other shape refuses the
  settings, naming this key.

The shipped Workers carries `{"machine": "local", "repositories": []}` with
both providers off: it runs on this machine as soon as the app opens. Add your
GitHub login and a repository — in **Settings › Stations**, or
`workers/settings.json` by hand or by an agent — before delegating. A shipped
Workers is configured through **Customize** first: the copy is the user's
configuration, and its settings file lives in it.

Claude Code work uses `delegate` with `program: "claude-code"` and
`role: "background"`. Discover configured model ids with
`models({ program: "claude-code" })`, then pass a bounded goal and the chosen
model and thinking level. Keep the returned workerId for `inspect`, `logs`,
`wait`, `cancel`, and `retry`. Tend owns the isolated checkout, transcript,
supervisor relationship, and terminal report through the usual Worker lifecycle.
Workers exposes no `claudeCode` command action. Agents must not launch Claude
Code through a shell or substitute a detached process after a refusal.

## Files

The station (`tend.station.ts` → `station.ts`) is the loop, the arrival,
`prompted` (the person's first words to a New worker draft name it, show it
and make it a Worker; words spoken while the station was not running are
locked by its first pass), the lifecycle hook and the delegation verbs (`delegate`, `done`,
`to-prs`, `archive`, the asks,
the tunnels, the replacement verbs, the monitors), over these
siblings (the delegation itself is `lib/worker-delegation.ts`, the surface over
`worker-tend.ts`, `delegation-admission.ts`, `worker-projection.ts`,
`worker-mailbox.ts`, `supervisor-mail.ts`, `lane-naming.ts`, `model-catalog.ts`,
`worker-launch.ts`, `worker-recovery.ts` and `worker-retirement.ts`):

- `mail-relations.ts` — which mail is a report and which a delegation,
  read off the roster the station last published.
- `action-inputs.ts` — what each verb takes: every input schema, and
  `workspaceChoice`.
- `folder-actions.ts` — the folders (the page's fifth grouping): the filing
  rules read off the roster, the sweep, and the shelf's verbs.
- `lib/recovery-actions.ts` — diagnostics and recovery, each the delegation's
  own (`inspect`, `models`, `logs`, `cancel`, `wait`, `retry`,
  `clearSettled`, `clones`, `stopTree`).
- `worker-program.ts` — every offered program carrying the same Workers
  skills (`*-guidance.ts`) through `withSkills`. Each program's adapter owns
  its native instruction route; Workers neither lists programs nor knows
  their flags. `lib/workflow-profile.ts` composes the programs, including
  pi's extensions, and the generic dev-shell wrapper preserves them.
- Caveman (`lib/caveman.ts`, skills in `lib/caveman-skills.ts`, from
  JuliusBrussee/caveman) — each station's `caveman` settings give a voice per
  role: `off`, `caveman` or `ultra` for its lead, its Workers (PR sessions
  included) and its sub-Workers. The profile resolves them once. Each
  program carries the overlay skills (review wording on top of `review-pr`,
  commits, delegation contracts, and the task-type skills, each yielding to
  the setup's own skill), and each conversation carries its role's voice.
  Here: `cavemanLead`, `cavemanWorker`, `cavemanSubWorker` in
  `settings.json`; the other stations read `caveman` in `example-settings.ts`.
- `controller.ts` — the draw's types (`WorkersDraw`, `WorkerRegion`).

The six folders beneath these: `workflows/` (a Worker's workflow:
stages, each a station it owns that its sub-Workers work in, on any
program; the Worker gives the structure and Workers draws it on the
Worker's board as its delegate, see `workflows/README.md`; the
`worker-collaboration` skill teaches it; `worker-projects`
teaches a Worker on a project its peers, a ticket note and the R16 fence,
from `lib/projects/peer-guidance.ts`), `replacement/` (a Worker changing
the station that runs it), `desk/` (a row's life word), `monitors/` (a Worker's monitors), `folders/`
(the folders and who may file). `mail-relations.ts` is the station's
`mail.relations`: the tags it declares on mail between its sessions.

The view (`tend.view.tsx`) is the page — plates, rows, the selection, the
folders' carry — beside `intake.tsx` (New worker and the starting row) and
`desk.tsx` (`Desk`, the New worker draft, and the Pi
tool body, re-exported from `tend.view.tsx`). `view-model.ts` decides the
forest, `view-model-rows.ts` the rows and plates, `profile-visibility.ts`
the sidebar and ⌘K rows, `presentation.ts` the shell's related sessions.

"By state" is the shared inbox (`lib/inbox.ts`): Needs you, Running, then
Idle, folded. A Worker files whole under its most urgent member; a returned
Worker that reports nothing and asks nothing is Idle. Inside a tier the rows
group by Linear project in Backlog's index order: two or more under the
project's name, one alone wearing it as its first chip, the rest last.
`worker-filing.ts` gives each row its ticket — the launch's `ticket` ref, then
a ticket branch, then the namer's ticket, then the goal (a loose session's
name) — and `lib/projects` files it as the station draws: by the project ref
its session wears, else by its ticket in Backlog's `items.json`. The ticket a
Worker's session wears is only the launch's `ticket` ref, then the branch
(`workerWornTicketOf`): the namer's ticket may come from the goal or the
model's reply, so "unlike THE-12" never joins THE-12's project, and the one
it takes from the branch is the branch's already. Each pass `stampTickets` (`lib/projects/stamp`) gives the session that ticket's ref,
pointing at Backlog's desk for it, and the ticket's project, so Backlog's
peers reach it and a ticket note finds it. The sidebar shows only what needs you or runs, a project row over
two or more that opens Backlog's desk for the project, and running or asking sub-Workers after
their Worker, nested by the session tree; every Worker stays in ⌘K. Folder,
branch, machine and no grouping are unchanged.

## Messages between sessions: sessions.send, the delivery chosen every time

Every message between sessions is the daemon's `sessions.send { id, body,
delivery, when, requestId }` (ADR `docs/adr/2026-10-01-mail-metadata.md`): a Worker
reaches any session on its daemon without a grant, and there is no Workers verb
to remember. `requestId` is the send's idempotency key: required, a fresh one
per message, and a repeat under it is the same send, a no-op. `delivery` is
required and has no default:

- `"steer"` — the default choice: committed as mail and spoken into the
  recipient's running turn through its program's steering mode. A program
  that cannot be steered hears it queued, and the answer says so.
- `"queue"` — committed as mail; the recipient reads it at its next turn
  boundary, and a resting one is woken. Only when your words cannot change
  the work in flight.

`when` is required too: `"now"` sends whatever the recipient is doing;
`"running"` sends only into a turn already running, and is refused, writing
nothing, when the recipient is between turns, so it never starts one.

The daemon signs mail with its sender — the Worker, even through one of
Workers' actions — so a background Worker's report is any mail its own
session sent its supervisor this rest cycle; `scanRests` reads the mailbox
alone. Workers declares `mail.relations` (`mail-relations.ts`): mail from a
background Worker to its supervisor is tagged `report`, from a supervisor to
its sub-Worker `delegation`. Its own mail is tagged too — `rest-notice` and
`launch-failure` from the loop, `answer` from `replyToWorker`, `ask-answer`
from the asks, `brief`, `handoff` and `left` from the workflows — and the
recipient reads the tags on the header Tend writes, never in the body.

A sub-Worker whose turn ends on a temporary provider error (`lib/provider-retry.ts`)
is not mailed up at once. Workers resumes the same session, the same clone and
edits, with a note that it is a retry, after 30 s, then 1, 2 and 4 minutes, then
every 4 minutes. Ten minutes after the first failure in a row it moves the
session to the next route for its model in the `fallbacks` setting (through
`sessions.configure`), mails the supervisor one `route-switch` line naming the
old and new route, resumes it and starts ten fresh minutes. A turn that ends
any other way ends the run. Once no untried route is left the supervisor gets
the failure mail naming every route tried; a model with no `fallbacks` line
says so. The run (first failure, retries sent, routes tried) is kept in the
roster entry's `providerRetry`, so a reload keeps it.

Each failure mail carries `recovery` text for its kind of failure: a rate limit
or a provider that kept failing says the request was fine and the station
already retried, a refused credential says to fix the account, an invalid
request says to correct the configuration, and a spent budget says to raise it
or change model.

A background Worker never stops unheard. Its supervisor, while on the
board, gets a `rest-notice` when the Worker rests without reporting, fails,
is interrupted by a daemon restart and has not resumed, is archived or
leaves the station before reporting, or sits idle five minutes without
starting its first turn; a report this cycle stands in for the notice. A
rest with a last message says the Worker came to rest and quotes it —
never "finished", which only a report earns. A Worker missing from Workers'
own session list has left only when it is archived or Tend answers that its
session is not found; otherwise it may be running elsewhere and nothing is
sent. The stop and last message of each mailed rest are kept as a hash: a
later rest that says the same thing is stamped without mailing again. A failed
or cancelled rest adds its status, its summary and the supervisor's mailbox
revision to that hash, so a new failure after the Worker was resumed is always
mailed, while a rescan of the same rest never repeats. A Worker resting while it waits is parked and sends nothing: on
a sub-Worker of its own not yet accounted for, or on a monitor that is
enabled, unpaused and notifies. When the wait ends the Worker either wakes
to its child's mail or its rest goes up as usual — a monitor that pauses
ends the wait too.

`message` is retired: for one alpha it refuses, saying to use
`sessions.send`, and a background Worker's `done` refuses, saying to report
by mail; done is the frontline Worker's word to the person.

## Done: the Worker's word, the person's call

A Worker does not end itself. When its work is finished — pushed, the PR
opened or merged, or there was nothing to put on GitHub — it says so with
`done({ summary, pr? })`: one sentence, and the PR number when the work is on
one. Only the Worker's own session may say it; the word stands in the roster
(`done`), a later word replaces it, and the action answers with what happens
next so the agent ends its turn and waits.

The page files a done Worker under Needs you with the word `done · PR #42 ·
your call`. Done is not the end: pushed or merged, the person may still follow up
in the same session, so nothing is offered to end it — Archive stays where it
always is. With a PR, `done` hands this very session to Fixers
itself — the open PR on the Worker's checkout branch decides, not anything the
agent says — compacted, moved, watching the PR from the same checkout, through
the `babysit` handoff; a failed hand-off is logged and `done` still succeeds.
`to-prs` stays as the person's and the Lead's press for the same hand-off.
The PR a Worker opens is a **draft**, and it hands it over
as one (WC-05, `backlog/workers-collaboration/issues/05-self-review-before-undraft.md`):
Fixers' self-review lane reviews it and flips it ready; the Worker never runs
`gh pr ready` or marks its own PR ready. The `done` description
and the Backlog's build brief all say so. Once the request is accepted the session wears the PR as
a ref (`#42`, its GitHub page, Fixers' desk) beside whatever it already wore —
set here, through this station's own handle, never by the agent. For a fresh session on the PR there is no second press:
archive here, press Fix on the PR in Fixers, and Fixers
delegates one.

## Compacting itself

A Worker compacts its own conversation with Tend's `sessions.compact({ keep })`;
Tend runs it once the Worker rests and tells it to carry on from the note.
Every Worker's brief names it once: batch Workers after each ticket's commit,
every other Worker at a natural break. A tend whose sessions cannot be
configured gets neither line.

## Ogidoc on the Worker's board: `ogidocStart`

A Worker runs an [Ogidoc](ogidoc/README.md) session in its checkout with
`ogidocStart({ name?, plan? })`. Workers draws the plan on the Worker's own board
(`drawnBy: "ogidoc"`) and carries the person's edits and comments to Ogidoc.
When the person hands over, the Worker takes the turn itself: Workers sends it
Ogidoc's prompt, and it answers with `ogidocReply({ reply })`. Ogidoc commits each
turn. `ogidocStop` stops the session and withdraws a waiting turn.

## Ogimap on the Worker's board: `ogimapStart`

[Ogimap](ogimap/README.md) is the same idea for a codebase that already exists. A
Worker scopes a task in its own conversation (it reads, and asks only what the code
can't tell it), then calls `ogimapStart({ title, prompt, brief })`. Workers starts
Ogimap in the Worker's checkout and hands the Worker each Ogimap turn: draw the part
of the flow map the task touches with the plan on it, then build what the person
settles on the map. The Worker answers each with `ogimapReply({ reply })`. Workers
draws the map on the Worker's board `ogimap` as boxes, frames and arrows; the person
edits it there and hands the pen over with `ogimapHand`. The map grows in the checkout
task by task. The setting **Map changes in Ogimap** (off, ask or auto; ask by default)
says how readily a Worker reaches for it. `ogimapStop` stops it.

## The desk

Since DK-05 the row has **one destination in three placements**: pressing it
opens this Worker's session desk in the focused pane, ▣ opens it beside,
⌘-click opens it as a new tab, and the row's ⋯ splits and renames that same
desk tab. There is no **Pair** verb, and pressing a row and pressing its
sidebar entry land in the same place. The sidebar and ⌘K rows land on the
Worker's desk, titled with the Worker's name (the shell titles a desk tab from
that row, so it never prints the session id). The session desk is Tend's own;
this station's `Desk` export draws only the New worker draft: its own composer
until the draft's session stands, then that session's chat through the kit
`Conversation` with the workspace choice in its `head`. The draft's program
runs until the person sends, presses Discard or changes workspace; leaving or
closing its desk never pauses it, the draft is spawned with `keepAlive: true`
so the daemon's idle release passes it over, and New worker brings a draft
found resting back once. Its first words set `keepAlive` back to `false`. Once
the person's words make it a Worker, the desk hands over to the Worker's
session desk.

Tests: `bun test` here (the row's one destination; the `Desk` export). The
harness state `visual.html?state=desk-workers&layout=x1workers` renders the
Workers page from fixtures once `bun run tooling/visual/fixture-views.ts` has
built the Workers fixture view.

## Monitors

A Worker may leave a monitor behind (`docs/worker-monitors.md`): the body of
`async function check(api)` it writes once, which the loop runs every tick on
this station's machine while the Worker rests, and whose status change
arrives as mail — and mail wakes a resting Worker. That replaces polling in
the conversation for CI, a review, a merge, a deploy, a job, a row. `api`
gives the body `run` (judged as the Worker's own shell call first, then the
managed command runner, so `gh` is serialized; a refused command fails the run),
`fetch`, `previous`, `signal` and `log`; the body returns
`{ status: "ok" | "alert", summary, data? }`. No imports; source ≤ 8 KiB,
summary ≤ 240 characters, data ≤ 4 KiB, timeout ≤ 60 s, five monitors per
Worker.

Monitors are dynamic, never a reload: `addMonitor` compiles the source with
Bun's transpiler, dry-runs it once, refuses broken code with the error, and
stores the record in `monitors.json` beside the roster; the loop compiles
each source once per activation and runs every enabled monitor concurrently,
each under its own timeout. Three consecutive errors pause a monitor and mail
its owner once; `setMonitor { enabled: true }` clears the pause;
`removeMonitor` deletes; `listMonitors` answers the last run (an agent sees
only its own; the user any Worker's). An archived Worker's monitors go with
it, and the tick collects the monitors of archived and departed slots. The
draw carries `monitors[sessionId]`; a monitored Worker's row and session card
wear one chip over all of them — `3 monitors`, or `1 of 3 alert` — every
monitor named in its title, the same chip that counts the Worker's saved code
(below). The prepared Pi skill
(`worker-monitors`) tells a Worker the contract and a worked example.

`watchSlack` writes the monitor for a Slack thread and the channel after it
(read every 15 minutes; replies, edits, deletions and reactions are news),
so any Worker program can wait on a person without authoring a check — see
`docs/worker-monitors.md` § Slack conversations.

Tests: `bun test tests/workers/monitors.test.ts` (the runtime's gate and
bounds, the store, the tick over a fake Tend, the four actions' decisions).

## Saved code

A Worker keeps a small program it reruns with `code.save` and runs it again
by name with new arguments with `code.run`. Tend runs it in its isolate,
whatever program the Worker is on, and every Tend call it makes meets the
Worker's own permission gate. Tend keeps the record on the session, beside
its boards; it carries across a program switch and goes when the Worker is
archived. Only kind `program` runs today; `render` and `check` records are
kept for a later lock into a kit.

The row and card chip reads `2 saved`, or `2 saved · 1 of 3 alert` beside
monitors; the title names each record with its kind and revision. Pressing
the row's chip opens the Worker's page (`code-page.tsx`): every record with
its kind, revision, saved at, sha and source, each program's last run (when,
how long, ok or the error's first line) and its run count, then every monitor with its
rule, its numbers and its last results. The sources come from
`readSavedCode`, which only the person can call: no agent or Lead reads
them. The chip reads `tend.code.heldList`, which carries no sources.

Tests: `bun test` here (`code-facts.test.ts`, the chip and page in
`tend.view.test.tsx`).

## Google Cloud, on the person's say-so

When the `gcloudAuth` switch is on, every Worker, whatever program it runs,
has two Workers actions (`lib/gcloud-asks.ts`): `askGcloud { mode, scope }`
and `revokeGcloud { mode }`, `mode` being `login` (the gcloud CLI's account)
or `application-default` (ADC for client libraries). The `worker-gcloud` skill
every program carries (`gcloud-guidance.ts`) makes the scope a promise the
agent writes plainly — project, resources, operations, what it will not do —
because the call's `scope` lands in the transcript, where the person and their
permission reviewer read it; the agent then does only that, and revokes.

Both actions answer at once and ask the person through
`tend.sessions.askForStation`, whose answers go to Workers' own code, never
mailed with their value; the Worker hears only the words Workers answers.
`askGcloud` first asks Allow / Deny on the Worker's board, naming the scope;
Deny is one sentence back and nothing runs. Allow starts
`gcloud auth [application-default] login --no-launch-browser` on the Worker's
machine with the station's environment, reads the sign-in address off gcloud's
output, and asks a **secret** question whose Open press gives that address.
The code goes down gcloud's stdin and nowhere else: not the transcript, not
the state document, not the board. The Worker hears "Authenticated (login) as
…" or "Not authenticated", never the code. A refused code is refused to the
person with gcloud's reason while a fresh sign-in stands behind the same
question. A question closed unanswered (withdrawn, the session archived, the
station reloaded) stops the waiting gcloud. `revokeGcloud` asks Revoke / Keep,
then runs `gcloud auth revoke` / `gcloud auth application-default revoke
--quiet`; nothing revokes on its own, because another session may be using
the same credential.

On a Tend without station asks (`STATION_ASK_ANSWERS` absent from `tend`),
the switch keeps today's pi extension (`lib/gcloud-auth.ts`) and offers no
actions, so nothing regresses before the install. The extension goes in a
follow-up once every machine runs the new build.

Tests: `lib/gcloud-asks.test.ts` (the asks against a fake gcloud), the
switch cases in `worker-program.test.ts` and `tend.station.test.ts`, the
daemon's station asks in `apps/daemon/src/sessions/session-asks.test.ts`, and
`lib/gcloud-auth.test.ts` for the pi fallback.

## Asks (`lib/asks`, docs/asks.md)

A Worker that needs the person's word before it goes on calls Tend's
`sessions_ask` and ends its turn when it waits. The question stands on the
Worker's own board in the `tend-asks` widget, and its row wears the amber dot
and `needs you` while one waits (Tend's own `asks.waiting` count on the
session); the row's Answer press opens the Worker (`openSession` with `{atShape: "tend-asks"}`: the daemon puts the questions page in front of the person). `ask` with `to: {kind: "you"}` is refused and points the
Worker at `sessions_ask`. The person answers on the board; the person's double
(the Lead, by the `@action` grant on `answer` it holds like its other actions; the press names which Worker) answers a Worker's question through this
station's `answer`, which Tend sends as the person's answer `by` that session,
and refuses on any question that is not an agent's own. `answer` is one verb
over a three-row table: a request the record knows (a ticket or a thread
question) is answered on the record and mailed to the Worker (`sessions.send`,
tagged `ask-answer`, so a resting Worker is revived to hear it); a question on
the named session's board goes to `sessions.answerAsk`; any other request is
pi's dialog over `sessions.respond`, as before. The open record asks ride the
draw as `asks`, each one on the asking session's row with the row's Reply.
The first pass of the loop moves what an older build left open to the person
(`lib/asks-move.ts`): each question from a Worker on the board is raised on
its board, and the record marks it moved. A replacement's confirm is one of
them (below).
An ask on a ticket is the backlog station's (`actions.backlog.ask`): Workers
delivers to no ticket and says so. A Slack question is posted by the Worker
through its own Slack tool first, behind the permission, then recorded with
`{kind: "slack", link}`; the Worker's own monitor watches the
thread, and the person's paste on the row (`Asked #product`, no dot) is the
fallback.

## The change record

Every in-place replacement of a station carries a commit message —
`replaceStation { stationId, message: { subject, body } }`: the subject and
the body are the question the person answers on the Worker's board (`Replace
<station> with this version?`, Yes lands it, No changes nothing; a station-raised
question the Lead cannot answer for them); the body is why the change is made and
what was tested. `landReplacement` lands only on that question's Yes, found on
the Worker's board. The daemon keeps a per-station change log, answered by
`stations.history { stationId }` newest first and shown under the station
page's ⋯ menu as **History**. A Reload from disk records itself there too.
`landReplacement`'s receipt carries the entry it wrote.

A `carry-conflict` request (a carried tree's files changed on this machine)
starts one frontline Worker with the files and both digests, and is answered
with its slot. `stationSource` and `replaceStation` take `carried: { slot,
path }` for it: the subtree is read where the setup's `run:` step linked the
slot (`~/.local/state/tend/carried/<station>/<slot>`), merged there, staged
behind one board question that names the changed files, and landed through
`stations.load` with `operation.carried`, against the owner's tree as last
carried. Workers reads the slot on its own machine, so the Workers paired
with Pantry runs on Pantry's `machine`: this example's `"machine": "local"`
would look for the slot on the Mac.

## Hand-offs from other stations

`delegate` is served to every station's agents (`access: "all"`), so a lane
working elsewhere — a PR review, a fix, the person's hand on a PR — hands a task
off by calling `actions.workers.delegate` with role `frontline`. The new
Worker is a peer here: it does not report to the lane, and the lane stays on
its own work. Its origin records the calling session. `refs` on the input
(`[{kind, id, url?}]`, at most eight) are what the Worker is on — worn as chips
from spawn, kept in the durable launch recipe. A caller never names a project
(R9): a project ref is refused, from an agent's delegate and from any delegate
request a station did not open. The Worker wears its ticket's project, or a
sub-Worker its parent's, as Workers stamps it.


A session in another station may instead delegate `role: "background"` for a
bounded specialist. That Worker is its visible supervised child; when it
rests, the controller delivers its last message to that session.

A station's own code cannot call an action, so it asks through a Tend request
instead (`tend.requests`, `lib/delegate-requests`): the Backlog opens a
`delegate` request for a builder — the brief, the ticket ref pointing at its
own desk, the branch — and the loop launches it as an ordinary frontline
Worker with `origin: {kind: "station", stationId: "backlog"}`, answering the
request with the slot. The goal is the asking station's turn; a request may
also carry the person's own words for the Worker (`instruction`, kept on the
roster entry), which the launch prompts right after the goal with their
recall, so they read as the person's turn. The builder is this station's: its clone, its
lifecycle, its archive; the Backlog only reads where it stands. A
repository this profile does not manage is refused with the reason. The loop
refuses any request of a kind it does not read (it reads `delegate`), so a stray ask never holds this
station's room; and it carries the old on-disk queue over once
(`lib/legacy-requests`).

A session dragged onto Workers on the Board is adopted on arrival as a
frontline Worker of the user's: its display name is its goal, its checkout is
its own (`workspace: { mode: "foreign" }` — Tend never provisioned it, so it is
never reclaimed or restored), and the record joins on the session id rather
than the `worker:<slot>` name. Arrival is idempotent; a session the roster
already knows is left alone.

A session that arrives from Fixers — a fixer sent here by its
`to-workers` action, or one dragged across — keeps the checkout it worked in:
Fixers' record of it is reborn here as a frontline record under the same slot
(`lib/clone-transfer.ts` `registerArrival`, built by the `frontlineIn` the
babysit handover uses too); the reconcile that follows takes its clone over
and Fixers drops its own record, as the babysit handover does the other way. Such a session is told once, queued (`arrival-guidance.ts`),
that it is a Worker now: Fixers no longer briefs it or reads its
reports, `done` says when the work is on GitHub and hands the PR back;
it says where the work stands and waits for the person.

## Diagnostics and recovery

Use `actions.workers.delegate`, not a harness-specific `subagent` tool. Its
answer includes `workerId` (the durable slot); `inspect`, `logs`, `wait`,
`cancel`, `retry`, and `archive` accept that identity. Existing `slot` and
`sessionId` inputs remain compatible.

Lifecycle and outcome are separate. A background worker can be `returned`
with `result.status: failed`. Terminal provider errors from the public
conversation transcript are persisted with their message, category, HTTP
status, retryability, model and thinking setting when available. Retryable
comes from one table in `worker-diagnostics.ts`: 429, 5xx, network drops and a
gateway's missing model-group route are temporary; 400, 401, 403, a spent budget
and any other 404 are not. They appear
in supervisor mail and `inspect.lastError`. Old errors from earlier
turns and failed tool calls do not mark a later successful turn failed.
Unreported rests and unavailable diagnostics remain `unknown`.

- `models` reads a live conversation's configured model catalog, filtered by
  the active profile. When that catalog is available, delegate/retry reject
  unknown model ids and reasoning on models declaring `reasoning: false`
  before provisioning. A missing or temporarily unavailable catalog never
  blocks the first PR/Worker launch or a retry: route syntax and profile
  admission still apply, and Pi validates the model at startup. Only the
  explicit `models` lookup needs a live conversation. The returned
  thinking-level palette belongs to that source conversation; it is not a
  per-model provider compatibility guarantee. Provider-specific compatibility
  remains owned by the Pi provider's configuration.
- `logs` defaults to the latest 20 transcript items, with a maximum of 50 and
  bounded text per item. Each item carries its timestamp, its tool calls
  (`tools`: name, input, output, and whether it errored) and the mail it
  received (`mail`: sender and text); inputs, outputs and mail are cut to
  4,000 characters each, head and tail kept, unless `full: true` asks for them
  whole. `previousCursor` reads older pages; `nextCursor` is always set, so a
  supervisor's beat passes the last one to read only what is new (`items: []`
  when nothing is). A new epoch, or items rewritten before the cursor, expires
  it. It reads the public transcript API, omits thinking content and redacts
  common credential forms.
- `wait` returns a fresh result after a bounded wait (default 30 seconds, maximum
  60 seconds). Runtime failures return typed `unavailable` or `unsupported`
  responses with recovery guidance rather than asking the agent to retry blindly.
- `cancel` aborts a direct child's active turn through `sessions.abort`, leaving
  the workspace and transcript intact. `cancelling` acknowledges the request;
  only an observed idle/exited snapshot returns `stopped`. A worker still
  provisioning must obtain a session before it can be cancelled this way.
- `retry` creates a new, linked attempt from the recorded repository/branch,
  with optional model/thinking overrides. It preserves the previous checkout;
  uncommitted changes and conversation station are not copied. Running or
  still-provisioning attempts are refused. Repeated requests reuse an active
  replacement with matching configuration. Legacy/attached workers without a
  safe replay recipe require explicit delegation.

Recovery controls are restricted to the user or the worker's direct supervisor.
A supervisor cannot abort or retry another supervisor's child. These tools do
not change provider routes; only the station's own retry moves a Worker to a
route named in `fallbacks`.

Validation:

```sh
bun run check-types:examples
```

Failed launches have a **Clear** button on their row and **Clear failed** in the
Workers toolbar. These archive the roster entry even when no session was created;
clone cleanup still preserves local work. Any clear error is shown on the page.

A clone an archive kept is reached from its archived record: the Archive
page's Delete and Clear all delete it with the record, local work included.

Workers keep one claimable spare in the isolated workspace root, shared across
all repository and branch requests. Each warm clones a private generation and
publishes it only after its subprocesses have been reaped; the standing spare
is never mutated. A claim takes it as it stands without waiting for a warm.
After custody transfers, the background catch-up fetches remote-tracking refs
only: it never changes the Worker's HEAD, branch, index, or files. Fetch and
warm failures reach the station's diagnostics. Shared workspaces do not
maintain a second spare pool. The PR station disables spare cloning entirely.

`switchProgram` moves Workers onto another offered program (`{program, model, scope, ids}`: `scope: "all"` or `"named"` with the session ids), one session at a time through `sessions.configure`, skipping archived Workers, those already there, and lead sessions; a busy Worker (the daemon refuses a switch mid-turn) is kept as pending in the station's `pending-programs.json` and switched by the station's next loop pass once its turn ends, a newer call replacing it and any other error stopping it and mailed once to the station's Lead (kept for the next answer while none stands). Every Worker station serves the same action over its own roster, where `all` means that station's own Workers; on Workers, `all` also reaches every other station offering it, found through `stations.actions()`, as the Lead Worker, and answers per station what switched, is pending, was skipped, or failed.
