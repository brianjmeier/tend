# UPK-83 — Prune tests that add little, debating every chunk before it goes

ID: UPK-83
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-144 (Upkeep keeper, report 59). Brian, after installs grew to about 13 minutes: clean up the tests that aren't doing much, and keep the valuable integration tests. The suite had 928 committed test files. Every report-driven fix adds a test and nothing removes one, so the big daemon files carry duplicates, wording pins and tests that would pass with the behaviour broken. Per-file timings from R-142 had not landed, so slices start with the largest daemon files.

## What

An audit in slices, one large file per slice. For each slice:

1. Two read-only scouts, one per half of the file, propose chunks: duplicates through the same interface, wording or internal pins, vacuous tests, and per-report regressions to fold into the test they belong to.
2. Every chunk is debated (the `debate` skill). A KEEP agent must name a plausible production change that only this chunk catches; a REMOVE agent must map every assertion onto a remaining test. One rebuttal round follows when the openings disagree. Only chunks that lose are removed.
3. A test whose one unique case is worth keeping is folded: that case moves into the covering test, then the test goes.
4. No production code changes. For each slice, at least one removed chunk's behaviour is broken by hand to show a remaining test fails.

### Slice 1 — `apps/daemon/src/conversations/conversation-host.test.ts`

Proposed by two scouts, one per half of the file. Every chunk was debated by a KEEP agent (name the bug only this chunk catches) and a REMOVE agent (name the test that still covers it), with one rebuttal round each.

