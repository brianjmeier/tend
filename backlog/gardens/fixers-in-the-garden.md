# Fixers in the garden

A study for later thinking, written 2026-11-13. Nothing here is built or planned.
It asks why the Lead Worker ended up doing Fixers' job by hand, and what a garden
needs so that does not happen again.

## Summary

1. The Lead Worker did rebuild Fixers by hand: a 30-second PR watch, an hourly beat, one standing owner per front that runs every fix round, and a trail of decisions. Fixers' own switch (`fixing`) was off the whole time.
2. The evidence for "no context" is real but indirect. The lead never says it avoids Fixers for that reason; it says the switch is off. The moments where Fixers acted alone are what show the missing context.
3. The sharpest moment: Brian handed babysitting back to Fixers on 13 Nov, and within ten minutes the lead cancelled three things Fixers had queued, each for a reason only the lead knew.
4. Most of Fixers is worth keeping as what a role gives a Tendy. What goes away is the plumbing that moves a PR, its words and its lease from one station to another.
5. On this branch a Tendy can already change role and keep its conversation, board and parent. Four things are missing: a garden that holds both roles, a change into Fixers for a Tendy on Claude Code, automations that follow the role, and a rule for who triggers the change.

## How this was read

- **The session.** `sess-d6f9f3d6-248a` is the Lead Worker on the devbox (callsign sandy-bear, role Workers, machine `dev-brian`). I read it through the installed `tend` CLI on the Mac (`/Applications/Tend.app/Contents/MacOS/tend`), which asks the Mac's daemon, which routes to the devbox. Calls used, all reads: `tend sessions`, `tend board`, `tend call sessions.transcript` (newest page, then `read: "older"` with each page's cursor, 65 pages), `actions.workers.listMonitors`, `actions.safety.decisions`, `actions.fixers.overview`. Nothing on the devbox was opened directly.
- **What the transcript holds.** 6,098 entries from 11 Nov 09:54 UTC to 13 Nov 14:49 UTC. Earlier turns were compacted away, so anything before 11 Nov is out of reach by this route.
- **The saved decisions.** They are the Safety role's saved decisions on the devbox: 38 in force, each with its text, expiry and scope. The lead's board names them by id (`dec-…`), and the lead proposes them with `actions.safety.proposeDecision`. I read all 38.
- **Also read.** The lead's console board (its "Decided while you were away" log and "What happened" log), every monitor the Workers role holds on the devbox, the station code under `examples/stations/brian/`, and the garden code on this branch.
- **Not read.** Moneta: its tools were not available in this session. The Fixers workers' own transcripts: I read only the lead's side and the mail it received. `backlog/decisions.md` and `docs/decisions.md` are build logs and say nothing on this.

## How "Fixers automation off" is set

- Fixers has one switch, `fixing` (`lib/pr-station/memory.ts:103`). It is saved in the role's state file and reads `on` only when the file says `on`. It is changed by the action `actions.fixers.fixing`, described as "Whether fixing starts on its own for pull requests of mine".
- The live board snapshot shows `fixing: off` for Fixers and `reviewing: on` for Reviewers. Both run on `dev-brian`.
- Off stops five lanes from starting by themselves: fix, second pass, self-review, the merge-queue verdict and follow-ups (`switch: "fixing"` in `lanes.ts` and `second-pass.ts`).
- Off does not stop: a press on one PR, the hand-back of findings to Workers, stack rebases, re-queueing, nudges, re-requests, cleanup, the GitHub read, the rows, leases, watches, or the Fixers lead. The README says it plainly: "The switch says whether a lane starts, never what its worker may finish".
- Self-reviews still ran on PRs handed to Fixers while the switch was off. Inferred: a hand-over counts as a press for that PR.
- Not found: why the switch was turned off. The lead only says it has been off "since 11 Nov".

## A. What the lead rebuilt by hand

