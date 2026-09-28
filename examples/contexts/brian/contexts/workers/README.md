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
one session, one tree, or every Worker. The mail summary is read through the
public `sessions.messages`, because a context's session props carry no mail.

Every delegated Worker starts with its goal and, when supervised, the
supervisor's session id—the one fact it cannot discover for itself. Before it
rests, it sends that supervisor exactly one terminal report — through
`message` with `delivery: "queue"` — a result on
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
   frontline Workers are peers that are never swept by ancestry;
3. it checks this Worker's clone in the validated managed root, removes it only
   when clean, and drops the intent after recording removal or retention.

A Worker's processes end with it. The daemon starts each conversation's
agent in a process group of its own, so a shell, test runner or browser the
Worker backgrounds belongs to that group; archiving or killing the Worker
signals the whole group (TERM, a grace window, KILL) and the hook above runs
only after the group is gone — nothing is still running in the clone it
removes. A group that outlives SIGKILL is reported in the daemon log, and
the daemon notes each group beside its launch files so a daemon that died
mid-conversation reaps what it left at the next boot.

`archive` also takes a `slot` instead of a session id for an accepted launch
that has not produced a session, including a terminal startup failure. This is
the explicit act that attempts safe cleanup of the clone the launch prepared. Legacy roster
entries that predate durable launch recipes remain pending rather than being
guessed at.

Cleanup preserves changed, untracked, and ignored files, local-only commits,
stashes, and commits still reachable through reflogs. It also preserves a clone
when its origin differs, extra files exist outside the checkout, or Git cannot
prove it clean. Commit coverage uses locally recorded origin refs. No network
fetch or force-delete is part of cleanup.

A retained clone does not prevent archiving the Worker. Its path and reason
remain visible in Workers, with a user-only retry button; the row prints the
reason as a fragment (`changed or untracked files`, `workspace not owned`,
`left without archiving` — `lib/clone-retention.ts`) with the controller's
sentence on hover, and `clones({})` answers both as `fragment` and `reason`.
`clones({})` inventories
managed clones; `cleanupClones({ workerIds: [...] })` rechecks selected removed
Workers, or all removed Workers when ids are omitted. Both actions are user-only.
The retry still preserves local work: push or move it out before retrying.
Ignored files are deliberately conservative, so generated caches may need manual
removal. Agents can archive settled children but cannot bypass these checks.

**Clean up** is the press that takes the clone too (storage cleanup,
2026-09-17). A Worker that says `done` — its work pushed, merged, or nowhere it
needs to be — raises an offer bottom-right on the Workers page and its desk:
the Worker by name, its PR, one press. The offer stands twelve seconds, with a
hairline draining along its foot, holds under the pointer, and is made once per
word. `cleanUp({ sessionId })` (user-only) is the same verb the desk's ask
carries: the Worker is archived through the one lifecycle path above, and then
its clone goes, local work included, with the clones of the background
subworkers the archive took along. A clone another session still works in stays
with that session and is reported as kept.

**A clone in use is not retained.** `isCloneInUse` (`lib/worker-lifecycle.ts`)
says whether a retired Worker's clone is still somebody's workspace — another
context's live session holds it (the PRs babysitter after a handoff), a live
entry of this roster shares the checkout, or its own session is back on the
board. The projection marks such a Worker `cloneInUse`, the *Retained clones*
fold does not list it, and `clones({})` answers `held` for it. Nothing offers to
delete what a session is working in.

**Deleting the archived record never refuses.** Permanent deletion from the
Archive dispatches the `remove` hook with reason `delete`; the record is what is
being deleted, so the clone's fate cannot block it. The clone goes with the
record, local work included — the same discard as Clean up — unless a session
still works in it, in which case the clone stays with that session and the
record settles as held. A removal that fails leaves the clone recorded as
retained, for Reclaim or Delete on the page, and the record still goes.

A **departed** Worker — its session left the canvas without the hook running,
so the roster has an entry but no session to archive — keeps its clone through
every sweep, because the session may live on in another context. The user's
`cleanupClones({ workerIds: [...] })` and `deleteClone` reclaim such a clone
when he names it; `clones({})` lists it as removed, and the page's *Retained
clones* fold shows it as `clone kept` — the reason line saying it left without
archiving — with the same Reclaim (when
the inventory finds it clean) or Delete (confirmed) as a retained one. A
clone another context's session works in — the PRs babysitter after a
handoff — is preserved by name and never reclaimed. Four departed Workers
held 3 GB on the devbox before this reached them.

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
derived from that file joined with the context's sessions;
Workers that left this context stay as departed audit entries, and sessions here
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
  conversation is named from its own first line.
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
  the verbs a Worker uses to ask this Mac's Tunnels context to forward a
  devbox port. A switch, off by default; off means no such verb stands.

