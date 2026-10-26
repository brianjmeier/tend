# Every station, and how Tendy fits each

Written 2026-10-25 from `backlog/tendy-path/station-map-brief.md`. Page: see the artifact link in the session report ("Station map").

Brian: "I said Tendy is an agent... that might not always make sense for things like Tunnels and Pantry. Maybe yes, maybe not, keep it flexible and adapt the plan with this."

Short answer: the Tendy page was drawn from the three stations that start agents (Workers, PRs, Backlog). Of nine stations, five start agent sessions and four do not. Pantry, Tunnels and Shells hold no agent. Safety holds agents, but they judge everyone else's calls, so Tendy can never wear Safety: Tendy is one of the callers Safety judges. "A station becomes a scarf" is true for five stations and false for four. The plan needs one more word than "scarf": a station can also be a **service** (a region plus presses), a **door** (one press) or a **gate** (left outside Tendy).

The code already has the seam that decides what Tendy may press for Brian: `delegable` (`packages/tend/src/station-config.ts:127-132`, "allows authenticated agents holding a matching `for: "user"` daemon grant to invoke this action in the person's place"). Tunnels' presses are delegable. Pantry's and Safety's overrides are not.

## 1. Inventory

Machine: "devbox" means a state folder for it exists under `~/.local/state/tend/` on dev-brian (read 2026-10-25: `backlog`, `pantry`, `prs`, `retrospective`, `workers`); "Mac" is stated in the station's README or code.

| Station | Holds | Who acts | Loop | Presses (examples) | Lead | State it writes | Machine |
|---|---|---|---|---|---|---|---|
| Workers | sessions: frontline and background Workers in their own clones; the Lead Worker | agents (`delegate` is agent-callable, README:20), Brian, station code | 30s (`workers/station.ts:718-719`) | archive, stopTree, switchProgram, to-prs, replyToWorker, ask/answer, replaceStation (`workers/station.ts:111-145`) | yes, Lead Worker (`:610`) | roster, folders, monitors, asks | devbox |
| Pull Requests | sessions: PR fixer and PR reviewer per lane; the PRs lead | station code decides from GitHub facts; agents fix and review; Brian presses | 30s (`prs/station.ts:298-299`) | fix, review, push, post, auto-merge, rebase, squash, mute (`prs/station.ts:61-104`) | yes (`:253`) | `prs.json` lane memory (README "memory.ts") | devbox |
| Backlog | sessions: spec worker, builders (asked of Workers through `DELEGATE`, `backlog/station.ts:23`), project leads, the Backlog lead | agents spec and build; Brian presses; Linear is the memory | 30s (`backlog/station.ts:575-577`) | spec, start, open, post, keep, split, projectLead (`backlog/station.ts:73-110`) | yes, plus one lead per project (`:426`, `project-lead.ts:64`) | Linear, plus `backlog.*.json` beside it (`:127-131`) | devbox |
| Retrospective | sessions: one run worker per press, a discussion session per finding (`retrospective/station.ts:84-97`) | Brian presses; a worker reads and files | 60s, draw only; "No clock: nothing starts on its own" (README:4-8) | run, discard, discuss (`retrospective/station.ts:151-171`) | no | `retrospective.json` | devbox |
| Upkeep | sessions: one standing keeper, up to three builders, fixers per failing station, a log watcher | keeper triages, builders build, station code moves phases; Brian answers product questions | 60s plus station health (`upkeep/station.ts:494-501`) | report, keeper, fix, letGo, watch (`upkeep/station.ts:47-55`) | no; the keeper is its one conversation (README "One standing keeper") | `upkeep.json`, `fixes.json` | Mac only (README:3) |
| Safety | sessions: one unlisted "Safety reviewer" per gated session (`safety/reviewer.ts:242`) | station code judges by rules; the reviewer judges the rest; Brian overrides | 30s (`safety/station.ts:226-227`) plus the checker hook (`:224`) | allowOnce, alwaysAllow, rule, all user-only and not delegable (`safety/station.ts:260-292`) | no | `push-limits.json`, held checks, Pi's `permissions.json` | each daemon (`tend.station.ts:14`) |
| Pantry | resources: Supabase databases, golden volumes, leases. No sessions | station code only; requests from Workers only (README:126) | 10s (`pantry/station.ts:58`) | explainLease (`access: "all"`), stopStray and releaseLease (user, not delegable) (`pantry/station.ts:60-80`) | no | `pool.json` | Workers' machine (README "Settings") |
| Tunnels | resources: one `ssh -L` per port | station code; Brian; devbox Workers through a mailbox (`workers/station.ts:165-169`) | 60s (`tunnels/tend.station.ts:57`) | open, close, list, all user and delegable (`tunnels/tend.station.ts:59-89`) | no | mailbox outcomes in the draw | Mac only (`:56`) |
| Shells | nothing: one press spawns a login shell | Brian | none | open-shell (`shells/station.ts:16-28`) | no | none | profile's machine (`:14`) |

