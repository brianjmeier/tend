# The sidebar

Spec for the sidebar's tree of gardens: what a row says, how it is ordered, how it folds, and what calls on the person. Filed 9 Dec 2026 from Brian's words: "reimagination of the whole sidebar components with more crazy things that we can pick up on later, like reordering more smartly so that we can put on the top what needs us and put at the bottom what it doesn't need us."

Read on `claude/youthful-snyder-621e7b` at 317b27bb03, before the leaf landed. What the leaf branch already changed is marked in the table below; the critique keeps its first words so the reasons stay readable.

| Critique point | State after SIDE-01 |
| --- | --- |
| 1. The sidebar cannot tell you if anything is happening | Fixed: the leaf says working, waits, not moving or resting |
| 2. The red dot is hidden in more places than it shows | Fixed: the dot is gone; the waits look shows on every row T reaches, the chosen row included |
| 3. Two definitions of "needs you" | Half: the sidebar reads what T reaches (`callingRows`); one owner is SIDE-02 |
| 4. Parents lose their identity to a chevron | Fixed: parents keep the sprout, the leaf is the fold press, a small caret sits in the indent |
| 5. Folded parents hide what is underneath | Fixed: a folded parent takes the most pressing look of what it hides and names who waits inside |
| 11. States the sidebar cannot show | Half: stalled, held, stopped and out of reach read as "not moving"; the rest is SIDE-04 |
| 13. Motion runs out of sight | Fixed for the leaf: the breeze pauses when the floating sidebar slides away |
| 6–10, 12 | Open: ideas below, picked up later |

Tickets: [SIDE-01](issues/01-the-sidebars-leaf-says-what-each-tendy-is-doing.md), [SIDE-02](issues/02-one-meaning-of-calls-on-you.md), [SIDE-03](issues/03-what-needs-you-comes-first.md), [SIDE-04](issues/04-states-the-leaf-cannot-show-yet.md). The Backyard, idea 5, is [GDN-01](../gardens/issues/01-a-backyard-garden-keeps-gardens-for-later.md) with its design in [gardens/backyard.md](../gardens/backyard.md).

Scope: `apps/app/src/shipped/frame.ts` (what the sidebar holds), `apps/app/src/descriptions/parts/sidebar/sidebar.tsx` (the shell, peek, sheet), `apps/app/src/descriptions/parts/gardens/gardens.tsx` (the tree), `apps/app/src/descriptions/region-kinds/lines.ts` (folds, urgency), `apps/app/src/descriptions/live.tsx` (needsUnder / waitsOnYou), and both test files. Nothing was edited.

Today the sidebar is, top to bottom:

```
+------------------------------+
| Tend (wordmark)      [tree]  |   head: wordmark, collapse press
| [search] Jump          ⌘K    |   Jump = palette, not "next"
| Steps (folded seats)         |
| ⌂ Home                       |   depth 0, never marked
| v Moss                  ●  ⋯ |   depth 1 bold, chevron in role tint
|   v Quiet Heron              |
|     ✿ Calm Moth   ◷ 2 waiting|   leaf glyph only on leaves
| > Backburner            ●    |   folded: one red dot, no "working"
|------------------------------|
| Machines · Settings · Archive · Theme |
+------------------------------+
```

---

## Part 1: The critique

This is written against the sidebar. It is not meant to be fair.

### 1. The sidebar can't tell you if anything is happening
`Line` never reads `row.state`. A garden that is mid-turn burning tokens looks the same as one that ended three days ago. The person looks at this panel all day, and it has two visual states: nothing, and a red dot. The data already exists (`FaceState` needs / working / idle, `pressingIn`, `shownOf`). The board region uses it. The sidebar is the one surface that ignores it.

### 2. The red dot is hidden in more places than it shows
`marked()` hides the dot at depth 0, on the chosen row, on the chosen row's **children**, and on every row on the path to it. Those rules all come from one fact ("the card in view says it instead"), but the result is hard to reason about:
- Home can never say it needs you in the sidebar.
- When you are inside Moss, a child of Moss that is blocked on you shows **no** dot. The sidebar goes quiet about the very garden you are working in.
- The dot sits at the far end of the row, past the name and the "N waiting" text, so the eye has to travel the full 248px to see it. It is also the only bright colour on the panel, so when it is wrong it is loudly wrong.

