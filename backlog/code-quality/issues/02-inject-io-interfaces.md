# CQ-02 — Inject the clock and IO interfaces; no wall time or patched globals in tests

ID: CQ-02
Status: needs-triage
Type: task
Priority: alpha (step 0 is a test on main that went red at 2026-10-01T14:10Z)
Created: 2026-10-01
Blocked by: none (pairs with CQ-01: most clock seams are optional with a wall-clock default)

## Problem

Brian (2026-10-01): "inject a time dependency to control that and avoid having
tests that depend on IO; we inject IO interfaces instead (both in code and in
tests, not magically just on tests with mock() or fake())."

The tree already has the seam the rule asks for. `packages/protocol/src/timers.ts`
holds `Timers` and `realTimers`, `packages/protocol/src/test-clock.ts` holds the
`TestClock` that moves only through `advance`, and the kit has `TimersContext`.
The problems are where code doesn't use them:

1. **The seams are optional.** About 95 owners default the seam to the wall
   clock (`options.now ?? Date.now`, `options.timers ?? realTimers`,
   `now = Date.now()` as a parameter default). A test that forgets to pass the
   seam gets wall time without any error. This is how the live time bomb below
   got in.
2. **Code skips seams it already has.** In about 30 sites, an owner has
   `timers` or `now` in scope and still calls `Date.now()` or `setTimeout`
   directly.
3. **There are 12 or more clock shapes and 4 test clocks.** The clock types are
   `Timers`, `KitTimers`, `ClockTimers`/`Clock`, `StreamTimers`,
   `IntervalTimers`, `DiagramTimers`, `ChatRetentionTimers`, `PresenceTimers`,
   `ProgramMenuTimers`, `WorkerAlarmClock`, `StateDocumentClock`,
   `PlanningClock` and an inline copy in `pi-extension.ts`. The test clocks are
   protocol `TestClock`, daemon `ManualTimers`, kit `ManualClock` and renderer
   `ManualTimers`. In 51 signatures `now` returns a number; in 27 it returns an
   ISO string or a `Date`.
4. **Stations can't get a clock.** The station SDK (`packages/tend`) gives no
   clock to station code, so `examples/stations/brian` reads the clock directly
   in 38 places. The view runtime's `now` is optional (`kit/view.tsx:459`), and
   `useNow` falls back to `Date.now()`.

No gate stops any of this from growing.

## Evidence: moving the clock under the whole suite

Audit tool (not committed): a preload that offsets `Date`/`Date.now` by N ms and
keeps it ticking. The full sharded suite (10,497 tests) ran in this worktree at
offsets 0, +30 days and +365 days:

- **Baseline (0): 14 failing.** Three of them are a time bomb that already went
  off (below). The other 11 are unrelated to time: process groups, local Worker
  suite reporting, two `check-boundaries` cases, the `context` vocabulary test,
  two renderer cases. They are probably caused by the worktree environment. They
  are outside this ticket but must be triaged separately.
- **+30 days and +365 days: no new in-process failures.** The 1,007 hard-coded
  ISO dates in tests are almost all compared against an injected `now`, so the
  suite has no latent calendar time bombs in-process. The one new failure is
  cross-process: `litellm-model-discovery.test.ts:125` writes a cache stamp
  with the test's clock, and the real `pi` child checks it against its own wall
  clock (`litellm-model-discovery.ts:74`).
- **-6 hours: `conversation-host.test.ts -t "a usage limit"` goes from
  2 failing to 21/21 passing.** This confirms the bomb.

So the main risk isn't the calendar. It's **real sleeps, elapsed-time
thresholds, deadline polling and patched globals**: they are load-dependent,
slow, and invisible to a clock offset.

Brian's ruling on this finding (2026-10-01): "even if they are not a problem we
should make that a good pattern so we always copy it, so do it anyway." The
absolute dates don't break today, and this ticket keeps that fact. They still
get converted, because agents copy the patterns they see. A suite full of
`"2026-10-01T14:10:00.000Z"` teaches the next test to write one, and the next
one forgets to inject the clock (top-10 row 1 is that mistake). A suite where
every test says "time relative to the injected clock" teaches the safe thing.

## Top 10 time bombs (ranked)

