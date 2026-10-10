# IH-04c — A hold that waits for idle, one idle predicate, `leaseOpen`, Switch now on the Mac (S3)

ID: IH-04c
Status: done
Type: task
Created: 2026-10-08
Priority: high
Blocked by: IH-01 (shares `daemon-sidecar.ts`; serialize `station-hosting.ts` edits with IH-06 and `machine-provisioner.ts` edits after IH-03)
Spec: [install-handover](../spec.md) §2.3 (the waiting hold, cutover and budget)

## Why

Today's update hold is a 30 s refusal: `prepareUpdate` takes the lease
*before* the settle loop (`apps/daemon/src/conversations/conversation-host.ts:1088-1092`),
so every send is refused while it waits (`:1076-1078`), it gives up at 30 s
(`:1093-1096`), the shell reads exactly one 43-byte line under a 35 s
timeout (`native/tend-shell/src/desktop/updates.rs:41, 62-77`), the route
403s any query string (`apps/daemon/src/transport/daemon-server.ts:1286-1288`)
and awaits `prepare` before a stream exists (`:1294-1297`), and on failure
`updater.rs:336-347` records a message and returns `Err` with nothing
re-armed — "postponed" means press again. "Idle" counts conversations only
(`conversation-host.ts:1079-1082`); every recent SIGTERM aborted remote work
(`13:47:13` and `14:01:17` `host.sync aborted`, `14:45:08` a deploy → exit 1)
and a deploy is uninterruptible (`machine-provisioner.ts:3376`). `Switch now`
does not exist on the Mac: `prepareForcedUpdate` is wired only when
`machineId !== "local"` (`daemon-sidecar.ts:710`; the Mac's
`/v1/update/force-hold` answers `Updates are unavailable`,
`daemon-server.ts:1293`). After the bundle swap and before the drain, the
old daemon's `process.execPath` (`station-discovery-worker-client.ts:52-54`)
and `Resources` (`machine-provisioner.ts:1905+`) point at the new build.

## What

- `GET /v1/update/hold-when-idle` streams at once and keeps streaming
  `waiting <conversations> <remote operations> <deploy|none>` every 5 s
  until the daemon is idle, then `ready <lease>`; nobody's send is refused
  while it waits. Idle = conversations idle AND no admitted remote
  operation AND no deploy in flight.
- `Switch now` works on the Mac (the forced hold) and says `waiting for
  dev-brian's deploy` while a deploy it cannot interrupt finishes.
- While a lease stands, hosting refuses reloads and skips polls and the
  provisioner refuses deployments, so nothing re-enters the swapped bundle
  before the drain.
- The shell reads lines until `ready`, treats EOF before `ready` as a
  re-check, and surfaces a `Waiting` phase with the reason.

## How

- One predicate in `daemon-sidecar.ts`: `updates.idle()` =
  `conversations.activeForUpdate() === false` (`:1079-1082`) AND
  `remoteStations.admittedOperations() === 0` (expose the counter at
  `remote-stations.ts:1891`) AND `machineGateway.deploying() === false`
  (expose `deploying` at `machine-provisioner.ts:3370`); and
  `updates.leaseOpen()` = a lease is held.
- `daemon-server.ts`: new route `hold-when-idle` (no query; the existing
  route keeps its 403) as an observer stream — `admitStream` opens the
  response first, writes `waiting …` lines from the predicate every 5 s on
  the injected timers, and only when idle calls `conversations.prepareUpdate`
  with no deadline (the lease is taken after the wait), then writes `ready
  <lease>`. Close semantics unchanged (committed close drains,
  `:1308-1312` → `daemon-sidecar.ts:711-714`).
- `conversation-host.ts:1083-1103`: `prepareUpdate(signal, waitMs | "idle")`
  — for `"idle"` the lease is set after the loop and the loop has no
  deadline; `assertUpdateOpen` (`:1076`) therefore refuses only once the
  lease stands (the seconds between `ready` and the swap).
- `daemon-sidecar.ts:710`: wire `prepareForcedUpdate` on the Mac too; the
  forced route reports `waiting for <machine>'s deploy` lines until
  `deploying()` is false (it cannot interrupt one).
- Lease refusals: `station-hosting.ts` `reload` (`:3705`) and the poll tick
  refuse/skip with `Tend is switching builds` while `updates.leaseOpen()`;
  `machine-provisioner.ts` `deployDaemon` refuses likewise.
