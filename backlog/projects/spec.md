# Projects: agents on one project talk across stations

> Spec written 2026-10-14/15 with Brian; every question below is ruled. Builds on
> [workers-collaboration/messaging-design.md](../workers-collaboration/messaging-design.md)
> and [ADR 2026-10-01 mail metadata](../../docs/adr/2026-10-01-mail-metadata.md).
> Branch: `feat/projects`, merged to main when the slices are done.

## In plain language

A project's tickets are worked at once across stations: one specced on
Backlog, another built on Workers, a third reviewed on PRs. The agents on them
learn things the others need. Today they cannot find each other, so the
knowledge waits for Brian to carry it.

Three moments this makes ordinary:

1. **A builder reaches a spec writer.** The Worker building ticket A sees that
   ticket B, being specced on Backlog right now, assumes something A just
   proved false. It finds B's agent and tells it.
2. **A builder reaches a ticket nobody holds.** Ticket C is not started. The
   Worker's words land on C in Linear, where the next agent reads them.
3. **A review changes the plan.** A Worker moved to PRs; review forces a
   change of approach. The PR agent steers the Workers still building tickets
   of the same project.

**What a project is not:** a mandate. Being on a project never means
finishing it. A project can run for several cycles; Linear priority and
cycles, and Brian, decide what is worked on. This feature only lets agents
already at work — work Brian started — reach each other. See R16.

And one place for Brian: **the project desk** on Backlog shows a project's
tickets, Workers, PRs and the talk between their agents, with **a project
lead** he can ask about any of it.

## Rulings

| # | Question | Ruling |
|---|---|---|
| R1 | Who knows what a project is | The stations, by convention: a `project` ref on sessions. Core never learns the word. |
| R2 | How peers are found | Core read `sessions.peers({ref})`: sessions carrying a ref the caller carries. Amended 2026-10-15: a station may also ask for any ref whose `target.station` is that station, so Backlog finds every session working a ticket. |
| R3 | Which sessions are peers | Archived included (to read what a finished ticket decided). Unlisted excluded (only drafts and the Safety reviewer are unlisted). |
| R4 | Reading a peer | A session may read a peer's transcript, read-only, without a grant. |
| R5 | Words for a ticket nobody holds | A durable `ticket-note` request to Backlog; Backlog decides deterministically. When nobody holds it, the note is a **Linear comment** on the ticket. |
| R6 | Delivery between peers | Steer by default (guidance; `delivery` stays required in core). |
| R7 | Machines | A project's stations run on one daemon until mail crosses machines. |
| R8 | Budget | No chatter limit. The LiteLLM budget bounds spend; revisit if loops appear. |
| R9 | Who joins | Backlog, Workers and PRs sessions on a ticket of the project; sub-Workers inherit the parent's ref; a session with no ticket joins nothing. Station leads (PRs lead, Backlog lead) join nothing. The project lead is a member from its spawn (R13), and is never stamped. |
| R10 | The project chip | Shown like every ref; it opens the project desk. |
| R11 | Grouping | One `lib/projects` owner for grouping Workers, PRs and Backlog rows by project, generalised from what the three stations do today. No duplicate code. |
| R12 | Brian's place | One project desk on Backlog: tickets, Workers, PRs, thread, lead. |
| R13 | Project lead | One per active project, started by Backlog on the first peer, resting while no peer is live, woken by Brian or by mail. It carries the project ref, so it is a peer like any other. Ruled 2026-10-16 (§5): spawned resting, with no turn; woken by Brian's words or mail, never a station pass or opening the desk; asking it is Brian's alone. |
| R14 | Lead's power | Reads the thread and peers' transcripts, messages and steers peers, sends ticket notes. Nothing else unless Brian grants it from the full action list. |
| R16 | Projects never drive work | Nothing in this feature starts, wakes or proposes work. No agent is told to finish, advance or "keep moving" a project; the lead never picks the next ticket; a note to an unheld ticket informs whoever Brian later starts on it. What is worked on stays Brian's call (Linear priority, cycles, his starts). |
| R15 | Delivery of the work | Feature branch `feat/projects`; one commit per slice with tests; ADR for the core reads; no install and no ai-sharing mirror until Brian says. |

