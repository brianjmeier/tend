# Workers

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

Every delegated Worker starts with its goal and, when supervised, the
supervisor's session id—the one fact it cannot discover for itself. Before it
rests, it sends that supervisor exactly one terminal report — mail,
`sessions.send { id, body, delivery: "queue" }` — a result on
success, or a reason on failure. The report itself is the completion signal;
the controller does not add redundant success mail. A startup failure, crash,
or rest without a report is recorded durably and the controller sends the
failure envelope, retrying delivery and waking a resting supervisor. Silence is
never interpreted as success. A background Worker's natural end is report →
rest → an explicit `archive`; at
rest it is drawn as *returned* and keeps its card, mail, and outcome until then.

A parent can call `actions.workers.clearSettled({})` to clear all its returned
background children and failed launches at once. The authenticated caller determines the parent identity; an agent
cannot name a different parent. Completed child trees archive through the same
lifecycle hook, preserving their history and reclaiming clean managed clones. Trees
with any unfinished background Worker stay visible. The result names cleared
Worker ids, skipped trees, and cleanup failures; repeating the call is safe.
The user can target a parent with `{ parentSessionId }`.

`archive` is also available to Workers, but agent authority is narrow: a
Worker may archive only its own direct background child, and only after that
child has reported and returned, or its launch failed before creating a session. Mail wakes a Worker to handle a message. `archive` takes the completed
child off the board and safely attempts clone cleanup. The user may archive any
Worker or pending slot; `stopTree` remains user-only. The verb wears the same
word everywhere: a returned Worker is a resting row wearing it, and the kit's
Archive on that row is this action. Every archive goes
through Tend's one `sessions.archive` path, so the Workers
`sessionLifecycle.remove` hook is what reclaims a Tend-managed isolated clone:

1. the hook writes a durable cleanup intent (slot plus managed path) beside the
   roster, before any side effect;
2. it archives supervised background descendants deepest-first through that same
   public verb — a Worker that moved away detaches from the cascade, and
   frontline Workers are peers that are never swept by ancestry. A background
   child that has not landed yet is archived by slot, as below;
3. it checks this Worker's clone in the validated managed root, removes it unless
   it holds work nothing else does, and drops the intent after recording removal or retention.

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
  that are not dependencies, caches or build output (a local `.env` counts;
  `node_modules`, `dist`, `.cache`, `target` and the like do not — the list is
  `REBUILDABLE` in `lib/managed-workspaces.ts`). A commit only the reflog
  reaches is one the checkout already let go of. It also keeps a clone whose
  origin changed, that has files outside the checkout, or that Git cannot
  prove clean. A kept clone stays with the archived record: the record's
  subtitle reads `Clone kept · 1.4 GB · <reason>` on the Archive page, the size measured at archive time (the fragments are
  `lib/clone-retention.ts`), and the roster records the controller's sentence.
  No network fetch or force-delete is part of an archive.
- **Restore** brings the Worker back onto the clone it kept, contents as they
  were, or reprovisions a missing one; the subtitle goes back to its goal.
- **Delete** from the Archive dispatches the `remove` hook with reason
  `delete`: the clone goes with the record, local work included. The record is
  what is being deleted, so the clone's fate never blocks it, and a removal
  that fails is recorded and the record still goes.

**A clone has exactly one owner record**
(`docs/adr/2026-10-01-one-owner-per-clone.md`). A record owns the clone it
provisioned (`isolated`) or one it took over (`inherited`, naming the managed
namespace and slot the clone lives under). A handover moves ownership through
`lib/clone-transfer.ts`; nothing shares a clone. When a Worker hands its
session to PRs (babysit), the handoff carries its clone: PRs' record takes it
over, the session's lifecycle owner moves to PRs with the session, and the
Worker leaves this roster — dropped, not archived. Archive, delete and restore
of that session then run PRs' hooks, which dispose of the clone where it
lives, its services with it.

What a Worker started in its clone ends with it. Before either verb touches
the clone, the hook finds the Docker containers that bind-mount something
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
whoever owns the clone stops them. A teardown that fails refuses the archive,
which can then be retried; a delete goes ahead regardless.

A Worker whose session moved into a station that declares no
`sessionLifecycle` — a workflow node — keeps this station as its lifecycle
owner, so its archive and delete reach the same hook wherever it stands.

Shared checkouts, active Workers, and unrostered directories are never swept.
Activation resumes interrupted cleanup and checks archived clones left behind,
but does not repeatedly retry recorded retention. `restore` reuses a retained
clone without resetting its contents, or reprovisions a missing one.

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

