# Fixers and Reviewers

One store over one GitHub query. GitHub is the memory: what a PR needs is
read off its facts every tick, never off a ledger of what Tend did. Tend
remembers only what GitHub cannot tell — the session on a PR, a worker's
question, Brian's words, a drafted review, one head stamp, a mute, a press,
and the worker's own word on whether its work landed or held, and why.

## What it runs on

Fixers and Reviewers are fenced to Pi on a key tag (`agents: { programs: ["pi"], credentials:
{ pi: ["tag"] } }`): its automation never runs on Claude Code, whatever the
agent policy says. On the devbox the `prs` ladder serves it with one rung,
Pi on the `tend-prs` LiteLLM key. When that key spends its budget (a 429
`budget_exceeded`), a Fixers or Reviewers conversation holds, keeping its prompt, until the
budget resets at 00:00 UTC, then runs again on `tend-prs`: no other rung is
inside its fence.

## The files, in one direction

```
facts ← memory ← rules ← briefs ← lanes ← view ← store ← mailbox ← report ← io ← checks ← station
```

Each file imports only from the ones to its left. `memory`, `rules`, `lanes`
and `store` are the PR-shaped face of [`lib/lanes`](../lanes/README.md),
the store the Backlog station shares: what is GitHub's stays here — the query,
the gates, the stack tree, the claims, the budget, Post and Auto merge.

- **facts.ts** — GitHub's answer, reshaped. The open-PR GraphQL query (`PULLS_QUERY`)
  returns every open PR with what the rules need: CI, conflicts, the change
  requests split by head (`changesRequestedAtHeadBy` · `changesRequestedAtOlderHeadBy`,
  read off each reviewer's latest review and the commit it was made on;
  `hasChangesRequested` is true only at this head), who is asked and whose
  older change request no one has asked them to look at again (`rereviewOwedBy`), the review threads (who opened them, in which
  review, with what severity badge, who had the last word), the last commit's
  author and age, the merge queue's entry and its last drop, Brian's and the
  review bot's last reviewed heads (and how Brian's stood), whether Brian
  already nudged the bot at this head and how CodeRabbit answered (failed,
  rate limited, or told to resolve), whether every check but CodeRabbit's own
  is done and green, whether CodeRabbit's check is running, and any agent's
  standing review claim
  (below). CI on a commit's rollup leaves out `workflow_dispatch` runs, which is
  how CI runs on a non-main base, so `head-checks.ts` adds the head's REST check
  runs for a stacked PR and every reader (facts, the monitor's reading, `view`,
  `find`) folds the same list, latest per name. `required-ci` failed or pending
  means CI is failing or pending; absent reads "required-ci: not run at this
  head" to people and agents, and as today to the lanes, so a stack still waiting
  for its hand dispatch does not stall self-review; a failed REST read says
  "checks unknown" and is not green. A head is read again while a run is
  unfinished or `required-ci` is absent or failed, and never once it passed. A point read confirms a watched stack parent merged before its
  child is promoted. If the label page is incomplete, ADR approval rules apply
  conservatively so an unseen `adr` label cannot permit an ordinary push.
  GitHub's filtered reviews query takes a bot account's `login[bot]`, while
  comments mention its plain login. Each change request, thread and thread's
  last comment carries GitHub's own identity, so new feedback at an unchanged
  head is new work.
- **memory.ts** — `Memory` (a session and a handled head per lane · question ·
  instruction · heardWords · draft · `acted` per lane · actedAt · `landing` ·
  `refusal` · mutedAt · pressed) and the two ways it changes: `remember` over a worker's `Outcome`,
  and `presses` for Brian's. `landing` is the worker's last word on its
  work — `{by, stamp, land, why}` — kept so the row says the reason and
  never a setting. `Report` is `pushed {head, summary, why}` · `ready
  {summary, why}` (a fix committed and held, not pushed) · `reviewed {…,
  land, why, simplification?}` (the last field is required for a self-review
  and delivered to the author) · `question` · `nothing` · `failed`. `prs.json`
  holds lane memory and the rules ledger (`engine`), version 5;
  `prs.json.stacks.json` keeps second-position
  draft stack watches across restarts, with the merged parent's final head;
  the stack rebase is done once GitHub's compare says the child's head no
  longer contains it, whoever pushed the rebase. `prs.json.last-read.json` keeps the
  last GitHub read (rewritten when it changes) so a restart that finds GitHub
  resting still draws its PRs: until a real read lands the rows have no presses,
  presses and actions are refused in plain words, and a worker's report is kept
  in the mailbox and admitted after that read, at its real head; a file that
  does not decode is ignored, and one bad PR in it is dropped. When GitHub
  refuses a call, the station logs the refusal line once and rests until its
  `Retry-After` (seconds or minutes) when it names one, else 5 minutes doubling
  to 30. `prs.json.push-approvals.json` keeps a
  person's ADR Push approval bound to the PR, held head, base and fixer session;
  a worker's unapproved `pushed` report asks for manual review and cannot
  undraft a promoted child. A switch reads `on` only when the file says `on`.
  A `prs.json` without a ledger was written by an older Tend: it is refused,
  and the board shows the sentence that says to stop its workers in that build
  and rename the file away. While it is unreadable the station also stops
  answering other stations' GitHub requests and Day's land requests.