## Why the split between convention and core

A pure convention keeps "project" out of core, as AGENTS.md demands, and changes
by context reload. But station code sees only its own sessions, and agents
have no session list, so a convention alone must publish a roster file — a
second copy of session state that goes stale on every move, the shape Brian
rejected for `standingInNode` (2026-10-02). Only the daemon knows where a
session stands and whether it is alive.

So meaning lives in the convention and reach lives in core:

- **Refs already travel.** A session's `refs` live on its record and are copied
  through spawn, rename, move and arrival (`session-host.ts`, `cloneRefs`).
- **Core compares, never reads.** The reads match `{kind, id}` for equality.
- **Deletion test.** Delete the core reads and every station rebuilds a stale
  roster. Delete the convention and the core reads mean nothing.

## 1. Core (`packages/tend`, `packages/protocol`, `apps/daemon`)

### 1.1 `sessions.peers`

```ts
sessions.peers({ ref: { kind: string; id: string } }) → {
  sessions: Array<{
    id, callsign, displayName, subtitle, refs,
    station: { id, name },
    archived: boolean,
    glance: ConversationGlance      // status, statusLine, question
  }>
}
```

- **Reach:** refused unless the caller carries a ref with that exact `kind`
  and `id`. The station that stamps refs is the one that decides who sees
  whom — no new grant.
- Excludes the caller and unlisted sessions; includes archived ones and
  sessions standing in any station on this daemon.
- **Agents:** in `AGENT_BASE_TOOLS`; its description lists the caller's own
  refs, the way `sessions.send` names the caller's callsign.
- **Stations:** `tend.sessions.peers(ref)`. A station may ask for any ref one
  of its own sessions carries, standing or archived. Since Brian's 2026-10-15
  ruling it may also ask for a ref that some listed session on the daemon carries with
  that exact `kind` and `id` and with `target.station` naming the asking
  station. Ticket refs point at Backlog through `target`, but Backlog holds no
  session on many tickets, for example one a builder started without a spec.
  Core still never reads a kind: it reads `target.station`, which it already
  uses to open a ref. Agent reach is unchanged.

### 1.2 Transcript reach between peers

`sessions.transcript` admits a caller that shares a ref with the target
(read-only), beside today's grant. Same equality rule as 1.1; no kind is read.

### 1.3 `sessions.mailAmong`

```ts
sessions.mailAmong({ ref: { kind, id } }) → { messages: Array<{
  id, at, from: { id, callsign }, to: { id, callsign },
  delivery, body, tags, via, spoken: boolean }> }
```

Messages in the mailboxes of sessions carrying the ref whose sender also
carries it, oldest first. Reach as 1.1 (a caller carrying the ref, or a
station whose session carries it), plus access `user`.

### 1.4 Not added

No groups, no broadcast address, no membership store, no limit on mail, no
"project" anywhere in core.

## 2. `lib/projects` — one owner of the project convention

Today three stations group by project with shared pieces wired three times:
`lib/inbox.ts` (`Project`, `projectIndexOf`, filing rows into cells),
`lib/project-fold.tsx` (`ProjectGroup`), and per-station derivation from
ticket keys on every draw (`prs/store.ts` `projectsOf`, `prs/page.ts`,
`workers/station.ts` `regionOf`, `backlog/region.tsx`).

`lib/projects` owns, behind one small interface:

- **The index:** ticket key → project, read from Backlog's published items
  (moved from `lib/inbox.ts`).
