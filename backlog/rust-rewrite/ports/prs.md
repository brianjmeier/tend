# Port: Pull Requests into Gardens

Design only. `B/` is `examples/stations/brian/`, `P/` is `B/stations/prs/`.
Known-issues groups are cited as KI-n. Every drop below is a proposal to
Brian, not a ruling.

## Are they scarves?

In the model (README "The model"), every part is a tool, a rule worn by a
Tendy, or Tend itself. Judgment goes to **agent Tendies** wearing the base
scarves Reviewer, Fixer, Scout and Builder, in the garden that holds the PR.
Fixing has its own scarf, as in the TS split into Fixers and Reviewers (Brian,
2026-11-03: "On things like PR Reviews there will a scarf for fixers, one for
reviewers."). This replaces his 2026-10-28 "Fixing is just the skill, no need
for a particular scarf".
Rules go to two **code Tendies**: the **GitHub** Tendy in Home, which owns
everything shared across gardens, and a **Lander** in each garden that holds
PRs, which wears that garden's PR rules. **PRs adds one agent scarf, the Fixer.**

| Part | Who wears it, where | Why |
|---|---|---|
| Reviewing a PR (others', re-review, self-review): findings, verdict, land or hold | **Agent Tendy, Reviewer scarf**, in the PR's garden | Reading a diff and deciding whether it is right is judgment. |
| Fixing what a PR owes (feedback, red CI, conflicts) | **Agent Tendy, Fixer scarf**, in the PR's garden; the Lander hands it each owed review set | Writing the change is judgment. *What* is owed is the Lander's rule. |
| Acting on self-review findings | **Agent Tendy, Builder scarf** (the author), in the PR's garden | It is the author's own work to revise. |
| Was a queue ejection flaky? What follow-ups does an approval ask for? Does a stray comment ask for work? | **Agent Tendy, Scout scarf**, started by a Lander rule | Read-only judgment that hands back. The Lander acts on the answer. Stray-comment triage was a cheap-model call with no session; a code Tendy never calls a model, so it becomes a Scout ask. |
| GitHub read, caught-up rule, GraphQL budget, per-item read failures | **GitHub code Tendy**, Home | No judgment. One reader, because the budget is per user. |
| Every PR verb (find, diff, logs, reply, review, merge, request review…) | **Tools** in the shared library, on the scarves that pick them; calls are served by the GitHub Tendy | Mechanics. The budget is the GitHub Tendy's state, so every call crosses through Home. Scoping is read from owner state (KI-5). |
| Restacks, claims, progress comments | **GitHub code Tendy**, Home | Protocol shared across gardens and with outside agents. |
| Leases, the lease book, the lock keeper | **Proposed drop** | Each PR lives in one garden, so one project's work is no longer spread across stations (decision 8). |
| Placing a PR into a garden | **GitHub code Tendy**, Home | It crosses gardens, so it goes through Home (Q7). |
| What a PR owes, lane eligibility, gates, the ADR gate, stacked drafts staying drafts, promotion, rebase, requeue, restoring auto merge, the bot nudge, re-requests, review by rule, the review window, held approvals, working hours | **Lander code Tendy**, in each garden that holds PRs | All rules, run on the garden's PRs. Brian's rulings are Home's settings; a garden changes only what differs. |
| Landing and babysitting | **Lander code Tendy** | Nothing in it needs judgment except the flaky call (Scout). |
| The unblock ladder's rungs | **Lander code Tendy**; the last rung goes to the Home Tendy | A fixed order of tries. |
| The autonomy rail (Auto off/on) | A **setting** of the garden's rules, per column | It is a switch, not a decision. |
| One agent per ticket × step, hand-off starts the next step | **Shared-library rules** each garden picks, worn by its Lander | The same for every garden, so written once. |
| Stalled (15 min silent) | **Tend**: a state every Tendy has | The same states for agent and code Tendies. |
| Hand-off to a role | **A tool every Tendy has**; who gets it is the garden's rule | Agents never route their own work. |
| Grouped stall asks, station trouble, presses made for Brian | **Home Tendy** (agent, Home) | Cross-garden oversight. |
| prs-lead, the lock-keeper session, babysitter and reviewer *stations* | **Gone** | Their jobs split into the rows above. |

## 0. What PRs does today

One store over one GitHub query, run on a 30 s tick. GitHub is the memory: what
a PR needs is read off its facts each tick. Tend remembers only what GitHub
cannot tell (`P/README.md`, "Pull Requests").

| Mechanism | Where | What it does |
|---|---|---|
| The read | `P/facts.ts:110` (`PULLS_QUERY`), `P/store.ts` | Reads every open PR with CI, conflicts, change requests split by head, threads, the queue and claims. Reads every 60 → 120 → 240 s while nothing changes. |
| Caught up | `P/rules.ts` (`isCaughtUp`), README "The snapshot lags" | Every act on GitHub is stamped at `io.github`. A lane waits until a read that began after the act. This rule is why the bot was no longer asked eight times. |
| GraphQL budget | `B/lib/github-budget.ts:24,123`, `P/io.ts:42` | One gate across every `gh` call. It rests until `Retry-After`, else 5 min doubling to 30. |
| Lanes | `P/lanes.ts:486` | `fix · revise · review · self-review · verdict · followups · rebase · requeue · nudge · rerequest · held-reply · cleanup`, each a list of named rules (`P/rules.ts`), run in order within `capacity` (`B/lib/lanes/store.ts:1050`). |
| **Review** | `P/lanes.ts:400`, `P/briefs.ts:189,202` | Someone else's PR, CI green, asked of me, unclaimed. The station posts a claim, then a Reviewer works it with `reviewBrief`. A moved head under a held draft gets `rereviewBrief`. |
| **Fix** | `P/lanes.ts:292`, `P/obligations.ts:53`, `P/briefs.ts:121` | My PR owes a fix: conflict, red CI, a change request at this head, a thread, a P1/P2 bot finding, or a stray comment the cheap model did not clear (`P/comment-triage.ts:41`). Each item is keyed by GitHub's own id (`change:<review>`, `thread:…`, `ci:<head>`). An ADR fix is committed and held for **Push**. |
| **Self-review** | `P/lanes.ts:409`, `P/briefs.ts:224` | Internal, once per PR when it opens and once after each hand-back. A fresh conversation each round, plus a delegated `/simplify` and leanness sub-pass. An approval marks a draft ready, but a stacked draft stays a draft. Findings go back to the authoring Worker through the revise lane (`P/lanes.ts:310`, `B/lib/revise-requests.ts`). The fixer never sees them. |
| Landing judgment | `B/lib/landing-judgment.ts:2,17` | One prompt for every lane. The worker files `land` or a hold with `why` and `heldFor` (seven reasons). A hold is drawn on its board before it is filed. |
| Review routes | `P/lanes.ts:213,253,260` | `onGitHub` for others' PRs: claim, post as filed, or hold as a draft for Post. `inTend` for my drafts: nothing posted, and a `land` marks the draft ready. |
| **Babysit / land** | `P/lanes.ts:327–398,437,473` | Covers the merge-queue ejection verdict (flaky or real, a model reads it), the flake ticket, `rebase` (GitHub's update-branch), `requeue`, restoring auto merge Tend dropped, the review-bot nudge (30 min, retries, `resolve`) and re-requesting stale change-requesters. |
| Approval follow-ups | `P/lanes.ts:352`, `P/briefs.ts:103` | A model reads outside approvals for follow-up work. The station files Backlog tickets. |
| Autonomy rail | `P/region.tsx:42`; switches on lanes (`P/lanes.ts:294,402,411`) | `Auto-review` (switch `reviewing`) and `Auto-fix` (switch `fixing`, which also covers self-review, verdict and follow-ups), each `off`/`on`. A press is `on` for one PR. The switch says whether a lane *starts*, never what it may finish. |
| Reviewer rule | `P/reviewer-rule.ts:29`, `P/ladder.ts:55` | At most one rule: logins, optionally limited to a project. The station requests those reviewers on my ready, green, unasked PRs, once per head. |
| Review bot, held approvals, review window | `B/lib/prs-settings.ts:7–40`, `P/lanes.ts:201`, `P/progress.ts:51` | Which bot reviews (`reviewBot`), whose approvals from our public review are held for Post (`holdApprovalsFrom`), and how many working hours (24) a requested review may wait before it counts as stalled. |
| Claims | `P/facts.ts:353`, README "Review claims" | A marker comment names one head and decays after 24 h. A review at that head closes it, and a give-up closes it too. It is shared with an outside review agent. |
| Progress comments, voice | `P/run-comment.ts:6`, `P/report-progress.md` | One comment per run, edited in place at most every 30 s, in Tend's leaf voice. |
| Leases, gates, keepers, restacks | `B/lib/pr-leases.ts:8,19`, `P/leases.ts:63`, `B/lib/pr-gates.ts:21,37`, `B/lib/pr-keeper.ts:38,67`, `B/lib/pr-restacks.ts:11` | One pusher per PR branch. Station writes go through `leaseGuarded`. A gate keeps a PR in draft until a file or a check exists. A contested lease wakes a per-project lock-keeper `pi` session. Restacks are told bottom-up. |
| Stacked drafts | `P/lanes.ts:249,575` | A child stays a draft until its parent merges. Then it is rebased onto main and promoted. |
| Merge queue | `P/facts.ts:57,73,119` | Queue position, ejections (`drop:<event>`) and manual removal. |
| Conflict notes | `P/strip.tsx:49`, `P/obligations.ts:53` | Only the conflict with the base is code (a fix obligation and a pill). Cross-PR conflict notes are agent practice: show the conflict, never decide it. |
| Stall reaper | `B/lib/lanes/memory.ts:281–286`, `B/lib/lanes/store.ts:756` | 20 min silent or 2 h old counts as stalled: the turn is aborted and the conversation kept. Three retries, then the PR goes back to Brian. An unretriable error pauses claims for an hour (`P/store.ts:38`). |
| Progress and unblock ladder | `P/progress.ts:99`, `P/ladder.ts:47–56,282` | Each of my PRs is moving, waiting with a deadline, asking, landing, parked, or stalled. A PR stalled for a whole pass climbs the ladder: retry, mark ready, start self-review, skip the bot, start a fixer, request review by rule, then ask Brian. The ask is one question per reason, on the lead's board. |
| prs-lead | `P/lead.ts:18–56,85`, `B/lib/lead.ts`, `B/lib/lead-watch.ts:108` | A standing conversation with `overview`, `explain`, `watchPrs`, presses made for Brian, and the triage of station-trouble mail (`P/store.ts:988`). |
| Page | `P/page.ts`, `B/lib/inbox.ts`, `B/lib/published-prs.ts` | Three tiers (Needs you, Running, Idle), filed under each row's Linear project. Rows are published for Backlog's desk. |
| `pr-reviewers`, `pr-babysitters` | `examples/stations/pr-*/README.md` | Simple example stations: a press starts a reviewer or a babysitter. |

## 1. Which gardens

**Recommendation: one place for each PR, chosen by what it serves.** Two
standing gardens and the feature gardens:

- **A feature garden owns the PRs its tickets build.** In "Billing rewrite",
  PR #418 is the "Retry webhook deliveries" row, not a row somewhere else. The
  design already draws it that way (screen 2: "BIL-31 · PR #418", with Fix and
  Shipped columns). Brian sees the work and its PR in one place, and the
  garden's end condition ("live for all plans") includes landing.
- **Reviews** is standing and has no end. It holds PRs others ask me to
  review. Design screen 1 already shows it. Its purpose is to answer review
  requests, and its owner is Brian as reviewer.
- **My PRs** is standing and has no end. It holds my open PRs that no feature
  garden claims, such as a hand-made PR, a flake fix or a one-off. It is the
  catch-all, so no PR goes unwatched (KI-17: every PR moves or asks).

Rejected:
- **One garden per repo.** A repo is a setting, not a purpose.
- **One garden per PR or per stack.** Gardens are Brian-made, so this would
  add one manual create per PR. A stack is a grouping inside a board (rows
  nest under their root, as `page.ts` nests them today).
- **A "Landing" garden.** Landing is the last step of a row, not an area of
  work. Splitting it out would move a PR between gardens, and its holder with
  it.

**One GitHub Tendy in Home.** The query, the caught-up rule, the budget, the
restacks, the claims and the progress comments are held by **one** code
Tendy in Home, as Pantry is (`ports/pantry.md` §1). The GraphQL
budget is per user, so three gardens must not run three readers. A garden's
Lander reads its PRs from the GitHub Tendy through a typed read served by
Home, and never parses its files (KI-B). The GitHub Tendy places a PR by its
ticket: the ticket key in its branch, else the ticket whose builder opened it
(today's `stampTickets`), mapped to the garden that holds that ticket. A PR
with no garden's ticket goes to My PRs. Others' PRs go to Reviews.

## 2. Plan board rows and columns

| Garden | Row | Columns (steps) | Rows come from |
|---|---|---|---|
| Feature | a ticket | Spec · Spec review · Build · **Self-review · Review · Land** | Linear (the garden's tickets). The PR attaches when Build opens it. |
| My PRs | a PR | Build · Self-review · Review · Land | GitHub: my open PRs that no garden claims |
| Reviews | a PR | Review · Re-review · Done | GitHub: requests to me and `@me re-review` asks (`P/lanes.ts:400`) |

**Proposal to Brian:** split the design's "PR review" into **Self-review**
(our Reviewer, internal, with a face) and **Review** (outside reviewers and
the bot, with no face). Then replace "Shipped" with **Land**. Self-review has
a holder. Outside review is a wait with a window. Land is code. One column
would mix all three.

Cells are drawn by the garden's Lander from today's `progressOf` classes
(`P/progress.ts:99`) as `WorkState` words:
- **Fix** shows `round 3 · <face>`.
- **Review** shows `waits on a reviewer · 6 of 24 h` (a TimeLeft bar), `asked by rule`, or `bot nudged`.
- **Land** shows `ready · Auto merge`, `queued #2`, `lands after #421`, `ejected · reading`, or `merged Mon`.

Fix and Review alternate: the row goes back to Fix on new feedback, and the
round count rises. Any gate is shown in the Land cell as a word (`gated · until
spec filed`).

```
 Home › Billing rewrite                                      4 asks   Tue 10:42
 ────────────────────────────────────────────────────────────────────────────────
 Ticket                     Build     Self-review  Fix          Review              Land
                                      Auto ●on     Auto ●on     (outside)           (code)
 Retry webhook deliveries   done      2 rounds     round 3      ·                   ·
  BIL-31 · PR #418                                 (◉ tidal-wren
                                                    fixing)
 Proration on plan change   done      (◉ quiet-    ·            ·                   ·
  BIL-33 · PR #421                     heron reading)
 Invoice PDF layout         done      done         1 round      approved            queued #2
  BIL-29 · PR #402                                                                  ▸ Auto merge on
 Tax rounding follow-up     done      done         ·            waits on reviewer   ·
  BIL-36 · PR #430                                              ▬▬▬▬▬▭▭ 6 of 24 h
  └ stacked: BIL-37 · #431  done      done         ·            ·                   lands after #430
 CSV export decision        asked you ·            ·            ·                   ·
 Dunning emails             silent 18m ·           ·            ·                   ·
                            Tendy restarting
 ────────────────────────────────────────────────────────────────────────────────
 Off rows show "next · Start" in the waiting cell.   Garden settings: Auto-review off ·
 Reviewer rule: a teammate, ready green PRs · Bot: review bot · Hold approvals: 1 author
```

## 3. What each scarf does

| Scarf | PR work | Brief carries over from today |
|---|---|---|
| **Reviewer** | Reviews others' PRs, re-reviews, and runs self-review (a fresh holder each round; the plan board's "one agent per cell" makes this automatic). | `reviewBrief`/`rereviewBrief`/`selfReviewBrief` (`P/briefs.ts:189–224`): the landing judgment and `heldFor`; the verdict is APPROVE or REQUEST_CHANGES, never COMMENT; the held-explanation board sections; ask-shape bounds (`P/ask-shape.ts`); `REVIEW_STEPS` progress; "a person reads it first"; the delegated `/simplify` and leanness pass for self-review. **Removed:** claim and post mechanics, which are code. |
| **Scout** | The two read-only judgments in landing: whether a queue ejection was flaky (`verdictBrief`, `P/briefs.ts:91`), and what follow-ups an approval asks for (`followupsBrief`, `P/briefs.ts:103`). | Both never commit, push or file. The Scout "hands to the asker", and the Lander acts on the answer. |
| **Fixer** | Every fix a PR owes: review findings, red CI, conflicts and a refused rebase. The Lander hands it each owed review set, as TS's fixers take them today. | `fixBrief` (`P/briefs.ts:121`): the owed items named by GitHub id; an ADR fix as `ready`, not pushed; landing = pushing; one progress step per plan item. Brian's words ride as his own turn, once per session. |
| **Builder** | Owns the author side: writing the change, and acting on its self-review findings, which come back to it as TS's revise lane sends them. | `revise` brief. |

**Landing and babysitting get no agent scarf.** Today the only judgments in
them are the flaky verdict and the follow-ups (Scout). Everything else is the
Lander's code-only scarf: rebase, requeue, restoring auto merge, the nudge,
re-requests, review by rule, the gates and promoting a stacked child. The pr-babysitters "Babysit" press
becomes "the row's Fix and Land columns are on".

## 4. Which Tendy wears each rule

| Rule today | Becomes |
|---|---|
| The read, caught up, budget, per-item read failures (KI-21, KI-B) | **GitHub code Tendy** (Home) |
| Restacks, claims, progress comments | **GitHub code Tendy** (Home). |
| Leases and the lease book (`B/lib/pr-leases.ts`, `P/leases.ts`, `leaseGuarded`) | **Proposed drop** (decision 8). |
| Lanes' rules: what is owed, eligibility, the ADR gate, gates, stack promotion, the queue, dropped auto merge, the nudge, re-requests, review by rule, the review window, held approvals, working hours | **Lander code Tendy** (each garden that holds PRs), using PR verbs served by the GitHub Tendy. Brian's rulings are Home's settings, which every garden starts with, tested as a set (KI-18). |
| Triage of stray comments (today a cheap-model call, no session) | **Scout agent Tendy**, started by a Lander rule. A code Tendy never calls a model. |
| One agent per ticket × step; hand-off starts the next step | **Shared-library rules** the garden picks, worn by its Lander. They replace the lanes' `isBusy`/`isNotClaimedByAnother` for our own agents. External claims stay with the GitHub Tendy. |
| Stall: abort, retry ×3, give back | **Tend** marks a Tendy stalled (one rule for every Tendy; see 6). Abort, retry ×3 and give back are the **Lander's** rule. |
| The unblock ladder's rungs | **Lander code Tendy**. The final rung, "ask Brian", goes to the **Home Tendy**. |
| Grouped stall question, station-trouble triage, `inspectPr` diagnosis | **Home Tendy**. The design already says "a stall goes to Tendy first". |
| Contested lease (`decideLease`, the lock-keeper session) | **Proposed drop** with the leases (decision 8). |
| Land or hold, findings, fix content, flaky or not, follow-ups | **Agent Tendies** (Reviewer, Fixer, Builder, Scout) |
| Cross-PR conflict notes | Reviewer judgment, under the "show, never decide" rule |

**prs-lead's jobs, named owners:**
- **overview / explain** → the plan board itself. `explain`'s "which switch or
  press starts it" becomes the cell's word ("next · Start", "Auto off").
  Tendy reads the same draw.
- **watchPrs** → the Lander. Waiting on "CI green at head" or "bot approved
  at head" is a cell condition the board already tracks. The Home Tendy may
  arm a one-off watch through the GitHub Tendy.
- **Presses for Brian (policed)** → Home Tendy, with today's rule: "a press is
  done only when its answer says so" (`P/lead.ts:48`, KI-3).
- **Follow-up work in Backlog** → rows in the owning garden. Tendy merges
  duplicates (design screen 2).

## 5. The autonomy rail on the plan board

The plan board starts the next step when one hands off. The rail decides
whether that start is automatic. **Recommendation:** the rail becomes an
**Auto off/on switch on each step column of a garden**, shown in the column
header, keeping Brian's two words:
- Self-review and Fix inherit today's `Auto-fix`. Review in the Reviews garden
  inherits `Auto-review`.
- **Off:** the hand-off is recorded. The next cell shows `next · Start`, and
  nothing starts.
- **On:** the board starts it.
- A **Start** press is "on for this row once", as a press is today.
- Land is the Lander's and has no switch. Brian's own Auto merge press stays on the
  row, beside Draft. Nothing in Tend turns auto merge on except restoring what
  Tend itself dropped.
- The switch still never limits what a step may *finish*. The landing judgment
  does that.

Code-only columns (Land, the waits in Review) have no switch, because no agent
Tendy starts there.

## 6. What gets simpler

Proposed drops:
- **prs-lead** and its watch, overview, talk-back and slot (`P/lead.ts`,
  `B/lib/lead*.ts`), already ruled out (Lead scarf dropped). Tendy and the
  board cover them.
- **The three-tier page and project filing** (`P/page.ts`, `B/lib/inbox.ts`,
  `B/lib/published-prs.ts`, the sidebar filing). The garden *is* the project
  filing, and the grid replaces the tiers.
- **Cross-station requests:**
  - revise requests and the Lead-Worker binding (`B/lib/revise-requests.ts`) are dropped: the Reviewer messages the row's Fixer directly, and nothing moves a worker or a session to PRs, because the garden is the boundary;
  - flake and follow-up `file-and-spec` requests to Backlog become rows in a garden.
- **The two-conversations-per-side bookkeeping** (`wokenOnItsSide`,
  `keepsConversations`). A cell's holder is the conversation, and the next
  round of the same step wakes it.
- **Leases, the lease book and the lock-keeper session per project** (`B/lib/pr-leases.ts`, `P/leases.ts`, `B/lib/pr-keeper.ts`). Each PR lives in one garden (decision 8).
- **The `pr-reviewers` and `pr-babysitters` example stations**, superseded by
  the Reviews garden and the Fix/Land columns.
- **The ladder's own question machinery** (`P/ladder.ts:282`, replacing earlier
  questions). It becomes one Tendy ask, deduplicated per PR and reason (KI-20).

Must stay:
- the single query and its caught-up rule;
- the budget;
- obligations keyed by GitHub id;
- the claims protocol, which outside agents rely on;
- the progress comment and the voice;
- gates as locks (KI-16);
- the progress invariant as the main property test (KI-17);
- every PR verb (KI-19);
- the ADR Push approval;
- held approvals, the review window, review by rule and working hours (KI-18);
- the queue verdict and requeue;
- restoring dropped auto merge;
- stacked drafts staying drafts;
- park-on-a-condition outside the worker's reach (KI-15);
- the last-read cache, so a restart still draws.

## 7. What the daemon and wire need

| Need | For |
|---|---|
| Gardens: create, settings, end condition (`gardens.configure`) | the column rails, reviewer rule, bot, held approvals, window |
| A scarf on a session, plus a hand-off-to-role tool every Tendy has, resolved by the garden's rules | Reviewer/Fixer/Builder/Scout hand-offs, where the agent never names who gets the work |
| A cell claim (one holder per ticket × step), released in the same transition as settle | one holder per cell, freed the moment its step settles, so the next step can start (KI-16) |
| `Stalled` and `Waits{for_step}` on the wire, with one stall rule for every Tendy | the cell words and Tendy's restart |
| A read-only "handed to …" session state | the Done face ("handed to review") |
| Code Tendies, and a typed read from a Home Tendy that any garden calls through Home | the GitHub Tendy and its budget |
| `Grid` with `Face`, `TimeLeft` and `Press` (`actions.invoke`) entries | Start, Push it, Post, Auto merge, Lift gate, Retry |
| Tendy on main, able to raise an ask for a garden | the final ladder rung, station trouble |
| `answerBy` on asks | the review-window and ladder asks (D9) |
| A Linear ticket source per garden, plus a ticket → garden index | placing a PR in its garden |

## 8. Decisions for Brian

**Brian 2026-10-28: every decision still open below is decided as recommended.**

1. **The split.** Feature gardens own their PRs, plus standing **Reviews** and
   **My PRs** gardens. *Recommend: yes.*
2. **One GitHub Tendy** (code) in Home, rather than a store per garden.
   **Decided by the model (Brian 2026-10-28).** It holds the budget, PR verbs
   and placing PRs into gardens.
3. **Columns.** Split "PR review" into Self-review (agent) and Review
   (outside wait), and rename Shipped to Land. *Recommend: split.*
4. **The rail** as Auto off/on per step column, per garden, defaulting to
   today's switches. *Recommend: yes.*
5. **The Lander is a code Tendy**, one per garden that holds PRs, wearing a
   code-only scarf with that garden's PR rules. No Lander or Babysitter agent
   scarf. The flaky verdict, the follow-ups read and stray-comment triage go to
   Scout. **Decided by the model (Brian 2026-10-28)**, except stray-comment
   triage moving from a cheap-model call to a Scout, which is a proposal.
6. **The stall rule.** The design says 15 min. PRs uses 20 min plus a 2 h
   ceiling (`B/lib/lanes/memory.ts:281`). *Recommend: one rule for every Tendy
   at 15 min, keeping the 2 h ceiling.* The ladder rungs stay the Lander's, and
   the last rung goes to the Home Tendy.
7. **Review findings.** PR review findings go to a Fixer, and self-review
   findings to the authoring Builder, as in TS today. **Decided (Brian
   2026-11-03):** "On things like PR Reviews there will a scarf for fixers,
   one for reviewers." This replaces the 2026-10-28 "no Fixer scarf: fixing is
   a skill". **Still decided (Brian 2026-10-28):** plain agent-to-agent
   messages inside the garden. No "move the worker" or "move to PRs" steps: a
   garden is the boundary.
8. **Drop leases?** PR leases, the lease book, the lock keeper and Safety's
   lease check exist because one project's work is spread across many
   stations. Each PR now lives in one garden, so none replaces them.
   *Recommend: yes.*
9. **Flake and follow-up tickets** become rows. Flakes go to the garden named
   by a "flaky tickets go to" setting (today a Linear team and project), and
   follow-ups go to the PR's own garden. *Recommend: yes.*
10. **Retire the `pr-reviewers` and `pr-babysitters` examples.**
    *Recommend: yes, once the Reviews garden ships.*