- **rules.ts** — every reason a PR is or is not picked, as a named question
  that carries its reason (`isNotMuted` → "muted", `doesOweFix` → "nothing
  owed", …). A row's headline under Later is its leading refusal. A rule
  made with `wait` (`isParentNotOwingFix` → "waiting for its parent",
  `isCiGreenToReview` → "CI not green") refuses
  in a way time lifts: a press it alone refuses stands pending behind it —
  `Pending fix · waiting for its parent`, Stop lets it go — and the tick starts
  the worker once it holds; every other refusal fails the press by name.

  **The snapshot lags Tend's own acts.** The loop ticks every 30 seconds;
  GitHub is read every one to four minutes, and not at all for the rest of
  the hour once the budget is spent. A tick between two reads decides on the
  snapshot the last tick acted on — and that is how the bot was asked eight
  times on one PR, and how a worker was sent back to the head it had just
  pushed. So every change Tend makes on GitHub is stamped at the `io.github`
  boundary in the store (the lib's `acted`; a push a worker reports counts
  too, as a `handled` outcome that `acted`), each read carries when it began
  (`readAt`), and `isCaughtUp` — a `wait`, first in every lane — refuses a PR
  until a read that began after its last act: `Pending fix · GitHub has not
  caught up`. No lane stamps anything itself; a new act is covered by the
  boundary. The head stamps (`handled` per lane, `acted.nudge`) are the
  durable half: a read shows only the last ten comments, and a chatty bot can
  push our ask out of them.
- **briefs.ts** — what a worker is told (a fixer's and a reviewer's brief on
  a PR whose lane wears a project ref also carries `projectPeerGuidance`,
  added in `lanes.ts`; the guided executor's does not): `fixBrief` (with the current head's
  held self-review in it), `reviewBrief`, `rereviewBrief` (a public draft of a
  head that moved), `selfReviewBrief` (with the last round's findings), and
  `reviewForAuthor` — a self-review as its author reads it, held or landed. Every brief
  carries the landing judgment (`lib/landing-judgment.ts`, one prompt for
  every lane of both stations) in place of a leash, and the worker decides
  whether its work lands or holds for Brian's eyes, filing `land` and one
  specific sentence `why`, except the first line: `fixBrief` makes the fixer
  the first line, which only commits and files `committed` or `escalate`
  (no landing judgment, no push); `secondPassBrief` (in `second-pass.ts`)
  carries the judgment instead; `reviewBrief` and
  `rereviewBrief` say landing is the review posted as filed and holding is
  `land: false` — a held review of someone else's PR also leaves a plain
  comment (never a review) telling the author a person reads it first, with
  the worker's `why`, marked `<!-- tend:held head=… -->`; an author's ask to
  re-review after the last marked comment is answered at once by the
  `held-reply` lane (no worker), itself marked. New commits under a held
  review re-review the diff since (`rereviewBrief`, the one Post gives a
  moved head), and a second hold's comment says it read the new commits;
  no brief carries a name — it says "a person". The brief is the station's
  turn: Brian's own words follow it as his own turn, relayed with their recall,
  once to each session: a fixer or reviewer re-briefed on the same session
  in the round does not hear them again, and a new session does. Words an
  agent left — the Fixers or Reviewers lead's among them — ride at the brief's end under its callsign (`<callsign> says:`,
  its session id when the station does not hold it); words the station
  phrased (a conflicting Rebase or Squash) ride there as they are. A hold also names
  `heldFor` — which of the judgment's seven reasons it is for, by the names in
  `HELD_FOR` (`reaches-someone` · `bigger-than-ask` · `disagree` ·
  `evidence-thin` · `ci-pending` · `first-time` · `question-open`) — and is drawn before it is
  filed (`HELD_EXPLANATION`): four sections on the worker's own board `pr`,
  each one stored group named by `HELD_SECTION` with a caption of that id —
  where it sits (stamped `at <head>`), what changed, the comparison (a
  coloured `boardTable` where it is cases × options or findings × rounds),
  why it did not land or what it asks — in native shapes and
  `boardFlowchart`/`boardMermaid`/`boardTable`, no HTML shape, no margin
  notes, no CI or merge state — the station shows that above the board. The held desk's "See it on the
  board" frames the section the call is about. A question is the decision in one
  glance — at most 140 characters, what is being decided and why it matters,
  the line the person reads to decide whether to open the board — with what
  the PR does, what is at stake and what each answer leads to in the
  `held-ask` section the worker draws, and a question with no `options` is
  refused until that section is drawn: the person answers that one in words,
  so the words need somewhere to live. It may offer up to three `options`,
  each a label of at most 40 characters and a consequence of at most 140.
  `ask-shape.ts` holds those three bounds, so what the brief teaches and what
  the report refuses state the same ones.
- **lanes.ts** — a lane is a name, a switch, rules and one way to work. The
  rail is `off` (nothing starts by itself) · `on` (the lane starts on its
  own); a press is `on` for that one PR. **The switch says whether a lane
  starts, never what its worker may finish**: the brief carries the
  judgment (above). `settle` reads no switch: a `pushed` is landed and an
  act on GitHub; a `ready` is a fix committed and held — handled at this
  head so nothing restarts — until **Push** tells the worker `Push it.` and
  it files `pushed`; a `reviewed` settles by its **review route**
  (`lanes.ts`): someone else's PR hears it on GitHub (`onGitHub` — a claim
  before the start, a `land` posted as filed, a hold waiting as a draft for
  Post, a give-up closing the claim; a review filed at a head the PR has
  since moved from — a force-push — is neither posted nor held there: it is
  kept as the draft and its reviewer reviews again at the new head, with no
  word to the lead; a post GitHub refuses (a 4xx) settles once as a failure
  retrying cannot fix, one station-trouble mail to the Reviewers lead naming the
  PR and GitHub's words); a draft of mine hears it inside Tend
  alone (`inTend` — no claim or review posted: a `land` marks a draft ready
  at the head GitHub shows and stays on the desk as `kept` to read — a
  stacked draft (based on another PR's branch, or mid stack rebase) stays a
  draft, since it waits for its base: the stack rebase's push marks it ready —
  and a PR something else marked ready is never drafted again. Nothing here
  turns auto merge on: that is the person's switch beside Draft on the row.
  A hold is kept, never a draft to post: its findings are the revise lane's
  work, handed back to Workers, and the Worker's answer marks the draft
  ready). A self-review never
  waits for a click and offers no Send or Discard; a land is mailed to the
  authoring worker where there is one. Every landing and hold goes to the
  ledger (`lib/ledger.ts`, `ledger/prs.jsonl` under the state root) for the
  retrospective to read a week later.
  - **fix** (Fixing): caught up · mine · open, or a watched draft one position
    behind a main-based parent that has merged and whose base is now main, or
    a draft whose self-review at this head asked for changes · unclaimed · owes a fix (its self-review's findings at this head, a conflict, red
    CI, a change request at this head, a review at this head that only commented
    with words of its own — from a person other than me, or from a bot whose
    summary carries a P1/P2 badge, and not followed by that reviewer's approval
    or change request at this head (a thread reply is owed as its thread, as
    are a bot's inline P1/P2 findings), a comment after the head from a person
    or the review bot with words beyond an HTML-comment marker (bots' summaries
    and other agents' `claim` markers owe nothing; before such a comment owes a
    fix, the cheap model's `commentTriage` job reads it once — see
    `comment-triage.ts` — and a comment it says asks for no work owes nothing
    and shows on the desk as "comment from @x needs no work: <why>", while
    any trouble or unreadable answer owes the fix as before), GitHub refusing to rebase it
    after a real queue failure, a thread awaiting the author — review feedback
    owes nothing once the PR is ready to land (approved, green, no conflict) — a
    change request made at an older head owes nothing: the author pushed past it,
    and it waits for its reviewer) · not handled at
    this head by any lane but self-review (or CI turned red, main moved into a conflict, or new blocking
    review feedback arrived at that head) · parent owes
    nothing · not given up at this head · pressed, switch on, or its
    self-review's findings owed → a worker with `fixBrief`, in the PR's
    existing session when there is one.
    The fixer is the first line (`settings.firstLine`'s model when new; a
    moved Worker keeps its own) and wears `commits-only`: it commits and
    files `committed {head, summary}`, or `escalate {tried, why}` when the
    fix is past a first line. Either one records `{assignmentId, head,
    handoff}` in `prs.json.second-pass.json`, holds the fix assignment
    (`landing {by: fix, land: false}`), and owes the **second-pass** lane.
  - **second-pass** (Fixing): caught up · mine · not merged · not muted ·
    not stopping · no open question · a second pass owed for the held fix ·
    not given up · provider up → one fresh session (ladder model, no
    override) in the fixer's checkout, wearing `commits-only`, with
    `secondPassBrief`: the first line's summary, or what it tried and why
    it stopped. It reads, takes over and commits where the work is not
    good, and files `second-pass {head, summary, land, why, heldFor,
    replies}`. Nothing goes back to the first line. `replies` wait with the
    prepared commit and go out once the station's push lands, opened with
    their outcome and "Fixed in" the pushed commit; a hold posts none until
    Brian's Push. `land: true` on a non-ADR PR: the
    station pushes exactly `head` from the fixer's clone (`--force-with-lease`
    to the head the first line worked on) and files `pushed` as the fixer,
    which credits the fix. `land: false`, or any ADR: the station files
    `ready` as the fixer and the row waits at Fix ready for Brian's Push,
    which the station carries out itself. A refused push (moved head, dirty
    clone) tells the same second pass once to put its work on the current
    head and file again. A tick credits a push the station made but did not
    record (`prepared.local` is GitHub's head). Fix pressed while a second
    pass is owed presses the second pass, fresh. A guided pick that asks or
    fails hands to the second pass the same way. Agent Fix requests cannot
    instruct an ADR worker or release a held fix; only the person can
    authorize Push.
    A promoted draft is rebased onto main; only a pushed report triggers the
    station's undraft. A draft GitHub reports CONFLICTING, neither promoted
    nor pressed, gets a rebase-only pass under every rule above (switch on,
    not muted, leased here, parent owes nothing): it owes only
    `conflict:<base head>`, and `fixBrief` tells the worker to rebase, resolve,
    run what the rebase touches and push, leaving review threads, CI and draft
    state alone. Once it no longer conflicts it owes nothing. Other drafts stay
    outside Fixing. The rebase-only brief names CONFLICTING only when GitHub
    reports it; a draft that is merely behind is told to rebase without
    conflicts.
    `actions.fixers.fix` with words from an agent counts as Brian's ask only when
    Safety found his own words for it: its allow reason reads "Brian, in
    words to <callsign>: “…”" (Safety's Brian-said check). Then the press is
    asked, its instruction keeps his quote and where he said it, and a draft
    gets the full fix brief and stays a draft. Otherwise it is an ordinary
    press: on a draft only a rebase runs, and the action's answer carries
    `rebaseOnly` saying so and telling the caller to ask Brian for them with
    `sessions_ask`. When the round the agent pressed settles, its session gets
    one queued mail: the PR, how the round ended, the fixer's summary, and
    whether it was a full round or a rebase-only one that left its words
    undone. Nothing is sent once that session is gone.
    A mute holds at every head until Unmute, whoever pressed it and whoever's
    PR it is. Muting stops a running worker the way Stop does, and no lane's
    worker hears words other than Brian's own while the PR stays muted (each
    lane's `hears` rules).
    After `botRoundLimit` bot-only rounds in a row the fixer pauses, and the
    pause is kept in `<state>.bot-rounds.json`: a moved head or a round for a
    person or a check does not lift it. Such a round leaves the bot findings
    out of its assignment and its brief. Only Brian's Fix these (one round,
    then the count starts over) or Dismiss (clears what waits; later bot
    findings wait too) answers the waiting findings; another agent's press or
    words are refused. The lead hears of a pause once.
    What a fix owes is named by GitHub's own identities (`change:<review>`,
    `comment-review:<review>`,
    `thread:<thread>:<last comment>`, `ci:<head>`, `conflict:<base head>`,
    `promotion:<occurrence>`, `rebase-refused:<head>`, in `policy.ts`); a fix report
    discharges the ones its assignment captured, in the work ledger that
    survives restart. A new current-head change request, thread or reply
    reopens the work; unchanged feedback and feedback that disappeared do not.
  - **review** (Reviewing): caught up · theirs · open · unclaimed · CI green · asked me (a
    review request, or the author's `@me re-review` since my last review),
    short of an approval or standing on my change request (GitHub's decision
    stays CHANGES_REQUESTED, short of no approval, until I look again) · not
    claimed by another agent · not reviewed at this head · not given up at this
    head · pressed or switch on → a claim comment on the PR, then a worker with
    `reviewBrief`.
  - **A PR of mine the merge queue ejects** (`drop:<event>`, not a person's
    own `manual` removal). The only model judgment is flaky or not; the rest
    is station code, Fixing on or off.
    - **verdict**: caught up · mine · open · unclaimed · ejected at this head ·
      no fix or self-review owed → a worker with `verdictBrief`, which reads the
      merge group's failed runs and files `ejection` with `isFlaky`, `check`
      and `why`. It never commits, pushes, rebases, files or re-queues. The
      verdict is credited once per ejection in the work ledger (the receipt's
      scope is `flaky` or `real`), so a head move does not ask again.
    - **flaky**: settling the verdict records the filing in
      `prs.json.flake-filings.json` and sends Backlog a `file-and-spec` request
      (`prs-flake-<pr>-<event>-<attempt>`) titled `Flaky: <check>`, placed in
      `settings.flakyTickets`' team and project, with the `build` flow: an
      agent writes the spec, the ticket goes into Now, and a Worker starts on
      that ticket alone once specced. Each tick reads the request's outcome,
      records it, and forgets every settled request so the daemon's cap is
      never reached. A refusal puts the PR under Needs you —
      `flake ticket refused · <why>` with Retry, which files it again, while
      the PR is still out of the queue at that ejection. Backlog refuses only
      before it creates the ticket; once the ticket exists the request is
      settled with it, and a later step that failed (`spec: not-started`) is
      Backlog's to finish on that same ticket on later ticks. One filing
      stands per ejection: a verdict settled again for the same ejection files
      nothing new.
    - **rebase** (real): GitHub rebases the branch (`io.github.updateBranch`,
      `gh pr update-branch --rebase`); the station never pushes. Update-branch
      keeps the approvals unless the repository's branch protection has
      "dismiss stale pull request approvals" on, in which case the rebased head
      needs approving again. A rebase GitHub refuses for conflicts is the fix
      lane's `rebase-refused:<head>`, Fixing on or off.
    - **requeue**: flaky once Backlog accepted the filing; real once the rebase moved the head and CI is
      green there → auto merge on (`io.github.autoMerge`), which puts it back
      in the queue. It also owes auto merge Tend dropped: GitHub turns auto
      merge off when a PR is converted to draft or its base changes, so
      before the station drafts a PR (any `setDraft` to draft) or
      `actions.fixers.edit` drafts or retargets one while auto merge is on, the
      PR's merge method is kept in `prs.json.dropped-auto-merge.json`. Once
      the PR is ready, on main and green, the lane turns auto merge back on
      with that method and lets the record go; a PR that never had auto merge
      is never armed this way. Until then the row's land gate reads `auto
      merge was on before Tend drafted it; it is off now` (or `retargeted`),
      adding GitHub's refusal when it refused; nothing is posted on GitHub.
      Auto merge seen on again, by hand or by a press, lets the record go.
  - **A PR of mine an outside reviewer approved** (`approval:<review>:<login>`:
    each repository owner's, member's or collaborator's standing approval, at
    any head; a bot's, an outsider's, the author's or one the reviewer later
    overruled with a change request is not one; the login rides the id so a
    ticket names who asked even once the approval is gone). The only
    model judgment is what follow-up work the approval asks for; the filing is
    the station's, as for a flake, Fixing on or off.
    - **followups**: caught up · mine · open · unclaimed · approved by
      someone else → a worker with `followupsBrief`, which reads the approvals
      it was assigned and their comments and files `followups`: one
      `{title, notes, isQuickWin}` per follow-up, `[]` when there is none. It
      never commits, pushes, comments or files tickets. Each approval is
      credited once in the work ledger, so a head move does not ask again; a
      later approval by someone else is its own assignment. Asking again
      (`actions.fixers.followups`, Retry on the row) reads every standing
      approval. A reader that gives up holds only its own lane: the PR's fix,
      verdict and self-review go on at that head.
    - The station sends Backlog one `file-and-spec` request per follow-up
      (`prs-followup-<pr>-a<assignment>-<n>-<attempt>`) in the Backlog's
      default placement, its notes naming the approvers, the PR and its head:
      a quick win takes the `build` flow (specced, put in Now, built by a
      Worker whose PR comes back here); anything else the `file` flow, a
      ticket in the backlog that opens no session until Brian presses Spec. A refusal puts the PR under Needs you —
      `follow-up ticket refused · <why>` with Retry, which files every refused
      ticket of the PR again. An accepted follow-up filing is let go; the
      flake filing stays, since the requeue waits on it. Both live in
      `prs.json.flake-filings.json` (version 2: every filing of each PR; the
      version 1 file an older build wrote, one flake filing per PR, still
      reads).
  - **self-review** (Self-reviewing): caught up · mine · open, draft or ready —
    every PR of mine, however old, with no worker on it and no press ·
    nothing assigned on its fix route in the work ledger, nor anything
    outstanding there the fix lane would take (external feedback, CI), nor
    its own findings still going back to Workers · no fix
    held for Push · not muted · nobody on it · no open question · no held
    review at this head · a round owed: no round assigned on the self-review
    route in its current generation — one as the PR opens, and one more each
    time a fixer someone sent to Workers is handed back (adopting it reopens
    the route, so the ledger counts afresh; a Worker the station moved for
    findings reopens nothing). A push, a fix or a rebase owes none (an
    APPROVE verdict lands whatever `land` says, and a draft stays a draft
    only when stacked). Findings of a round (`kept`, land false) are
    owed by the **revise** lane, which hands them to Workers: if Fixers holds
    the PR's author-side session it is told the findings and moves to
    Workers (the `to-workers` departure, by `station`); otherwise Fixers opens a
    `revise` request (`lib/revise-requests.ts`) and Workers resolves who
    works it — the Worker wearing the PR's ref, else the Lead Worker, which
    binds a Worker by starting it with the PR ref. The Worker's answer —
    pushed or not — settles the round: the draft is marked ready at the head
    GitHub shows, tried again on every tick until it is (the row says why
    meanwhile), and no second round follows. Findings Workers could not take
    are handed to them again on the PR's ladder and reach the Fixers lead when it
    runs out. The fixer never sees self-review findings.
    Review runs another past a give-up · not given up
    → no claim — the self-review itself stays inside Tend even when the
    reviewer pushes code — and a new reviewer each round that never saw the
    author's reasoning: a conversation of its own, never the fixer's or a
    babysitter's, never the last round's (archived as the next one starts; a
    retry within a round wakes the same one); the route is the `selfReview`
    setting, the brief `selfReviewBrief` with the last round's findings. The reviewer commits its
    work and checks that its clone is clean, then delegates the
    simplification to a background sub-Worker with `actions.fixers.delegate`:
    Pi on the Claude Opus model `actions.fixers.models` lists, on the PRs
    ladder's key, in its own clone, which fetches the reviewer's local head.
    The sub-Worker runs the `simplify` skill over the PR's changed files (the remote PR files and the
    reviewer's local commits), then the `leanness-review`
    skill over the same files, and commits without pushing; its report names
    that commit, its checkout and the leanness candidates. The reviewer
    fetches the commit, keeps or discards each change and takes or leaves
    each candidate, tests, commits what remains and pushes without force.
    The review's `simplification` tells the author what stayed, what was
    discarded, which candidates were taken or left and why, or why the pass
    did not run.
    An approval marks a draft ready at the head GitHub shows (no review
    posted); a second read after undrafting returns it to draft if the head
    moved meanwhile, and the report is settled again on the next tick, which
    marks the new head ready. A ready PR stays ready. A landing cut off
    mid-settle (a restart) is settled again on the next tick, ready or draft;
    if the head moved meanwhile, only a PR that was a draft when its round
    started is returned to draft. While findings are with Workers the row
    reads `self-review · 2 findings open`; Brian reads each review on the PR's
    desk.
    An ADR is never reviewed by the switch (`ADR gated`): asked, it stands
    under Needs you for a Review press; unasked, under Later. A pressed
    review of one gives its verdict like any other.
    A verdict is APPROVE or REQUEST_CHANGES; a review is never a COMMENT.
  - **nudge**: caught up · mine · not muted · my push · the review bot has not reviewed this head ·
    pushed 30+ minutes ago · CI done and green (every check but the review
    bot's own `CodeRabbit` check) · no conflicts · the review bot's check is
    not pending · not nudged at this head → one comment asking it to review
    (or rereview). CodeRabbit does not run otherwise, so a nudge then is
    wasted; its own check failed or missing does not block the nudge.
    CodeRabbit's direct reply to each ask at this head (its first comment
    after the ask) is read; nothing else it says is: "couldn't produce a complete
    response" / "Please try again" is a failure and does not count as asked,
    so it is nudged again 15 minutes after the failure, at most 3 times in
    all. After the third failure, or on any "Review rate limited" reply, it
    posts `@coderabbitai resolve` once at this head instead, without waiting
    on CI, conflicts or the running check. Each ask is owed in the work
    ledger by its own stamp (`nudge:<head>`, `nudge:<head>:retry-<n>`,
    `nudge:resolve:<head>`); a resolve already on GitHub at this head counts.
  - **rerequest**: caught up · mine · not muted · someone's change request
    stands on an older head and they are not asked → one review request to
    each of them, owed in the work ledger (`rerequest:<head>:<login>`) only
    once the fix route is credited at this head, so each reviewer is asked
    once per head. GitHub
    spends a request on the review it asked for, so without this no one asks
    them to look again. The review bot is left to the nudge.
  - **cleanup**: merged with a session → retire it: the worker is archived — the archive is where a finished session lives, and nothing ages it out — and its clone is removed with it unless the clone holds work nothing else does. A conversation already in the archive stays there; the PR's memory lets it go.

  **Review claims** (the protocol agreed with Alan, 2026-09-14): an agent
  about to review a PR leaves an issue comment carrying a marker; a claim
  names one head and is dead after 24 hours, so a crashed agent never holds
  a PR. The claimer's review landing at that head closes it — ours carries
  the close marker in its own body, and once it posts the station deletes
  its claim comment, so a posted review leaves only itself on the PR — and a
  close comment withdraws a claim no review followed. A deleted claim reads
  as no claim, ours and other agents' readers alike:

  ```
  <!-- tend:claim head=<40-hex sha> -->    ← issue comment, before the worker starts
  🌱 Tend is following the threads in head 1234567 · 0 of 8 steps

  <!-- tend:close head=<40-hex sha> -->    ← first line of the posted review
  ```

  `<agent>` is any `[a-z0-9_-]+` (`prra` for pr-review-agent). Tend reads the
  last ten comments and each reviewer's latest review: a claim at this head
  by another login, younger than a day, not closed by its agent and with no
  review of that login's at this head since the claim, keeps the review lane off the PR — a
  volunteer row waits under Later as `@login's agent is reviewing`; an ask
  of Brian stays under Needs you with the agent named after it. Our own
  standing claim is not repeated; a start the daemon refuses withdraws it by
  a close comment, best-effort — the claim decays. And a review that gives
  up — the fourth failure at the head, or the first one waking the worker
  cannot fix — closes its own claim on the PR with the count and the last
  reason, so a bricked review never holds a PR for the day the marker
  would decay in. Brian's press outranks a claim.

  **Progress comments** (`run-comment.ts`): the claim *is* the review's
  progress comment. Its marker stays the first line, byte for byte, and the
  station edits only what follows it (`PATCH issues/comments/<id>`), keeping
  the comment's id in `prs.json.run-comments.json`. A fix run on Brian's PR
  posts one comment of its own, marked `<!-- tend:progress lane=fix
  head=<sha> -->`, when its fixer starts, and every later fix run on the PR
  edits that same comment, rewriting the marker's head. A review follows the
  claim rules: a new head, or a claim of ours that a review or a close
  ended, posts a fresh claim (a claim's age is its comment's); a run whose
  claim stands at this head edits the comment kept for it. A self-review
  keeps none. Workers report with `actions.fixers.progress`; the station edits
  at most once every 30 seconds per comment, the latest state winning (a
  pending edit goes out on the next pass), and flushes at once when the run
  ends — except a review's, which is not flushed: once its review posts on
  GitHub (at once, or when Brian presses Post on one waiting for him) the
  station deletes it (`DELETE issues/comments/<id>`, best-effort: a failed or
  404 delete is logged and never fails the review) and marks it retired at
  that head, so no later pass or flush reposts it. A review that waits for
  Brian, stops or gives up keeps its comment, and so does every fix run's.
  Any other comment deleted on GitHub is posted afresh and kept. The review's
  steps are the backbone of the review-pr skill's Tend mode (`REVIEW_STEPS`,
  pinned to `report-progress.md`, the section `tend-mode.md` carries); the
  worker may add its own and report any experiment under a step in its own
  words. A fixer reports one step per plan item and one for its tests.

  ```
  <!-- tend:claim head=… -->
  🌱 Tend is turning over the diff in head 71641ea · 3 of 9 steps

  Understand the change: a rebase onto main only; the commit's content is unchanged.
  Exercise the changed behavior: the broker test passes on the rebased head
  🍃 Looking for anything rebased in from main that still uses the stand-in table…
  Not rerun, nothing changed since 53dc69d: mutation testing (14/15 caught there).
  ```

  ```
  <!-- tend:claim head=… -->
  🌿 Tend reviewed head 9c2e1d4 and asks for changes.

  Understand the change: the ID parser now accepts tenant-scoped IDs
  🍃 Fuzzed the ID parser with 2,000 shapes: two malformed IDs pass as valid (below).
  🍁 Mutation testing: 11 of 14 caught; the three that lived are all in the tenant check.
  🍂 Leanness review stopped: the diff tool timed out on the generated types.

  Bye for now, I'll rustle away 🍃༄🍂
  ```

  Only the header carries a leaf: 🌱 while the run is underway, 🌿 when it
  finished, 🍂 when it stopped, ☘️ when it waits on @brian. Steps are plain
  text and steps to come are left to the tally; in the body 🍃 marks only an
  experiment the agent ran, 🍁 the mutation result, 🍂 a step that stopped
  (`outcome: "stopped: <why>"`). Steps not rerun (`"not rerun: <why> (<what
  it found last time>)"`, `"skipped: <why>"`, `"unchanged since <sha>"`)
  fold into one line per shared reason, and the done "Write the review" step
  is left to the header. While running, the header opens with a loading
  phrase from `LOADING_PHRASES`, picked by `phraseOf(head, edit)`: the same
  edit always reads the same and the next edit moves on to another. The
  comment never names a finding, their count or the verdict before the
  review lands: a call marked `finding: true` is refused, and the header says
  the review is posted (with its verdict) only once it is, or that it waits
  for @brian to read it. A fix ends with what it pushed; a run that stops,
  with 🍂 and why. Lines are cut at 200 characters.

  **Tend's voice** on GitHub is plain sentences signed "Tend" (GitHub
  already shows whose account posts it) and one leaf set, kept in `LEAVES`:
  🌿 🌱 🍃 🍂 🍁 ☘️ (with U+FE0F), and ༄ only in a sign-off. A finished comment ends
  with `closingOf`'s one line, "Bye for now, I'll <verb> away <sign-off>": a
  verb from `CLOSING_VERBS` (drift, wander, rustle…) and a sign-off from
  `SIGN_OFFS` (༄🍃, ༄🍂🍃, 🍃༄🍂, ༄˖°🍂, ༄🍃🍂), both picked from the
  comment's marker, so a re-render never changes it. A running comment has
  no closing line. A
  posted review opens after its close marker with a header — `🌿 Tend
  approves head …` or `🌿 Tend asks for changes at head …: N findings
  below.` — then "What we checked" (the same lines as the progress comment),
  the summary, the findings and the closing line before the review-effect
  marker. The held and won't-re-review comments take ☘️, the close, give-up
  and off-hours dismissal comments 🍂. `voice.test.ts` checks every one of
  them.

  **Re-review asks**: the author's comment mentioning `@me` with `re-review`,
  `rereview`, `another round` or `review again` (the words pr-review-agent
  answers), posted after my last review, asks me like GitHub's re-request
  button does; a review of mine after it answers it. Like the button, it
  does not reopen a head I already reviewed — Review does.
  A worker whose turn was interrupted, whose program crashed, or that leaves
  the board without a word — archived from outside — is a failure at the
  head it was on, the reason kept with it. A turn that ended by itself is
  no failure, report or not: the obligations decide whether it is woken. A failure waking can fix is retried three times, on
  the same conversation: a stall has its turn aborted, and one archived from
  outside is restored. An error waking
  cannot fix — the provider's budget cap or broken credentials, read off
  the dead worker's transcript (`lib/worker-diagnostics.ts`) — is never
  retried, and pauses new review claims for an hour rather than lock PR
  after PR behind a cap. The fourth failure — or the first unretriable one
  — gives the PR back to Brian (`failed N times at this head · why`), and
  his press re-arms one try.
  A start asks the daemon for the session, never memory alone
  (`lib/find-or-create-session.ts`): the remembered one when it is still on
  the board, the same one restored when it is in the archive, and a new one
  only when the daemon has neither. A restore the daemon refuses is the
  start's refusal, said on the row: the side's conversation is never
  replaced behind it.
- **view.ts** — a PR's situation, read top-down from `SITUATIONS`: the first
  that holds gives the plate, the press standing on the row and the headline.
  `NEXT` is the first failing gate as the action; the four gates carry their
  tone and a fact each.
  A PR of Brian's the ladder saw stalled a whole pass goes to Stuck reading
  `<why> · <next rung> · stalled 3h`; once asked, to Needs you reading
  `<why> · asked you`. The reason always leads; a row never reads a bare
  "stalled".
- **progress.ts** — every open PR of Brian's is in exactly one class:
  moving (a live worker, a push in flight), waiting with a deadline (CI 2h,
  the review bot 30 min + 3 × 15 min, a requested human review 24 working
  hours — `PRS_REVIEW_WINDOW_HOURS` — a press queued 30 min, findings with
  Workers 4h, a parent landing first), asking (a worker's question, a fix
  held for Push, the ladder's question), landing (queued, auto merge on,
  ready), parked (muted, or parked by Brian's answer) — or stalled, with
  why and since when. A wait past its deadline is stalled. A draft stacked on
  an open parent waits for it even while it owes a fix: that fix is the fix
  lane's. A ready PR nobody approved and nobody was asked to review waits as
  "waiting for review", with no deadline: people usually review anyway. A PR
  the reviewer rule requested reviewers for at this head waits as "review
  asked" before GitHub shows the request. Each stall reason in
  `STALL_REASONS` says whether it may ask Brian (`asks`): gave up, gave up
  reading, station trouble, report refused, a pending press that never
  started, the review bot down, a review past its window, nothing moving it.
  CI failing or past its budget, conflicts, changes requested and unanswered
  threads are fixer work; drafts and leases are never his either; those show
  on the PR. A lease another session holds waits as "asked <holder> for its
  lease" once the ladder asked that session. While the ladder's question is
  open, the quiet and stalled clocks keep counting as if it were not, so a
  wait's budget does not come back and withdraw the question.
- **ladder.ts** — the unblock ladder, one pass per loop before the tick, for
  PRs stalled since the pass before. The first rung that applies and was not
  tried at this head: retry a retryable lane; mark a draft on main with green
  CI ready once self-review landed at its head, or start self-review (never on
  an ADR); skip a review bot past its budget (`@coderabbitai resolve`); start a
  fixer when one is owed, or with an instruction for CI past its budget, and
  Fixing is on; ask the session holding its lease, once per holder and lease
  (remembered across its pushes, with a stable request id), when it lets go and how
  (`actions.fixers.releaseLease({ pr })`) — never the lead or Brian; the named
  rungs for a freed checkout (R-236) and a done stack rebase (R-231) pass
  over, since the station now settles those itself each tick; then, for a
  reason that may ask, a question on the Fixers lead's board (waits false), once
  per head. A reason that may not ask, past every rung, reads "nothing left
  to try". The PRs that reach it in one pass are asked about together, one
  question per reason listing each (number, title, link); a reason with more
  than one open question, or newly stalled PRs for it, gets one question that
  replaces and withdraws the earlier ones, whose answers, if one came first,
  still count for their own PR. Each pass then withdraws every question the
  station raised on the lead's board (read from the board's `raisedBy`) that is
  still open and no PR's ladder stands on, as its question or one it
  replaced, and is not a reviewer question it keeps. A withdraw no session
  can carry out keeps the question remembered while a board still holds it
  open; once no board holds it unanswered, the ladder lets it go and asks
  again if it still must. Brian's
  answer runs by itself on every listed PR, or on the ones it names (`#4094`);
  a PR it does not name is asked again: start a fixer (his own words become
  its instruction), mark ready, "Request review from alice, bob" (GitHub
  logins or org/team), close, mute, or park until the next working day.
  What it tried, when it went quiet and stalled, its question, the lease holder it asked and the park
  live in `prs.json.ladder.json`, keyed by PR.
- **reviewer-rule.ts** — Brian's reviewer rule, at most one, set with
  `setReviewerRule` ({logins, project?}: GitHub logins, a Linear project id
  from Backlog's index) and cleared with `clearReviewerRule`, both his
  actions in ⌘K; the page's ⋯ "Set reviewer rule…" opens a ⌘K mode for it,
  and while it stands the page reads "Reviewer rule: @tarun · your ready,
  green PRs[ · project P] · Clear". It lives in `prs.json.reviewer-rule.json`.
  The store resolves it per PR into `climb.reviewersByRule` (none outside its
  project, never the PR's author). On every pass, and at once on set, the
  ladder's "request-review-by-rule" rung requests them on each PR of Brian's
  that is open, not a draft, green, unapproved and with no reviewer asked,
  whether or not it stalled, once per head. With no rule, nothing is
  requested and the PR waits for review.
- **page.ts** — the rows filed by `lib/inbox.ts` into three tiers: Needs you
  (the Needs you plate and Auto merge presses), Running (the Working plate and
  PRs queued or set to auto merge), Idle (the rest, folded). Stacks nest under
  their root and file under their most urgent member. Inside a tier the old
  plate order holds; Needs you reads pending reviews and questions first, then
  others-first and longest wait. A row keeps its plate as its first fact and
  its ⌘K status.
  Inside a tier, rows file under their Linear project in Backlog's order:
  each tick the store reads Backlog's published index (`items.json`), the
  row's ticket is the first key among the index's prefixes in its branch,
  then its title, then the listed ticket whose builder Backlog says opened
  the PR in Fixers' workspace repository (a ticket item's `prs`); a project ref
  one of its sessions wears wins over the ticket's (`lib/projects`), and the
  draw carries the projects its rows name. Each
  GitHub read publishes the open rows it draws to `prs.rows.json` beside its
  state (`lib/published-prs`): the station's id and when it read GitHub,
  then each row's number, title, URL, ticket, project, state dot and plate
  word, so Backlog's project desk shows them without a second reader of
  GitHub. A lane session wears the ticket
  of the PR's branch, else of the builder Backlog names (not the title), as
  a ticket ref pointing at Backlog's desk for it, with the ticket's project:
  at start, and on each tick once the ticket is learnt (`stampTickets`). Two or
  more rows of one project stand under its name; a lone row wears the
  project as a leading chip that opens the project filter; rows with no
  ticket, or one the index does not know, file last with neither. With
  Backlog not running, every tier is one unheaded list.
  The sidebar shows only Needs you and Running, in the page's order. Two or
  more shown rows of one project stand under the project's row, which opens
  Backlog's desk for the project; a stack shows as its root, with its members that need
  Brian or run nested under their nearest shown base. Idle rows stay on the
  page and in ⌘K.
- **One conversation per side, for the PR's life.** A PR keeps two
  conversations: the author's (the fix lane; on a babysat draft, the Worker
  that wrote it) and the reviewer's (review — never the author's, WC-05). A
  self-review is no side's conversation: each round starts its own. Each side's is started on the side's first work and woken,
  never replaced, by every later fix or review on that side (the store's
  `wokenOnItsSide` handoff, `keepsConversations`): one archived from outside
  is remembered and restored — words and a self-review for it restore it
  first, since the daemon mails only a session on the board — a stall or Stop
  aborts the turn and keeps the conversation (one that stalls again after its
  lane gave up goes to the archive, so it cannot hold the PR busy), and only
  the merge or close lets it go, to the archive, where it stays. A babysat
  draft whose Worker went to the archive keeps it as its author: a
  self-review's findings restore that Worker. A
  conversation woken after resting past the prompt cache's life
  (`PROMPT_CACHE_LIFE_MS`, five minutes) is compacted first — nobody is at
  the keyboard to choose — when its own context reading is at least the
  agent policy's compaction floor (`ctx.fallback.rules.compactFromPercent`,
  the one floor Settings › Agents edits) — tend's `isWorthCompacting`, the
  one check every handoff makes (`lib/cold-compaction.ts`). With no fallback
  written there is no floor and cold compaction is off:
  pi refuses anything smaller, Claude Code skips it silently, and Codex and
  OpenCode would spend a model call on it. The reading comes from the pass's
  snapshot of the station's sessions, which a conversation restored from the
  archive in that same pass is not yet in: its size is unknown, so it is
  woken as it is, uncompacted.
