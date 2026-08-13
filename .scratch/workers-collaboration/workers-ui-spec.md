> **STATUS: SUPERSEDED 2026-08-13.** The Workers UI was descoped to Brian
> and the `claude/ui-reimagine` kit (merged `00d44c2d`) now owns the visual
> language. This spec survives only as reference for a future userland
> Workers view (the folder model it records matches Brian's stated
> direction). Do not implement from it without rechecking `tend/ui`.

# Workers UI — state and interaction specification (Arc W3 / F1)

Implementation-ready design for the Workers region interior
(`brian-setup/tend/contexts/workers/tend.view.tsx`).

**Revision 2 — folders, not trees.** Brian's direction of 2026-08-12 supersedes
the plan §8 rendering suggestion, the shipped W2 plain rendering, and revision 1
of this document. The region is a small number of cards that *contain* their
collaborators, not an indented outline of every session; and it is read
visually, not by labels. Everything below is written to that direction.

**Public-interface impact: none.** Every change is inside Brian's copy-owned
userland (roster fact, projection, context action schema, view). No Tend SDK
type, wire shape, verb, procedure, `tend/ui` component, token, or CSS class is
added or altered. §7 records the userland amendments.

### 0. The governing input, verbatim

Brian's direction, 2026-08-12. Everything below is written to it; where this
document and these six points disagree, these points win.

