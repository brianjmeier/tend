# UPK-296 — Board and view streams to and from the devbox go over the bulk connection, so small requests never wait behind megabytes

ID: UPK-296
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-414 (report 246), a follow-up named by R-407's builder. Board streams (up to 32 MB) and station views (up to 16 MB) shared the interactive SSH forward with unary RPCs that time out after 5 s. Through Google's IAP tunnel a large transfer held the connection, so `requests.list`, `sessions.agentInfo` and `host.sync` timed out and fed the link probe and the redial logic behind "Reconnecting". `machine-ssh.ts` already kept a separate bulk connection (closed after `BULK_IDLE_CLOSE_MS` idle), but only `host.sync` uploads used it. `daemon-channel-client.ts` sent `/v1/board/stream`, `/v1/views/…` and large RPC bodies over the interactive forward.

## What

- `apps/daemon/src/transport/daemon-channel-client.ts`: `readSnapshots` (the board stream), `view`, and any RPC whose JSON body is at least `BULK_TRANSFER_BYTES` (256 KB, e.g. `boards.capture.answer` page shots) ride the bulk lane client, opened on demand through `bulk.open()` and held until the call settles. Unary RPCs, `ping` and the link probe stay on the interactive forward. Each lane keeps its own transport generation, so R-411's forward recovery retires only the lane that failed.
- When the bulk lane cannot open, these transfers fall back to the interactive forward in chunks. Before reading each further chunk of a view or board-stream body, and before sending each further 64 KB chunk of a large RPC body, the client waits for the in-flight unary calls (deadline ≤ the 5 s unary bound) on that forward to settle, capped at one unary deadline. SSH channel flow control then hands the link to the unary call. The bulk lane never pauses for its own calls. The "bulk lane could not open" line is logged once until the lane opens again.
- Explicit `lane: "bulk"` calls (`host.sync` uploads) still refuse when the bulk lane cannot open, as R-407 decided.

Tests (`daemon-channel-client.test.ts`): a board stream and a view held open over a fake transport that queues per socket go over the bulk socket, and a concurrent `requests.list` answers on the interactive one (this test fails before the fix). A bulk-sized RPC goes to bulk and a small one does not. With bulk down, a view reads no further chunk while a unary call is pending, and a bulk-sized RPC is sent in chunks with the unary answered between them. A board stream reset on bulk retires only the bulk generation.

## Comments

- Landed in the commit carrying `Upkeep: R-414 · UPK-296`. Size: install (daemon code only; no station code changes).
