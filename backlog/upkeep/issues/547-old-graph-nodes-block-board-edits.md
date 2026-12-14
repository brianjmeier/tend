# UPK-547 — A board whose kept description holds an old Graph node can still take notes and erases

ID: UPK-547
Status: done
Landed: c0e2b6ecd8
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

On 0.1.78, a garden description held a Graph node in a shape that no longer reads. Every `board.note` and `board.erase` was then refused, including the erase of the broken note itself. The Tendy could neither add to its board nor remove what broke it, so the board stayed stuck until someone edited its data by hand.

0.1.78 carries neither d3ef9c4974 nor 87852fcf96, the descriptions work that folds what does not draw and tells a Tendy what to write again. Checked on main at d32128596d: still broken. 87852fcf96 only tells the Tendy at start. Its repair is a `board.describe` that rewrites the node, and a Tendy that tries a note or an erase first still hits the refusal.

## How it is proved

A description that no longer reads never blocks a write that does not depend on it. An erase of the part that does not read always succeeds. Regression with a fixture description holding an old-shape Graph node: `board.note` adds a note, `board.erase` removes the broken node, and the board then reads whole. Fixture data only.

## Reports

Devbox, 1 filing. Last revision, report key prefix and build for each group

- 180 `266a4d81a9cc` (0.1.78)

## Comments

14 December 2026. Filed from Codex's intake through revision 181. The descriptions and Graph lane is asked whether main already covers this and whether it owns the fix. 

14 December 2026, later. The descriptions and Graph lane read the cause on main. `merged` in `packages/kit/src/merge.ts` runs `refusedIn` on the whole merged description, not only on what the write sends. `board.note` therefore fails, and so does any `board.describe` that leaves the node in place. `board.erase` runs `eraser` in `packages/tend/src/erase.ts`, then `unnoteStatements` and `describedBy` in `packages/tend/src/describe.ts`, then `merged`. It is refused unless the Graph is one of the erased note's own helpers, so a Graph kept under another name, or in another note, also blocks the erase. No test writes or erases over a description that is already broken. `fix/ask-skip-and-own-answer` does not touch this.

The fix that lane proposes is at the root, in `merged`: refuse only problems the write adds. A write that leaves an old breakage untouched, or removes it, is kept, and the breakage is still named in the answer. Its tests: `board.note`, and `board.erase` of the broken note and of another note, all over a five-field Graph. That lane offered to take it after ask-skip.

14 December 2026, later. Reserved to Codex's private Upkeep lane, which takes it now. The descriptions and Graph lane has stood down.

14 December 2026. Landed in c0e2b6ecd8. A write is refused only for problems it adds. Each old part that does not read is matched to its own properties before problems are grouped, so a new copy or a new invalid replacement is still refused. A note or erase that leaves an old Graph node alone goes through, and its answer names the parts that still need repair. Erasing a broken note removes every reference to it and keeps labels as written. Proof in `packages/kit/src/merge.test.ts` and `apps/daemon/src/descriptions/unread.test.ts`: two old Graph notes on a fixture board, unrelated notes added and erased, and the broken note erased.
