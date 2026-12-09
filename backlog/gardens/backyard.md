# The Backyard: where snoozed gardens wait, working slowly

Design for [GDN-01](issues/01-a-backyard-garden-keeps-gardens-for-later.md). Written 9 Dec 2026 from Brian's words of that day, and ruled by him the same evening. Sections 1 to 8 are the design that realises those rulings, rewritten the same day; the earlier draft is in the history at 46071b3531. Where a section disagrees with a ruling, the ruling wins.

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

GDN-18's one move and kept sibling order stay. Snooze writes through them without the Gardeners' handshake (R12).

## 2. The whole of it, in one picture

```
 person / Tendy                       daemon of the garden's machine
 ─────────────                        ─────────────────────────────────────────────
 garden.snooze(of, until, why) ──►  person: done at once
                                     Tendy:  a proposal card; his "Snooze" runs it as him (R9)
                                         │
                                         ▼  one commit
                                     roster/snoozes[garden] = until + its place
                                     record.parent = this machine's Backyard
                                         │
            ┌────────────────────────────┼─────────────────────────────────┐
            ▼                            ▼                                 ▼
  view: snoozeOf(data, tendy)    turns: paced hold                 wake clock (serve scope,
  callsOnYou = false (R5)        "snooze.atOnce" turns             injected clock): earliest
  no halo, T stop, notice,       at once per Backyard (R4)         until, overdue ones at start
  Home's Needs you                                                     │
                                                                       ▼  one commit
                                                       back to parent + after (its place)
                                                       roster/snoozes[garden] removed
                                                       one notice: "back: 3 decided alone,
                                                       1 question waiting" (R8)
```

## 3. Each ruling, its seam

Line numbers were read for this design at 46071b3531. "Core" is Tend; "his" is his folder `tend-gardens/` or his Home settings.

| R | Seam | File:line | Exists | Where |
|---|---|---|---|---|
| R0 | Snoozed ⇔ under a Backyard: one record written with the move | roster parts, `apps/daemon/src/tendies/index.ts:427` (INDEX), `:2042-2063` (move) | move yes; `roster/snoozes` new | core |
| R1 | The `snooze` setting, per garden, read-only in settings, written by its tool | `apps/daemon/src/compose.ts:175-193` (TEND_SETTINGS), `:556` (`gardenAlone: []`), `apps/daemon/src/settings/index.ts:124, 200-213` (reach), `settings/change.ts:192` (REPOSITORY precedent) | reach yes; setting new | core |
| R2 | Presets and a date on the page; `until` is an instant on the wire | a snooze control beside `select` and `duration`, `packages/protocol/src/settings.ts:61-69` | new control kind | core |
| R3 | One Backyard per machine; the exact place kept and restored | `packages/protocol/src/garden-tree.ts:53-66` (`orderRefusal`, `orderedAfter`); Home's record made without a launch, `tendies/index.ts:1068-1094` | order yes; Backyard new | core |
| R4 | A `paced` hold counted per Backyard; the count is a setting | `apps/daemon/src/turns/index.ts:50` (HeldWhy), `:52` (Holding), `:477-485` (holdNow), `:906-951` (delivered) | hold yes; `paced` new | core mechanism, his value |
| R5 | `callsOnYou` reads `snoozeOf` | `packages/view` (SIDE-02, in flight); today `packages/view/src/fill.ts:192-200, 245`, `apps/app/src/descriptions/live.tsx:97-123` | SIDE-02 | core |
| R6 | The ask is accepted; its answer names the wake | `apps/daemon/src/asks/index.ts:709` (raise), `:723` (revise) | yes | core |
| R7 | Program and Safety asks quiet, first on the Backyard's board | `fill.ts:392, 406` (a board's asks), `apps/app/src/descriptions/region-kinds/regions.tsx:201-213` (NeedsYou counts blocking first) | yes | core |
| R8 | One summary notice, raised as Tend's trouble on the woken garden | `packages/tend/src/moves.ts:24, 66-74` (`raise`, `noticeOf`); `apps/app/src/asks/notices.tsx:57-93` (`known`) | yes | core |
| R9 | A Tendy's snooze or wake is a proposal with its why | `apps/daemon/src/compose.ts:599` (proposal sources), `apps/daemon/src/proposals/tendies.ts:6-22` (`deletionsProposed`) | yes | core |
| R10 | No budget | none | none | none |
| R11 | Automations untouched | `apps/daemon/src/listeners/index.ts:327` | yes | none |
| R12 | Snooze and wake skip the handshake; a move into or out of a Backyard is refused toward them | `tendies/index.ts:2034-2040` (`movable`, which the handshake reads too); `fill.ts:208, 232` (Grows in choices) | yes | core |
| R13 | Slice order | section 5 | none | none |
| R14 | One workflow; review and screenshots per slice | section 5 | none | none |

