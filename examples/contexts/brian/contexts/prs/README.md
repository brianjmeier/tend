# Pull Requests

## Author search and filters

Cmd K searches all PRs on the current board, including Market and Drafts.
Typing a GitHub login (for example `alan`) returns matching PRs with author
and status, plus `PRs by @reviewer-alpha…` to open an author-filtered list. Result
previews show review facts without treating reviewer mentions as authors.
Each PR is listed once: opening it is the way to look at one PR, so the catalog
carries no "filter to this PR" twin (narrowing to chosen PRs lives in the
**Filters** mode below). Rows match on their own words — author, repository,
title, review details — never on category words like "PRs" or "pull requests",
so a generic query does not return the whole board.

The list and each PR detail show the author explicitly; clicking the author
opens that same filter. **Filters** combines authors and board statuses (OR
within each group, AND between groups). Chips remove individual filters;
**Clear filters** resets them. Filtering retains matching stack children
without displaying nonmatching parents, and reveals matching drafts.

`present().search` is separate from sidebar navigation. It requires the Tend
core search-catalog extension documented in `docs/context-search.md` in the
Tend repository. Older core versions ignore the catalog. Filter destinations
are ordinary context-owned desk keys, and opening a PR is read-only except
for refreshing its facts; work still requires an explicit action.

## Board behavior

`prs` is the one board for the PR market, Brian's authored pull requests,
review lanes, and deterministic fix folds. The loop reads the visible market
from GitHub itself (one market search on an adaptive one-to-four-minute
cadence over the host's 30-second tick), repairs detail and landing facts on
attention, reconciles visible workers, and draws cached state even when the
poll is not due or the GitHub budget is resting. **Refresh** on the board
reads again now and is the one press that re-arms the cadence; opening a PR's
desk reads that PR alone — one direct row read, plus a market PR's size once
per head — and never rearms the full market poll. It did until 2026-09-11:
every desk open put the next search on the very next tick, and on 2026-09-10
that meant 845 market searches and 1,288 checks queries, the search every
51–63 s from 16:00 to 23:00Z, and six budget rests during which nothing on the
board refreshed. GitHub's cheap `updatedAt` fact re-arms the richer
diagnosis only for watched PRs, so new review comments—including Codex P1/P2
findings—are acted on without polling every thread on every market row.

What the board draws is dated. A market drawn from the last-good cache during
a budget rest is stale whatever its age, and every row then carries how many
minutes old its facts are; a row past the feed's ten-minute window carries the
same. A fix lane's facts are its diagnosis, frozen at its time: beside a
fresher row read they wear that diagnosis's age, so a ten-day-old thread count
never passes for today's. "Dropped from the queue" is said only of a PR the
merge queue was seen holding — the board remembers that read in `board.json`
until the PR leaves the market or Brian disarms it himself; a PR with a fix
lane that was never queued reads its plain landing facts.

Every Tend context shares one GitHub command service. It permits at most one
`gh` child process at a time, shares identical overlapping reads, and serializes
mutations without coalescing them. The separate GitHub budget still governs API
allowance; this service governs process and connection concurrency.

The page is five plates, in this order and never printing a zero — **Needs
you** (other people's asks and re-reviews first, then Brian's own PRs whose
next move is his press: red CI, a conflict, a change request, a failed lane,
every Your-call row; each group by wait), **Working** (the lanes, the
worker's own line in the hand under the row), **Yours** (his green or waiting
PRs), **Volunteers** (the market's open asks), and **Later** (waiting on
others · with their author · drafts · muted, folded by default with those
counts inline). A stack files under its most urgent member as a folder; the
chevron carries the count and the child says `lands after #N`. Every row is
two lines: `dot · #id · title · [›N] · landing bar · age` over `@author ·
word · press`. On Brian's rows the landing bar is four segments — CI ·
Review · Rebase · Land — in the gate's tone (red work · amber wait · green
passed · hollow unjudged) and the word is the Next sentence alone (`rebase
onto main — conflict`); on a market row there is no bar and the word is the
fact (`CI + CodeRabbit at head`). The row's one press stands visible when the
next move is Brian's — Review · Re-review · Fix · Watch again · Answer · Post
· Auto merge — and waits under the pointer otherwise, beside Mute · GitHub ·
⋯ (Unwatch and Stop fixing in red); hover never moves anything. The age
switches to days at 24h and, on a row that waits on Brian, goes amber from
24h and red from 72h. The header's right slot carries the Filters pill, the
two switches as pills with their facts (`Reviewing off · would start 3`,
`Fixing off · 3 queued`) and the refresh glyph, which goes amber while the
board is drawn from the last-good cache; the subtitle ends with the read's
age. The desk leads with the **Next** card — the first failing gate, the
rest as `then …`, the enlarged bar and the one primary press — over the step
ledger, the kept report (verdict · fold · summary · numbered questions with
Answer · verified head) and the composer, whose words ride the launch press
as its `instruction`; a market PR's desk leads with its obligation card
(Mute · Review) and prints `N files · +A −D · C commits` once read. The
header carries the row's state word (`needs you`, never `yours`), GitHub,
split and ⋯, and no daemon verb.