| Chunk | Tests | Verdict | What happened |
|---|---|---|---|
| C1 | `describe("live transcript custody")`, all 7 tests | remove (both sides) | Deleted. The 7 tests had the same steps and assertions as the same-named tests in `describe("Claude live transcript custody")`. The custody code after open is shared (`conversation-host.ts` `runTranscript`), and Claude Code is the only real program that declares `liveHistory: "transcript"`. |
| C2 | "a revive that fails after adoption returns the standing roots, not the provisional capture" | remove (both sides) | Deleted. Still covered by "a failed revive restores the standing locator, resume and roots together": the same setup and every one of its assertions, plus resume and a reboot. |
| C3 | "a switch retires its source's directory, and every earlier place is kept while the conversation stands (A16)" | fold (both sides, after rebuttal) | Its one unique step, a settled turn on the target before switching again (a sent handoff), moved into "every program directory a switch retires is kept, however many switches there are". Then deleted. |
| C4 | "an active turn is recorded as interrupted and continues at boot, while an idle agent stays released" | remove (both sides) | Deleted. Still covered by "a forced update fences new starts during a turn and records only that turn as interrupted", which marks, sweeps and continues, and by "a graceful restart brings idle agents back released, …". |
| C5 | "the daemon's mark: stamped when the daemon rests a child, left off an already-resting record, cleared by the attempt to revive" | remove (both sides) | Deleted. Still covered by "a graceful restart brings idle agents back released, …" (stamped, and the person's rest is left alone) and "a daemon upgrade drains its child rather than orphaning it, …" (survives the boot, cleared by the revive). |
| C6 | "daemon stop cancels compaction instead of waiting for its model timeout" | remove (both sides) | Deleted. Still covered by "shutdown refuses queued controls and joins the active compaction before resting": same `longCompactProgram`, and the compaction rejects. |
| C7 | "a turn the checker stopped is never nudged" | **keep** | KEEP won. Narrowing `wasTurnStopped` to `stop.by === "person"` passes the person-stop test and fails only this one. |
| C8 | "configuring effort on a program that names no effort refuses in its own words" | **keep** | KEEP won. Only this test pairs a program that declares no effort with a transport that advertises it (pi). If the guard read the advertised setting, the other test would still pass. |
| C9 | "a derived legacy secret reaches the child but never the durable record, generated files or logs" | fold (both sides, after rebuttal) | Its unique case, a secret in the derived argv, moved into "a legacy revive hands the adapter the recorded environment over the ambient one": the canary now rides the args as well, and that test's file and log scans cover it. Then deleted. The env precedence it also checked is covered by "a legacy raw record keeps its recorded environment across a revive and never gains a newly derived secret". |
| C10 | "the child leaving before its acknowledgement releases the timer and waiter" | fix (both sides) | It acknowledged before exiting, so it never reached its named path. The ack is dropped and the test now checks a timer is pending before the exit. It is now the only test of a child exiting before its acknowledgement. |
| C11 | "a steered mail the program reads is spoken" | fold (both sides) | "mail asked to steer lands in the running turn through the program's own steer" now awaits `handed.spoken`. Then deleted. |

Gaps both sides named, left for later work: live custody for a transcript kept inside the state directory (only third-party programs reach it now); a checker's stop in the steer and read gates (C7 covers only the nudge); the program label in "has no effort setting".

Coverage spot-check: replacing the `transcriptAccess` restore in `restFailedRevive` with `{}` makes "a failed revive restores the standing locator, resume and roots together" fail (the restore C2 covered). Reverted.

Measured (`bun run test`, all five shards):

| | tests | files | wall |
|---|---|---|---|
| before (30589d8) | 15,192 | 932 | 1,101 s |
| after slice 1 | 15,178 (−14) | 932 | 2,505 s |

The wall times are not comparable. Other Upkeep workers were running their own suites on the same Mac, so the load average sat between 26 and 47 in both runs. The four tests that failed in the after run were all timeouts in files this slice did not touch: `remote-hosting.test.ts` "an apply cut short at any write…", `station-discovery.test.ts` "shares the inclusive 4,096-file budget…", and two in `apps/relay/worker-test-runtime.test.ts`. Each file passes on its own (68, 84 and 11 tests). Run back to back under the same load, conversation-host.test.ts went from 470 tests in 624 s to 456 tests in 413 s. Unloaded, the saving is the removed tests' own time: the fake-agent custody block alone took about 4 s.

Running total after slice 1: −14 tests, −527 lines, 0 files.


### Slice 2 — `apps/daemon/src/stations/station-hosting.test.ts`

Proposed by two scouts, one per half of the file, and debated by a KEEP and a REMOVE agent. The two openings agreed on every chunk, including each fold's exact shape, so no rebuttal round was needed.

| Chunk | Tests | Verdict | What happened |
|---|---|---|---|
| S1 | "one station file on disk renders on the board, loop running" | fold (both sides) | Its id and title check right after the first tick moved into "a passing edit stands ready until explicit reload swaps the running version", which already waits for the same first draw. Then deleted. |
| S2 | "a directory that has never built shows as a directory-titled region" | fold (both sides) | Its title "fresh-typo" and `reload-failing` checks moved into "sessions an older build left under a gravestone come home when the directory first evaluates", which has the same broken import and fix. Then deleted. |
| S3 | "reload refuses with the approved sentence when no version is pending" | fold (both sides) | "reload refuses when neither active nor ready matches the expected fingerprint" now also reloads with no fingerprint and expects the same sentence. The other candidate cover, "an unchanged station does not reload, …", runs behind a failing program check, so its station may never activate. Then deleted. |
| S4 | "a view reload keeps its prior immutable href and serves the newest" | fold (both sides) | It never reloaded. "a view-only edit waits for reload without evaluating the station again" now checks that, after the view-only edit, the first whole fingerprint still serves "view one" and the new one serves "view two". Then deleted. |
| S5 | the stale draw check in "two directories declaring one id: neither activates, the frame names the duplicate station" | fix (both sides) | It read a snapshot taken before the sleep, so it could not fail. It now re-reads the record, so it catches a loop that starts despite the duplicate. |
| S6 | "a failure the restarted code leaks while its restart is still finishing stops the station" | fold (both sides) | The `stoppedLeaky` helper repeats its steps line for line. The helper now checks the full condition, detail included, so all three tests that use it carry the check. Then deleted. |
| S7 | the confirmation half of "a station lists every running station's agent-callable actions, …" | trim (both sides) | Still covered by "one seam: the person, a granted agent and a double meet the same confirmation, review and record on Close": same grant, same declaration, the same refusal sentence and success for the person and the agent. The test keeps the listing check, the only test of the listing filter, and is renamed to "a station lists every running station's agent-callable actions". |
| S8 | "draws persist across a reload — the region is not blanked" | fold (both sides) | It never reloaded. "a broken edit keeps the last working version, wearing reload-failing" now waits for the first draw and checks that it is still there after the broken edit. Then deleted. |

Gap both sides named, left for later work: no test checks that the draw survives a successful reload before the new loop draws.

Coverage spot-check: making a no-fingerprint reload of an active station with nothing ready return a receipt instead of refusing makes "reload refuses when neither active nor ready matches the expected fingerprint" fail (S3's behaviour). Reverted.

Measured: `station-hosting.test.ts` went from 246 tests to 240 (the stations shard from 920 to 914), and the file is 102 lines shorter. In the full `bun run test` after slice 2, the load average was 33 to 41, and 12 tests in files neither slice touched failed on timeouts, or once in a file that did not finish. Each of those files passes on its own: `remote-source-publication-authority`, `remote-stations`, `session-host`, `SessionSurface`, `ui-audit/{isolation,replacement,wave-two}`, `prs/lifecycle` and `prs/properties`, plus the slice-1 three. The "300 generations" test needs a timeout above 30 s at load 33 and passes in 11 s. Shard wall times are not comparable under this load.

Running total after slice 2: −20 tests (15,192 → about 15,172 on the same tree, one upstream test added in between), −629 test lines, 0 files.

## Comments

- Slice 1 landed in 5f63c67, slice 2 in the commit after it. Next slices, largest first: `remote-stations.test.ts`, `session-host.test.ts`, `machine-provisioner.test.ts` with `machine-provisioner-adversarial.test.ts`, `machine-ssh.test.ts`, `daemon-server.test.ts`.
- Wall time is the wrong yardstick on a shared Mac. These slices removed little run time; the suite's time sits in tests that cover distinct branches. A clean before/after needs R-142's per-file timings on an idle machine.
- Gates: `check-types`, `check-deps`, the repo-wide station-source tests (187 pass), and conversation-host.test.ts 456 pass. Spot-check: replacing the `transcriptAccess` restore in `restFailedRevive` with `{}` makes the covering test fail.
