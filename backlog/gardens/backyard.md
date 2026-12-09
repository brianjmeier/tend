# The Backyard: where snoozed gardens wait, working slowly

Design for [GDN-01](issues/01-a-backyard-garden-keeps-gardens-for-later.md). Written 9 Dec 2026 from Brian's words of that day, and ruled by him the same evening. Ruling 0 changes the design, so sections 1 to 8 below are the earlier draft. Where a section disagrees with a ruling, the ruling wins.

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

## 1. What changed since GDN-01

GDN-01 (3 Dec) describes the Backyard as **storage**: "its Gardener does no work of its own", gardens are shelved, and stored work calms. Today Brian describes a **back burner**: gardens in it keep working "slower but at a steady rate, with minimal human in the loop". If something needs him, they skip the decision or take a super safe default that can be changed later. They keep a record of every decision they make alone and of what they spend. They never reach into his loop through the Tend key or a notification until he chooses to look.

Two things from GDN-01 have already landed or are settled:

- **The move.** `garden.move` (GDN-01 slice 1, 9132aec1ff). GDN-18 replaced FD-R539: any Tendy may ask to move any garden. The move lands once the Gardener it leaves and the Gardener it joins both agree, and the reason is kept on the garden's history. Throwing a garden in means dragging it onto the Backyard or choosing it under "Grows in". Taking it out means dragging it elsewhere. Neither needs anything new.
- **Order.** GDN-18 gave siblings a kept order (roster INDEX, `garden.order`). GDN-01 slice 2 ("a role that `stands` last") is no longer needed. Brian drags the Backyard to the bottom once and it stays there. Subtract before adding: **drop `stands`.**

This design replaces GDN-01's storage premise and keeps its other parts: shelves, duplicates and dependencies become later slices. Storage remains possible as one case: a garden on a "resting" shelf that the keeper never wakes (section 4).

## 2. The rule set, in one picture

```
                    +-------------------------------+
 person's loop      |  Tend key / notifications /   |   reads ONLY asks that
 (T key, dot,       |  red mark / needs-you leaf /  |<-- callsOnYou(ask) = true
  notices, Home)    |  Home's "Needs you"           |
                    +-------------------------------+
                                  ^
                                  | callsOnYou: the garden the asker grows in,
                                  | read up the tree, says "Calls on you: always"
                                  |
 Backyard (setting "Calls on you: when you look", "Pace: 2 at once, 20 min rest")
   |-- Fern   ask(wait: blocks)  --> refused: "ask with the safe assumption you go on with"
   |          ask(wait: assumption) --> recorded, answerable later, quiet
   |          mail(Home)         --> refused toward fyi (waits, wakes no one)
   |          turn wanted        --> held by Pace until a slot and its rest are free
   |-- Moss   stuck on a program ask --> quiet; first on the Backyard's board
   '-- keeper (his toolkit): nudges one idle stored Tendy per rest window,
                             skips stuck, finished, resting or over-budget ones
```

## 3. Where it lives

The rule that guides every choice comes from his rulings: Tend core gets a **mechanism** only where his toolkit meets a missing primitive. The values and the flow live in his folder ("no personal config in core"; 27 Nov "flows too ... user space"). Everything the page can do, an agent can do.