| # | Where | What depends on wall time | Interface it should take |
| --- | --- | --- | --- |
| 1 | `apps/daemon/src/conversations/conversation-host.test.ts:7544` (`describe("a usage limit")`) | `RESETS = "2026-10-01T14:10:00.000Z"`. The host is built without `now`, so `conversation-host.ts:1412` (`options.now ?? Date.now`) compares the reset against the wall clock at `:4237`/`:4271`. **Red since 14:10Z today**: 2–3 tests, each taking 8.4 s to time out. Committed 2026-09-30 in 377ee33f9. | Required `clock` on `ConversationHost` options, with a `TestClock` in the suite |
| 2 | `examples/stations/brian/lib/litellm-model-discovery.test.ts:92,125` + `litellm-model-discovery.ts:74,135` | The cache stamp comes from `Date.now()`. The reader refuses stamps more than 5 min in the future or older than `MAX_AGE_MS`, against its own wall clock, in a real child process. The test also patches `globalThis.fetch` and `globalThis.setInterval` (`:67-68`). | `CatalogFetch` (already exists in `litellm-catalog-cache.ts:22`) + `Clock` passed in by the extension's root |
| 3 | `apps/daemon/src/conversations/conversation-host.ts:1457-1462` (`prepareUpdate`) | A deadline loop on `Date.now()` and a raw `setTimeout(…,100)` poll, even though `timers`/`now` are in scope at `:1409/:1412` | the host's `clock` |
| 4 | `packages/renderer/src/chat/chat-session.test.ts:1179-1215` + `chat-session.ts:566,663,1497` | The test swaps `globalThis.setTimeout`/`clearTimeout` to step the reconnect backoff | `Timers` on the chat controller |
| 5 | `packages/renderer/src/shell/PhoneSettings.test.tsx:180-208` + `PhoneSettings.tsx:241` | The test swaps `globalThis.setInterval` for the status refresh | an interval on the `Clock` (or a `Timers`-driven re-arm) |
| 6 | `packages/renderer/src/shell/client-wire.test.ts:91-250` (7 swaps) | Swaps `globalThis.fetch`, even though `createPageTendClient({ fetch })` (`page-client.ts:145`) already takes `FetchLike` | the existing `fetch` option, made required |
| 7 | Elapsed thresholds: `test-dom.test.ts:34` (<200 ms), `examples/stations/command.test.ts:116` (<200 ms), `mobile-conversation-performance.test.tsx:27` (<1.5 s), `chat-markdown.test.tsx:651` (<2 s), `examples/file-authoring/typescript-completion.test.ts:66` (<4 s), `station-hosting.test.ts:7197` (<5 s), `managed-model-discovery.test.ts:228` (<5 s) | Pass or fail depends on how loaded the machine is | Count the work (steps, renders, calls) instead, or move to `tooling/benchmarks` / the gate |
| 8 | Workers view fixtures built from `Date.now() - N`: `workers/tend.view.test.tsx:43,304,369,496,796,1184`, `profile-visibility.test.ts:78`, `BoardCanvas.comments.test.tsx:26` | The code reads the clock itself (`tend.view.tsx:158` floors to the minute, `view-model-rows.ts:432`, `profile-visibility.ts:47`, `BoardComments.tsx:191`), so an age can flip at a minute boundary between building the fixture and rendering | `now` from the view runtime (`useNow`) made required, passed in as a prop |
| 9 | Deadline polling in tests: `conversations/test-support/waits.ts:11`, `child.test.ts:36,45,80`, `station-hosting.test.ts:7050`, `program-preflight.test.ts:52`, `conversation-host.test.ts:7588` (8 s), `day/tend.station.test.ts:2278` (2 s), `relay/worker-door-state.test.ts:136-277` | Each waits on real time for a real child, socket or loop to finish | `TestClock.advance` where the code owns the wait; an event or promise the owner exposes where it doesn't |
| 10 | Real sleeps across product timers: `machine-ssh.test.ts` (27 sleeps, `machine-ssh.ts:102` has a raw 50 ms exit timer), `session-host.test.ts` (33), `daemon-server.test.ts:1606,1608` (50 ms; `daemon-server.ts:1132/1185/1305` raw 5 s `setTimeout` beside `timers` at `:541`), `daemon-sidecar.test.ts:1105` | Each sleeps past a timer the code arms with the global `setTimeout` | the owner's `timers`, made required |

## Findings by area

Counts are of non-test source (apps/, packages/, examples/stations/brian;
node_modules and generated outputs skipped). They were found with a grep, then
classified by hand. Where a classification column is marked ≈, it is
approximate. The raw counts include the harness files that live beside the
source (`*.gate.ts`, `relay/relay-suite.ts`, `relay/worker-test-runtime.ts`,
`packages/tend/src/testing.ts`): 8 of the 11 `Bun.sleep` sites, for example.

### (1) Direct time reads in non-test code

