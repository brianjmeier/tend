# Gardens: the cold design against the real app

Written 2026-11-11. The cold design was made in a voice session that never saw
the app. This holds its three screens against the TypeScript app as it renders
from this tree (visual harness, fixtures, no installed app), and against what
the Rust port already designed. The redrawn screens are in
[`design/gardens.html`](design/gardens.html).

Not read: the cold-design mockup and the concept doc themselves. Both are
claude.ai artifacts and this session had no claude.ai login, so the cold design
is taken from its written description in the handoff.

## Corrected after Brian read it

The first redraw kept the sidebar and listed gardens in it. That was wrong, and
so is every line below that calls the sidebar the better navigation. Brian's
ruling:

- Home is a garden, the root one. Every other garden grows inside a garden, so
  there is never a moment without a garden.
- There is no UI outside a garden's board. The sidebar goes; the list of
  gardens is a region Home's board draws. Settings may stay outside, ideally
  nothing does.
- Tendy is drawn as the character on every board.

What survives from the real shell is the tab strip, the pane splits, the row
anatomy and the canvas. The redraw in `design/gardens.html` follows this.

## The short version

- **The real app is ahead on navigation.** The cold design's two rows of tabs
  are not needed. The sidebar already lists containers with their sessions
  nested, and tabs live inside split panes.
- **The real app is ahead on the worker board.** Today's session desk already
  is "conversation first, with a board". Nothing to redraw.
- **The cold design is ahead on the garden board.** One page per garden that
  mixes roles does not exist. Each station page shows one role across every
  project.
- **A garden already half exists in TypeScript, under the name project.** A
  project ref groups sessions across stations, Backlog has a project desk, and
  each project has a lead that only talks.
- **Nobody has built "propose a layout change, then lock it".** Not the
  TypeScript app, not the Rust port.

## Screen by screen

### Navigation

![The real shell: sidebar, tabs, split panes](evidence/shell-tabs.png)

| | Cold design | Real app |
|---|---|---|
| Containers | Top row of tabs, one per garden | Sidebar sections, one per station, with counts and a needs-you count |
| Members | Second row of tabs, one per Tendy | Sidebar rows under the section, up to six, then "+N more" |
| Nesting | Sibling tabs with a child marker | Child rows indented under their parent; "N inside" and a parent chip in the session header; a deck of child cards in the chat |
| Tabs | The navigation itself | Per pane; a tab holds a station page, a session desk, a terminal, Home, Archive, Questions or Settings; panes split |

Real is better. The nesting worry from the planning session is already solved
by the sidebar tree, and it goes deeper than two levels without new chrome. Two
rows of tabs would also fight the pane tabs that exist.

What changes for gardens: the sidebar sections become gardens. The rows under
them are the same rows.

### The garden board (was: the station page)

![Workers and Pull requests station pages, each with its lead strip](evidence/station-pages.png)

| | Cold design | Real app |
|---|---|---|
| What one page covers | One garden, every role | One role (Workers, Fixers, Reviewers), every project |
| Lead | A left column: Tendy, what it surfaced, a needs-you list | A strip under the header: label, state, Start or Open, Reset |
| Work list | "Tendies at work", bound to the daemon | Plates (Needs you, Running, Idle) of rows with a state dot, a word, an age, the agent's line, and an Answer press |
| GitHub data | A panel that names its source | The whole Fixers or Reviewers page |
| Roles | A list of roles with scarf colours | Not shown: the station is the role |

Cold is better on what the page covers. Real is better on how a row reads: the
plates, the row anatomy and the Answer press are worked out and should be kept
as they are.

Two things in the cold design should go:

- The needs-you list in the left column repeats the Needs you plate.
- The roles list is a legend. A role chip on each row says the same thing
  without one.

### The lead, shrunk to the garden's Tendy

The repo already ruled this, on 2026-10-26: "Leads watch; they never
coordinate." The code has not caught up. A lead is still granted the presses to
start Workers, resolve revisions, archive, reassign leases and send work to
other stations, and it reads about 1,650 words of brief on Workers and 2,650 on
pull requests.

The recorded failures line up with what Brian said:

- A lead relayed Brian's go by mail and started the costliest run of
  2026-10-21, about $314 (SPEND-05).
- A lead told Brian fixers were working on a pull request after the press was
  refused; it sat untouched for a weekend (UPK-77).
- A lead picked a reviewer on its own judgment (UPK-166).
- A lead's brief named a press its grants left out (UPK-323).
- 1,365 "project lead status page could not be drawn" lines in an hour
  (UPK-338).

