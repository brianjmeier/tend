# Gardens

Status: needs-triage. Nothing here is built. The hierarchy inversion does not
start until Brian has read [`comparison.md`](comparison.md).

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
| Board | The surface of one Tendy. Every Tendy has one. |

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

## In this folder

- [`comparison.md`](comparison.md): the cold design held against the real app,
  screen by screen, with what to keep from each and the questions left open.
- [`design/gardens.html`](design/gardens.html): the garden screens redrawn on
  the real shell, tokens, type and Tendy sprites. Open it from a server at the
  repo root (`python3 -m http.server`), since it loads the app's fonts and the
  sprite atlases by relative path.
- `evidence/`: screenshots of the real app from the visual harness.

![The four garden screens](design/gardens.png)
