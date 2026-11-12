# Garden modules

The restructure of the garden area, run the way the Rust rewrite was: the
modules are decided here, built in parallel by owners who never edit another
owner's files, wired by one integrator, then argued over in a debate. Behaviour
stays the same; `README.md` in this folder is the model.

## Rules for every owner

- Edit only the files your card names. A change you need in another owner's
  file is a contract request in your hand-back, never an edit.
- Tests come first. A slice marked "tests unedited" passes with every existing
  test file untouched; a test that has to change is a finding to hand back,
  not something to fix quietly.
- Where a test does have to change, it moves onto a shared factory and reads
  through the module's interface, so the same change never touches it again
  (`test-audit`, `test-writing`, `tdd-refactor`).
- No explanatory comments, no nested ternaries, no `continue`, no optional
  field with a default, IO injected. Never commit; the integrator commits.
- Gates: `bun run check-types`, `bun run check-deps`, the focused suites of the
  files you changed. The integrator runs `bun run test` and the acceptance lane.

## What each module owns

| Module | Owns | Lives in | Depends on |
|---|---|---|---|
| **Tendies** | Which Tendies exist, the role that holds each, and the tree staying whole when one leaves | `apps/daemon/src/state/tendies.ts` | the saved document's shape, nothing else |
| **Saved document** | The shape on disk: types, decoder, split parts, ladder, and the projection onto the wire | `apps/daemon/src/state/state-document*.ts` | Tendies (projection only, after the flatten) |
| **Placement** | Where a Tendy may sit, and which role holds it | `packages/protocol/src/garden-tree.ts` | nothing |
| **Board** | A board as data and a proposal's life: propose, drop, discard, lock | `packages/protocol/src/garden-board.ts` over `garden-template.ts` | nothing |
| **Gardens** | The garden verbs and who may use them, and the one write that starts a Tendy in a garden | `apps/daemon/src/gardens/gardens.ts` | Tendies, Placement, Board, a `commit`/`read` port, clock, id source, source catalogue, `elsewhere` |
| **Client snapshot** | What the client knows of the wire; garden fields are always there | `packages/protocol/src/client.ts`, Home's wire shape in `garden-home.ts` | the wire types |
| **Garden** | The tree a snapshot holds, as the UI reads it | `packages/gardens/src/garden.ts` | Client snapshot, Placement |
| **Board views** | What a tab draws, from a Garden and the time | `packages/gardens/src/views.ts` | Garden, Board |
| **Garden shell** | Drawing tabs, a board and its regions; no listener on the browser of its own | `packages/gardens/src/{shell,board,regions,tabs,sprite}.tsx` | Board views |
| **Garden app** | The one root: client to Garden to shell, ⌘K, dialogs, what a press does | `packages/renderer/src/app/GardenApp.tsx` and its two neighbours | client port, Garden, Garden shell |

Only **Tendies** and **Saved document** may know how Tendies are laid out in
the saved document. Everything else asks Tendies.

Placement and Board are rules both sides ask: the daemon to decide, the app to
offer only what the daemon would accept. Neither side spells a rule again.

## What the debate settled

Two reviewers argued whether the modules are separate and whether there are
too many. They agreed the count is right and no two should merge. What they
found was rules sitting in the wrong file, each fixed in the branch:

- Home's wire shape sat in the placement file; it has its own file now.
- The app re-spelled where a Tendy may sit; it asks Placement.
- "Which role holds this Tendy" was spelled twice; it is the tree's answer.
- Starting a Tendy was written twice in the hosts; it is one Gardens write.

Kept apart on purpose: who places a Tendy and who proposes a board change are
two types, because only a proposer is saved and only a placer can be a fork.

## Tendies: the contract

Pure functions over a document. A held Tendy keeps today's field names so the
callers barely change; naming is a closing pass.

```ts
export type Held = { readonly stationId: string; readonly session: SessionRecord }

tendyIn(document, id): Held | undefined          // on the board, not archived
tendiesIn(document): readonly Held[]             // every Tendy on the board, in saved order
tendiesOfRole(document, stationId): readonly SessionRecord[]
everyTendy(document): readonly SessionRecord[]   // on the board, then archived

withTendy(document, id, change): document        // the same document when nothing changed
withEachTendy(document, change): document        // change(session, stationId); same rule
withTendyAdded(document, stationId, session): document   // last in its role
withoutTendy(document, id): document             // its children take its parent; Home's Tendy is cleared if it was the one
withRole(document, id, stationId, arriving): document       // last in its new role
withRoleOfAll(document, from, to, arriving): document       // in order, after the Tendies already there
```

Laws, each a test in `tendies.test.ts` and each true for any saved layout:

1. Order within a role is the order Tendies arrived in it; a role change
   arrives last.
2. A write that changes nothing returns the document it was given.
3. Removing a Tendy never leaves a child naming it, nor Home naming it.
4. A Tendy is found under exactly one role.
5. A write to a missing Tendy, or into a role with no station record, changes
   nothing.

## Order of work

| Step | What | Owners in parallel | Tests |
|---|---|---|---|
| 0 | Tendies and its laws; the shared wire factory and the client fields made required | `K1` Tendies; `K5` client snapshot | new tests first |
| 1 | Every daemon reader and writer asks Tendies | `K2` session host; `K3` conversations and the rest of sessions; `K4` stations, bootstrap, state, machines | unedited |
| 2 | Gardens on Tendies with its board maths moved to Board; Garden split from Board views, never null; ⌘K owned by the app | `K6` gardens daemon; `K7` garden UI | unedited, bar the ones that reached past an interface |
| 3 | Debate: are the modules separate, and are there too many | two debaters | none |
| 4 | Daemon tests describe a document through one factory and read through Tendies; a type check with nested sessions removed in memory says when a file is done | `T1`–`T7` by test folder | tests only, same pass counts |
| 5 | Tendies stored as a flat list, each naming its role: ladder rung, decoder, split parts, projection | `K8` saved document | unedited, bar the raw-shape tests |
| 6 | Closing passes: simplify, exports only tests use, names | integrator | unedited |

The integrator owns the roots (`session-host.ts` construction of Gardens,
`daemon-sidecar.ts`, `apps/desktop/src/main.tsx`, the visual harness), the
contracts above, and every commit.
