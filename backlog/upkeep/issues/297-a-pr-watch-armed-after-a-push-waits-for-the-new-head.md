# UPK-297 — A PR watch armed after a push waits for the new head and never fires for the one before it

ID: UPK-297
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-416 (report 166). The PRs lead force-pushed #3997, then armed `watchPrs` requiring `ci-green-at-head` and `bot-approved-at-head`. Each time, the watch fired within minutes for the head before the push ("#3997 at e09ef0d" after pushing b3f0259), whose CI and bot review were green, while GitHub's head was already the new SHA with CI not yet run. It happened three times on 2026-10-30. The lead then acts on a readiness that doesn't hold, such as enabling auto-merge.

`prMatches` (`examples/stations/brian/lib/monitor-kinds.ts`) evaluated the station's last read of each PR. A newly armed watch had empty `firedHeads`, so its first pass matched whatever head the station last read, which right after a push was still the old green one. `new-head` was `() => true`, so it did not guard this either.

## What

- Arming reads each named PR's current head live from GitHub in one batched GraphQL read (`prReads.heads`). The watch records it as `armedHeads`. When the station's last-read head differs, that head is recorded in `staleHeads`.
- `prMatches` never fires for a stale head. `new-head` holds for a head other than the armed one.
- When the live read fails, the watch is still armed: the last-read head counts as seen (`staleHeads`), and the arming answer carries a `warning` saying so. `prs: ["open"]` records the last-read heads as seen.
- `watchPrs` moved out of the shared lead monitor actions into `leadWatchPrs`, which takes the heads reader. Only the PRs station serves it. The lead guidance and the `require` description say what `new-head` and `["open"]` now mean.
- Watches saved before this change load with empty `armedHeads` and `staleHeads`.

Tests: `lib/monitor-kinds.test.ts` (armed at B while A is read never matches A, then matches B green; `new-head` armed at B; a live-read failure; `["open"]`), `lib/session-monitors.test.ts` (failure warning; heads survive a reopen), `stations/prs/lead-watch.test.ts` (the PRs station's `watchPrs` with an injected GitHub runner records armed and stale heads, sends no mail for the old head, and mails once the new head is read green), `stations/prs/reads.test.ts` (one batched heads read).

## Comments

Landed in the commit carrying `Upkeep: R-416 · UPK-297`. Station code only (reload).