- **The ref:** `projectRefOf(index, ticketKey, backlogStation)` →
  `{ kind: "project", id, target: { station: backlogStation, desk: "project:<id>" } }`,
  and `projectOfSession(refs)` reading it back. No `url` yet: Backlog's
  index carries no project URL.
- **Filing:** rows into project cells — by the session's project ref when the
  row has a session, by the index when it has only a ticket key (a PR nobody
  works, an unstarted ticket).
- **The group UI:** `ProjectGroup` and its fold keys.

The three stations call it; their own project code is deleted. Behaviour of
today's grouping is pinned by characterisation tests before the move.

### 2.1 Stamping

- **Backlog:** every spec/builder session it starts (`backlog/lanes.ts`
  `refOf` grows the project ref).
- **Workers:** on delegate when the brief names a ticket; sub-Workers take
  the parent's project ref; `wearPr` keeps it.
- **PRs:** on the lane session, from the PR's ticket key.
- **Arrival hooks** stamp a session moved in by hand whose ticket ref resolves
  to a project.
- Nobody removes the ref, with one exception ruled 2026-10-16: when the
  full index knows a session's ticket and Linear says it is in no project,
  the stamp drops the project ref. A ticket the index does not know keeps
  it ("unknown" is not "no project"; the index answers a union). A
  sub-Worker with no ticket follows its parent's project on each pass.
- **Ticket refs** (ruling 2026-10-15): whenever Workers or PRs know a
  session's ticket — Workers by the launch's ticket ref, then the branch
  (`workerWornTicketOf`; never the goal or the namer's ticket, which may be
  read from words); PRs by the PR's branch, then the
  builder Backlog names (`prWornTicketOf`) — the session wears
  `{kind: "ticket", id, target: {station: <backlog>, desk: id}}`, the shape
  Backlog's builders wear (`ticketRefOf`, `lib/projects`), at start and on
  every pass (`stampTickets`). A ticket ref without a target gains Backlog's;
  one pointing elsewhere keeps its own. This is what lets Backlog's
  `sessions.peers` reach them, so a ticket note finds them.

## 3. `ticket-note` — words for a ticket nobody holds

```ts
requests.open({ to: "backlog", kind: "ticket-note",
  input: { ticket: "THE-123", from: "<callsign>", body } })
```

Backlog settles deterministically, in this order. A holder is a session with
a conversation; a terminal on the ticket holds nothing.

1. live sessions hold the ticket and one is working on it → forward as mail
   (`steer`) to every holder, settle `mailed` with their callsigns once every
   one has been handed it (the message is `spoken` in its mailbox, read
   through `sessions.messages`); until then the note is held: a holder whose
   turn is not running is mailed when it next runs, a holder that already has
   it gets no second message, and mail committed but not yet spoken waits for
   the holder's next turn. A holder archived with the note unspoken holds it
   no longer; if no live holder is left and none was handed it, the note
   becomes the comment below;
2. sessions hold the ticket but none is running → the note
   is held (the action answers `held` with their callsigns): it is mailed
   when one next runs on its own, and becomes the comment below if they are
   all archived first;
3. otherwise → a Linear comment on the ticket through
   `backlog/sources/linear.ts`, signed with the sender's callsign and project,
   settle `commented`.

Rulings 2026-10-16 (round 3): who a raw request is from is its verified
author, never its input (an agent is named by its own session; a note
Backlog cannot name is refused, pointing at the `ticketNote` action). A
holder whose program cannot be steered (`running-needs-steer`) never takes
the note without a turn of its own, so it counts as holding nothing: with
no other holder to take it, the note is the comment.

A resting lane is **not** woken (R16): resting may be Brian parking it. The
note waits for it, held in Backlog's pending request, until it runs again.
Ruling 2026-10-15: mail to a session that is not running starts a turn, so
Backlog sends nothing until a holder is running. A session compacting is
not running: compaction an idle lane does on its own ends with no turn, and
mail handed to it then would start one. Backlog's steer names `when: "running"`, so
the daemon refuses it, writing nothing, if the holder's turn ended after
Backlog looked; the note is then held for it.