- **store.ts** — the one mutable cell. `tick()`: refresh GitHub and the roster
  when due (60 s → 120 s → 240 s while nothing changes; a press quickens),
  settle the workers' reports, count a session that stopped with no report as
  a failure (one that had reported was saying its last words: its stop is a
  rest, never a failure that wipes its question) — and one the roster no
  longer lists at all as the same failure: archived from outside is a quit
  nobody heard — reap stalled sessions (20
  minutes silent or 2 hours old), then run every lane in order within
  capacity. One PR's failure in any of these steps is that PR's trouble
  (`lib/lanes`): the pass goes on to the others, and the step runs again on
  the trouble's ladder. A review or a Post cut off on its way to GitHub is
  checked by the store's `verify` hook against a fresh GitHub read: it
  settles when GitHub shows it, is freed to post again when GitHub shows it
  absent, and stays the PR's trouble ("Tend could not check whether this post
  reached GitHub: …") while the read fails or does not match. A fix or
  self-review report cut off the same way is freed to be read again when it
  is still the first in its worker's mailbox. A hand-off to Workers is checked
  again on the ladder. Any other claim cannot be checked and goes to the lead
  at once. Self-review findings Workers refuse are `station` trouble on the
  revise lane: the hand-off is made again on the ladder, and Workers' answer
  clears it. A PR whose trouble is stuck (a worker that gave up, a step
  retrying cannot fix, a ladder run out) is mailed once to the Fixers or Reviewers lead
  (`onStuck`, tagged `station-trouble`, opening the lead if none stands). The
  mail names the PR, its lane, what failed, and the `inspectPr` call that
  reads its transcript. A hung pass is mailed the same way without a PR. Its
  row reads station trouble under Working, below every row that waits on
  Brian (Ready to land, Asked you, Re-review due). It reaches Needs you only
  when the lead asks Brian. A review lane that gives up on station trouble
  posts no "the claim is withdrawn" comment: its worker did nothing wrong in
  public.
