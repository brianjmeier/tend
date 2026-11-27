# Fallbacks as a map you connect by hand

Written 27 November 2026 against `origin/main` at `554c87a35e`. The build is
in [`issues/`](issues/), one slice per file. Nothing here is built.

## Why

Brian, 27 November: "put an agent to work on them on the settings, I want
them to be set up with a graph you move connect manually. Because there are
many conditions, like 429s, out of usage, security blocked, is not linear, so
i want a better ui for it with a mini canvas in settings that you have the
configurations and you connect through conditions to set them up."

"Them" is model and program fallbacks, which Tend keeps today as ladders.

## What

A garden's fallbacks become maps. A map is a set of cards, each a
configuration (a program with an account, model and effort), and lines
between them. A line leaves one card on a condition ("Out of usage",
"Too many requests (429)", "Refused the request"…) and arrives at another.
Going back is a line of its own, drawn up the map from the fallback card to
the card it returns to, on its own condition ("Back when free again", "Back
after the next message"); no line back means the Tendy stays. One card is
where the map starts. A map serves roles, as a ladder does.

Settings › Models draws each map on a small canvas: cards placed by dragging,
lines made by dragging from one card to another and choosing the condition
from a menu. Everything the drag does is also a press, reachable from the
keyboard and by a screen reader, and the map is kept data an agent writes
through `settings.write`.

Every ladder kept today reads as a map that behaves the same. There is one
mechanism: `decide` walks a map, and a ladder is read as one.

## What exists

| Where | What it does today |
| --- | --- |
| `apps/daemon/src/models/routing.ts` | `Ladder` (ordered `rungs`, `onWarning`, `returnOnReset`, one `onRefusal` route with its `back`, `serves`), `Walk` (the rungs this role may use here), `decide(standing, event, walk, ledger)`: stay, move or hold. Fences, `servingOf`, `crossingOf`, `malformed`. |
| `apps/daemon/src/models/retry.ts` | `retryOf`: which refusals are asked again in place and when. |
| `apps/daemon/src/models/ledger.ts` | Marks per account (`markOf`), `freeAt`, `isFree`. A refusal of the request, an overload and a server error leave no mark. |
| `apps/daemon/src/models/ladders.ts` | The `models.ladders` setting: decoder, refusals, `LADDERS_LIST` (name typed, the rest JSON for the ladders' own editor), `unlistedRefusal`. |
| `apps/daemon/src/models/index.ts` | `resolveSpawn` (first rung usable here), `decide` (pin, fence, `hereOnly`, warned-off account), kept per-Tendy part (`pin`, `retry`, `landing`, `warnedOff`). |
| `apps/daemon/src/tendies/routing.ts` | Hears turn events, marks the ledger, asks `retry` then `decide`, acts: switch, hand off, hold, set the wake. |
| `apps/daemon/src/settings/tend.ts` | `MODELS_LADDERS = "models.ladders"`; a write naming a program not under Programs is refused. |
| `packages/view/src/set-up.ts` | `laddersFor`: "Add" on a found program writes the ladder `main` (FX2). |
| `packages/protocol/src/picks.ts` | `PinnedOn` is `ladder` (a `LadderName`) or `route`; the phone and the route picker offer ladders by name. |
| `apps/app/src/settings/ladders.tsx` | Today's editor: name, Serves chips, numbered rungs with up/down/remove, "Refused" fallback, Warning, Return and Back rules. |
| `apps/app/src/kit/route-picker.tsx` | `RoutePicker`: program, account, model, effort; `pickedWords`, `accountWords`. |
| `apps/app/src/kit/program-mark.tsx` | `ProgramMark` by kind, `kindIn`. |
| `apps/app/src/board/board.tsx` | The only drag in the app: a Tendy carried to a corner (`lift`: window `pointermove`/`pointerup`, `CARRY_SLOP`). Nothing in the app draws lines; `mermaid` is a dependency but draws static pictures. |
| `apps/daemon/src/gate/index.ts` | Safety: refuses calls, warns at 3 refusals, stops the turn at 5. Routing hears only "stopped". |

### Two things today's ladders do that their words do not say

1. **"Stay on the fallback" goes back at the reset anyway.** A move on a
   refusal sets a wake at the reset of the account it left
   (`tendies/routing.ts`, `landed`). On that wake `decide` climbs whenever a
   better rung is free, whatever `returnOnReset` says; only the climb at the
   end of a turn reads it. The test covers the idle only.
2. **Two free accounts can trade a Tendy back and forth.** An overload or a
   server error marks nothing, and a refusal moves to the first other free
   rung, so a two-rung ladder whose providers are both overloaded moves the
   Tendy 1, 2, 1, 2 on every turn asked again. `RETRIES_PER_TURN` counts the
   refusals but gates only asking again in place, never a move.

Slice 01 keeps both exactly, so it can prove nothing changed. Slice 02 fixes
the first; the second is in Later. Both are the owner's to rule.

## How and why this way

### 1. Every condition, from the code

| Event | What causes it in the world | Which adapter says it | `decide` now | `retryOf` now |
| --- | --- | --- | --- | --- |
| `spent` | A usage window is used up: Claude Code's five-hour or weekly limit (`rate_limit_info` rejected, or the `rate_limit` error), Codex's usage limit, LiteLLM's "budget exceeded" 429 | Claude Code, Codex, Pi | Marks the account until its reset (or the declared reset time, or unknown). Moves to the first other free rung; none, holds until the earliest reset | Asks again after the reset plus jitter when one is named; otherwise never |
| `rate-limited` | An HTTP 429 that is not a budget; also Tend's own mark when a switch fails to launch (`LAUNCH_REFUSED`) | Pi only | Marks for 5 minutes or until the named reset; moves as above | Asks again at the reset, or in 5 minutes |
| `spend-limit` | A credit or spend limit | No adapter yet (read from records only) | Marks with no end; moves as above | Never |
| `overloaded` | The provider is overloaded (HTTP 529, `overloaded_error`) | Claude Code | No mark. Moves to another free rung if there is one; otherwise stays | 15 s, doubling, up to 4 a turn |
| `server-error` | HTTP 5xx, a model that does not exist (404), LiteLLM "no fallback model group", a dropped connection | Claude Code, Pi | As overloaded | 60 s, doubling, up to 4 a turn |
| `signed-out` | HTTP 401, an expired or revoked sign-in | Claude Code, Pi | Marks with no end; moves; none, holds "sign in" | Never |
| `content-refused` | The model refuses the request (`content_filter`, a refusal stop) | Pi, OpenCode, Claude Code (a result with `stop_reason: "refusal"`). Codex reports none | No mark. Goes to the refusal route if one is set and free; else as overloaded | Never |
| Warning (`warned`) | The account is nearly out (Claude Code `allowed_warning`, Codex under 100 %) at the end of a work turn | Claude Code, Codex | With "Write a handoff, then move": asks for a handoff, then moves to the first other free rung, unless that is the account it was warned off; otherwise stays | — |
| Account frees | A mark's end passes | the ledger | Seen at the next wake or idle | — |
| Wake | The timer: the reset of the account a refusal left, or a hold's end | Tend | Current spent: best free rung (or hold). Else climbs to a better free rung unless it started there or stands on the refusal route | Asks again if a turn is owed |
| Idle | A turn ended with no warning | Tend | After a refusal route with "next message": back to the best free rung. Else climbs only if `returnOnReset` or it stands off the ladder | — |
| Pin | The person or an agent pins or unpins | Tend | Moves to the best free rung if it ranks above; none free, holds | — |

**The owner's three.**

- "429s" is `rate-limited` on Pi. On Claude Code a 429 arrives as `spent`
  (its `rate_limit` error is the usage limit). `overloaded` (529) is its
  cousin and has its own condition.
- "Out of usage" is `spent`, and `spend-limit` when an adapter reports one.
  The warning before it is its own condition, "Nearly out of usage".
- "Security blocked" has two readings:
  - **The model refusing the content** is `content-refused`. As a condition
    it is a line like "Refused the request → a careful model, back on the
    next message", which is today's refusal fallback. It fires on Pi,
    OpenCode and Claude Code cards. Codex reports none: no recorded or
    documented Codex frame tells a refused request from an ordinary error.
    The recording needed is one Codex `turn/completed` whose turn the model
    or its safety layer refused, showing what `error.codexErrorInfo` and
    `misalignment` carry then.
  - **Tend's Safety holding a call** is not a model refusal. Safety refuses
    the call, warns at three refusals and stops the turn at five; routing
    hears "stopped" and settles. As a condition it would move the Tendy to
    another configuration and ask again, which routes around Safety's
    decision with a different model making the same calls. Lean: it is
    not a condition. If the owner wants one, the honest version holds the
    Tendy and says so, and is in Later.

### 2. The map

**Kept shape** (`models.ladders`, a list; protocol codec so the app and the
daemon read the same thing):

```ts
type CardId = Id<"CardId">                       // the common id grammar, unique in its map
type Place = { readonly x: number; readonly y: number }   // whole numbers ≥ 0, canvas units of a 560-wide canvas
type Card = { readonly id: CardId; readonly route: Picked; readonly at: Place }

type FallbackCondition =
  | "spent" | "spend-limit" | "rate-limited" | "overloaded" | "server-error" | "signed-out" | "content-refused"
  | "any-refusal"                                // every refusal no line on its own kind catches
  | "warned"
type BackCondition =
  | "free-again"                                 // "Back when free again": the card it goes to has its account free
  | "next-message"                               // "Back after the next message": the turn after this one ended
type MapCondition = FallbackCondition | BackCondition
type Line = { readonly from: CardId; readonly on: MapCondition; readonly to: CardId }

type FallbackMap = {
  readonly name: LadderName
  readonly serves: readonly RoleId[]             // role ids and REST, as today
  readonly start: CardId | null                  // null only when cards is empty
  readonly cards: readonly Card[]
  readonly lines: readonly Line[]                // list order is the order lines are tried
}
```

Every field is required. A map is refused (in words, naming the card or
line) when two cards share an id, a line names a card the map lacks,
`start` is null with cards or names no card, two lines are the same from, on
and to, or a place is not a whole number ≥ 0. A program not under Programs is
refused as today. A fallback line may come back to its own card (a refusal
fallback asked again).

**A line back is refused** when:

- it goes to its own card: "the line back from b goes to b itself: a line
  back goes up to a card the Tendy came by";
- its card is not passed on the way to where it leaves, that is, the start
  does not reach it without going through the card it leaves from, or it
  does not reach that card along fallback lines: "the line back from b goes
  to c, which a Tendy does not pass on its way to b: …". A line back from
  the start is always refused this way;
- it is "Back when free again" to a card on the account it leaves from:
  "the line back from b to a waits for a's account to be free again, but b
  is on that account already". Tend has no account that can never be spent,
  so this is how "a card with no account that can be spent" reads here.

The editor offers only lines back that pass, and when a change (another
start, a line removed, a card's account changed) leaves one that no longer
passes, it is taken out as the map is written and the note under the map says
which and why.

A map kept before this, with `back` on its lines, is read as the same
behaviour with lines back drawn (below); a write in that shape is refused:
"fallback map N has a way back written on a line: draw each way back as a
line of its own".

**Where a Tendy starts**: the first card usable here, in the map's order
from the start (the start, then depth first along its lines in list order;
cards no line reaches come last, in list order). That is today's "first
walked rung".

**Which roles**: `serves`, unchanged: a map naming the role wins, then a map
serving "Every other role" whose fence it does not cross.

**The walk.** Words used below: a card is *free* when it is usable here (in
the role's fence, its account on this machine, its program here, its tools
fit) and its account is free in the ledger. *Walking on* a condition from a
card tries its lines on that condition in list order; a target that is not
free is passed through, its own lines on the same condition tried in turn;
each card is tried once per decision. Standing on a card, when a line leaving
it has its condition met, the Tendy moves along it: lines back are followed
like any other line, and nothing about the way it came is kept.

- **A refusal** at card X:
  1. On a refusal of the request: X's first line on `content-refused`, if
     its card is free.
  2. Walking on the refusal's own kind and on `any-refusal` from X, the
     first free card not on the refusing account.
  3. A Tendy on no card walks from the start.

  A move never lands on the account that refused. With nowhere to go: if
  X's own account is free it stays, and `retryOf` decides when it is asked
  again; if not, it holds until the earliest free time of the cards on the
  map (cards a refusal of the request leads to are not waited for) and its
  own.
- **A warning** at X, only if X has a line on `warned`: the first free card
  on another account walking on `warned`. If that is the account it was
  warned off, it stays. A card with no `warned` line stays until the limit
  is spent.
- **Going back** (a wake or the end of a turn, its own card free):
  1. At the end of a turn, X's lines on "Back after the next message", in
     list order: the first whose card is free, or, its card spent, the first
     free card walking on `any-refusal` from it.
  2. Then, unless it started where it stands, X's lines on "Back when free
     again", in list order: the first whose card is free and not the account
     it was warned off.
  3. No line back met: it stays. No line back at all: it never goes back
     (finding 1 stays fixed).
  - On a wake with its own card spent, it walks as on `any-refusal`.
  - A Tendy on no card goes to the first free card from the start.
- **Two lines back met at once**: the one kept first wins. The lean was the
  line to the card it came from, then the kept order; that needs the way it
  came kept per Tendy and does not match a ladder, which goes back to its
  best free rung (rung 3 with rungs 1 and 2 free goes to 1 though it came
  from 2). With the lines drawn best first, the kept order gives that.
- **A pin**: the first free card in the map's order from the start; it moves
  there if that ranks above its own account's first card, else stays;
  nothing free, it holds.

**A condition with no line** does what a ladder does now when nothing else
is free: stay and let `retryOf` ask again in place, or hold until the
earliest free time. Nothing is guessed.

**Cycles** are allowed (A → B on 429, B → A on 429). A walk tries each card
once per decision, so one decision always ends. Over time, a card left on a
refusal that marks its account is not free until the mark ends, so the walk
passes it and holds. The case that can still trade back and forth is two
free accounts both overloaded, which ladders did too (finding 2): a move counts as a retry, so past `RETRIES_PER_TURN` in one turn the Tendy stays and says so.

**Retrying beside moving**: unchanged. On a refusal Tend asks `retryOf`, then
`decide`. A move asks the turn again on the new card at once. A stay asks
again when `retryOf` says, or never. A hold waits for the wake.

**The way it came** is no longer kept. Slice 03 kept it per Tendy (`came`)
because a line said only *whether* to come back, not where to; a line back
now names its card, so the drawing holds what `came` held. The kept part is
main's again (`pin`, `retry`, `landing`, `warnedOff`); no released build
wrote `came`.

**`decide` stays one pure function**, with the same signature:

```ts
type WalkCard = { readonly id: CardId; readonly route: Route; readonly usable: boolean }
type Walk = { readonly start: CardId | null; readonly cards: readonly WalkCard[]; readonly lines: readonly Line[]; readonly fence: Fence }
type Standing = { readonly route: Route; readonly startedHere: boolean; readonly warnedOff: Account | null }
export const decide = (standing: Standing, event: RoutingEvent, walk: Walk, ledger: Ledger): Decision
```

`walkOf(map, fence, has)` marks cards unusable instead of dropping them, and
`hereOnly` in `models/index.ts` does the same, so a walk passes through a
card that cannot run here exactly as a ladder skipped its rung.

**The proof**: `routing.test.ts` keeps every test body. Its helpers
`walk(rungs, returnOnReset)` and `walkOf(ladder…)` read the ladder as a map
first. A second test moves today's `decide` into
`apps/daemon/src/models/test-support/ladder-oracle.ts` and compares it with
the map's on seeded cases (ladders of one to five rungs over two programs,
every rule, standings on and off the ladder, every event, ledgers with
marks), from `world`'s controlled random, so a failure prints its seed.

### 3. Nothing kept is lost

**One mechanism, one setting.** The setting changes shape: it reads old,
writes new. An item with `rungs` is a ladder and is read as a map; an item
with `cards` is a map. From slice 04 the app writes maps only, and the
daemon refuses a write of a ladder shape ("write a map: cards, lines,
start"). A kept ladder is rewritten as a map the first time its row is
changed. No second kind of thing lives beside ladders.

**The translation** (`mapOfLadder`, in protocol, pure):

| Ladder | Map |
| --- | --- |
| `name`, `serves` | the same |
| rung *i* | card `rung-i`, its route |
| first rung | `start` (null for a ladder with no rung) |
| rungs in order | a line `rung-i → rung-(i+1)` on `any-refusal`, and from every rung below the first a line back to the first on `any-refusal`, kept before it: a refused Tendy tries from the top, as a ladder does |
| "Go back when the limit resets" | from each rung, a line "Back when free again" to every rung above it, best first, stopping at the first rung on its own account (a ladder ranks accounts) |
| "Stay on the fallback" | no line back |
| "Write a handoff, then move" | a line on `warned` from each rung to the next, and from every rung below the first back to the first |
| "Stay until the limit is spent" | no `warned` line |
| refusal fallback | for each rung, its route made concrete (the rung's own account when the fallback names none), one card per distinct route (`refusal-i`), a line `rung-i → refusal-i` on `content-refused`; a fallback equal to a rung points at that rung. Each refusal card has a line to the first rung on `any-refusal` (and on `warned` with a handoff), and a line to itself on `content-refused`, since a ladder asks its refusal route again when it is refused there |
| its "Back" "next message" | a line "Back after the next message" from each refusal card to the first rung |
| its "Back" "stay" | no line back |

A map kept with `back` on its lines is read the same way: its lines stay,
`whenFree` on the line a card was reached by becomes "Back when free again"
lines from it to each card passed on the way there, best first, up to its
own account; `nextMessage` on a line into a refusal card becomes "Back after
the next message" to the start; `stays` is no line; and the lines from the
top and back to itself are added as above. A ladder is translated through
the same reading, so the two cannot drift.

The translation draws more than a ladder's words said: a two-rung ladder
with a refusal fallback is ten lines. That is what a ladder did; the map
shows it.
| positions | laid out by the same Tidy as the editor: rungs down the first column, refusal cards beside them |

The pin `{ kind: "ladder", ladder }` keeps naming a map by its name.

### 4. The editor: a mini canvas in Settings

Each map is a row in Settings › Models, as each ladder is now
(`AddableRows`): its name, the Serves chips and Remove above, the canvas
below, the refusal note under it. A map kept in a garden above is drawn the
same, with no presses, and its "from" words.

**Cards**, 160 wide on steps of 184 across and 160 down, so three sit across the Settings pane (528 at a 1440 window). Top line: the
program's mark in the text's colour and the program's name. Then the account
(`accountWords`), then the model and effort. Every line wraps. The start
card's top line also says "Starts here" beside a play glyph. A card is one
press: its menu holds Change… (the `RoutePicker`), Connect…, Move…, Make it
the start, Remove.

**Lines** are solid, with an arrowhead, drawn in SVG from edge to edge.
Their words sit on the line in a small label that wraps: the condition
("Out of usage", "Back when free again"). A line back ends in an open
arrowhead, a fallback line in a filled one, and its words start with
"Back", so the two are told apart by words and arrow, never by colour or
dashes. When one card has two lines on the same condition, the words say
which is tried first ("Out of usage, tried first"). Two lines between the
same two cards, one each way, bend apart. The label is the line's press:
change the condition, try it earlier or later, remove.

**Condition words**, in the menu and on the lines: Out of usage · Nearly out
of usage · Too many requests (429) · Overloaded (529) · Server error ·
Signed out · Spend limit reached · Refused the request · Any refusal · Back
when free again · Back after the next message.

**By hand**: drag a card to place it (snaps to 8). Drag from a card's
Connect press (a small arrow glyph on its right edge) to another card; on
release over a card the conditions open, and the line is written once one
is chosen. A line back is offered only to a card it may go back to. Release
anywhere else and nothing is made.

**By keyboard and screen reader**: the cards are buttons in the map's order
from the start, so Tab reads the map as it is walked; each card's accessible
description names its lines in words ("Out of usage goes to Pi, work key,
kimi", "Back to Claude Code, opus when it is free again"). Connect… offers
the conditions, then the cards that line may go to by their words. Move… lets the
arrow keys move the card by 8 (shift: 40) until Enter or Escape; the new
place is said. A line's label is in the Tab order after its card.

**By an agent**: the map is kept data. `settings.write` on `models.ladders`
with a whole map or a path into one; every refusal comes back in words.

**Width**: places are kept for a 528-wide canvas. Narrower, places compress
across (cards keep their size and their words never shrink). Under 400 the
canvas gives way to its list form: each card as a row in the map's order,
its lines as sentences under it, with the same presses. The canvas is as tall
as its lowest card plus a row; dropping a card low grows it.

**Ten cards**: a Tidy press lays the map out from the start down, one row per
step from the start, three across, lines that go back up bending to the side.
Kept places are the owner's until he presses it. Nothing pans or zooms;
nothing moves at rest.

**A refused map**: a card whose program is not under Programs says so in its
body ("pi is not listed under Programs for this garden") in the refusal
colour, as a missing account does today; a card whose account a machine lacks
says which machine. A map with no start says "No card starts this map" above
the canvas with Make it the start on each card. A kept item that does not
read at all draws as an empty frame with the refusal words and Remove, never
dropped silently as `laddersIn` does now.

### 5. Drawn by hand or with a library

**React Flow (`@xyflow/react` 12)**, MIT. From memory, not fetched (the
brief forbids sending anything out): roughly 50–60 KB min+gzip with its
`@xyflow/system`, `d3-zoom`, `d3-drag`, `d3-selection`, `zustand` and
`classcat`. It would save dragging, connecting by handles, edge paths and
labels, and arrow-key moving of a focused node. For this use it costs as much
as it saves: pan, zoom, the dotted background, animated edges and its own CSS
all have to be turned off or overridden; connections start from handle dots,
not from a press; its edge labels do not wrap or take a press of ours; and a
dozen cards need none of its viewport work.

**By hand**, reusing `board.tsx`'s carry, `PressMenu`, `RoutePicker`,
`ProgramMark` and `Note`: a canvas of absolutely placed card buttons over one
SVG of lines, about 350 lines; connect by drag and by menu, about 120; Tidy,
about 80; the list form, about 100; with tests about 500 more.

**Lean: by hand.** No dependency is added.

### 6. Words

A map is not a ladder. In the window: the section is **Fallbacks**, one is a
**fallback map** ("Add a fallback map", "Pin on the fallback map main").

The code and the kept id can follow or stay:

| Choice | Cost |
| --- | --- |
| A. New words in the window only; `models.ladders`, `LadderName`, `PinnedOn.kind: "ladder"` stay | Nothing moves. The code says ladder for a thing that is not one; agents reading settings see the id. |
| B. A, and the code renames (`Ladder` → `FallbackMap`, `ladders.ts` → `fallbacks.ts`, helpers) | One mechanical slice over about 40 files; no kept data moves. |
| C. B, and the id becomes `models.fallbacks` and the pin kind `map` | The settings store reads the old id once and writes the new one; kept pins in every Tendy's part read old and write new; the phone app and the wire change together, so the phone is built with the same install. |

Lean: B in slice 07, C only if the owner wants the word gone everywhere.

## Rulings this changes

- **P17** "The ladders keep their own editor": the maps keep their own
  editor, the canvas.
- **FX2** "Add" on a found program writes the map `main`: one card on that
  program with the machine's own sign-in and its own model, the start,
  serving every role, no lines.
- **FX8** a new ladder is saved with a name and a first rung, Warning and
  Return chosen: a new map is saved with a name and its first card; the rules
  live on lines.
- **Ladder Warning, Return, Back rows**: gone; they are lines and their
  words.

## The owner's to decide

| Question | Lean |
| --- | --- |
| What one is called in the window | "Fallbacks", one "fallback map" |
| What happens to "ladder" in code and the setting id | B: code renames, the id and wire stay (slice 07) |
| Fix finding 1: "Stay on the fallback" stays at the reset's wake too | Yes, slice 02 |
| Fix finding 2: two overloaded accounts trading a Tendy | Yes, its own slice after 03: a move on a refusal counts toward `RETRIES_PER_TURN`, and past it the Tendy stays where it is, says so, and the person's next message is asked there (a stay, as after the last retry today, not a hold: a hold would need a new kind of "until") |
| Safety stopping a turn as a condition | No: it would route around Safety |
| A library for the canvas | No, drawn by hand |
| The Tendy keeps the way it came (`came`) once a card can have two ways in | No longer: going back is drawn as its own line (owner's ruling), so `came` is dropped |
| Two lines back met at once | The one kept first wins (the lean "the card it came from first" needs `came` and does not match a ladder) |
| A ladder whose role's fence takes out a rung on the account the Tendy stands on (rungs claude·opus, pi, claude·sonnet; opus fenced; on sonnet with pi free) | The drawing keeps that rung's place: there is no line back from sonnet to pi, so it stays; the ladder went back to pi. The oracle's 20 000 cases do not meet it; 200 000 do, and it is the only kind of difference. Pinned by its own test. Change: draw lines back past a rung on the same account and let a fenced card be passed over |
| A ladder's translation draws many lines (two rungs and a refusal fallback: ten) | Kept exact; a simpler drawing would change what a kept ladder does |
| Under 400 wide the canvas becomes a list | Yes |
| A condition "after it was asked again N times" (retry in place, then move) | Later |

## Later

- A line "after asked again N times", so an overload is retried in place
  before moving.
- Safety stopping a turn holds the Tendy and says so on its line, if wanted.
- Codex reports a refusal of the request, once a recording shows its shape,
  so that condition fires on its cards.
- A map shared across gardens by name rather than copied.