## 4. How it works

### 4.1 The snooze record and the `snooze` setting

```
roster/snoozes = { [garden: TendyId]: Snoozed }       one part per daemon

type Snoozed = {
  until: At                          the wake, an instant
  at: At; by: Hand; why: string      who snoozed it and why ("" from the person)
  place: {
    parent: TendyId                  where it grew
    earlier: readonly TendyId[]      its siblings before it, nearest first
    above: readonly TendyId[]        gardensAbove(parent), nearest first
  }
}
```

- **Per garden, not up the tree.** The setting is declared with the existing `gardenAlone` reach. A garden inside a snoozed one is snoozed because it stands under the Backyard, not because it inherits a value. Inheriting would give a child a "snoozed until" that is not where it stands, the second truth R0 rules out.
- **One owner, one commit.** The record lives on the roster, beside the parent it changes. Snooze and wake each write record, parent and INDEX in one `writer.commit`, so "snoozed" and "in the Backyard" never disagree, not even across a crash.
- **A setting to read.** `settings.read` and the garden's settings list `Snooze: until Fri 9:00` or `Snooze: awake`, through a read port, the way the settings module already lists a value chosen elsewhere (`chosenElsewhere`, `compose.ts:556`). `settings.change` refuses it toward `garden.snooze`, as it refuses the repository toward `garden.chooseRepository` (`change.ts:192`).
- **Critical.** It is declared `critical: { why: "it moves the garden into its machine's Backyard, where it calls on you only when it wakes" }`. Today critical means that a board press asks the person before writing, and that a move that changes it is told to him (`packages/tend/src/declare.ts:148-156`). It does not make an agent ask: any `settings.change` by a Tendy is already a proposal (`change.ts:306-315`). R9 is kept by the tool (4.4).
- **Bounds.** `until` is after now and at most a year ahead. There is no forever (R2), and a year covers storage.

### 4.2 What a Backyard is in the data

| Question | Answer |
|---|---|
| What is it? | A Tendy record like any garden's head: `parent` Home, `machine` its machine, named "Backyard". It has no conversation until something mails it, as Home's record is made (`tendies/index.ts:1068-1094`). |
| How many? | One per daemon, kept in the roster part `roster/backyard` (a TendyId). A garden moves only within its machine (`garden-tree.ts:45`), so each machine snoozes into its own. |
| Created how? | By code, in the commit of the first snooze on that machine. It is never ended, moved, ordered or snoozed: each of those acts refuses it with words that name snooze. |
| Its role? | The value of a Home setting `snooze.role` ("The Backyard's role"): a select over the offered roles, default the shipped `gardener`, critical. His Home sets `backyard`, a role in his folder (slice 7). When the value changes, each Backyard here takes the new role. Core never names `backyard`. |
| Its board? | The board its role gives. The shipped garden board has a NeedsYou region (`packages/protocol/src/garden-starter-boards.ts:33-37`), which is enough for R6 and R7 until slice 7. |
| On the view? | `Data` gains `backyards: readonly { machine; garden }[]` and `snoozes: readonly { garden; until }[]`. Both are shipped next to `automations` (`apps/daemon/src/machines/shown.ts:120`, `packages/view/src/index.ts:80-90`). |

### 4.3 Snooze and wake: the move and the exact place

```
snooze(G, until)                              wake(G)
  refuse: Home, a helper, a Backyard,           p = first living of [place.parent, ...place.above], else Home
          a garden snoozed already (4.10)       after = first of place.earlier still under p, else "first"
  B = this machine's Backyard (made if none)    (if p is not place.parent: last among p's children)
  place = { parent, earlier, above }          one commit:
  one commit:                                   record.parent = p; INDEX: G after `after`
    roster/snoozes[G] = { until, place, ... }   delete roster/snoozes[G]
    record.parent = B                         then: fyi to each Tendy in G (4.6), the notice (4.9),
  then: fyi to each Tendy in G (4.6)                release G's paced turns (4.8)
```

