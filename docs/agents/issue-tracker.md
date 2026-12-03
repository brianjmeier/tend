# Issue tracker: Local Markdown

Issues and specs (you may know a spec as a PRD) for Tend live as markdown files under `backlog/`, committed to the repo. Chosen by Brian 2026-07-31: local ticket management, no external tracker. `backlog/README.md` is the index; `.scratch/<effort>/` holds working evidence and wayfinder maps, never the canonical ticket.

## Conventions

- One feature per directory: `backlog/<feature-slug>/`
- The spec is `backlog/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `backlog/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` — never a single combined tickets file
- Each ticket opens with `ID:`, `Status:`, `Type:`, `Created:`, `Project:` and optional `Status was:` / `Landed:` / `Priority:` / `Blocked by:` / `Spec:` lines; triage state is the `Status:` line, one of the seven words in `triage-labels.md` and nothing else. `Status was:` sits directly under `Status:` and keeps what the line said before it was one of the seven. `Project:` names the feature or garden that owns the ticket (`Project: upkeep` for the Upkeep garden's backlog). `Landed:` names the commit on main that closed a `done` ticket.
- Closing a ticket, in one commit that follows the fix in the same push: `Status: done`, a `Landed: <commit>` line under the header naming the commit on main, the result under `Comments`, and the row in `backlog/README.md` brought level (see `landing.md`).
- Every ticket is linked from the feature table in `backlog/README.md`; a new ticket file without an index row is not filed.
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under `backlog/<feature-slug>/issues/` (creating the directory if needed) and add its row to `backlog/README.md`.

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` — the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a station pointer (gist + link) to the map's Decisions-so-far in `map.md`.
