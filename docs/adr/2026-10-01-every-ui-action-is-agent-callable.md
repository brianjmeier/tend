# Everything a station's UI can do, an agent can do

Date: 2026-10-01
Status: accepted for the principle, which Brian ruled on 2026-10-01. The
open questions at the end still need his ruling.

Amends [generic session grants](2026-09-27-generic-session-grants.md).

## Context

Brian, 2026-10-01, on the Day assistant's capabilities: "everything I can do
on the ui of a station should be exposed and then is up to me to pick and
choose what agents can use them, but the stations should expose them. Is a
principle of Tend that everything that the UI can do, agent can do. This does
not mean add all of them to the assistant, it means build them all exposed
and then list them and I can choose which ones I want from day one."

Until now most presses were `access: "user"` with no `delegable`, so no
grant could reach them. Day had no way to show Brian the full list to pick
from either.

## Decision

1. **Every action the UI dispatches is agent-callable by a grant.** Each
   station action the page dispatches (its presses, its ⋯ items, its
   switches and settings writes), and each titled action (⌘K, the +), is
   either `access: "all"` or `access: "user"` with `delegable: true`.
   Exposing an action does not change who holds it today. The person calls
   it as before. An agent reaches a `delegable` action only through a
   `for: "user"` grant that names its exact operation and was minted by the
   agent's owning station, which is a station Brian configured. A
   destructive or outward action is never widened to `"all"`. New exposures
   are operation-only (`@action`, no `grantResource`), because Brian picks
   actions per agent, not per resource. A resource-scoped grant stays
   possible for an action that declares `grantResource`.

2. **A confirmation the page asks of the person, the agent's call asks too.**
   An action may declare `confirm: "<field>"`, which names a boolean input
   field. The daemon refuses an agent's call that does not set that field to
   `true`, before the call is admitted or journaled. The person's own call is
   the station's to confirm, so the views dispatch exactly as before.
   Admission refuses a `confirm` that does not name a boolean input field.

3. **Stations can list what may be picked.** `tend.stations.actions()` is
   handle-only. It is reachable from trusted station code, but it is not a
   wire verb and not an agent tool, and an owned handle refuses it. It
   returns, for every running station that is not session-owned, each action
   that a grant from another station can reach:
   `{ station, stationTitle, action, operation, title?, description, access,
   delegable, grantResource?, confirm? }`. Core lists declarations it already
   holds and interprets none of them. The listing grants nothing, and every
   call is still admitted against a current grant.

4. **The build holds the line.**
   `examples/contexts/brian/ui-actions-agent-callable.test.ts` fails when
   any of these breaks:
   - A station's view source spells an action name (scanned across the
     view's relative import graph), or the station titles an action, and
     that action is not `"all"` or `delegable`. Named exemptions are allowed.
   - An action is `access: "user"` without `delegable` and is not listed as
     person-only.
   - An exemption is stale.
   - An action the page confirms does not declare `confirm`.

## Inventory (2026-10-01)

Resource `@action` means operation-only.

### Backlog

| Action | What it does | Before → after | Resource | Confirm |
|---|---|---|---|---|
| spec | Start or instruct the spec worker on a ticket | user → user + delegable | @action | — |
| start | Ask Workers for a builder (moves Next/Later to In progress) | user → user + delegable | @action | — |
| open | Tell the builder to open its PR | user → user + delegable | @action | — |
| post | Post what waits on a ticket (held spec/comment/ticket/update) to Linear | user → user + delegable | @action | — |
| newTicket | Open a spec conversation for a new ticket | user → user + delegable | @action | — |
| specWithMe | Open (or reuse) a spec conversation on a ticket | user → user + delegable | @action | — |
| keep | Mark the spec as it stands | user → user + delegable | @action | — |
| discard | Discard what waits on a ticket | user → user + delegable | @action | — |
| stop | Stop the spec worker | user → user + delegable | @action | — |
| notNow | Mute a ticket off the page | user → user + delegable | @action | — |
| unmute | Bring it back | user → user + delegable | @action | — |
| setSwitch | Lane autonomy switch off/on | user → user + delegable | @action | — |
| filters / saveFilters / resetFilters | Select, save, reset the page's selection | user → user + delegable | @action | — |
| refresh | Read the source again | user → user + delegable | @action | — |
| update, read, search, comment, create, split | Ticket writes and reads | all (unchanged) | @action | — |
| answer | Answer an ask or dialog on a row | user + delegable (unchanged) | sessionId | — |
| writeSpec, report, ask | Agent-side verbs, not dispatched by the page | unchanged | — | — |

### Pull Requests

| Action | What it does | Before → after | Resource | Confirm |
|---|---|---|---|---|
| fix | Start or instruct the fixer | all (unchanged) | @action | — |
| review | Start or instruct the reviewer | user → user + delegable | @action | — |
| send | Words to the PR's worker | user → user + delegable | @action | — |
| answer | Answer the worker's question | user → user + delegable | @action | — |
| stop | Stop the worker | user → user + delegable | @action | — |
| mute / unmute | Mute or unmute the PR | user → user + delegable | @action | — |
| post | Post the drafted review to GitHub | user → user + delegable | @action | — |
| send-review | Send the desk's review to the authoring worker | all (unchanged) | @action | — |
| discard | Discard the review on the desk | user → user + delegable | @action | — |
| set-draft | Convert to draft / ready on GitHub | user → user + delegable | @action | — |
| auto-merge | GitHub auto merge on/off | user → user + delegable | @action | — |
| close | Close the PR on GitHub unmerged | user → user + delegable | @action | `confirmed` |
| cancel-land / clear-land | Withdraw a land / clear an ended one | user → user + delegable | @action | — |
| fixing / reviewing | Lane autonomy switches | user → user + delegable | @action | — |
| refresh | Read GitHub again | user → user + delegable | @action | — |
| push | Release a fix held for the person's eyes | user → user + delegable (expose-pass answer 2, DAY-05): held by nobody until a station grants it; a granted agent is the person's hand, PRs' own workers still refused | @action | — |
| report, babysit, claudeCode, board* | Agent-side verbs, not dispatched by the page | unchanged | — | — |