### 3. There are two definitions of "needs you", and they disagree
`row.state === "needs"` comes from the daemon's `waitingOnYou` plus any ask from the Tendy or its helpers. `waitsOnYou` / `needsUnder` counts every open ask in the subtree, assumption asks included, plus calls Safety refused. The dot, the T key, WaitingCount and Home's needs list read one. The row state and any future leaf colour read the other. So the sidebar can say "nothing", T can jump to that row, and a notification can fire about it, all at once. Until one owner decides "calls on you", every visual added on top of the current setup will disagree with something else.

### 4. Parents lose their identity to a chevron
A garden with children draws `chevron_r` / `chevron_d` **in place of** the sprout, in the role colour. Brian ruled that the sprout is Tendy's hair and the brand. It disappears on exactly the rows that matter most, the gardens that hold other gardens. The fold control is also a 14px glyph press on a row whose whole surface is a press to open, so a slightly-off click opens instead of folding, or folds instead of opening.

### 5. Folded parents hide what is underneath
A folded garden summarises only "waits on you" (through the subtree dot). Working children, stalled children and children on an unreachable machine all vanish behind the fold. `shownOf` already aggregates `[row, ...hides]` for the Tendies list. The sidebar never asks.

### 6. "Waiting" means two different things on one row
`WaitingCount` shows a clock and "2 waiting". That means *calls waiting on a link*. The row's `aria-label` says "waits on you", which means *an ask for the person*. The same word, on the same row, for two unrelated facts. The visible count is also hidden under a 168px container, so on a narrow sidebar the fact silently disappears. This breaks the self-explaining-surfaces rule twice: the word is ambiguous, and its visibility depends on width.

### 7. Folds are fragile and private to one component
`held` is `useState` in `Tree`. It is lost on reload, not shared with the board's garden lines (which use the same `foldOf` with a different precedence), and until the fix in this worktree, a person's fold beat "show me where I am". The board and the sidebar can show the same garden folded differently. Folds should be one owned fact, not two local maps.

### 8. The tree grows sideways and wraps badly
`indentOf` is `8 + (depth-1) * 16` inside a fixed 248px column. Three levels down, a name has about 150px, and `[overflow-wrap:anywhere]` breaks names mid-word ("Calm Mo / th"). Depth 1 is bold "headings", so typography carries depth on top of indentation and the chevron, which is three signals for one fact. The width cannot be changed.

### 9. Moves turn the tree into a form
A pending move draws `AskedOf` inline under each Gardener's row: question, why, changes, Agree, Refuse. Rows grow taller in the middle of the tree, and the items below jump down. Dropping a garden into another opens a WordsDialog asking "Why". That is right for an agent's move, but it makes tidying your own sidebar feel heavy. The tree mixes three jobs: navigating, deciding and organising.

### 10. Nothing tells you what is next
The only "what next" is the T key, and the sidebar never shows it: no count of things that need you, no hint of the order T will take. Jump at the top is search (⌘K), the most generic tool, in the most valuable spot. Order is purely the person's drag order. That is good for memory and bad for triage, and neither mode is offered.

### 11. States the sidebar can't show at all
These all read as "idle", or as nothing:
- **stalled**: silent for 15 minutes in a turn
- **stoppedByDaemon**: only the person can Continue, so it is effectively a needs-you, shown as idle
- **held by an account limit**
- **background run after the turn ended** (GDN-03)
- **believed state on an unreachable machine**: a "working" garden on a dead devbox keeps reading as working forever

### 12. The foot is permanent chrome
Machines, Settings, Archive and Theme sit on every screen, all day, for things used weekly. Archive is a graveyard for ended Tendies. If the Backyard is designed carelessly, it becomes a second graveyard in the tree.

