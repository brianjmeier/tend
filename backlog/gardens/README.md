# Gardens

Status: needs-triage. Nothing here is built. Brian has read
[`comparison.md`](comparison.md) and answered its questions.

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
| Garden | Where work happens. Wider than a project: a reviewers garden and a scratch garden are gardens too. |
| Tendy | The creature. Every agent is one, and it clones itself to do work. |
| Role | What a Tendy is doing. The word the app uses. |
| Scarf | How a role looks on a Tendy. Never a word the person has to learn. |
| Board | How you see a garden. Not a separate concept from the garden. |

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
- Forking a Tendy mid-conversation is a later idea.

## Rulings after the comparison, 2026-11-11

- A garden is a Tend core container.
- Home is a garden, the root. Every garden grows inside another.
- There is no UI outside a garden's board. No sidebar. Settings may sit
  outside; ideally nothing does.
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

## In this folder

- [`comparison.md`](comparison.md): the cold design held against the real app,
  screen by screen, with what to keep from each and the questions left open.
- [`design/gardens.html`](design/gardens.html): the garden screens redrawn on
  the real shell, tokens, type and Tendy sprites. Open it from a server at the
  repo root (`python3 -m http.server`), since it loads the app's fonts and the
  sprite atlases by relative path.
- `evidence/`: screenshots of the real app from the visual harness.

![The four garden screens](design/gardens.png)