Review rulings, 2026-10-16 (Brian's reviewers): who heard a note is kept
in Backlog's own record, never read only from a mailbox that trims heard
mail; a held note is sent as its holder's turn starts (a wait on that turn,
not a faster pass); a note whose sender is deleted is held for live
holders like any note, and only when it becomes a comment (every holder
archived) is it signed "— through Tend"; a note that becomes a comment is withdrawn from
archived holders' mailboxes, and its standing sender is told by a
`when: "running"` steer, never woken.

## 4. The project desk (Backlog)

One desk per project, the target of the project chip:

- **Desk id:** `project:<Linear project id>` (`projectDeskOf` in
  `lib/projects`), the same spelling as the sidebar's project row. Ticket
  desks are ticket keys and the filter desks start `filters`, so it cannot
  collide. The chip's target is `{ station: <Backlog's station id>, desk }`;
  the station id is the profile's, so `projectRefOf` takes it.

- **Work:** the project's tickets, its live Workers and its PRs, each grouped
  through `lib/projects`, each opening its own desk. Ruled 2026-10-16: a PR
  no session works on shows too, read from the rows the PRs station
  publishes (`prs.rows.json`), never from GitHub again, under the project
  PRs files it in; it files under its ticket or the other tickets, shows
  PRs' state as a dot and a word, opens the PR's desk on PRs, and is never
  a press that starts work. The desk's facts say how long ago PRs read
  GitHub while a PR shows. A PR whose lane wears its
  `pr` ref shows once, as the lane. Read again reads Linear now; Backlog's
  own ticket writes drop the desk's five-minute ticket cache.
- **Thread:** `sessions.mailAmong` as kit `FoldedTurn` rows, oldest first:
  sender chip → recipient chip, first line, steer/queue mark, time; a row
  opens the recipient's transcript at that message.
- **Lead:** the project lead's conversation, so Brian asks it about the
  project where he reads the project.

UI is shown to Brian as screenshots (light, dark, narrow) before its commit.

## 5. The project lead

Rulings of 2026-10-16 (Brian, binding): the lead is an agent, not a static
slot; one per active project, resting while no peer is live; talk plus ticket
notes only unless Brian grants more; R16 holds whole. It carries the project
ref, so it is a peer like any other. "Leads never join" is about station
leads (the PRs lead, the Backlog lead), not the project lead. It is never
stamped.

### 5.1 Definitions

- **A live peer**: a session `sessions.peers` lists for the project ref that
  is not archived, is not the project's lead, and whose conversation is
  running, waiting, compacting or idle. A resting (exited), failed or
  stopping conversation is not live; a terminal holds no conversation and is
  not live.
- **An active project**: one with at least one live peer. A lead standing
  does not make a project active.
- **The lead's refs** (`projectLeadRefsOf`, `lib/projects`): the project ref
  every member wears, `{kind: "project", id, target: {station: <Backlog>,
  desk: "project:<id>"}}`, and beside it the role `{kind: "project-lead",
  id, target: <the same desk>}`. Both are set at spawn.
  - The project ref makes it a member. `sessions.peers` lists it, so peers
    find it. Its mail with members is in `sessions.mailAmong`'s thread. It
    reads peers' transcripts through core's shared-ref reach (§1.2).
  - The role is what Backlog and the stamps read. `isLeadRef` keeps every
    stamp off it, so stamping never adds or swaps its refs. The desk names
    it in the lead slot and leaves it out of the work rows and the live
    count. It is not counted as a live peer.
- **One lead per project**: Backlog finds the session wearing the role among
  its own standing sessions, then among the project's unarchived peers
  (`sessions.peers` with the project ref), before it spawns one, so a lead
  moved to another station is found where it stands and no second one is
  spawned. Backlog rests only a lead it holds. An archived lead is never
  brought back by a pass.

### 5.2 Life

- **Created resting** by Backlog's pass (`tendLeads`) on a project's first
  live peer when no lead stands: spawned `resting` with its brief as a
  skill (core: a resting spawn records the conversation resting and never
  starts its program until it is revived). A standing lead is reused. After the lead is archived, a new one comes only
  on the project's next first live peer, never while the project stays live.
- **Created by Brian** too, when none stands: his words on the desk's
  no-lead composer (`projectLead`) spawn it the same way and say his words
  as his own turn.
- **Rests on a transition**: when a pass sees its project go from some live
  peer to none, an idle lead is rested; a lead running, waiting on Brian or
  compacting is left alone and rested on the first pass that finds it idle.
  A lead Brian talks to while no peer is live is not rested, since nothing
  went from live to not. Which projects were live is kept in Backlog's own
  state (`backlog.project-lives.json`), so a restart neither rests a lead
  wrongly nor misses a transition. A torn file is restored from the `.bak`
  its last save left; with no readable backup it starts empty, says so in
  one log line, and the next write heals it (the note hearings likewise). A project whose peers cannot be read
  keeps what the last pass knew.
- **Wakes** on Brian's words (the embedded conversation's composer, or
  `projectLead` reviving it) and on peer mail sent `when: "now"`, as any
  resting session does (core behaviour; Backlog adds nothing). Opening the
  desk reads; it wakes nothing.
- **Never** does a station pass revive, prompt or mail a lead. A pass may
  spawn a resting lead and starts no turn. Nothing starts, wakes or
  proposes work because a project or a lead exists (R16; the fence tests in
  `stations/backlog/tend.station.test.ts` and `project-lead.test.ts`).
- **Asking the lead is Brian's alone**: `projectLead` is `access: "user"`
  and not delegable (`PERSON_ONLY` in `ui-actions-agent-callable.test.ts`).

### 5.3 Power

Grants (`projectLeadGrants`, through Backlog's `sessionCapabilities`):
`actions.<backlog>.ticketNote`, `projectDesk`, `projectThread` and
`projectClosed` (all `access: "all"`; the desk admits an agent on the project, and the lead is
on it), and its own session's `sessions.draw`, `sessions.messages`,
`sessions.await`. `sessions.send`, `sessions.peers` and peer transcripts are
every member's base reach. No start, spec, delegate, collaborate, create,
update, comment, request or Workers/PRs action. Anything more is Brian's
grant.

### 5.4 Brief

`projectLeadSkill` (`stations/backlog/project-lead.ts`), the lead's
`project-lead` skill: what the project is, how it reads the project's
tickets, sessions and thread, how it tells a session (steer unless the words
cannot change work in flight) and leaves ticket notes, and the fence — a
project is not a mandate; it may run for several cycles and Brian decides
what is worked on; never start, take or ask anyone to start a ticket, nor
suggest one be started; never rank tickets or say which follows another;
each session's ticket is its own scope; an unstarted ticket is owed nothing,
and the lead may say one is affected, never that it should be started. The
brief avoids finish, complete, next ticket, pick and prioritise framing; a
test holds it to that.

### 5.5 Questions, all ruled

Ruled 2026-10-16: who creates the lead (Backlog, resting, on the first live
peer, and Brian when none stands), opening the desk (wakes nothing), resting
(on the live-to-none transition only), the lead outside the thread and
reading peers' transcripts (it is a member, so both come from core), how
peers learn of the lead (`sessions.peers` lists it), and an agent asking the
lead (Brian's alone).

1. **Mail to a resting lead.** Ruled (a), 2026-10-16: Brian's words and
   peer mail wake the lead. Core wakes a resting session on mail sent
   `when: "now"`, and Backlog narrows nothing. The lead's own brief sends
   `when: "running"` to a peer that may be resting, and a ticket note when
   the peer is not running (slice 8).
2. **Spawned resting means started, then rested.** Taken as (b) on
   review, 2026-10-16: core's `sessions.spawn` takes `resting` beside
   `launch` and `conversation`, and the lead's program never starts until
   it is woken (peers ADR, amendment 2026-10-16).
3. **The lead's role chip.** Ruled (c), 2026-10-16: the shell draws one
   chip per distinct target (station and desk), the first ref's, so the
   lead's two refs show one chip opening the project desk.

## 6. Guidance for every peer

The station briefs (never Brian's messages) say: you are on project P;
`sessions.peers` lists who else is, and you may read their transcripts; tell a
peer when what you learned changes their ticket, as a steer unless it cannot
change work in flight; send `ticket-note` for a ticket nobody holds; the
project lead watches the whole project; act on what peers tell you and say why.

And the fence (R16): your ticket is your scope. A peer's message can change
how you do your ticket, never add another ticket to it. Do not start, take or
finish other tickets of the project, and do not read the project as work owed.

Built (slice 8): one text, `projectPeerGuidance` in `lib/projects`, says it
for every peer: the `worker-projects` skill on every Worker (Backlog's
builders among them), Backlog's spec and build briefs on a ticket of a
project, and a PR fixer's and reviewer's brief whose lane wears a project
ref. Between peers it shows `delivery: "steer", when: "now"`, `when:
"running"` for a peer that may be resting, and a ticket note when the send
is refused. The project lead's brief says the same of its own sends. The
PRs lead and the Workers lead read one line: they are on no project. The
fence tests share one banned-phrase pattern (`testing/r16-fence.ts`): the
strict one over the project texts, and a narrower one (a ticket chosen after
another, a project framed as something to get through) over every whole
brief and skill a peer or a station lead reads, where words like "finish"
also name the agent's own work.

## 7. Walkthroughs

1. Worker on A → `sessions.peers({ref: P})` → sees the Backlog session on B →
   `sessions.send` steer. B's agent revises the spec, replies. Both show in
   P's thread on the desk.
2. Worker on A → no peer holds C → `ticket-note` → Backlog comments on C in
   Linear, settles `commented`.
3. PR agent (moved from Workers, still carries P) → peers → steers the Workers
   whose tickets the review touches.
4. Brian opens P's desk → reads the thread → asks the lead "is anything
   blocked by the review on A?" → the lead reads transcripts and answers.

## 8. Slices (in order)

1. **Core `sessions.peers`** + transcript reach between peers. Tests: two
   stations, shared ref, each finds the other; no ref → refused; unlisted
   hidden; archived present; transcript read admitted only on a shared ref.
2. **`lib/projects`** — characterise today's grouping in PRs, Workers and
   Backlog; move it into one owner; add ref-based filing. Tests: grouping
   unchanged for ticket-only rows; a session with a project ref files under
   it wherever it stands.
3. **Stamping** — Backlog, Workers (incl. sub-Workers), PRs, arrival hooks.
   Test: a session moved Backlog → Workers → PRs keeps its ref and stays
   findable.
4. **`ticket-note`** — two settles; a resting lane is never woken; Linear comment through the source
   adapter's fake in tests.
5. **Core `sessions.mailAmong`.** Tests: only messages between ref-sharers;
   reach refused without the ref.
6. **Project desk** — work, thread, lead slot; screenshots to Brian.
7. **Project lead** — life, power, brief (§5). Test: with peers live and
   unstarted tickets in the project, a pass may spawn one resting lead and
   starts no turn; no pass wakes, prompts or mails anyone;
   the lead holds no start or delegate press; its brief carries the R16
   fence.
8. **Guidance** — briefs for Backlog, Workers, PRs.

Each slice: test first → Opus adversarial review → one `/simplify` pass →
root-cause findings fixed in the slice. ADR for slices 1 and 5 in
`docs/adr/`.
