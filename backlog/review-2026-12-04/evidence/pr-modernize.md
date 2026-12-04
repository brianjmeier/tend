# Modernize assessment: PRs #557 and #550 (read-only, 2026-12-04)

## #557 "a spawn can fork a conversation, and a Worker its own sub-Worker" — CLOSE

The goal is already on main as `garden.fork`, built the gardens way. Landing this would bring back the station model and give Tend a second fork mechanism.

**Observed**
- Draft, open. Author brianjmeier. Head `407d960f`, base `35817a9b` (an ancestor of `backup/main-before-gardens`). 1 commit, 19 files, +516/-22. No reviews and no comments. CI never ran (billing).
- Goal: a delegated sub-Worker starts as a fork of its delegator's transcript, so its first request is served from the delegator's prompt cache (SPEND-12, about $0.53 per review).
- Every path it touches is gone from main: `examples/stations/*`, `apps/daemon/src/conversations`, `apps/daemon/src/sessions`, `packages/tend/src/{pi-transport,handle}.ts`, `tests/acceptance/agents/fake-pi.ts`. SPEND-12 is not on main either.
- Main has `garden.fork` and `garden.forkedFrom` (`toolkits/garden/index.ts:94-107`), the glossary word "fork" (`toolkits/garden/words.ts:70`), the daemon side `apps/daemon/src/tendies/forks.ts` and `startForked` (`tendies/index.ts:894`), and the program capability `can.fork` with `resume.kind: "fork"` (`packages/programs/src/index.ts:16,134`, enforced in `contract.ts:237`).
- AFTER-03 is `done`. Its Ref names this branch ("an old branch has a start"). The 28 Nov ruling: "the primitive is Tend's (starting a Tendy as a fork of its starter); 'one Builder per ticket' is a skill of his set-up". The fork uses the program's own fork (Pi `--fork`, Claude Code `--resume --fork-session`), not a transcript copied by Tend. AFTER-216 (in-review) covers showing the starter's history.

**Judgment**
- The PR's design is overruled by main. It copies the transcript per transport (`transcript.forked`) where main uses the program's native fork. It puts `delegate({fork:true})` and `retry` refusals in station code that no longer exists. It shares the delegator's checkout, while main forks into the new Tendy's own folder.
- Two ideas are not clearly on main. Treat each as a possible new ticket, not a rework of this PR:
  1. A fork made mid-turn. Main waits for the starter's turn to end.
  2. Making the reviewer's security pass a fork, for cache cost. Per the ruling, that belongs in a role or skill of his set-up.

**Not verified**
- Whether main's native fork actually gets the cache hits the PR measured: same folder or skill path versus a different one. The PR measured 0% cache read when the skill-folder path differed, and main forks into another folder.

## #550 "mobile remote access through one sealed door, bounded admission and owner truth" — CLOSE

It was built on the old app. Main rebuilt the phone under different rulings, and it already has the sealed-only line and the bounded door. The multi-peer "owner truth" half is the path that decision F1 deliberately left behind.

**Observed**
- Open, not a draft. Author brianjmeier. Head `a4500423`, base `34ffcd3b` (an ancestor of the backup branch). 123 commits, 279 files, +12,772/-17,042. No reviews or comments; the promised reviewer findings were never posted. Last updated 2026-10-15.
- Most of its files are under paths gone from main: `apps/mobile`, `packages/renderer`, `native/tend-shell`, `apps/cli`, `docs/decisions.md`, `docs/architecture.md`. It also leans on the old `apps/daemon` and `apps/relay`.
- Main has its own phone path, specified 23 Nov in `backlog/phone/spec.md` and `plan.md`: `apps/relay`, `apps/phone`, `apps/daemon/src/phone/{door,link,devices,told}.ts`, and `tests/phone/through-the-relay.test.ts`. Ticket status: PHN-01 done, PHN-02 to 04 needs-info, PHN-05 ready-for-human.
- Already on main:
  - Sealed-only line: `relay-reads-nothing.test.ts`, `hostile-relay.test.ts`.
  - Bounded admission: `DOOR_REQUESTS = 16` (`packages/protocol/src/phone.ts:11`), `BUSY_CODE`/`tooMuchAtOnce` (`door.ts:20,216,239`), relay bounds per F13.
  - Per-daemon revoke: `devices.ts:152`.
- `decisions-2026-11-23.md` F1: "The phone talks to one daemon … [not] every machine at once, the old way … about 6,000 lines and most of the phone's regressions." F3 sets a relay of its own (`tend-gardens-door`). `rules.md` says "we do not couple to Cloudflare". The PR's cutover floor names alpha.93, and its runbook targets `tend-door`.

**Judgment**
- Landing it would restore the multi-machine phone fan-out that F1 rejected. It would also bring a second relay and door.
- One thing may still be missing: the client's busy retry (one shared pass at 250 ms, 1 s, 4 s). I found no busy handling in `packages/client/src` or `apps/app/src`. If wanted, it belongs as a small ticket against `packages/client`'s relay adapter, ported on purpose from this branch.

**Not verified**
- I did not diff #550 commit by commit against main's phone code. The busy-retry gap comes from a grep only. I did not check the iOS `tauri://localhost` origin allowance on main.