- The roster's `move` appends the Tendy to INDEX (`tendies/index.ts:2051`) and checks `moveRefusal`, which refuses a parent on another machine (`garden-tree.ts:45`). A top-level garden on the devbox has Home on the Mac as its parent, so moving it back at wake would be refused. Snooze and wake therefore use one new roster act, `replant(tendy, parent, after)`. It writes parent and INDEX in one commit and keeps every refusal of `moveRefusal` except the machine line, because the parent is one the record already had.
- A move into a Backyard or into a snoozed garden, and a move of a snoozed garden, is refused toward `garden.snooze` or `garden.wake`. The refusal is in `movable` (`tendies/index.ts:2034-2040`), which the handshake also reads. On the page, the Grows in choices leave out Backyards and what is in them (`fill.ts:208, 232`).
- When the person drags a row out of the Backyard, Tend wakes it and then moves it, as his own move, to where he dropped it. An agent does the same with `garden.wake` and then `tendies.move`.

### 4.4 Who snoozes, and asking first (R9)

One tool serves the page and an agent, in the `garden` toolkit (`toolkits/garden/index.ts`):

| Tool | Input | The person | A Tendy |
|---|---|---|---|
| `garden.snooze` | `of`, `until` (an instant), `why` (one line) | done at once | a proposal: "Snooze Theo PRs until Fri 9:00? <why>", with Snooze / Keep it awake |
| `garden.wake` | `of`, `why` | done at once | a proposal: "Wake Theo PRs now? <why>", with Wake / Let it sleep |

- A Tendy reaches its own garden and the gardens inside it, as with settings (`change.ts:184`). Home's Tendy reaches every garden.
- The proposal is one more source beside `deletionsProposed` (`compose.ts:599`, `proposals/tendies.ts:6-22`). Its yes runs the act as the person. Waking is a proposal too, since it puts asks back in his loop.
- A press a Tendy draws acts as that Tendy, so it proposes too.
- An agent passes an instant. The presets are words on the person's page, worked out on his device with its clock, so the time zone is his. The card shows the time in his zone, which catches an agent's mistake.

### 4.5 The wake clock

- **Owner.** A daemon module, `apps/daemon/src/snoozes/`, runs under `ownTask(runtime.scope("serve"), "waking snoozed gardens", ...)`, as the revival does at `compose.ts:1391`. It takes `world.clock`. Tests pass the controlled clock through the same parameter.
- **Timer.** It follows the `arm()` pattern of the move book (`moves.ts:154-163`). The timer is set for the earliest `until` and set again after every snooze, wake and change. It is never set more than a day ahead, and looks again then. A timer cannot span more than about 24.8 days, and a sleeping machine fires late anyway.
- **Daemon down at the wake time.** At start, `arm()` finds every `until` already past and wakes those gardens at once (`Math.max(0, …)`, as at `moves.ts:163`). This runs before `reviveCut` (`compose.ts:1391`), so a garden whose snooze ended while Tend was down is revived in its place, not in the Backyard. The notice says when it woke: "It woke at 9:14; its time was 9:00, while Tend was not running."
- **The garden's machine is off.** Its own daemon wakes it when that daemon starts. The other machine shows the last snooze it heard of, as every far row does.
- Snoozes and wakes on one daemon run one at a time, on one chain, like the move book's `turned` (`moves.ts`).

### 4.6 What a Tendy learns (rung 2 first)

| When | What it reads | Rung |
|---|---|---|
| Snoozed or woken | An fyi from Tend to each Tendy in the garden: "Your garden Theo PRs is snoozed until Fri 9:00 in this machine's Backyard: you keep working, a few turns at a time, and what you ask the person reaches them when it wakes." An fyi wakes no one (`toolkits/messages/index.ts:154`). | Tend's word, at the moment it holds |
| Asking | The ask's own answer (4.7) | 2 |
| Asking where it stands | `garden.about you`: one line added to `standsWords` (`toolkits/garden/index.ts:60-68`) | 2 |
| Reading settings | `Snooze: until Fri 9:00` | 2 |
| Meeting the word | `snooze` and `Backyard` in the glossary `toolkits/garden/words.ts` | 3 |

