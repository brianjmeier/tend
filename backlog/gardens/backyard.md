# The Backyard: where snoozed gardens wait, working slowly

Design for [GDN-01](issues/01-a-backyard-garden-keeps-gardens-for-later.md). Written 9 Dec 2026 from Brian's words of that day, and ruled by him the same evening. Sections 1 to 8 are the design that realises those rulings, rewritten the same day and revised after a cold review; the earlier draft is in the history at 46071b3531. Where a section disagrees with a ruling, the ruling wins. R15 and R16 settle the two places where the design departed from a ruling's words.

## 0. Rulings, 9 Dec

Brian: "What about instead of having a backyard we just have snooze be that. When a garden is snoozed is on the backyard. And all gardens that are snoozed are organized by the backyard gardener (That's special) and are aware until when they are snoozed. But we merge the concepts and this make it impossible for work to be silent forever."

```
garden ──"snooze until Fri 9:00"──►  Backyard (its machine's, last in the sidebar)
                                       ├─ Theo PRs        until Fri 9:00
                                       └─ Upkeep / Reed   until 15 Dec
                                     Backyard Gardener (special): tells each
                                     Tendy "snoozed until <time>", organizes
                                            │
                       snooze ends ◄────────┘
garden goes back to its place ──► one summary notice; its asks call on you again
```

| # | Ruling |
|---|---|
| R0 | One concept. A snoozed garden is in the Backyard, and a garden in the Backyard is snoozed. There is no "calls on you only when you look" setting: every snooze has an end, so no work stays silent forever. Storage for later is a long snooze. |
| R1 | Snooze is a setting on any garden: snoozed until a time, or not. There is no "remind by" (Q2). |
| R2 | The end is chosen from presets (Later today, Tomorrow morning, Next Monday, In a week) or a picked date. There is no "forever". Wake now ends the snooze early. |
| R3 | Snoozing moves the garden into its machine's Backyard, at the bottom of the sidebar. When the snooze ends it goes back where it was. Each machine has one Backyard and one Backyard Gardener (Q11). |
| R4 | A snoozed garden keeps working slowly. The pace lives in his config: 3 turns at once and no rest (Q8). |
| R5 | While snoozed, nothing in it calls on him: no halo, no T stop, no notification, no place in Home's Needs you. |
| R6 | A question only he can answer: where it can, the Tendy takes the safest choice it can undo, goes on, and leaves the question open to change. Where it cannot, it waits, listed first on the Backyard's board. Either way the question reaches him when the snooze ends (Q3). |
| R7 | Program asks stay quiet and are listed first on the Backyard's board, and the keeper skips that Tendy (Q4). Safety's refused-call asks stay quiet too, and Safety still decides every call (Q5). |
| R8 | When a snooze ends he gets one summary notice ("Theo PRs is back: 3 decisions made alone, 1 question waiting"), and its open asks call on him again (Q6). |
| R9 | An agent may snooze a garden, but it asks him first and gives its reason (Q10). |
| R10 | No spend budget for now: the pace is enough (Q9). |
| R11 | Automations is independent of snooze (Q14). |
| R12 | Moving into the Backyard is the snooze itself, so code does it and no Gardener agrees. Moving out is the wake (Q12). `stands` is dropped: the Backyard is last by construction (Q13). |
| R13 | Order of work: snooze, the Backyard, pace and the wake notice first. The Gardener's organizing (shelves, duplicates, dependencies) is the next slice. |
| R14 | It is built in one workflow, slice by slice. Each slice gets tests, a cold review and a design look, and he sees screenshots before any UI lands. |
| R15 | Tend's own code tells each Tendy "snoozed until": one fyi at the snooze, at a change of its end and at the wake, and `garden.about` says it after. The Gardener organizes only (B1, ruled 9 Dec). |
| R16 | Snooze is one record on the roster, written in one commit with the move, through the one tool `garden.snooze`. He sees and changes it on the sidebar row and the proposal card. It is not in the settings list (B2, ruled 9 Dec). |
| R17 | The machine you sit at tells each linked machine the person's zone, the one the page told it, whenever it changes and whenever a link connects, in the background, so the page's write never waits on a link. Nothing in Settings: a devbox garden's "Tomorrow morning" is his morning (ruled 9 Dec). |
| R18 | Where no page has told a zone, a preset is read in the machine's real zone, which the injected clock reads, never `TZ` (ruled 9 Dec). |
| R19 | A Tendy's snooze proposal whose time passes unanswered lapses: the card leaves at its time, and the Tendy hears that it lapsed so it can ask again. A yes that races the lapse is refused, and the Tendy hears it once. A proposal the person overtook by snoozing the garden themselves leaves quietly (ruled 9 Dec). |
| R20 | When the Home setting for the Backyard's role changes its Tendy's role, the Tendy hears the plain words of a role change, "Your role changed from gardener to builder.", never the setting (ruled 9 Dec). |
| R21 | While a garden sleeps, the Backyard holds its place on the roster, but who is above it does not change: the Tendy whose garden it grew in still chooses its repository, changes its role, ends it, moves its worktree and proposes its deletion, and mail names it as above. The Backyard's Tendy gains no authority over a snoozed garden. One roster function, `tendyAbove`, answers "who is above" for every check (ruled 9 Dec). |
| R22 | A lapsed proposal reaches its Tendy as mail, which wakes it: an idle Tendy takes a turn and can propose again. It never rides its next turn as an fyi (ruled 9 Dec). |
| R23 | The page writes the person's zone again whenever the window gains focus or is shown, not only at start. The write is cheap, never waits on a link, and is made only when the zone differs from the last one written (ruled 9 Dec). |
| R24 | When the garden a sleeping garden grew in ends, the garden above it becomes the living garden it would wake into: that garden's Tendy holds every right R21 names, and the ended Tendy is above no one (ruled 13 Dec). |
| R25 | A sleeping garden's Tendy may start a new Tendy beside itself, in the garden it grew in, never in the Backyard (ruled 13 Dec). |
| R26 | Sight is not authority. The Backyard's Tendy sees and reaches the gardens it holds: it lists them, reads their results and boards, mails them and broadcasts to them. It gains no right from above: it chooses no repository, changes no role, ends, renames, moves or proposes the deletion of none, moves no worktree or reading, and mail never names it as above. The garden each grew in keeps both. Sight and authority are two notions with one owner each (ruled 13 Dec). |
| R27 | While a snoozed Tendy's question waits, its sidebar row, its plot card and its header show a quiet "waits for the wake" in place of "Idle": the muted voice, with no halo, no needs look, no T stop and no notice, so it never looks like it calls (R5). A snoozed Tendy with no question waiting shows its real state. It is one face beside "needs you" in `packages/view/src/index.ts`, and its words stay apart from pace's "waits for a free turn" (ruled 13 Dec). |

## 1. What the rulings subtract from the draft

The draft of 9 Dec built a quiet garden out of several new core parts. R0 makes snooze the one concept, so most of them go:

