# CS-03 — Put a deadline on every connection wait and name the states

ID: CS-03
Status: ready-for-agent
Type: task
Created: 2026-09-09
Blocked by: [CS-01](01-diagnostics-and-fatal-errors.md)
Spec: [Core stability](../spec.md)

## Problem

Five waits have no deadline, and each one parks a machine, the phone line or a
conversation forever with no `reconnecting` frame: the native line's
`head_rx.await` (`connection/line.rs:308`, no client ping, so a Wi-Fi→LTE roam
hangs every fetch and the keeper never redials), the board-stream header fetch
(`transport/daemon-channel-client.ts:693-695`), the proxied conversation stream
(`:663-679`, masked by 60 s keepalive blanks from `daemon-server.ts:1337`), the
relay dial with no hello timeout (`phone/relay-link.ts:248-370`) and the relay's
wait on the home's head (`apps/relay/relay-core.ts:857`). Protocol refusals
collapse to "unreachable" without a log (`daemon-channel-client.ts:932`), and
local errors are reported as "The machine is unreachable."
(`machine-provisioner.ts:982`). Zed, VS Code and T3 users' loudest complaint is
"it said disconnected and offered nothing"; Tend today says nothing at all.

## Outcome

No wait on a peer is unbounded. The connection has named states that the desk
and phone render, missed heartbeats are tolerated before a line is declared
dead, and a stall becomes a visible reconnect rather than a silent hang.

## Acceptance criteria

- [ ] Every site above races a deadline through one shared wrapper (CS-06's
  `withDeadline`) and reports a transport failure that the supervisor sees;
  the native line gets a per-request deadline, a body idle timeout and a
  periodic ping from the writer task; the relay answers 504 when the home does
  not.
- [ ] One typed connection state per machine and per phone line —
  connected, heartbeat-missed{n}, reconnecting{attempt}, reconnect-failed,
  exhausted, daemon-not-running — carried in the frame the renderer already
  reads (`state/snapshot-merge.ts:214-217`) and in the phone's status.
- [ ] Liveness declares dead after several missed heartbeats (5 s interval,
  dead at 4–5 misses, configurable), never one; the redial schedule has a long
  grace window and re-arms on wake-from-sleep and network-path change from the
  Rust shell.
- [ ] Refusals and skew are logged once per streak and surfaced as their own
  state detail; local artifact, validation and plan errors carry a `cause`
  instead of "unreachable".
- [ ] The LineKeeper dials outside its mutex and shares one in-flight dial;
  the relay-link enters a terminal failed state on `refused` instead of
  redialing forever; `machines.upload` forwards under a body-sized deadline.
- [ ] `docs/architecture.md` §10 and `docs/mobile-connections.md` describe the
  states, the heartbeat numbers and the fact that reconnect restarts a stream
  from a whole snapshot (today's text implies catch-up).

## Open questions / prerequisites

Per-stream sequence numbers with replay (VS Code's PersistentProtocol, Eternal
Terminal) would let a reconnect resume instead of re-snapshotting. Decide after
the deadlines land whether the conversation stream needs it; the board stream
restarts whole by design.

## Comments

2026-09-09 — Opened from the core stability audit. External evidence: Zed
`crates/remote/src/remote_client.rs`, VS Code `ipc.net.ts`, T3 Code #3054.