### Workers

| Action | What it does | Before → after | Resource | Confirm |
|---|---|---|---|---|
| delegate | New worker… | all (unchanged) | @action | — |
| folders | Read the folders and who is filed where (⌘K "Folders") | context → all (a read) | @action | — |
| clones | Inspect managed clones | user → user + delegable | @action | — |
| stopTree | Stop one Worker tree's background work | user → user + delegable | @action | — |
| cleanUp | Archive a done Worker and delete its clone | user → user + delegable | @action | `confirmed` (expose-pass answer 3, DAY-05: the page asks first) |
| deleteClone | Permanently delete an archived Worker's clone | user → user + delegable | @action | `confirmDelete` (already required for everyone) |
| confirmTidy | Do one of Day's tidy proposals (fresh session, archive, delete clone) | user → user + delegable | @action | — |
| dismissTidy | Let one of Day's tidy proposals go | user → user + delegable | @action | — |
| cleanupClones | Retry cleanup of removed Workers' clones | user → user + delegable | @action | — |
| filesList, filesStatus, filesIndex, filesGrep, filesSymbols, filesRead, filesSave, filesComplete | The pairing desk over a Worker's workspace | user → user + delegable | @action | — |
| answer | Answer an ask or dialog | user + delegable (unchanged) | sessionId | — |
| readWorkerTranscript, replyToWorker | A double's reach | user + delegable (unchanged) | workerId | — |
| archive, fileWorker, newFolder, renameFolder, removeFolder, sortFolder, groupWorkers, promote, models, babysit | Context-local actions the page dispatches and the station's own Workers hold through session grants | context → context + delegable (expose-pass answer 1, DAY-05): own Workers keep their route; another station's agent needs a user grant and is the person's hand | @action | — |
| contextSource, replaceContext, landReplacement | A station's source replaced in place, behind the person's press | context → context + delegable (DAY-05: the Day assistant's replacement tool) | @action | — |
| orderFolders, done, message, inspect, logs, cancel, wait, retry, clearSettled, monitors, workflow and replacement verbs, filesMoved, filesReveal, board* | Agent-side verbs, not dispatched by the page | unchanged | — | — |

### Retrospective, Tunnels, Shells

| Station · action | What it does | Before → after | Resource | Confirm |
|---|---|---|---|---|
| retrospective · run | Run the retrospective now | user → user + delegable | @action | — |
| retrospective · discard | Discard a proposed edit | user → user + delegable | @action | — |
| retrospective · discuss | Discuss a finding in a session of its own | user → user + delegable | @action | — |
| tunnels · open / close / list | Forward, stop, read devbox tunnels on the Mac | user → user + delegable | @action | — |
| shells · open-shell | Open a login shell (the +) | context → user + delegable (Shells has no agents of its own) | @action | — |
| retrospective · report | The retrospective worker's report | unchanged | — | — |

Day's own actions are exposed in DAY-05: every `access: "user"` press is
`delegable`, except Connect / Finish Google Calendar (the person's own
sign-in) and What the assistant may do (`allowAssistant`: it decides what an
agent holds, and grant authority is never delegated).

## Open questions for Brian

Answered on 2026-10-01 (the expose-pass answers) and built in DAY-05, see
[one action seam](2026-10-01-one-action-seam.md): 1 by the core change, 2 by
exposing Push, 4 by asking on the page and requiring `confirm`.

1. **Context-local presses held by the station's own Workers.** These are
   Workers' archive, folder verbs, promote, models and babysit. Making one
   `user` + `delegable` would take it from Workers' own sessions, which hold
   it through `for: "session"` grants. Widening one to `"all"` meets station
   code that refuses a foreign agent (`folder-access`, `workflow-callers`),
   and archive and removeFolder are destructive. The proposed fix is a
   generic core change: allow `delegable: true` beside `access: "context"`.
   Own agents would keep their session-grant route. Another station's agent
   would get only a `for: "user"` grant, so it acts in the person's place.
   The station code would then treat a foreign, granted agent as the
   person's hand. Rule before this is built.
2. **prs push stays person-only.** This keeps the ADR-fix approval ruling.
   Should a granted agent be able to Push, or is this the one press an agent
   can only propose?
3. **confirmTidy is now delegable.** It is the person's row-by-row
   confirmation of Day's proposals (ruling Q9). A grant of it lets that
   agent confirm on Brian's behalf. The principle says this is Brian's pick.
   Confirm that it is.
4. **cleanUp deletes a clone, local work included, with no page dialog.** It
   is exposed without `confirm` to match the page. Should both the page and
   the agent route ask?
5. **Remote stations.** `tend.stations.actions()` lists the stations this
   daemon hosts. A station on another machine is not listed yet.
