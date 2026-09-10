# Fault-injection harness for reconnect and restart

`tooling/verification/fault-harness/` drops, stalls, roams and restarts the
pieces between a client and a daemon and asserts what the person sees (the
typed `ConnectionState` and the `reconnecting` frame, CS-03) and what
survives. Every case drives the real code — the channel client, the machine
supervisor, the snapshot merger, the sealed line and its keeper, the state
writer, the stop ladder, the runtime's drain, the relay core, the home link
— through a seam it already has; nothing here re-implements a client. The
CI job is `.github/workflows/fault-harness.yml`: the smoke variant on every
pull request, the long variant by hand for PERF-04.

## Commands

```sh
# The smoke variant, what CI runs (about ten seconds):
bun test tooling/verification/fault-harness

# One file at a time:
bun test tooling/verification/fault-harness/reconnect.test.ts     # the mock transport
bun test tooling/verification/fault-harness/real-socket.test.ts   # a real daemon behind a forward
bun test tooling/verification/fault-harness/cases.test.ts         # the named cases

# The native line against its mock door (the shared CARGO_TARGET_DIR is the
# repository's convention; GTK/WebKit development libraries are needed to
# build the crate). tauri-build wants every sidecar binary and resource in
# tauri.conf.json on disk first: on a checkout without `bun run
# build:sidecar`'s artifacts, stand-ins from the config (a real artifact
# already there is kept):
bun run prepare:native-placeholders
cd native/tend-shell && cargo test --test fault_harness