| Draft part | Now |
|---|---|
| "Calls on you: always / when you look", a setting read up the tree | **Gone.** Being in a Backyard is the quiet (R0, R5). `callsOnYou` (SIDE-02) reads snooze instead of a second setting. |
| `messages.ask` refuses `wait: blocks` in a quiet garden | **Gone.** R6 lets a Tendy wait when no safe choice exists. The ask is accepted, and its answer says when he will see it (4.7). |
| Mail out of a quiet garden refused toward fyi | **Gone.** No ruling asks for it (section 7, Q4). |
| Spend fact per Tendy, a daily budget | **Gone** (R10). |
| Pace with a rest between turns | **Halved:** turns at once only, no rest (R4). |
| `stands` (always last) | **Gone** (R12): the sidebar draws each Backyard after the tree by construction. |
| Keeper, shelves, duplicates, dependencies | **Moved** to the organizing slice in his folder (R13). |
| Storage as a "Resting" shelf | **Gone:** storage is a long snooze (R0). |
| A wake tool beside the snooze tool | **Folded:** `garden.snooze` with `until: awake` is the wake (4.4). |

GDN-18's one move and kept sibling order stay. Snooze writes through them without the Gardeners' handshake (R12).

## 2. The whole of it, in one picture

```
 person / Tendy                         daemon of the garden's machine
 ─────────────                          ─────────────────────────────────────────────
 garden.snooze(of, until, why) ──►    person: done at once
   until = a preset | a moment |       Tendy:  a proposal card; his yes runs it as him (R9)
           awake                       preset → instant by one function, his zone (4.4)
                                           │
                                           ▼  one commit
                                       roster/snoozes[garden] = id, until, its place
                                       record.parent = this machine's Backyard
                                           │
         ┌──────────────────┬──────────────┼───────────────────┬────────────────────┐
         ▼                  ▼              ▼                   ▼                    ▼
  settings: read     view: snoozeOf   turns: paced hold   wake clock (serve      fyi to each
  through where it   callsOnYou =     atOnce running      scope, injected        Tendy in it
  grew, not the      false (R5)       turns per           clock): checks often,
  Backyard (4.1)                      Backyard (R4)       overdue ones at start
                                                               │
                                                               ▼  one commit
                                                 back to its place; roster/snoozes[garden]
                                                 removed; roster/woken[garden] written
                                                               │
                                                               ▼
                                                 one notice, keyed by the snooze id (R8);
                                                 roster/woken[garden] cleared
```

## 3. Each ruling, its seam

Line numbers were read for this design at 46071b3531. "Core" is Tend; "his" is his folder `tend-gardens/` or his Home settings.

| R | Seam | File:line | Exists | Where |
|---|---|---|---|---|
| R0 | Snoozed ⇔ under a Backyard: one record written with the move | roster parts, `apps/daemon/src/tendies/index.ts:427` (INDEX), `:2042-2063` (move) | move yes; `roster/snoozes` new | core |
| R1 | Snooze is the roster record, changed by one tool (R16) | `toolkits/garden/index.ts` | record and tool new | core |
| R2 | Presets and a picked moment; one function turns a preset into an instant | the `moment` control, `packages/protocol/src/settings.ts:20, 75, 250`; drawn by `MomentField` in the person's zone, `apps/app/src/settings/kind-fields.tsx:84, 99`; `momentOf`, `packages/view/src/item-fields.ts:198` | moment yes; presets new | core |
| R3 | One Backyard per machine; the exact place kept and restored; settings read through where it grew | `packages/protocol/src/garden-tree.ts:53-66` (`orderRefusal`, `orderedAfter`); Home's record made without a launch, `tendies/index.ts:1068-1094`; `above` passed to settings, models, repository and the change reach, `apps/daemon/src/compose.ts:412, 556, 796, 812`, from `apps/daemon/src/machines/shown.ts:89` | order yes; Backyard and `grownAbove` new | core |
| R4 | A `paced` hold, counted per Backyard over running turns; the count is a setting | `apps/daemon/src/turns/index.ts:50` (HeldWhy), `:52` (Holding), `:477-485` (holdNow), `:906-951` (delivered); the roster's `state`, `tendies/index.ts:742-757` | hold yes; `paced` new | core mechanism, his value |
| R5 | `callsOnYou` reads `snoozeOf` | `packages/view` (SIDE-02, in flight); today `packages/view/src/fill.ts:192-200, 245`, `apps/app/src/descriptions/live.tsx:97-123` | SIDE-02 | core |
| R6 | The ask is accepted; its answer names the wake | `apps/daemon/src/asks/index.ts:709` (raise), `:723` (revise) | yes | core |
| R7 | Program and Safety asks quiet, first on the Backyard's board | a shipped board component, `packages/protocol/src/garden-starter-boards.ts:30-55`; `fill.ts:392, 406` (a board's asks); `apps/app/src/descriptions/region-kinds/regions.tsx:201-213` (NeedsYou counts blocking first) | asks yes; the `snoozed` board new | core |
| R8 | One summary notice, raised as Tend's trouble on the woken garden, kept until raised | `packages/tend/src/moves.ts:24, 66-74` (`raise`, `noticeOf`); `apps/app/src/asks/notices.tsx:57-93` (`known`) | yes; `roster/woken` new | core |
| R9 | A Tendy's snooze or wake is a proposal with its why | `apps/daemon/src/compose.ts:599` (proposal sources), `apps/daemon/src/proposals/tendies.ts:6-22` (`deletionsProposed`) | yes | core |
| R10 | No budget | none | none | none |
| R11 | Automations untouched: it is read through where the garden grew (4.1) | `apps/daemon/src/listeners/index.ts:327` | yes | none |
| R12 | Snooze and wake skip the handshake; a move into or out of a Backyard is refused toward them | `tendies/index.ts:2034-2040` (`movable`, which the handshake reads too); `fill.ts:208, 232` (Grows in choices) | yes | core |
| R13 | Slice order | section 5 | none | none |
| R14 | One workflow; review and screenshots per slice | section 5 | none | none |

## 4. How it works

### 4.1 The snooze record, and where a snoozed garden reads its settings

```
roster/snoozes = { [garden: TendyId]: Snoozed }       one part per daemon
roster/woken   = Awoke[]                             the notices owed, one per wake (4.9)

type Snoozed = {
  id: SnoozeId                       from world ids; keys the fyis and the notice
  until: At                          the wake, an instant
  at: At; by: Hand; why: string      who snoozed it and why ("" from the person)
  place: {
    parent: TendyId                  where it grew
    earlier: readonly TendyId[]      its siblings before it, nearest first
    above: readonly TendyId[]        grownAbove(parent), nearest first: never a Backyard
  }
}
```

