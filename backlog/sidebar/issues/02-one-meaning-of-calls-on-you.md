ID: SIDE-02
Status: needs-triage
Type: improvement
Created: 2026-12-09
Project: sidebar
Spec: [The sidebar](../spec.md)

# One meaning of "calls on you", read by the leaf, the T key, notifications and Home's Needs you

**Why**: Tend has two answers to "does this Tendy need the person". The row state `needs` comes from `waitingOnYou` plus the asks of the Tendy and its helpers (`packages/view/src/fill.ts`). `needsUnder` and `waitersIn` (`apps/app/src/descriptions/live.tsx`) count every open ask in the subtree, assumption asks included, plus calls Safety refused. The T key, the sidebar's leaf (SIDE-01 reads `callingRows`, built on `waitersIn`) and Home's Needs you each read one of them, so a row can say "nothing" while T jumps to it. The Backyard (GDN-01) needs one place to say "this garden never calls on you"; with two meanings it would have to say it twice.

**What**:

- One predicate in `packages/view`, `callsOnYou`, owns the answer.
- Row state, `needsUnder`, `waitsOnYou`, `waitersIn`, the NeedsYou region and AskNotices all read it. Nothing else decides.
- Ruled once, there: whether an assumption ask counts, and whether `stoppedByDaemon` (only the person can Continue) counts.
- `WaitingCount` ("2 waiting", calls held on a link) is renamed so "waiting" means one thing on a row.

**How**: slice 1 of the Backyard design ([gardens/backyard.md](../../gardens/backyard.md), section 6). Behaviour is unchanged on landing: everything that calls on you today still does.

**How it is proved**: the existing tests, plus one where an assumption ask makes the row state, the leaf and the T key agree.