`RosterEntry` gains `snooze: { kind: "awake" } | { kind: "snoozed"; until: At; with: TendyId }` (`packages/tend/src/ports.ts:15-27`). `with` is the garden whose snooze holds it. `garden.about` reads it, and so does the organizing slice's keeper. Nothing goes in `tendGuidance` or in a skill.

### 4.7 Asks while snoozed (R6, R7)

| Ask | While snoozed | At the wake |
|---|---|---|
| A Tendy's, `wait: assumption` (a choice made alone) | accepted as today, quiet | calls on him again; counted "decided alone" |
| A Tendy's, `wait: blocks` | accepted, quiet, first on the Backyard's board; the answer teaches (below) | calls again; counted "waiting" |
| A program's (`askedBy: "program"`, its turn held) | quiet, first on the Backyard's board; the organizing keeper skips that Tendy | calls again; counted "waiting" |
| Safety's refused call (an assumption ask, `apps/daemon/src/gate/asked.ts:173`) | quiet; Safety still decides every call | calls again; counted "decided alone" |
| A refused call on a link (`data.waiting`, `live.tsx:101-107`) | quiet | calls again |
| A Tendy's proposal (`askedBy: "proposal"`) | quiet | calls again |

For a Tendy under a Backyard, `raise` and `revise` (`asks/index.ts:709, 723`) answer `queued` with: "the person, who sees it when Theo PRs wakes at Fri 9:00. Where a choice is safe and can be undone, revise this ask with wait assumption naming it, and go on; where none is, wait." Whether such a choice exists is a judgment, so the Tendy makes it, and the tool says so at the moment it matters. Neither the messages toolkit nor Safety changes.

Putting these asks first on the Backyard's board needs nothing new. A board's asks are its subtree's (`fill.ts:392`), and NeedsYou counts blocking asks before the ones that went ahead (`regions.tsx:203-210`). Home's board takes every Tendy (`fill.ts:392`), so its NeedsYou filters through `callsOnYou`.

### 4.8 Pace (R4)

```
deliver(T)                                             a turn under B ends
  T under Backyard B, not the person's words,            release the oldest T held "paced" under B
  turn === null, and turns open under B >= atOnce(B)     (first held, first released)
  ──► queue, held("paced")
```

- **Core mechanism.** `HeldWhy` gains `"paced"` (`turns/index.ts:50`), and `Holding` gains `paced(tendy): boolean` (`:52`). `holdNow` (`:477-485`) and `delivered` (`:906-951`) read it beside `signedOut`. Its words go in `HELD` (`tendies/index.ts:431-438`): "a free turn in this machine's Backyard, where 3 run at once". A paced Tendy's daemon state is the existing `waits` (`packages/protocol/src/state.ts:12`), which `faceOf` already draws quiet (`packages/view/src/index.ts:155-156`). There is no new WorkState.
- **Counting.** A turn is open while its edge is `opened`, the fact `cutHere` already reads (`tendies/index.ts:739-740`). A run left in the background after its turn is not counted until GDN-03 lands.
- **Release (new).** `Conversations.release(tendy)` dispatches a held queue once `holdNow()` is null. The pacer calls it on each turn end under a Backyard, and for every held Tendy of a garden that wakes.
- **His own words are never paced** (`isPerson`, `turns/index.ts:912`): he is looking.
- **His value.** The Home setting `snooze.atOnce`, "Snoozed turns at once", is the literal union `"free" | "1" … "10"` on a select. Its default is `"free"`, so an empty configuration is off, and it is critical. His Home sets `"3"`. There is no rest and no budget (R4, R10).

### 4.9 The wake notice (R8)

At the wake, the module counts the open asks of the woken garden's Tendies. It raises one trouble on the garden's head, with the port and shape the move book uses for a settled move (`moves.ts:24, 66-74`): wait nothing, one option "Noted", answer within a day.

```
Theo PRs is back from the Backyard, in Moss after Quiet Heron:
3 decisions made alone, 1 question waiting.
```

- **Decided alone** counts the assumption asks raised since the snooze, Safety's included. **Waiting** counts blocking asks and program asks. The notice also says when the place changed ("Moss had ended, so it is back in Home") and when it woke late (4.5).
- **One notification, not a burst.** `AskNotices` takes `quiet: (ask) => boolean` (`apps/app/src/asks/notices.tsx:57`, passed at `apps/app/src/garden-app.tsx:404-405`). Quiet asks are added to `known` and `pastTime` with no notice or card (`:77-82`). At the wake they are already known, so the one fresh ask is the summary, notified like any other. An ask that went past its time while snoozed gets no "Past its time" note: the summary covers it.

