# UPK-212 — A large PRs ledger no longer saturates the daemon's main thread

ID: UPK-212
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-312 (report 180). The devbox daemon's main JS thread ran near 100%, so the Mac's channel requests timed out (124 in one hour, most of them `boards.present`) and a PRs loop pass ran past its 10-minute cap. The PRs state was 3.7 MB. Its rules-engine ledger had never been pruned and held 3,257 assignments and 5,752 receipts.

A CPU profile on a fixture of that shape (300 PRs, 3,300 settled assignments) named the hot paths:

- `standingOf` and `receiptsOn` in `stations/prs/policy.ts`, and `evaluateObligations` in `lib/rules-engine/ledger.ts`. For every PR and every lane they scanned the whole ledger, called `generationOf` once per entry, and copied a per-PR sub-ledger. One board present took 1.1 to 2.6 s.
- `encodeState` in `lib/lanes/memory.ts`. Every commit re-stringified the whole state, pretty-printed.

## What

- The rules engine groups assignments and receipts by route once per ledger revision (`onRoute`, cached in a WeakMap keyed by the immutable arrays). Policy, evaluation and `standingAt` read only their own route. `standingOf` no longer copies a sub-ledger.
- `encodeState` caches the text of each memory, assignment and receipt by object identity, so a write re-serializes only what changed. The output is byte-identical to the old `JSON.stringify(…, null, 2)`.
- The daemon runs a main-thread watch (`apps/daemon/src/runtime/main-thread-watch.ts`). A 250 ms beat that comes more than a second late logs `[tend] the main thread was blocked for N ms while <operations> ran.`, naming each RPC and loop pass that ran during the block.
- Board present reads the store's current state and never waits on a pass, so a pass no longer delays it once the scans are gone. No explicit yield was added: the pass already awaits real IO between items.

Tests: `stations/prs/large-state.test.ts` (a pass under 5 s, a board present during it under 1 s; present took 2.58 s and failed before the fix); `lib/lanes/memory.test.ts` "writing a large state" (byte-identical encoding after partial changes); `apps/daemon/src/runtime/main-thread-watch.test.ts` (injected clock). `stations/prs/properties.test.ts` now asserts that a board enumerates one ledger once, where it used to be four times per PR.

## Comments

- Landed in the commit that carries this ticket. Size: install (daemon watch). The station code calls no new daemon procedure.
- Still open: the ledger grows forever (closed PRs keep their routes). Pruning it is a later step.