Workers reads eight settings from `workers/settings.json` — a JSON object,
edited as well in **Settings › Stations**:

- `machine` — `local`, or the host Workers run on. `local` means this machine
  (macOS or Linux): zellij and pi, both on `PATH`. A host runs the workers over
  ssh.
- `login` — the GitHub login Workers act as. Optional; without it a Worker
  cannot babysit its own PR, and the refusal names this setting.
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
- `gcloudAuth` — whether a Worker's pi program carries the gcloud sign-in
  extension: `ask_gcloud_auth` and `ask_gcloud_revoke`, the tools that put a
  scope in front of the person and sign in on their answer. A switch, off by
  default; off means those tools do not exist for the agent.
- `tunnels` — whether Workers registers `requestTunnel` and `releaseTunnel`,
  the verbs a Worker uses to ask this Mac's Tunnels station to forward a
  devbox port. A switch, off by default; off means no such verb stands.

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
the lifecycle hook and the delegation verbs (`delegate`, `done`,
`babysit`, `archive`, the asks,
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
- `desk-actions.ts` — the desk's six verbs over the pairing backend
  (`filesList` … `filesReveal`).
- `lib/recovery-actions.ts` — diagnostics and recovery, each the delegation's
  own (`inspect`, `models`, `logs`, `cancel`, `wait`, `retry`,
  `clearSettled`, `clones`, `stopTree`).
- `worker-program.ts` — every offered program carrying the same Workers
  skills (`*-guidance.ts`) through `withSkills`. Each program's adapter owns
  its native instruction route; Workers neither lists programs nor knows
  their flags. `lib/workflow-profile.ts` composes the programs, including
  pi's extensions, and the generic dev-shell wrapper preserves them.
- `controller.ts` — the draw's types (`WorkersDraw`, `WorkerRegion`) and the
  pairing facts (`workerRoot`, `withDeskFacts`).

The six folders beneath these: `workflows/` (a Worker's workflow: stage
boxes on its board, each a station it owns that its sub-Workers work in, on
any program; the `worker-collaboration` skill teaches it), `replacement/` (a
Worker changing the station that runs it), `desk/` (the
pairing desk and its standing), `monitors/` (a Worker's monitors), `folders/`
(the folders and who may file). `mail-relations.ts` is the station's
`mail.relations`: the tags it declares on mail between its sessions.

The view (`tend.view.tsx`) is the page — plates, rows, the selection, the
folders' carry — beside `intake.tsx` (New worker and the starting row) and
`desk.tsx` (`Desk`, the done ask and the Pi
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
name) — and the station resolves the project from Backlog's `items.json` as
it draws. The sidebar shows only what needs you or runs, a project row over
two or more that opens the first, and running or asking sub-Workers after
their Worker, nested by the session tree; every Worker stays in ⌘K. Folder,
branch, machine and no grouping are unchanged.

## Messages between sessions: sessions.send, the delivery chosen every time

Every message between sessions is the daemon's `sessions.send { id, body,
delivery }` (ADR `docs/adr/2026-10-01-mail-metadata.md`): a Worker reaches any
session on its daemon without a grant, and there is no Workers verb to
remember. `delivery` is required and has no default:

- `"queue"` — committed as mail; the recipient reads it at its next turn
  boundary, and a resting one is woken. For anything that can wait for a
  natural pause: reports, answers, findings.
- `"steer"` — committed as mail and spoken into the recipient's running turn
  through its program's steering mode. A program that cannot be steered
  hears it queued, and the answer says so. Only to stop or redirect work in
  flight.

The daemon signs mail with its sender — the Worker, even through one of
Workers' actions — so a background Worker's report is any mail its own
session sent its supervisor this rest cycle; `scanRests` reads the mailbox
alone. Workers declares `mail.relations` (`mail-relations.ts`): mail from a
background Worker to its supervisor is tagged `report`, from a supervisor to
its sub-Worker `delegation`. Its own mail is tagged too — `rest-notice` and
`launch-failure` from the loop, `answer` from `replyToWorker`, `ask-answer`
from the asks, `brief`, `handoff` and `left` from the workflows — and the
recipient reads the tags on the header Tend writes, never in the body.

A background Worker never stops unheard. Its supervisor, while on the
board, gets a `rest-notice` when the Worker rests without reporting, fails,
is archived or leaves the station before reporting, or sits idle five
minutes without starting its first turn; a report this cycle stands in for
the notice. A Worker resting while it waits is parked and sends nothing: on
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
your call`, and the desk leads the conversation with it: the summary and the
choice. Done is not the end: pushed or merged, the person may still follow up
in the same session, so nothing is offered to end it — Archive stays where it
always is. With a PR, **Babysit #42 here** hands this very session to the PRs station —
compacted, moved, watching the PR from the same checkout — through the same
`babysit` handoff a Worker may request itself, which the user may now call by
naming the session. The PR a Worker opens is a **draft**, and it hands it over
as one (WC-05, `backlog/workers-collaboration/issues/05-self-review-before-undraft.md`):
PRs' self-review lane reviews it and flips it ready; the Worker never runs
`gh pr ready` or marks its own PR ready. The `babysit` and `done` descriptions
and the Backlog's build brief all say so. Once the request is accepted the session wears the PR as
a ref (`#42`, its GitHub page, PRs' desk) beside whatever it already wore —
set here, through this station's own handle, never by the agent. For a fresh session on the PR there is no second press:
archive here, press Fix on the PR in Pull Requests, and the PRs station
delegates one.

## The desk

A Worker's desk (`desk/worker-desk.tsx`, and `docs/pairing-on-workers.md` for how
it got there) stands over that Worker's own workspace, and since DK-07 it is the
only desk in the tree — there is no pairing station and no second copy. Since
DK-05 the row has **one destination in three placements**: pressing it opens
this Worker's desk in the focused pane, ▣ opens it beside, ⌘-click opens it as
a new tab, and the row's ⋯ splits and renames that same desk tab. There is no
**Pair** verb — opening a Worker is pairing with it — and the row no longer
opens a bare session tab, so pressing a row and pressing its sidebar entry now
land in the same place. The sidebar and ⌘K rows land on the Worker's desk, titled with the Worker's name (the shell titles a desk tab
from that row, so it never prints the session id). The root is the roster's — an isolated
Worker's managed clone, or the shared checkout it joined, named
`worker:<slot>` — so nothing is configured twice. A Worker still provisioning
has no Files yet; a foreign one (dragged in from elsewhere) never has, and the
desk says so. `worker-desk.tsx` keeps the desk itself; what the file actions
answer is `desk-answers.ts`, the editor's dispatches `desk-transport.ts`, the
`[tend file]` block `desk-attachment.ts`, the file tree `desk-file-tree.tsx`,
⌘P `desk-file-door.tsx`; how the desk stands and what it remembers are `lib/desk-standing.ts` and `lib/desk-arrangement.ts`, shared with the PRs held desk.

Nine actions serve the desk (`lib/desk-backend.ts`, root-agnostic):
`filesList`, `filesRead`, `filesSave`, `filesComplete`, `filesStatus`,
`filesIndex`, `filesGrep` and `filesSymbols` are user-only and answer only for a session on this station's board standing on
this station's declared machine (Personal: this Mac; Work: the devbox, where
the files are); `filesReveal` is the Worker's cue (`access: "station"`) — an
agent may cue only its own session, and a cue opens nothing. `filesStatus` is
`git status --porcelain=v2 --branch` over the root (`lib/git-status.ts` reads
it): the branch git is on NOW, the head, every changed path and a fingerprint
of the whole. Tend watches no filesystem, so the desk polls it while its file
region is open and the window is visible (`lib/desk-watch.ts` sets the
cadence; the window coming back into focus asks at once) — a changed
fingerprint is the same word an agent's `filesMoved` is: the open folders are
listed again and a clean buffer is read again (the kit editor's `refresh`
nonce). The tree's eyebrow prints that branch in place of the roster's clone
branch, a changed file wears git's letter (M · A · D · R · U · C) and a folder
with a change under it a dot. A save carries up to 48 KiB — the wire bounds
one RPC body at 64 KiB (`packages/protocol/src/request-limits.ts`), and larger
files open but refuse to save in words. `filesIndex` is a bounded walk of
the held-root lister under the root. Typed rows
include files and directories, including empty and ignored directories; the
file-only `paths` projection keeps existing editor calls compatible. Depth 64,
directory-list limits (500 entries or 32 KiB), 20,000 rows and a 600 KiB
serialized answer bound carry explicit partial reasons. Byte accounting uses the encoded JSON rows,
compatibility paths and reason entries, including escaped names. `.git` metadata
is excluded from traversal. ⌘P finds files and folders from anywhere by a few of their letters
(`lib/fuzzy.ts`, fzf's reading: word starts, runs and the file's own name
score; case never matters), prints the folder beside a file, and with
nothing typed lists what git changed above the root; a path ending in `/`
still browses that folder. The tree's filter searches the same index.
Under the files, two more sections a beat after the typing stops:
**Symbols** — `filesSymbols`, `workspace/symbol` on the same TypeScript
server completion runs (`lib/file-authoring/typescript-completion.ts`
`symbols()`; the server knows no project until a file is open in it, so the
desk hands it the file it is showing as `anchorPath`, opened at version 0) —
and **Content** — `filesGrep`, `git grep -z -n --column --untracked -F` (case
matters only with a capital; `grep -r` outside a repository; 200 hits then
`truncated`, `lib/grep-output.ts` reads both). `#name` asks for symbols
alone, `>words` for lines alone; choosing either opens the file with that
place selected, the way a cue's Reveal does. Where completion is off the
Symbols section says so in the same words. The projection carries the facts the
desk and the row read: `files[sessionId]` (root, label, LSP word) and
`reveal[sessionId]`; a cued Worker's row wears a `reveal · file · lines` chip.
Completion runs this profile's `typescript-language-server` over the
workspace's own `node_modules/typescript/lib/tsserver.js` and is off, with the
reason, when either is missing or where the file-authoring helper's
process-group retirement is unproven (Linux today; files still work there).
The prepared Pi skill tells a Worker about `filesReveal` and the `[tend file]`
block the person's shared lines arrive in.