- **Per garden, not up the tree.** A garden inside a snoozed one is snoozed because it stands under the Backyard, not because it inherits a value. Inheriting would give a child a "snoozed until" that is not where it stands, the second truth R0 rules out.
- **One owner, one commit.** The record lives on the roster, beside the parent it changes. Snooze, a change of its end, and wake each write record, parent and INDEX in one `writer.commit`, so "snoozed" and "in the Backyard" never disagree, not even across a crash. `RosterEntry.snooze` (4.6) and `Data.snoozes` (4.2) are reads of this record for the SDK and the page; neither is written.
- **Settings follow where it grew.** Settings are read up the live tree (`apps/daemon/src/settings/index.ts:200-213`, `wayUp` for inherited reach), so a garden standing under the Backyard would read Home's Safety, Programs, model fallbacks, Repository and Automations in place of its own parents'. A garden under Moss whose Safety rules allow `bun test` would lose them for the whole snooze, and its refusals would pile up quietly (R7). R4 keeps it working and R11 keeps Automations apart, so neither may change. One new function, `grownAbove(garden)`, walks up like `shown.above` (`shown.ts:89`), but where it meets a garden in `roster/snoozes` it goes on from that garden's `place.parent` instead of the Backyard. It replaces `showing.above` where a setting is read or reached: settings (`compose.ts:556`), models (`:412`), the change reach (`:796`) and the repository (`:812`). The sidebar and the view still show it under the Backyard. So nothing a snoozed garden runs under changes when it is snoozed or woken, and no move book `changes` are owed.
- **Settings on the Backyard itself** reach only the Backyard's own Tendy, since no garden reads through it.
- **Bounds.** `until` is after now and at most a year ahead. There is no forever (R2), and a year covers storage.

### 4.2 What a Backyard is in the data

| Question | Answer |
|---|---|
| What is it? | A Tendy record like any garden's head: `parent` Home, `machine` its machine, named "Backyard". It has no conversation until something mails it, as Home's record is made (`tendies/index.ts:1068-1094`). |
| How many? | One per daemon, kept in the roster part `roster/backyard` (a TendyId). A garden moves only within its machine (`garden-tree.ts:45`), so each machine snoozes into its own. |
| Created how? | By code, in the commit of the first snooze on that machine. It is never ended, moved, ordered, snoozed or given another role by a tool: each of those acts refuses it with words that name snooze or the setting below. |
| Its role? | The Home setting `snooze.role`, "The Backyard's role", declared with the existing `{ kind: "role", none: null }` control (`apps/daemon/src/settings/tend.ts:201` uses it), default the shipped `gardener`, critical. When the value changes, each Backyard here takes the new role. The setting is the one owner: `garden.changeRole` and `tendy.takeRole` (`toolkits/garden/index.ts:157-161`, `apps/daemon/src/runtime/index.ts:495-496`) refuse a Backyard with "the Backyard's role is the Home setting The Backyard's role". His Home sets `backyard`, a role in his folder (slice 6). Core never names `backyard`. |
| Its board? | A new shipped board component, `snoozed`, beside `home` and `garden` (`garden-starter-boards.ts:30-55`): Needs you first, then the gardens it holds (`tendies-started`), then its conversation. The shipped garden board puts the canvas first and fills it (`region-body.tsx:63`), so its Needs you would sit below; R6 and R7 put these asks first, so the Backyard starts from `snoozed`. His role's board replaces it in slice 6 through the existing "Board starts from" entry of Roles. |
| On the view? | `Data` gains `backyards: readonly { machine; garden }[]` and `snoozes: readonly { garden; until }[]`. Both are shipped next to `automations` (`apps/daemon/src/machines/shown.ts:120`, `packages/view/src/index.ts:80-90`). |

### 4.3 Snooze, a new end, and wake: the move and the exact place

```
snooze(G, until)                               wake(G)
  G awake:                                       G not in roster/snoozes, or ended:
    B = this machine's Backyard (made if none)     refuse "Theo PRs is awake" (a tool),
    place = { parent, earlier,                     or done with no notice (the clock)
              above: grownAbove(parent) }        p = first of [place.parent, ...place.above]
    one commit:                                      that is living and not a Backyard,
      roster/snoozes[G] = { id, until, place }       else Home
      record.parent = B                          after = first of place.earlier still under p,
    then: fyi to each Tendy in G (4.6)               else "first"
  G snoozed already:                             (if p is not place.parent: last among p's children)
    one commit: roster/snoozes[G].until = until  one commit:
    then: one fyi "now snoozed until …",           record.parent = p; INDEX: G after `after`
          the timer set again                      delete roster/snoozes[G]; roster/woken += counts
    no move, no notice, no release               then: fyi to each Tendy in G (4.6), the notice (4.9),
                                                       release G's paced turns (4.8)
```

- The roster's `move` appends the Tendy to INDEX (`tendies/index.ts:2051`) and checks `moveRefusal`, which refuses a parent on another machine (`garden-tree.ts:45`). A top-level garden on the devbox has Home on the Mac as its parent, so moving it back at wake would be refused. Snooze and wake therefore use one new roster act, `replant(tendy, parent, after)`. It writes parent and INDEX in one commit and keeps every refusal of `moveRefusal` except the machine line, because the parent is one the record already had. It also refuses any Backyard as the target, so a garden can never land in a Backyard without a record.
- A move into a Backyard or into a snoozed garden, and a move of a snoozed garden, is refused toward `garden.snooze`. The refusal is in `movable` (`tendies/index.ts:2034-2040`), which the handshake also reads. On the page, the Grows in choices leave out Backyards and what is in them (`fill.ts:208, 232`).
- When the person drags a row out of the Backyard, Tend wakes it and then moves it, as his own move, to where he dropped it. An agent does the same with `garden.snooze` `until: awake` and then `tendies.move`.
- **Ending a snoozed garden.** End's commit (`tendies/index.ts:1494-1530`) deletes `roster/snoozes[G]` and writes the ended record's `parent` as `place.parent`, so the archive remembers where it grew. Restore then follows its existing rules (`placedUnder`, `:1582-1588`): under that parent when it lives, else as those rules say. A restored garden is awake. The wake clock is set again.

### 4.4 Who snoozes, and asking first (R9)

One tool serves the page and an agent, in the `garden` toolkit (`toolkits/garden/index.ts`):

```
garden.snooze { of: TendyId, until: Until, why: string }
type Until =
  | { kind: "preset"; preset: "laterToday" | "tomorrowMorning" | "nextMonday" | "inAWeek" }
  | { kind: "at"; at: Moment }                  the existing moment: a date and time with its zone
  | { kind: "awake" }                           the wake
```

| Act | The person | A Tendy |
|---|---|---|
| snooze or a new end | done at once | a proposal: "Snooze Theo PRs until Fri 9:00? <why>", with Snooze / Keep it awake |
| `awake` | done at once | a proposal: "Wake Theo PRs now? <why>", with Wake / Let it sleep |