> 1. FOLDERS, NOT TREES. The region must not expand into a big indented tree. A
>    frontline Worker's card CONTAINS its background descendants like a folder:
>    collapsed by default, the user clicks the father card to open and inspect
>    what's inside (drill-in). Grandchildren fold the same way, recursively. The
>    context region therefore stays compact — top-level shows only frontline
>    peers (and top-level goal/context groups), everything supervised lives
>    inside its parent's card.
> 2. NO ROLE TEXT. Remove every textual label like
>    "frontline"/"background"/"conversations on other sessions"/verbose goal
>    repetition. Role is conveyed purely by UI structure and treatment: being a
>    top-level card IS being frontline; being folded inside a card IS being
>    background. Use the existing visual language (containment, size, elevation,
>    tone) — no new tokens.
> 3. STRIP THE WORDS. The current W2 view's prose-y summary lines, per-worker
>    text rows, and label chips are exactly what Brian called bloated. The region
>    should read visually: cards, containment, quiet state treatment. Keep text
>    to names/goals where a card already shows its display name, and speakable
>    errors where something failed.
> 4. NO MAIL/UNREAD NOISE IN THE REGION. Do not surface unread counts or mail
>    summaries in the Workers view at all. The default card's own quiet mail
>    affordance (B3, core droppable source) stays as the one mail entry point
>    where cards render — add nothing on top.
> 5. VISIBILITY INVARIANT ADAPTED: no session may be HIDDEN — a collapsed folder
>    must visibly signal that it contains workers (a visual containment cue, e.g.
>    a stacked/pile treatment or a small count woven into the visual, not a text
>    sentence) and exactly one click reveals them. Every session in state must be
>    reachable through a visible affordance; record this as the amended
>    acceptance in your spec (Arc A's check becomes reachable-not-rendered-flat).
> 6. Pending-card dismiss-by-slot and intact-tree-under-resting-head facts from
>    my earlier message still bind — express them within the folder model (a
>    pending delegation is a quiet card inside its parent, dismissible).
>
> Cleanup failures still must be explicit and visible (they are errors, not
> noise).

Where each point lands: 1 → §1, §4.3, §4.5; 2 → §2, §4.5; 3 → §2 (the
exhaustive list of surviving words, with the deletions named); 4 → §6; 5 → §1,
§4.3, §4.6, and the amended Arc A acceptance in §8; 6 → §4.4, §7.3, §7.4;
cleanup failures → §4.2.

---

## 1. The model

A frontline Worker's card is a **folder**. What it delegated lives inside it,
closed by default. Opening one is a drill-in: the user clicks the folder's
spine and the collaborators appear, each of them a folder in turn if it
delegated in its own right.

So the region at rest is short: the peers Brian started, plus any goal a
context raised, plus anything that arrived here. Everything supervised is
one click away, not scrolled past.

Three promises, in this order:

1. **Nothing is hidden.** Amended for folders: no session is *unreachable*. A
   closed folder visibly says it is holding something — the card sits on a
   stack, with the number of workers inside on its spine — and exactly one
   click on that spine reveals the next level. Every session in the snapshot
   is either a card on screen or inside exactly one visibly-marked folder
   (§4.6). This is the Arc A acceptance, amended: *reachable*, not *rendered
   flat*.
2. **Rank is structure, not vocabulary.** Being a top-level card *is* being
   frontline; being inside a card *is* being background. The words
   "frontline", "background", "worker", "conversation" appear nowhere in the
   region's visible text.
3. **Failure is loud.** A reclamation that refused is an explicit, announced
   error line with the daemon's own sentence. Errors are not noise, and they
   are the one thing here allowed to be a sentence.

The chrome around the interior — the region title, the session count, Tend's
frame line, the gray-out while the loop fails — is the shell's and is not drawn
by the view.

---

## 2. What the region says in words — the whole list

This is exhaustive. If it is not on this list, the region does not print it.

| Visible text | Why it survives |
|---|---|
| Session display names and their card slots | The shipped `SessionCard` draws them; they are names. |
| A numeral on a closed folder's spine | The containment cue's count. A number, not a sentence. |
| A goal group's label, and only when it holds more than one top-level card | Otherwise the single card's own name already says it. |
| `Dismiss` / `Discard` / `Stop the work inside` on buttons | Actions the user takes. Verbs, not labels. |
| `Could not reclaim <name> — <the daemon's sentence>` | An error (§4.2). |
| A refusal after a CTA, in the daemon's words | An error. |
| `Reading the roster…` / `Nothing here yet.` | The loading and empty states §8 requires. Four words each. |

Deleted from revision 1 and from the shipped W2 view, deliberately: the counts
ledger; `frontline ·` / `goal ·` prefixes; the `via <parent goal>` lead lines
(containment says it now); `delegated by a Worker`; `from <contextId>`;
`RETURNED` / `STARTING` stamps; the `N background` chip; the `depth N` chip;
the `reported: …` line; the `here without a roster entry` and `conversations
and other sessions` lane titles; and every mail count (§6).

Screen-reader labels are *not* visible text and carry full sentences: the
spine's `aria-label` names what opening it will reveal, and every CTA's
`aria-label` names its target. Stripping the page must not strip the
announcement.

---

## 3. Design vocabulary — nothing new

No new tokens, no new CSS classes, no parallel design system. The view composes
`tend/ui` components and existing class names; geometry is inline styles built
only from existing custom properties, exactly as
`examples/contexts/pr-babysitters/tend.view.tsx` does.

| Need | What it uses |
|---|---|
| The interior's vertical spine | `.artifact-stack` (grid, `gap: 18px`) |
| A session | `SessionCard` — with its shipped affordances untouched |
| Loose cards side by side | `SessionList` (`.session-grid`) |
| The folder's spine control | a `<button className="icon-action">` sized inline to a 30 px full-height rail in `var(--paper-deep)` behind a `var(--hairline)` border, radius `var(--radius-card)`; hover/disabled come from the class, the focus ring from the global `button:focus-visible` rule |
| The count on a spine | `Chip` (`.tend-chip`) holding a numeral |
| A closed folder's stack | two `aria-hidden` sheets peeking below the card: `1px solid var(--line)`, `var(--radius-card)`, `var(--paper-deep)`, stepped 10 px in and 8 px down each |
| An open folder's interior | an inset column with a `1px solid var(--hairline)` left edge |
| A goal group's label | the region eyebrow recipe: `var(--sans)`, 9px, 700, `.13em`, uppercase, `var(--muted)` |
| Action buttons | `.compact-action` with a pinned icon |
| Empty / loading note | `EmptyState` (`.empty-context`) |
| Failure announcement | `.context-region__frame--critical` + `role="alert"` — the dress `RegionView`'s own `FailedView` wears |
| Inline refusal | `.session-card__mutation-error` + `role="alert"` |

Imports stay inside the `src/context-view-surface.ts` pin: `react`, `tend/ui`,
and `Archive · Check · Mail · Pencil · Play · Send · X`. **Nothing is added to
the pin.** Consequences the design accepts: there is no chevron, so the spine's
own count and the stack behind the card are the disclosure cue, and its state
rides `aria-expanded`; the three CTAs wear words with `Check`/`X`, because the
card beside them already carries Tend's Archive box and two boxes on one row
read as a riddle.

The view registers no `<style>` element and no keyframes.

---

## 4. Layout and the required states

```
┌ cleanup failures (0..n) ─────────────────────────────┐  role="alert"
├ top level ───────────────────────────────────────────┤
│  ▌3│ ┌ SessionCard — a peer holding three ─────────┐ │  closed folder:
│     │ └──────────────────────────────────────────────┘ │  spine + count,
│       ░░ stacked sheets ░░                             │  card on a stack
│                                                        │
│  ▌2│ ┌ SessionCard — an opened peer ────────────────┐ │  open folder:
│     │ └──────────────────────────────────────────────┘ │  spine runs the
│     │  ┆ ┌ SessionCard (inside) ──────┐  [Dismiss]     │  full height, the
│     │  ┆ ▌1│ ┌ SessionCard (inside) ─┐               │  interior is inset
│     │  ┆ ┌ quiet placeholder ────────┐  [Discard]      │  behind a hairline
│     │  ┆ [Stop the work inside]                        │
│                                                        │
│   PR 412                                               │  goal label, only
│   ┌ SessionCard ┐ ┌ SessionCard ┐                      │  when >1 card
│                                                        │
│   ┌ loose card ┐ ┌ loose card ┐                        │  no title
└ empty / loading note ────────────────────────────────┘
```

### 4.1 Loading — `draw === null`

`EmptyState` reading `Reading the roster…`, printed **above** every session the
snapshot carries, which render as loose cards (§4.5). A session is never
invisible because the roster has not been read yet. No spinner, no skeleton,
no motion.

### 4.2 Cleanup failures

Above everything, one `<p role="alert" class="context-region__frame
context-region__frame--critical">` per failure:

> Could not reclaim `<the Worker's goal, or its short slot>` — `<the daemon's
> sentence>`

No explanatory prose follows it. Retry is `Dismiss` on the Worker's own row —
the same action, through the one archive verb and the one lifecycle hook; a
second retry path would be exactly the caller-specific route §2.5 forbids.
`role="alert"` is the §8 failure announcement: a refusal interrupts a screen
reader, and a different refusal later interrupts again.

### 4.3 A folder

A folder is one Worker's card plus what it supervises. It renders as a row:

**The spine** — `<button class="icon-action">`, inline-sized to a 30 px rail
that stretches the full height of the folder, holding a `Chip` with the number
of Workers inside (recursive count). It carries `aria-expanded`,
`aria-controls`, and an `aria-label` of `Show the N workers inside <name>` /
`Hide the N workers inside <name>`. It is the *only* click that opens a folder,
so the card's own body keeps its shipped meaning (clicking a card takes the
session over) and nothing about `SessionCard` is wrapped, shadowed, or
reimplemented.