No station is a pure view. Retrospective looked like one and starts sessions. Projects is not a station: it is the project desk and project leads inside Backlog (`backlog/project-desk.tsx`, `backlog/project-lead.ts`).

## 2. Categories, and the test that decides each

Ask these questions in order. The first yes decides the category.

1. **Does it judge calls made by Tendy or by sprouts?** Then it is a **gate**. Safety.
2. **Does it start agent sessions with a brief, a bounded outcome, and a report back into station state?** Then it is a **scarf** (one or more). PRs, Backlog, Retrospective, Upkeep's builders and fixers, and the Worker scarf.
3. **Does it start an agent whose bound is a standing intake rather than one piece of work?** Then it is a **keeper**. Upkeep's keeper and log watcher.
4. **If every agent vanished, would it still do its job on its loop?** Then it is a **service**. Pantry, Tunnels.
5. **Does it have no loop and no state?** Then it is a **door**. Shells.

Workers is two things at once. It is the Worker scarf, and it is also the **sprout host**: the roster, the clones and `delegate`, which other stations use to start their sessions. Retrospective and Upkeep start theirs through `createProfileWorkers` (`retrospective/station.ts:50`, `upkeep/station.ts:119`), and Backlog asks Workers through `DELEGATE` (`backlog/station.ts:23`). Under Tendy, "start a sprout" is the host's verb whatever scarf the sprout wears.

### Does "Tendy is an agent" hold?

| Category | Stations | Holds? | What Tendy does | What Tendy must never do |
|---|---|---|---|---|
| Scarf | PRs (fixer, reviewer), Backlog (speccer; the builder is the Worker scarf with a ticket), Retrospective (run, discuss), Upkeep (builder, fixer), Workers (worker) | **Holds.** A sprout wears the scarf; Tendy starts it as Brian's hand and reads its state | ranks its asks; starts sprouts on Brian's words; hosts its `status.tsx` region | wear the scarf itself (Q1) |
| Sprout host | Workers' machinery | **Holds, as the caller.** Tendy is the host's main client | starts, rests, archives through the host's verbs | keep a roster of its own |
| Keeper | Upkeep's keeper and watcher | **Open** (SM-Q2) | reads the keeper's asks into Attend | relay between Brian and the keeper |
| Service | Pantry, Tunnels | **Partly.** Tendy reads and reports; nobody wears a scarf | a status region fed by station facts; explains a wait (`explainLease`); presses delegable actions on Brian's word | start, stop or delete resources on its own; press a non-delegable action |
| Door | Shells | **No.** Code only | offers the press | nothing to never do; it holds nothing |
| Gate | Safety | **Not at all, and it must stay that way** | shows refused calls as asks in Attend, with Allow once as Brian's own press | wear it, press its overrides, or read its reviewers |

## 3. Per-station verdicts