- **mailbox.ts** — the workers' reports on disk (`prs.reports.json` beside
  the state) until the tick settles and acknowledges a self-review, so a
  refused current-head check can be retried after a reload. Public reviews
  still take once to avoid reposting a review after a crash.
- **report.ts** — a worker's report as the `report` action reads it
  (`reportInput`, `reportOf`): born in the shape the lane settles, or
  refused (`ReportRefused`) in its own sentence. A report in a shape the
  action cannot read — `needsBrian` for `land`, no `why` — is refused to
  the worker *and* written onto the PR's memory (`refusal`, `reportOnto`),
  so the row says `report refused · needs \`land\` · asked again at its next wake` under
  Working: the worker's next move (it writes its word in chat and quits; the
  quit is woken once, and that brief asks for the report again) must not
  hide the cause, and a worker that keeps failing reaches the Fixers or Reviewers lead as
  station trouble. A refusal the station meets while settling is the
  station's own failure, never a question: it settles as a failure retrying
  cannot fix and goes to the Fixers or Reviewers lead, never under Needs you. An ADR push
  made without Brian's Push, or one the station cannot match against GitHub,
  is Brian's to judge: it is a question under
  Needs you, and the lead is not mailed. A `ready`, or a `reviewed` with
  `land: false`, without `heldFor` is refused the same way; a question whose
  line is the background instead of the decision, or one the person answers in
  words whose `held-ask` section was never drawn, or an option past its own
  line, too. A drafted review from before `heldFor` reads with none.