- **Presets are code.** One function, `untilOf(preset, now, zone)` in `packages/protocol`, beside `momentOf`, turns a preset into an instant. Later today is 18:00, or three hours on after 15:00. Tomorrow morning and Next Monday are at 9:00. In a week keeps the same time. The daemon calls it for the page and for an agent alike, with the injected clock and the person's zone, so the card confirms a time code worked out, not one a model guessed. These hours are words of the control, not his values.
- **The person's zone.** The daemon does not know it today; only the page does (`place.timeZone`, `kind-fields.tsx:99`). The page tells its zone when it connects, and the daemon keeps the last one it heard, else the machine's own zone from `world`. That is a new fact in core (section 6).
- **Reach.** A Tendy may propose for any garden on its own machine: his yes on the card is the gate R9 asks for, and GDN-18 already lets any Tendy ask to move any garden. A garden hosted on another machine is refused for now, with the words `settings.change` uses (`apps/daemon/src/settings/change.ts:185`).
- **From inside.** A Tendy standing under a Backyard is refused when it proposes for the garden it stands in or one above it: "Theo PRs is snoozed, so a proposal would wait unseen until it wakes: ask the person with messages.ask, which reaches them at the wake." R5 keeps every call from inside quiet, so such a card could never be answered in time.
- The proposal is one more source beside `deletionsProposed` (`compose.ts:599`, `proposals/tendies.ts:6-22`). Its yes runs the act as the person. The source drops a wake proposal whose garden is already awake, and a snooze proposal whose garden has since been snoozed by someone else.
- A press a Tendy draws acts as that Tendy, so it proposes too.

### 4.5 The wake clock

- **Owner.** A daemon module, `apps/daemon/src/snoozes/`, runs under `ownTask(runtime.scope("serve"), "waking snoozed gardens", ...)`, as the revival does at `compose.ts:1391`. It takes `world.clock`. Tests pass the controlled clock through the same parameter.
- **Timer.** Snoozes, new ends and wakes on one daemon run one at a time, on one chain, like the move book's `turned` (`moves.ts`). The timer follows the `arm()` pattern of the move book (`moves.ts:154-163`), but is set for the earliest `until` or five minutes on, whichever is sooner. Each time it fires it compares `clock.now()` with every `until`. A relative timer drifts when the machine sleeps or the wall clock moves, and the daemon has no hook for waking from sleep, so the check against the clock is what keeps a wake on time. It is set again after every snooze, new end, wake and end.
- **Daemon down at the wake time.** At start, the first check finds every `until` already past and wakes those gardens at once (`Math.max(0, …)`, as at `moves.ts:163`). This runs before `reviveCut` (`compose.ts:1391`), so a garden whose snooze ended while Tend was down is revived in its place, not in the Backyard.
- **Late.** Whenever a wake runs more than a minute after its `until`, the notice says so: "It woke at 9:14; its time was 9:00." When Tend was not running at 9:00, it adds "while Tend was not running".
- **The garden's machine is off.** Its own daemon wakes it when that daemon starts. The other machine shows the last snooze it heard of, as every far row does.

### 4.6 What a Tendy learns (rung 2 first)

| When | What it reads | Rung |
|---|---|---|
| Snoozed, given a new end, or woken | An fyi from Tend to each Tendy in the garden (R15): "Your garden Theo PRs is snoozed until Fri 9:00 in this machine's Backyard: you keep working, a few turns at a time, and what you ask the person reaches them when it wakes." An fyi wakes no one (`toolkits/messages/index.ts:154`). | Tend's word, at the moment it holds |
| Asking | The ask's own answer (4.7) | 2 |
| Asking where it stands | `garden.about you`: one line added to `standsWords` (`toolkits/garden/index.ts:60-68`) | 2 |
| Proposing from inside | The refusal of 4.4 | 2 |
| Meeting the word | `snooze` and `Backyard` in the glossary `toolkits/garden/words.ts` | 3 |

`RosterEntry` gains `snooze: { kind: "awake" } | { kind: "snoozed"; until: At; with: TendyId }` (`packages/tend/src/ports.ts:15-27`). `with` is the garden whose snooze holds it. `garden.about` reads it, and so does the organizing slice's keeper. Nothing goes in `tendGuidance` or in a skill.

### 4.7 Asks while snoozed (R6, R7)

| Ask | While snoozed | At the wake |
|---|---|---|
| A Tendy's, `wait: assumption` (a choice made alone) | accepted as today, quiet | calls on him again; counted "decided alone" |
| A Tendy's, `wait: blocks` | accepted, quiet, first on the Backyard's board; the answer teaches (below) | calls again; counted "waiting" |
| A program's (`askedBy: "program"`, its turn held) | quiet, first on the Backyard's board; its turn frees its paced slot (4.8); the organizing keeper skips that Tendy | calls again; counted "waiting" |
| Safety's refused call (an assumption ask, `apps/daemon/src/gate/asked.ts:173`) | quiet; Safety still decides every call | calls again; counted "decided alone" |
| A refused call on a link (`data.waiting`, `live.tsx:101-107`) | quiet | calls again |
| A Tendy's proposal (`askedBy: "proposal"`), about a garden other than its own | quiet | calls again |

For a Tendy under a Backyard, `raise` and `revise` (`asks/index.ts:709, 723`) answer `queued` with: "the person, who sees it when Theo PRs wakes at Fri 9:00. Where a choice is safe and can be undone, revise this ask with wait assumption naming it, and go on; where none is, wait." Whether such a choice exists is a judgment, so the Tendy makes it, and the tool says so at the moment it matters. Neither the messages toolkit nor Safety changes.

The asks come first because the Backyard's board is `snoozed`, whose first region is Needs you (4.2). A board's asks are its subtree's (`fill.ts:392`), and NeedsYou counts blocking asks before the ones that went ahead (`regions.tsx:203-210`). Home's board takes every Tendy (`fill.ts:392`), so its NeedsYou filters through `callsOnYou`.

### 4.8 Pace (R4)

```
deliver(T)                                              a counted turn under B stops
  T under Backyard B, not the person's words,             (ends, rests, is stopped or cut,
  turn === null, and running(B) >= atOnce               its Tendy ends, or a program ask
  ──► queue, held("paced")                                holds it), a garden under B wakes,
                                                          or the daemon starts
running(B) = Tendies under B whose turn is open,        ──► recount; release the oldest
  whose run is live, and that wait on no program ask        T held "paced" under B while
                                                            running(B) < atOnce
```