| What the lead runs | Where it shows | The Fixers feature it repeats |
|---|---|---|
| A check named `console-prs`, about every 30 seconds: lists Brian's open PRs with head, review decision, mergeable and draft, and mails the lead on any change. 6,443 runs since 9 Nov. | `listMonitors` | The one GitHub read per pass, and the PR watches (new head, CI green at the head, bot approved at the head). |
| A timer named `lead-hourly`, every 60 minutes: "check every front PR once via owners, route fix rounds, push to finished". A backup cron (`47 * * * *`) was created six times. | `listMonitors`, transcript | The 30-second loop and the rules that say what a PR owes. |
| A skill, `afk-run`, that defines "finished": CI green, the bot approved at the head, both local reviewers approve, threads answered, body current. It says "Fix rounds are the Lead's to launch; Fixers autofix is off." | transcript, 12 Nov 00:36 | The fix lane's owed-work rules and the page's row for each PR. |
| One standing owner per front (six Workers), each running its PRs' fix rounds with its own builders and two local reviewers before every push. The skill: "Each front has one owner … no new Workers per PR". | console, transcript | The fix lane's first line, the fresh second pass before a push, and "one conversation per side, for the PR's life". |
| Owners' own timers: `mfa-grants-babysit` every 30 minutes and `rbac-hourly` every 60. The first says: check CI at the head and new threads, verify findings, fix test-first, both reviewers, push with the lease pinned. | `listMonitors` | Babysitting and the fix lane, once more, one level down. |
| Mail as the routing: more than 300 `sessions.send` calls in three days, most to the front owners and about one in seven to the Fixers lead, and 11 `resolveRevision` calls answering "Fixers needs a Worker for PR #…". | transcript | The hand-off between stations, the hand-back of findings, and the mail a round sends when it ends. |
| A log of what was decided and why, and 24 proposed decisions. | console, transcript | Standing rulings on a PR (`setRulings`), holds with their reason, and the landing ledger. |
| Merge order and "parked" kept by hand. The console: a PR "merges after #4337: in the body only, since Fixers can't block a PR it holds no lease on". | console | Blocks, gates, merge rules and the wait on a parent PR. |
| A timer, `pr-market-0900`: check each PR live and post one message naming what needs review. | `listMonitors` | The nudge and re-request lanes. |
| The console's table of every open PR and its drawing of how the PRs flow to main. | board | The Fixers page. |

What the lead did not rebuild: it still pushed through Fixers' leases, asked Fixers for self-reviews and preview rounds, and used `block` and `requestReview`. It rebuilt the half that watches, decides and starts work. It kept the half that writes to GitHub.

## B. Why the lead did this instead of using Fixers

The lead's own stated reason is one line, and it is about the switch, not about context:

> "there's no separate babysitter running, and Fixers autofix is off (11 Nov), so fix rounds go through me." (lead, reply to a board comment, 11 Nov 16:25)

The context problem shows in what happened each time Fixers acted alone. Because the switch was off, these are self-review, hand-off and babysitting moments. I found no round by a newly started fixer in the fix lane in these three days.

