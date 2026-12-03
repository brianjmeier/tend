# DK-12 — A card may name a file that is not on disk, and everyone should know it

ID: DK-12
Status: in-review
Status was: built — evidence below
Created: 2026-09-11
Type: task
Priority: unprioritized
Blocked by: none — [DK-04](04-cards-are-a-drag.md) is landed
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian, 2026-09-11, on seeing *"Could not open the file: The file machine does not match this
context's machine (brian@dev-brian)"* from pressing an agent's card:

> I think the issue is the tool relies too much on the agent there. We should let the agent decide
> the machine and we should fix with better tool output that if the agent points to a file that's
> not on disk it should know that I won't be able to open it. This should also reflect on the file
> card on the UI so I know. The agent can later decide if it need to checkout to put them in disk
> (and this should hotreload the state of the cards and the file explorer) or just stay where it is
> because it makes sense to mention a file that's on another branch in this context.

The reframing is the ticket: **a card naming a file that is not on disk is a legitimate state, not
an error.** Pointing at a file on another branch is a reasonable thing to do in a conversation. What
is wrong today is that nobody is told — not the agent writing it, not the person pressing it.

## Problem

Four separate gaps, found while tracing the report:

1. **`board.patch` returns `Promise<void>`.** It can tell the agent nothing. There is no channel for
   "that card is fine, this one names a path I cannot see".
2. **The two places that teach the agent disagree.** `board.patch`'s own description in the tool
   catalogue (`packages/tend/src/index.ts`) documents the file card in full — fields, what `range`
   means, that `revision` is a fact to compare. The `tend-board` skill
   (`packages/tend/src/agent-guidance.ts`) lists `rect`, `ellipse`, `diamond`, `text`, `arrow`,
   `line` and `path`, and no `file`. So the agent IS taught the card, by the catalogue; the prose
   guide it reads alongside simply does not know the card exists. *(Corrected 2026-09-11: I first
   wrote that the agent was never taught it at all. That was wrong — I had grepped only the
   skill.)*
3. **The card looks identical either way.** `BoardCanvas` draws a file card from `source` and
   `range` alone. A card pointing at something that is not there is drawn exactly like one that is,
   so the first sign of trouble is a failed press.
4. **Pressing it produces a raw backend sentence.** `desk-backend.ts:146` refuses any explicit
   machine that is not the session's, and the desk's card handler is the only caller of `openFile`
   that passes a machine from data rather than `session.machine`. The person sees an internal
   sentence about machine identity where the true statement is "that file is not here".

## Outcome

The agent decides what a card names — machine included, uncontested. Everything else stops
pretending it cannot tell whether that thing is reachable:

- **The tool answers.** `board.patch` tells its caller, per file card, whether the path it names is
  readable on the machine it names. Not a refusal: the patch still applies. The agent learns at
  write time that the person will not be able to open it.
- **The card says so.** A card naming something unreachable is drawn as such — it still names its
  file and lines, it just does not pretend they can be opened.
- **The press says so.** Pressing an unreachable card explains in the desk's own words rather than
  surfacing the backend's machine sentence.
- **The agent may fix it or leave it.** Checking the file out is one reasonable answer, and so is
  leaving it — a file on another branch is often exactly what a conversation is about.
- **When it is fixed, the desk notices.** Cards and the file explorer pick up a working tree that
  changed, without the person reloading anything.

## Acceptance criteria

- [x] The desk never overrides what the agent put in a card. The machine on the card is the machine
      the card names.
- [x] `board.patch` stops returning `void` and answers, per file card in the patch, whether the
      machine it names is the session's — so a card the person will not be able to open says so at
      write time. The patch still applies either way: this reports, it does not refuse. It does NOT
      claim anything about the path being on disk; the daemon cannot know that (question 3).
- [x] The `tend-board` skill documents the `file` card, so it stops disagreeing with the tool
      catalogue: its fields, that `range` is what makes it "these lines", that `revision` is a fact
      to compare and not an address to fetch, that a card MAY name something not on disk and that
      this is allowed, and that the agent should confirm the path with its own tools before
      pointing — because Tend cannot, and the patch's answer only speaks about the machine.
- [x] A file card whose target is unreachable is drawn differently on the board, legibly in both
      appearances, and says which of the two it is: not on this machine, or not at this path.
- [x] Pressing an unreachable card explains it in the desk's language and does not surface the
      backend's machine sentence. It still opens the file region (DK-04's fix), because the region
      is where the explanation belongs.
- [x] A card that IS reachable is unchanged — no new decoration, no extra read on the happy path
      that a press did not already make.