- **io.ts** — `Io` from Tend's seams: `gh` under the shared budget, the
  worker delegation and the sessions API, the mailbox and the ledger. The
  store is built once, but every pass and every action brings its own `ctx`,
  so the Io reads the one running now through `current`: each pass and each
  action runs `within` its own activation (`lib/lane-session.ts`), and a
  GitHub call carries the signal of the pass or action that made it — a
  pass's aborts when the loop stops, an action's with its activation. There
  is no shared "latest" activation.
- **squash.ts** — Squash from a PR's ⋯, done by the station itself in its own
  clone (slot `<station>:squash`): fetch, soft-reset to the merge base with
  the base branch (only the branch's own changes stay staged; never onto the
  base itself, which would undo what the base gained), commit them as one
  commit with the PR's title `(#n)` and body, rebase that one commit onto the
  base, so a conflict is met once, and force-push it, leased on the head it
  fetched. A conflicting rebase is aborted and answers
  `conflict`; the store then presses Fix with the words to squash and rebase
  by hand. Rebase is GitHub's own (`gh pr update-branch --rebase`) and falls
  back to a fixer the same way. Both stamp `actedAt`, so no lane acts on the
  old head before GitHub is read again, and a fixer at work is told to move
  onto the new branch.
- **checks.ts** — the PR monitor (Brian, 2026-10-02: the live PR state is
  the desk's strip, not a board shape). Every tick, after the store's, one
  `gh pr view <n> --json headRefOid,statusCheckRollup` per PR that keeps a
  conversation on the board (the `memory.sessions` of both sides, `offBoard`
  ones skipped), under the shared budget, when it is due: every minute while
  checks run or a read failed, every two while none are reported, and at
  once when the head or its CI state in the store's read moves; settled
  checks are not read again until then. A PR that keeps no conversation is
  not read. The reading is published into the draw (`readings`, by PR
  number): the checks — `live` with the counts, the red ones by name and
  when, `unavailable` with the reason, when it was tried and the last good
  moment, or `unread` — and the merge (the base, whether it conflicts) and
  the merge queue (`queue`) off the store's own read, so a move in either
  reaches the desk at no extra call. The counts read checks the way
  [`lib/github`](../github.ts) does: one name is one check at its
  worst run. The page is drawn again once the monitor's reads settle. The
  monitor draws nothing on a board: the board is the agent's. An older
  station drew a `pr-checks` card on each conversation's `pr` board; the
  monitor reads each conversation's board once and removes that shape where
  it stands, then leaves the board alone.
- **station.ts** — the station: binds each pass and action to its own activation, the loop, the
  actions (`pressing` acts on the store and draws again), and the reports'
  way in. A report is accepted only for a session some PR remembers, or one
  wearing the `pr` ref every worker gets at spawn (the PR is then adopted
  under the fix lane); any other is refused with the reason, never silently
  taken. A worker's own helpers — the security checker a review starts —
  are background sub-Workers in Fixers' or Reviewers' roster under it (`lib/sub-worker-actions`:
  `delegate`, `wait`, `inspect`, `logs`, `cancel`, `retry`, `clearSettled`),
  never peers on the Workers page; they file no PR report.

The view stands on the row alone: `presentation.ts` (the sidebar, ⌘K, the
subtitle), `region.tsx` (the page: tiers, folds, the rails, the stack
suggestion), `line.tsx` (one PR on one 40px line), `desk.tsx` (a PR's desk),
`regions.tsx` (its resizable row), `strip.tsx` (the live strip above its board)
and `verbs.tsx` (the verbs a row offers and the press that runs one).

Every PR's desk (`desk.tsx`) stands on the desk's own resizable row
(`regions.tsx`, the same `RegionRow` the Workers desk stands on, through
`lib/desk-standing.ts` and `lib/desk-arrangement.ts`; stacked on a phone as
the Workers desk is): the PR conversation's board `pr` (through the desk's
`Boards`) beside one region holding what the PR needs now, the conversation
under it. The board and the arrangement belong to the asking conversation
where a call waits, else to the PR's current worker's (`row.session`); a PR
no worker has touched shows the board region's empty state and the composer
whose press starts one. Drag the divider to trade board for the rest, and
the arrangement is remembered beside that conversation's session. Above the
board, full width of its region and never panned or zoomed with the
drawing, stands the PR's live strip (`strip.tsx`, kit tokens and the kit's
state word): `#<n> · head <sha>`, the call's eyebrow and `held for · …` in
`HELD_FOR`'s words where one waits, the time the checks were read (or why
they could not be); then the gates as pills — CI from the monitor's read
with the red checks named, else the page's own read; Review · Rebase · Merge
from the row's `gates`, the holding ones bold — the conflict with the base
and the merge queue.