| Piece | Lives in | Why |
|---|---|---|
| "Calls on you" (attention) per garden, read up the tree | **Tend core**, a setting like Automations | The T key, notifications, the dot and the leaf are all core page code. A toolkit cannot reach them, and a role fact cannot work: a Builder thrown into the Backyard keeps its own role. It is a general concept, since any garden can be quiet. |
| One predicate `callsOnYou`, read by every interruption seam | **Tend core**, `packages/view` | One owner for "needs you". Today there are two that disagree (row.state vs needsUnder). |
| Blocking ask refused in a quiet garden | **Tend core**, `toolkits/messages` (the ask tool's own refusal) | Rung 2: the tool's refusal teaches the safe-default behaviour when the question is live. No prompt words. |
| Pace (turns at once, rest between turns) per garden, read up the tree | **Tend core**, a setting plus a hold in `apps/daemon/src/turns` | Only the daemon starts turns. A toolkit can wake a Tendy, but it cannot stop mail from waking one. |
| Spend so far per Tendy | **Tend core**, a roster fact from the program's cost facts | Today cost is only a display fact (`packages/programs/src/facts.ts:20`). No toolkit can read it. |
| The Backyard role, its board, keeper, arrival listener and budget | **His folder** `tend-gardens/roles/backyard.ts`, `toolkits/backyard/` | The flow and the values (pace numbers, budget, shelves) are his. This follows the Upkeep keeper pattern (`roles/upkeep.ts`, listener `hand`). |
| The values (Calls on you: when you look; Pace: 2 at once, 20 min) | **His settings** on the Backyard garden | These are configuration, not core defaults. Core defaults are "always" and "free", which leaves today's behaviour unchanged. |
| Permissions | **Safety alone**, unchanged | Attention is not permission. Safety still rules every call. Only whether its refused-call ask *calls on him* changes. No supervisor is added: a toolkit supervisor's Ruling can allow (`packages/tend/src/ports.ts:301`), which would make it a second permission decider. Banned 2 Dec. |

## 4. The rules, mechanically

### 4.1 "Never intervene in the human's loop": one predicate, every seam

A new core garden setting **"Calls on you"** is a closed union `"always" | "whenYouLook"`, read up the tree (own setting, then each garden above, then Home). It is critical: an agent changing it asks first, because otherwise a Tendy could quiet a garden to escape attention. The daemon resolves it per garden and ships it in `Data`, exactly as Automations does (`apps/daemon/src/machines/shown.ts:120`, `packages/protocol/src/settings.ts:360`, `packages/view/src/index.ts:89`).

One predicate in `packages/view`:

```
callsOnYou(data, asker: TendyId): boolean   // attention of the garden the asker grows in === "always"
```

Every seam that calls on the person reads it, and nothing else decides:

| Seam | Where today | Exists? | Change |
|---|---|---|---|
| Row state "needs" (drives the new leaf colour) | `packages/view/src/fill.ts:196-200, 245` (askOf / needsYou) | yes | count only asks where callsOnYou |
| Red mark / leaf on sidebar rows, Tendy avatar dot | `live.tsx:115` waitsOnYou; `gardens.tsx:44`; `parts/tendy/tendy.tsx:215` | yes | through needsUnder |
| `needsUnder` (asks plus refused calls on:"you") | `apps/app/src/descriptions/live.tsx:97-113` | yes | filter by callsOnYou |
| Tend key "next that needs you" | `frame/next.ts:13-27` via `waitersIn` (`live.tsx:117-121`); DOM `data-need` stops (`frame/reach.ts`) | yes | inherits through needsUnder |
| Desktop notifications, fresh and "Past its time" | `asks/notices.tsx:77-92`, fed `data.asks` at `garden-app.tsx:402-411` | yes | pass only asks that call on you. Both paths share the one list. |
| Home's "Needs you" region | `region-kinds/regions.tsx:201` NeedsYou over `garden.asks` | yes | a quiet ask shows on boards of gardens **at or inside** its quiet garden, never on Home's or a parent's board |
| Plot / other needs readers | `parts/plot/plot.tsx:35` | yes | through needsUnder |

A garden inside the Backyard that set its own "always" keeps calling on him, because the setting is read up the tree. The move's done answer and the Gardeners' handshake say so. That is the same treatment the plan gave Automations.

This also fixes a disagreement the leaf design needs fixed: `callsOnYou` becomes the single meaning of "needs you" for the leaf colour, the mark, the T key and notifications. Assumption asks count, as needsUnder counts them today, so the leaf can never say "idle" while T jumps to that row.

### 4.2 "Skip it, or take a super safe default that can be changed later"

This mechanism already exists: an ask with `wait: assumption` (`toolkits/messages/index.ts:33-35`, `packages/protocol/src/ask.ts:39`). The Tendy goes on with a named assumption, and the ask stays open and answerable. It is also already the record of the decision, and the person's answer reaches the Tendy as words.

Missing today: in a quiet garden, nothing stops a Tendy from blocking on a question nobody will see.

- **Seam (exists): `messages.ask` / `messages.revise`** (`raisingOf`, `toolkits/messages/index.ts:66-86`). Through `tend.setting` (`packages/tend/src/tend.ts:597`), read the caller's "Calls on you". When it is `whenYouLook`, refuse `wait: blocks` with words that teach. Draft: *"Fern's garden calls on the person only when they look, so a question does not wait on them: ask with wait assumption, naming the safest choice you can undo and go on with, or leave this undone and work on something else."*
- **"Skip"** is the same ask with the assumption "I left X undone and moved on to Y". No new mechanism.
- **The safe default for money outside Tend** (a purchase, a paid service, anything not the Tendy's own model use) is always *not to spend*, recorded as an assumption ask ("I did not buy X"). That is a sentence in the refusal above, so it is taught at the moment it applies.
- **Safety's refused-call asks** are already assumption asks (`apps/daemon/src/gate/asked.ts:173`). They stay as Safety makes them and only stop calling on him. Safety still decides.
- **Program asks** (`askedBy: "program"`) block the turn and cannot become assumptions. They stay quiet too: the Tendy sits, the keeper skips it, and the Backyard's board lists it first as "stuck on a question only you can answer". This is the one place quiet can hang work. See open question Q4.

### 4.3 "Move slower but at a steady rate"

A steady rate needs both an upper and a lower bound.

**Upper bound, core: the "Pace" garden setting** is read up the tree:

```
Pace = { kind: "free" }
     | { kind: "paced"; turnsAtOnce: number; restMinutes: number }
```

- **Seam (exists, one variant added):** `HeldWhy` in `apps/daemon/src/turns/index.ts:50` and `holdNow` at `:474-483` already hold deliveries without starting a turn, for forking, signedOut, stopped and so on. Add `"paced"`. A turn starts only when fewer than `turnsAtOnce` Tendies in the paced garden's subtree have a turn in flight, and at least `restMinutes` have passed since this Tendy's last turn ended. Mail and fyis queue as they already do for a held Tendy. Their words come from `roster.waitsFor` (`tendies/index.ts:2518`), e.g. *"Fern waits for its pace: its next turn can start at 14:20."*
- **WorkState:** add `paced` with the time it can start next. `faceOf` maps it to idle (`packages/view/src/index.ts:146-167`), so the leaf rests and does not claim it is working.
- The clock and timers come from `world` (IO injected). The pacer belongs to the turns scope (`ownTask`), per `check-runtime`.
- It counts turns in flight only. A run left in the background after a turn ends is not counted until GDN-03 lands. The same note applies to the leaf.
- Cheaper models for the Backyard are already possible through existing settings read up the tree (Programs, Fallbacks, ladders). Those are his values and need no new core.

**Lower bound, his folder: the keeper.** A listener on the Backyard's head role follows the Upkeep `hand` pattern. Every minute it reads `tend.roster()` for Tendies under the Backyard and mails at most one Tendy per window, the one longest since its last turn, with *"Your garden moves at its pace: carry on with your work where you left it."* It skips a Tendy that:

- is stuck (`waitingOnYou` from a program ask), or
- has left a result, or
- stands on the "Resting" shelf (this is how storage still works), or
- belongs to a Backyard that has passed its spend budget for the day (4.5).

The keeper records what it mailed in its store, as Upkeep does.

### 4.4 "Never intervene" also covers indirect paths

- **Mail out of a quiet subtree.** A Backyard Tendy mailing Home's Tendy wakes his own Gardener, which then talks to him. Seam (exists): `messages.mail` (`toolkits/messages/index.ts:20-24`). From a garden whose "Calls on you" is `whenYouLook`, `mail` to a Tendy outside that quiet garden is refused toward `messages.fyi`, which waits for that Tendy's next turn and wakes no one. Mail inside the subtree stays free.
- **Moves.** GDN-18 tells both Gardeners of every move. A move into the Backyard tells Home's Gardener, but Brian or an agent started that move, so it is in his loop by choice. This is unchanged.
- **The overlay** opens only on its keys (`apps/daemon/src/settings/tend.ts:100-103`), and its "next" is the T key. It is covered by 4.1.

### 4.5 The decision ledger: what, where, how he reviews it

Subtract before adding: **the ledger is the asks.** Adding a second store would also need a core read, because a toolkit can read only its own Tendy's asks (`packages/tend/src/open-asks.ts:8`).

| Recorded | How | Where he sees it |
|---|---|---|
| Every choice made alone that the person may want otherwise | an assumption ask (the ask tool's `says` already requires it, `messages/index.ts:145`; 4.2 makes it the only kind in a quiet garden) | the Backyard's board: the NeedsYou region already splits "waiting on you" from "went ahead" (`regions.tsx:201-213`). His Backyard board retitles that region "Decided while you were away", which is template data in his role. |
| Skipped work | an assumption ask "left X undone, did Y" | same |
| Spend outside Tend | never done. An assumption ask "did not spend" | same |
| Model spend | **new core fact** `spent` (dollars so far, `null` when the program does not report) on `RosterEntry` and the Tendy view, summed from each turn's cost fact (Claude Code `total_cost_usd`, Pi `usage.cost`) | each stored garden's row on the Backyard board, and the day's total against his budget |
| Starting a Tendy | already on the roster (`startedBy`) | the stored garden's tree |
| Safety's refusals | already asks | same region |

Reviewing is pull only. He opens the Backyard. Each "went ahead" card offers the leaned option ("keep it as decided"), so one press closes it, and any other answer reaches the Tendy as words, which is how "change it later" works. Nothing counts toward the T key or notifications until he chooses to look.

### 4.6 The Backyard garden itself (his folder)

- **Role `backyard`** (`tend-gardens/roles/backyard.ts`): head of the garden, `worksIn: folder`, its board, and the listeners `arrives` and `keeper`. Palette: one of the existing role palettes. His folder already uses role-1..6, so it reuses one, with no new colour, per "never change role colours". The role skill is a single line. The refusals in 4.2 and 4.4 do the teaching.
- **Listener `arrives`**: it agrees to every move into the Backyard through the GDN-18 handshake (code decides: the Backyard never refuses), records the arrival and its reason, and mails each Tendy that arrived blocked on its own ask once: *"You are in the Backyard now: revise your blocking ask into an assumption you can go on with, or leave it and work on something else."* That mail is paced like any other.
- **Leaving:** moving out is a normal move. Its open asks start calling on him again with no burst of notifications, because AskNotices already knows them (`notices.tsx` `known`). The T key and the leaf show them at once.
- **Board `backyard.yard`** has three groups:
  1. "Stuck on a question only you can answer" (program asks)
  2. "Decided while you were away" (the went-ahead asks)
  3. "Stored gardens" (one row each: pace state, last turn, spend so far, shelf)

  Later slices add shelves and duplicate/dependency facts from GDN-01 (same repo and branch, shared worktree, stacked PR: facts, never guesses).
- **His devbox "back burner" garden:** change its head's role to `backyard` (`garden.changeRole` exists) and set its two settings. Its gardens stay where they are. (It could not be read from here.)

## 5. Seams: what exists, what is new

| # | Seam | File | Exists today | New |
|---|---|---|---|---|
| 1 | Per-garden setting read up the tree and shipped in Data | `compose.ts:168-185`, `settings/index.ts`, `machines/shown.ts:120` | yes (Automations) | "Calls on you", "Pace" |
| 2 | One "needs you" predicate | `packages/view` | no (two meanings today) | `callsOnYou` |
| 3 | Row state, needsUnder, waitersIn, NeedsYou, AskNotices | as in 4.1 | yes | read 2 |
| 4 | Ask tool refusal | `toolkits/messages/index.ts:66-86` | yes | quiet refusal of `blocks` |
| 5 | Mail tool | `toolkits/messages/index.ts:20-24` | yes | out-of-quiet mail refused toward fyi |
| 6 | Turn hold | `turns/index.ts:50, 474-498` | yes (HeldWhy) | `paced` |
| 7 | WorkState / face | `packages/protocol/src/state.ts:7-16`, `packages/view/src/index.ts:146` | yes | `paced` maps to idle |
| 8 | Spend fact | `packages/programs/src/facts.ts:20` (display only) | partly | `spent` on RosterEntry + view |
| 9 | Move + handshake | `garden.move`, `packages/tend/src/moves.ts` | yes | none |
| 10 | Kept sibling order | GDN-18 roster INDEX | yes | none (`stands` dropped) |
| 11 | Keeper / listener pattern | his `roles/upkeep.ts` | yes | Backyard keeper and arrival |
| 12 | Glossary | `toolkits/garden/words.ts` (rung 3) | yes | words "calls on you", "pace" |
| 13 | Safety | gate | yes | none |

## 6. Slices

These are ordered so each slice lands alone and the earlier ones are useful without the later ones. Slice 1 is also the prerequisite for the sidebar leaf's needs colour.

1. **One meaning of "needs you."** Add `callsOnYou` to `packages/view` and route fill's row state, needsUnder, waitsOnYou, waitersIn, NeedsYou and AskNotices through it. This preserves behaviour: everything calls on you. The proof is the existing tests plus one where an assumption ask makes row.state, the mark and the T key agree.
2. **"Calls on you" garden setting.** A critical setting read up the tree and shipped in Data. Its glossary word goes in `words.ts`. Proof on the fake garden: an ask under a `whenYouLook` garden adds no mark, no leaf needs colour, no T-key stop and no notification (fresh or overdue), and shows on that garden's own board but not Home's. A nested garden set to "always" still calls.
3. **Quiet asks and quiet mail.** `messages.ask`/`revise` refuse `blocks` in a quiet garden with the teaching words. `messages.mail` out of the quiet subtree is refused toward fyi. Program and Safety asks are unchanged. Proof on the fake garden.
4. **Pace.** The setting, `HeldWhy "paced"`, WorkState `paced` mapped to idle, and the pacer owned by the turns scope with an injected clock. Proof on the daemon bench: with 2 at once and 20 min rest, three Tendies mailed together start two turns, the third waits with its words, and the next starts at rest end on the controlled clock. Tests stay under 2 s.
5. **Spend so far.** Sum each turn's cost fact into `spent` on the roster entry and the Tendy view, `null` when unknown. Proof: a Claude Code and a Pi translate fixture each add to a Tendy's spend.
6. **The Backyard role and toolkit (his folder).** The role, the `arrives` listener (auto-agree, mail blocked arrivals once), the `keeper` (steady nudge, skipping stuck, finished, resting or over-budget), the budget setting in the toolkit, and the board with three groups. Then convert the devbox back-burner garden. Proof: `tests/own` loader plus the fake garden, a picture of the board in light and dark, and an independent review (what wakes a Tendy, what the person sees).
7. **Rewrite GDN-01.** It becomes a back burner, `stands` is dropped and superseded by GDN-18 order, slices 2 and 3 are replaced by the slices above, and shelves and facts move to a later ticket. This is docs only.
8. **Later: shelves and duplicate/dependency facts** (GDN-01 slices 3 and 4).
9. **Later, after the leaf ships:** a quiet sidebar hint that decisions wait in the Backyard, never in the needs colour and never on the T key.

## 7. Open questions, each with a lean

| # | Question | Options | Lean |
|---|---|---|---|
| Q1 | Storage or back burner? | (a) one Backyard that works slowly, with a "Resting" shelf for storage; (b) two gardens | (a). One concept, and storage is a shelf the keeper skips. |
| Q2 | Is "quiet" a garden setting or a Backyard role fact? | setting read up the tree / role fact | Setting. A thrown-in Builder keeps its role, and any garden may be quiet. |
| Q3 | In a quiet garden, should a blocking ask be refused or accepted silently? | refuse / accept and hide | Refuse with teaching words. Accept-and-hide means a Tendy waits forever. |
| Q4 | Program asks, which cannot become assumptions? | (a) quiet, listed first on the Backyard board; (b) still call on him | (a), per "never intervene". He sees them when he looks, and the keeper skips the stuck Tendy, so nothing spends. |
| Q5 | Safety's refused-call asks in the Backyard? | quiet / call | Quiet. Attention is not permission, Safety still rules, and pace bounds any grinding. |
| Q6 | Leaving the Backyard: one notice for what waited? | none / one summary notice | None. He or a Gardener moved it on purpose, and the T key and leaf show the asks at once. |
| Q7 | Any sidebar signal that the Backyard has decisions waiting? | none / quiet tone on its leaf | None in v1 (slice 9 later). He asked for zero interruption, and a tone is a softer interruption. |
| Q8 | Pace values? | his config | 2 turns at once, 20 min rest, set on his Backyard. Core defaults to "free". |
| Q9 | What is a "spending decision"? | model spend only / plus anything that costs money | Both. Model spend is a recorded fact (slice 5) with his daily budget in the keeper. Spending outside Tend is never done, only recorded as "did not spend". |
| Q10 | Are "Calls on you" and "Pace" critical settings? | yes / no | Yes. Both change what reaches him and what spends, so an agent changing them asks first. |
| Q11 | One Backyard or one per machine? | one / per machine | One, on the devbox: his work runs there, and moves across machines are not built. |
| Q12 | Who agrees to moves into the Backyard? | the Backyard's agent / code | Code: the `arrives` listener agrees to every arrival. Moves out follow the normal handshake. |
| Q13 | Keep `stands` (always last)? | keep / drop | Drop. GDN-18's kept drag order already does it, and any smarter sidebar sort puts quiet gardens last by itself. |
| Q14 | Should the keeper also respect Automations? | yes / independent | Independent. Automations stays the listener on/off switch for stored gardens' own listeners, and he may set it off on the Backyard. |

## 8. Risks

- **Quiet can hide trouble.** A stuck Tendy, or one refused over and over, makes no sound. Pace and budget bound the cost, and the board lists stuck work first. He decided the trade-off ("never intervene").
- **Settings travel with moves.** A garden with its own "always" or "free" keeps it inside the Backyard. The handshake must name this.
- **Two new WorkState and HeldWhy variants** ripple into the daemon state order (`tendies/index.ts:737-753`) and the leaf's state mapping. `paced` must map to idle, never to working.
- **Spend facts are per program and best effort.** `null` must stay "unknown", never zero, and a missing fact must never silently pass the budget.
- **Toolkit-boundary checks:** `messages` reading a core setting stays within `check-deps`. His folder imports only `tend`.
