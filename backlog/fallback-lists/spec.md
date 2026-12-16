# Fallbacks are two lists: accounts in order, models in order

Option A of two, written 9 December 2026 for the owner to choose. Option B
keeps the maps and changes only the editor. Both answer the same ask.

## Why

The owner, 9 December: "improve the accounts and models fallbacks ui and logic
they are really complex and hard to understand".

What a person must hold in their head today to set up one fallback:

1. Two kinds of map, an Accounts map and a Models map, each with its own
   name, start card and "applies to", resolved separately for each Tendy.
2. Cards placed on a canvas, per machine.
3. Lines between cards, each ticked with any of ten conditions, in three
   groups, read in list order ("Try it earlier", "Try it later"), with a
   fall-through from a named limit to "Any other limit reached" to "Any limit
   or error".
4. A restore mark on each account card, read only for the cards "on the way"
   from the start to where the Tendy stands.
5. "Models served" ticks on each account card, which must meet the Models map
   or the card runs nothing.
6. Fit: the model an account runs is the first card in the Models map's order
   it serves, from the wanted card, which differs when locked.

The code carries the same weight: `routing.ts` `decide` (313 lines with its
helpers), the map half of `fallback-maps.ts` (416), and the editor
(`fallbacks.tsx` 1070, `fallback-map.ts` 345, `map-canvas.tsx` 329,
`map-layout.ts` 317). The ladder it replaced decided in 83 lines
(`test-support/ladder-oracle.ts`). Most of what is still open against the
maps is about the canvas or about the page not knowing what routing would do.

What the owner drew on 27 November is, in practice, two chains: accounts going down
on a limit and back up when it frees, and models going down on a security
block. Every ladder kept before reads as two chains. The branches the canvas
allows (a 5h limit to one account, a weekly limit to another) have no known
use.

## What

A garden's fallbacks are one item with two ordered lists.

- **Accounts, tried in order.** A Tendy starts on the first account. Any
  limit or error from the program (usage limit, budget, 429, overloaded,
  server error, signed out) moves it to the first other account that is
  free, looking from the top of the list, not from where it stands: a Tendy
  refused on the third account goes to the first if that one is free again.
  With no other account free it stays if its own is free, else holds until
  the first one frees, as today.
- **Models, wanted in order.** A Tendy wants the first model. Each account
  runs the first model on the list, from the wanted one, that its program
  lists. A security block moves it one model down and locks that model for
  the rest of the conversation, as ruled on 27 November.
- **Come back** (one switch, on by default): a Tendy that left an account
  returns to the earliest one that is free again.
- **Move on when nearly at a limit** (one switch, off by default).

Nothing on either list is a line, a condition, a place or a start card.

### The kept shape

`models.ladders` stays the setting. Its items are a new kind:

```ts
type AccountServes = { readonly kind: "listed" } | { readonly kind: "only"; readonly models: readonly ModelTarget[] }
type AccountStep<C> = { readonly program: ProgramName; readonly credential: C; readonly serves: AccountServes }
type ModelStep = { readonly target: ModelTarget; readonly effort: Effort | null }
type Fallbacks<C> = {
  readonly kind: "fallbacks"
  readonly name: LadderName
  readonly applies: MapApplies
  readonly accounts: readonly AccountStep<C>[]
  readonly models: readonly ModelStep[]
  readonly comeBack: boolean
  readonly nearlySpent: "stay" | "move-on"
}
```

`serves` is `listed` (every model the program lists, nothing to tick) unless
the person narrows it, or it was read from a map card that ticked some.
Refused, in words naming the step: one account or one model listed twice; an
account that serves `only` nothing.

### The walk

`decideOnLists(standing, event, walk, ledger): Decision` in
`apps/daemon/src/models/lists.ts`, pure, taking and giving the same
`Standing`, `RoutingEvent` and `Decision` as `decide` does now.

"Free" is free in the ledger. An account that runs nothing the Tendy may
run (its fence, the models it serves, a missing sign-in, another machine) is
passed over everywhere. "From the top" is list order, not counted from where
the Tendy stands.