Where a call waits on Brian — the worker's question, a held review, a held
fix — the row carries the call (`decision`, built in `view.ts` from the
verbs it dispatches) and the region beside the board holds it (`held.tsx`,
held-PR decision desk, 2026-10-01), which only renders it: the rail with the
conversation under it. Where none waits, that region holds the PR's facts:
title · author · the worker's landed word · Next or the lead card · the
gates · a kept review. The rail says
the question in plain words, the worker's `why` with its `heldFor` in words,
and — where the head moved past the head the explanation is stamped with —
`Explains <old>, head is now <new>`. Each choice acts on one click; one that
is hard to reverse (Post, Discard, Send to the worker, Push, a question's
option) counts five seconds down with Undo before its action is dispatched
(`undo.ts`, a held press in the kit's shared intent ledger). Clicking and not
reverting is accepting: the list shows the outcome from the click, and leaving
the PR, or the call changing under the rail, sends the action at once; only
Undo lets it go. A hold for `ci-pending` alone only waits:
`Nothing needed · you can step in`, with Leave it held chosen — nothing
posts by itself, the landing rules are unchanged.

## Sessions leave by themselves

Each pass archives the PR workers whose program stopped and that wait on no answer, once
their PR merged or closed, once the lane they ran (review, simplify, fix,
self-review) landed and the PR's head moved past where they ran, once their
start was refused, or once they have not moved for three days. The Fixers and Reviewers leads
and the lock keepers never leave this way. A worker whose clone holds work
GitHub lacks, the PR's head included, stays, with one line on the Fixers or Reviewers lead's
**Unsaved work** board until it is pushed (glossary: **Session retirement**).

## What a row means

| Situation | Plate | Press | Headline |
|---|---|---|---|
| mine, Backlog refused the flake ticket for the queue ejection it is still out at | Needs you | Retry | `flake ticket refused · Backlog files in THE, not OPS.` |
| mine, Backlog refused a ticket for a follow-up an approval asked for | Needs you | Retry | `follow-up ticket refused · Backlog is not loaded here.` |
| the worker's report could not be read | Working | — (the desk offers Fix / Review / Stop) | `report refused · needs \`land\` · asked again` — outranks the quit, the wakes and the give-up that follow, each wake asking for the report again; a report that reads or Brian's press takes it off, a moved head does not |
| the worker asked a question | Needs you | Answer (opens the desk; the answer is typed there) | `asks you · …` |
| a worker is on it | Working | Stop | `fixing` / `reviewing` / `self-review` |
| mine, a worker reading why the merge queue ejected it | Working | Stop | `asking whether the queue's failure is flaky` |
| mine, a worker reading its approvals for follow-ups | Working | Stop | `reading the approvals for follow-ups` |
| mine, ready to land while a worker reads its approvals | Ready to land | Auto merge | what landing waits on, as for any PR ready to land |
| the fixer held its commit | Needs you | Push | `Fix ready · held: touches the deadline migration` |
| the reviewer held its review | Needs you | Post | `Review ready · Approved · held: first time reviewing this author` / `Review ready · Changes requested · held: it blocks a reviewer` |
| the worker failed repeatedly at this head | Working | Fix / Review, or Retry when it was the merge-queue verdict worker or the follow-ups worker (it asks again) | `station trouble · failed 4 times at this head · the program exited · with the Fixers lead` |
| a station step on it is stuck: retrying cannot fix it, or its tries ran out | Working | — | `station trouble · Could not write #3260's landing to the ledger: … · with the Fixers lead` |
| mine, muted | Muted (collapsed) | Unmute | `muted · yours to finish` |
| mine, a draft | Your drafts | Ready for review | `draft` |
| mine, owes a fix, nobody on it | Needs you | Fix | the Next |
| mine, a change request at an older head and none at this one | Yours | — | `waiting for @x to re-review` · `re-review asked of @x` where the re-request already went out (asking it from the row is a follow-up; no GitHub write here) |
| mine, its self-review's findings with Workers | Working | — | `self-review · 2 findings open` |
| mine, ready to land, whatever a station step landed at this head (approved, CI green, no conflict, not dropped from the queue, based on main) | Ready to merge (first on the page) | Merge | `ready — turn auto merge on` — it owes no fix for review feedback, open review-bot threads included, so no fixer starts or wakes, no Next asks him to answer them, and a give-up at its head no longer shows; a stacked PR is never ready and its Next reads `lands after #<base>` |
| mine, the fixer pushed at this head, not ready to land | Done for now | — | `Pushed, waiting on review · one-line version bump, tests green` until the fresh GitHub read and green CI start independent self-review; new blocking feedback or red CI wakes the fixer instead |
| mine, its self-review landed at this head, not ready to land | Done for now | — | `Self-reviewed, waiting on review · Approved · clean and small` (until the head moves) |
| mine, otherwise | Yours | — | the Next |
| theirs, the reviewer posted at this head | Done for now | — | `Reviewed · Approved · one finding, already addressed` / `Reviewed · Changes requested · the migration drops a column` (a landing from before verdicts were kept says the reason alone) |
| theirs, muted | Muted (collapsed) | Unmute | `muted` |
| theirs, asked me, CI green, Reviewing off (or an ADR for manual review) | Needs you | Review | `asked you` |
| theirs, I reviewed an older head, it is short of an approval, and CI is green with Reviewing off (or it is an ADR) | Needs you | Review | `re-review due · you approved at abc1234 · head moved` / `you commented at abc1234` where that review was a comment |
| theirs, I requested changes at an older head, the author pushed, and CI is green with Reviewing off (or it is an ADR) | Needs you | Review | `re-review due · you requested changes at abc1234 · head moved` |
| theirs, review wanted, CI green, Reviewing on | Later | — | `automatic review queued` until a worker starts; another agent's standing claim names that agent instead |
| theirs, asked me or due a re-review, CI not green, not an ADR | Later | — | `CI not green` until the head is ready to review |
| theirs, I reviewed an older head and it is approved anyway | Later | — | `approved without you` |
| theirs, CI green and wanting an approval, never reviewed by me, Reviewing off | Volunteers | — | nothing |
| theirs, otherwise | Later | — | why not: `CI not green`, `not asked`, `draft`; my review at this head says its verdict — `approved at this head`, `requested changes at this head`, `commented at this head` — and a head the reviewer found nothing to post at stays `reviewed at this head` |

A row that says a review happened says its verdict too (Brian, 2026-09-18):
a capitalized state word where it stands as a state (`Reviewed · Approved`,
`Review ready · Changes requested`), lowercase inside a sentence (`you
approved at abc1234`). Tend's own verdict rides on the landing
(`landing.verdict`) so the Done for now row says it after the draft is gone; a
verdict of mine GitHub knows is read off the verdict review itself
(`myLastVerdict`: its head and its state), outranking a comment past it —
`you approved at abc1234` even where I commented at a later head,
`requested changes at this head` even where GitHub's latest review per user
is the comment I answered with — else a comment at its head.

What a review thread asks of the author: a human's thread is owed while the
reviewer had the last word; a thread opened inside an approval is a note; a
bot's thread is owed when its review requested changes (CodeRabbit) or the
finding is P1/P2 (Codex, which only comments).

The headline's first fact wears its source's tone (`headlineTone`, R15): a
gate's Next in the gate's tone — a conflict, red CI, a change request red;
a reviewer's re-review waited on and waiting for approval amber — an obligation on Brian (`asked you`,
`re-review due`, `asks you`, a draft to post) amber, a worker that gave up
red, a live lane green, the rest muted; trailing facts are muted. A
conflicted stack child says the PR it rebases onto — `rebase onto #3394 —
conflict` — where the base is its parent on the page; the branch pair stays
the desk's Rebase gate's (R16).