| Read | Total | daemon | relay | renderer | kit | protocol | tend | desktop/mobile/cli | examples/brian |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Date.now()` | 80 | 15 | 6 | 17 | 3 | 0 | 1 | 0 | 38 |
| `Date.now` passed as a function (defaults) | 26 | 14 | 3 | 2 | 1 | 0 | 0 | 1 (site) | 5 |
| `new Date()` no-arg | 31 | 11 | 0 | 2 | 0 | 0 | 0 | 1 | 17 |
| `performance.now()` | 5 | 2 | 0 | 2 | 0 | 0 | 0 | 1 | 0 |
| `setTimeout` | 48 | 13 | 0 | 11 | 2 | 3 | 1 | 7 | 11 |
| `setInterval` | 12 | 3 | 0 | 7 | 0 | 0 | 0 | 0 | 2 |
| `queueMicrotask` | 5 | 4 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| `Bun.sleep` | 11 | 6 | 5 | 0 | 0 | 0 | 0 | 0 | 0 |

Classification:

| Class | ≈ Sites | Examples |
| --- | --- | --- |
| Seam definition / composition root (fine) | ≈20 | `protocol/timers.ts:16`, `kit/clock.ts:25-26`, `renderer/shell/clock.ts:39,45`, `page-client.ts:78`, `program-menu.tsx:56`, `combined-model-picker.tsx:87`, `boards/presence.ts:29`, `phone-connection.ts:11`, `mobile/bootstrap/deadline.js:19`, `prs/io.ts:70`, `day/tend.station.ts:17`, `cli.ts:482`, `relay/worker.ts:169`. `queueMicrotask` ×5 and `Bun.sleep(0)` ×2 order work rather than time it. |
| Optional seam, real default (fix with CQ-01) | ≈95 | 26× `options.timers ?? realTimers` (e.g. `session-host.ts:589`, `daemon-server.ts:541`, `station-hosting.ts:739`, `relay-core.ts:341`, `protocol/deadline.ts:41,73`); `options.now ?? Date.now` (e.g. `conversation-host.ts:1412`, `state-writer.ts:166`, `liveness.ts:42`, `phone-gateway.ts:203,665`, `machine-provisioner.ts:1107`); `now = () => new Date()` defaults (`daemon-log.ts:159`, `session-mail.ts:254`, `board-comments.ts:299`, `agent-accounts.ts:217`, `station-requests.ts:158`); default params (`SessionPane.tsx:36`, `BoardComments.tsx:191`, `kit/chat.tsx:574`, `kit/view.tsx:484`, `day-worker-feed.ts:154-187`, `github-budget.ts:55,190,214`, `asks-actions.ts:151,273`, `worker-folders.ts:172,205`) |
| Seam in scope but skipped | ≈30 | `conversation-host.ts:1457-1462`; `daemon-server.ts:245,1346` (`performance.now`), `:1132,1185,1305` (and an ad-hoc `schedulePublicationBodyTimeout` seam beside `timers`); `pi-extension.ts:119,385,456,543` (its own copy of `Timers`); `tauri-client.ts:695,705` (has `now` at `:690`); `page-client.ts:222,332,383,431,445,471,495`; `boot-revive.ts:69-70` (has `sleep` at `:44`); `session-host.ts:900,2074,2214`; `use-chat.ts:79` (falls back to the global when `timers` is absent); `monitor-runner.ts:166` (has `now` at `:126`) |
| Logic with no seam | ≈75 | daemon: `remote-maintenance-bootstrap-ssh.ts:250-251`, `remote-update-hold.ts:21`, `machine-ssh.ts:102,578`, `daemon-supervisor.ts:97`, `terminal-attachments.ts:194`, `managed-model-discovery.ts:265-272`, `daemon-log.ts:230`, `process-groups.ts:89`, `machine-provisioner.ts:1572` (id), `remote-state-migration.ts:660`; protocol: `stream-objects.ts:209`; renderer: `chat-session.ts:566,663,1497`, `chat-draft.ts:63`, `App.tsx:858,949`, `SessionSurface.tsx:144,419`, `Shell.tsx:530`, `new-station-request.ts:100`, `SettingsPage.tsx:521`, `StationPage.tsx:186`, `AccountSettings.tsx:99`, `PhoneSettings.tsx:241`, `own-window-browser.ts:73`, `PenProbe.tsx:149`, `BoardCanvas.tsx:1490-1492`; mobile: `launcher.js:86,118`, `isolated-view.tsx:56`; examples: `prs/station.ts:62,73,113`, `prs/presentation.ts:137`, `prs/io.ts:129`, `backlog/presentation.ts:265`, `workers/station.ts:72,272`, `workers/tend.view.tsx:158`, `profile-visibility.ts:47`, `desk-tree-status.ts:101-129`, `desk-file-door.tsx:108`, `tunnels/controller.ts:45,66,80`, `delegate-requests.ts:69`, `litellm-model-discovery.ts:74,135`, `monitor-runtime.ts:158-169`, `workspace-spares.ts:148`, `desk-backend.ts:124`, `ask-answer.tsx:66,124`, `typescript-completion.ts:49,81-85,119`, `day/station.ts:254`, `day/tend.view.tsx:765`, `litellm-catalog-cache.ts:237`, `managed-command.ts:132,200` |

Ids made from `Date.now()` (`Shell.tsx:530`, `SessionSurface.tsx:144`,
`new-station-request.ts:100`, `machine-provisioner.ts:1572`,
`workflow-handoff.ts:42`, `packages/tend/src/testing.ts:607`) should take an
injected id source rather than the clock.

### (2) Tests that depend on wall time or patch IO

| Pattern | Count | Where (top) | Should take instead |
| --- | --- | --- | --- |
| `Date.now()` in tests | 59 | daemon 29, examples 13, relay 10, renderer 6, mobile 1 (see top-10 rows 8–9) | `TestClock.now()` |
| `new Date()` / `performance.now()` in tests | 6 / 4 | `test-dom.test.ts:32`, `mobile-conversation-performance.test.tsx:20` | the owner's clock; count work, not elapsed time |
| Elapsed-time thresholds | 7 | top-10 row 7 | count the work, or move to the benchmark/gate target |
| Real sleeps, non-zero delay | ≈176 (137 `Bun.sleep(n)`, ≈39 `setTimeout` promises / `sleep` helpers) | `session-host.test.ts` 33, `chat-session.test.ts` 27, `machine-ssh.test.ts` 27, `remote-stations.test.ts` 22, `daemon-server.test.ts` 19, `station-hosting.test.ts` 17, `conversation-host.test.ts` 15, `remote-machine-supervisor.test.ts` 14, `worker-desk.test.tsx` 12, `daemon-sidecar.test.ts` 12 | `TestClock.advance(ms)` on the owner's required `clock` |
| Zero-delay yields | ≈188 (138 `Bun.sleep(0)`, ≈50 `setTimeout(r, 0)`) | spread out | fine as ordering; prefer awaiting the owner's own promise |
| `globalThis.X =` patches | 20 lines / 4 files | `client-wire.test.ts` (fetch ×7), `chat-session.test.ts:1179` (setTimeout), `PhoneSettings.test.tsx:180` (setInterval), `litellm-model-discovery.test.ts:67-68` (fetch, setInterval) | `FetchLike` / `Timers` passed in |
| `spyOn` | 4 | `RegionView.test.tsx:200,242,268,346` (`contentWindow.postMessage`) | a `post` port handed to `RegionView` (the frame boundary) |
| `mock()`, `mock.module`, fake timers, `setSystemTime`, `Date.now =` | 0 | — | keep at 0 (gate) |
| `process.env.X =` writes | 79 lines / ≈15 files | `conversation-host.test.ts` 25, `workers/tend.station.test.ts` 9, `opencode-transport.test.ts` 8, `human-request-settlement.test.ts` 8, `gcloud-auth.test.ts` 4, `station-source-build.test.ts` 4 | an `env` record passed in at the composition root |
| Hard-coded ISO dates | 1,007 | examples 724, daemon 155, renderer 84, kit 18, tend 11, protocol 8 | not a failure today where `now` is injected (the +365 d run proves that for in-process), and a time bomb beside an optional seam (row 1). Converted anyway, to times relative to the injected clock's start, so the copyable pattern is the safe one (proposal 7) |

### (3) Direct IO in logic where an interface already exists

| IO | Interface already in the tree | Direct calls that could reuse it |
| --- | --- | --- |
| HTTP | `FetchLike` (`renderer/shell/pairing.ts:66`, `page-client.ts:145`), `CatalogFetch` (`litellm-catalog-cache.ts:22`), relay `worker-test-runtime.ts` `fetch` | `remote-maintenance-bootstrap-ssh.ts:641`, `monitor-runtime.ts:147`, `litellm-model-discovery.ts` (global `fetch`, which its test patches); the renderer's default `options.fetch ?? fetch` |
| Child processes | `child.ts:405` `options.spawn`, `station-discovery-worker-client.ts:190` `options.spawn`, `VersionProbeSpawn` (`program-preflight-runner.ts:36`), `Launch` (`managed-model-discovery.ts:71`), `tooling/test-shards.ts` `Spawn`, `managed-command.ts`, `GitHubCommandService`, Linear `runner` | `agent-accounts.ts:347` (sign-in), `terminal-attachments.ts:36`, `pi-extension.ts:16` (`execFile`), `workers/gcloud-auth.ts:37`, `typescript-completion.ts:104`. That's five spawn shapes for one job. `machine-ssh.ts:234,289` and `daemon-sidecar.ts:757` are transport/bootstrap owners (roots). |
| Filesystem | none shared. `machine-files.ts` is the remote one; tests use real temp dirs | 106 non-test modules import `node:fs` (daemon 69, examples 31, relay 2, kit 2, cli 1, tend 1). Don't blanket-migrate; see open questions. |
| Environment | none | `process.env` read in logic; 79 test writes (above) |

## Proposal

1. **One `Clock` in `packages/protocol/src/clock.ts`:**
   `type Clock = Timers & { now(): number }` plus `realClock`. `TestClock`
   already satisfies it, and `KitTimers` has the same shape. Retire the other
   shapes and the three extra test clocks (daemon/kit/renderer `ManualTimers`)
   in favour of protocol `TestClock`. Keep ISO strings and `Date` at the edges:
   `new Date(clock.now()).toISOString()`.
2. **Make the seam required (CQ-01 rule):** no `?? realTimers`,
   `?? Date.now`, or `now = Date.now()` default. Only composition roots
   construct `realClock`: daemon bootstrap, relay entry/worker, the renderer
   root (through `TimersContext`, with the kit view runtime's `now` made
   required), mobile bootstrap, CLI main, desktop client entry, and each
   station's `tend.station.ts`.
3. **Effect code** keeps Effect's `Clock`, derived from the same injected
   `Clock` through `clockOf` (`child.ts:130`), not from `Date.now`. Tests use
   `TestClock`/Effect `TestClock`.
4. **Ids** take an injected id source (`crypto.randomUUID` at the root), not
   `Date.now() + Math.random()`.
5. **IO ports:** one `Spawn` port in the daemon runtime (unify the five
   shapes), `FetchLike` made required wherever HTTP is spoken, and an `env`
   record passed at roots. Filesystem is a separate decision (open question).
6. **Gate `tooling/check-clock.ts`:** an AST gate in `bun run check-deps`, on
   the `check-runtime-ownership` allowance model with exact counts that ratchet.
   - Source rule: outside an allowlist of composition roots, non-test code in
     apps/, packages/ and examples/stations/brian may not use `Date.now`,
     no-arg `new Date()`, `performance.now`, global `setTimeout`/`setInterval`,
     `Bun.sleep(n>0)`, or a `??`/default that falls back to
     `realTimers`/`realClock`/`hostTimers`/`Date.now`.
   - Test rule: test files may not use `globalThis.<x> =`, `spyOn`, `mock(`,
     `mock.module`, `setSystemTime`, or `Date.now =`.
   - Ratchet rule: `Bun.sleep(n>0)`, elapsed `toBeLessThan` on
     `Date.now()`/`performance.now()`, and `process.env.X =` in tests carry
     per-file counts that may only fall.

7. **Test time is relative to the injected clock.** The existing protocol
   `testClock({ now })` (whose `now` option defaults to 0 today) becomes
   `testClock({ startsAt })` with `startsAt` REQUIRED: no default instant, so
   every test names its own start (a suite that wants a shared one exports a
   constant for it, and stamps stay identical on every run). It also gets an
   `at(offset)` helper that returns `startsAt + offset`, plus named duration
   constants (`SECOND`, `MINUTE`, `HOUR`, `DAY`, `WEEK`) exported beside it.
   A test reads `const start = clock.now()` and expresses every other instant
   from it: `const resets = start + WEEK`, `clock.at(-2 * HOUR)`, and an ISO
   string where the code wants one is `new Date(resets).toISOString()`. No test
   writes the date it is "currently" in. This is the pattern an agent copies
   from any test in the tree.
8. **Gate rule for it (in `check-clock.ts`):** a new test may not compare an
   absolute ISO date or epoch literal against time-dependent behaviour. The
   exceptions are decoder and format fixtures (parsing, rendering,
   serialisation, migrations of stored data), which stay absolute because the
   literal is the thing under test; each is allowlisted per file with a
   written reason. Existing literals ratchet: per-file counts may only fall.

## Existing test clocks to merge

All four become the protocol `TestClock`; the others re-export or go.

| Test clock | Where |
| --- | --- |
| protocol `TestClock` / `testClock` (the survivor) | `packages/protocol/src/test-clock.ts` |
| daemon `ManualTimers` / `manualTimers` / `driven` | `apps/daemon/src/conversations/test-support/manual-timers.ts` |
| kit `ManualClock` / `manualClock` (used by `render-on-clock.tsx`) | `packages/kit/test-support/manual-timers.ts` |
| renderer `ManualTimers` | `packages/renderer/src/shell/manual-timers.test-support.ts` |

## Migration order (by risk)

0. **The live bomb.** `conversation-host.test.ts` "a usage limit": give
   `ConversationHost` a required `clock` and drive the suite with `TestClock`.
   This makes `bun run test` green on main again.
1. **The gate**, with today's full allowlist, so nothing new lands.
2. **Seams in scope but skipped** (≈30 sites; mechanical, no new API):
   `conversation-host.ts` `prepareUpdate`, `daemon-server.ts` (and fold
   `schedulePublicationBodyTimeout` into `timers`), `pi-extension.ts`'s
   `Timers` copy, `page-client.ts`, `tauri-client.ts`, `boot-revive.ts`,
   `session-host.ts` stamps, `use-chat.ts`, `monitor-runner.ts`.
3. **Global-patching tests where the port already exists:** `client-wire`
   (`fetch` option), `chat-session` (controller `Timers`), `PhoneSettings`,
   `litellm-model-discovery` (`CatalogFetch` + `Clock`), and `RegionView`
   (`post` port).
3b. **Relative test dates, with the shared helper.** Add `startsAt`, `at` and
    the duration constants to `testClock`; convert the usage-limit suite first
    as the worked example, then the other test clocks merge into it and each
    area's absolute dates convert as that area's seams do (steps 5-7 below),
    largest first: examples 724, daemon 155, renderer 84. Decoder and format
    fixtures are left absolute and allowlisted with a reason.
4. **Load-sensitive tests:** the 7 elapsed thresholds (count work, or move to
   the gate/benchmarks), then the deadline-polling helpers.
5. **Make the optional seams required** (≈95 sites, alongside CQ-01), owner by
   owner, daemon first. Each owner's tests move from sleeps to
   `TestClock.advance`, which retires most of the ≈176 non-zero sleeps
   (heaviest in session-host, chat-session, machine-ssh, remote-stations,
   daemon-server).
6. **Logic with no seam:** daemon machines/ssh, supervisor and heartbeats;
   then renderer intervals and retry timers; then mobile.
7. **Stations (examples/stations/brian, ≈38 sites)** after the SDK question
   below; then the Workers-view fixtures (top-10 row 8).
8. **IO:** spawn-port unification, required `FetchLike`, the `env` record;
   filesystem per the open question.

## Acceptance

- [ ] `conversation-host.test.ts` "a usage limit" passes at any wall-clock
      time (proven by running it with the clock offset ±1 year).
- [ ] `packages/protocol` exports one `Clock` and `realClock`; `TestClock`
      satisfies it; the duplicate clock/timer types and test clocks listed
      above are gone or re-exported aliases.
- [ ] `tooling/check-clock.ts` is wired into `bun run check-deps`. It refuses a
      new direct time read, a wall-clock fallback, or a global patch/`spyOn`/
      `mock` in tests. Its allowlist names only composition roots plus
      ratcheting rows, and a stale row fails the gate.
- [ ] `testClock` offers `startsAt`, `at(offset)` and duration constants; the
      four test clocks above are merged into it. Tests express times relative
      to the injected clock's start (`start + WEEK`), and the usage-limit suite
      is the documented worked example.
- [ ] `check-clock.ts` refuses a new test that compares an absolute ISO or
      epoch literal against time-dependent behaviour. Decoder/format fixtures
      are allowlisted per file with a reason; remaining literals ratchet down
      and a stale row fails the gate.
- [ ] No test in the tree assigns `globalThis.*`, uses `spyOn`/`mock`/
      `setSystemTime`, or asserts an elapsed wall-time bound outside the
      gate/benchmark targets.
- [ ] Non-zero real sleeps in unit shards are counted by the gate and only go
      down. Target: none in the daemon owners migrated in step 5.
- [ ] Behaviour unchanged. Each step lands tests first (`bun run test`,
      `bun run check-deps`, `bun run check-types` green).

## Decisions (Brian, 2026-10-01)

- **Station clock:** the station SDK gives station code a clock, `ctx.clock`. It is catalogued so people and agents get the same seam, and station tests pass a controlled one through it.
- **Filesystem:** real temporary directories stay the test boundary for fs. Clock, spawn, fetch and env are injected; there is no `Files` interface across the daemon.
- **Time-shift run:** dropped. It patches `Date` globally, which this ticket bans; the `check-clock` gate prevents the problem at the source.

## Comments

2026-10-03 — G2 continuation at local source **`fa6b4d403`**, based on
`10217e7b3`. **The whole IO/date/gate audit remains incomplete.** This record
supersedes the older comments' remaining Workers/business-ID list, not their
dated verification receipts.

Completed owner slices include profile-owned folder/monitor IDs (`51a05cb4d`),
handoff/replacement IDs (`9450b44df`), active Workers draft/view IDs and joined
launch readiness (`541bc5356`), loader variation through the existing kit ID
owner (`27077996a`), Day report refresh through the renderer clock
(`52138cf93`), Board focus/diagram/touch clocks (`e82bfe7ce`, `4dd92ce52`), full
renderer entropy (`ba09cdd67`), captured terminal environment/full IDs
(`f78046d1a`), and owner-bound authored staging IDs (`418799b51`). Canonical
Clock/TestClock and required SDK launch identities are integrated local
prerequisites; this does not assert that the coordinator has every G2 commit.

The iframe post capability belongs to existing `client.isolatedViews`, not a
new RegionView prop/context (`e89a6719b`). Failed handoff closes both ports and
falls back; the real adapter refuses a frame without a receiving window
(`c4ca9fd42`). The actual opaque-frame gate passed at those checkpoints.

Desk focus now follows committed React state rather than two native timers
(`439569646`). Drag release uses the existing renderer clock (`71eeba761`),
**only with its required correction `d7ff9a5e2`**: logical dragging/released
fences survive provider handoff, pending releases re-arm on the new clock,
stale callbacks cannot clear a later record, and unmount cancels resources.
Two session-click regressions and a sidebar-session sibling were red on the
faulty cleanup; five focused cases and 191 adjacent cases now pass. No new
clock context, component prop, test-only override or styling was added.

Standalone completion now takes required `CompletionIo` for clock, waits,
process launch/signals and environment (`fa6b4d403`). Its real adapter freezes
the supplied environment. The existing StationIo process port carries actual
platform/arch beside pid; the two roots/factories capture them. Both completion
copies and Files/Desk availability use the unchanged predicate/platform set
with supplied facts. Tests no longer patch process platform/arch; unsupported
LSP refusal leaves file reads available, and a controlled clock proves EPERM
at exactly 2,000 ms, not 1,999. Only the authorized two acceptance generated
roots/imports/constructor bindings changed; their assertions, guard conditions,
process-exit bounds and declaration-owned LSP lifetime remain unchanged.
**134 tests across seven files pass**, all core/UI/examples type checks and
`check-deps`/runtime pass; both generated roots parse/transpile. Enabled
acceptance was not executed in this worktree and must be re-proved by the
coordinator after integration.

### Remaining G2 inventory at this source checkpoint

Read-only draft AST detection across owned shared packages and examples gives
these counts, **not approved exceptions or a complete semantic audit**:

| Pattern | Shared packages | Examples |
| --- | --- | --- |
| Absolute test-time literals | 113 sites / 31 files | 840 sites / 98 files |
| Positive real test waits | 4 / 3 | 19 / 5 |
| Elapsed test bounds | 0 | 1 / 1 |
| Detected global patches | 27 / 11 | 6 / 2 |
| Ambient clock references | 4 / 4 | 9 / 5 |
| Ambient timer references | 2 / 2 | 7 / 7 |
| Ambient ID calls | 7 / 6 | 14 / 14 |
| Ambient environment references | 12 / 4 | 46 / 20 |

The positive-wait rows are `renderer/src/chat/chat-pages.test.ts` (1),
`tend/src/terminals.test.ts` (1), `tend/src/test-support/play-fake-program.ts`
(2); and `file-authoring/typescript-completion.test.ts` (2),
`stations/brian/stations/day/tend.view.test.tsx` (1),
`stations/brian/stations/workers/desk/worker-desk.test.tsx` (12),
`stations/brian/stations/workers/tend.view.test.tsx` (3), and
`stations/station-builder/publications.test.ts` (1). The standalone native
completion suite retains the one detected elapsed bound and legacy readiness
polling; source IO injection did not silently close that test work.

Known real-boundary sites remain deliberate: protocol `timers.ts` is the
canonical real clock/timer adapter; `trace-record.ts:newSpanId`,
`page-attachments.ts:randomLeaseId` and `platform/ids.ts:randomRendererId` are
real entropy adapters whose logic callers receive an ID source; terminal
adapter roots mint complete session names; live/stock station entries bind
real IO. The native browser interval is in
`browserWindowDependencies.every`, while its consumer requires dependencies.
Atomic temporary IDs inside real filesystem adapters still need classification
under the agreed real-temp-directory test boundary; that boundary does not
approve ambient entropy elsewhere. Public platform-helper defaults keep their
existing native compatibility; completion logic no longer reads those defaults.
These reasons still require precise gate rows, not a blanket file exemption.

Still requiring ownership/classification review: kit's module-global
`askFollowThrough` wall-clock instance versus the renderer clock, PenProbe's
native diagnostic time, capability/browser/storage/instrumentation contracts,
private reader/service fallback bags, caller-visible retained excerpt IDs
(`examples/file-authoring/excerpt-store.ts:85`, not an atomic temporary nonce),
and the remaining relative-date factories.
CQ-01 records the 180 authored defaults and 13 all-optional input candidates.
Clock-start and recognized real-fallback patterns currently detect zero owned
rows, but limited alias recognition means that is not proof of absence.

### Gate is not delivered

`tooling/check-clock.ts` and `check-clock.test.ts` remain untracked/excluded.
Six behavioral scanner tests pass, but there is no reviewed allowance manifest
or package-script wiring. Read-only counterexamples prove seven misses:
transitive optional-input aliases, imported testClock aliases, destructured
timer aliases, optional IO properties, process platform patches, console
patches and non-test ambient Bun sleeps. A named startsAt constant is a false
positive absolute timestamp. Generated-source coverage and same-count
replacement of an allowed operation also need review.
No automatic baseline acceptance or debt allowance was written.

Exact evidence is preserved in the G2 worktree's `.cache/g2/`:
`clock-inventory-final.json` (path/rule/count),
`owned-clock-findings-final.json` (path/rule/line),
`station-default-sites-final.json` (owner/parameter/value),
`clock-alias-audit-expanded.json`, `clock-gate-draft-tests.log`,
`completion-io-full-green.log`, and `drag-handoff-full-green.log`.
Daemon/CLI remaining work belongs to its owner; its later dirty machine slice
and denied log/whitespace operations were not inspected or repaired here.
Source completion is separated from non-complete audit closure for the build
freeze. No remote Git, install, setup/MCP/live-state/power or permission change
occurred.

2026-10-03 — Bounded local business-ID follow-up: ask actions and mailbox
records now require the owning profile's ID source; both independent delivery
copies require a child-ID source; Station builder automatic publication
requests require its declaration-root ID source. Controlled factories prove
returned IDs, acknowledgement/reload and publication recovery. Local gates:
79 focused tests, 23 isolated delivery acceptance tests, and 3094 affected
station tests pass; 4 opt-in Linear smoke tests remain explicitly skipped;
types/dependencies pass. No shared setup writes or remote operations occurred.
Remaining business IDs are Workers database/monitor/folder/replacement/workflow
and the active New worker/view owner; filesystem staging IDs stay at their
real adapter boundary. This follow-up is separate from CQ-01 optionality.

2026-10-03 — Examples area: station clocks, waits, HTTP, process launch/signals,
environment and slot IDs are required inputs bound by station composition;
view ages and free desk/delivery IDs use the kit owners. Generic delivery,
Files, all four copied command adapters and Station builder compiler timers
were included. Local checkpoint `c9b4c4ef6` is based on the original shared
kit-ID owner `15341f5f2`; affected suite: 3121 pass, 4 explicit opt-in Linear
smoke skips, 0 fail, with type/dependency gates green. Published CQ-02 work
ends at `62441d03c`; subsequent slices are local only after the remote-write
stop. No install or reload occurred.

Remaining CQ-02 IDs: asks/mailbox records; Workers database, monitor, folder,
replacement and workflow/handoff IDs; generic delivery child labels and
Station builder automatic request IDs. Active New worker view/draft paths
remain with their preview/policy owner; custody changes are separately saved
as `7db9c99e8` / `983890512`. Temporary-file/quarantine IDs are filesystem
adapter details, not business clocks. Opt-in Linear smoke and standalone
process-fixture roots intentionally bind real IO; active Workers test fixtures
still have dated rows and one real wait to migrate with their owner.

The setup prerequisite was prepared by three-way comparison against recorded
mirror base `fb5cb2fe`, retaining configured program/model/effort, post-shell
Vertex clearing, Team-use opt-in, PR handled-review obligations and unchanged
settings. All eight isolated candidate controllers/source captures and their
semantic type-check passed. Applying even this local source-only mirror was
denied by the safety classifier and was not retried; ai-sharing was not
changed. Tend/ai-sharing pushes and dev-brian pulls remain paused. The earlier
real-state test incident is recorded in the release QA ledger; prior real asks
contents remain unknown.

2026-10-03 — Daemon/CLI checkpoints now require clocks/timers for RPC spans,
request bodies, stream transfers, session/mail/comment/request stamps,
account sign-in, boot revival, supervision, PTY heartbeat/stop, model discovery,
and remote update-hold readiness; require conversation/Pi/account environments
and conversation/session/mail/comment/request/stream identities; and inject
model-discovery/account process launches. Roots bind real adapters; tests use
`testClock` and seeded ids through the same parameters. Shared deadline and
stream callers were migrated without changing wire payloads. Last published
checkpoint: `5477f3fc9`; remote-hold checkpoint `5819c1290` is local only because
remote publication was denied. At that exact local source head, the unchanged
full daemon/CLI rerun reports **3,712 pass, 96 guarded Linux contract skips,
zero fail**. The earlier red run crossed a 588-second clamshell sleep and
reported a 586-second `phone-home-sidecar` activation timeout plus late
`ECONNRESET`; local-base/current socket-readiness comparisons and 15 isolated
suite reruns pass. See the integration QA record for the retained evidence.
This is not completion of the whole IO audit.

Remaining production clock/timer/id/environment/default sites in this scope:
**90** (non-test/non-gate source, excluding test-support; a `Bun.sleep` fallback
and its reference count once). Of these, 25 are bootstrap/CLI/Pi-entry or real
adapter bindings, six are standalone maintenance-root bindings, and two are
zero-delay ordering yields. **57 remain to migrate**, not silently approved:
child/transport clock defaults; files/provisioner/SSH/remote-supervisor clocks
and ids; remote-hosting/ownership temporary ids; phone pairing/device/relay/
seal clocks, ids and environment; runtime foreign-join/liveness defaults;
grant-store/journal ids; session inherited PATH and PTY environment; state
writer/layout/owner-file ids and clocks; preflight environment/timer defaults;
station loop/build/hosting/pin defaults and ids; and daemon-channel clocks.
The separate protocol transfer-id source is also pending. These require more
owner/caller slices, including the paired optionality pass; external publication
remains paused. The 425 filesystem calls keep the explicitly agreed real-temp-
directory boundary, and ten direct process calls belong to bootstrap or named
process adapters. No cross-daemon `Files` interface was added, no installed or
live state was touched, and no new global mocks were introduced.

2026-10-03 — Parked code head **`c8e8a2d54`** after the paired optional-IO
constructor slices: liveness, device-session clocks/entropy, relay environment,
and state-writer clock are now explicit. The normalized current scan has
**88** ambient clock/timer/id/environment/default sites: **36** composition-
root/real-adapter/zero-delay-ordering sites and **52 still requiring owner
migration**. The exact grouped production paths below are all under
`apps/daemon/src/`; numbers are source lines at this checkpoint. No unresolved
row is called an allowed exception merely because tests pass.

| Remaining owner path | Lines | Why left at the parked checkpoint |
| --- | --- | --- |
| `conversations/child.ts` | 130, 152 | Clock/Timers defaults require child and driver caller migration. |
| `conversations/conversation-pages.ts` | 241 | Pager incarnation still defaults to ambient entropy. |
| `conversations/transport-client.ts` | 137 | Driver timer default still needs explicit owner wiring. |
| `machines/machine-files.ts` | 114, 121, 144, 347, 349 | Clock/timer and file-id/temp-id sources remain. |
| `machines/machine-provisioner.ts` | 1116, 1117, 1579, 1582, 2181, 2187 | Readiness sleep/clock and staging/lock/generation ids remain. |
| `machines/machine-ssh.ts` | 147, 550 | Retirement/pool sleep defaults remain; command/drain timers are injected. |
| `machines/remote-hosting.ts` | 277, 1003, 1108 | Staging/publication temporary ids remain. |
| `machines/remote-machine-supervisor.ts` | 70 | Supervisor clock still has a wall-time fallback. |
| `machines/remote-maintenance-bootstrap-ssh.ts` | 251, 252 | Phone-readiness retry logic still reads wall time outside its root binding. |
| `machines/remote-ownership.ts` | 262, 289 | Ledger replacement temporary ids remain. |
| `phone/phone-gateway.ts` | 203, 667, 965 | Pairing/gateway now defaults and paired-device id remain. |
| `phone/relay-link.ts` | 144, 147 | Relay clock/timer defaults remain. |
| `phone/seal-client.ts` | 88 | Sealed-client timer default remains. |
| `phone/sealed-door.ts` | 68, 69 | Door clock/timer defaults remain. |
| `runtime/foreign-work.ts` | 49 | Bounded foreign-join timer default remains. |
| `sessions/grant-journal.ts` | 222 | Journal id source still defaults to entropy. |
| `sessions/grant-store.ts` | 231 | Grant id source still defaults to entropy. |
| `sessions/session-host.ts` | 739 | Inherited PATH default remains; file is released to accepted-account owner. |
| `sessions/terminal-attachments.ts` | 37 | Real PTY environment still needs an explicit inherited record. |
| `state/owner-file.ts` | 50 | Atomic owner-file temporary id remains. |
| `state/station-layout-migration.ts` | 128 | Layout migration temporary id remains. |
| `stations/loop-host.ts` | 81 | Loop timer default remains. |
| `stations/program-preflight-runner.ts` | 46 (two references), 208 | Version-probe environment/timer defaults remain. |
| `stations/station-build.ts` | 209 | Build timer default remains. |
| `stations/station-hosting.ts` | 777, 3414, 3854, 3903 | Hosting timer and reload/customization/settings ids remain; active launch-preview owner is excluded. |
| `stations/station-pin.ts` | 148 | Pin staging id remains. |
| `transport/daemon-channel-client.ts` | 419, 420 | Channel clock/timer defaults remain; active preview decoder owner is excluded. |

The protocol encoder transfer id (`packages/protocol/src/stream-objects.ts:143`)
is additional shared work, not included in the daemon/CLI count. The paused
broader CQ phase also excludes active `agent-policy.ts`,
`managed-model-discovery.ts`, `agent-settings.ts`, and launch-preview schema/
projection owners. No nonoptional ambient domain IO is declared complete;
parking follows the required release-unblock priority, not a safety bypass.
All later CQ commits remain local after the publication denial.

2026-10-02 — Shared packages pass (kit, renderer, protocol, boards, tend).
Pushed to main 4a3b96321…9b3e7e1a4:
- The page client requires `fetch`, `timers`, `now` and `leaseId` (top-10
  row 6). `client-wire` no longer patches `globalThis.fetch`, and the
  `randomUUID` patch is gone.
- The chat controller requires `timers` and `mintId`, and so does the
  draft's debounce. The backoff test steps a `testClock` instead of patching
  `globalThis.setTimeout` (row 4), and every real sleep in `chat-session.test`
  is now a clock advance.
- `PhoneSettings` (row 5), `StationPage`, `AccountSettings`, `SessionSurface`,
  the `Shell` and `App` toasts and deadlines, and the kit tail loader and
  sheet demo all arm on `useTimers()`. Ages read the shell's minute clock
  (`useNow`).
- `StationPresenter` props carry a required `now`.
- The renderer has one id source, `IdsContext`/`useMintId` in
  `platform/ids.ts`. Board, shape, group, window, tab and new-station ids
  are drawn from it.

Left on purpose:
- Seam definitions (`realTimers`, kit `hostTimers`, shell `clock.ts`,
  `program-menu`, `presence`, `phone-connection`, `combined-model-picker`,
  BoardCanvas `REAL_TIMERS`, `mintId`, `randomLeaseId`, `newSpanId`) and
  roots (`live.tsx`, the phone entry).
- Zero-delay ordering (`App.tsx` drop, `use-pane-drag`).
- Optional seams with a wall-clock default (CQ-01): `sidebar-model`,
  `palette-index`, `device-credential`, `SessionPane.crumbOf`,
  `BoardComments`, kit `chat.tsx`, `ask-follow-through`, the `view.tsx`
  `useNow` fallback, `own-window-browser`'s `every`, protocol `deadline.ts`,
  and the React contexts' wall-clock defaults.
- `stream-objects.ts`'s transfer timer and id belong to the daemon pass,
  since its callers are daemon/CLI.
- The packages/tend program adapters (`terminals.ts` spawn env and session
  name, `agents.ts` `--session-id` and the `OPENCODE_CONFIG_CONTENT`
  fallback) are SDK-surface adapters and wait on the `ctx.clock` / spawn-port
  decision.
- `RegionView.test` `spyOn(contentWindow.postMessage)` needs a frame `post`
  port.
- `PenProbe` is a diagnostic probe.

2026-10-01 — Brian's correction: absolute test dates are converted to times
relative to the injected clock even though they don't break today, because
agents copy patterns (proposals 7-8, step 3b, two acceptance items).

2026-10-01 — Filed from Brian's ruling. The audit was run on main at e0d26369c,
with the full suite at clock offsets 0 / +30 d / +365 d and a −6 h targeted
run. CQ-01 (optionality and defaults) lives on unmerged branches today. This
ticket adds the `Code quality` section to the index on main, and CQ-01's row
joins it when that branch lands.
