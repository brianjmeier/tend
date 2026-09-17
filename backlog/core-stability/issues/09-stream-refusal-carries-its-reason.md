# CS-09 — A refused stream object says why, instead of reading as a dead socket

ID: CS-09
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-17
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Backpressure is narrated to the user as a dropped connection, and nothing
logs it.

`createStreamObjectConsumer` erases the reason on the way out
(`packages/protocol/src/stream-objects.ts:197`):

```ts
if (error instanceof StreamObjectError && error.code === "resource-busy" && options.allowTruncatedClose) options.onClosed?.()
```

A `resource-busy` refusal becomes a clean `onClosed()`. By the time
`remote-machine-supervisor.ts:178` sees it, the stream merely "ended without
an error to name", so it publishes
`{ kind: "reconnecting", attempt: 1, reason: "transport" }`
(`:183`), which `connection-state.ts:153` renders as **the connection
dropped** — the same sentence a genuinely dead socket produces. Neither daemon
writes a line: the refusal is a wire frame and then gone.

Found 2026-09-15 on alpha.30 and reproduced on demand in ~6 s: the board
stream ended with
`{"type":"failure","code":"resource-busy","message":"Object compression is
busy…"}` while the SSH master held the same pid for 2h41m, its channel count
never moved, round trips stayed at 0.5 s, and the remote daemon's uptime
spanned every episode having logged nothing. (The trigger that saturated the
pool — every Pi agent holding a full board stream — is its own fix; this
ticket is about the refusal being unreadable when it happens.)

Two PRs have since removed *producers* of the refusal rather than fixing the
erasure: #219 gave the codec pool a patient admission, #223 gave the encode
budget `reserveOrWait`. That is a coverage list kept in sync by hand, and it
is **already out of sync** — the decode side never got a waiting admission:

- `stream-objects.ts:229` — `const release = budget.reserve(r.decodedBytes)`,
  the synchronous refusing admission, against the process-wide `sharedBudget`
  (`:69`, `STREAM_DECODE_MAX_BYTES` = 64 MiB).
- Consumers reading with `allowTruncatedClose: true`:
  `apps/daemon/src/transport/daemon-channel-client.ts:887` (a remote
  machine's board stream — the exact path in the incident above),
  `packages/renderer/src/boards/board-stream.ts:674`,
  `packages/renderer/src/chat/chat-stream.ts:177`.

So contending the shared decode budget reproduces the identical banner from
the inbound direction, and the `allowTruncatedClose` `resource-busy` branch is
**not** dead code that #219/#223 made removable.

## Outcome

A consumer can tell "the peer pushed back, this will clear" from "the socket
died", whoever refused and on whichever side. The desk says which one it is,
and an operator can find the episode in `daemon.log` afterwards.

## Acceptance criteria

- [ ] A `resource-busy` refusal reaches the consumer as a distinguishable
  outcome rather than a bare `onClosed()` — a reason on the close, or a
  separate callback — so no future refuser has to be converted to a waiting
  admission to stay readable.
- [ ] `remote-machine-supervisor.ts` maps that outcome to a connection state
  that is not `reason: "transport"`. Either a new `ConnectionFailureReason`
  whose clause says the peer is pushing back, or an existing one that does not
  read as a dead socket; `connection-state-cases.json` pins the sentence.
- [ ] The desk shows that sentence, and a test proves a backpressure close and
  a transport close produce different text for the same subject.
- [ ] The episode is spoken once into `daemon.log`, as `object-encoding.ts`
  already does with `speakOverloadOncePerEpisode`. The budget lives in
  `packages/protocol`, which has no reporter — `createStreamObjectBudget`'s
  return type carries `waitingCount` for a daemon-layer line to read.
- [ ] Decide the decode side explicitly and write the decision down: either it
  gains a waiting admission like the encode side, or it stays refusing because
  decode-time backpressure has different safety implications — with the reason
  now carried, refusing there is survivable.
- [ ] A test fills the shared decode budget and asserts the remote board
  stream's consumer reports backpressure, not a dropped connection.

## Open questions / prerequisites

- **Does waiting on decode deadlock?** The encode side may wait because its
  object is already serialized and its release is a `finally` away. On decode,
  room is freed by transfers that are themselves mid-flight; a waiter that
  blocks the read loop that would release the budget is a different shape.
  Settle this before copying `reserveOrWait` inbound.
- Should `allowTruncatedClose` survive at all once the reason is carried? Its
  other branch (`:202`, a stalled transfer) is a separate concern that may
  want its own name.
- The renderer's two consumers (`board-stream.ts`, `chat-stream.ts`) decode
  from the local daemon over the native bridge. Worth checking whether they
  share `sharedBudget` with the daemon's own decodes in the same process, or
  whether the app's is a separate 64 MiB.

## Comments

2026-09-17 — Opened from the live diagnosis behind #219 and #223. Both of
those close producers of the refusal; this one is the general fix neither took,
and the decode-side gap that proves the per-producer approach does not hold.
Evidence for the incident is in the #223 description: reproduction command,
the wire frame, and the transport measurements that ruled out a real drop.