- **Core mechanism.** `HeldWhy` gains `"paced"` (`turns/index.ts:50`), and `Holding` gains `paced(tendy): boolean` (`:52`). `holdNow` (`:477-485`) and `delivered` (`:906-951`) read it beside `signedOut`. Its words go in `HELD` (`tendies/index.ts:433-440`): "a free turn in this machine's Backyard, where 3 run at once".
- **Its state (new).** No code path turns a hold into a WorkState today: the roster's `state` (`tendies/index.ts:742-757`) returns `waits` only for a fork, and otherwise takes the conversation's `idle` when no turn runs (`turns/index.ts:1317-1319`). So `state` gains one line: an idle Tendy with a paced queue returns `{ kind: "waits", forStep: A_FREE_TURN }` (Q42), the existing WorkState (`packages/protocol/src/state.ts:11`) that `faceOf` draws quiet as "waits for …" (`packages/view/src/index.ts:155-156`).
- **Counting running turns only.** A turn held on a program ask stays quiet until the wake (R7), and a turn cut by a restart keeps its edge `opened` while nothing runs (`cutHere`, `tendies/index.ts:739-740`). Counting either would let three of them stop every snoozed garden on the machine for as long as the longest snooze, which breaks R4. So the count is of turns with a live run (`runs.live`) whose Tendy waits on no program ask. When the program ask is answered at the wake, that turn goes on, so for a moment more than `atOnce` may run. A run left in the background after its turn is not counted until GDN-03 lands.
- **Release (new).** `Conversation.carry()` starts a held queue once nothing holds it, so there is no `Conversations.release` (Q41). The pacer recounts and releases on each event in the picture above, including daemon start, since the held queue is reloaded at start with nothing dispatched (`turns/index.ts:1181-1195`).
- **Revival is paced too.** Revival restarts a cut turn through `carryOn`, which never reads the holds. For a Tendy under a Backyard, revival goes through the paced hold instead, so a restart never runs more than `atOnce` at once.
- **His own words are never paced** (`isPerson`, `turns/index.ts:912`): he is looking.
- **His value.** The Home setting `snooze.atOnce`, "Snoozed turns at once", is the literal union `"free" | "1" … "10"` on a select. Its default is `"free"`, so an empty configuration is off, and it is critical. His Home sets `"3"`. The existing `count` control (`{ least, most }`) cannot say "free" without a magic number, so the select stays. There is no rest and no budget (R4, R10).

### 4.9 The wake notice (R8)

```
Theo PRs is back from the Backyard, in Moss after Quiet Heron:
3 decisions made alone, 1 question waiting.
```

- **Counts.** The wake commit counts the open asks of the woken garden's Tendies and adds an entry to `roster/woken`: the snooze id, the counts, where it went back to, and when it woke. **Decided alone** counts the assumption asks raised since the snooze, Safety's included. **Waiting** counts blocking asks and program asks. The notice also says when the place changed ("Moss had ended, so it is back in Home") and when it woke late (4.5).
- **Raised once, never lost.** After the commit, the module raises one trouble on the garden's head, with the port and shape the move book uses for a settled move (`moves.ts:24`, `noticeRaising` in `trouble.ts`): wait nothing, one option "Noted", answer within a day. Its key is `snooze-<id>-woke`. `raisedByCode` does not refuse a repeated key (`asks/index.ts:654`), so the module raises only when the head has no open ask with that key, then clears that entry by its snooze id. At start, every entry left in `roster/woken` is raised the same way. A crash between the wake and the notice therefore raises it at start, and a crash between the notice and the clear raises nothing twice.
- **One notification, not a burst.** `AskNotices` takes `quiet: (ask) => boolean` (`apps/app/src/asks/notices.tsx:57`, passed at `apps/app/src/garden-app.tsx:404-405`). Quiet asks are added to `known` and `pastTime` with no notice or card (`:77-82`). At the wake they are already known, so the one fresh ask is the summary, notified like any other. An ask that went past its time while snoozed gets no "Past its time" note: the summary covers it.

### 4.10 Nesting and Home

| Case | Ruling here |
|---|---|
| Snoozing a parent with children | Its whole garden goes with it, as a move takes it. The children are snoozed by standing under it, and their places inside it are untouched. |
| Snoozing a garden inside a snoozed one | Allowed only with an end after the snoozed ancestor's wake. It moves into the Backyard on its own, and its place is inside its parent; `place.above` is `grownAbove(parent)`, so it never holds a Backyard. When the parent wakes, the child stays. When the child wakes, it goes back inside the parent, wherever the parent is. An earlier end is refused, when it is set and when it is brought earlier: "Fern is snoozed with Theo PRs until Fri 9:00, which wakes it." A later end for the parent needs no check: a child that wakes first goes back inside it and is snoozed by standing there. |
| A child snoozed inside a parent that then ends | At the child's wake, the first living garden of `[place.parent, ...place.above]` that is not a Backyard: the parent's own place, else above it, else Home. |
| A child whose ancestor is snoozed: T key, halo, leaf, notices | Quiet. `snoozeOf(data, tendy)` walks parents to the nearest garden in `snoozes` (a new `packages/view/src/snooze.ts`, beside `automations.ts`), and `callsOnYou` reads it once. |
| A Tendy started inside a snoozed garden | Snoozed by where it stands, paced, and reading its settings through where the garden grew. |
| Home | Never snoozed. `moveRefusal` already says it grows in no garden (`garden-tree.ts:37`). Snoozing everything at once is the sidebar spec's attention modes (idea 6), not this. |
| A Backyard, a helper | Refused, with words that say why. |

### 4.11 The sidebar

```
| ⌂ Home                          |
| ✿ Moss                          |
|   ✿ Quiet Heron                 |
| ✿ Billing                       |
| ✿ Backyard                    ⋯ |   always after the tree; folded at first
|   ✿ Theo PRs          Fri 9:00  |   soonest wake first
|     ✿ Fern                      |   inside a snoozed garden: no time, it wakes with Theo PRs
|   ✿ Reed               15 Dec   |
| ✿ Backyard · devbox             |   a second machine's, named as machineOf does (fill.ts:190)
```

- `gardenTreeOf` (`fill.ts:285-289`) leaves Backyards out of `startedOf(home)` (`:178`) and returns them in a new `backyards` list. The Tree draws that list after its lines (`apps/app/src/descriptions/parts/gardens/gardens.tsx:238`), so they are last by construction and drag order does not apply.
- **The wake time** takes the place of `WaitingCount` (`regions.tsx:253`), in the meta voice: a time for today, a weekday for this week, otherwise a date.
- **The Backyard's leaf** takes working or resting from what it hides (SIDE-01). It never shows the waits look, because `callingRows` leaves it out.
- **Menus** (`apps/app/src/descriptions/region-kinds/tendy-menu.tsx:80`): every garden row has Snooze, with Later today, Tomorrow morning, Next Monday, In a week and Pick a date. A snoozed row has Wake now and Snooze until, the same list, which sets a new end in place (4.3). Each press has a glyph and a tooltip. A preset press sends the preset, not a time; Pick a date opens the existing `MomentField` in his zone.
- **Dropping a row on the Backyard** opens the same presets in place of the "Why" dialog (`gardens.tsx:247-251`).

## 5. Slices

Each slice lands alone with tests (none over 2 s, on a controlled clock), a cold review and a design look (R14). Every slice changes what he sees, so each shows him screenshots in light and dark before it lands. The order follows R13: snooze, the Backyard, pace and the wake notice, then organizing. SIDE-02 (`callsOnYou`) is being built in parallel, and only slice 2 waits for it. SIDE-03 (float and sink) is its own ticket and not part of this workflow. It also changes `gardenTreeOf`, so whichever of it and slice 3 lands second rebases onto the other, and a snoozed garden never floats.