A Worker with nothing inside has no spine: a leaf card stands at the container's
left edge, and a folder is visibly held. That difference is the second
containment cue.

**Closed** — the card sits on two `aria-hidden` sheets, offset down and inset
from the sides, so it reads as a small stack of paper. The stack appears only
when the folder is closed and only when it contains something.

**Open** — the sheets disappear (the contents are on screen), the spine runs the
full height of the group, and the children render in a column inset by 12 px
behind a `1px solid var(--hairline)` left edge. Each child is itself a card, a
folder, or a placeholder, recursively, by the same rules. The inset is capped
at four levels so a deep chain cannot crush the card in a narrow region;
levels below that keep their spine and count, which is where their depth is
legible.

Default state: **closed**. Open state is component state keyed by slot, so a
30-second snapshot tick never closes a folder the user opened, and it is not
persisted anywhere.

### 4.4 Rows inside a folder

- **running / resting** — the card, nothing added. Tend's own liveness stamp
  already says which.
- **returned** (a background Worker that reported and came naturally to rest) —
  the card, plus a `Dismiss` button (`compact-action`, `Check`) as the card's
  trailing content. The presence of the button *is* the state: only a Worker
  that has come back offers it.
- **pending** (intent written, session lost before it started) — there is no
  session, so there is no `SessionCard`. A quiet placeholder wearing the card's
  own geometry (`.session-card`) shows the display name it would have had, and
  a `Discard` button (`compact-action`, `X`) that dismisses **by slot**. Its
  clone was already prepared, so this is the only way to reclaim it.