### 4.10 Nesting and Home

| Case | Ruling here |
|---|---|
| Snoozing a parent with children | Its whole garden goes with it, as a move takes it. The children are snoozed by standing under it, and their places inside it are untouched. |
| Snoozing a garden inside a snoozed one | Allowed only until after the snoozed ancestor's wake. It moves into the Backyard on its own, and its place is inside its parent. When the parent wakes, the child stays. When the child wakes, it goes back inside the parent, wherever the parent is. An earlier time is refused: "Fern is snoozed with Theo PRs until Fri 9:00, which wakes it." |
| A child whose ancestor is snoozed: T key, halo, leaf, notices | Quiet. `snoozeOf(data, tendy)` walks parents to the nearest garden in `snoozes` (a new `packages/view/src/snooze.ts`, beside `automations.ts`), and `callsOnYou` reads it once. |
| A Tendy started inside a snoozed garden | Snoozed by where it stands, and paced. |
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
- **Menus** (`apps/app/src/descriptions/region-kinds/tendy-menu.tsx:80`): every garden row has Snooze, with Later today, Tomorrow morning, Next Monday, In a week and Pick a date. A snoozed row has Wake now and Snooze until. Each press has a glyph and a tooltip.
- **Dropping a row on the Backyard** opens the same presets in place of the "Why" dialog (`gardens.tsx:247-251`).
- **Preset hours** are constants of the control. Later today is 18:00, or three hours on after 15:00. Tomorrow morning and Next Monday are at 9:00. In a week keeps the same time. These are page words, not his values.

## 5. Slices

Each slice lands alone with tests (none over 2 s, on a controlled clock), a cold review and a design look (R14). UI slices show him screenshots in light and dark before they land. The order follows R13: snooze, the Backyard, pace and the wake notice, then organizing. SIDE-02 (`callsOnYou`) is being built in parallel, and only slice 2 waits for it.

| # | Slice | Where | Proof |
|---|---|---|---|
| 1 | **Snooze in the daemon.** `roster/snoozes`, the Backyard record and `snooze.role`, `replant`, `garden.snooze` and `garden.wake` (the person at once, a Tendy by proposal), the wake clock, the move and order refusals, the read-only `snooze` setting, the fyis, `RosterEntry.snooze`, the glossary words. | core | Daemon bench on a controlled clock. G between B and C under M snoozes into the Backyard and wakes back between B and C. A restart after the wake time wakes it at start, before revival. With M ended, it lands in M's parent. A child's earlier wake is refused. Home, a Backyard and a helper are refused. A Tendy's snooze waits on the card, and the yes snoozes. A devbox garden under a Mac Home wakes back under Home. |
| 2 | **Quiet while snoozed** (after SIDE-02). `Data.snoozes` and `backyards`, `snoozeOf`, `callsOnYou` reading it, `AskNotices.quiet`, Home's NeedsYou filter, the ask answer naming the wake. | core | Fake garden: an ask under a snoozed garden gives no row needs, no T stop, no notice (fresh or past its time) and no line on Home's Needs you. It is first on the Backyard's board. A nested child is quiet too. After the wake its asks call again and nothing is notified. |
| 3 | **The Backyard in the sidebar.** Rows after the tree, wake times, menus and presets, dropping onto the Backyard, dragging out to wake, Grows in without Backyards. | core UI | Screenshots in light and dark with two snoozed gardens, a nested one and a second machine. The keyboard walks into the Backyard. A drag order elsewhere survives. |
| 4 | **Pace.** The `paced` hold, `Conversations.release`, `snooze.atOnce`, the person's words unpaced. | core; his value `3` | Turns bench: five Tendies under a Backyard with 3 at once are mailed together. Three start, two show "waits for a free turn", and each turn end starts the next. A wake releases its held turns. The person's words start at once. |
| 5 | **The wake notice.** The counts, the place and lateness words, one trouble. | core | Bench: two assumption asks and one blocking ask give "2 decisions made alone, 1 question waiting". The page test shows exactly one notification at the wake. |
| 6 | **SIDE-03, float and sink.** Needs SIDE-02, and comes after slice 3 because both change `gardenTreeOf`. The garden setting "Order: as I placed it, or by what needs me", reordering only at calm moments, dragged gardens pinned. Backyards stay last and outside it. | core UI | As SIDE-03 says, and a snoozed garden never floats. |
| 7 | **Organizing: his Backyard role and toolkit.** Role `backyard` and its board: what waits first, then what was decided alone, then the snoozed gardens with their wake times. Shelves are a fact in its store. Duplicate and dependency facts come from what Tend can read (same repository and branch, a shared worktree, a stacked pull request), never from guesses. A keeper nudges one idle snoozed Tendy at a time, with the `listens` pattern of `roles/upkeep.ts:52`, and skips one held by a program ask. His Home sets `snooze.role: backyard` and `snooze.atOnce: 3`. | his folder | The `tests/own` loader and the fake garden, a picture of the board, and an independent review of what wakes a Tendy. |