- **Workers: scarf plus sprout host.** The Lead Worker goes (the Tendy page already drops all three Leads). The Workers status board (TP-11) is the first slice of Tendy's board. Evidence: `workers/station.ts:610`, `:718`; README:20.
- **Pull Requests: scarves** (fixer, reviewer, and the review-ask flow of TP-10 as code plus words). Deterministic presses (push, post, auto-merge, squash) stay station code; Tendy may press the delegable ones on Brian's words. Self-review stays its own lane (`prs/lanes.ts:242`, cited on the Tendy page). Evidence: `prs/station.ts:61-104`, `:349-430`.
- **Backlog: scarves** (speccer, builder). The project lead becomes a filter plus a written record (Q3 lean). Evidence: `backlog/station.ts:426`, `project-lead.ts:24,64`.
- **Retrospective: a scarf started by press, with a findings region.** It is not a view: Run starts a background worker and Discuss starts a frontline one. It has no clock by ruling (README:4-8), so Tendy may offer Run but never schedule it. Evidence: `retrospective/station.ts:84-97,151-171`.
- **Upkeep: two scarves plus a keeper.** Builders and fixers are bounded, so they are sprouts. The keeper is unbounded (debate below). It runs on the Mac only, and Fix in Upkeep is user-only and not delegable (`upkeep/station.ts:688`). Evidence: `upkeep/station.ts:175,494-501`; README:3.
- **Safety: gate.** It stays exactly as it is, outside Tendy. Its reviewer is an agent, but it reports to Safety, not to Tendy's queue. Evidence: `safety/station.ts:224,260-292`; `reviewer.ts:242`.
- **Pantry: service.** It gets a region (databases, leases, what each wait is for, free disk) and an Explain press Tendy may call. Stop stray and Release lease stay Brian's. Evidence: `pantry/station.ts:58-80`; README:126.
- **Tunnels: service.** It gets a region (ports up, devbox requests and their outcomes) and open/close as delegable presses Tendy may run on Brian's word. A sprout on the devbox keeps asking through Workers' `requestTunnel`, never through Tendy. Evidence: `tunnels/tend.station.ts:56-89`; `workers/station.ts:165`.
- **Shells: door.** One press in Tendy's start menu. It gets no region and no scarf. Evidence: `shells/station.ts:10-30`.

## 4. Plan changes

### Tendy page, "What a station was, what a scarf is"

Change the right-hand column header from "A scarf" to "What a station becomes" and list four outcomes:

> - **A scarf** when the station starts agents to do bounded work: a skill, a board template, tools and grants, and the sprouts that wear it. PRs, Backlog, Retrospective, Upkeep's builders and fixers, Workers.
> - **A service** when the station holds things, not agents: a status region filled from its facts and the presses it already has. Tendy explains and presses delegable actions on your word; nobody wears it. Pantry, Tunnels.
> - **A door** when it is one press: Shells.
> - **A gate** when it judges agents: Safety stays outside Tendy, and its refusals reach you as asks.

Add under the Q2 lean: "Some stations have no scarf at all; see the station map."

### Desk page, "What the board is made of"

- Rename "Regions a scarf declares" to **"Regions a station declares"**: "Every station that holds state ships one `status.tsx`, scarf or service. Pantry draws databases and waits; Tunnels draws ports and devbox requests; Retrospective draws findings. Shells declares none."
- Add to Attend: "A call Safety refused is an ask. Allow once is your press, never Tendy's."
- R2 (all scarf regions, always): it now covers services too. See SM-Q4.
- Add a line to "Tendy, in one spot": "Tendy wears a scarf only for a scarf station. Opening a Pantry or Tunnels row leaves Tendy as it is." See SM-Q5.

### Ticket lines (`backlog/tendy-path/issues/`)

- **TP-01**, add to Now: "A call Safety refused shows in the same asks list, with Safety's Allow once as the press."
- **TP-02**, Toward Tendy, replace with: "Sprout rows and cards read these fields; 'waiting on Pantry' links to Pantry's region, so 'needs you' versus 'waiting on a service' stops being a guess."
- **TP-03**, Toward Tendy, replace with: "A scarf is a kit folder; every station that holds state, scarf or service, ships a `status.tsx`. `reportsTo` is the station that started the session: Tendy's queue for sprouts Tendy starts, Safety for its reviewers, Upkeep for its keeper."
- **TP-05**, Toward Tendy, add: "Safety's reviewers are outside every grant; nothing reads them but Safety."
- **TP-11**, Toward Tendy, replace "split by scarf" with: "split by station: scarf regions and service regions (Pantry, Tunnels) side by side."
- **New ticket (not filed):** "A service station draws a status region from its facts." Now: Pantry and Tunnels regions as kit fixture views beside TP-11. Toward Tendy: the service half of Tendy's board.

