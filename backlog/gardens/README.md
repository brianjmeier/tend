# Gardens

Status: being built on branch `t3/garden-cold-design-mockup`. Brian read
[`comparison.md`](comparison.md), answered its questions and said go.

## The one flow

> Every Tendy has a garden, that you visualize through a board. Boards are the
> visual representation of a garden, not a different concept. Tendy also has a
> role and can spawn more Tendies.

Tend starts with the Home garden, which hosts the rest. That is the recursive
model, and a person has nothing else to learn.

## What this is

A direction for the TypeScript and Tauri app, set by Brian in a planning
session on 2026-11-11:

1. **Stable and coherent.** One design language, good usability, no daily-use
   bugs. This comes first.
2. **Invert the hierarchy.** Today agents are organised by role, in a station.
   Real work needs several roles, so agents keep crossing station boundaries.
   A garden holds the work; agents live in it and take roles there.
3. **Simplify the metaphor.**

Later, after the inversion: bring over the Rust port's module structure.

## Words

| Word | Meaning |
|---|---|
| Garden | A Tendy and its Tendies, with their roles: "Billing rewrite", a follow-ups garden, a stable "Reviewers" garden, one Builder on a small task. Every Tendy is also a garden. What kind of work it holds is the user's to choose. |
| Tendy | The creature. Every agent is one, and it clones itself to do work. |
| Role | What a Tendy is doing. The word the app uses. |
| Scarf | How a role looks on a Tendy. Never a word the person has to learn. |
| Board | How you see a garden. Not a separate concept from the garden. |
| Tool | One thing an agent calls: `pr.view`. |
| Toolkit | What a role's tools come from: tools, listeners, a supervisor, settings, a store, the sources it publishes and components. `pr` is one. A way of working that is kept is a toolkit. |
| Carry | A role carries a toolkit when every Tendy of that role in that garden gets all its tools and its listeners run as them. A garden may add to what its roles carry. |
| Job | A toolkit's store records which Tendy holds which piece of work; its tools check that record. |
| Result | What a Tendy leaves when its work is finished; it wakes the Tendy that started it once. |
| Component | What sits in a region of a board, at any size. Tend ships some that draw themselves; a toolkit declares others. A role, a garden and another component pick one by name. |
| Source | Data a toolkit publishes for a board to show. A region binds a component to a source. |
| Press | A control Tend draws on a board that names a tool and an input. Pressing it calls the tool with you as the caller. An agent, a page or a source's row can ask for one; only Tend draws it. |
| Value | A named piece of state a Tendy makes in its garden, with a control you set on the board. Tend gives it no meaning: the code that reads it does. |

The words from Tool down were ruled on 20, 21 and 22 November, and
[`../own-toolkits/plan.md`](../own-toolkits/plan.md) builds them. Job
replaced Part and Hand on 6 December, and Result was ruled on 7 December
([`../own-toolkits/remove-handing.md`](../own-toolkits/remove-handing.md)).

Station is retired as a word. It was doing three jobs:

| A station's job | Becomes |
|---|---|
| The role its agents play | A role |
| The page that shows them | The garden's board |
| The lead | The garden's Tendy |

## Rulings from the planning session

- The garden's Tendy is minimal and never orchestrates. It surfaces
  information; Brian talks to the agents underneath directly.
- A board must stay current without its Tendy running.
- A board is a set of components, each mapped to data, state or intent.
- Tendy and the person can both propose a change to a board. A manual press
  locks it in. A board can be as fixed or as alive as the person wants.
- The conversation is the primary surface of a worker's board.
- The app uses tabs, not breadcrumbs. A diff view does not matter in Tend.
- Long-lived against scratch gardens: not a concern for now.
- Forking a Tendy mid-conversation was a later idea; ruled in on
  2026-11-18. Work begins from the Tendy that already knows, by a fork
  or a change of role; a start from only a brief is for when not
  sharing the first one's conclusions is the point (`proposals.md`).

## Rulings after the comparison, 2026-11-11

