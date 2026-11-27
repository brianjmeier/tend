# Fallbacks are two kinds of map: accounts and models

Rewritten 27 November 2026 on `brian/fallback-graph` (rebased on
`origin/main` at `672de0b495`, tend 0.1.7), after the owner drew what he
meant. It replaces the one-map shape this branch built in slices 01–06; what
of those slices stands is under "What survives". The build is in
[`issues/`](issues/): FG-08 to FG-12, one slice each, test first.

## Why

Brian, 27 November, first: "I want them to be set up with a graph you move
connect manually. Because there are many conditions, like 429s, out of
usage, security blocked, is not linear, so i want a better ui for it with a
mini canvas in settings that you have the configurations and you connect
through conditions to set them up."

Then, on the built editor: "I dont think the graph did what I expected", and
he drew two maps. An **Accounts** map whose cards are accounts, with lines
down on "Weekly limit reached", "5h limit reached", "Budget reached" and lines
up on "Weekly limit restored", "5h limit restored", "Budget reset". A
**Models** map whose cards are models, with lines on "Security blocker" only.
Cards of one program share a look in both.

His rulings that day:

- "'back when it frees' is not a detail on the fallback transition, it's its
  seperate transition up the tree", and: "For the diagram on the left, I'm
  sure there has to be a better way to draw all the 'restore' arrows."
- Each account says which models it serves; when one map moves, the other
  steps down to the first card that fits (agreed).
- Too many requests, overloaded, server error, signed out and the warning
  before a limit are lines on the Accounts map (agreed).
- "if there's a security blocker that's going to stay for the rest of the
  session, so we lock the fallback."
- "You can create as many maps as you want and choose what gardens or roles
  it applies to. Overrides apply downwards, for example. Safety will have its
  own special account and model fallbacks. And the role Fixers and Reviewers
  as well, regardless of what garden they are on they must start on another
  account that is not claude code or the base, but the tend-automations."
- "agreed with your three fallback decisions but changing the
  model/account/program explicitly, through the ui, also locks." The three:
  restore is a mark on the card, a step down made only for fit undoes itself,
  and a Tendy stands on the card of the model it started with.

Which accounts, models and roles exist is setup, never built in: no name from
his drawing appears in code, tests or fixtures.

## What

A garden's fallbacks are **Accounts maps** and **Models maps**, as many of
each as the person draws, each applying to roles, to gardens, or to
everything.

- An **account card** is a program with one account. It lists the models it
  serves (ticked from what the program lists) and may carry a **restore
  mark**: Tendies that left it come back when it is free again.
- A **model card** is a model and its effort, or "the program's default".
- An Accounts map's lines leave a card on a service condition ("5h limit
  reached", "Too many requests (429)", …) and go down to another account.
- A Models map's only line is "Security blocker". Nothing comes back along
  it: the model is locked for the rest of the session.

A Tendy keeps two positions: its account card, and its *wanted* model card.
The model it runs is the first model at or below the wanted one that its
account serves. A person's explicit pick in the UI locks, as a security block
does.

Every ladder and map kept today is still read, and those that can be drawn as
two maps behave as they did (proved by the oracle).

## What exists

| Where | What it does today |
| --- | --- |
| `packages/protocol/src/fallback-maps.ts` | The kept ladder (`KeptLadder`, its codec) and the two kinds of map, their codecs and refusals; `keptFallbacksOf` reads a ladder as its pair. (The one-map `fallbacks.ts` built in slices 01–06 is deleted.) |
| `apps/daemon/src/models/routing.ts` | `Walk`, `Standing {route, startedHere, warnedOff}`, `decide(standing, event, walk, ledger)`: stay, move or hold over one map. `servingOf` (a map naming the role, then "every other role"). Fences. |
| `apps/daemon/src/models/index.ts` | `resolveSpawn`, `walkFor` (a route pin walks a one-card map), kept per-Tendy part (`pin`, `retry`, `landing`, `warnedOff`). |
| `apps/daemon/src/models/ledger.ts` | Marks per account and window (`WindowName`), `freeAt`, `isFree`. |
| `apps/daemon/src/models/ladders.ts` | `models.ladders`: reads ladders and maps, refuses a ladder-shaped write. |
| `packages/programs/src/*/translate.ts` | Each adapter's refusals. `spent` carries a `WindowName` the program said: Claude Code `five_hour`, `seven_day` (and `usage` when unnamed); Codex `<n>_hour`, `<n>_day` from the window's minutes (the slot name `primary`/`secondary` when unsaid); Pi `budget`. |
| `packages/protocol/src/facts.ts` | `limitKindWords`: the patterns that already read a window as "five-hour window", "weekly limit", "budget". |
| `packages/protocol/src/picks.ts` | `PickEntry.models`: the models a program lists (`KeptModels`), per program, not per account. `PinnedOn`: `ladder` or `route`. |
| `apps/app/src/settings/fallbacks.tsx` | `FallbackMaps`, the editor: canvas, drag, Connect…, Move…, Tidy, list form under 400, as one component with required props. |