| # | Slice | Where | Proof |
|---|---|---|---|
| 1 | **Snooze in the daemon.** `roster/snoozes`, the Backyard record, its `snoozed` board and `snooze.role`, `replant`, `garden.snooze` with presets, a moment and `awake` (the person at once, a Tendy by proposal), `untilOf` and the person's zone, a new end in place, `grownAbove` for settings, the wake clock, end and restore of a snoozed garden, the move, order and role refusals, the fyis, `RosterEntry.snooze`, the glossary words. | core; changes the page | Daemon bench on a controlled clock. G between B and C under M snoozes into the Backyard and wakes back between B and C. A setting inherited from M (Safety rules, Automations) reads the same before, during and after the snooze. A new end moves no row and raises no notice. A restart after the wake time wakes it at start, before revival; a wall clock jumped forward wakes it within five minutes, with the late words. With M ended, it lands in M's parent. F snoozed inside T, then T ended: F wakes into T's own place, never the Backyard. G ended while snoozed, then restored: awake in its old place, and the clock does not fire for it. A child's earlier end is refused. Home, a Backyard, a helper and `awake` on an awake garden are refused. A Tendy's snooze waits on the card, and the yes snoozes; a Tendy inside the snoozed garden is refused. A devbox garden under a Mac Home wakes back under Home. A preset resolves to the same instant for the page and an agent. Screenshots, light and dark: the proposal card, the Backyard's board. |
| 2 | **Quiet while snoozed** (after SIDE-02). `Data.snoozes` and `backyards`, `snoozeOf`, `callsOnYou` reading it, `AskNotices.quiet`, Home's NeedsYou filter, the ask answer naming the wake. | core; changes the page | Fake garden: an ask under a snoozed garden gives no row needs, no T stop, no notice (fresh or past its time) and no line on Home's Needs you. It is the first thing on the Backyard's board. A nested child is quiet too. After the wake its asks call again and nothing is notified. Screenshots, light and dark: a quiet snoozed row beside a calling one, Home's Needs you without it, the Backyard's board with the ask first. |
| 3 | **The Backyard in the sidebar.** Rows after the tree, wake times, menus and presets, Pick a date, dropping onto the Backyard, dragging out to wake, Grows in without Backyards. | core UI | Screenshots in light and dark with two snoozed gardens, a nested one and a second machine. The keyboard walks into the Backyard. A drag order elsewhere survives. |
| 4 | **Pace.** The `paced` hold, its `waits` state, the running count, the pacer and its events (Q41), paced revival, `snooze.atOnce`, the person's words unpaced. | core, changes the page; his value `3` | Turns bench: five Tendies under a Backyard with 3 at once are mailed together. Three start, two show "waits for a free turn", and each turn end starts the next. Three Tendies held on program asks do not stop a fourth from starting. A restart with cut and held turns runs at most 3, and releases held turns with nothing else running. A wake releases its held turns. The person's words start at once. Screenshots, light and dark: a row and the leaf saying "waits for a free turn". |
| 5 | **The wake notice.** The counts, the place and lateness words, `roster/woken`, the keyed trouble. | core; changes the page | Bench: two assumption asks and one blocking ask give "2 decisions made alone, 1 question waiting". A crash after the wake commit raises the notice at start; a crash after the notice raises no second one. The page test shows exactly one notification at the wake. Screenshots, light and dark: the notice card and its notification. |
| 6 | **Organizing: his Backyard role and toolkit.** Role `backyard` and its board: what waits first, then what was decided alone, then the snoozed gardens with their wake times. Shelves are a fact in its store. Duplicate and dependency facts come from what Tend can read (same repository and branch, a shared worktree, a stacked pull request), never from guesses. A keeper nudges one idle snoozed Tendy at a time, with the `listens` pattern of `roles/upkeep.ts:52`, and skips one held by a program ask. His Home sets `snooze.role: backyard`, `snooze.atOnce: 3` and the Roles board entry for `backyard`. | his folder | The `tests/own` loader and the fake garden: the Backyard takes his role and his board when the setting changes. A picture of the board, and an independent review of what wakes a Tendy. |

## 6. What is new, counted

| Core, new | Core, reused as it is | His folder |
|---|---|---|
| `roster/snoozes`, `roster/backyard`, `roster/woken`, `replant` | `moveRefusal`, `orderedAfter`, INDEX, end and `placedUnder` | role `backyard` and its board |
| `garden.snooze` (snooze, new end, wake) and its proposal source | the proposals card | shelves, duplicate and dependency facts |
| `untilOf` and the person's zone, told by the page | the `moment` control, `MomentField`, `momentOf` | the keeper |
| `grownAbove`, in place of `showing.above` where settings are read | settings reach and `wayUp` | values: `snooze.role`, `snooze.atOnce`, the Roles board entry |
| the wake clock module | the `arm()` pattern, `ownTask`, `world.clock` | |
| `HeldWhy "paced"`, `Holding.paced`, the pacer in `snoozes/pace.ts` (Q41), paced revival, one line in the roster's `state` | WorkState `waits`, `faceOf` | |
| settings `snooze.role` (the `role` control) and `snooze.atOnce` (a select); the role refusal in `changeRole`/`takeRole` | the `role` and `select` controls, critical | |
| the `snoozed` board component | NeedsYou, `tendies-started`, the board toolkit's components | |
| `Data.snoozes`, `Data.backyards`, `snoozeOf`, `RosterEntry.snooze` | `callsOnYou` (SIDE-02), `raise` and `noticeOf` | |
| the Backyard rows, the preset menu, `AskNotices.quiet` | WaitingCount's place, RowMenu, drop targets | |

## 7. Decisions the rulings left open, taken with a lean

Each one is written into a slice above, and Brian may overrule any of them. The two departures from a ruling's words were ruled as R15 and R16 in section 0.

