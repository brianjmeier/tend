# 02 — The wire scaffold

Status: resolved
Blocked by: 01
Plan: §7 (the wire), §12 (uds.rs allowlist, caps)

The daemon's HTTP surface over its unix socket, replacing the stub from
the inside out: the envelope, the stream, health, and the
`POST /v1/rpc/<name>` procedure namespace with the invocation store.

## What must be true

- Every stream line wears `{protocolVersion, daemonInstanceId,
  streamId, sequence, type}`; `hello` (buildId) and `status` ("ready")
  open the stream once; snapshots follow, coalescible to latest.
- `/v1/health` answers `{protocolVersion, daemonInstanceId, buildId,
  status}`.
- `POST /v1/rpc/<name>`: JSON in, JSON out; errors are status 400
  `{"error":{"message":"…"}}` — speakable, nothing more.
- Any call may carry `invocationId`; a repeated id answers the stored
  result; stored answers live in the state document (survive restart,
  errors replay, duplicate-mid-run waits for the first answer).
- Wire vocabulary re-cut: old-world tables go; envelope keys, frame
  kinds (closed §7 list), and status vocabulary are pinned in
  `src/wire-vocabulary.ts`. The imports-nothing ratchet lands (§12).
- Non-GET on stream/health and unknown routes refuse loudly.

## Notes

The rpc dispatch is a table; verbs land as arms in later tickets — an
unbuilt procedure answers the speakable error honestly.

## Answer

Landed as `src/daemon-server.ts` (framing + invocation middleware) and
the rewritten `src/daemon-sidecar.ts` — the shim is gone; the entry now
restores the document, serves the wire, and keeps 0.1.7's socket /
lock / state-directory paths (state dir = the socket's directory).
17 new tests + the §12 imports-nothing ratchet (`wire-vocabulary.test.ts`).

Builder decisions:

- The procedure table is injected, not owned — verbs join it in later
  tickets; an unknown name answers the speakable 400.
- Invocation middleware wraps every procedure alike: answers stored in
  the document *before* the caller hears them; errors replay; mid-run
  duplicates share the first run's promise. `invocationId` is peeled
  off the body and never reaches the procedure's input.
- A void procedure result answers `{}` — JSON has no undefined.
- Stream coalescing: when the consumer lags (desiredSize ≤ 0) only the
  latest snapshot is kept, honoring §5's "subscribers may coalesce".
- The old-world vocabulary tables stay until 06 deletes their ui
  readers; the new-world constants (FRAME_KINDS, envelope) grow beside
  them.
- The invocation store has no eviction — the plan states none; noted as
  a debt to raise if the document ever grows heavy.

Gates: 380 bun / 0 fail · tsc clean · both builds · 67 cargo / 0 fail.