Autonomy is two switches on the board, persisted in `board.json`: **Reviewing**
gates the pilot's spawns, **Fixing** gates the fix list's own launches; both
start off. Switching Reviewing on also makes every activation assert that the
legacy `pr-review-agent` crontab entry is commented out; the two runners must
never review the same market at once.

Everything the context knows comes from Tend's own read of GitHub: the board
and automatic review selection share one market read, and Brian's runner
criteria and caps are applied to it. Nothing reads or writes another runner's
data branch: there is no shared queue and no cross-developer lease file. A
stale market read fails closed. Before a
launch—and on due ticks while an automatic review is running—GitHub is
rechecked for open/draft/merge queue/approval-bar state. Repeated failures use
bounded backoff instead of starting another connection on every tick.

Review publication is a separate persisted policy. **Agent decides** is the
default; **Auto post** always publishes a valid returned review; **Ask me**
always parks it in **Your call**. A round snapshots the policy it started with,
and the context—not its Worker—performs the GitHub mutation.

Review work has one durable run per PR: **starting** claims the PR immediately,
**delegating** records the prepared checkout before the worker side effect, and
**running** names the roster worker. Every transition is durable; the accepted
**starting** state and adopted **running** state redraw immediately, so a press
moves the PR into **Working** before remote setup completes and the board and
opened desk always read the same state. Concurrent Review presses join the same
launch rather than spawning or failing twice. Older `active`/`launching` board
files migrate into this phased store when read.

The review ledger (`review-ledger.json`, Tend's own durable file) is the one
record of which reviews are live, drafted, posted or failed; there is no
cross-host mutex. Review sessions use a pinned read-only
checkout and Kimi K3 with `xhigh` thinking. Drafts return to **Your call** with per-finding consent.
A draft is pinned to the head the lane REVIEWED — the `headSha` its report
names — not to the head the launch believed (a stale digest head; #3462,
2026-09-10): posting is performed by the context and refuses only when
GitHub's head is not that reviewed head, naming both SHAs and offering
Re-review or Discard. A review posted directly on GitHub settles and clears
the corresponding local draft on the next due observation; GitHub is the
publication source of truth.

Re-review resumes the PR's prior review session when it is still around (the
board's remembered conversation, in the same review checkout, not working):
the same session is woken with the same assignment plus what moved since the
head it last covered — the new commits and the files changed, from GitHub's
compare — so it re-verifies only what changed; at the very head it last
covered it is told so and re-checks only what the request asks. A prior
session that is archived or departed, or one whose checkout is a hand's, falls
through to a fresh delegate — as does one whose wake is refused, in the same
checkout, the attempt spent once. A lane that has returned keeps the right to hand
in a revised verdict: a report from the draft's session (or the PR's remembered
conversation) replaces the draft — same slot and attempt, the newly reviewed
head — until another lane claims the PR; strangers still hear "That lane does
not own pull request".