| Event | Decision |
| --- | --- |
| Refused, any limit or error | the first other free account from the top, even one it was warned off; else stay if this one is free (and `retryOf` decides), else hold until the earliest time any of them frees |
| Refused, a security block | the model just below the one it ran, locked: on this account if it is free and runs that model or one further down, else on the first free account from the top that does; with no model below, or no free account that runs one, as any refusal |
| Nearly at a limit | with "move on", the first other free account from the top, unless it is the one it was warned off, then stay; else stay |
| A wake, this account still spent | the first other free account from the top it was not warned off; else hold |
| Idle or a wake, this account free | with "come back", the first free account above this one it was not warned off; else stay. A Tendy that started here stays. A Tendy on no account of the list moves to the first free one, unless it started where it is |
| Pinned to the list | the first free account from the top it was not warned off, if that is above this one; else stay. With no such account, hold |

The fence, the ledger, warned-off accounts and route pins are read as
today. The machine is not: see "What is lost, on purpose".

### Wiring

Wiring the walk is more than one call. Today `models/index.ts` resolves a
pair with `servingOf` and `pairOf` (a route pin as a one-rung pair), and
`ladderOf` takes a pin on a map by name: the Accounts map of that name, with
the Models map of the same name if there is one, else the one that serves.
It builds the walk with `walkOf` and `onMachine`, checks the fence with
`crossesFence` and `crossingOfAccounts`, and reads starts with `orderOf`.
FL-2 replaces each: accounts and models resolved each on its own, a pin on an
item by name taking that item's accounts and, if it lists any, its models, a
route pin as a list of one account, the fence over an item's accounts,
accounts on another machine marked not usable, and `orderOnLists` for
starts. A `ListWalk` has one name:
the name of the item its models come from, which is the name a kept wanted
model carries. FL-2 keeps the step `decide` in `models/index.ts` takes after
the walk, now around `decideOnLists`: on a pin event the walk did not move,
a pin on a route whose account is usable moves the Tendy to the picked route
unless it is already on it, so a pick of another model on the account it runs
on applies.

### Which list a Tendy gets

As today's maps (by role wherever kept, else the nearest garden, else
everything), but each list on its own: a Tendy's accounts come from the
nearest item that applies and lists accounts, its models from the nearest
that lists models. So Safety, Fixers and Reviewers can have their own
accounts and share everyone's models without copying them. An item that
lists no account is passed over for accounts, and one that lists no model
for models. Today an empty map still applies: an empty Accounts map holds
the Tendies it serves, and an empty Models map has each account run the
first model it serves.

### Reading what is kept

Old maps and ladders are read, and the app rewrites them as `fallbacks` on
its next write (`fallbacksOfMaps` in `packages/protocol/src/fallback-lists.ts`).

- An Accounts map and a Models map pair by name only. Any other map reads as
  an item of its own, under its own name: each list is resolved on its own,
  as each map with cards is today, and a model a Tendy is locked on is still
  found under its map's name. A map with no card reads with a note, since
  its item is passed over where the map applied.
- Cards keep the map's order: the start, then along the lines, then the rest.
- Each card keeps the models it was ticked to serve, as `only`.
- "Come back" is on when the restore marks bring a Tendy back to every
  earlier account, off when they bring it back to none, and otherwise on
  when at least half the cards are marked.
- Any "Nearly at a limit" line reads as "move on".

The reader compares what the map would decide with what the lists would,
and says each kind of difference in a note, as today's "read from the
ladder" note, naming the first card or model where it shows: a map with no
card; a card the start never reaches; where a Tendy leaving a card tries
next, on each condition and each set of conditions the lines name; where it
moves on nearly at a limit; which accounts it comes back to; the order models
are tried in when none is locked, and after a security block; and a Models
map paired by name that applied to other Tendies than its Accounts map. A
map whose lines differ in shape but not in what they decide reads with no
note.

### The editor