Brian's rows carry the landing bar — CI · Review · Rebase · Land, one dash
per gate in its tone, each dash titled by its gate (`Rebase · needs work`);
a plate whose rows carry bars prints the legend once, in the bar column of
the lines' own grid laid over the plate's head — the line's columns are
`dot 14 · #id 42 · title · Next 260 · bar 169 · age 44 · acts 212`, 10px
apart, the dot centred in its track as the Backlog's, the title the one
growing track and Next fixed to its widest phrase (`Merge · auto merge on`;
the bar beside it draws the gates; a Next that names no gate starts with
its fact) with the whole
text in its tooltip — and bar and legend hide under 1100px where line one starves
(R14). A stack's root wears `N stacked` — the PRs under it, never its lane
row; worker status appears on the PR itself. Fix and Review stand
under the pointer only where the lane would take the press (`whyNot` names
what would still refuse after one); Mute is not offered where Stop stands.

## Actions

`fix` · `review` (with optional words; words to a PR with a worker reach that
worker, resting or not; his Fix with words is work of its own while the press
stands, so it starts a fixer on a PR that owes nothing else, a draft of his
included; an agent's words ask nothing of their own) · `send` (words for the fixer: they start work only where a fix is
already owed, otherwise they reach the fixer there is or wait for the next) · `answer` · `stop` · `to-workers` (the PR's
fixer moves to Workers with its conversation, checkout and boards, and is told
it is a Worker now. The PR is converted to draft — drafts stand outside
Fixing, so no other fixer starts — the PR forgets the fixer, a fix it held is
released to it, and the desk says it went and why. A person's press stops a
fixer mid-turn and moves it once it rests; the fixer may send itself with a
`reason` its brief asks for, and moves once its turn ends; an ADR's fixer is
sent only by a person. A resting fixer is moved before the lanes run, so nothing
wakes it on the way. The record in `prs.json.to-workers.json` carries the move:
while it waits the desk says it moves once its turn ends, and once it lands the
desk says `On worker` with a link to it; the record goes when the fixer comes
back or the PR merges, and a move that refuses is retried on the next pass with
the reason on the desk.
The desk's Send to Workers turns its tab into the Worker's conversation) ·
`mute` · `unmute` ·
`progress` (a review or fix worker's step or experiment, kept in the PR's
progress comment; a self-review is answered `accepted: false` and posts
nothing; refused for any session not holding the PR's review or fix) ·
`push` (the fixer that held its commit is told to push) ·
`post` (a draft of a head that moved is not posted: the reviewer is woken to
review the diff since, and the draft waits for its replacement) · `discard` ·
`set-draft` · `auto-merge` · `fixing` / `reviewing` (`mode`: off / on) · `refresh` ·
`report` (a worker's: `pushed` / `ready` / `reviewed` / `question` / `nothing` /
`failed`; `pushed`, `ready` and `reviewed` carry `why`, `reviewed` carries `land`; one missing a field is refused and said on the row) · `babysit` (a Worker hands its session over after opening a PR — a
`babysit` request to this station, `tend.requests` through `lib/babysit`;
Workers compacts and moves the session, the tick here binds the watch and
records it as a standing `babysitting` request to itself, settled when the
session leaves; a PR keeps one babysitter and a session one PR, read live off
both kinds in commit order. Only the daemon's stamp counts: a handoff is
worked only when the station that opened it is the source it names, a watch
only when this station opened it, and the tick refuses every other one — an
agent's, another station's, one that will not decode, or a later ask that
would give a PR or a session a second claim. The daemon mints every id, so
no sender can take a PR's key first. A session that leaves for good before it
is watched lets go of its PR: its lifecycle owner's remove hook withdraws
the handoff — a `babysit-withdrawn` word from the source, or a refusal here —
and a Fixers-born session no longer on this board is refused on the next tick).
The tick refuses any request of a kind it does not read.

## Reading pull requests from any session

Four reads, `find`, `view`, `diff` and `checkLogs`, are offered to every Tend
session (`access: "all"`), so an agent reads a pull request through
`actions.fixers.*` instead of pr-tools or raw `gh`. They live in `reads.ts` and
go through the station's own GitHub runner: the rate-limit budget, the retry
of timeouts and 5xx answers, and the one-at-a-time command service. None needs
a checkout or a working directory: `repo` is an optional `owner/name` among the
repositories the station manages, and defaults to Fixers' repository.

- `find` answers one row per pull request: number, title, state (`MERGED` is
  never shown as `CLOSED`), draft, base, head, head SHA, `ci` from the head
  commit's checks, the review decision, unresolved threads and `updatedAt`.
  It filters by author (`me` is the signed-in gh user), state, head, base and
  text through GitHub's search, and by commit through the commit's pulls.
- `view` reads the parts named in `include` (default body, checks, threads):
  checks one per row, failing first, with a summary computed from the head
  commit's checks the way `lib/github.ts` does (skipped never fails it);
  every review thread with its node id, each comment's database id and full
  body, outdated and resolved ones flagged; comments; reviews, `PENDING`
  included; timeline events; files with their line counts.
- `diff` answers per-file patches in pages of about 40 KB, or with `nameOnly`
  only the paths. A file too large for a page is split across pages with its
  `part`, and every file not on this page is named under `remaining`.
- `checkLogs` answers the tail of a check's log on the head commit, cut at its last
  error, 200 lines a page from the end; an external status, or a job with no
  log, answers `log: null` with the reason. (`logs` stays the sub-Worker
  log read.)

Nothing is cut silently. Every list answers `shown` and `total`; a partial one
also answers `next`, the exact input that reads the rest, and `more`, a line
saying so. Every refusal says what went wrong and what to do next, in plain
words: an unmanaged repository names the managed ones, an unknown pull request
points at `find`, a bad `include` lists the valid parts, an unknown check lists
the pull request's checks, a spent rate limit says when to retry, a timeout or
5xx says it is safe to retry, a signed-out gh says so. No stderr or stack
reaches the answer.

## Writing to pull requests from any session

The writes live in `writes.ts` beside the reads, with the same shape: `repo`
is optional and limited to the managed repositories, no working directory,
the station's runner and budget, and the same plain refusals (`github-calls.ts`
holds the mapping both use). Writes are never retried: a timeout says the
station cannot tell whether it changed, and to read the PR before trying
again. Each answers `done`, what changed, and `now`, the PR's state in brief.
Every write goes through Safety as the caller's own tool call.

- `edit` changes title, body, base or draft, only on the gh user's own PRs.
- `openBody` writes a PR's whole description to
  `<checkout>/.git/tend/pr-bodies/<owner>-<name>-<pr>.md` in the caller's
  checkout (found on the Workers, Fixers or Reviewers roster) and keeps the
  description it wrote; `saveBody` writes the edited file back whole and
  deletes it. `saveBody` refuses an empty file, one holding a cut read's
  `[Showing lines` notice, or one whose description changed on GitHub since
  `openBody` (it names the edit's file and GitHub's). `edit` refuses a body
  holding that notice and points at the pair: `view` answers can be cut, and
  passing one back to `edit` deleted the rest of #4385's and #4357's
  descriptions.
- `reply` posts a batch of thread replies by `threadId` or `commentId`, one
  result each. A fixer on the PR names each reply's `outcome` and the station
  writes its opening: `🌿 Fixed in abc1234:` (with `commit`), `🌿 No
  change:` or `☘️ Asked @brian:`; a fixer's reply without one is refused, and
  anyone else's is posted as written; `resolve` resolves or unresolves threads. While the gh user has
  a pending review on the PR, GitHub takes no single reply, so `reply` says so
  and names `reviewPr` with `pending: "submit"` or `"discard"`.