- **the folder's own emergency control** — when a folder holds a running
  descendant, its open interior ends with `Stop the work inside`
  (`compact-action`, `X`), dispatching `stopTree({ root })`. It is only reachable
  with the folder open, which is the right amount of friction for it, and it
  spares frontline peers by construction on the controller side.

### 4.5 Top level

In order:

1. **Peers and goals**, in the draw's order (§7.2 — newest first,
   deterministic). A frontline-headed group is one folder. A goal group
   (context- or user-started background work) is its root cards under a label
   printed in the eyebrow recipe — and the label prints **only** when the group
   holds more than one top-level card, because otherwise the single card's own
   name already carries the goal.
2. **Loose cards** — everything the roster does not place: sessions moved in
   from another context, migrated conversations, and any session the projection
   fails to mention. They render as plain cards in a `SessionList`, in snapshot
   order, with **no lane title**. They are ordinary sessions; the region has
   nothing to add about them.
3. **The note**, if there is nothing at all: `Nothing here yet.`

### 4.6 The visibility invariant, amended

The view computes the set of session ids it has placed — in folders, at top
level, or loose — and renders every remaining id as a loose card. The union is
therefore always the whole `sessions` array, and every session is either
visible or inside exactly one folder whose spine shows a count and opens in one
click. The view-model test asserts both halves: **every id appears exactly
once**, and **every non-top-level id has an ancestor chain of folders whose
counts include it**.

### 4.7 Responsive, and what "floating" means

Regions live in `.context-canvas`: two columns, one below `max-width: 1050px`,
tighter below `max-height: 760px`; the last region of an odd-length canvas is
`.context-region--wide`, whose `.session-grid` is two columns.

- Folders never render inside `.session-grid` — a two-column grid would break
  containment reading order. Folders use `.artifact-stack` and full-width rows.
  Only the loose cards use `SessionList`, where two columns are correct.
- No fixed widths and no `min-width`; the folder row is flex with a
  `minWidth: 0` content column, so a long name wraps instead of overflowing.
- The 4-level inset cap is what keeps an opened deep chain legible at the
  680 px canvas minimum. The folder model is itself the main defence: the
  region is short because most levels are closed.

**Floating windows** in Tend hold one session's terminal
(`AttachmentWindowManager`); a region is never rendered in one. The honest
reading of §8's "full-screen and floating-window layouts" for a region view is
that it must stay correct at every canvas width and height the shell can give
it, and must not assume it owns the screen. Take-over of a Worker's terminal,
full-screen or shrunk to a floating window, is the shell's affordance on the
card and needs nothing from this view.

### 4.8 Motion

The view animates nothing — no keyframes, no transitions of its own, no
`requestAnimationFrame`, no auto-scroll, and opening a folder is an immediate
render rather than a height animation. The only motion in the region is the
existing hover transitions on `.session-card`, `.icon-action` and
`.compact-action`, which the global `@media (prefers-reduced-motion: reduce)`
rule already reduces to 0.01 ms. Reduced motion is satisfied structurally, so
there is no second code path that could regress it.

---

## 5. Interaction

### 5.1 The card's own affordances

Take over, rename, archive, kill, revive and the mail drawer are the shipped
`SessionCard`, unchanged and unwrapped. The region deliberately does not
replace the card's Archive with Dismiss: the card's Archive reaches the same
`sessions.archive` → `sessionLifecycle.remove` path (§2.5, and the §10
"caller-specific archive behavior" row) and must keep working here. Dismiss
exists beside it because it is the *named* end of the approved background
lifecycle and because it also works for a pending row that has no session.

### 5.2 Dismiss / Discard / Stop the work inside