- `updates.rs:62-77`: a chunked line parser (`waiting` lines update the
  snapshot's `waiting: { conversations, remote, deploy }`; `ready` yields the
  permit); 15 s keepalive timeout replaces the 35 s read timeout; EOF before
  `ready` → `Err(ReCheck)` which the owner maps to a re-check, not a failure.
  `updater.rs:336-347`: `Phase::Waiting { reason }`.

## Tests

- `daemon-server.test.ts` (+ `daemon-server-private-socket.test.ts`): with
  a fake conversations host reporting busy then idle on an injected clock,
  the route streams two `waiting` lines then `ready`; sends are admitted
  during the waiting lines; a query string on the old route still 403s;
  the forced route on a daemon whose gateway reports `deploying` streams
  `waiting for <machine>'s deploy` until it clears.
- `conversation-host.test.ts`: `prepareUpdate(signal, "idle")` takes no
  lease while a turn runs (a send during that time succeeds) and takes it
  the moment the turn ends; cancel before idle leaves no lease.
- `daemon-sidecar.test.ts`: `idle()` is false while a fake remote operation
  is admitted or a fake deploy is in flight, true otherwise; the Mac wires
  the forced route.
- `station-hosting.test.ts`: a reload during an open lease is refused with
  the sentence and the poll tick skips; `machine-provisioner.test.ts`:
  `deployDaemon` refuses during a lease.
- `updates.rs` tests: the line parser handles chunk boundaries inside a
  line, keepalive resets the timeout, EOF before `ready` maps to re-check.

## Done when

- `bun run test core machines stations`, `cargo test` green; `test:gate`
  green (the packaged-daemon test exercises the new route end to end: open
  hold-when-idle with a running fake conversation, finish it, assert
  `ready`).
- Fault harness (`tooling/verification/fault-harness`): a daemon SIGTERMed
  with a hold committed drains cleanly (exit 0) with `remote operations 0`
  in its last stamp.

## Ref

Spec §2.3 "The waiting hold", "Cutover and budget".

## Comments

- 2026-10-09 (land): Done. Landed on main: `GET /v1/update/hold-when-idle` streams `waiting <conversations> <remote> <deploy|none>` every 5 s on the injected timers and takes the lease only once conversations, admitted remote operations and deploys are all idle (another standing lease counts as busy), so no send is refused while it waits; `prepareUpdate(signal, "idle")` sets the lease after the loop. One idle predicate and `leaseOpen()` in `daemon-sidecar.ts`. The forced hold is wired on the Mac and streams `waiting for <machine>'s deploy` until an in-flight deploy lands. While a lease stands, hosting refuses reloads and skips polls and the provisioner refuses deploys with `Tend is switching builds`. The shell reads hold lines with a 15 s keepalive, shows `Phase::Waiting { reason }`, treats EOF before `ready` as a re-check, and a canceled wait shuts the socket so the daemon closes its hold. SIGTERM/SIGINT drains stamp conversations, remote operations and deploy. Also landed `fix(machines)`: attachment tests read free storage from an injected source (they failed on the near-full disk). Tests: `daemon-server`, `conversation-host`, `daemon-sidecar`, `station-hosting`, `machine-provisioner` suites, shell `cargo test`, `test:gate` (packaged daemon runs hold-when-idle against a real conversation over the real socket), and the fault harness (a SIGTERMed daemon with a committed hold drains with exit 0 and `remote operations 0` in its last stamp); `check-types`, `check-deps`. Left for Brian: nothing in "Done when" needs the daily driver; installed-app QA of the Waiting phase and Switch now on the Mac waits for the next alpha install.
- 2026-10-09 (simplify pass): The idle predicate now lives in one place: `ConversationHost.holdIfIdle()` checks its conversations and any standing lease and takes the lease in the same synchronous step, and `createUpdateHolds` (`bootstrap/update-holds.ts`) adds remote operations and deploys; the server only loops and speaks the lines, so the post-lease re-check and the `number | "idle"` union are gone. The packaged-gate case in `tests/acceptance/conversation.gate.ts` runs `startDaemonServer` and the conversation host in-process, not the sidecar; the sidecar's wiring with a turn running is not exercised there, only its idle path in the fault harness. The SIGTERM line stamps what was running when the drain began, which is what "draining with" says. A second hold-when-idle while another lease stands still writes `waiting 0 0 none`: the shell's parser takes exactly three fields (`native/tend-shell/src/desktop/updates.rs` `hold_line`) and the desktop adapter exactly three keys, so naming the other hold is a wire change on the shell side, left to that area.