## 5. The two that could go either way

### Upkeep's keeper

- **Reading A, the keeper is a scarf with a standing bound.** Q8 says a sprout does one bounded piece of work. The keeper's work is the open backlog of reports, which never ends. Triage already arrives in batches of at most eight (README, "Keeper reading"), so each batch could be one bounded triage sprout, with memory in `upkeep.json`. Report a problem then opens Tendy, which starts a triage sprout. Cost: the keeper's continuity across batches lives only in state, and Brian loses the one conversation he has with Upkeep today.
- **Reading B, the keeper stays a keeper.** Upkeep keeps its own standing conversation and its loop. Tendy shows the keeper's asks in Attend and opens the keeper's conversation as one more card. Cost: a second standing conversation next to Tendy, which is the "several voices" risk of variant B, though only for Tend's own upkeep.
- **Mine:** B for now. It changes nothing and Upkeep already lands fixes without Go ahead. Reading A is worth trying only after TP-04 (live briefs) exists, because a batch sprout needs the keeper's rules in a file it re-reads. Upkeep also runs on the Mac only. Tendy on the devbox would need to reach it across machines, and today actions route only Mac to devbox (`tunnels/README.md`, "How a devbox Worker asks for a port").

### Pantry

- **Reading A, a pure service.** Tendy shows Pantry and can explain a wait. When Pantry is in trouble (22 Oct: disk at 96%, a 15s seed timeout, two lanes waiting), the trouble is a Tend report and goes to Upkeep, as Pantry's refusals already say ("report it if it repeats", README "Whose trouble").
- **Reading B, Pantry ships a doctor scarf.** A sprout that reads `docker system df`, frees what Pantry owns and retries. This would be the first scarf on a service.
- **Mine:** A. Pantry's own code already frees disk, waits and refuses with whose trouble it is. A doctor sprout would be a model doing what an `if` already does. Pantry's fixes are code changes, and Upkeep already owns code changes.

## 6. Verified versus argued

Verified in code: every file:line in sections 1 and 3; the `delegable` seam (`station-config.ts:127-132`); which presses are delegable; machines; the devbox state folders. Argued: the five categories and their order; the keeper and Pantry readings; every proposed line in section 4.

## 7. Questions for Brian

- **SM-Q1.** Do you accept the four outcomes (scarf, service, door, gate), or should every station still become a scarf, with a service being a scarf with no sprouts? *Mine: four. A scarf with no sprouts fails the deletion test.*
- **SM-Q2.** Upkeep's keeper: does it stay its own standing conversation (B), or become a triage scarf started per batch (A)? *Mine: B now, try A after TP-04.*
- **SM-Q3.** Is "delegable" the line for what Tendy may press on your word? That keeps Pantry's Stop stray and Release lease, Safety's overrides and Upkeep's Fix as yours alone. Or should some of them become delegable? *Mine: keep `delegable` as the line. Release lease is the one I would consider making delegable.*
- **SM-Q4.** R2 says every scarf region is always on. Does that include service regions (Pantry, Tunnels), or do they show only when something there waits or fails? *Two readings; no lean.*
- **SM-Q5.** When you open a Pantry or Tunnels row, does Tendy wear a service colour, or stay without a scarf? *Mine: no scarf. Colours belong to scarves.*
- **SM-Q6.** Safety's refusals as asks in Attend: yes, or keep them on Safety's page only? *Mine: yes. A refused call is a question only you can answer.*
- **SM-Q7.** Retrospective: may Tendy suggest a run (as a card), given the ruling that nothing starts on its own? *Mine: a card, never a start.*