| # | Question | Taken |
|---|---|---|
| Q1 | Snooze per garden or up the tree? | Per garden. Standing inside is what snoozes a child (4.1). |
| Q2 | Does an agent's wake ask first too? | Yes, as a proposal, because waking puts asks back in his loop (4.4). |
| Q3 | What is the Backyard's role, and who changes it? | The Home setting `snooze.role`, default the shipped `gardener`; his is `backyard`. The setting is the one owner, so the role tools refuse a Backyard (4.2). |
| Q4 | Is mail out of a snoozed garden held? | No. No ruling asks for it, and `callsOnYou` meets R5's list. If a woken Gardener turns out to relay Backyard news to him, that becomes a slice. |
| Q5 | Is the pace one count per machine's Backyard or per snoozed garden? | Per Backyard: "3 at once" is how slowly the whole back burner moves. Only running turns count, so a stuck turn never starves the others (4.8). |
| Q6 | Are the person's own words paced? | No. |
| Q7 | May a child wake earlier than its snoozed parent? | No: refused with words (4.10). |
| Q8 | Where does a woken garden go when its old parent has ended? | The nearest living garden above where it grew, never a Backyard, else Home, and the notice says so. |
| Q9 | Is the Backyard drawn when it is empty? | Yes, once made: it appears with the first snooze and stays, folded. |
| Q10 | How far ahead can a snooze end? | A year at most. |
| Q12 | Can a snooze's end be changed? | Yes: `garden.snooze` on a snoozed garden sets a new end in place, with no move and no notice (4.3). |
| Q13 | Does a turn held on a program ask take a paced slot? | No (4.8). |
| Q14 | What does a snoozed garden run under? | What it ran under before: settings are read through where it grew (4.1). |
| Q15 | Which gardens may a Tendy propose to snooze? | Any on its own machine; his yes is the gate (4.4). |
| Q16 | May a Tendy inside a snoozed garden propose to wake it? | No: refused toward `messages.ask`, since R5 keeps its card quiet until the wake (4.4). |
| Q17 | What board does the Backyard start with? | A shipped `snoozed` board with Needs you first, until his role's board replaces it (4.2). |
| Q18 | Which functions own R26's two notions? | `seenFrom` owns sight: where a Tendy is seen from, the Backyard it sleeps in and the garden it grew in; every list, reach and board read walks the gardens below through it. `tendyAbove` owns authority: every right and every supervisor walks it. |
| Q19 | Do gardens sleeping in one Backyard see each other? | No, no ruling gives it: two Tendies are peers when the same Tendy is above both, or one is below the other. A sleeper is seen by the Backyard's Tendy and by the garden it grew in, not by another sleeper. |
| Q20 | Where are a sleeper's asks heard? | Only looking from the Backyard or from inside the same snoozed garden (`callsReach` in `packages/view/src/snooze.ts`), so one sleeper never hears another (Q19). Needs you, Asks("inside") and a plot card measure from the garden in view, so Home's card for the Backyard stays quiet; the T key measures from Home, so it never stops at a sleeper. |
| Q21 | How does the page learn what sleeps? | Two data parts: `snoozes` (garden and end) and `backyards` (machine and garden). A far machine lists its own beside its Backyard, and an older listing reads as none. A 0.1.76 phone is served the data stream without them, so on such a phone, or from an older machine's listing, a sleeper's asks call until that side updates; the phone already must match the Mac's version. |
| Q22 | What does an ask that went ahead hear while snoozed? | Only when the person sees it: "the person, who sees it when Theo PRs wakes at Fri 9:00." The line about a safe choice is for an ask that blocks, since one that went ahead already made its choice. A revise says the same of "the changed question". |
| Q23 | What does a snoozed Tendy's row say while its question waits? | **Overruled by R27.** ~~What it would say with nothing waiting: idle, its leaf resting, and its plot card "Idle". Its question shows only on the Backyard's board and its own garden's.~~ |
| Q24 | Does a sleeper that was not revived after a restart say so on its row? | No: like its asks, the reason stays on the Backyard's board (its Needs you troubles) and leaves its row, since the red line is a call (R5). |
| Q25 | In what order does a board list the asks of the gardens inside it? | Those that block first, then those that went ahead, each in tree order, as Needs you counts them; so on the Backyard's board a question that waits is first whichever garden was snoozed first (R6). |
| Q26 | What does `secrets.ask` answer from a snoozed garden? | "the person, who sees them when <garden> wakes at <time>." with no line about a safe choice, since a secret has none. Its one-day answer time may pass while it sleeps; that only marks it past its time, quietly. |
| Q27 | What counts as a question waiting for R27, and which state does "waits for the wake" replace? | Only what asks him something, his or a helper's: an ask, a call refused on its machine, a choice of machine. A revival refused is a trouble, not a question (Q24), so it keeps "not revived after a restart". The face replaces only "Idle": a sleeper that works on, went ahead on an ask (R4, R6) or fell silent keeps that state, and its leaf agrees with its row (`faceIn` in `packages/view/src/calls.ts`). |
| Q28 | What does a Backyard's own row offer? | Its terminal, its downloads and Start over. It has no Rename, role, Grows in, order, Snooze or Archive, and its name is plain text, never a rename field, on its row and in its board's head. R, Backspace and Delete on it do nothing. The daemon would rename it, but the name is how he finds it beside a second machine's (`yard` in `tendy-menu.tsx`, `isBackyard` in `packages/view/src/snooze.ts`). |
| Q29 | Does a snoozed garden's menu offer Grows in? | No. Its row carries the gardens it may wake into (`wakesInto`) and no move targets, so leaving the Backyard is a wake, never a move the daemon refuses (`movesOf` in `packages/view/src/fill.ts`). |
| Q30 | What does dragging a sleeper out of the Backyard ask? | The Why of a move: "Wake Fern and move it into Moss?" with the verb Wake and move. The page wakes it, and asks the move only when it woke somewhere other than the drop. When it woke back inside a garden that is still snoozed (a sleeper snoozed inside another, 4.10), no move is asked, since the daemon refuses it, and the page says "Fern woke back inside Rowan, which is snoozed until Fri 9:00." When the wake came while the reason was being written, only the move is sent (`wakeInto` in `apps/app/src/garden-app.tsx`). |
| Q31 | Are Pick a date and a drop onto the Backyard one dialog? | Yes: "Snooze Moss until..." with the presets as presses and a moment below them. Snooze stays off until a moment is picked; a preset press snoozes at once (`SnoozeDialog` in `region-kinds/snooze-menu.tsx`). |
| Q32 | Does a preset in the menu show when it lands? | Yes, in the mono voice beside its name: "Tomorrow morning  Thu 9:00". It is `untilOf` in his zone at the live now, the same instant the daemon resolves, while the press still sends the preset. |
| Q33 | Where does the wake time stand on a row? | In the place of the held-calls count, in the meta voice. A sleeper is quiet (R5), so it has no count to show there. The row's accessible name ends "wakes Fri 9:00". |
| Q34 | Onto which Backyard can a row be dropped? | Only its own machine's. A drop on another machine's Backyard does nothing, as the daemon would refuse it. |
| Q35 | What can a garden inside a snoozed one do in the sidebar? | Snooze until its own end, which the daemon checks against its parent's (Q7). It has no Grows in, no order and no drop onto a Backyard: it wakes with the garden it is in. |
| Q36 | Where does Snooze sit in a row's menu? | A group of its own between the moves and Archive, as one submenu, so the menu grows by one line. |
| Q37 | How is a wake time written? | `whenWords`, as everywhere a time is spoken: "18:00" today, "Thu 9:00" this week, "25 Nov 9:00" further out. The sketch's bare "15 Dec" drops the hour, which matters for a wake. |
| Q38 | Do Home's own lists count the Backyard? | No. `startedOf(home)` leaves Backyards out for every reader (4.11), so Home's Running facts and a Home board's `tendies` list agree with the sidebar, where the Backyard stands apart from Home's gardens. |
| Q39 | Does each Snooze press have a tooltip? | No. A menu row and a dialog press carry their words and the time they land on, and a tooltip would only repeat them; tooltips stay on glyph-only presses, as elsewhere in the kit. |
| Q40 | In what order does a Backyard hold a garden with no wake of its own? | After every garden that has one. Only a Tendy the Backyard's own role starts could stand there without a snooze. |
| Q41 | What starts a paced turn once a turn is free? | `Conversation.carry()`, which already starts a held queue once nothing holds it, so there is no `Conversations.release`. The pacer (`apps/daemon/src/snoozes/pace.ts`) recounts on every change the daemon's pulse sees: a turn ends, a program asks, a garden wakes or moves, Tend starts. It then carries the turns held longest while a turn is free, and every held turn of a garden that woke. |
| Q42 | Which words say a turn waits? | The state, the row and the leaf say "waits for a free turn" (`A_FREE_TURN`), one quiet face beside R27's "waits for the wake". The queue line and the answer to whoever mailed say the longer "a free turn in this machine's Backyard, where 3 run at once". The sleeper's row shows either face on the line it already has under its name. |
| Q43 | Which held turn starts first? | The one held longest, across the whole Backyard. A held turn takes its place from one counter all conversations share, not from the clock, so two turns held in the same millisecond never tie and a clock set back reorders nothing. |
| Q44 | What do the person's words do while mail waits for a turn? | They start at once and go ahead of the held mail, which waits for the next free turn and keeps the place it had. |
| Q45 | What happens to held words of a sleeper that Tend stopped with no turn open? | At start the pacer reads each sleeper's held words and opens their runs one at a time as turns come free, so a restart never opens more than the count. Cut turns are revived as before, and the revival is a delivery that goes through the paced hold. |
| Q46 | How does `snooze.atOnce` show its values? | "No limit" for `"free"`, and the numbers 1 to 10 as themselves. |
| Q47 | Does a turn that is still opening count? | Yes. From the moment it is chosen until its program runs, it holds a turn, so two mails that arrive at the same instant cannot both take the last free one. |
| Q48 | Does a helper under a sleeper wait for a free turn? | No, and it is not counted. A helper's turn serves a turn that already holds one (a Safety reviewer judges a call of the turn it helps), so holding it would stall that turn until its check is refused after 40 s. |
| Q49 | Whose notion of "asleep" does the pacer use? | The roster's: `Tendies.sleepers()` lists the Tendies with a snoozed garden above them, the same walk that gives `RosterEntry.snooze`, without building the roster. A Tendy the Backyard's own role starts stands under the Backyard awake, so it is not paced. |
| Q50 | Does the start step read Automations? | It leaves the Tendies a restart cut to revival, which reads Automations, so a sleeper's cut turn and the words queued behind it start at start only when an awake Tendy's would. Mail held for a free turn starts whatever Automations says: without the snooze it would have started when it came (R11). |
| Q51 | What about held words found at start in a conversation already open, or a sleeper that cannot be opened yet? | An open one is carried at once, so its words wait for a free turn and say so. One that cannot be opened yet (a fork waits, Home moves) keeps its place and is tried again on the next change. |
| Q52 | When is the pacer built? | Before the door opens, beside the work it holds. Only its follow starts with the other start-up work, so nothing delivered at start runs unpaced. A pass that throws is reported and the pacer goes on. |
| Q53 | What does the wake notice say? | "Back from the Backyard: 2 decisions made alone, 1 question waiting." It does not name the garden: the notice is raised from the garden's own Tendy, so its card and its notification already carry the name. A count of none reads "no decisions", one reads "1 decision" (`wokeQuestion` in `packages/protocol/src/snooze.ts`). |
| Q54 | How does the notice say where the garden went? | On its context line: "It is back in Moss, after Linden." or "first" when no garden stands before it. When the garden it grew in had ended: "Rowan had ended, so it is back in Home, after Fern." A wake past its time adds the late line the Tendies hear. |
| Q55 | What counts as a decision made alone? | An open ask that went ahead, from any Tendy in the garden, raised or last changed at or after the snooze's own moment, so a question that blocked before the snooze and was revised to go ahead while it slept counts too. One answered meanwhile no longer waits for him, so it is not counted. |
| Q56 | What counts as a question waiting? | Every open ask in the garden that blocks, whether raised before the snooze or during it, since each waits for him at the wake. |
| Q57 | What is the notice, and when does it clear? | A reminder trouble from the garden's Tendy with one option, Noted, that waits on nothing. Its card shows an answer-by a day later, but the daemon never times a notice, as for a settled move: "Noted" clears it; nothing else waits on it. Both notices are built by one helper, `noticeRaising` in `packages/tend/src/trouble.ts`. |
| Q58 | How is the notice raised exactly once across a crash? | The wake's one commit also writes what the notice owes (`roster/woken`, a list with one entry per wake, cleared by the snooze id, so a second wake of the same garden never overwrites a notice still owed). Once raised, the entry is cleared. At start the owed notices are raised before any due wake; one whose ask is already open is only cleared, and one whose garden has ended meanwhile is dropped. A raise that is refused is reported and kept for the next start. |
| Q59 | Does a person's own Wake raise the notice too? | Yes: whoever wakes a garden, he learns what it did while it slept. The late line is left out, as for the Tendies: the owed entry keeps why it woke (asked, clock or start), and the late line reads it. |
| Q60 | What about a garden that wakes back inside a garden that is still snoozed (4.10)? | It raises no notice of its own: its owed entry is cleared at once. It stands in the snoozed garden, so it is quiet, and the snoozed garden's own notice at its wake counts its open asks. One summary at the wake he sees (R8). |
| Q61 | Is a notice raised as Tend starts notified? | No: like every ask raised while the page was not connected, it is on its card, on the garden's board and in Needs you, but makes no notification or corner card. A wake while Tend runs is notified once. |
| Q62 | Does the notice's Noted lean, so its card says the Tendy "would take this one"? | Taken: no. No Tendy wrote the notice, and with one option there is nothing to lean between, so the card claimed a choice no one made. `noticeRaising` leans on no option, which also drops the line from a settled move's notice. |