Fixing calls the adjacent W3 module, which owns the durable list, ordered fold
stack, writable checkout, and fix-report verification. **Watch** and
**Unwatch** persist their intent immediately; remote diagnosis, delegation,
interrupt and worktree-report collection run from the next observation rather
than holding the button open. A press is launch authority for the lane it
creates, not for one spawn: with Fixing off, every fold of that lane launches —
the retry after a no-report return or a timeout included — until the lane
settles or Brian presses Stop (`requestedBy` on the lane; B1.c). A worker that
returns without a report is released, not archived, so the retry resumes the
same session in the same checkout (B1.d) — a session the roster marks failed
included, since the retry's reason promises that checkout may hold partial
work; only a departed or archived session leaves it behind. Stop and a
cleanup are what dismiss it. A lane that fails or times out never leaves the watched state quietly: it
stays listed, files under **Needs you** wearing its reason ("fix failed ·
returned without reporting ×2"), keeps its report, and offers Watch again or
Unwatch — only those or the merge remove it. A stack child waiting on such a
parent says so ("waiting for PR #3394 earlier in this stack (failed)").
Retained stop/report cards are checked against GitHub even after Unwatch
removes their watch entry. Merged or closed PRs leave the board once any
current reporter settles; an absent PR last read as open is checked again on
the next due observation.

A fix worker reports through `actions.prs.report` under one contract, declared
once in `internal/fix-runtime.ts` (`FIX_REPORT_RULES`, `FIX_REPORT_CI_STATUSES`):
the action schema wears it as the enum and field descriptions the worker's tool
shows, the fold brief quotes it with an example payload, and the decoder
enforces it — a refused report names every wrong field and the value received
at its gate, so a worker sees at most two refusals: the action schema's (a
missing or mistyped field) and then the decoder's. The fix runtime file (`fix-list.json.runtime.json`) is
re-validated on every save; a lane in a shape the file refuses is quarantined
as a failed lane whose reason names the path and field (`lanes.3394.current.foldId …`)
and written back into memory, so one unreadable lane never refuses another
PR's report and memory never diverges from disk. Only the file's envelope,
alert bookkeeping and kept reports still fail closed, each naming its path.

Open same-author PRs form a **PR stack tree** when one row's `baseRefName`
exactly names another row's `headRefName`. That topology is inferred once in
`internal/pr-stacks.ts` and shared by the board and fix scheduler; ambiguous
heads, cycles, and cross-repository edges fail safe as standalone rows.
The board renders that graph with the same card-folder language as Workers:
the root card visibly contains its recursively nested children and sibling
branches. The whole tree files under its most urgent member—**Needs you**, then
**Working**, then its ambient list—while each contained card keeps its own
state and actions. Searching for a child preserves its ancestors as context.
Watching any member watches the whole tree. Fixing gives the tree one writer,
visits parents before children, and inserts an exclusive rebase of every child
onto its immediate parent before diagnosing the child's remaining CI/review
work. Sibling branches share coordination but are not dependencies: a failed
sibling does not block another branch whose own ancestors completed.

### Stack-aware fixing state machine

```mermaid
flowchart TD
    Watch[Watch any PR] --> Enlist[Durably enlist the whole open tree]
    Enlist --> Lock{Tree writer free?}
    Lock -- no --> Wait[Queued behind the active PR]
    Wait --> Lock
    Lock -- yes --> Pick[Pick the next node whose ancestors completed]
    Pick --> Parent{Has an immediate parent?}
    Parent -- yes --> Rebase[Rebase onto that parent]
    Rebase --> Push[Verify the pushed head SHA]
    Push --> Diagnose[Read a fresh diagnosis]
    Parent -- no --> Diagnose
    Diagnose --> Work{Outstanding fix fold?}
    Work -- yes --> Worker[Run one fold worker and stream its conversation]
    Worker --> Report[Collect its report]
    Report --> Verify{GitHub agrees?}
    Verify -- yes --> Diagnose
    Verify -- needs Brian --> Brian[Needs you]
    Brian -- answered --> Diagnose
    Verify -- failed after retry --> Failed[Node failed]
    Work -- no --> Complete[Node complete]
    Complete --> More{Eligible nodes remain?}
    More -- yes --> Lock
    More -- no --> Done[Tree complete]
    Failed --> Descendants[Block only this node's descendants]
    Failed --> Sibling{Sibling with completed ancestors?}
    Sibling -- yes --> Lock
    Worker -. Stop this PR .-> Stopped[Stop its worker, collect the final report, then stop]
```

For a branch such as `base → A → A1` and `base → B`, only one of those nodes
writes at once. `A` failing blocks `A1`; it does not block `B`, because `B`'s
only ancestor is the completed `base`.

