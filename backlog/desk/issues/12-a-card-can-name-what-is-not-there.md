# DK-12 — A card may name a file that is not on disk, and everyone should know it

ID: DK-12
Status: needs-info — two mechanism questions below
Type: task
Priority: unprioritized
Blocked by: none — [DK-04](04-cards-are-a-drag.md) is landed
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian, 2026-09-11, on seeing *"Could not open the file: The file machine does not match this
context's machine (brian_theoai_ai@dev-brian)"* from pressing an agent's card:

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
2. **The agent was never taught the file card.** `packages/tend/src/agent-guidance.ts` — the
   `tend-board` skill — documents `rect`, `ellipse`, `diamond`, `text`, `arrow`, `line` and `path`.
   There is no `file` in it. DK-04 added the shape and left its only writer uninformed; agents are
   using a shape whose contract was never written down for them.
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

- [ ] The desk never overrides what the agent put in a card. The machine on the card is the machine
      the card names.
- [ ] `board.patch` returns, per file card in the patch, whether it is readable — enough for the
      agent to act without a second call. The patch still applies either way: this reports, it does
      not refuse.
- [ ] The `tend-board` skill documents the `file` card: its fields, that `range` is what makes it
      "these lines", that `revision` is a fact to compare and not an address to fetch, and that a
      card may name a path that is not on disk — with the answer above saying when it does.
- [ ] A file card whose target is unreachable is drawn differently on the board, legibly in both
      appearances, and says which of the two it is: not on this machine, or not at this path.
- [ ] Pressing an unreachable card explains it in the desk's language and does not surface the
      backend's machine sentence. It still opens the file region (DK-04's fix), because the region
      is where the explanation belongs.
- [ ] A card that IS reachable is unchanged — no new decoration, no extra read on the happy path
      that a press did not already make.
- [ ] When the working tree changes so that an unreachable card becomes reachable (or the reverse),
      the cards on the board and the file explorer both follow, without a reload. **Mechanism is an
      open question — see below.**
- [ ] Checking reachability costs a bounded amount: a board of N file cards does not become N reads
      on every render, and a remote machine is not asked once per card per second.
- [ ] Rendered evidence: one board carrying a reachable card and an unreachable one side by side, in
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

I would take the first and say plainly in the ticket that a change made outside Tend is not seen
until the next ask. Brian's call.

**2. Does `board.patch` stop returning `void`?** Telling the agent per-card status changes the verb's
answer, which is protocol: the wire, the catalogue and the skill all move together. The alternative
is a separate read the agent makes after patching, which is a second round trip for something the
daemon already knew at write time. I would change the answer. Brian's call.

**3. What does "readable" mean for a card on another machine?** A context may only read its own
machine — that guard is right and is not being loosened. So a card naming another machine is
unreachable *from here* by construction, and needs no read to determine. Only a card on this
machine needs the path checked.

## Design reference

[§8 of the desk design](../design.html) draws the file card. This ticket does not change the card
that works; it draws the one that cannot.

## Comments

2026-09-11 — Opened out of a bug Brian hit on main. The half of that bug that was unambiguous — a
card press not opening the file region it sends the file to — is fixed in [DK-04](04-cards-are-a-drag.md).
The half that was a design question is this ticket, and Brian's answer changed its shape: not
"refuse the mismatch" or "ignore the card's machine", which were the two I offered, but "let the
agent decide, and tell everyone the truth about what it decided".