The shipped Workers carries `{"machine": "local", "repositories": []}` with
both providers off: it runs on this machine as soon as the app opens. Add your
GitHub login and a repository — in **Settings › Stations**, or
`workers/settings.json` by hand or by an agent — before delegating. A shipped
Workers is configured through **Customize** first: the copy is the user's
configuration, and its settings file lives in it.

`claudeCode { prompt }` is an agent-only action over the calling Worker's
recorded checkout. It currently answers `skipped` before starting Claude;
Team usage must be explicitly enabled in this station's source after its
active billing route is verified. When enabled, it runs the locally signed-in
Team account (`claude /login`,
not an inherited token) with a small environment, removing Vertex and API
credential overrides. The child requires Claude Code's filesystem sandbox; if the host
cannot provide it, the action fails instead of running unsandboxed. It runs in
write mode with file editing tools only and `.git` writes denied; the Worker inspects
and owns the resulting changes. A usage-limit refusal answers `skipped` rather
than failing the Worker's whole task. Disable Team usage credits in Admin settings
before using this action: the CLI cannot itself prevent overage billing if
credits are enabled. The subprocess loads no user/project settings, so settings
cannot reintroduce a personal API key or `apiKeyHelper`; the host must have
no active Anthropic Console/federation profile or managed gateway/provider
policy ahead of its Team `/login`. Team-managed settings must keep the
subscription route.

## Files

The context (`tend.context.ts` → `context.ts`) is the loop, the arrival,
the lifecycle hook and the delegation verbs (`delegate`, `done`, `message`,
`babysit`, `archive`, `cleanUp`, `deleteClone`, `cleanupClones`, the asks,
the tunnels, the replacement and workflow verbs, the monitors), over these
siblings (the delegation itself is `lib/worker-delegation.ts`, the surface over
`worker-tend.ts`, `delegation-admission.ts`, `worker-projection.ts`,
`worker-mailbox.ts`, `supervisor-mail.ts`, `lane-naming.ts`, `model-catalog.ts`,
`worker-launch.ts`, `worker-recovery.ts` and `worker-retirement.ts`):

- `action-inputs.ts` — what each verb takes: every input schema, and
  `workspaceChoice`.