### 13. Motion and visibility hazards are already present
The floating sidebar is `visibility:hidden` while peeked out but stays mounted. Anything animated in it keeps running out of sight. The narrow sheet's mount state on close is unverified. Rows keyed by TendyId are stable, but a fold change or reorder remounts subtrees. Any per-row animation phase or entry effect then resets visibly.

### What is good and must stay
- Role colours (`MARK`) are a strong identity system. They stay untouched.
- One tab stop, arrow keys, Left folds, Right unfolds, Enter opens. The tree keyboard model is right.
- Drag to reorder and move, with order owned by the roster (`garden.order`). The person's spatial memory is respected. Any "smart order" must not take that away silently.
- Scroll into view on arrival (just added) and unfold on arrival (this worktree's fix).
- Glyph-only presses with tips, no legends, no dashed borders, no left-border accents.

---

## Part 2: Ideas, sensible to crazy

### 1. The living sprout (the core)
State lives in the leaf. The role colour stays the hue, and state uses separate channels: motion, a second colour, and opacity.

```
 working   ✿~  the two leaves sway ±4°, gust then rest, the stem stays still
 needs     ✿•  still, plus a small "needs" bud at the stem tip (the old dot, moved in)
 idle      ✿   still, at about 60% opacity in the same role hue
 out of reach ✿ still, faint, no motion whatever the believed state
```

- Parents keep their sprout. The leaf itself is the fold press (tip: "Fold Moss"). The chevron becomes a small caret that shows on hover or focus beside it, or disappears entirely.
- An open parent shows only its own state. A folded parent shows `pressingAmong([row, ...hides])`. Never aggregate over visible children, or every ancestor looks busy.
- Motion turns on immediately when work starts and settles after a few seconds of dwell after work stops, placed on the page's own animation timeline. That covers the gaps between turn edges.
- Per-row phase comes from a hash of the TendyId, written as a negative `animation-delay` so rows never sway in lockstep.
- Reduced motion: a slow opacity breathe that stays well above the idle level.
- The sway pauses when `data-peek="out"`, when the sheet is closed, and when the document is hidden.

### 2. One owner for "calls on you"
One view function, `callsOnYou(live, tendy)`, decides "needs you" for the leaf, the T key, WaitingCount's sibling, notices and Home's list. `needsUnder` and `row.state` both delegate to it. Before anything is drawn, settle two things in that owner:
- Does a went-ahead (assumption) ask count?
- Does stoppedByDaemon count?

Rename `WaitingCount` to say what it is ("2 calls held", or a link glyph with a tip). Then "waiting" means only one thing.

### 3. A "needs you" shelf above the tree
A short strip under Jump that appears only when something calls on you. It holds one line per need, most recent first, each showing its garden's sprout in its role colour. T walks this list in order. The tree below keeps the person's order, so nothing jumps.

```
| Needs you · 3            T  |
|  ✿• Calm Moth  "merge or …" |
|  ✿• Ivy        refused call |
|  ✿• Home       choose model |
|-----------------------------|
| ⌂ Home  … tree as arranged  |
```

When the strip is empty it takes no space at all. This keeps the tree's spatial memory and still gives triage. It is a cheap answer to "put on top what needs us".

### 4. Calm reordering ("float and sink")
For people who want the tree itself ordered by need. Inside a garden's siblings, rows that need you float up and quiet rows sink down. Three rules keep it usable:
- Reorder only at calm moments: the pointer is not over the sidebar, no row has focus, and at most once a minute.
- Animate with FLIP (transform only, about 200ms) so rows glide rather than teleport.
- Drag order stays the tie-breaker within each band. A garden the person drags is pinned to its place and stops flowing.

This is a per-garden setting ("Order: as I placed it | by what needs me"), so it is one owned fact that an agent can set too.

### 5. The Backyard: a quiet garden at the bottom
A garden setting read up the tree, `Calls on you: always | when I look`, resolved by the daemon like Automations and shipped in Data. The Backyard is one garden that sets it. Its role lives in Brian's folder, uses palette role-6, and stands last.

Inside a quiet garden:
- `messages.ask` refuses `wait: blocks`. The refusal tells the Tendy to go ahead on the safest assumption.
- Asks stay as the record of decisions, but `callsOnYou` is false. No dot, no T, no notification.
- Its leaf never takes the needs colour. It shows a count only when the person opens it ("14 choices made on its own").
- Leaving the Backyard raises one summary notice, not fourteen.

A Backyard keeper listener wakes one stored garden per interval on cheaper Fallbacks, which gives the slow, steady pace.

```
|  …                          |
|  ✿  Backyard          · 14  |   sunk last, faint, never blinks
```

### 6. Attention modes
A single press or key in the head cycles three modes:
- **Focus**: only the garden in view and the needs shelf. Everything else folds and dims.
- **Sweep**: the full tree, with the needs shelf expanded.
- **Away**: nothing calls on you until a set time. On return, a digest lists what waited.

The mode is a Tend setting, so a Tendy can propose "Focus until 14:00" and the person accepts. Pair it with time of day: at the end of the day, the sidebar offers a "what moved today" pass.

### 7. Ambient garden health on the row ground
A 2px growth line along the row's baseline, in the role colour at low opacity, showing turns over the last hour as a tiny sparkline. Additional leaf poses cover the lost states:

```
 stalled         ✿,   leaves droop (static pose, not motion)
 held by limit   ✿    leaves closed into a bud
 stopped by restart   a seed, press to Continue
 background run  ✿~   slower, smaller sway than a live turn
```

Each pose has a tip in plain words ("Silent for 22 min"). No legend.

### 8. Peek on hover, without leaving where you are
Hold the pointer on a row for 400ms, or press Space on a focused row, to get a floating card. It shows the last line, the tool in flight, any open ask with its Answer press, cost so far, and the time of the last change. Answering from the peek never navigates. This cuts the "open garden, read, go back" loop that makes up a large share of the clicks.

### 9. Keyboard flows that match how the panel is used
- Type to filter inside the tree. Typing narrows rows by name; Esc restores.
- ⌥1-9 jumps to top-level gardens in order.
- T / ⇧T walks needs forward and back. J / K walks working rows.
- `.` folds everything except the path to where you are.
- Every flow is also a tool, so an agent can do the same.

### 10. Folds as an owned fact, shared everywhere
Move `held` out of `Tree` into one store keyed per window, or per machine, that both the sidebar and the board's garden lines read with the same precedence. Folds survive reload and agree across surfaces. A Gardener can then fold its finished children for you, with provenance ("folded by Moss's Gardener"), and the person can unfold.

### 11. The phone: beds, not a tree
On the narrow sheet, swap the indented tree for a grid of "beds", one card per top-level garden. Each card shows its living sprout, its role colour, and the count of things that need you. Tapping a bed drills in. The needs shelf becomes the first screen. A long press gives the peek card. Battery rule: no sway on mobile, colour and opacity only.

### 12. The Gardener tends the sidebar overnight (crazy)
Since everything the UI can do agents can do, Home's Gardener runs a nightly pass. It proposes folds, groups done gardens, throws gardens untouched for a week into the Backyard, and suggests an order. Each change is a move or order ask with a why, waiting in the morning as one reviewable batch ("Tidy: 6 changes"), accepted or refused in one press. The sidebar stays the person's; the agent only offers.

### 13. The whole tree as one plant (crazy, for later)
In an optional view, the sidebar becomes a single living plant. Home is the root, gardens are branches, and Tendies are leaves on them. Branch thickness is spend, and a leaf's motion and colour are its state. A scrubber replays the last 24 hours as a time-lapse of what grew while you were away. This is not a daily driver. It is a weekly "look at your garden" moment, and a strong demo of what Tend is.

---

## Suggested order to pick up
1. Idea 2 (one owner), because nothing visual is trustworthy before it.
2. Idea 1 (living sprout), with leaf-as-fold.
3. Idea 3 (needs shelf), which answers "what needs me on top" without moving rows.
4. Idea 5 (Backyard), after its storage-vs-back-burner question is ruled.
5. Everything else, as appetite allows.