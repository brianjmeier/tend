# UPK-241 — A Worker that comes back gets its actions again, a Worker that never reports is briefed twice, and a re-brief names the head just read

ID: UPK-241
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-345 (report 141). rosy-fox, the PRs fixer of #3997 on dev-brian (alpha.189), had no `actions.prs.*` and could not file a report. The station re-sent the same brief three times, each naming head ebfdd18 while GitHub was at 0d1248087.

What dev-brian showed:

- The cause was not the catalogue (R-337) and not `tool_code` (R-340). The daemon log says `the session "sess-0a51c05b-f903" in "prs" lists none of its station's actions (163 declared); it was granted none of them` at 19:13Z and again at 21:27Z. Its `declared:` grant from the PRs station was `revoked`.
- The station declared no scopes for it. `capabilitiesFor` (`examples/stations/brian/lib/worker-delegation.ts`) answers `[]` for an archived roster entry, and the entry was `departed: true, archived: true` with no `endedAt`. While the session was briefly off the board, `archiveVanished` archived it. The session then came back and kept working, but `reconciledEntries` returns archived entries unchanged, and the only restore path (`noteEnded` in `worker-lifecycle.ts`) needed `endedAt` and `idleClones: "reclaim"`. So the entry stayed archived and grantless.
- Re-briefs: `#3997`'s memory had `failures.fix = { count: 4, why: "quit without reporting", at: ebfdd18 }`. The lane retried a silent session up to `MAX_ATTEMPTS` (4).
- Stale head: the fixer's session was `offBoard` with a running binding, so it was "resumable". `tickLane` resumed it (restore plus brief) from the cached facts, with no GitHub read behind the roster change. GitHub reads were failing then (`gh … invalid UTF-8` at 21:16Z).

## What

- `worker-lifecycle.ts`: `restoreReturned` runs on every reconcile. An archived entry whose session is on the board and not exited is restored when it had ended (as before), or when it was archived as vanished (`departed`) and its session is alive again. `markRestored` also clears `departed`. A deliberate archive never sets `departed`, so a session still on the board just after its archive stays archived. The next tools listing re-runs the station's `sessionCapabilities`, the grant is minted again, and the changed tool surface sends `list_changed` (the daemon path from UPK-230).
- `lib/lanes/memory.ts`: a failure that is a never-reported brief (`quit without reporting` or `its turn ended with nothing changed`, with no refused report on record) gives up after `MAX_UNREPORTED_BRIEFS` (2). Other failures keep 4 attempts.
- `lib/lanes/store.ts`: the give-up trouble for that case reads `<session> received the brief but never reported; it may lack the <station> actions`. A resume waits when only the roster has been read since the facts and the roster changed something. The store quickens the read, and the brief is built after it, so it names the head GitHub has. While GitHub refuses, the resume waits.
- No daemon or kit call is new. The station runs as it is on the installed daemon.

Tests:

- `lib/worker-lifecycle.test.ts`: archived while off the board, back at work → a Worker again, under both idle-clone modes.
- `lib/worker-delegation.test.ts`: a PRs Worker archived while off the board is granted `actions.<prs>.*` again after the reconcile.
- `lib/lanes/store.test.ts`: a worker that never reports is briefed at most twice, then handed on with the new trouble.
- `lib/lanes/memory.test.ts`: two quiet failures give up.
- `stations/prs/fresh-brief.test.ts`: a worker that left without a word is briefed again only after a fresh read, naming the new head.
- Updated tests that encoded four quiet strikes or a resume while GitHub refuses: `prs/ticks.test.ts`, `backlog/backlog.test.ts`. `prs/properties.test.ts` now pins that `isNotGivenUp` reads `memory.refusal`.

## Comments

- The spec's test (a) assumed a boot-time discovery failure. dev-brian showed station-side gating, cause (c), so the test covers that path instead.
- Size: reload. Only station code under `examples/stations/` changed; the spec guessed install.
- Landed in the commit carrying `R-345 · UPK-241`.
