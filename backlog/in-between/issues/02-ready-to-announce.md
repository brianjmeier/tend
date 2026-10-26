ID: IB-02
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# The PRs station knows which PRs are ready to announce

**Why**: The herald's monitor re-reads GitHub every 14 minutes for facts the PRs station already holds (`prs/store.ts:151-153`), keeps "announced at this head" in a state file outside Tend because monitor data is capped at 4 KiB (`lib/monitor-runtime.ts:33`), and re-announced everything whenever its check changed.

**What**: A rule on PR facts: open, not draft, based on `main`, CI green, no conflicts, in a watched project, and either never announced or a human review older than the head. Each PR that holds owes `announce:<head>`; a receipt with that id means it was posted. The PRs page shows a "ready to announce" plate on each such PR. Nothing posts in this ticket.

**How**: Rules in `prs/rules.ts` beside `isOpen`, `isCiGreenToQueue` and `isOnMain`; obligations in `prs/policy.ts` the way `NUDGE_OWED` and `REREQUEST_OWED` do it (`:64-68`). Watched projects come from a PRs settings file (IB-Q3); the PR row already knows its project (`prs/page.ts:49`). "Human review older than the head" uses the reviews the store reads, with the bot list from settings. Seed receipts from the herald's `herald-monitor-state.json` once so the first day announces nothing twice.

**Ref**: dev-brian `/tmp/herald/check5.ts` (the predicate); `herald-notes.md` ("Re-review judgment", "Ready also requires mergeable"); `examples/stations/brian/stations/prs/rules.ts:54-87`, `policy.ts:64-68`

**Now**: A plate Brian can compare with the herald's posts for a day.

**Toward Tendy**: The herald's predicate lives in the PR scarf's code, and its state is station state.

## Comments