- `folder-actions.ts` — the folders (the page's fifth grouping): the filing
  rules read off the roster, the sweep, and the shelf's verbs.
- `desk-actions.ts` — the desk's six verbs over the pairing backend
  (`filesList` … `filesReveal`).
- `recovery-actions.ts` — diagnostics and recovery, each the delegation's
  own (`inspect`, `models`, `logs`, `cancel`, `wait`, `retry`,
  `clearSettled`, `clones`, `stopTree`).
- `worker-program.ts` — the profile's machine with every program a Worker
  may run on taught its skills (`*-guidance.ts`): pi through `--skill` files
  (`launch-files.ts`) and, when `gcloudAuth` is on, the gcloud extension;
  Claude Code, Codex and OpenCode through their own `guidance` option, which
  each hands the program at launch (appended system prompt, developer
  instructions, the `OPENCODE_CONFIG_CONTENT` layer).
- `controller.ts` — the draw's types (`WorkersDraw`, `WorkerRegion`) and the
  pairing facts (`workerRoot`, `withDeskFacts`).

The six folders beneath these: `workflows/` (the session-owned workflow kit),
`replacement/` (a Worker changing the context that runs it), `desk/` (the
pairing desk and its standing), `monitors/` (a Worker's monitors), `folders/`
(the folders and who may file), `messaging/` (a Worker's words to another
session).

The view (`tend.view.tsx`) is the page — plates, rows, the selection, the
folders' carry — beside `intake.tsx` (New worker and the starting row),
`cleanup-offers.tsx` (the offer a done word raises), `retained-clones.tsx`
(the Retained clones fold) and `desk.tsx` (`Desk`, the done ask and the Pi
tool body, re-exported from `tend.view.tsx`). `view-model.ts` decides the
forest, `view-model-rows.ts` the rows and plates, `profile-visibility.ts`
the sidebar and ⌘K rows, `presentation.ts` the shell's related sessions.

## Messages between sessions: one verb, the delivery chosen every time

A Worker speaks to another session through `message { to, body, delivery }`
(`messaging/worker-messaging.ts`, `messaging/message-delivery.ts`) and nothing else — never
the daemon's `sessions.send` or `sessions.prompt` directly. `to` is a session id
or a roster slot. `delivery` is required and has no default (Brian, 2026-09-18:
the sender must choose, and the tool explains the difference):

- `"queue"` — delivered as mail; the recipient reads it at its next turn
  boundary, and a resting one is woken by the daemon's `sessions.send`. For
  anything that can wait for a natural pause: reports, answers, findings.
- `"steer"` — interrupts the recipient's running turn after its current tool
  call and redirects it now: the daemon's `sessions.prompt` with `mode:
  "steer"` (`promptSessionContinuation`), never `followUp`, which the SDK
  defines as queued for when the run is done — that would be `queue` minus the
  mail's durable commit. A resting recipient is revived first and takes it as
  its next turn. Only to stop or redirect work in flight.

A missing or unknown delivery is refused with a reason that repeats both
choices. A Worker may address only its own direct background sub-Workers
(roster: `role: background`, `supervisor` = the caller), its supervisor, and the
sessions standing in the workflow it owns (its own workflow record's
occupants — the relation runs one way: a session standing in a node holds the
kit's `hand` and `report`, not `message`); anyone else — a frontline peer it
delegated, a stranger, itself — is refused with the addressable sessions named.
The user may address any session on the board. The workflow kit's `hand` takes
the same `delivery` (the node tree imports nothing from this lib, so the kit
carries the words again) and the `handed` line records the choice for the
ledger (`delivered · mail`; a line carrying a word the ledger does not know
reads as mail). `report` in a node stays mail: one sentence to the owner is
never a redirect.

Mail crosses contexts; a prompt does not. The daemon's `sessions.prompt` and
`sessions.revive` answer a context only for its own sessions
(`session-host.ts`: "a context prompts only its own sessions"), and every node
is its own context, so today `steer` lands on a sub-Worker or a supervisor
standing in Workers and nowhere else. The kit's `hand` refuses it before
anything is stored, with `NODE_STEER_REFUSAL` (workflows/workflow-node.ts) naming
queue as the choice that lands; `hand` stores the handoff, mails every
occupant, then marks it delivered. Workers' `message` to a session standing in
a workflow node says the same in its description and, when steer is chosen
anyway, meets the daemon's refusal. `queue` reaches every addressee. Opening
steer across a workflow's contexts needs a door on the daemon like `move`'s
`governsThroughOwner`; it is not built.

## Done: the Worker's word, the person's call

A Worker does not end itself. When its work is finished — pushed, the PR
opened or merged, or there was nothing to put on GitHub — it says so with
`done({ summary, pr? })`: one sentence, and the PR number when the work is on
one. Only the Worker's own session may say it; the word stands in the roster
(`done`), a later word replaces it, and the action answers with what happens
next so the agent ends its turn and waits.

The page files a done Worker under Needs you with the word `done · PR #42 ·
your call`, and the desk leads the conversation with it: the summary and the
choices. **Clean up** archives the session and deletes its clone and its background subworkers' clones, local work included
(the cascade above, then the discard).
With a PR, **Babysit #42 here** hands this very session to the PRs context —
compacted, moved, watching the PR from the same checkout — through the same
`babysit` handoff a Worker may request itself, which the user may now call by
naming the session. The PR a Worker opens is a **draft**, and it hands it over
as one (WC-05, `backlog/workers-collaboration/issues/05-self-review-before-undraft.md`):
PRs' self-review lane reviews it and flips it ready; the Worker never runs
`gh pr ready` or marks its own PR ready. The `babysit` and `done` descriptions
and the Backlog's build brief all say so. Once the request is accepted the session wears the PR as
a ref (`#42`, its GitHub page, PRs' desk) beside whatever it already wore —
set here, through this context's own handle, never by the agent. For a fresh session on the PR there is no third press:
clean up here, press Fix on the PR in Pull Requests, and the PRs context
delegates one.

## The desk

A Worker's desk (`desk/worker-desk.tsx`, and `docs/pairing-on-workers.md` for how
it got there) stands over that Worker's own workspace, and since DK-07 it is the
only desk in the tree — there is no pairing context and no second copy. Since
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
⌘P `desk-file-door.tsx` and the desk's standing `desk-standing.ts`.

Nine actions serve the desk (`lib/desk-backend.ts`, root-agnostic):
`filesList`, `filesRead`, `filesSave`, `filesComplete`, `filesStatus`,
`filesIndex`, `filesGrep` and `filesSymbols` are user-only and answer only for a session on this context's board standing on
this context's declared machine (Personal: this Mac; Work: the devbox, where
the files are); `filesReveal` is the Worker's cue (`access: "context"`) — an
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
this context's machine while the Worker rests, and whose status change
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