**Talk** creates a normal context-origin Worker in the PR checkout. Returned
PR conversations remain rostered while the PR needs work. What Brian types in
the desk composer before there is a conversation rides the verb press: Fix
sends it as `watch { pr, instruction }` — kept on the board per PR, dated and
bound to the head he pressed at, and appended, in his words, to the brief of
every fold of that lane at that head (a relaunch after a timeout included); a
fold cut at a newer head drops it, and the lane's end, Stop fixing and the
merge clear it. Review sends it as `review { pr, instruction }`, the
reviewer's focus for that pass. The words are never refused into nowhere:
when the press cannot start a lane — a draft or in-queue market PR, a PR
GitHub says needs no review, or a Fix whose diagnosis cuts no folds — they go
to a conversation on the PR within the tick, the way the composer used to send
them, and a market row says why no review started; when the daemon refuses
outright the composer keeps the text with the refusal under it. When the
lane is already live the same press delivers the words to the running worker
as a pi follow-up prompt (mail is read only on an inbox check) and does not
relaunch; a resting worker is mailed and woken. Once a conversation exists the
desk is the ordinary session surface, which now keeps its composer on a
resting session too — a send wakes the session and delivers; Revive is the
explicit press, not the only way to speak. On the next
observation after Brian approves someone else's PR, or any tracked PR merges
or closes, Tend archives and permanently deletes its sessions and removes all
of its owned review, fix, and Talk clones, including local scratch files.
The inventory it cleans is the board's workspace records plus, on every due
observation, what the prs roster and the two clone directories name that the
board never learned (`internal/finished-pr-cleanup.ts`, F1): a prs-delegated
session's goal names its PR and its cwd its clone; a directory no session ran
in is tied to a PR by its deterministic slot; a directory nothing names is
left alone — no PR, no merge to read. A merged PR's review report and answers
go with its last clone; records of PRs that finished with no clone left — a
report, its answers, the ledger row — wait a week past their own last
transition, are confirmed finished by one direct read, then go together (F2).
Approvals posted directly on GitHub are detected on due polls. Cleanup intent
survives a restart and failures are retried. A requested re-review may create
a fresh clone after an earlier approval.

Clones are prepared only when a review, fix fold, or Talk session actually
starts. Polling, queued work, and browsing never clone in advance, and PR
workspaces never replenish background spare clones.
Review and fix lanes use that same conversation surface: opening a PR whose
Worker is running streams its live session in the desk, with no background-only
rendering path.

The desk of one of Brian's PRs leads with **Next** — the first failing gate,
phrased as the action (draft → conflict → behind → CI → change requests →
approvals → the landing) — over the four-step ledger, whose marks wear the
gate's tone (red work, amber wait, green passed, hollow unjudged). A fix
worker's last report is the first card after the ledger: verdict, fold,
summary, its questions (each a press that seeds the composer) and the head it
was verified at. The report is kept beside the lanes, keyed by PR, so it
survives Stop fixing, a retired lane and a fresh fold; it leaves when the PR
merges or closes, or when Brian presses **Dismiss** (`dismiss-report`). While
a report stands, the conversation folds under it unless the fix is live.

User actions remain live in every switch state. A market read older than ten
minutes refuses autonomy, never a press: a pressed pull request is read from
GitHub directly. **Merge** only arms GitHub auto-merge after a fresh readiness
check; workers cannot invoke it.

Requires an authenticated GitHub CLI that can read checks (CI is judged over
the checks GitHub requires).

## Handing work off to Workers

Every lane's brief — a review, a fix, Brian's hand — ends with the same
paragraph: when something comes up that is its own task rather than the PR's,
call `actions.workers.delegate` (role `frontline`, an isolated clone of the
repository at the PR's head branch). The new Worker is a peer in Workers, not
the lane's child. A hand dragged to Workers on the Board is forgotten by this
context on the next tick (its checkout is left alone — the moved session is
still working in it), and Talk opens a fresh hand on the PR.

## Search and filters

Cmd K searches PRs and authors through the global search catalog. The **Filters**
CTA opens a PR-owned mode in that same command center: search author/status
choices, toggle multiple values, open a matching PR, or choose **Show matching
PRs** to apply the typed query to the list. **Clear filters** resets facets and
text. The list shows a readout of applied filters, with no inline search input
or separate filter popover. Both team and personal views use this mode.

The mode uses the generic renderer-local `stage.openCommandCenter` port from
`tend/kit`. PR vocabulary, matching, facet composition, and state stay in this
context's `pr-command-center.ts`; the shell only hosts it. A runtime with this
port is required for the Filters launcher.
