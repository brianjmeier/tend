# 02 — The wire scaffold

Status: ready-for-agent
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
