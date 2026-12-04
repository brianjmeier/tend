ID: REV-22
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Properties for the pure helpers that today have only examples

**Why**: several pure functions are tested by a handful of hand-picked cases, where a seeded property test (`seededRandom` in `packages/world/src/fake.ts:382`, the `drawing` helper of `apps/daemon/src/models/routing.oracle.test.ts`) would cover the space in milliseconds:
- **Data lines** (`packages/protocol/src/data-line.ts:41-112`): for any documents P and N, applying the line between them to P gives N, and the line from N to itself is empty; then, with subscribers and pulses interleaved (`apps/daemon/src/serve/data-lines.ts`), each client's document equals the daemon's at its last sequence. Today 7 edits are checked (`data-line.test.ts:69`).
- **Transcript reader** (`apps/daemon/src/turns/transcript.ts:86`, `:114-135`): for any content (multibyte characters, a torn last line) and any chunk size, `openedAfter` answers what a whole-file read does; `segmentOf` never splits a character and its segments rejoin to the text. This turns the fix `59eb86c` into a property.
- **Seal** (`packages/protocol/src/seal.ts:119-133`, `:227`; `phone.ts:222`): `open(seal(p)) = p` up to `SEAL_FRAME_BOUND`; the sealed length depends on `|p|` alone, grows with it, and stays within `ROUTE_FRAME_BOUND`; `linePieces` rejoined equals the bytes.
- **Description merge** (`packages/kit/src/merge.ts:27`): merging the same statements twice equals once; resending a whole valid description gives it back; two merges in a row equal one of the second over the first.
- **Small helpers**: `trimmedToBounds` (`apps/daemon/src/runtime/calls.ts:53`) is idempotent, keeps each Tendy's newest calls and stays in bounds; `releaseVersion` (`apps/channel/src/pins.ts:28`) is newer than what was published and idempotent at a release commit; `pinnedIn(pin, repinned(pin, t, v)) = v`; `claim` (`toolkits/pr/claims.ts:26`) gives at most one holder an unexpired lease.

**What**: one property test file beside each module, each under 2 s, seeded so a failure prints its case and becomes a fixed example. The store keys' `stores.properties.test.ts` is the pattern.

**How it is proved**: the tests exist and pass; each is shown to fail on a deliberately broken variant of its function before it is kept.

**Ref**: [Verification, items 7, 8, 9, 11 and 15](../evidence/verification-opportunities.md).

## Comments