The mockup is `mockup.png` (from `mockup.html`). One block per item: name,
"Applies to", two columns of rows with drag handles (and Move up / Move down
in each row's menu, for the keyboard), two switches. Each account row says
which model it runs and whether it is free, from the ledger, by the same
`runsOnLists` the walk uses, so the page can no longer disagree with routing. Under 400 points the columns stack. Kit primitives and design
tokens only.

## What is lost, on purpose

- Different destinations per condition (a 5h limit to one account, a weekly
  limit to another). If a need appears, a per-account "only move on limits"
  switch covers the case asked for so far.
- Coming back on a particular limit's reset: today a wake on a spent account
  follows the lines of the limits still on it; on the lists it goes to the
  first other free account.
- Coming back to some accounts and not others.
- Stopping at an account that runs on another machine. Today a machine drops
  every line to or from such an account, so a chain through it stops there
  and the Tendy holds, and the start moves to the first card on this machine
  in the order the cards were added. The lists pass over that account to the
  next one that runs here.
- A model that is never stepped down from on a security block, while models
  below it exist. Put it last.
- After a security block, the wanted model is the one below the blocked one.
  Today it is whichever model the account then runs, which can be further
  down. The new rule lets a later account that runs the nearer model run it.

## Proof in this branch

- `apps/daemon/src/models/lists.oracle.test.ts`:
  - On 20,000 seeded cases (every event, standing, fence and ledger), the
    list walk decides as today's map walk on every map two lists can hold,
    wanted model included, except the step down after a block above.
  - On 4 x 1,500 drawn kept maps of any shape (a chain's lines copied onto
    conditions, lines added, removed or skipping ahead, branches, unreached
    cards, warned lines going elsewhere, models added in another order, maps
    of other names, a lock on either), whenever the reader leaves no note,
    the lists it reads decide as the maps, wanted model included, with the
    same one set-aside. Each such map, about 260 a seed, is decided from
    every card and one account off it, on every event, with no account
    spent, several limits on its own, several on its own and all but one
    other spent, and random marks. About two in three of them are not drawn
    as a chain, and three in five name a condition. Two maps that differ
    only when several limits are on at once run first, under every pair of
    limits.
  - On 4 x 2,000 more, on a machine that runs one program only, the same
    holds for every map whose accounts on that machine read as the same
    lists; the rest are the machine change above.
  - Each of these reaches every kind of decision on every kind of event.
  - Removing any one of the reader's checks (each condition, sets of
    conditions, a limit no line names, moving on, coming back, a namesake
    above the start) fails it.
  - On another 20,000, a ladder of its own accounts decides as the old
    ladder did, with the oracle's own set-asides.
  - Mutating the walk (no "come back", an unlocked block, the wrong locked
    order, coming back to itself, no hold) fails it.
- `apps/daemon/src/models/lists.test.ts`: each row of the table above.
- `packages/protocol/src/fallback-lists.test.ts`: the codec, its refusals,
  and reading maps and ladders, with the notes.

Nothing is wired yet: the daemon and the page still use the maps.

## Slices, if chosen

1. **FL-1** (this branch): the kept shape, the reading, the walk, the proofs.
2. **FL-2**: the daemon reads `fallbacks`, resolves each list on its own, and
   calls `decideOnLists`, replacing each call named under "Wiring". The walk
   `decide` in `routing.ts` is deleted; `decide` in `models/index.ts` stays
   and calls `decideOnLists`. `refusalTakes`, `onTheWay` and the conditions live in
   `fallback-maps.ts` with the maps, one copy each, which the reader uses
   too; they go with the maps in FL-4. The ladder oracle stays.
3. **FL-3**: Settings › Fallbacks becomes the list editor, with each
   account's state from the ledger; the agent tool that writes settings takes
   the same shape.
4. **FL-4**: the canvas, the map layout and their tests are deleted, and
   the open canvas work closes as wontfix.

## The owner's to decide

| Question | Lean |
| --- | --- |
| Lists instead of the canvas (reverses "a mini canvas in settings", chosen 27 Nov because "many conditions, like 429s, out of usage, security blocked, is not linear") | Yes: every one of those conditions still moves the Tendy on, to the first free account; what is lost is a different destination for each |
| Every limit or error moves on, no per-condition lines | Yes |
| On a machine, pass over an account that runs elsewhere instead of stopping there | Yes |
| Come back: one switch per item | Yes, on by default |
| An account serves what its program lists unless narrowed | Yes |
| After a block, want the model just below the blocked one | Yes |
| Accounts and models resolved on their own, from the nearest item that lists each | Yes |
| The word in the window: "Fallbacks", items named, no "map" or "ladder" | Yes |