## 6. What is new, counted

| Core, new | Core, reused as it is | His folder |
|---|---|---|
| `roster/snoozes`, `roster/backyard`, `replant` | `gardenAlone` reach, critical, the `chosenElsewhere` listing | role `backyard` and its board |
| `garden.snooze`, `garden.wake` | the proposals card and its sources | shelves, duplicate and dependency facts |
| the wake clock module | the `arm()` pattern, `ownTask`, `world.clock` | the keeper |
| `HeldWhy "paced"`, `Holding.paced`, `Conversations.release` | WorkState `waits`, `faceOf` | values: `snooze.role`, `snooze.atOnce` |
| settings `snooze`, `snooze.role`, `snooze.atOnce` | `moveRefusal`, `orderedAfter`, INDEX | |
| `Data.snoozes`, `Data.backyards`, `snoozeOf`, `RosterEntry.snooze` | `callsOnYou` (SIDE-02), NeedsYou, `raise` and `noticeOf` | |
| the snooze control, the Backyard rows, `AskNotices.quiet` | WaitingCount's place, RowMenu, drop targets | |

## 7. Decisions the rulings left open, taken with a lean

Each one is written into a slice above, and Brian may overrule any of them.

| # | Question | Taken |
|---|---|---|
| Q1 | Snooze per garden or up the tree? | Per garden (`gardenAlone`). Standing inside is what snoozes a child (4.1). |
| Q2 | Does an agent's wake ask first too? | Yes, as a proposal, because waking puts asks back in his loop (4.4). |
| Q3 | What is the Backyard's role? | A Home setting, default the shipped `gardener`; his is `backyard` (4.2). |
| Q4 | Is mail out of a snoozed garden held? | No. No ruling asks for it, and `callsOnYou` meets R5's list. If a woken Gardener turns out to relay Backyard news to him, that becomes a slice. |
| Q5 | Is the pace one count per machine's Backyard or per snoozed garden? | Per Backyard: "3 at once" is how slowly the whole back burner moves. |
| Q6 | Are the person's own words paced? | No. |
| Q7 | May a child wake earlier than its snoozed parent? | No: refused with words (4.10). |
| Q8 | Where does a woken garden go when its old parent has ended? | The nearest living garden above it, else Home, and the notice says so. |
| Q9 | Is the Backyard drawn when it is empty? | Yes, once made: it appears with the first snooze and stays, folded. |
| Q10 | How far ahead can a snooze end? | A year at most. |
| Q11 | Who tells each Tendy "snoozed until"? | Tend's fyi at the snooze and the wake, and the tools' answers, not the Backyard Gardener. Code can decide it (R0's picture gave it to the Gardener). |

## 8. Risks

- **A torn snooze.** Record, parent and order must land in one commit (4.1). A test kills the write between them and reads the roster back.
- **Cross-machine parents.** `replant` drops only the machine line of `moveRefusal`. A review checks that a plain move cannot reach it.
- **A burst at the wake.** If quiet asks are not added to `known`, every waiting ask notifies at once. Slice 2's page test guards against it.
- **A wake that never comes.** The timer is capped at a day and set again, and overdue wakes run at start. A garden whose machine never comes back stays snoozed. Every far row already shows that state; it is not a new silence.
- **Pace starving a garden.** First-held-first-released and the person's unpaced words bound it. A program ask that holds a turn counts as an open turn until it is answered, and the organizing keeper skips that Tendy. Slice 4 measures whether it should count.
- **SIDE-02 drift.** `callsOnYou` is being built in parallel. Slice 2 is the only snooze slice that touches it: one line, plus `AskNotices.quiet`.