1. **A push nobody was told about (11 Nov 19:26).** Fixers' self-review worker pushed a tidy-up commit to a PR a Worker owned. The Fixers lead: "this isn't autofix leaking. It's the self-review lane's built-in simplify-and-push step". The lead's report: "Nobody was told: not nimble-wombat (the PR's owner), not the Lead." The push dropped the bot's approval. Brian ruled the push itself is intended and the owner should be told.
2. **A PR left draft by itself (12 Nov 03:48).** It happened three minutes after Fixers' self-review pushed. The lead called Fixers the most likely cause, and the engine's README agrees that a self-review that lands marks a draft ready. The lead, 12 Nov 17:03: "Your rule is that a PR with open decisions stays a draft, and Fixers can't see whether a PR still has your choices pending."
3. **A finding Brian had already ruled on (12 Nov 22:37).** The lead: "Fixers' self-review of #4462 … was made at the OLD head … Its one P2 is … Brian's option B of 8 Nov". The preview round was "recorded failed only for this finding".
4. **The first sweep after babysitting went back to Fixers (13 Nov 14:49).** The Fixers lead reported: "Rebase through Fixers on #4454 …, #4429 … and #4401". The lead answered: "#4454: don't start a Fixers rebase. tawny-puma already has a builder … restacking it", and "#4429, #4443, #4357 and #4393 are parked on purpose." Fixers also listed four threads as unanswered that a logged decision had already moved to another PR.
5. **A hand-off that never happened (13 Nov 08:25).** "#4455 had never been handed to the Fixers station, which is why its self-review never ran." When it was handed over, "Safety refused Fixers' check on it, because no saved decision names #4455." Four hours passed before anyone noticed.
6. **A hand-off that got stuck (found 13 Nov 01:50).** "A Workers-to-Fixers hand-off from 8 Nov got stuck holding the body as the literal text `$(cat /tmp/pr-A-body.md)`, and every Fixers pass wrote it back over the good version."
7. **Asking Brian what he had already answered (12 Nov 16:15).** Fixers asked whether to request reviewers on a PR. The lead: "Your saved decision `dec-ba02e667` already allows re-requests without asking".

Items 2, 3, 4 and 7 are missing context. Items 1, 5 and 6 are the boundary itself: work, words or notice that did not cross.

## C. What the lead or the author holds that a fixer does not get

A fixer started by Fixers is a new session. Its whole starting knowledge is the brief (`fixBrief` in `lib/pr-station/briefs.ts`): the PR number, branch and head; what GitHub reports (conflict, red CI, change requests, threads); standing rulings set on that PR with `setRulings`; words Brian said to Fixers about that PR; and a note on who else is on the project.

It does not get:

- **The task's intent.** Why the PR exists, what its ticket asks, and what was left out on purpose.
- **Earlier rulings.** "Option B" on #4462. "No undraft". The bot's approval waived on one PR. A cap on bot rounds for another. These live in the lead's conversation, on the lead's console and in the saved decisions. Safety reads the saved decisions to allow or refuse a call. Nothing puts them in a fixer's brief.
- **What was tried.** Threads answered with no change under a stated rule. Seven rounds of race findings on one PR, and the limit the lead set after them.
- **What is in flight.** An owner's builder already rebasing the same PR. Commits made locally and not yet pushed.
- **What sits across PRs.** Which PRs are parked until a later cycle. Which merges first. Which PR took over another's review notes.
- **What the person said.** Brian speaks to the lead, in its chat and on its board. Fixers relays only words said to it about that PR.
- **What the author knows.** The design choices inside the PR and its known limits.

Three carriers exist today, and each is thin. A Worker handing its PR over gives a `summary` and a `body`. A Worker that moves into Fixers keeps its conversation, but the hand-off compacts it first. A ruling can be pinned to a PR with `setRulings`, and the lead used that zero times in these three days.

The saved decisions have become the real carrier. Four were saved on 13 Nov, and three of them are there so Fixers may act on something the lead already knew: that previews are allowed, that one PR may be self-reviewed, and that Fixers may babysit at all. A ruling is written twice, once where Brian said it and once so the other station is allowed to act on it.

## D. What to keep as a role, and what goes away

**Worth keeping as what the Fixers role gives a Tendy:**

- The GitHub read: one query for every open PR, facts at the head, under a budget, resting when GitHub refuses.
- The rules for what a PR owes: a conflict, red CI, a change request at the head, a thread awaiting the author, a comment that asks for work. And the rule that nothing restarts at a head already handled.
- PR watches and timers.
- Leases and the push step: one pusher per branch, a push pinned to the old head, and Safety refusing a push from a session that may only commit.
- Land or hold, with the reason, and the ledger of both.
- A fresh second read before a push, and self-review rounds. See the first question in F.
- The limit on bot-only rounds, standing rulings on a PR, blocks, gates, merge rules, the wait on a parent PR, stack rebases, the merge-queue verdict, nudges and re-requests, preview rounds, and cleanup at merge.
- The tools to reply to a thread, resolve it, and edit the PR body.
- The row for each PR with its "why", as a region on the garden's board.

**Exists only to cross the station boundary, and would go:**

- The two hand-off verbs (`to-prs`, `to-workers`) with their `summary` and `body`.
- Babysit requests: the request kinds, the retries, compaction before the move, and the brief a session hears on arrival ("You were moved into Workers from Fixers…").
- The hand-back of findings to Workers, `resolveRevision`, and the fall-back to the Lead Worker when no Worker holds the PR.
- Lease traffic between stations: "lease released to Fixers", a lease going to a supervisor, a lease reassigned to the station.
- The mail a round sends to the session that pressed it, and words that "wait for the worker to come".
- A second lead. The Fixers lead and the Lead Worker spent these three days mailing each other.
- The lead's own copy of the PR watch. A role's watch can feed the garden's board directly.
- Inferred: most of the per-PR decisions that restate a ruling for Fixers. Safety still needs Brian's word, but the Tendy that heard the word is the one acting.

## E. What the garden must provide, against this branch

**1. A worker and a fixer side by side in one project's garden, able to talk. Partly.**

- The tree exists and works across machines.
- Any role may be started or placed in any garden (ruled 13 Nov 2026). So a fixer can sit beside a worker inside a project's garden, not only directly under Home.
- Who may mail whom is decided by shared refs (`apps/daemon/src/sessions/session-peers.ts`), not by garden. Nothing in the garden code or the mail code reads the parent. A project ref does this job today. "Same garden, so they can talk" is not a rule yet.

**2. One Tendy changing role to fixer and keeping its conversation, board and context. Built, with one gap.**

- The verb is `sessions.move` (`moveSession` in `apps/daemon/src/sessions/session-host.ts`, then `withRole` in `apps/daemon/src/state/tendies.ts`).
- It carries over the whole Tendy: id, name, conversation, board, parent, children, refs and model. It notes the role it came from. Tested: "moving a Tendy to another role keeps its parent and its children".
- It drops: the seat, the old role's card, every grant the old role gave, and the old role's tools (the acceptance lane shows a moved Tendy without `actions.workers.delegate`).
- It is refused when the new role is not running or is on another machine. It is never refused for the Tendy's program (ruling 3).
- Gap one, built: the arriving role switches the program. Fixers runs only Pi outside its lead's seat (`prAgentsOf` in `lib/pr-station/side.ts`), and the front owners run on Claude Code. Every role made with `defineWorkerStation` (`lib/profile-workers.ts`) switches an arriving Tendy that is not on one of its programs to its first one, with the existing program switch (`switchArrived` in `lib/switch-program.ts`). The programs are the role's fence, or the machine's programs when it has none. A busy Tendy switches when its turn ends; a switch that fails is told to the role's lead. The garden's role menu offers a conversation Tendy only roles that run an agent.
- Gap two: arriving in Fixers only stamps project refs. A Tendy is tied to its PR only through a babysit request. After a plain role change, the Fixers lanes do not know the Tendy holds a PR.
- A role change keeps a Tendy's place (README). So a worker inside a Workers garden that becomes a fixer stays where it is. That is the picture Brian describes.

**3. A role's automations applying to a Tendy that changes into it, and stopping when it leaves. Partly.**

- A role's loop runs over the Tendies it holds, so the new role's pass sees the Tendy and the old one's does not. Tools and grants switch at the change.
- Each role keeps its own monitors, keyed by session, and each pass drops "the monitors of owners no longer on the board" (`lib/session-monitors.ts:222`). Inferred: timers and watches a Tendy armed as a worker are lost when it becomes a fixer, and nothing arms them again.
- A role has an `arrival` hook and no leaving hook. The station rules say "The station that put the ref on is the one that takes it off", and nothing runs at the moment a Tendy leaves.
- No test covers a Tendy changing into Fixers. The README already says of sessions grouped by garden but ruled by a station: "No acceptance test covers that mix today."

**4. Who decides when the change happens. Missing as a rule.**

- The verb is the person's (`requireUser` in `apps/daemon/src/transport/procedures.ts:717`). A role's code may move a Tendy it holds. An agent has no move tool.
- Today the moment is chosen by the agent: a Worker calls `to-prs`, and "A fixer may send itself, with `reason`". The agent does not pick who receives it, but it does pick when.
- A trigger that fits "code decides routing" would be a fact the role reads: the PR leaves draft, a review asks for changes, the author says done and names a PR. No such trigger exists.

## F. Risks and questions for Brian

1. **Fresh eyes against context.** Fixers was split on 3 Nov so a cheap first line fixes and a fresh session reads before every push. A Tendy fixing its own PR has all the context and none of that distance. Which of the three, fix, second read and self-review, may be the author, and which must stay a different Tendy?
2. **The program fence.** Fixers runs on Pi with its own key so that automation never spends the Claude Code accounts. A Claude Code worker that becomes a fixer either breaks that fence or must switch program first, which moves its transcript. Which gives way?
3. **Where a ruling lives.** A long-lived Tendy's conversation gets compacted, and a second Tendy in the garden never heard it. Should a ruling be a thing on the garden's board that every Tendy there reads, and that Safety reads too, instead of a decision saved per station?
4. **Cross-PR knowledge.** The three mistakes on 13 Nov were about parked PRs, merge order and work in flight on another session. A worker turned fixer would have caught only the third. The first two need to be data a role can read, such as a block. Is that the board's job, given the garden's Tendy "never orchestrates"?
5. **One role at a time.** The front owners today build the next stacked PR while a fix round runs on the last one. If the role is one value on a Tendy, does a Tendy fixing PR A stop building PR B, or does it start a child for one of them?
6. **Who triggers the change.** See E4. If code triggers it, which fact does: the PR leaving draft, the first review, or the author's "done"?

## What this means for the garden plan

1. A project's garden has to be able to hold a fixer beside its workers. Built: any role may be started or placed in any garden (ruled 13 Nov 2026).
2. The change into Fixers has to work for the Tendy that wrote the PR. The program fence is settled and built: the move is never refused for the program, and the arriving role switches the Tendy to its program (ruling 3). Tying the Tendy to its PR at the change is still open (E2, gap two).
3. A role's monitors, refs and lane bindings should attach when a Tendy takes the role and detach when it leaves, with a leaving hook to match `arrival`.
4. Rulings need one home in the garden that both a Tendy and Safety read, so a saved decision stops being how context reaches Fixers.
5. Code should trigger the change of role from a fact about the PR, so the agent picks neither the receiver nor the moment.
6. The fresh second read and the self-review should stay separate Tendies in the same garden, and what they may read of the author's context needs a ruling.
7. Once 1 to 3 exist, the hand-off verbs, babysit requests, the findings hand-back and the second lead can be deleted, and the rest of Fixers stays as the role.

## Brian's rulings on this study, 2026-11-13

1. Why the switch is off: Brian turned Fixers automation off because agents were stepping over each other.
2. A garden holds Tendies of any role. A role offering only some roles as children (E1) is wrong.
3. A worker that changes to fixer switches program to the one Fixers runs. The change is never refused for the program (E2, gap one); the program switch that exists is used.
4. A fixer is always the fixer of one PR, as the agents on the Fixers station are today. Tying the Tendy to its PR at the change (E2, gap two) and attaching the role's monitors (E3) are the role's job, not a new concept.
5. Who triggers the change (E4): both the agent and code should be able to. Starting with the agent choosing is fine.
6. Still open: questions 1 and 3 in F (which of fix, second read and self-review may be the author; where a ruling lives).