Tests: `bun test tests/workers/monitors.test.ts` (the runtime's gate and
bounds, the store, the tick over a fake Tend, the four actions' decisions).

## Google Cloud, on the person's say-so

When the `gcloudAuth` switch is on, a Worker's pi program carries one
extension of its own (`contexts/workers/gcloud-auth.ts`, ridden in by
`withGcloudAuth` beside the skills):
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
address once (the kit's `askFollowThrough`) and draws a masked field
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
shared by every context (`$XDG_STATE_HOME/tend/asks.json`); its row wears the
amber dot and `Asks you`, the question is line two, and the answer is taken
there in the ask's shape — a confirm as Yes · No — through this context's
`answer`. That `answer` is one verb over a two-row table: a request the record
knows is answered on the record and mailed to the Worker (`sessions.send`, so
a resting Worker is revived to hear it); any other request is pi's dialog
over `sessions.respond`, as before. The open asks ride the draw as `asks`,
each one on the asking session's row with the row's Reply.
An ask on a ticket is the backlog context's (`actions.backlog.ask`): Workers
delivers to no ticket and says so. A Slack question is posted by the Worker
through its own Slack tool first, behind the permission, then recorded with
`{kind: "slack", channel, thread}`; the Worker's own monitor watches the
thread, and the person's paste on the row (`Asked #product`, no dot) is the
fallback.

## The change record

Every in-place replacement of a context carries a commit message —
`replaceContext { contextId, message: { subject, body } }`: the subject is
the one line the person presses on, the body why the change is made and what was
tested. The daemon keeps a per-context change log, answered by
`contexts.history { contextId }` newest first and shown under the context
page's ⋯ menu as **History**. A Reload from disk records itself there too.
`landReplacement`'s receipt carries the entry it wrote.

## Hand-offs from other contexts

`delegate` is served to every context's agents (`access: "all"`), so a lane
working elsewhere — a PR review, a fix, the person's hand on a PR — hands a task
off by calling `actions.workers.delegate` with role `frontline`. The new
Worker is a peer here: it does not report to the lane, and the lane stays on
its own work. Its origin records the calling session. `refs` on the input
(`[{kind, id, url?}]`, at most eight) are what the Worker is on — worn as chips
from spawn, kept in the durable launch recipe.

A context's own code cannot call an action, so it asks through a Tend request
instead (`tend.requests`, `lib/delegate-requests`): the Backlog opens a
`delegate` request for a builder — the brief, the ticket ref pointing at its
own desk, the branch — and the loop launches it as an ordinary frontline
Worker with `origin: {kind: "context", contextId: "backlog"}`, answering the
request with the slot. The builder is this context's: its clone, its
lifecycle, its archive; the Backlog only reads where it stands. A
repository this profile does not manage is refused with the reason. The loop
refuses any request of a kind it does not read (`delegate` and the workflow
kit's `traversed` · `left` · `handed`), so a stray ask never holds this
context's room; and it carries the old on-disk queue over once
(`lib/legacy-requests`).

A session dragged onto Workers on the Board is adopted on arrival as a
frontline Worker of the user's: its display name is its goal, its checkout is
its own (`workspace: { mode: "foreign" }` — Tend never provisioned it, so it is
never reclaimed or restored), and the record joins on the session id rather
than the `worker:<slot>` name. Arrival is idempotent; a session the roster
already knows is left alone.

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
  uncommitted changes and conversation context are not copied. Running or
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

Retained clones are collapsed below the Workers list. Expand **Retained clones**
and choose **Delete clone**, then **Delete permanently** to discard an archived
clone including local work. **Delete all clones** in the section header opens
a confirmation listing that section’s retained clones, most recently retained
first. Confirm deletes only the listed clones; Cancel does nothing. Failed
deletions remain in the popup with their errors and can be retried without
repeating successful deletions. The `deleteClone` action is user-only and requires
`confirmDelete: true`. The Archive page’s permanent Delete and Clear all also
delete the associated managed clones, including retained local work, through
the user-only archive deletion verb. Ordinary archive and agent cleanup
continue to preserve local work. A failed permanent cleanup keeps the archive
entry available for retry.

Workers keep at most one spare clone total in the isolated workspace root,
shared across all repository and branch requests. It is replenished after a
worker claims it. Shared workspaces do not maintain a second spare pool.
The PR context disables spare cloning entirely.
