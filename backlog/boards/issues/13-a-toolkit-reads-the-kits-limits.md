ID: BOARD-13
Status: backlog
Landed:
Type: task
Created: 2026-12-30
Project: boards

# A toolkit reads the kit's limits instead of copying them

**Why**: `toolkits/pr/schema-picture.ts` keeps its own copy of how many boxes,
relations, notes and words a drawing holds, as a toolkit cannot import the
kit. A test fails when the kit lowers one of them. Nothing notices when the
kit raises one, and a card would then leave out tables that fit.

**What**:

- The limits of a `Diagram` and the words of `Policies` live where the kit and
  the SDK both read them, as `NAME_WORDS` does in `packages/protocol`.
- `tend` offers them to toolkits, and `schema-picture.ts` and
  `schema-diff.ts` drop their copies.

**How to verify**:

- Raise a limit in its one place, and see a migration that was over it draw
  the rest.
- `bun run check deps` passes, and the SDK's signature records the new names.