## 8. Risks

- **A torn snooze.** Record, parent and order must land in one commit (4.1). A test kills the write between them and reads the roster back.
- **Cross-machine parents.** `replant` drops only the machine line of `moveRefusal`. A review checks that a plain move cannot reach it.
- **Two chains up.** The sidebar shows a snoozed garden under the Backyard, while its settings are read through where it grew. A review checks that every reader of a setting goes through `grownAbove`, and that no view reads it.
- **A burst at the wake.** If quiet asks are not added to `known`, every waiting ask notifies at once. Slice 2's page test guards against it.
- **A wake that never comes.** The clock checks every five minutes against the wall clock, and overdue wakes run at start. A garden whose machine never comes back stays snoozed. Every far row already shows that state; it is not a new silence.
- **Pace running over.** Uncounted program-held turns resume at the wake, so for a moment more than `atOnce` may run. The person's unpaced words do the same. Both are bounded and short.
- **The person's zone.** Until a page has connected, a preset uses the machine's real zone, and a linked machine uses the zone the machine you sit at last told it (R17, R18). The card shows the time in his zone, so he sees it before saying yes.
- **SIDE-02 drift.** `callsOnYou` is being built in parallel. Slice 2 is the only snooze slice that touches it: one line, plus `AskNotices.quiet`.