| Control | Dispatch | Where |
|---|---|---|
| `Dismiss` (`Check`) | `dismiss({ sessionId })` | trailing content of a returned Worker's card |
| `Discard` (`X`) | `dismiss({ slot })` | on a pending placeholder |
| `Stop the work inside` (`X`) | `stopTree({ root })` | foot of an open folder holding a running descendant |

All three are `access: "user"` and dispatched by the app with the user's
credential. Nothing in this region can be reached by an agent.

`stopTree` answers `{ stopped, spared, failures }` — a partial answer is normal.
The folder prints the answer back as one quiet line (`stopped 3 · spared 1 ·
1 refused`) until the next snapshot replaces it with truth, with any refusals
following in the inline-refusal dress.

The view never optimistically removes a card: a dismiss whose cleanup refused
must leave the Worker exactly where it was, and the next tick is the truth.

### 5.3 In flight and refused

Every CTA disables itself while its dispatch is in flight and keeps its
`aria-label` while disabled. A rejected dispatch prints the daemon's sentence
inline immediately after the control, in `.session-card__mutation-error` with
`role="alert"`, and persists until the next successful dispatch from the same
control — a refusal must not vanish on the next 30-second tick before it has
been read.

### 5.4 Keyboard, focus, contrast

- The spine, the three CTAs and every card affordance are real `<button>`s:
  tabbable, Enter/Space-activated, and wearing the app's global
  `button:focus-visible` ring. The view sets no `tabIndex` and no custom focus
  handling.
- DOM order equals visual order: failures → folder spine → its card → its
  children in delegation order → the folder's stop control → the next folder →
  loose cards → the note. Nesting is real nesting, not reordering.
- Structure is announced: `aria-expanded` / `aria-controls` on each spine, a
  labelled `<section>` per goal group, and full sentences in every
  `aria-label`. The shell owns the `<h2>`.
- Nothing conveys meaning by colour alone: containment is geometry plus a
  numeral, failure is a sentence, and each CTA is a word.
- Only palette tokens are used — no literal colour, no `color-mix` — so light
  and dark come out at the contrast the app was tuned for.

---

## 6. Mail — the region adds nothing

**Decision: the Workers region surfaces no mail count, no unread badge, and no
mail summary.**

The default card's own quiet mail affordance (`SessionMail`, Arc B3) is the one
mail entry point wherever a card renders, and every Worker with a session
renders a `SessionCard`, so every Worker already has a correct, live unread
count with the drawer and the send box. Unread is not a server fact anyway —
decision 6 (§11) makes the read cursor receiver/client-owned and "seen" a local
presentation concern — so a region-level number would either invent a cursor
the loop does not own or take "seen" away from the cards and then disagree with
them. A background Worker's report is mail; it is read where mail is read.

---

## 7. Userland amendments this design needs

All inside Brian's copy-owned tree. None touches the Tend SDK, wire, `tend/ui`,
tokens, or any shipped context.

### 7.1 A recency fact on the roster

`RosterEntry` carries no creation time, and slots are `randomUUID()` (v4) —
random, not time-sortable — so without one there is no recency to order by.

```ts
type RosterEntry = { /* … */ createdAt?: string }
```

Written by `delegate` with the intent, before spawn. Decoded as **optional**:
the roster's `exactly()` refuses unknown keys, so this must join the optional
list or every existing roster file stops loading — the same discipline as
core's optional `decodeSession` fields. Surfaced as `WorkerSummary.createdAt`.
Never displayed; it exists to order.

### 7.2 Ordering belongs to the projection

Order is a contract: `inspect` (what an agent reads) and the region (what the
user sees) must agree, so the draw hands over a total order and the view
renders it as given.

- **Groups** sort by recency descending — `max(outcome?.at ?? createdAt ?? "")`
  over their members — with `root` ascending as the total tiebreak. Entries
  with no `createdAt` sort last, deterministically.
- **Members** are depth-first preorder from the head: a child follows the
  supervisor it hangs from, siblings by `createdAt` then `slot`. The walk is
  cycle-safe, and any member it cannot reach — a supervisor that left, a link
  the roster repaired — is appended rather than dropped. The folder view nests
  from `supervisor`, and this order is what the siblings inside a folder use.