- A garden is a Tend core container.
- Home is a garden, the root. Every garden grows inside another.
- There is no UI outside a garden's board. No sidebar. Settings may sit
  outside; ideally nothing does. The ⌘K menu is the one thing Brian keeps
  outside any garden; how it fits is settled later. One exception: on the
  Mac, Home's Tendy and Home's own conversation may be shown above other
  apps (26 November, [Home's Tendy over your other windows](../tendy-overlay/spec.md)).
- Every agent is a Tendy, drawn as the character, wearing its role's scarf.
- The canvas comes first on a board. The conversation may one day go.
- One role for every station, a little more granular. The Rust port's scarves
  are the reference.
- The Backlog project desk is an idea to learn from. Its code is not reused.
- Board regions bound to data are built with Upkeep's R-538 and R-530 in mind,
  and reconciled when merging.

## Where it gets built

Brian asked for this to be decided after a debate. Two agents argued it, one
for reshaping the app in place and one for a third parallel version in its own
folder, and each answered the other.

**Decision: one daemon, changed in place; one new shell, built beside the old
one and swapped in a single step.** Not a third app.

Both sides ended up here:

- The daemon and the shared packages are not copied or forked. Gardens being a
  core container means a registry change, a state migration and wire changes,
  and those can only happen in the daemon that exists. A copy would also lose
  Upkeep's fixes: last week `examples/stations/brian` took 1,246 file touches
  and `apps/daemon/src` 158.
- The shell cannot ship half converted. A release with part stations and part
  gardens must never go out, and three alphas shipped this week. So the garden
  shell is built whole, next to today's shell, and replaces it in one flip.
- The shell is the quiet part of the tree (19 file touches last week), so
  building a new one beside it collides little with Upkeep.
- `dioxus/` is the warning for a parallel app: 186,000 lines and no switch-over
  yet.

Still disputed, and it shapes the first slices: while the new shell is being
built, sessions would be grouped by garden but still take their tools and
rules from a station. No acceptance test covers that mix today.

Neither side had an answer for these:

- The phone must match the Mac version, so the mobile shell needs gardens at
  the same flip.
- Remote machines' daemons route by station.
- How today's live sessions move into gardens at the flip, and how to go back
  if the migration is bad.
- `AGENTS.md` says no workflow concept earns a Tend code path. It needs an
  amendment for gardens.
- What makes Brian flip the switch.

## Rulings on the build, 2026-11-11

- Brian does not use this until it is finished, so nothing has to stay usable
  halfway. There is no migration: he generates files, pushes branches and
  starts new agents. Whether it replaces his setup is his call after testing.
- Remote machines are a priority. It is how he uses Tend every day.
- The phone comes later. Once the concepts are right, making them responsive
  is the easy part.
- Boards are React and HTML: components, edited by the agent, not by hand.
  Freehand drawing is wanted back later, above all for the iPad, and can be
  deferred if it complicates the build.
- Templates must be simple to change. A sidebar on Home is the test case: it
  may be wanted later, and adding it must be an edit to Home's template, not
  a change to the app.
- Inspirations for boards as data: generative UI (the agent writes a
  description of the interface from a catalogue of components, and the app
  renders it) and [bb](https://github.com/get-bb/bb), an app that controls and
  customises itself.

## Ruling on stations in the code, 2026-11-13

Brian asked for roles to be named in the singular and more exactly: Builder,
not Workers; Reviewer, not Reviewers. Told that a role's name is still a
station's title, he ruled: "that's kinda that whole point...there are no
more stations...if we still have that term on the code we have work todo",
and "is not just a rename is the rebuild I expected when I said we should
start from scratch with the new modules and laguange".

Where the code stands against that, measured the same day:

- The word is gone from what the garden shell shows. It is not gone from
  the code: about 29,000 lines and 1,517 file paths say "station", 13,600
  of those lines in the daemon and 5,600 in the roles under
  `examples/stations/brian`.
- A role is a station record. A Tendy holds a `stationId`, a role is
  authored with `defineStation`, crosses the wire as `TendBoardStation`,
  and its name is the station's `title`.
- What was built new is the garden shell and the garden model: about 2,250
  lines in `packages/gardens` and `apps/daemon/src/gardens`, over a daemon
  of 91,000.
- This differs from "Where it gets built" below, which decided the daemon
  is changed in place and put the Rust port's module structure after the
  inversion. That decision is reopened by this ruling.

Ruled the same day:

- **Role code still hot-reloads.** "yes, they do. Main reason to keep TS."
  The Rust port compiles its registry; this build keeps a loader.
- **Upkeep's builders stop on station code.** What is already being built
  finishes and lands; nothing new starts, also when a Worker reports
  something. The cases Upkeep has not got to are considered in the rewrite.
  Before the rebuild starts, this branch is rebased and each fix that
  landed is considered. The keeper was told on 13 November and writes the
  last commit, the landed cases and the unstarted ones to
  `.local/upkeep-keeper-status.md`.
- **The target is the Rust port's module map** (`backlog/rust-rewrite/
  modules.md`): contracts, core, tools, roles, program adapters, app. Its
  core crates have no line that says station, and its roles are already
  named in the singular (builder, fixer, reviewer).

**Where the rebuild is written** was debated on 13 November: beside the
station code, importing what still fits, against a fresh folder that
imports nothing and copies each kept thing in on purpose.

- Both ended agreeing that the old objections to a copy are gone (no
  migration, the builders stopped, nothing usable halfway); that "import
  what fits" means editing kept modules in place, since the modules worth
  sharing carry station types (`session-host.ts` cannot be imported as it
  is, and the garden modules built beside carried `stationId`); that a
  verbatim copy of a station-free file teaches nothing; and that a fresh
  folder starts outside every gate (boundaries, runtime ownership, test
  shards, the type check) and has to be wired in on its first day.
- Measured by both: 4,657 daemon lines say station, 19 files hold 3,558 of
  them, and three hubs carry the word into the rest: the wire vocabulary,
  the SDK's index and the saved document. Followed through imports, about
  a tenth of the daemon is station-free.
- Still disputed: whether "no file says station" in a new folder measures
  anything (it passes while the folder is empty), and whether a list of
  kept things checked on every run gives more awareness than a copy
  considered once.
- Covered by neither: where the 73,000 lines of roles are rewritten, the
  acceptance run that says the new tree runs end to end, what the wire to
  remote daemons and the Rust port's generator read once the wire changes,
  the Tauri shell's own station lines, and a bug found later in code both
  trees hold.

Brian chose the fresh folder, with three things the debate added: its
checks are wired on the first day (nothing imports out of it, no file says
station, and it is in the type check and the test run), one commit per kept
thing with its tests, and the acceptance run in garden terms written first.
The plan is `rebuild.md`.

Ruled after the plan's first version: Retrospective is dropped; and "the
rust port is deleted", so `dioxus/` goes with the old tree and the new one
does not keep it in step.

## Rulings on what a Tendy is, 2026-11-11

- The Tendy is the unit. A person or a Tendy starts more Tendies.
- A Tendy is persistent and is more than its agent session. It is the name,
  the role, the parent and the board. Restarting the session, changing
  program and changing role all happen inside one Tendy's life.
- A garden is what a Tendy has: its board and the Tendies in it. A
  garden never exists without its Tendy.
- The tree of gardens is the tree of Tendies. Home is the Tendy with no
  parent.
- A Tendy is on the machine it runs on, whatever machine its parent is on.
- A Tendy that starts a Tendy needs no approval. Role code gets the same
  verbs the person has.
- Removing a Tendy whose children run on another machine leaves them under
  Home.

The daemon is built to this shape: the session record is the Tendy, its
`parentId` is the tree and its `board` is its garden's board.

## What a garden is, decided 2026-11-16

Brian's, in his words where quoted.

1. A garden is a project of any size. "Billing rewrite", a follow-ups
   garden and one Builder alone on a small task are all gardens.
2. Every Tendy is also a garden: its context, its board and the Tendies
   in it. "The agents are aware of the context but the primitives are
   the same."
3. A garden is created by starting its Tendy. The person names it; its
   Tendy may propose a name.
4. A garden is defined by the roles of the Tendies running in it now.
   Corrected on 19 November: this line said "No garden is the place of
   one kind of work", and Brian ruled "the contract is wrong, a garden
   is just a tendy and its tendies with roles. No restrictions on kind
   of work, that's up to the user." So one garden for each project and
   some stable ones, such as "Reviewers" or one for agents with no
   project, are his to make. His words of 16 November were: "there's
   no such thing as 'builder's garden', that is creating stations all
   over again." My reading, not his words: that was about what Tend
   builds by itself, and it still holds there.
5. Any role can be started in any garden. A garden has no set of roles
   as a limit: "it can spawn any agent with any role." A garden
   creating roles of its own comes later.
6. A Tendy that needs another has two choices: start it in its own
   garden, or have it started beside itself, on the same level, in the
   garden it stands in. Code does the second at once, as the frontline
   worker's delegate tool does; no Tendy is asked.
7. Examples that must stay possible, none asked to be built: a project
   garden led by a role like Home's, only smaller, with Builders and
   Reviewers inside; a follow-ups garden whose role judges quick wins
   and squashes them into one pull request; a Builder alone.

## How work moves between Tendies, decided 2026-11-16

"Simple primitives that let us do complex stuff, and not complex code
that gets all cases covered."

1. The primitives are: a message from one Tendy to another; a
   listener, which is a condition and an action belonging to one
   Tendy; a role, which a Tendy can change; a result a Tendy leaves;
   and a template or a skill for an arrangement that repeats.
2. A workflow is the listeners that exist now, between Tendies and the
   world, and the roles the Tendies hold. A listener is an edge: the
   Builder's listener waits for the Reviewer's result and tells whoever
   needs it; another turns the approved Builder into the Fixer; another
   watches GitHub's checks and wakes the Fixer.
3. Nothing in core decides who receives work. No rule of the kind "it
   goes back where it came from" or "the nearest Tendy in that role".
4. A listener, or the Tendy itself, may change that Tendy's own role,
   judged as every call of that Tendy is. The person may change any.
   Widened on 22 November: this line said "Never another Tendy's", and
   Brian ruled "a parent may change the role of a Tendy one level
   down". That is how a Reviewer's verdict turns the Builder into the
   Fixer: the loop's code acts as the parent of both.
5. A Tendy leaves a result, and a listener reads it. When a turn ends
   with no result, the listener tells the Tendy to leave one, so code
   catches what an agent forgets.
6. Any Tendy may write a listener for itself while it runs. What
   repeats, like the review loop, ships as a toolkit whose store records
   each Tendy's job, so nobody builds it twice. Every listener's calls
   are judged. Changed on 22 November: this line said "as a role's code
   or a template". Changed on 6 December: it said "a toolkit that hands
   each Tendy its part". A role's tool calls are decoupled from the loop it
   is in: "The Reviewer does not message the Builder, it does not even
   know there's one."
7. Handing work to a role is not a primitive: the call and its waiting
   queue leave core.

Answered later that day, from the gaps put to him:

- A Tendy sees, messages and reads the results of the Tendies in the
  garden it stands in. It ends only Tendies inside its own garden: a
  Builder does not end the Reviewer it started beside itself.
- Once a Builder's review approves, role code marks its draft pull
  request ready: the Fixer's own listener, which tries again every
  two minutes while a check still runs. A stacked or ADR pull request
  stays a draft, and the Fixer is told once why.

## Machines, decided 2026-11-16

"Home is not special in the modelling sense."

1. Home is a role like any other, with tools that apply over its
   garden. Its garden holds everything, so its tools reach everything.
2. Any role can have tools that do other things over its own garden: a
   Fixer's listen to checks, comments and conflicts; a Reviewer's are
   told when a pull request changes.
3. A tool runs on the daemon of the machine its owner runs on. Each
   Tendy's tool calls are its own.
4. What belongs to a Tendy lives on its machine.
5. Crossing machines is seamless: everything one agent can do to
   another is one interface, and the same works through the link when
   the two are on different machines. "This is really important."
6. No patches: "primitives should stay simple."

Answered later that day, from the gaps put to him:

7. The daemons on two machines are peers. Either side reaches a Tendy
   on the other; "Home on the devbox" only means the root Tendy runs
   there.
8. A secret belongs to the machine that uses it. It is given on that
   machine and never crosses the link.
9. A tool keeps one memory per daemon, shared by every Tendy on that
   machine that holds the tool. Two Builders on one machine share the
   `pr` tool's memory; a Builder on another machine has that machine's.
10. The machine the person sits at is reached through the same
    interface as a Tendy, though it is not one. A tunnel opens there
    that way.
11. A pull request is opened by a tool action, so the call is judged
    and uses the token given in settings. No Builder runs
    `gh pr create` in its own shell for it.

Answered on 2026-11-17:

12. Both machines speak for the person. When one daemon forwards a
    call, the other believes who it says is asking: the person, a
    Tendy it runs, or Tend. A daemon answers the other nothing about
    its own root, and never gives or reads a secret for it.
    Narrowed the same day by the build, as a call open to overrule:
    with one root across machines (7), the root is answered about
    like any Tendy its daemon hosts, so the app works from either
    machine. What stays closed to the other machine: writing the
    root's own settings, and every secret.
    Opened again by the build on 19 November, as a call open to
    overrule: since Home's Tendy can run on the other machine from
    the one the window is on (ruled 18 November), the root's
    settings are written from either machine. Every secret stays
    closed. Which machines a daemon links is that daemon's own and
    is not Home's setting.
13. With the link down, a change waits too. A read answers what was
    last read and says so; a change to a Tendy on the other machine
    is kept and applied when the link is back, like mail.

## Safety, decided 2026-11-16

"The responsibility moves, but the power shouldn't."

1. Safety is part of every role. It is not a tool of Home's with power
   over every agent inside it: "is just configuration, nothing special
   about Home."
2. A Tendy cannot shed it. Every role has Safety by construction, and
   only the person turns it down.
3. The reviewer is another session: "the agent trying to make a tool
   call is not the same that will review it." One reviewer per
   reviewed agent, started implicitly beside it, on that agent's
   machine.
4. Supervising is a tool concept in the code, and Safety is built on
   it. Others can be built on it later, none asked for now: one that
   keeps an agent on its goal, a lead that decides on the person's
   behalf, Upkeep's transcript watchers.
5. Safety is changed in one place, with one screen. "Not one Safety
   duplication per role." What is chosen is a setting read up the
   chain of gardens. With the link to another machine down, a Tendy's
   Safety uses what it last read.
6. What Safety learned from the person is settings, inherited down the
   gardens. It is not a reviewer's private memory.
7. A supervising tool says what it covers: its owner alone, or its
   owner's whole garden. Safety says its owner alone, so no call is
   reviewed once per garden above it. (Answered later that day.)
8. A reviewer is shown folded under the Tendy it reviews, opened on
   demand. It stays one Tendy per reviewed Tendy. (Answered
   2026-11-17.)

## Rulings on the look, 2026-11-11

- Keep the crispness of the TypeScript app: one paper, hairlines, dense rows,
  small type. Not the cards, filled heads and tall headers of the Rust design.
- Build boards and the shell from a real component set on Base UI, which is
  already installed, owned in the kit. The same set is what agents pick from.
- On a board an agent may pick named components or write its own HTML. Which
  it chooses is prompt work, mapped later.
- The Rust app does not keep going, so the tokens are free to change.
- No purple. The accent is ink and the tinted surfaces are neutral grey. The
  state colours stay.
- It must be plain what is board and what is not.
- The Tendy floats over the board's bottom right corner, bigger, and never
  takes a strip of its own. A board that already shows the canvas does not
  show the Tendy.
- The canvas you zoom and pan is one pane of the board, not the whole board.
  The layout stays fixed and readable; zoom and pan work inside the pane
  only. A role decides how big the pane is, and a role that gives it the
  whole board is the station shell's canvas again.

## Goals, and how each is checked

No slice plan. Each goal names the proof that it is met.

1. **A board is data.** A garden's board is a template: a grid of regions,
   each one a component from a catalogue bound to a source. Proof: a test adds
   a sidebar region to Home by editing only the template, and the render
   changes; an unknown component or source is refused with the list of valid
   ones.
2. **The garden screens are React.** Home, a garden, and one Tendy's garden
   render from fixtures in the visual harness on the real kit, with the Tendy
   sprites. Proof: screenshots at 1440 wide beside `design/gardens.html`, and
   component tests.
3. **Gardens are in the daemon.** A tree of gardens with Home at the root;
   every Tendy lives in a garden, has a role, and can start more Tendies.
   Proof: daemon tests and one acceptance scenario that starts a Tendy in a
   role, has it start another, restarts the daemon, and finds all of it.
4. **Roles come from today's stations.** Each station's tools and rules are
   a role; any role may be started or placed in any garden (ruled 13 Nov
   2026). Proof: a Tendy in the Workers role gets the Workers tools, and one
   in the Shells role does not.
5. **A layout can be proposed and locked.** Tendy or the person proposes a
   change; a press locks it. Proof: a test where a proposal shows on its region, Keep
   then Lock writes the template, Discard leaves it as it was.
6. **Gardens work across machines.** A garden's Tendies can run on a remote
   machine. Proof: the two-daemon lane shows a remote Tendy on its garden's
   board.
7. **The app opens on Home.** Behind one switch, the desktop app shows the
   garden shell and nothing from the station shell. Proof: a screenshot of the
   desktop preview build.

## Where the build stands

The old tree left `main` on 20 November 2026. The files this section
cites outside `next/` are on the branch `backup/main-before-gardens`,
and the proofs of goals 2 and 7 with them.

| Goal | State |
|---|---|
| 1. A board is data | Met. `packages/protocol/src/garden-template.ts` and its tests. |
| 2. The garden screens are React | Met. `gardens.html` in the visual harness; screenshots in `evidence/react/`. |
| 3. Gardens are in the daemon | Met. A Tendy's garden is its session record: `parentId` is where it grows and `board` its garden's board. Home is the Tendy with no parent, or whose parent no daemon shows; Home's board and Home's Tendy (person-set, `gardens.home.set`) are document-level. `sessions.adopt` moves a Tendy and its garden; a loop is refused. Archiving or deleting a Tendy hands its children on this machine to its parent. A Tendy is saved once, in one list, naming the role that holds it (`apps/daemon/src/state/tendies.ts` is the only reader of that list); a station record no longer holds sessions. `apps/daemon/src/gardens/`, `tests/acceptance/gardens.test.ts`. |
| 4. Roles come from today's stations | Daemon half met. A station declares `starterBoard` (the board its Tendies start with). Any role may be started or placed in any garden (ruled 13 Nov 2026): a spawn or adopt never asks the parent's role. `sessions.move` changes a Tendy's role, with or without children, and keeps its parent. A Tendy that changes role takes the new role's program, at once when idle or when its turn ends (ruled 13 Nov 2026). Role code places a Tendy only under a Tendy its station holds. The acceptance lane shows a Workers Tendy with the Workers tools and a Shells one without them, and the Shells one moved under the Workers one. |
| 5. A layout can be proposed and locked | Met. Each Tendy's board and Home's live in the state document and the snapshot; `gardens.board.*` proposes, drops, discards and locks, by the person, a Tendy for its own garden and those inside it, or the role holding the Tendy. A proposed region draws dashed with Keep and Drop; while there are changes a strip over the board counts them beside Discard and Lock layout. `packages/gardens/src/board.test.tsx`, `packages/renderer/src/app/GardenApp.test.tsx`, `evidence/react/react-proposed.png`. |
| 6. Gardens work across machines | Board half met. Every session carries its own board, so no garden list rides the wire: one join (`nestTendies` in `packages/protocol/src/garden-tree.ts`) nests the merged sessions of every machine under their parents; the Tendies region shows a remote one under its parent, "on dev-brian" by its pinned machine label. `packages/gardens/src/garden.test.tsx` runs the real merger; `evidence/react/react-garden.png`. The two-daemon lane is not yet photographed. |
| 7. The app opens on Home | Met behind `TEND_SHELL=gardens` at build time (`TEND_SHELL=gardens bun run dev`, or `tauri:dev`/a build with it set). Unset, the app is the station shell. `gardenOf` in `packages/gardens/src/garden.ts` and `boardsOf` in `packages/gardens/src/views.ts` turn the snapshot into every screen, for the harness and the live app alike; a Tendy's conversation is a region of its board. Live proof: `evidence/live/`, from `VERIFY_TEND_BUN=/opt/homebrew/bin/bun TEND_CHROMIUM='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' .cursor/skills/verify-tend/helpers/verify-tend gardens` (run `run-FqGVthaq`): a real acceptance daemon, five Workers Tendies, three adopted into two gardens, one region proposed. The run answers a real ask from Needs you, starts a Tendy and opens its tab, opens a row's ⋯ menu, jumps to a Tendy with ⌘K, and sets Home's Tendy from the floating Tendy. |

Left open by the daemon work, for Brian:

- Home is the machine Tend is read from, one value (`HOME_MACHINE`). Making
  another machine Home needs that value to become a setting that both the
  reading daemon and the Home machine read; the merger and the routing
  already ask it for Home's board and Home's Tendy.
- A Tendy's role check runs where the parent is seen: on the machine running
  the parent, and on the reading machine for routed calls. A remote daemon
  starting a Tendy under a parent it cannot see does not check the parent's
  role.
- Archiving a Tendy whose children run on another machine leaves them naming
  it; they show in Home.
- Agents have no adopt tool; a Tendy may adopt only through a role's action.
- A lock is refused while a proposal no longer applies; the person drops it
  and locks again. Applying the rest and dropping the stale ones is the
  other reading of "reported at lock time".
- A region bound to a station's own source draws what the station's draw
  feeds under `sources.<name>` as `{ shape, view }`. One view serves every
  region bound to that name, whatever its parameters; nothing checks the view
  against the shape beyond its name. A source the draw does not feed draws
  empty.

- A board takes at most 24 waiting proposals and 48 regions, and a region's
  id, title, source name and parameters each have a length limit
  (`packages/protocol/src/garden-template.ts`). The limits apply when a proposal is
  made; a saved board always loads.
- An edit checks the source of the region it adds and no other, so a station
  that stops does not freeze the boards that bind its source.
- The board a role's Tendies start with is read from one place, the saved
  station record, whether the station is running or not.
- Where a Tendy may sit is one rule, `placementRefusal` in
  `packages/protocol/src/garden-tree.ts`, called by every door that chooses
  a parent: start, adopt, fork, and both routed forms. It checks, in order,
  an archived parent, the reach of the role that asks, and a loop. It never
  asks the parent's role: any role may be started or placed in any garden
  (ruled 13 Nov 2026). A fork grows beside its original and chooses no
  parent, so it is never checked for reach.
- Changing a role, restoring from the archive and handing children on at
  archive do not ask that rule; each keeps the place a Tendy already had.
- Two machines can still make a loop by adopting into each other at the same
  moment; each checks only the tree it sees.

- The `canvas` component bound to `garden.canvas` draws the garden's Tendy's
  whiteboard, the same canvas the station shell mounts, edge to edge in its
  region. Zoom and pan stay inside it; the header and the rest of the board
  do not move.

- The boards Tend ships, ruled by Brian on 2026-11-13 in two rounds. No
  starter has a header: "the header does not add more than it takes". A
  Tendy starts on its canvas, two thirds wide, beside what needs you over
  its conversation (`evidence/react/react-garden.png`). Home leans on
  components, not on drawing: its gardens in a sidebar down the left and
  what needs you beside them (`evidence/react/react-home.png`). On the same
  day Brian took two more off it: "I dont think that top bar with the
  counts is that useful. Same with the "Tendies" widget that just shows
  characters". Both components stay in the catalogue for a board that
  places them. The `tendy-header` component stays in
  the catalogue for a board that adds it; it no longer carries the layout
  state or a press.
- The board's Tendy is on every board. It rests in a corner the
  conversation does not take, is carried to any corner and stays there
  while the app is open, and Tuck away shrinks it to a small mark that
  still says an ask waits. A press on it shows who it is, Spawn a Tendy,
  and its chat when the board draws no conversation.
- The verb is spawn. Spawn a Tendy is on the board's Tendy, on the tab
  strip's plus and in ⌘K.
- A locked layout says nothing. While a board has changes, a strip over the
  board counts them beside Discard and Lock layout.
- Tendies stand side by side, with no names and no frame, wherever they are
  listed: in the `tendies` and `tendies-started` components and inside a
  Tendy's conversation, where the station shell drew cards. Each wears its
  role's colour. Only the first level stands there: Brian ruled on
  2026-11-13 that "children of children dont matter on the top view", after
  rings and then shrinking sizes both read badly. Hovering one says its
  role, what it last said and how many it started, and a press opens it.
- A Tendy says its state by its pose, from the drawn animation set: Quiet
  when idle, Working with its card, Attentive with an amber dot when it
  asks, and the board's Tendy Presenting while it has something to say.
  The poses play side by side, each a few beats ahead of the last, and
  hold their resting frame for a person who asked for less motion and
  wherever a Tendy is drawn in a line or a card.
- Every region is a tile on a deeper paper, with one heading voice, and
  takes the height of what it holds; the canvas, a conversation, the
  sidebar and a drawing fill their cell. The count beside Needs you is the
  one amber mark on a board. An ask leads with its question, under who
  asks, over its choices. A proposed region says so in a band at its top,
  with Keep and Drop beside the words.
- Details beside the heading turns the same list into one line a Tendy: state, Tendy, name, role in
  the role's colour, what it last said, age and ⋯. In `tendies` the lines
  sort each Tendy by its own state, so Needs you counts who asks, and a
  Tendy another started says where it sits.
- The dark appearance of the garden shell is near black and warm (paper
  `#0f0f0e`), and a hovered row reads stronger in both appearances
  (`evidence/react/react-home-dark.png`).
- The sidebar is the `gardens` component over `garden.tendies`: a tree, one
  line a Tendy, each led by its face. How it reads is under "The gardens
  list, 2026-11-13" (`evidence/react/react-home-many.png`).

- A machine whose checks are off says so in main's own strip above the tabs,
  with its press to turn them back on, as every other surface does since
  2026-11-11. It sits outside the board, like the refusal strip.

Left open by the shell, for Brian:


- Spawn a Tendy starts a Tendy under the garden on screen, in any role with
  an agent that no Tendy owns. What it is for is both its name and its
  first prompt.
- A press on a Tendy opens its tab; the choices in Needs you answer in
  place.
- A row's ⋯ menu reads Rename, Role, Grows in, Start over and Archive. Rename
  reuses the station shell's dialog, which still says "session".
- ⌘K and the jump box open the station shell's command palette with Tendies
  and Spawn a Tendy in it. Its foot repeats the title. It carries what main gave
  the station shell's menu on 2026-11-11: what was run before leads as
  Recent and lifts the ranking, a Tendy's exact name lists only that Tendy,
  `>` lists actions only, the closest match's section leads, and an archived
  Tendy is found and restored in place. Its Archive action opens main's
  archive page in a tab of its own, beside ⌘K the second thing that is not
  a board: search, Restore (which opens the Tendy), Delete and Clear all.
- A refused press shows in a strip under the board and leaves by itself, the
  same strip the station shell's boards use.
- Keep is a mark on this screen only. Lock layout applies every proposal on
  the board, kept or not; Drop is the way to refuse one.
- The `garden` starter has a conversation region; `home` and `blank` have
  none, and Home's Tendy is talked to from the board's Tendy.
- Until the person picks Home's Tendy, the board's Tendy on Home lists the
  Tendies to choose one (`evidence/react/react-home-unchosen.png`).
- Home's Tendy is a Tendy with no parent, so it is also a line in Home's
  own sidebar.
- Folders in the sidebar are an idea, not built. Nothing groups gardens
  today except the Tendy that started them.
- A role's colour is its place in the list of roles over the six station
  palettes, so a seventh role repeats the first colour.
- Always running lists every station, on a board that places it. Home no
  longer does; a role in trouble is a line in Home's Needs you instead.
- Where the board's Tendy was carried is kept while the app is open, not
  across restarts.
- The board's Tendy still covers what is under its corner. Carrying it or
  tucking it away is the way out; it does not move by itself.
- An ask stands in Needs you on the asking Tendy's board and on every board
  above it, and beside the thing it asks about when it names one (see "A
  question about a thing on the canvas"). The program's own question is
  still also written in the conversation.
- What a Tendy says on hover is its last status line as its program wrote
  it. A short sentence written for this ("Scouting for missing tests") is
  prompt work, not done.
- The sprite sheets are the quarter-size ones the Rust app already ships
  (`dioxus/crates/tend-app/assets`, 60 by 64 a frame, about 480 KB a
  colour), copied to `packages/gardens/assets` and loaded as module assets.
  They stay out of `packages/renderer/public`, which the phone app and so
  the Linux daemon bundle copy whole. `sprite-poses.ts` holds the frames
  and timings of `bundle/manifest.json`, and a test fails when the two
  drift.
- The floating Tendy is a 60-pixel frame drawn at one and a half times its
  size, so it is soft. The full-size set is 4.7 MB a colour.
- Frame timing was measured on the running page in Chromium and WebKit:
  every moving frame lands 31 to 36 ms after the last. Shimmer on the
  displayed pixels was not measured, and no person has watched it yet.
- The set's README says colour "is an association, not a role". Here a
  Tendy wears its role's colour, as ruled on 2026-11-13.
- A Tendy in the faces view shows its own state. One that is idle while a
  Tendy it started asks shows Quiet; the ask is in Needs you.
- In a narrow column a Tendy's line drops its machine and shortens its name.
  below the name. The row is the kit's. A sidebar uses `gardens` instead.

### A question about a thing on the canvas

Built:

- An ask raised with `sessions.ask` can name what it is about:
  `about: { board, shape, element? }` on one of the asking Tendy's boards.
  The daemon refuses one that names a board, shape or element the Tendy does
  not have, with the same words `sessions.reveal` uses, and keeps nothing.
  Asks saved before this have no `about` and still load.
- The canvas draws the question as a card beside that shape or element and
  keeps it there as the camera moves. The card takes the first of six
  places (right, left, below from either edge, above from either edge) that
  fits inside the canvas with a 16-pixel margin and covers the least of the
  other shapes, 8 pixels from its thing, which wears a thin outline. Its
  options answer it in place. A card whose thing is not on the board on show
  is not drawn, and one whose thing has left the canvas is put away.
- The canvas knows nothing of asks. It takes notes, each a place on a board
  and something to draw there; the garden hands it the ask cards.
- Needs you, on Home and on any board, lists Tend asks beside the program's
  own questions, under the same scope. A card offers its options only when
  the ask holds one question that is no secret; otherwise it says how many
  questions it holds and offers Open. Open on an ask about a thing opens the
  Tendy's tab with its canvas on that board, framed on the thing. The jump is
  the app's own state; nothing is written to the daemon.
- The visual harness has a `canvas-ask` screen.

- While Tend's questions are still being read, Needs you does not say
  nothing waits. When the read fails it says so, with the reason and Retry.

Not built: the Rust app does not draw these cards or list Tend asks in Needs
you; an agent's `sessions.reveal` does not yet aim the garden's canvas; Fit
does not frame the cards; none of it has run on the devbox.

### What other tools taught, 2026-11-13

Brian asked for the dashed borders to go and for lessons from Linear,
Cursor, Excalidraw, T3 Code and Grok Bot, as general practice and not as a
look to copy. Three read-only studies read their code and public writing
(Linear's and Cursor's sites measured in a browser, Excalidraw's, tldraw's
and T3 Code's source). "t3Dots" could not be identified.

Taken, because it was a defect by any of their rules:

- No dashed border anywhere on a panel. A proposed region is said by its
  band alone.
- A card anchored to a shape is placed by rule and kept on screen (tldraw
  keeps its toolbar 8 pixels from the shape and 16 from the edge, and hides
  it when the anchor leaves). Ours was clipped and covered two shapes.
- A folded group shows the most pressing state inside it (T3 Code's folder
  dot), so a fold cannot hide a Tendy that needs the person.
- A strip of short facts reads as one line, not as columns spread across
  the window (Linear: content uses its space).
- One place per fact, in part: Needs you no longer claims "nothing waits"
  while it cannot know.

Found and not taken, each for Brian to rule because it changes something he
ruled or something outside the garden shell:

1. **One ink at three strengths, colour only for one accent and for
   alerts** (Linear has four text colours; Cursor one ink at 100, 60 and 40
   per cent). Role chips in six colours are the main thing against it, and
   role colour is a ruling.
2. **Only working moves; waiting and idle hold still** (T3 Code pulses only
   working, in six steps over two seconds, and pauses what is off screen).
   The poses for every state are a ruling. A middle way: keep the poses and
   pause any that is off screen or in a background window.
3. **Tendies as lines grouped by state** (Cursor: "In progress 1", "Ready
   for review 4", each a glyph, a title, one line of its last result and
   the time). The faces are a ruling; Details already gives the lines.
4. **Answers by digit key, the key as the button's glyph** (T3 Code), in
   place of a tick on every answer and the letters A and B.
5. **The floating Tendy's bubble repeats the Needs you count.** It could
   say only what nothing else on the board says, or be the press that jumps
   to the oldest ask (Grok Bot: one character answers for all).
6. **The canvas chrome is the station product's**: shortcut letters under
   each tool (Excalidraw puts them 10 pixels in a corner, tldraw in the
   tooltip), a dot grid that does not fade with zoom, pure white ink on
   near black in dark (Excalidraw derives about `#ededed` on `#121212`),
   four floating panels with slightly different radius and shadow, and shape
   text at about 9 pixels at 77 per cent zoom. Changing it changes the
   station shell's canvas too.
7. **The composer as one raised surface** with Send turning into Stop while
   a turn runs (T3 Code). It is the shared conversation's.
8. **Times in the row's own face with tabular figures**, not in mono. Taken
   since in the gardens list only.

### Who switches a Tendy's program on a change of role

Built as ruled: the move is never refused for the program, and the role
switches it with the program switch that exists. What that leaves: only a
role made with `defineWorkerStation` switches (all of Brian's that run
agents are), it takes the role's first program and no model, and a role
made any other way takes a conversation whose program its machine may not
have (only a custom program id can be missing; every running role offers
the programs Tend ships). The closing review's view is that the daemon
should own it, as it owned the refusal: compare the Tendy's program with
what a new Tendy in that role would start on, and switch at the move or
when the turn ends. That needs a pending switch in the daemon and is for
Brian to rule.

### The gardens list, 2026-11-13

Brian doubted the list's hierarchy and how it showed the Tendies a garden
started. A first build put a face on every line; on twelve gardens with 36
Tendies he found it "too many Tendies" and "visually overwhelming". His
ruling after that: "The sidebar is just for navigation, not for
information. It should show you an overview so you know just enough to
know where to go next." One face per garden, no role pill, one level deep,
state in the colour of the words.

- **A line per garden: its face, its name, and under the name its own
  words**, the last thing its Tendy said about the work. The face is in
  the pose of the most pressing thing in the garden, with a dot: amber
  when something waits on you, green and pulsing when something works,
  none and faded when all rests.
- **What waits on you comes first, then what works, then what rests**,
  among gardens and inside each. A garden with a question inside says the
  question itself in amber while it is folded, and counts them when more
  than one waits.
- **Inside an open garden, one line per Tendy it started, and nothing
  deeper.** The line is that Tendy's own words, not its name: amber when
  it or something it started waits on you, dark when working, grey when
  resting. A Tendy that has said nothing is listed by its name. The name
  and the role are in the line's tip.
- **A garden stands open unasked only where something inside waits on you
  or where you were last.** What the person folds or unfolds stays so
  across redraws and tabs, until the app restarts.
- **The garden you were last in is marked** while its tab is open, on its
  line or on the line that holds it.
- **The list is one stop for the Tab key.** Up and Down walk the lines,
  Right unfolds then steps in, Left steps out then folds, Home and End
  jump, Enter opens.
- **The heading counts gardens.** Below 168 pixels a line drops its age.
- **A line offers what can be done to its Tendy** where its age stands,
  when the line is hovered or holds the focus: Rename, Role, Grows in,
  Start over, Archive. This was only in the Tendies widget, which Home no
  longer places.
- **A role in trouble is the first line of Home's Needs you**, with the
  role's name and its words in amber, and is counted in the heading. This
  is the one thing the Always running bar said that was worth reading
  (Pantry: disk 94%, new leases paused). A Tendy's own board does not list
  it. The line has no press: nothing opens a role yet.

Measured on the same twelve gardens: twelve faces, one a garden, and the
list fits a 900 pixel window where the first build scrolled.

**Who says what stands under a garden** was debated on 13 November: Home's
list handing part of each line to its garden, against Home reading what it
already holds. Both sides ended on the same ground. What is built is the
part they agree on: Home draws every line from each Tendy's own words and
state, and owns the type, the order and the colour. What is not built is
the one door they still dispute, a short list a garden's role writes for
things that are not Tendies (Reviews: the pull request that was approved
has no reviewer running, so no Tendy holds its line). Open for that door:
whether its items replace the garden's Tendies or join them, what a press
on one opens, whether a garden may claim amber without a real ask, and
who writes a lead's items.

Not built: folds do not survive a restart, a finished Tendy has no look of
its own because a row has only three states, a status line written for
this purpose is prompt work, and the kit's sidebar row keeps its old shape
for the station shell.

### What a Tendy is called, 2026-11-13

Brian found the word pairs (tidal-wren) hard to tell apart and wrong for
the character. Ruled: one plant word, and a second plant word once every
single one is taken. Later the same day: names are capitalised.

- The daemon calls a new Tendy by **one plant word, written as a name**
  (Clover, Sorrel, Yarrow) from a list of 264, picked from its id so every
  machine agrees.
  The list leaves out the role colours (sage, rose, teal) and words that
  mean something in code (elm, mint, squash, root).
- A name is still never given twice, the archive included. When all 264
  are taken a new Tendy gets **two different plant words with a space
  between them** (Moss Tayberry; Brian: the hyphen "makes it feel
  internal"), and a number only after every pair is taken too. A name is
  taken whatever case it is held in, and whether a space or a hyphen joins
  its words.
- Tendies that already have a word pair keep it, in lowercase.
- A name is **found however it is typed**, in any case and with a space
  or a hyphen between two words: a tool reference, `@` in the composer, a
  relay's `said`, the Rust lookups. `callsignKey` in
  `packages/protocol/src/callsign-words.ts` is the one comparison. A
  chat chip is the exception: it is drawn only where the name is written
  as the name, so "Clover" is the Tendy and "a field of clover" stays
  words. Where two capitalised words stand together the chip takes the
  longest name a Tendy holds.
- A name with a space is one name to everything that reads names in text:
  an agent forwarded from another machine keeps it, Safety finds a session
  by it, and a saved decision that names Moss Tayberry covers neither a
  Tendy called Moss nor one called Tayberry.
- A one-word name has no hyphen to find it by, so the two places that
  found names in text by their shape changed. The chat's chips look each
  word up among the sessions the board knows. The PR station's
  check of a saved decision reads any word from the list as a session's
  name, whoever holds that session, in any case, so a decision that names Clover never
  covers Sorrel's request. The cost: a decision that uses a plant word
  for something else (ginger, garlic) reads as naming a session and
  covers no one but a session of that name.
- The list has one owner, `packages/protocol/src/callsign-words.ts`,
  which the daemon mints from and the SDK exports as `CALLSIGN_WORDS`.
- The Rust copy of the name maker is changed with it and its contract
  test pins the same names for the same ids.

The garden list shows a Tendy's display name, which its station or the
person gives it; the screenshots use plant words for those. In the running
app a Worker's display name is still "worker:slot · goal". Brian ruled
that out of this change.

## Next for a region an agent draws

Taken from how T3 Code shows agent-made pages (read from its installed build,
2026-11-12). Brian ruled these three in:

- **A check before it shows.** An agent drawing a region gets back a picture
  of it, its measured height and the console, at the region's real width and
  in both appearances, before the person sees it. Tend renders it in its own
  webview.
- **Re-theming by message.** A drawn region is handed the app's tokens once
  and told when they change, so it follows light and dark without being
  drawn again.
- **A result that says it is already shown.** What the drawing tool answers
  tells the agent the person can see the region and not to describe it.

Not taken: tokens with no element defaults. T3 leaves tables, buttons and
headings at browser defaults; a drawn region here gets the kit's.

## In this folder

- [`comparison.md`](comparison.md): the cold design held against the real app,
  screen by screen, with what to keep from each and the questions left open.
- [`design/gardens.html`](design/gardens.html): the garden screens redrawn on
  the real shell, tokens, type and Tendy sprites. Open it from a server at the
  repo root (`python3 -m http.server`), since it loads the app's fonts and the
  sprite atlases by relative path.
- [`modules.md`](modules.md): the modules of the garden area, what each owns,
  the Tendy store's contract and the order they were built in.
- [`rebuild.md`](rebuild.md): the plan for Tend with no station in it: the
  fresh folder, its acceptance run, what is kept and from where, and the
  order of work.
- `evidence/`: screenshots of the real app from the visual harness;
  `evidence/live/` is the garden shell on a real daemon.

![The four garden screens](design/gardens.png)