Tests: `bun test` here (the five actions
through the testing kit; the row's one destination and its cue chip; the
`Desk` export) and `bun test ../../lib` (the backend over an
owner's `rootFor`; the desk's behaviour carried from the shipped example).
The harness state `visual.html?state=desk-workers&layout=x1workers` renders
this desk from fixtures once `bun run tooling/visual/fixture-views.ts` has
built the Workers fixture view.

## Monitors

A Worker may leave a monitor behind (`docs/worker-monitors.md`): the body of
`async function check(api)` it writes once, which the loop runs every tick on
this station's machine while the Worker rests, and whose status change
arrives as mail — and mail wakes a resting Worker. That replaces polling in
the conversation for CI, a review, a merge, a deploy, a job, a row. `api`
gives the body `run` (the managed command runner, so `gh` is serialized),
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
monitor named in its title. The prepared Pi skill
(`worker-monitors`) tells a Worker the contract and a worked example.

`watchSlack` writes the monitor for a Slack thread and the channel after it
(read every 15 minutes; replies, edits, deletions and reactions are news),
so any Worker program can wait on a person without authoring a check — see
`docs/worker-monitors.md` § Slack conversations.

Tests: `bun test tests/workers/monitors.test.ts` (the runtime's gate and
bounds, the store, the tick over a fake Tend, the four actions' decisions).

## Google Cloud, on the person's say-so

When the `gcloudAuth` switch is on, a Worker's pi program carries one
extension of its own (`lib/gcloud-auth.ts`, configured through pi's
`extensions` option in `lib/workflow-profile.ts`):
`ask_gcloud_auth { mode, scope }` and `ask_gcloud_revoke { mode }`, `mode`
being `login` (the gcloud CLI's account) or `application-default` (ADC for
client libraries). The tool's prompt guidelines make the scope a promise the
agent writes plainly — project, resources, operations, what it will not do —
because the call's `scope` lands in the transcript, where the person and their
permission reviewer read it; the agent then does only that, and revokes.

The sign-in is a two-ask dance the agent never sees inside. A `confirm`
(Allow / Deny on the row, Yes / No on the desk) carries the scope; Deny is
one sentence back and the run goes on. Allow starts
`gcloud auth [application-default] login --no-launch-browser` on the Worker's
machine, reads the sign-in address off gcloud's output, and asks a **secret**
input — pi's `input` wearing Tend's envelope as its placeholder
(`secretAskPlaceholder` in `tend`), which the daemon folds into the glance's
`ask.kind: "secret"` with `open`. The device that pressed Allow opens the
complete address once (the kit's shared `useAskFollowThrough`) even when the
code ask arrives before Allow is acknowledged, and draws a masked field
(`SecretField`) on the row and on the desk; the composer never answers it
and no draft holds the code. The code goes down gcloud's stdin and nowhere
else: the agent hears "Authenticated (login) as …" or "Not authenticated",
never the code. A refused code asks whether to try again — yes starts gcloud
over with a fresh address — and Esc on the field stops. There is no timeout
of Tend's own. `ask_gcloud_revoke` confirms, then `gcloud auth revoke` /
`gcloud auth application-default revoke --quiet`; nothing revokes on its own,
because another session may be using the same credential.

Tests: the `gcloud-auth.test.ts` suite (the
extension against a fake gcloud, the envelope pinned to the protocol's
decoder) and the row's and desk's secret cases in `tend.view.test.tsx` and
`packages/renderer/src/sessions/SessionSurface.test.tsx`.

## Asks (`lib/asks`, docs/asks.md)

A Worker that needs the person's word before it goes on calls `ask({to: {kind:
"you"}, question, kind, options?})` and ends its turn. The ask is one record
shared by every station (`$XDG_STATE_HOME/tend/asks.json`); its row wears the
amber dot and `Asks you`, the question is line two, and the answer is taken
there in the ask's shape — a confirm as Yes · No — through this station's
`answer`. That `answer` is one verb over a two-row table: a request the record
knows is answered on the record and mailed to the Worker (`sessions.send`,
tagged `ask-answer`, so a resting Worker is revived to hear it); any other request is pi's dialog
over `sessions.respond`, as before. The open asks ride the draw as `asks`,
each one on the asking session's row with the row's Reply.
An ask on a ticket is the backlog station's (`actions.backlog.ask`): Workers
delivers to no ticket and says so. A Slack question is posted by the Worker
through its own Slack tool first, behind the permission, then recorded with
`{kind: "slack", channel, thread}`; the Worker's own monitor watches the
thread, and the person's paste on the row (`Asked #product`, no dot) is the
fallback.

