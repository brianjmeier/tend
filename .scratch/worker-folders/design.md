# Worker folders — design

Workers can be filed in folders, dragged between them and into a place inside
one, and each folder can be sorted. Written for Brian's check before any code.

## Where the line runs

`backlog/concepts.md` already decides this one. A worker and a context are
Tend's; **grouping is the user's** — "Grouping workers by repo … : no — the
user's", and "a context's view — its rows, **its grouping**, its verbs". So:

- **Tend core learns nothing.** No `folder` in the daemon, the protocol, the
  wire or the SDK. No new verb.
- **The kit gains mechanics, not meaning**: a row can be picked up, carried,
  and dropped on a section or between two rows. The same deal as `Plate`,
  `Row` and the board's card carry — presentational source the user owns.
- **The Workers template gains the folders**: the model, its durable record,
  its actions, its view. Any other context that wants folders composes the
  same kit pieces its own way.

## The three pieces

### 1. `packages/kit` — carrying and dropping (generic)

`packages/kit/src/sorting.tsx` (new):

```ts
export type SortDrop = {
  readonly key: string          // the row picked up
  readonly from: string         // the zone it left
  readonly to: string           // the zone it was dropped on
  readonly before: string | null // the row it lands above; null = the end
}

export const useCarry = (options: { onDrop: (drop: SortDrop) => void }) => ({
  carried, target,              // what is in the hand, and where it would land
  zoneProps(zone), rowProps(zone, key), gripProps(zone, key, label),
})
```

- **Pointer-based**, not HTML5 drag: the phone and the tablet are first-class
  here, and `dragstart` never fires on touch. Long press picks up on a phone,
  a `DRAG_THRESHOLD_PX` move on the grip picks up with a mouse — the same slop
  the board's card drag already uses, so a click stays a click.
- **The insertion point is heard, not measured**: rows report the pointer
  entering them, so the landing place is known without a single
  `getBoundingClientRect`. (`App.tsx` already records the cost of the other
  way: a test DOM measures nothing and cannot rehearse a sort.) Rects are read
  only to draw the ghost, and their absence costs the drag nothing.
- **The keyboard has the whole gesture**: the grip is a real button — Space
  picks up, ↑/↓ moves within the folder, ⌥↑/⌥↓ moves between folders, Enter
  drops, Esc puts it back; an `aria-live` line speaks each move.
- `Plate` gains `dropping` (the section under the hand) and `Row` gains
  `grip` (in the leading track) and `dragging` / `insertBefore` states.
- `applyCardOrder` moves out of `packages/renderer/src/shell/card-order.ts`
  into the kit as `applyOrder` — one ordering rule for the whole tree (named
  ids first, newcomers follow), which the shell's card drag and a view's rows
  then share. The renderer imports it; `check-deps` stays green.

### 2. `examples/ui` — sections of sessions (shared, copy-owned)

`FolderedSessionRows`: plates with rows inside them, wired to `useCarry`, with
an empty section that says "Drop a worker here". It knows about sections and
sessions, never about folders, tickets or projects — the same discipline
`session-rows.tsx` keeps today.

### 3. `examples/contexts/workers` — the folders themselves

**The record** (`folders.ts`): one JSON document under
`$XDG_STATE_HOME/tend/workers/folders.json` (`~/.local/state` fallback),
written atomically, read once per activation:

```ts
{ folders: [{ id, label, place }],
  filed:   { [sessionId]: { folder, place, lastSeen } },
  sort:    { [folderId]: "manual" | "name" | "newest" | "activity" | "state" } }
```

The same shape `pr-reviewers` and the delivery templates already keep their
private state in. A corrupt document refuses speakably; it is never guessed at.

**The card** carries the filing to the view — no new wire field:

```ts
type WorkerCard = { …; folder?: string; place?: number }
```

**The draw** carries the folders themselves, so an empty one exists and the
order of the plates is a fact: `defineContext<WorkersRegion, WorkerCard>` with
`WorkersRegion = { folders: Array<{ id, label }>, sort: Record<string, Sort> }`.

**The actions.** Filing is not the person's alone: an agent organizes its own
subworkers and may move itself, and a context may appoint a worker that
organizes everyone. So these are `access: "context"` — served to this
context's agents, never to another context's — with the hand that called
deciding what it may reach (below).

| action | what it answers |
| --- | --- |
| `folders {}` | the shelf as it stands: each folder, its workers, and the unfiled — so an agent can look before it files |
| `fileWorker { session, folder \| null, before? }` | the whole drag: which folder, and where in it |
| `newFolder { label }` | a folder, returning its id |
| `renameFolder { folder, label }` | the plate's inline rename |
| `removeFolder { folder }` | its workers return to Unfiled; nothing is archived |
| `orderFolders { folders }` | the plates dragged into an order |
| `sortFolder { folder, by }` | the folder's sort |

