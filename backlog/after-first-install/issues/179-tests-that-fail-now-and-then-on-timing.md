ID: AFTER-179
Status: todo
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Tests that fail now and then on timing

**Why**: His rule of 29 Nov: a timeout or a timing failure is a defect in the test, never load. On 1 Dec, with up to ten lanes running suites on one machine, these went red once and green on the next run, in lanes that did not touch them.

**What**: Each of these passes every time, alone and beside other suites, and none waits on the wall clock:
- compose, "a program that prints only loopback addresses offers its page as one to open on its own machine": it moves a hand clock in leaps while real work is still landing.
- compose, "a listener the Builder wrote changes its role".
- the WebKit bed (`bun run test:seal`), three shapes seen in one day. "the top document finished its checks in time": not finished after 45.0 s, 15.6 s into the kit's samples, at a load average of 23, on main with a lane that touches no page; the same row once in the Safety reviewers lane. With it, check 10, "it reports again when the top adds 200 px of content": after the content grew it reported nothing. And once, in the phone window alone: "the top document did not report within 60 seconds" with the shell noting "the page read None" for the script nonce, so no script of the page could run; the other three windows of that run reported in 25 to 29 s.
- the notes the renderer tests print about timing.
- the WebKit bed again, 1 Dec: a red run was 10.5 s into Home's Tendy on a step that took 1.4 s in a green run of the same code.
- the layout bed on main timed out at 220 s twice in one afternoon beside another suite.
- compose, 1 Dec 15:27, beside four lanes running folders: "a Tendy on devbox under a Tendy at Home, ended, is restored under that Tendy from either socket" answered "refused invalid" on the first restore, and "the peer leaves a result in its turn and tells nobody; the Builder's listener sees it rest…" woke nobody. Both passed in the same file run alone (476 of 476).
- a daemon test of the Table and Graph lane fails beside a running suite and passes three times of three alone.
- 1 Dec, fixed on `brian/flake-phone-client`: the phone's cut-line tests (`apps/daemon/src/phone/client.test.ts`) stepped the fake clock as soon as the phone settled while the daemon side was still signing its route's claim with real crypto, so the relay timed the claim out after 5 fake seconds and the phone stayed `waiting`; the ladder now steps only when the daemon side is up or has no line open.
- 1 Dec, tracer files older than the steering lane, each alone and green, slower than the 2 s rule: program-extras 5.9 s, stop 5.8 s, archive 3.9 s (3 tests), machines 3.9 s (16 tests), asks 2.9 to 3.8 s (5 tests), codex 2.3 s (4 tests). Each waits on a live line under a 50 s signal, so a line that never comes fails its beforeAll as "(unnamed)" at 50 s.
- 1 Dec, the same class swept with every crypto call delayed 0–39 turns by seed: `packages/client/src/relay.test.ts`'s quiet-health test leapt the clock on the client's `sealing` stage, which comes before the seal's real crypto, so it timed out the seal and never the health read it names (20 of 20, and also with no delay); it now leaps once the daemon holds the request back and asserts `unproved`. Eight more phone, relay and app files that step a fake clock failed 0 of 10 seeds each and are unchanged.
- compose, 1 Dec: "a Tendy on devbox under a Tendy at Home, ended, is restored under that Tendy from either socket, on devbox" failed again in one of 40 whole-file runs on brian/start-one-door (64 ms, against about 470 ms green alone).
- compose, 1 Dec: "Home reopened on the same folder shows the Builder as devbox last listed it before devbox's listing arrives, and as devbox lists it after" fails on main 7914965efd alone, 3 of 80 runs, and once in 40 whole-file runs at 92 ms. Two shapes: Home's own record already reads the far rename "Thistle" before devbox's listing can arrive (fails in about 100 ms), or Home reached sees devbox's new role but not the new name for all 40 leaps (about 1.1 s). Green runs take about 470 ms.

**How**: Time each alone first, then twenty runs in a row beside a running suite. Where a test leaps a clock, wait on the thing the leap is meant to cause, through the same injected interface. Where the bed measures seconds, find what the row really waits for. The missing nonce is its own question: why Tauri served one window's page with the nonce meta unfilled. Fix the test or the code under it; no limit is raised.

## Comments

- 1 Dec: the one start's test "tend.start takes the form's input…" (AFTER-104), red once in 28 runs on 1 Dec, was ruled out as timing. Its cause was a name: it named its starts with plant words Tend also draws for Home and the Builder, so in about one run in fifty a drawn name took one first and the start was refused as taken. Renamed to words Tend never draws (40343d1e60), with a test that keeps it so; the test now asserts both raw answers first, so a refusal prints its words (8362ac1999). Since then 40 of 40 whole-file runs green for it.
- 1 Dec, later: "Home reopened on the same folder…" has the same cause as the one start's test, not timing. It renames the far Tendy "Thistle", a plant word Tend draws. 270 runs alone with the drawn names logged: 3 failures, and each was a run where a Tendy drew "Thistle" (Home drew it, so the rename was refused and the wait ran out; or the far Tendy drew it, so Home already read it before the rename). Each draw failed and no other run did. The draw is random because Tend names a Tendy by a hash of its id, and the compose harness's ids are `crypto.randomUUID()` through `world.ids`. A counter bound to `world.ids` does not make the names stable, because about 60 other ids (link requests, runs, live epochs) are minted before Home in an order that varies with timing (Home was t-id-61 in two runs and t-id-59 in a third). The restore test is not explained by a name: restore refuses nothing about names, and it passed 40 of 40 alone; it now keeps its refusal's own words.
