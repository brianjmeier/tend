ID: TURN-8
Status: backlog
Landed:
Type: bug
Created: 2026-12-25
Project: turns

# A stalled Tendy's row says who was told only when they were

**Why**: A stalled Tendy's row says that its starter was told. When it
stalls on its result after its starter has ended, nobody is told, but once
that starter is restored the row says it was. `missedOf` in
`apps/daemon/src/tendies/index.ts` reads the kept word for a toolkit's work
and not for a result.

**What**:

- The row goes by what was kept when the letter went out, for every kind of
  stall.

**How to verify**:

- A Tendy stalls after its starter ended, then the starter is restored: the
  row doesn't say it was told, and the person's card stays.