- [x] When the working tree changes so that an unreachable card becomes reachable (or the reverse),
      the cards on the board and the file explorer both follow, without a reload — driven by the
      agent saying it changed the tree (Brian's call: the agent signal, not a watcher). The ticket
      and the skill both say plainly that a change made outside Tend is not seen until something
      next asks. *(Amended 2026-09-23: since the desk's git poll landed (`cba74dea`,
      `desk-tree-status.ts`), "something next asks" includes the desk itself — every few seconds
      while the file region is open and the window in front, at once when the window comes back,
      never while nothing on the desk is looking. The `tend-board` skill and the `filesMoved`
      description now say exactly that, and a test pins the skill's sentence
      (`agents.test.ts`). The editor follows too: a file the region held but could not read is
      asked for again when the tree moves — `worker-desk.test.tsx` "the tree moving also asks
      again for the file the region holds but could not read".)*
- [x] Checking reachability costs a bounded amount: a board of N file cards does not become N reads
      on every render, and a remote machine is not asked once per card per second.
- [x] Rendered evidence: one board carrying a reachable card and an unreachable one side by side, in
      both appearances; and the same board after the file arrives.

## Open questions / prerequisites

**1. What signals that the working tree changed?** THERE IS NO FILE WATCHING ANYWHERE IN THE REPO
TODAY — no `fs.watch`, no `notify`, nothing, on either side of the wire. So the hot reload is a new
capability, and it has two honest shapes:

- **The agent's action is the signal.** The agent checked the file out, so the agent — or the verb
  it used — says so, and the desk re-checks its cards and refreshes its listings (`listings` already
  has a `refresh`). Cheap, no new daemon machinery, works the same on a remote machine. It covers
  only changes Tend hears about: a checkout the person does in their own terminal would not show
  until something else asked.
- **A real watcher in the daemon.** Catches every change whoever made it. It is a new subsystem —
  cross-platform, and over ssh for remote machines, with its own lifecycle and failure modes. Much
  larger, and the first thing in Tend that watches a filesystem.

**Brian, 2026-09-11: the agent signal.** A change made outside Tend is not seen until the next
ask, and the ticket says so rather than implying a watcher.

**2. Does `board.patch` stop returning `void`?** Telling the agent per-card status changes the verb's
answer, which is protocol: the wire, the catalogue and the skill all move together. The alternative
is a separate read the agent makes after patching, which is a second round trip for something the
daemon already knew at write time. **Brian, 2026-09-11: change the answer.**

**3. RESOLVED, and it splits the work in two — THE DAEMON CANNOT CHECK DISK.** Reading a
workspace file is not a daemon capability. `filesRead` / `filesList` are implemented only in
authored context code (`examples/contexts/files/tend.context.ts`,
`examples/contexts/brian/contexts/workers/context.ts`); the daemon's own `machine-files.ts` is an
attachment store with leases, not workspace access. So `board.patch` — a daemon verb — has no way
to ask whether a path is on disk, and making it ask the session's context would put workflow
meaning inside Tend core, which D-01 forbids.

What each layer can honestly answer:

- **The daemon, in `board.patch`'s answer: the machine.** It knows the session's machine, so it can
  say that a card names a machine this session is not on — and that the person therefore cannot
  open it from here. This is EXACTLY the reported failure (`dev-brian` against
  `brian@dev-brian`).
- **The agent, with its own tools: the path.** An agent writing a card has a shell in the
  workspace. It knows whether a path is on disk far better than Tend does, and needs no round trip
  to find out. The skill tells it to look before it points.
- **The desk, through the context's own `filesRead`: the card and the press.** The UI already has
  the one thing that can read the file, so the card's drawn state and the press's explanation come
  from there.

A context may only read its own machine — that guard is right and is not being loosened.

## Design reference

[§8 of the desk design](../design.html) draws the file card. This ticket does not change the card
that works; it draws the one that cannot.

## Comments

2026-09-11 — Opened out of a bug Brian hit on main. The half of that bug that was unambiguous — a
card press not opening the file region it sends the file to — is fixed in [DK-04](04-cards-are-a-drag.md).
The half that was a design question is this ticket, and Brian's answer changed its shape: not
"refuse the mismatch" or "ignore the card's machine", which were the two I offered, but "let the
agent decide, and tell everyone the truth about what it decided".

## Built

2026-09-11, in two commits: the telling, then the showing.

**`board.patch` answers** `{cards?: [{id, machine, onThisMachine}]}` — one per file card added or
replaced. The patch still applies; a card naming somewhere else is allowed. It speaks only about
the machine, for the reason in question 3: the daemon cannot read a workspace file, and making a
core verb ask a session's context would put workflow meaning in Tend core. The path half went to
the agent, which has a shell, and the skill now tells it to look before it points.

**The card says so.** `FileCard` takes a `reach` and draws `away` / `gone` as an outline — dashed,
its name muted, the reason leading the source line and the source kept after it, because which
checkout a card meant is still the useful half. Its label carries the reason too, for a hand that
cannot see the dashes.

**`"here"` costs nothing**, which is what keeps criterion 6 honest. The board holds no opinion
about files and makes no reads to draw itself: it asks the desk, once per card, through `reachOf`.
A board lent no answer draws every card exactly as before. The desk's answer is a comparison
(`away`) or a memory of a press that failed (`gone`) — never I/O.

**The press explains.** A card naming another machine no longer asks for a read it knows will be
refused: the desk says *"gc-case.ts is on laptop; this Worker is on local. A desk opens files from
its own machine only."* rather than surfacing `desk-backend.ts`'s sentence about machine identity.
It still opens the file region first, because that is where the explanation belongs.

**The hot reload is the agent's word.** `filesMoved` — a new action with `access: "context"`, so an
agent may call it and the user may not — says the agent moved its own tree. It reads nothing and
changes nothing; the value MOVING is the whole message, strictly increasing so two in one
millisecond still differ. The desk lists its folders again (the open ones included, since the tree
is where the folds are known) and gives every card it had written off its chance back. Tend watches
no filesystem: a checkout made in someone's own terminal is not seen until something next asks, and
both the ticket and the action's own description say so. *(2026-09-23: the desk's own git poll is now
one of the things that asks — see the amendment under the acceptance criteria — and `filesMoved`'s
description no longer calls itself "the only way the desk hears".)*