- `reviewPr` posts a review (approve, comment, request-changes, line comments)
  or submits or discards the pending one; approving or requesting changes on
  your own PR is refused as GitHub would. (`review` stays the press that
  starts the station's reviewer.)
- `comment`, `dismiss` (a message is required).
- `requestReview`: Brian chooses reviewers. His own press requests anyone; a
  session's request goes through when Brian already named exactly those
  logins on the PR, by his answer to the ladder's "Request review from …"
  question or by his reviewer rule, or when the session's own Safety reviewer
  finds his own words in that session's conversation naming them for the PR
  or a set that clearly holds it ("all packs are to be reviewed by tarun"),
  or when a decision Brian saved on the Safety page and still in force names,
  in one clause, the PR, each login and a review request ("#4102: silver-mole
  may request a review from domkm"); Fixers reads it through
  `actions.safety.decisions` as the calling session, and a clause that names
  a session counts only for that session. A mail, another agent's paraphrase or a guess does not count. Otherwise it
  is refused, and Fixers asks Brian itself on its lead's board:
  "Request review from X on #N?" with Yes and No, once per PR and set of
  logins (a repeat joins the open question). A session's refusals for the
  same logins within ten minutes share one question, re-asked to name every
  PR ("Request review from X, Y on #4107, #4101 and #4106?"). His answer
  counts for exactly the logins it names: a Yes for all asked, a name he adds
  ("and Alan too") when it is one person's login, display name or first name
  among the asked logins and the PRs' recent reviewers (a first name only
  when capitalized), less any after "not"; PRs he names narrow it to them,
  less any after "not". A No, or a refusal anywhere ("don't", "never", "not
  now", "later"), chooses none. The station messages each requesting session once ("Brian
  said yes to X on #N: call actions.fixers.requestReview again", or what he said
  instead, with any name that matched no one or several), and the retry goes
  through. Every answer, and every request the
  station makes itself, records whose choice it was ("Brian, in words to
  gilded-egret: …" with his words). A fix instruction that
  asks to request a reviewer still starts the fixer, with "Do not request
  reviewers; Brian chooses them." added.
- `merge` (default squash; `auto` turns auto-merge on or off), `closePr` and
  `reopen`, only on your own PRs. A gated PR's merge, or turning auto-merge
  on, is refused with the gate's name. (`close` stays the page's close, which asks
  first.)
- `attach` uploads nothing: GitHub has no supported upload outside its web
  page. It refuses with the steps instead, commit the image to the PR's branch
  and link it, and the markdown for each file. Paths must be relative to the
  caller's workspace.

## Leases, gates and lock keepers

One party pushes to a PR's branch: its lease holder, a session or this
station. `lib/pr-leases.ts` holds the tables, `leases.ts` the actions, and
`lease-io.ts` the files under `~/.local/state/tend/leases/`: `book.json`,
`keepers.json`, `pushes.json` (Safety's) and `feed/<project>.jsonl`.

- **Holder.** A Worker on a draft's branch holds it. Hand-off to PRs moves it
  to the station. When the holder exits, its leases go to its supervisor; with
  none, a draft is let go and a PR out of draft goes to the station. Safety refuses another session's push to the
  branch. A free lease (no holder) goes to the next writer.
- **The holder's lifecycle.** Workers stamps each lane's rest on its roster
  entry (`rested`: when the lane came to rest and its last words). A running
  holder keeps its leases. A resting holder of a PR out of draft hands it to
  its supervisor, or to the station, its last words in the feed. A returned background Worker's
  leases go to its supervisor. On a draft a resting holder keeps the lease,
  shown as "held by idle <name> since <time>"; after a day at rest it is woken
  once, and if it is still at rest half an hour later the lease goes to its
  supervisor, or to the station. An archived holder's leases go to its
  supervisor, or to the station. A lease given up this way goes free first
  when a session is asking for it, so code grants it to the asker. The
  supervisor hears where a dropped lease went and why.
- **Unpushed work.** A resting, returned or stopped holder whose checkout has
  commits on the PR's branch not on the PR's head on GitHub keeps the lease
  (`lease-io.ts` counts them with `git rev-list` against that head in its
  checkout, fetching the head read-only when the checkout lacks it). A
  checkout that is only behind holds nothing unpushed, and one git cannot
  compare is never counted as unpushed; `leases` says which it is. Archive, hand-off, release
  and settle still move it. After 12 hours (`UNPUSHED_KEEP_MS`) its supervisor
  is asked once to keep it or let it go (`releaseLease`, which a supervisor
  may press for its stopped or resting Worker); with no supervisor the PRs
  lead is asked for Brian. Until then the lease stays, so no fixer starts.
- **Declining.** A holder asked for a write may refuse it with
  `declineLease { pr, verb, why }`. The decline is recorded on the lease at its
  current head (`declined: [{ verb, why, by, at, head }]`) and nothing is mailed
  back. Until the head moves, that write is refused as `LeaseDeclined` without
  asking again, whoever holds the lease next, and the reason shows on the PR's
  row. Every path that marks a draft ready (the self-review settlement, the
  answered findings, the ladder's mark-ready, the rebased undraft) settles a
  lease refusal for that head for good: the PR stays a draft, even once the
  holder lets the lease go, until the holder or Brian marks it ready or a new
  head's own self-review does.
- **Reading and reassigning.** `leases` lists every lease with its holder's
  state (running, resting, returned, archived, stopped, the station, or free)
  and since when it has been idle. `reassignLease { pr, to }` gives a lease to
  a session standing now, or to the station with `to: "fixers"`; it is Brian's
  press (the desk's "Give lease to…"), which the Fixers lead makes on his word.
  The old holder and the new one hear it. A reassign to `fixers` marks the lease
  `hold: { by: "brian", at }`: while it stands, no pass grants it to an asker;
  `askLease` records the ask, answers that it waits for the lead or Brian, and
  the lead hears each new ask once. The lead's `releaseLease` or
  `delegateLease`, or Brian's next reassign, ends the hold, and the oldest
  asker gets it. A lease that reaches the station any other way carries no
  hold. `leases` shows it as `held: "held for the fixers station by Brian since
  HH:MM"`.
- **Grants.** The lead's `releaseLease` that hands a lease to an asker, and
  Brian's reassign to a session, mark it `hold: { by: "lead" | "brian", at }`
  on that session: a grant. No pass, hand-back or hand-off takes it back while
  it stands, even when the PR is in the station's hands. It ends when the
  session lets go, stops or is archived, or pushes the branch: its push hands
  the lease back to the station. A commits-only session pushes a granted branch
  itself, but only a fast-forward, with no force, `+` refspec or other GitHub
  write in the same command. `leases` shows it as `held: "granted to <holder>
  by the fixers lead since HH:MM"`.
- **Station writes.** Rebase, squash, draft, ready and auto-merge go through
  `leaseGuarded`. On a lease another holds, the station mails the holder
  instead of writing, unless the holder delegated that verb or Brian pressed
  it. Every write, and every head move, is fed; a move no one recorded is fed
  as `unattributed`, and the holder hears of it.
- **Gates** (`lib/pr-gates.ts`). `setGate` waits for a file under the Workers
  state directory or a check passing. While a gate is open, the PR stays a
  draft with auto-merge off, any drift is put back and fed, and merge is
  refused. The gate lifts when its condition is met, or when Brian presses
  `liftGate`.
- **Merge rules** (`lib/merge-rules.ts`, `merge-rules.ts`). `mergeRules`
  sets what must hold before a PR merges, kept on its lease: `after: #<pr>`,
  `preview`, `testRecord` and `approvals: <n>` (the last three at the current
  head, so a new head unmeets them; `ruleMet` records a preview or test
  record with its comment link) and `note: <text>`, which only Brian clears.
  Rules are Tend's own: every pass judges them and shows them on the PR's desk
  and row, and it writes no status or banner on GitHub. Each draft or ready
  it writes for the rules leaves one plain note on the PR (`tend:merge-rules`
  marker, so a repeated pass posts it once): the unmet rules with what each
  waits on, who set them and when, and what releases it; or that every rule
  holds and the PR is back to ready. Setting rules leaves one note too: what
  was added, cleared or replaced, by whom, and what the PR now waits on.
  Auto-merge on and off post nothing, and a note that fails to post is logged
  and leaves the write standing. No CI job or merge gate reads them. It turns
  auto-merge off and keeps the PR a draft while any rule is unmet, approved or
  not, because a draft is what stops GitHub's own merge button. It marks the
  PR ready and queues it again once every rule holds, unless Brian's Draft or
  auto-merge-off press holds it: then it waits for his press. Merge, auto-merge and
  ready are refused with the unmet rules named, for Brian's press too. While a
  rule is unmet the station starts no self-review, asks no reviewer by rule,
  and neither marks the PR ready nor queues it itself.
- **Asking** (`lib/pr-keeper.ts`). `askLease` on an unheld lease is granted by
  code. On a held one, the holder hears the why, and the project's lock keeper
  is woken once per contest. When the holder lets go or exits, code grants the
  lease to the first open ask.
- **The lock keeper.** One resting `pi` session per project, on the guided
  model (`DEFAULT_CHEAP_MODEL` when none is set). It is spawned the first time
  a lease in its project is contested, and found again by `keepers.json`. It
  works in an empty directory of its own (`lock-keepers/<project>`), away from
  the lease files. Its only grant is `decideLease`: `grant` to an asker, or
  `deny`, always with a reason that everyone involved reads. Its mail quotes
  what each asker wrote as data. Brian may decide too, and only he may
  `transfer` a lease to a session that did not ask. When a contest settles
  before it rules (the holder lets go, or code grants a freed lease), the
  keeper is told "#N is settled" in the contest's thread; a late ruling on a
  settled contest answers `settled: true` and moves nothing.
- **Restacks** (`lib/pr-restacks.ts`). When a PR's head moves, the session
  holding each PR directly on its branch is told to rebase its own PR. That
  restack moves its head in turn, which tells the next PR up, so a stack
  restacks bottom-up and no one touches a PR they do not hold.

## Settings

`PRS_DEV_LOGIN`, `PRS_REPOSITORY` (owner/name), `PRS_WORKSPACE_REPO`,
`PRS_REVIEW_BOT` (default `coderabbitai`), `PRS_CAPACITY` (workers at once,
default 30), `PRS_SELF_REVIEW_MODEL` and `PRS_SELF_REVIEW_THINKING_LEVEL` (the
self-reviewer's route; unset is the
profile's own main model and default thinking). The two switches live in
`prs.json`, set from the page's header:
two rails, each named by the lane's glyph and its word in the eyebrow voice
(the Review eye, the Fix bolt — `REVIEW` · `FIX`, no pill, no wash), then
off · on as one choice (R11).

## Tests

The tests speak a world (`testing/world.ts`): what GitHub says about a PR,
what Tend remembers, what Brian sees, what happened out in the world. Two
adapters know the implementation — `testing/board.ts` (world → rows) and
`testing/tend.ts` (world → a running store with fake seams). `page.test.ts`
is the situation table, `presses.test.ts` what a press does, `ticks.test.ts`
what the station does on its own, `briefs.test.ts` what a worker is told,
`report.test.ts` what a report must carry, `tend.view.test.tsx` the page and
the desk.

Cmd K searches all PRs on the current board (`presentation.ts`,
`pr-filters.ts`): each PR is listed once, rows match on their own words —
author, repository, title, headline, project — never on category words, and
**Filters** is kit's filter library through `pr-filter-adapter.ts`: it
combines authors, plates, projects and PR numbers with a text query over each
PR's fields, kept in the daemon's filter store (`project=` on the filter
desk's key).