# The long variant (PERF-04): the three kills repeated for that many minutes,
# the worst frame and clear times printed at the end.
TEND_FAULT_HARNESS_SOAK_MINUTES=120 bun test tooling/verification/fault-harness/real-socket.test.ts
```

The loopback OpenSSH variant runs only where `ssh 127.0.0.1 true` succeeds
without a prompt (`BatchMode=yes`); anywhere else its suite is skipped by
name with the reason in the title and printed once — never silently. The
Unix-socket stand-in needs nothing and is what CI runs.

## The mock transports

`mock-channel-transport.ts` is an in-process daemon behind the channel
client's one seam, its Unix `fetch` (Zed's `transport/mock.rs` pattern). It
answers `/v1/health`, the board stream (hello, status, snapshots) and
`/v1/rpc/*`, and is told to fail:

| Control | What it does in the field |
| --- | --- |
| `simulateDisconnect()` / `restore()` | every open stream errors as a reset socket; every connect is refused until restored |
| `stallHeaders()` | the connect is accepted and the response head never comes — a wedged tunnel |
| `stallBody()` | the head and the hello come, then silence — the half-dead tunnel |
| `dropHello()` | the body opens with the status line and no hello — a peer speaking wrong |
| `changeAddress(next)` | the daemon listens elsewhere; the old path answers nobody — a forward that moved |
| `setBuildId(id)` | the next hello names another build — skew |

`native/tend-shell/tests/mock_door/mod.rs` is the same for the native line: a
WebSocket pipe door on loopback speaking the home's half of the seal
(`HomeSeal` in `seal.rs`, the port of `seal.ts`'s `homeSeal`), with
`simulate_disconnect` / `restore`, `behave(StallHead | StallBody |
DropHello | Answer)`, `change_address` and `pause` (the socket stays open,
nothing is answered — pings included).

## What each case proves

### `reconnect.test.ts` — the desk over the mock transport

| Case | Proves |
| --- | --- |
| a dropped socket narrates reconnecting, the last output stands, the recovered stream clears it | The state sequence is `connected → reconnecting{1, transport} → reconnect-failed{1, transport} → reconnecting{2, transport} → …`; the first frame reads `… is unreachable. Reconnecting (the connection dropped).` and later ones count the attempt; the redial climbs the real ladder (100, 200, 400 ms…); every session's card slots — the output the person was reading — stand unchanged under the frame; the recovered stream publishes a later revision and the frame clears. |
| a request during the drop is refused within its deadline, never parked, and answered after recovery | An RPC on a dead socket answers `The machine … is unreachable.` with `reason: transport` at once; one on a socket that accepts and never answers ends at the unary deadline with `reason: deadline`; the same request succeeds once the daemon is back. Pending requests are not replayed (CS-03 decided against replay); they are refused fast and the caller retries. |
| a tunnel that accepts the connect and never answers the head | The board stream's header fetch is bounded (`requestTimeoutMs`) and reads `deadline`, not a parked machine (audit §2, `daemon-channel-client.ts:693`). |
| a stream that says hello and then falls silent | The idle bound ends it, and it reads `deadline` — the harness found this read as `refused` and the client was fixed. |
| a stream that opens without its hello | A protocol refusal reads `refused`, is logged once per streak, and the frame says the daemon refused. |
| a forward that moved | Three failed opens re-deploy the machine; the provisioner re-probes at the forward's new address; the output stands throughout and the state ends `connected`. |
| an older remote build | Reads `skew` in the state and `the daemon is another Tend build` on the frame; the machine keeps reconnecting and the output stands (in production the provisioner upgrades an older daemon before a stream is opened, CS-04). |
| a newer remote build | Adopted on the hello (CS-04's same-or-newer rule): the stream reconnects, the state returns to `connected`, no `skew` failure is recorded and the output stands. |
| past the grace window | The same failure reads `exhausted{attempts}` after `RECONNECT_GRACE_MS`, and the redial keeps going: the frame clears when the daemon is back. |

### `real-socket.test.ts` — a real daemon behind a real forward

A real remote Tend daemon (the sidecar as a process, its durable state apart
from its runtime socket, hosting nothing) behind a forwarded Unix socket,
read by the desk's real client, supervisor and merger with the real redial
schedule. The desk declares the context it expects on the machine, and the
merger narrates the machine's state on it — exactly what a declared context
shows while its machine has not answered. (A hub daemon's merged stream
carries its own `machinePins`, which the strict channel client rightly
refuses, so the daemon here is the remote kind.)

| Case | Proves |
| --- | --- |
| the daemon's snapshot reaches the desk through the forward | The real hello, status and snapshot cross a real forward; state `connected`, frame clear. |
| killing the daemon (SIGKILL, no drain) | The frame appears at once (`the connection dropped`) and clears within the schedule once a restarted daemon answers (measured: about 200 ms after its health answers). |
| killing the master | Every forwarded connection dies with it; the frame appears and clears once a new master holds the forward. |
| cancelling the forward | The path is gone and the connections through it are dropped; the redial finds nothing, and the re-installed forward clears the frame. With OpenSSH, `-O cancel` leaves established channels alive, so the stream is dropped with the daemon in that variant and the forward's absence is what the redial meets. |
| soak | `TEND_FAULT_HARNESS_SOAK_MINUTES` repeats the three kills for that long and prints cycles, worst frame time and worst clear time; a clear past twice the ladder's cap fails. A one-minute run in this sandbox: 186 cycles, worst frame 37 ms, worst clear 249 ms. |

The stand-in (`forward-stand-in.ts`) is one Bun process holding a Unix
listener: the process is the master, the listener is the forward
(stdin `cancel` and `install` commands control the forward; SIGKILL still kills the master). The OpenSSH variant is a
ControlMaster (`-M -S <control> -N -L <forward>:<daemon>`) with the forward
cancelled and installed through the control socket, as `machine-ssh.ts`
does.

### `cases.test.ts` — the named cases

| Case | Proves |
| --- | --- |
| a corrupt state document | Not a boot failure (CS-05): the file is renamed aside as `<name>.rejected-<stamp>`, the reason (`… is not valid JSON.`) and both names go to the daemon log, and the writer commits an empty document; a later truncated file is set aside the same way and the daemon boots from the kept generation. |
| a document written by a newer build | A newer `schemaVersion` is refused at open with both versions and both builds named and the file left exactly where it is (no quarantine, no older generation consulted); a newer `buildId` at the current schema is refused by the same `StateDocumentNewerError` on build order (CS-04's order on the CS-05 envelope: `was last written by build X; this build (Y) is older and refuses to write it`); a build id that is not a version orders nothing, and that document is read. |
| a draft survives the writer's restart | A conversation's unsent draft is the document's: written through the writer, it is there after close and reopen. (The draft rides the conversation stream, never the board snapshot, so the mock-transport cases cannot see it.) |
| a child that ignores TERM | `stopByLadder` climbs to KILL after the rung's grace and observes the exit. |
| a polite child | Leaves on TERM; the ladder never climbs. |
| a unit restart that TERMs only the daemon | `KillMode=process` signals the daemon alone; the runtime's drain still takes the owned child down (`startOwnedSubprocess` registers it on the runtime). |
| a unit restart that KILLs the daemon | The owned child is orphaned and nothing adopts it. CS-04 decided this on purpose: a pi child speaks over its parent's stdio, so no successor adopts it; the drained stop reaps it and the next boot reports it gone and revives it. An unclean KILL skips the drain, which is what this case pins. |
| a home the relay refuses | The home link enters its terminal `exhausted` state, `status.detail` names the refusal (`home not allowed`), no further dial is made, and `connect()` by hand dials again. |
| a phone's line to a home that is away | The pipe is closed `4502 home-away` before a home is there, and an open line is closed the same way when the home leaves; the native line reads that code as `daemon-not-running` (`line.rs`, pinned there). |
| the hosts door's authentication grace | The relay core arms `RELAY_AUTH_GRACE_MS` itself, so the Worker's Durable Object closes a silent socket `4401 auth first` as the Bun relay does — the audit's "the Worker never expires an unauthenticated socket" (`worker.ts:90`) — and a socket that leaves first disarms it. |

### `native/tend-shell/tests/fault_harness.rs` — the native line

| Case | Proves |
| --- | --- |
| a dropped socket | A request whose head is pending fails with the line (`Closed{1006}`), never parks; the state reads `reconnect-failed{attempt, transport}` with the attempt counting dials since the line was last up; a refused dial counts; the next request after `restore` redials on one dial. |
| a head that never comes | `Timeout{the answer's head}` at the head deadline; the home is told to stop; the line stays alive and answers the next request on the same socket. |
| a body that falls silent | `Timeout{the answer's body went silent}` at the idle bound; the ended body stays ended; the home is told to stop. |
| a door that never says welcome | `Dial(the home did not answer the hello in time)` at the handshake deadline (now in `LineDeadlines`); the state reads `reconnecting{1}` while the dial is in flight and `reconnect-failed{1, deadline}` after. |
| a door that moved | The nearest door refuses and the next answers on one dial; `connected` again. |
| a home that stops answering pings | `heartbeat-missed{n, of}` is narrated below the policy's count (the harness found `{of, of}`, which the union refuses, and the line was fixed), then the line is dead at the count and reads `reconnect-failed{1, deadline}`. |

## What the harness does not prove

- Nothing here is authenticated SSH to another host, packaged artifacts or a
  provisioned remote: the real-socket variant forwards a Unix socket on one
  machine, and the OpenSSH variant needs a loopback sshd.
- The reading daemon's pieces are wired by the harness (a health probe and a
  client for the forward stand in for the provisioner); the coordinator's
  `host.sync`/`host.activate` path is covered by its own suites.
- Version skew (CS-04) and the state document's quarantine and ladder
  (CS-05) are exercised as they landed on `main`.
- The soak measures frame and clear times, not memory or descriptor growth;
  PERF-04 pairs it with `runtime-resources.ts` for that.