A drop at a place is a decision: it puts that folder in `manual` order and
remembers the arrangement.

### Who may file what

The caller is read from the credential the wire stamped (`ActionCaller`),
never from the input — a session cannot name itself as another.

| the hand | what it may file | the folders themselves |
| --- | --- | --- |
| the person | any worker | all of it |
| a worker | itself, and any worker it delegated (to any depth) | `newFolder` — it makes the folder it files into |
| a steward | any worker in the context | all of it |

A **steward** is the context's own decision, written in its source — a
predicate over the session, not a role Tend knows:

```ts
// tend.context.ts
folders({ steward: (worker) => worker.displayName.startsWith("by hand · organize") })
```

No steward is named by default. The descent rule walks `parentId` with the
same cycle guard `nestLive` keeps, so a chain of subworkers is reachable and a
loop in it is not. Every refusal is speakable and names the rule: *"A worker
files itself and the workers it delegated — TEN-9 is neither."*

**Agents are told to use it.** An action's `description` is served verbatim as
its tool description, so `fileWorker`'s says what good housekeeping looks like:
file each subworker under the folder for the work it belongs to, and put
yourself where you belong. `folders` is the read that makes that possible
without guessing at ids.

**Bounds, because an agent can now write the record.** Labels are trimmed and
bounded like a display name, deduplicated case-insensitively, and refused when
empty; the shelf is capped (64 folders) so a loop cannot shred it; a worker
that is not in this context refuses rather than being filed in absentia. The
record has one writer: every action and the loop pass through a single queue in
the activation, and each write replaces the file atomically.

**First sight keeps today's behaviour.** A ticket's worker files itself, once,
into the folder whose label is its Linear project — creating that folder if it
is new — so the project plates that stand there today survive the change and
become movable. A hand-started worker arrives Unfiled. After that the record
is authoritative: the loop never re-files a worker a person has moved.

**Leaving.** `lastSeen` is stamped each loop; an entry unseen for 30 days is
dropped, so archive → restore keeps a worker's folder and a deleted one does
not haunt the document.

**The view**: folders as plates, rows inside with a grip, drag between plates
and positions → `fileWorker`, plates dragged → `orderFolders`, a sort control
on each plate, "New folder…" beside the page's +. Fold/unfold and the
in-flight drag are React state — a drawing preference, never the wire. The
arrangement the hand just made stands until the next draw lands.

## Sorting

`manual` (the arrangement; a newcomer lands on top) · `name` A→Z ·
`newest` by `createdAt` · `activity` by `lastActiveAt` · `state` in the
page's own order — needs you, working, settled, resting, returned.

## What does not change

The daemon, the protocol, the SDK, the default context view, and every other
template. Core still has never heard of a folder.

## Tests (behaviour first)

- kit `sorting.test.tsx`: pickup threshold; drop between rows; drop on an
  empty section; the keyboard's whole gesture; Esc restores; a DOM that
  measures nothing still drops where the hand let go.
- kit `order.test.ts`: the moved ordering rule, with the renderer's card-drag
  tests still green.
- workers `folders.test.ts`: create / rename / remove / file / order / prune,
  the atomic write, a corrupt document refused speakably.
- workers `tend.context.test.ts`: the loop draws `folder` and `place`;
  first sight files by project and only once; a person's move survives the
  loop and a reload; removing a folder unfiles rather than archives.
- workers `folder-access.test.ts`: a worker files itself; a worker files the
  subworker it delegated, and one two levels down; it is refused another
  worker's, speakably; a named steward files anyone; a cycle in `parentId`
  refuses rather than hangs; the caller is the credential's, never the
  input's; another context's agent is not served the action at all.
- workers `tend.view.test.tsx`: folders render (empty ones included); a drag
  dispatches `fileWorker` with the right payload; the keyboard move does the
  same; a sort choice reorders the rows.
- `examples/contexts/templates.test.ts` stays green — every new module is
  relative and inside the template.

## Gates

`bun test`, `bun run test:examples`, `bun run check-types`, `bun run check-deps`.

## Open questions

1. **Durable in the context's state file** (shared with the phone, readable by
   the loop) rather than a renderer preference like the board's card order —
   `board-preferences.ts` says an order is "a preference about drawing", but a
   folder is a decision about the work and the loop has to respect it.
   Recommended as written; say the word and it becomes renderer-local instead.
2. **Project plates become folders** at first sight (above), rather than
   folders sitting as a second axis beside them.
3. **Flat folders** — no nesting.
4. ~~User-only actions~~ — **settled**: agents file themselves and their own
   subworkers, a context-named steward files anyone, and the tool description
   encourages the housekeeping.