- `ungrouped`, and the view's loose lane, keep snapshot order.

This composes with the app's existing ordering affordance rather than competing
with it: the app bar's `Recent activity / Directory order` control orders
**regions** by `updatedRevision` and is not readable from `RegionProps`; the
Workers region orders its **interior**, newest first.

### 7.3 `dismiss` accepts a slot

Already landed in `tend.context.ts`: `sessionId` and `slot` both optional, with
the "exactly one" refusal in the controller where an agent caller meets it too.
The pending placeholder's `Discard` depends on it.

### 7.4 Grouping reads `root`, and a supervisor's rest changes nothing

Two W2 facts the folder model must not contradict:

- A Worker at rest keeps its folder and its contents. Rest is a normal visible
  state, not death, and nothing about the view distinguishes a resting
  supervisor's folder from a running one except the card's own liveness stamp.
- Supervisor *loss* no longer collapses a subtree while the tree's frontline
  head is still present: the roster drops the `supervisor` link and keeps
  `root`. So the view partitions top-level entries by the group the projection
  built (which is keyed by `root`), and only nests *within* a group by
  `supervisor`. A member whose supervisor link was dropped therefore stays in
  its head's folder, at the folder's top level, rather than escaping to the
  region's top level.

---

## 8. Verification plan

**Where the logic lives.** Every decision — the folder forest, which sessions
land where, the recursive counts, which rows get which CTA, the goal-label
rule, the loose lane — lives in a pure userland module beside the view,
`contexts/workers/view-model.ts`, unit-tested in the existing personal suite
with no DOM and no React. The `.tsx` is a renderer over it.

This is also the only honest option: the personal tree has no `node_modules`
and no resolution for `tend/ui` (probed — `bun test` from `brian-setup` cannot
resolve either), so a React render test there would mean pushing a dependency
tree and absolute michiadas paths into Brian's synced config repo. The
decisions stay under test in the suite that actually runs; the markup is
verified in a browser.

**Required-state coverage** (one case each): empty · loading · cleanup failure
· running · resting · returned · pending · frontline peers at top level ·
background folded inside its supervisor · grandchildren folded recursively ·
context-goal groups · a group whose supervisor link was dropped under a live
head · loose sessions and migrated conversations · deterministic ordering (a
permuted roster yields an identical screen) · **reachability** (every session
appears exactly once, and everything not at top level is inside a folder whose
count includes it).

**Rendering** is verified in a browser against the real stylesheet in both
appearances, closed and opened, through a throwaway fixture page modelled on
`ui/template-visual.tsx`, deleted after the screenshots. Computer Use against
the installed app stays deferred to Arc A, where the acceptance is now
*reachable in one click per level*, not *rendered flat*.

**Gates**: the personal suite; the five-context build gate extended to build all
five view bundles through `buildContextViewModule` (the real check that a view
imports nothing outside the pin); and an ephemeral strict `tsc` over the
personal tree mirroring `examples/tsconfig.json`.

---

## 9. Rejected alternatives

- **The indented outline** (revision 1, and the plan's provisional sketch).
  Correct about lineage, wrong about the region: it grows without bound and
  turns a glance into a scroll.
- **Making the whole card open the folder.** The card's body is take-over —
  Tend's oldest gesture. Stealing it would be a caller-specific reimplementation
  of a shipped affordance. The spine is one click, on the card, that costs
  nothing.
- **A chevron.** Not in the pinned icon set, and the pin is core surface.
- **Animating the open.** Nothing here needs choreography, and no animation is
  the only reduced-motion implementation that cannot regress.
- **Text state labels.** Role is structure now; a word that repeats the
  structure is the bloat Brian named.
- **A per-row mail badge.** Two cursors, two numbers, one of them wrong (§6).
- **Optimistic removal on Dismiss.** A dismiss whose cleanup refuses must leave
  the Worker visible; optimism would flash it away and bring it back.
- **A "Delegate" button in the region.** Discovery is not execution, and
  delegation is a typed act with a workspace choice.
- **A capacity bar.** There is no cap (§5.6); the spine's count is the whole of
  decision 7's advisory.