**What a pin does today** (`models/index.ts` `walkFor`, `routing.ts`):

- A **route pin** (the composer's pick, or a spawn given a route) walks a map
  of one card. On a refusal it has nowhere to go: it stays if its account is
  free (and `retryOf` decides), otherwise it holds until the account frees.
  At the reset's wake it resumes on the same route. It never falls and never
  climbs.
- A **ladder pin** walks the named ladder fully, climbing included
  (`startedHere` is cleared for a pinned Tendy).

## How and why this way

### 1. Conditions

**On an Accounts map**, a line leaves an account card on one of:

| Condition | Words | Fires on |
| --- | --- | --- |
| `five-hour` | "5h limit reached" | `spent` whose window reads as five hours |
| `weekly` | "Weekly limit reached" | `spent` whose window reads as weekly (seven days) |
| `budget` | "Budget reached" | `spend-limit`, and `spent` whose window reads as a budget |
| `usage` | "Usage limit reached" | any usage limit no line on its own window catches (so an old `spent` line reads exactly), Claude Code's unnamed `usage` and Codex's bare slot included |
| `rate-limited` | "Too many requests (429)" | `rate-limited` |
| `overloaded` | "Overloaded (529)" | `overloaded` |
| `server-error` | "Server error" | `server-error` |
| `signed-out` | "Signed out" | `signed-out` |
| `warned` | "Nearly at a limit" | a warning at the end of a work turn |
| `any-refusal` | "Any refusal" | any refusal no line on its own kind catches, a refused request with no security line included (as a ladder does) |

A window is read once, in protocol, by the patterns `limitKindWords` already
uses (`5`/`five` hour → five-hour; `weekly`/`7`/`seven` day → weekly;
`budget` → budget), so the ledger, the notes and the map agree.

**Which are offered** for a card: each adapter declares the limits it can
report (`limits: readonly LimitKind[]` beside its `models`): Claude Code
five-hour, weekly, usage; Codex five-hour, weekly, usage; Pi budget, usage;
OpenCode none (it reports no usage limit). In `packages/programs/src/limits.ts`. That is a fact about the program, not setup. The other
conditions are offered on every card.

**On a Models map** there is one condition, `security-blocker`, "Security
blocker": the model refused the request (`content-refused`). Tend's Safety
holding a call is not this condition (it would route around Safety), as
before.

### 2. The kept shape

`models.ladders` stays the setting (slice 07 owns the words); its items are
now two kinds of map. A protocol codec so the app and the daemon read the
same thing. Every field required.

```ts
type MapApplies =
  | { readonly kind: "everything" }
  | { readonly kind: "roles"; readonly roles: readonly RoleId[] }       // empty: applies to no role yet
  | { readonly kind: "gardens"; readonly gardens: readonly TendyId[] }  // empty: applies to no garden yet

type ModelTarget = { readonly kind: "model"; readonly model: ModelId } | { readonly kind: "default" }

type AccountCard = {
  readonly id: CardId
  readonly program: ProgramName
  readonly credential: PickedCredential
  readonly serves: readonly ModelTarget[]   // at least one
  readonly restore: boolean                 // the restore mark
  readonly at: Place
}
type ModelCard = { readonly id: CardId; readonly target: ModelTarget; readonly effort: Effort | null; readonly at: Place }

type AccountCondition = "five-hour" | "weekly" | "budget" | "usage" | "rate-limited" | "overloaded" | "server-error" | "signed-out" | "warned" | "any-refusal"
type Line<On> = { readonly from: CardId; readonly on: On; readonly to: CardId }

type AccountsMap = { readonly kind: "accounts"; readonly name: LadderName; readonly applies: MapApplies; readonly start: CardId | null; readonly cards: readonly AccountCard[]; readonly lines: readonly Line<AccountCondition>[] }
type ModelsMap   = { readonly kind: "models";   readonly name: LadderName; readonly applies: MapApplies; readonly start: CardId | null; readonly cards: readonly ModelCard[];   readonly lines: readonly Line<"security-blocker">[] }
type FallbackMap = AccountsMap | ModelsMap
```

A map is refused, in words naming the card or line, when: two cards share an
id; two account cards share an account; two model cards share a target and
effort; a line names a card the map lacks or its own card; two lines are the
same; `start` is null with cards or names no card; a place is not a whole
number ≥ 0; `serves` is empty; a program is not under
Programs (as today). Two maps of one kind applying to the same role, the same
garden, or both to everything, are refused: "the Accounts maps x and y both
apply to the role builder: a role takes one".

### 3. Which models an account serves

The route picker reads `PickEntry.models`: what the program lists
(`claude-code`, `pi`, `codex` and `opencode` all list theirs), **per program,
not per account**. So an account card keeps `serves` explicitly, and the
editor offers the program's listed models as ticks, every one ticked when the
card is made: nothing is typed. "The program's default" is a tick of its own.
When a program's listing failed or is not in yet, the card offers the
picker's model field for that card only, and says why.

Keeping the list on the card (not deriving it at each decision) keeps
`decide` pure over kept data, and lets two accounts of one program serve
different models, which a translated ladder needs.

### 4. Restore is a mark on the account card

A restore arrow in his drawing says nothing its target does not: it ends at
the card whose limit came back and starts at every card below. So an account
card carries one mark, `restore`. It is drawn as short arrows entering the
card, one per condition its own lines out leave on, with words derived from
them: "5h limit reached" out gives "5h limit restored" in, "Weekly limit
reached" gives "Weekly limit restored", "Budget reached" gives "Budget
reset", "Too many requests (429)" gives "Requests allowed again", "Signed
out" gives "Signed in again". Overloaded and server error leave no mark in
the ledger, so they restore at once. Nothing is picked twice. Mark off: a
Tendy that left the card does not come back to it ("Stay on the fallback",
finding 1 stays fixed).

### 5. The walk

**Kept per Tendy**, beside `pin`, `retry`, `landing`, `warnedOff`:

```ts
type Wanted = { readonly card: CardId; readonly locked: boolean }   // locked: by a security block, for the session
// KeptTendy gains wanted: Wanted | null. A part written before reads null: wanted is the card of the model it runs, else the map's start.
```

The account card is not kept: it is the card of the account it runs on
(accounts are unique in a map). The wanted model must be kept, because the
model it runs can be a fit step below it.

**`decide` stays one pure function**:

```ts
type Walk = { readonly accounts: AccountsWalk; readonly models: ModelsWalk; readonly fence: Fence }   // cards marked usable here, as today
type Standing = { readonly route: Route; readonly wanted: Wanted | null; readonly locked: Lock; readonly startedHere: boolean; readonly warnedOff: Account | null }
type Lock = { readonly account: boolean; readonly model: boolean }     // an explicit pick (see 6)
type Decision =
  | { readonly kind: "stay" }
  | { readonly kind: "move"; readonly to: Route; readonly wanted: Wanted | null; readonly why: Why }
  | { readonly kind: "hold"; readonly until: At | null }
export const decide = (standing: Standing, event: RoutingEvent, walk: Walk, ledger: Ledger): Decision
```

**Fit.** The Models map's *order from* a card is that card, then the cards
it reaches along its lines, depth first in list order. The model an account
runs for a wanted card W is the first card in W's order that the account
serves; if none, and W is not locked, the first card in the whole map's order
(from the start, then cards no line reaches, in list order) that it serves.
An account that runs nothing for W is not usable for this Tendy. So a step
down made only for fit undoes itself when the Tendy is back on an account
that serves W, and a locked W is never stepped above.

**On a refusal** at account card A running model card M:

1. A refused request (`content-refused`): if M has a security line whose
   card some usable, free account can run, W becomes that card, **locked**.
   The account stays if it serves the new model; otherwise it is the first
   free usable card from the Accounts map's start that does. No security
   line out of M: it falls to step 2 as `any-refusal`.
2. Any other refusal: walking A's lines on the refusal's condition and on
   `any-refusal`, in list order, passing through cards that are not free, the
   first free card on another account that runs a model for W.
3. Nowhere to go: stay if A is free (and `retryOf` decides), else hold until
   the earliest free time of the cards on the map and its own.

**A warning** at A, only with a `warned` line: as step 2 on `warned`; not
the account it was warned off.

**Going back** (a wake or the end of a turn, A free): the restore-marked
cards on the way from the start to A, nearest the start first; the first that
is free, not warned off, and runs a model for W, unless it started where it
stands. Mark off everywhere: it stays. On a wake with A spent, it walks as on
`any-refusal`. A Tendy on no card goes to the first free card from the start.

**Two restored at once**: the one nearer the start wins (the map's order).
The tie rule built earlier (the line kept first) has nothing left to decide.

**Nothing fits or everything is spent**: hold until the earliest reset, as
today.

### 6. Locks

- **A security block** locks the wanted model for the rest of the session:
  no restore and no fit step moves W above it. A blocked locked model can be
  blocked again and move further down its lines.
- **An explicit pick in the UI** (the composer's picker, a spawn given a
  route) is today's **route pin**, kept exactly: the Tendy stays on the
  picked program, account and model; a refusal there stays or holds until
  its account frees, and nothing moves it, up or down, until the person picks
  again or unpins. A new session starts unlocked. Today's picker always picks
  program, account and model together, so a pick locks both positions.
  Team-lead's reading ("a lock stops climbing, not falling") would let a
  refused pick fall; today's pin does not. Kept as today, and the owner's to
  decide.
- **A ladder pin** names an Accounts map by name and walks it fully, as
  today, with the Models map of the same name when there is one (a kept
  ladder reads as both); otherwise the Models map resolves as usual.

### 7. Which maps a Tendy gets

One Accounts map and one Models map, each resolved on its own, from the
maps kept on its garden and every garden above it (as settings inherit
today, nearest first):

1. a map applying to the Tendy's role, wherever it is kept ("regardless of
   what garden they are on");
2. otherwise a map applying to the nearest garden around it ("overrides
   apply downwards"): a map applied to a garden applies to that garden's own
   Tendy and to everything inside it, so the Tendy itself is tried first when
   it is a garden, then the garden it stands in, then the gardens above;
3. otherwise a map applying to everything, the nearest kept first.

A role's fence still applies: a garden's map or a map for everything whose
cards the fence crosses is passed over, as `servingOf` does, so a fenced role
in a garden whose map it cannot use still gets the map for everything. Safety's reviewer is a role like
any other here, and Fixers and Reviewers get their own maps by role; their
accounts are setup. No map at all: as today, "no program chosen".

### 8. Reading what is kept

Old items are read; writes take the new shape only, and the app rewrites
every kept item as two maps on any write.

**A ladder** becomes an Accounts map and a Models map with the ladder's name
and `applies` from its `serves` (`REST` is everything):

- one account card per rung, in rung order, serving exactly the rung's model
  (or the default) and the refusal route's model when that route is on the
  same account; `restore` = `returnOnReset`;
- `any-refusal` lines rung i → i+1, and from every later rung back to the
  first, so a refused Tendy goes to the first other free rung as today;
  `warned` lines likewise when `onWarning` is "handOff";
- one model card per distinct rung model, in rung order, the first the start;
- a refusal route: its model card, and a security line from every rung's
  model to it; its account, if on no rung, a card of its own serving its
  model.

**It behaves exactly as the ladder when** no two rungs share an account, it
has no refusal route, and it serves every other role alone or roles alone. The
class that does not:

- a ladder serving roles and every other role reads as two pairs: the map of
  its own name for those roles, and the map `<name>-everything` for
  everything, said in words on the map;

- two rungs on one account (a model change within an account on a usage
  refusal) cannot be drawn as two maps: the account is one card. Read as one
  card serving both models, the first rung's model wanted;
- a refusal route: its first move on a refused request is the ladder's, and
  from then on the owner's ruling locks that model for the session. A ladder
  that said "stay" still moved off the refusal route on a later usage limit,
  to a rung running another model; the lock does not, and with "back on the
  next message" it no longer comes back.

The oracle (`test-support/ladder-oracle.ts`) is 0.1.7's `decide` with one
change, not 0.1.7's code word for word: the fix that holds a Tendy at its
reset's wake. On 0.1.7 a wake climbed back to an earlier rung even when the
ladder's `returnOnReset` was false; the oracle climbs only when it is true or
the Tendy stands off the ladder. That is a change of behaviour from 0.1.7,
made on purpose. The oracle runs on the exact class only, on seeded cases as
before, and a named test pins each inexact kind. It sets aside, as changed on
purpose: a Tendy on no rung's account that is warned on a "handOff" ladder,
which 0.1.7 moved to the first free rung and the map keeps where it is (a
warning moves a Tendy only along a `warned` line from the card it is on); one
on no rung's account refused for its request, where 0.1.7 invented a route;
and one standing on a route its fence or machine no longer allows. Set-up's
map `main` (one rung, the default model) is exact.

**Nothing else is read.** The one-map shape this branch built in slices
01–06 was never released (no build wrote it; 0.1.7 keeps ladders only), so it
is deleted, not read: an item that is neither a ladder nor a map of a kind is
refused ("it is neither a ladder nor an Accounts map or a Models map"), and a
write of anything but maps of a kind gets one refusal ("fallback map N is not
an Accounts map or a Models map: write each as one").

**The owner's own ladders**: his setup folder
(`ai-sharing/brian-setup/tend-gardens`) keeps none; his kept ladders are in
the installed app's data, which this build does not read. Whether each is in
the exact class is for him to check (Settings shows a note on a map read from
an inexact ladder: "read from the ladder x, which changes model within one
account: check it").

### 9. The editor

Settings › Fallbacks lists Accounts maps and Models maps, each with its name
and what it applies to (roles, gardens or everything, chosen with pickers).
Everything built for the canvas is kept and used for both kinds: dragging,
Connect…, Move… and the arrow keys, Tidy, the list form under 400, and the
one component `FallbackMaps` with required props, styled with design tokens
and kit primitives only.

- An account card shows the program's mark, the account, the models it
  serves, and its restore mark (the short arrows in, with their words). Its
  menu has Change…, Models served…, Restore here (on or off), Connect…,
  Move…, Make it the start, Remove.
- A model card shows the model and effort, with the marks of the programs
  whose accounts on the map serve it.
- Lines read in his words; the Models map offers only "Security blocker".
- No label covers a card's words or another label, ever. Proved on a
  ten-card map without Tidy: rows get the room their labels need, and a
  label sits on the free side of its line.

## What survives

The conditions and how each adapter reports them; finding 1 (stays at the
reset's wake) and finding 2 (a move counts as a retry); Claude Code reporting
a refused request; the daemon refusing a ladder-shaped write; the canvas
mechanics and the component. The line as `{from, on, to}`, `came` dropped,
and one conversion for old data, all from the going-back work. What goes: a
card as a whole route, lines back, "next message".

## Rulings this changes

- **FX2** "Add" on a found program writes an Accounts map and a Models map
  `main`: one account card (the machine's own sign-in, serving the default
  model, restore on) and one model card (the default), both for everything.
- **Going back as a line** (built earlier today): restore is a mark on the
  account card.

## The owner's to decide

| Question | Lean |
| --- | --- |
| An explicit pick locks: does a refused pick fall along the map, or stay as today's pin does? | As today's pin: it stays, or holds until its account frees |
| A pick of only a model, or only an account, locking one position | Not built: the picker picks all three together today |
| What a ladder pin names now | An Accounts map by name; the Models map resolves as usual |
| A ladder with two rungs on one account | Read as one card serving both models, noted in Settings |
| A ladder's refusal route, after its first block | Locks, by his ruling: no later move to a rung running another model, and no coming back on the next message |
| Restore words for 429 and sign-in | "Requests allowed again", "Signed in again" |
| Split "Nearly at a limit" by window | Later |
| What "ladder" is called in code and the id | Slice 07, B: code renames, the id and wire stay |

## Later

- A map for a role in one garden only.
- "Nearly at a limit" split by window ("5h limit nearly reached").
- A line "after asked again N times", so an overload is retried in place
  before moving.
- Codex reports a refused request, once a recording shows its shape.
- Safety stopping a turn holds the Tendy and says so, if wanted.