### Tests

- `session-boards.test.ts`: the patch answers `onThisMachine` per card and the card still lands;
  `replace` re-judges; a patch with no cards answers `{}`.
- `BoardCanvas.test.tsx`: an unreachable card carries `data-file-card-reach`, its source line leads
  with the reason, its label says why — and with no answer from the desk a card is drawn exactly as
  it was.
- `worker-desk.test.tsx`: pressing an off-machine card opens the file region, explains, and makes
  NO read; an agent saying the tree moved gives a written-off card its chance back and lists the
  folders again.
- `desk-backend.test.ts`: only an agent says its own tree moved, the value always moves, a Worker
  with no workspace may still say it, and it leaves with its session.

### Evidence

`state=desk-cards&layout=x1workers&ui=board`, 1440×900. One board, three cards, one desk: the
Worker is on `local`, and the third card names `laptop`.

![Cards the desk can open, and one it cannot — light](../evidence/dk-12-cards-light.png)

![The same board, dark](../evidence/dk-12-cards-dark.png)

*`focus.ts` and `prefetch.ts` are on this machine and are drawn exactly as DK-04 drew them.
`gc-case.ts` is dashed and muted and reads `not on this machine · laptop · dashb…` — it still names
its file and its lines 40–52, it has just stopped looking like something that opens.*

~~**Not shot: the same board after the file arrives.** The criterion asked for it; staging a fixture
whose tree changes mid-frame is not something the camera can do, so the after-state is proved in
`worker-desk.test.tsx` instead.~~ **Shot 2026-09-23**, through the harness with a tree that moves
under the desk (`state=desk-cards-arrival&layout=x1workers&ui=cue`, 1440×900; the fixture's git
answers the checkout on its first poll a beat after a read of the card's file has failed, keyed on
the press so the camera cannot race the poll):

![The card pressed before its file is on disk](../evidence/dk-12-card-not-on-disk.png)

*`gc-case.ts` names this Worker's own machine and a path that is not there yet: pressed, the file
region says so in the machine's words and the card is drawn dashed, `not on disk`.*

![The same board after the file arrives](../evidence/dk-12-cards-arrived.png)

*The desk's next poll sees the tree move (the eyebrow now reads `brian/gc-case-focus · 3`): the
card is drawn openable again without a press, and the file region, which had been asked for that
file and refused, asks again and opens it at the lines the card names.*

The two standing frames above were re-shot the same day: the fixture's reachable cards had said
`local` while the Extract Worker moved to `dev-brian`, so they had been drawing as "not on this
machine" since; they name the Worker's own machine now.

### Historical planning-branch notes carried from 242d0cac4

**Not shot: the same board after the file arrives.** The criterion asked for it; staging a fixture
whose tree changes mid-frame is not something the camera can do, so the after-state is proved in
`worker-desk.test.tsx` instead — the card goes from written-off back to openable on the agent's
word, and the folders are asked for again. Said here rather than left looking photographed.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: M · Haiku 4.5 · low effort — Confirmed in code (onThisMachine in apps/daemon/src/sessions/session-boards.ts, tested in session-boards.test.ts); closing pass only.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (not merged yet):
  - #7b: the `tend-board` skill and the `filesMoved` description now say how a change made outside
    Tend reaches the desk (the git poll, and the agent's word). A test in `agents.test.ts` pins it.
  - #9b: "the same board after the file arrives" is shot as `dk-12-card-not-on-disk.png` and
    `dk-12-cards-arrived.png`.
  - Found while shooting, and fixed: the editor re-reads a file it could not read when the tree
    moves. The fixture's cards now name the Worker's machine, and the light and dark frames are
    re-shot.
  - The ticket-text edits were made on the branch.
- **Closes when `claude/close-gaps-desk` merges.** Nothing is needed from Brian.