The closest thing to the target already exists: the project lead on Backlog's
project desk. Its powers are talk and a ticket note, nothing else.

![The project desk: "Ask the lead about Tend"](evidence/project-desk.png)

### The worker board

![The real session desk: board canvas beside the conversation](evidence/agent-board.png)

| | Cold design | Real app |
|---|---|---|
| Layout | Conversation, plus a narrow column | Files, board and conversation, sized 3 : 4 : 3, files tucked away |
| Board | None | A pan and zoom canvas with shapes, pages, comments and several boards per session |
| Children | A list in the side column | A deck of cards in the conversation, and rows in the sidebar |
| Way back | A link to the garden board | The tab strip and the sidebar |

Real is better, and by a distance. The cold design drew a chat app. One thing to
settle: Brian said the conversation is the primary surface, and today the board
gets the larger share of the width.

### Board unlocked: proposals and bindings

Nothing like it exists in the TypeScript app. The nearest pieces:

- A station page gets its data through draws: station code publishes a value,
  the view renders it. That is a binding, written by hand per station.
- Monitors paired with board widgets update a region of an agent's board.
- The board page kit gives agent-written pages a shared look.

The Rust port went further on structure and no further on the flow:

- A template is a grid of regions. Each region names a source (asks, chat,
  roster, plan, helpers, notes and about twenty more).
- The sources and the mapping from source to data are Rust enums, so a new kind
  of region is a recompile. This is the "too hard-coded" Brian described.
- The shipped Home template is locked. Other saves go straight into a library.
  There is no proposed change and no lock-in press for layouts.

So the cold design's third screen is the one genuinely new piece of product.
Brian did rule on it once before, on 2026-10-21: "Tendy proposes a layout,
Brian locks it; lock is a press."

### New garden

![Today's nearest screen: New worker](evidence/new-worker.png)

The TypeScript app has no such screen. A station is added by pointing Settings
at a folder of code. The Rust port has a New garden dialog with Name, Goal,
Ends when, Scarves, Safety and Template. The cold design's version (name,
folder, starting board, roles) is the shorter of the two and reads better for a
first run.

### The look

Everything visual in the cold design was a guess, and all of it was wrong:

| | Cold design | Real app |
|---|---|---|
| Paper and ink | Light, green accent | Warm paper `#fffefd`, ink `#292430`, plum accent `#786384` |
| Type | Inter, JetBrains Mono | Geist, the system mono, Caveat for the wordmark only |
| Role colour | Invented | Seven station colour slots already exist, and the Tendy sprite atlases are recoloured from them |
| Tendy | Placeholder drawing | Eight sprite atlases under `backlog/tendy-companion`, drawn nowhere in the TypeScript app |

## What the cold design invented

- Two rows of tabs.
- A worker board without a board.
- The whole look.
- Role names fixer, reviewer, writer. The real ones are Worker, Fixer,
  Reviewer, Planner.
- The starting-board choice in New garden. The Rust port has the same idea as
  a template choice.
- Proposed layout changes and the lock. New, and worth keeping.
- The inspector that shows what a region is bound to. New, and worth keeping.

## Ideas from reading both

1. **The inversion is mostly a regrouping, and the grouping key exists.** The
   project ref already ties sessions together across stations. Grouping the
   sidebar by it, instead of by station, is the visible half of "stations
   become gardens".
2. **A station page becomes a region.** The Workers plates and the pull request
   list are already React regions fed by draws. A garden board can place those
   same regions side by side, filtered to the garden. That is the binding
   framework's first two components, already written.
3. **The lead strip is Tendy's place.** Keep the strip, drop Start and Reset,
   add the sentence it surfaced and the project desk's ask box.
4. **Show the role once per row.** A scarf-coloured Tendy and a role chip on
   the row. No roles panel.
5. **The layout state lives in the header's state slot.** "layout locked" or
   "2 changes", with Discard and Lock layout as its presses. This follows the
   standing ruling against banner strips.

## Brian's answers, 2026-11-11

1. **A garden is a Tend core container.** Yes.
2. **In place, or a third folder?** Decided after a debate: see
   [`README.md`](README.md).
3. **Roles.** One role for every station, a little more granular where it
   helps. The Rust port's scarves are the reference set.
4. **Every agent is a Tendy.**
5. **The canvas comes first on a Tendy's board.** "I even see us in a future
   where the chat disappears and the way you communicate is 100% through the
   canvas."
6. **R-538 and R-530.** Build with their requirements in mind; the best of both
   is settled when merging.
7. **The project desk is an idea, not code to reuse.** It is buggy and it does
   not belong on Backlog.