## The change record

Every in-place replacement of a station carries a commit message —
`replaceStation { stationId, message: { subject, body } }`: the subject is
the one line the person presses on, the body why the change is made and what was
tested. The daemon keeps a per-station change log, answered by
`stations.history { stationId }` newest first and shown under the station
page's ⋯ menu as **History**. A Reload from disk records itself there too.
`landReplacement`'s receipt carries the entry it wrote.

A `carry-conflict` request (a carried tree's files changed on this machine)
starts one frontline Worker with the files and both digests, and is answered
with its slot. `stationSource` and `replaceStation` take `carried: { slot,
path }` for it: the subtree is read where the setup's `run:` step linked the
slot (`~/.local/state/tend/carried/<station>/<slot>`), merged there, staged
behind one confirm ask that names the changed files, and landed through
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
from spawn, kept in the durable launch recipe.


A session in another station may instead delegate `role: "background"` for a
bounded specialist. That Worker is its visible supervised child and sends a
terminal report by session mail.

A station's own code cannot call an action, so it asks through a Tend request
instead (`tend.requests`, `lib/delegate-requests`): the Backlog opens a
`delegate` request for a builder — the brief, the ticket ref pointing at its
own desk, the branch — and the loop launches it as an ordinary frontline
Worker with `origin: {kind: "station", stationId: "backlog"}`, answering the
request with the slot. The builder is this station's: its clone, its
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

A session that arrives from Pull Requests — a fixer sent here by its
`to-workers` action, or one dragged across — keeps the checkout it worked in:
PRs' record of it is reborn here as a frontline record under the same slot
(`lib/clone-transfer.ts` `registerArrival`, built by the `frontlineIn` the
babysit handover uses too); the reconcile that follows takes its clone over
and PRs drops its own record, as the babysit handover does the other way. Such a session is told once, queued (`arrival-guidance.ts`),
that it is a Worker now: Pull Requests no longer briefs it or reads its
reports, `done` says when the work is on GitHub and `babysit` hands it back;
it says where the work stands and waits for the person.

## Diagnostics and recovery

Use `actions.workers.delegate`, not a harness-specific `subagent` tool. Its
answer includes `workerId` (the durable slot); `inspect`, `logs`, `wait`,
`cancel`, `retry`, and `archive` accept that identity. Existing `slot` and
`sessionId` inputs remain compatible.

Lifecycle and outcome are separate. A background worker can be `returned`
with `result.status: failed`. Terminal provider errors from the public
conversation transcript are persisted with their message, category, HTTP
status, retryability, model and thinking setting when available. They appear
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
  bounded text per item. `previousCursor` reads older pages; `nextCursor` reads
  forward. A changed epoch/revision expires cursors. It reads the public
  transcript API, omits thinking content and redacts common credential forms.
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
not change provider routes or silently select fallback models.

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
